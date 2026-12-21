// 영상 올리기·재생 부품(docs/design.md 3장 #76): UploadProgress · VideoUploadRow · VideoSourcePicker · VideoPlayer.
// 재생은 expo-video(nativeControls). 주소는 누를 때(열 때)마다 video-playback에서 새로 받는다(토큰 1시간).
// #83: 시점 코멘트를 위해 멈춤·재생·멈춘 동안의 위치를 알리고(events), 시점으로 옮길 수 있다(handleRef.seekTo).
import { useFocusEffect } from "expo-router";
import type { VideoPlayer as ExpoPlayer } from "expo-video";
import { useVideoPlayer, VideoView } from "expo-video";
import type { MutableRefObject } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useAuth } from "../auth/AuthProvider";
import { duration } from "../lib/format";
import { colors, radii, sizes, spacing, typography } from "../theme";
import type { UploadPhase } from "../video/upload";
import { fetchPlaybackUrl } from "../video/playback";
import type { IconName } from "./Icon";
import { Icon } from "./Icon";

// ---------------------------------------------------------------------------
// UploadProgress
// ---------------------------------------------------------------------------

/** 진행 막대 높이 8. 줄이는 중(#150)·올리는 중 primary, 다시 연결하는 중 warning-ink로 멈춤, 준비 중은 퍼센트 없이 busy */
export function UploadProgress({ phase }: { phase: UploadPhase }) {
  if (phase.kind === "processing") {
    return (
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="영상 준비 중"
        accessibilityState={{ busy: true }}
        style={styles.track}
      >
        <View style={[styles.fill, styles.processingFill]} />
      </View>
    );
  }
  if (phase.kind !== "compressing" && phase.kind !== "uploading" && phase.kind !== "reconnecting")
    return null;
  // 읽어 주기는 10% 단위(design)
  const spoken = Math.floor(phase.percent / 10) * 10;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={
        phase.kind === "compressing" ? "영상 줄이기 진행률" : "영상 올리기 진행률"
      }
      accessibilityValue={{ min: 0, max: 100, now: phase.percent, text: `${spoken}%` }}
      style={styles.track}
    >
      <View
        style={[
          styles.fill,
          { width: `${phase.percent}%` },
          phase.kind === "reconnecting" && styles.reconnectingFill,
        ]}
      />
    </View>
  );
}

// ---------------------------------------------------------------------------
// VideoUploadRow
// ---------------------------------------------------------------------------

type StatusLine = { icon: IconName; text: string; color: string };

function statusLine(phase: UploadPhase): StatusLine {
  switch (phase.kind) {
    case "compressing":
      // #150: 올리는 중과 같은 모양(스피너 + 글자 + 막대)
      return {
        icon: "upload",
        text: `영상 줄이는 중 ${phase.percent}%`,
        color: colors.primaryPressed,
      };
    case "uploading":
      return { icon: "upload", text: `올리는 중 ${phase.percent}%`, color: colors.primaryPressed };
    case "reconnecting":
      return { icon: "refresh-cw", text: "다시 연결하는 중", color: colors.warningInk };
    case "processing":
      return { icon: "clock", text: "영상 준비 중", color: colors.inkMuted };
    case "ready":
      return { icon: "check-circle", text: "준비됐어요", color: colors.successInk };
    case "failed":
      return { icon: "alert-circle", text: "올리지 못했어요", color: colors.dangerInk };
  }
}

/** 실패 이유 한 줄(design 5장 "#76 실패 이유 고르기") */
export function failureReason(phase: UploadPhase, place: "submit" | "register"): string | null {
  if (phase.kind !== "failed") return null;
  if (phase.reason === "upload") return "영상을 올리지 못했어요. 연결을 확인하고 다시 골라 주세요.";
  return place === "submit"
    ? "영상을 처리하지 못했어요. 다른 영상을 골라 주세요."
    : "영상을 처리하지 못했어요. 빼고 다른 영상을 붙여 주세요.";
}

/** 고른 영상 하나의 올리기 상태 카드(S-15 1개, T-15 최대 3개) */
export function VideoUploadRow({
  title,
  meta,
  phase,
  durationSec,
  place,
  onRemove,
  onPickOther,
}: {
  title: string;
  meta?: string;
  phase: UploadPhase;
  durationSec: number | null;
  place: "submit" | "register";
  /** T-15만: [빼기] */
  onRemove?: (() => void) | undefined;
  /** S-15만: [다른 영상 고르기](다시 연결하는 중·실패) */
  onPickOther?: (() => void) | undefined;
}) {
  const line = statusLine(phase);
  const failed = phase.kind === "failed";
  const time = duration(durationSec);
  const reason = failureReason(phase, place);
  return (
    <View style={[styles.row, failed && styles.rowFailed]}>
      <View style={styles.rowTop}>
        <View style={styles.thumb}>
          {phase.kind === "ready" ? (
            <View style={styles.thumbPlay}>
              <Icon name="play" size={16} color={colors.ink} />
            </View>
          ) : null}
          {time ? (
            <View style={styles.timeChip}>
              <Text style={styles.timeText}>{time}</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.fillFlex}>
          <Text style={styles.rowTitle}>{title}</Text>
          {meta ? <Text style={styles.caption}>{meta}</Text> : null}
          <View accessibilityLiveRegion="polite" style={styles.statusLine}>
            {phase.kind === "uploading" || phase.kind === "compressing" ? (
              <ActivityIndicator size="small" color={line.color} />
            ) : (
              <Icon name={line.icon} size={16} color={line.color} />
            )}
            <Text style={[styles.caption, { color: line.color }]}>{line.text}</Text>
          </View>
        </View>
        {onRemove ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${title} 빼기`}
            hitSlop={8}
            onPress={onRemove}
            style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
          >
            <Icon name="x" size={20} color={colors.inkMuted} />
          </Pressable>
        ) : null}
      </View>
      <UploadProgress phase={phase} />
      {phase.kind === "reconnecting" ? (
        <Text style={styles.caption}>{`연결되면 ${phase.percent}%부터 이어서 올려요.`}</Text>
      ) : null}
      {phase.kind === "processing" ? (
        <Text style={styles.caption}>다 올렸어요. 재생할 수 있게 준비하고 있어요.</Text>
      ) : null}
      {reason ? <Text style={styles.reason}>{reason}</Text> : null}
      {onPickOther && (failed || phase.kind === "reconnecting") ? (
        <Pressable
          accessibilityRole="button"
          onPress={onPickOther}
          style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
        >
          <Text style={styles.secondaryText}>다른 영상 고르기</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// VideoSourcePicker
// ---------------------------------------------------------------------------

export interface SourceTile<K extends string> {
  key: K;
  label: string;
  icon: IconName;
}

/** 영상 가져올 곳 타일(같은 너비 그리드, 사이 8) */
export function VideoSourcePicker<K extends string>({
  tiles,
  disabled = false,
  onPick,
}: {
  tiles: readonly SourceTile<K>[];
  disabled?: boolean;
  onPick: (key: K) => void;
}) {
  return (
    <View style={styles.tiles}>
      {tiles.map((tile) => (
        <Pressable
          key={tile.key}
          accessibilityRole="button"
          accessibilityLabel={tile.label}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={() => onPick(tile.key)}
          style={({ pressed }) => [
            styles.tile,
            disabled && styles.tileDisabled,
            pressed && !disabled && styles.pressed,
          ]}
        >
          <Icon name={tile.icon} color={disabled ? colors.inkDisabled : colors.primary} />
          <Text style={[styles.tileLabel, disabled && styles.tileLabelDisabled]}>{tile.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------------------
// VideoPlayer
// ---------------------------------------------------------------------------

type PlayState = { kind: "loading" } | { kind: "error" } | { kind: "ready"; url: string };

/** 재생 위치 바꾸기(#83 시점으로 이동). 플레이어가 아직 준비되지 않았으면 준비된 뒤 그 위치에서 시작한다 */
export interface PlayerHandle {
  seekTo: (seconds: number) => void;
}

/** 기기 컨트롤로 바뀐 재생 상태 알림(#83 시점 붙이기) */
export interface PlaybackEvents {
  /** 멈춤(playingChange false). 그때 위치(초, 소수) */
  onPause?: (positionSec: number) => void;
  /** 재생(playingChange true) */
  onPlay?: () => void;
  /** 멈춘 채 위치가 바뀜(timeUpdate) */
  onSeekWhilePaused?: (positionSec: number) => void;
}

/**
 * video-playback 주소(HLS) 16:9 재생. 열리면 주소를 받아 바로 재생한다.
 * 불러오는 중(흰 스피너 + "영상 불러오는 중"), 실패(“영상을 재생하지 못했어요” + [다시 시도])는 플레이어 안 상태.
 */
export function VideoPlayer({
  videoId,
  style,
  handleRef,
  events,
}: {
  videoId: string;
  style?: StyleProp<ViewStyle>;
  handleRef?: MutableRefObject<PlayerHandle | null>;
  events?: PlaybackEvents;
}) {
  const { client } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ key: string; value: PlayState } | null>(null);
  const key = `${videoId}:${attempt}`;
  const playerRef = useRef<ExpoPlayer | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const eventsRef = useRef(events);
  useEffect(() => {
    eventsRef.current = events;
  });

  useEffect(() => {
    if (!handleRef) return;
    handleRef.current = {
      seekTo: (seconds) => {
        const player = playerRef.current;
        if (!player) {
          pendingSeekRef.current = seconds;
          return;
        }
        try {
          player.currentTime = seconds;
        } catch {
          pendingSeekRef.current = seconds;
        }
      },
    };
    return () => {
      handleRef.current = null;
    };
  }, [handleRef]);

  useEffect(() => {
    let active = true;
    if (!client) return;
    fetchPlaybackUrl(client, videoId).then(
      (url) => active && setState({ key, value: { kind: "ready", url } }),
      () => active && setState({ key, value: { kind: "error" } }),
    );
    return () => {
      active = false;
    };
  }, [client, videoId, key]);

  const value: PlayState = state && state.key === key ? state.value : { kind: "loading" };
  return (
    <View style={[styles.player, style]}>
      {value.kind === "ready" ? (
        <PlayerSurface
          url={value.url}
          playerRef={playerRef}
          pendingSeekRef={pendingSeekRef}
          eventsRef={eventsRef}
        />
      ) : value.kind === "loading" ? (
        <View style={styles.playerCenter}>
          <ActivityIndicator size="large" color={colors.onPrimary} />
          <Text style={styles.playerText}>영상 불러오는 중</Text>
        </View>
      ) : (
        <View accessibilityRole="alert" style={styles.playerCenter}>
          <Icon name="alert-circle" size={28} color={colors.onPrimary} />
          <Text style={styles.playerText}>영상을 재생하지 못했어요</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setAttempt((n) => n + 1)}
            style={({ pressed }) => [styles.playerRetry, pressed && styles.pressed]}
          >
            <Text style={styles.playerText}>다시 시도</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function PlayerSurface({
  url,
  playerRef,
  pendingSeekRef,
  eventsRef,
}: {
  url: string;
  playerRef: MutableRefObject<ExpoPlayer | null>;
  pendingSeekRef: MutableRefObject<number | null>;
  eventsRef: MutableRefObject<PlaybackEvents | undefined>;
}) {
  const player = useVideoPlayer(url, (p) => {
    // 멈춘 동안 위치가 바뀌면 알 수 있게(timeUpdate는 이 간격으로 온다)
    p.timeUpdateEventInterval = 0.5;
    const start = pendingSeekRef.current;
    pendingSeekRef.current = null;
    if (start !== null) p.currentTime = start;
    p.play();
  });

  useEffect(() => {
    playerRef.current = player;
    const playing = player.addListener("playingChange", ({ isPlaying }) => {
      if (isPlaying) eventsRef.current?.onPlay?.();
      else eventsRef.current?.onPause?.(player.currentTime);
    });
    const time = player.addListener("timeUpdate", ({ currentTime }) => {
      if (!player.playing) eventsRef.current?.onSeekWhilePaused?.(currentTime);
    });
    return () => {
      playing.remove();
      time.remove();
      if (playerRef.current === player) playerRef.current = null;
    };
  }, [player, playerRef, eventsRef]);

  // 화면을 떠나면 멈춘다(design 5장 "#76 재생")
  useFocusEffect(
    useCallback(
      () => () => {
        try {
          player.pause();
        } catch {
          // 이미 놓인 플레이어
        }
      },
      [player],
    ),
  );
  return (
    <VideoView
      player={player}
      nativeControls
      contentFit="contain"
      style={StyleSheet.absoluteFill}
    />
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.85 },
  fillFlex: { flex: 1, gap: 2 },
  track: {
    height: 8,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.neutralSoft,
    overflow: "hidden",
  },
  fill: { height: 8, borderRadius: radii.radiusFull, backgroundColor: colors.primary },
  reconnectingFill: { backgroundColor: colors.warningInk },
  processingFill: { width: "36%", backgroundColor: colors.lineControl },
  row: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.space4,
    gap: spacing.space3,
  },
  rowFailed: { borderColor: colors.danger },
  rowTop: { flexDirection: "row", alignItems: "center", gap: spacing.space3 },
  thumb: {
    width: 96,
    height: 54,
    borderRadius: radii.radiusMd,
    backgroundColor: colors.videoBg,
    alignItems: "center",
    justifyContent: "center",
  },
  thumbPlay: {
    width: 32,
    height: 32,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  timeChip: {
    position: "absolute",
    right: 4,
    bottom: 4,
    backgroundColor: colors.scrim,
    borderRadius: radii.radiusSm,
    paddingHorizontal: 4,
  },
  timeText: { ...typography.micro, color: colors.onPrimary },
  rowTitle: { ...typography.bodyStrong, color: colors.ink },
  caption: { ...typography.caption, color: colors.inkMuted },
  statusLine: { flexDirection: "row", alignItems: "center", gap: spacing.space1 },
  remove: {
    width: sizes.touchMin,
    height: sizes.touchMin,
    alignItems: "center",
    justifyContent: "center",
  },
  reason: { ...typography.body, color: colors.ink },
  secondary: {
    minHeight: sizes.buttonMd,
    borderRadius: radii.radiusMd,
    borderWidth: 1,
    borderColor: colors.lineControl,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: { ...typography.bodyStrong, color: colors.ink },
  tiles: { flexDirection: "row", gap: spacing.space2 },
  tile: {
    flex: 1,
    minHeight: 72,
    borderRadius: radii.radiusMd,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.lineControl,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.space1,
  },
  tileDisabled: { backgroundColor: colors.surfaceSunken, borderColor: colors.line },
  tileLabel: { ...typography.label, color: colors.ink },
  tileLabelDisabled: { color: colors.inkDisabled },
  player: {
    aspectRatio: 16 / 9,
    backgroundColor: colors.videoBg,
    overflow: "hidden",
    justifyContent: "center",
  },
  playerCenter: { alignItems: "center", justifyContent: "center", gap: spacing.space2 },
  playerText: { ...typography.body, color: colors.onPrimary },
  playerRetry: {
    minHeight: sizes.buttonMd,
    paddingHorizontal: spacing.space4,
    borderRadius: radii.radiusMd,
    borderWidth: 1,
    borderColor: colors.onPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
});
