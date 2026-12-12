// T-16 영상 보관함(#76, HW-05, design T-16): T-15의 [영상 보관함]에서만 여는 고르기 모드(팀장 결정 2026-12-11 #76 (7)).
// T-15 위에 덮어 그리고(T-15의 입력·올리던 영상은 그대로), 뒤로 가기·[고르기]는 T-15로 돌아간다.
// 숨기지 않은 ready 내 예시 영상만 최근 올린 순. 썸네일을 누르면 검정 전체 화면 플레이어(video-playback 주소).
// [숨기기]는 확인 뒤 hidden_in_library = true(되돌리기 없음), 줄이 빠지고 Toast.
import { formatSeoulDate } from "@vocals/shared";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../../auth/AuthProvider";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { useSafeBottomPadding } from "../../components/Layout";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import { StatusBadge } from "../../components/StatusBadge";
import { useToast } from "../../components/Toast";
import { VideoPlayer } from "../../components/Video";
import type { LibraryVideo } from "../../data/trainer";
import { hideLibraryVideo, loadVideoLibrary } from "../../data/trainer";
import { duration } from "../../lib/format";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { colors, radii, sizes, spacing, typography } from "../../theme";
import { trainerStyles as ts } from "./common";

export function VideoLibrary({
  trainerId,
  attachedIds,
  remaining,
  onPick,
  onClose,
}: {
  trainerId: string;
  /** 지금 T-15에 붙인 영상 */
  attachedIds: readonly string[];
  /** 더 붙일 수 있는 수 */
  remaining: number;
  onPick: (video: LibraryVideo) => void;
  onClose: () => void;
}) {
  const { client } = useAuth();
  const { showToast } = useToast();
  const loader = useLoader(
    async () => {
      if (!client) throw new Error("no client");
      return loadVideoLibrary(client, trainerId);
    },
    `${Boolean(client)}:${trainerId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [playing, setPlaying] = useState<LibraryVideo | null>(null);
  // T-15를 덮어 그릴 때 T-15의 하단 바는 숨는다: 목록 아래에 아래쪽 안전 영역을 더한다(#105)
  const safeBottom = useSafeBottomPadding(spacing.space8);

  const hide = (video: LibraryVideo) => {
    Alert.alert(
      "보관함에서 숨길까요?",
      "이미 붙인 숙제에서는 학생이 계속 볼 수 있어요. 숨긴 영상은 다시 꺼낼 수 없어요.",
      [
        { text: "취소", style: "cancel" },
        {
          text: "숨기기",
          style: "destructive",
          onPress: () => {
            if (!client) return;
            hideLibraryVideo(client, video.id).then(
              () => {
                setHiddenIds((list) => [...list, video.id]);
                showToast("보관함에서 숨겼어요");
              },
              () => Alert.alert("숨기지 못했어요. 다시 시도해 주세요."),
            );
          },
        },
      ],
    );
  };

  const videos =
    loader.state.status === "ready"
      ? loader.state.data.filter((v) => !hiddenIds.includes(v.id))
      : [];

  return (
    <View style={ts.detailScreen}>
      <AppBar title="영상 보관함" onBack={onClose} />
      {loader.state.status === "loading" ? (
        showSkeleton ? (
          <Skeleton style={styles.content}>
            <SkeletonBlock width="70%" height={24} />
            <SkeletonBlock height={160} radius={radii.radiusLg} />
            <SkeletonBlock height={160} radius={radii.radiusLg} />
          </Skeleton>
        ) : null
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="영상 보관함을 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : videos.length === 0 ? (
        <StateView
          icon="inbox"
          title="보관함에 영상이 없어요"
          description="숙제 등록에서 새로 촬영하거나 갤러리에서 고른 영상이 여기에 모여요."
        >
          <Button label="숙제 등록으로" variant="secondary" onPress={onClose} />
        </StateView>
      ) : (
        <ScrollView style={ts.fill} contentContainerStyle={[styles.content, safeBottom]}>
          <View style={styles.intro}>
            <Text style={ts.rowTitle}>숙제에 붙일 예시 영상을 골라 주세요</Text>
            <Text style={ts.meta}>{`최근에 올린 순이에요. ${remaining}개 더 붙일 수 있어요.`}</Text>
          </View>
          <View style={styles.list}>
            {videos.map((video, i) => (
              <LibraryVideoRow
                key={video.id}
                video={video}
                divider={i > 0}
                attached={attachedIds.includes(video.id)}
                canPick={remaining > 0}
                onPlay={() => setPlaying(video)}
                onHide={() => hide(video)}
                onPick={() => onPick(video)}
              />
            ))}
          </View>
        </ScrollView>
      )}
      {playing ? (
        <FullScreenPlayer
          video={playing}
          canPick={remaining > 0 && !attachedIds.includes(playing.id)}
          onClose={() => setPlaying(null)}
          onPick={() => onPick(playing)}
        />
      ) : null}
    </View>
  );
}

/** LibraryVideoRow(design 3장 #76) */
function LibraryVideoRow({
  video,
  divider,
  attached,
  canPick,
  onPlay,
  onHide,
  onPick,
}: {
  video: LibraryVideo;
  divider: boolean;
  attached: boolean;
  canPick: boolean;
  onPlay: () => void;
  onHide: () => void;
  onPick: () => void;
}) {
  const date = formatSeoulDate(video.created_at);
  const time = duration(video.duration_sec);
  return (
    <View style={[styles.row, divider && styles.divider]}>
      <View style={styles.rowTop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${date} 영상 재생, ${time}`}
          onPress={onPlay}
          style={({ pressed }) => [styles.thumb, pressed && ts.pressed]}
        >
          <View style={styles.thumbPlay}>
            <Icon name="play" size={16} color={colors.ink} />
          </View>
          {/* 시간은 버튼 라벨에 있어 칩은 읽지 않는다(아래 "길이 m:ss"와 겹치지 않게) */}
          <View
            style={styles.timeChip}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Text style={styles.timeText}>{time}</Text>
          </View>
        </Pressable>
        <View style={styles.rowMain}>
          <Text style={ts.rowTitle}>{`${date} 올림`}</Text>
          <Text style={ts.meta}>{`길이 ${time}`}</Text>
          {attached ? <StatusBadge label="이 숙제에 붙임" tone="primary" /> : null}
        </View>
      </View>
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${date} 영상 숨기기`}
          onPress={onHide}
          style={({ pressed }) => [styles.action, pressed && ts.pressed]}
        >
          <Icon name="eye-off" size={20} color={colors.ink} />
          <Text style={styles.actionText}>숨기기</Text>
        </Pressable>
        {attached ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${date} 영상 붙였어요`}
            accessibilityState={{ disabled: true }}
            disabled
            style={[styles.action, styles.actionDisabled]}
          >
            <Icon name="check" size={20} color={colors.inkDisabled} />
            <Text style={[styles.actionText, styles.actionTextDisabled]}>붙였어요</Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${date} 영상 고르기`}
            accessibilityState={{ disabled: !canPick }}
            disabled={!canPick}
            onPress={onPick}
            style={({ pressed }) => [
              styles.action,
              canPick ? styles.actionPick : styles.actionDisabled,
              pressed && ts.pressed,
            ]}
          >
            <Icon
              name="check"
              size={20}
              color={canPick ? colors.primaryPressed : colors.inkDisabled}
            />
            <Text
              style={[
                styles.actionText,
                canPick ? styles.actionPickText : styles.actionTextDisabled,
              ]}
            >
              고르기
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

/** 검정 전체 화면 플레이어: 위 x 닫기 + "11월 22일 (일) 올림 · 0:33", 아래 [이 영상 고르기] */
function FullScreenPlayer({
  video,
  canPick,
  onClose,
  onPick,
}: {
  video: LibraryVideo;
  canPick: boolean;
  onClose: () => void;
  onPick: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.full,
        { paddingTop: insets.top, paddingBottom: insets.bottom + spacing.space3 },
      ]}
    >
      <View style={styles.fullTop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="닫기"
          onPress={onClose}
          style={({ pressed }) => [styles.close, pressed && ts.pressed]}
        >
          <Icon name="x" color={colors.onPrimary} />
        </Pressable>
        <Text style={styles.fullTitle}>
          {`${formatSeoulDate(video.created_at)} 올림 · ${duration(video.duration_sec)}`}
        </Text>
      </View>
      <View style={styles.fullCenter}>
        <VideoPlayer videoId={video.id} style={styles.fullPlayer} />
      </View>
      <View style={styles.fullBottom}>
        <Button label="이 영상 고르기" disabled={!canPick} onPress={onPick} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.screenX, gap: spacing.space4, paddingBottom: spacing.space8 },
  intro: { gap: spacing.space1 },
  list: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
    backgroundColor: colors.surface,
  },
  row: { padding: spacing.space4, gap: spacing.space3 },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  rowTop: { flexDirection: "row", gap: spacing.space3, alignItems: "center" },
  rowMain: { flex: 1, gap: spacing.space1, alignItems: "flex-start" },
  thumb: {
    width: 128,
    height: 72,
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
  actions: { flexDirection: "row", gap: spacing.space2 },
  action: {
    flex: 1,
    minHeight: sizes.buttonMd,
    flexDirection: "row",
    gap: spacing.space1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.radiusMd,
    borderWidth: 1,
    borderColor: colors.lineControl,
    backgroundColor: colors.surface,
  },
  actionPick: { borderColor: colors.primary },
  actionDisabled: { backgroundColor: colors.surfaceSunken, borderColor: colors.line },
  actionText: { ...typography.bodyStrong, color: colors.ink },
  actionPickText: { color: colors.primaryPressed },
  actionTextDisabled: { color: colors.inkDisabled },
  full: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "#000000" },
  fullTop: { flexDirection: "row", alignItems: "center", gap: spacing.space2 },
  close: {
    width: sizes.touchMin,
    height: sizes.touchMin,
    alignItems: "center",
    justifyContent: "center",
  },
  fullTitle: { ...typography.body, color: colors.onPrimary, flexShrink: 1 },
  fullCenter: { flex: 1, justifyContent: "center" },
  fullPlayer: { width: "100%" },
  fullBottom: { paddingHorizontal: spacing.screenX },
});
