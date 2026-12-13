// 피드백 부품(docs/design.md 3장 #83): TimeMarkerBar · FeedbackList(FeedbackCommentRow) · FeedbackComposer · SubmissionPager.
// S-16(학생, 읽기만)과 T-18(트레이너, 코멘트 달기)이 같이 쓴다. 시각 표시는 Asia/Seoul(packages/shared).
import {
  codePointLength,
  formatSeoulDate,
  formatSeoulTime12,
  isSameSeoulDay,
  MAX_FEEDBACK_BODY_LENGTH,
} from "@vocals/shared";
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { FeedbackComment } from "../data/feedback";
import { duration } from "../lib/format";
import { colors, radii, shadows, sizes, spacing, typography, withWeight } from "../theme";
import { InlineAlert } from "./Form";
import { Icon } from "./Icon";
import { inputTextStyle } from "./inputText";
import { Card, SectionHeader, useComposerBottomPadding } from "./Layout";

/** 초 → "0:52" (시점 표시. 초 내림) */
export function timeLabel(seconds: number): string {
  return duration(Math.max(0, Math.floor(seconds)));
}

/** 코멘트 작성 시각: "11월 20일 (금) 오후 8:15", 오늘은 "오늘 오후 12:04" */
function writtenAt(at: string, now: Date): string {
  const day = isSameSeoulDay(at, now) ? "오늘" : formatSeoulDate(at);
  return `${day} ${formatSeoulTime12(at)}`;
}

function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduce(enabled);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  return reduce;
}

export { useReduceMotion };

// ---------------------------------------------------------------------------
// TimeMarkerBar
// ---------------------------------------------------------------------------

/**
 * 시점 코멘트 위치 줄. VideoPlayer 바로 아래 같은 폭, 높이 32, 바탕 video-bg, 위 1px 흰 12% 선, 좌우 16 안쪽 트랙 2.
 * 표시 4×16(primary-soft), 가로 위치 = 트랙 안에서 at_sec / 영상 길이. 길이를 모르면 트랙만.
 * draftSec(T-18 멈춘 동안 새 코멘트 자리)은 원 14, 테두리 2 흰색. 표시는 누르지 않는다.
 */
export function TimeMarkerBar({
  durationSec,
  comments,
  draftSec = null,
}: {
  durationSec: number | null;
  comments: readonly { id: string; at_sec: number | null }[];
  draftSec?: number | null;
}) {
  const timed = comments.filter((c): c is { id: string; at_sec: number } => c.at_sec !== null);
  const known = typeof durationSec === "number" && durationSec > 0;
  const left = (sec: number) =>
    `${Math.min(100, Math.max(0, (sec / (durationSec as number)) * 100))}%` as const;
  const label =
    timed.length > 0 ? `시점 표시, 시점 코멘트 ${timed.length}개` : "시점 표시, 시점 코멘트 없음";
  return (
    <View accessibilityLabel={label} style={styles.markerBar}>
      <View style={styles.markerTrackArea}>
        <View style={styles.markerTrack} />
        {known
          ? timed.map((c) => (
              <View
                key={c.id}
                accessible
                accessibilityLabel={timeLabel(c.at_sec)}
                style={[styles.marker, { left: left(c.at_sec) }]}
              />
            ))
          : null}
        {known && draftSec !== null ? (
          <View
            accessible
            accessibilityLabel={`새 코멘트 시점 ${timeLabel(draftSec)}`}
            style={[styles.draftMarker, { left: left(draftSec) }]}
          />
        ) : null}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// FeedbackList · FeedbackCommentRow
// ---------------------------------------------------------------------------

/**
 * "피드백" 섹션: 제목 옆 건수 + 카드(줄 사이 1 line). 목록은 이미 HW-10 순서여야 한다(orderedComments).
 * 비면 빈 카드(inbox 원 48 + 제목 + 설명). highlightId 줄은 바탕 primary-soft 1초 뒤 300ms로 surface.
 */
export function FeedbackList({
  comments,
  now,
  onSeek,
  empty,
  highlightId = null,
  onRowLayout,
}: {
  comments: readonly FeedbackComment[];
  now: Date;
  onSeek: (seconds: number) => void;
  empty: { title: string; description: string };
  highlightId?: string | null;
  /** 줄의 세로 위치(섹션 맨 위 기준). 보낸 줄로 스크롤할 때 쓴다 */
  onRowLayout?: (id: string, y: number) => void;
}) {
  const cardY = useRef(0);
  return (
    <View style={styles.section}>
      <SectionHeader title="피드백" count={comments.length} />
      {comments.length === 0 ? (
        <Card style={styles.emptyCard}>
          <View style={styles.emptyIcon}>
            <Icon name="inbox" size={24} color={colors.inkMuted} />
          </View>
          <Text style={styles.emptyTitle}>{empty.title}</Text>
          <Text style={styles.emptyDescription}>{empty.description}</Text>
        </Card>
      ) : (
        <View
          style={styles.listCard}
          onLayout={(e) => {
            cardY.current = e.nativeEvent.layout.y;
          }}
        >
          {comments.map((c, i) => (
            <FeedbackCommentRow
              key={c.id}
              comment={c}
              now={now}
              divider={i > 0}
              highlighted={c.id === highlightId}
              onSeek={onSeek}
              onLayoutY={(y) => onRowLayout?.(c.id, cardY.current + y)}
            />
          ))}
        </View>
      )}
    </View>
  );
}

function FeedbackCommentRow({
  comment,
  now,
  divider,
  highlighted,
  onSeek,
  onLayoutY,
}: {
  comment: FeedbackComment;
  now: Date;
  divider: boolean;
  highlighted: boolean;
  onSeek: (seconds: number) => void;
  onLayoutY: (y: number) => void;
}) {
  const reduceMotion = useReduceMotion();
  const [glow] = useState(() => new Animated.Value(highlighted ? 1 : 0));
  useEffect(() => {
    if (!highlighted) return;
    glow.setValue(1);
    const timer = setTimeout(() => {
      if (reduceMotion) glow.setValue(0);
      else Animated.timing(glow, { toValue: 0, duration: 300, useNativeDriver: false }).start();
    }, 1000);
    return () => clearTimeout(timer);
  }, [highlighted, glow, reduceMotion]);
  const background = glow.interpolate({
    inputRange: [0, 1],
    outputRange: [colors.surface, colors.primarySoft],
  });
  const at = comment.at_sec;
  return (
    <Animated.View
      onLayout={(e) => onLayoutY(e.nativeEvent.layout.y)}
      style={[styles.row, divider && styles.rowDivider, { backgroundColor: background }]}
    >
      {at !== null ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${timeLabel(at)} 위치로 이동`}
          onPress={() => onSeek(at)}
          style={({ pressed }) => [styles.timeTouch, pressed && styles.pressed]}
        >
          <View style={[styles.timeChip, highlighted && styles.timeChipOnGlow]}>
            <Icon name="play" size={14} color={colors.primaryPressed} />
            <Text style={styles.timeChipText}>{timeLabel(at)}</Text>
          </View>
        </Pressable>
      ) : null}
      <View style={styles.rowBody}>
        <Text style={styles.body}>{comment.body}</Text>
        <Text style={styles.caption}>{writtenAt(comment.created_at, now)}</Text>
      </View>
    </Animated.View>
  );
}

// ---------------------------------------------------------------------------
// FeedbackComposer
// ---------------------------------------------------------------------------

export type ComposerTime =
  /** 재생 중·재생 전 */
  | { kind: "none" }
  /** 멈춤: 이 초에 단다 */
  | { kind: "attached"; seconds: number }
  /** 멈춘 뒤 시점을 뺐다 */
  | { kind: "removed" };

const COUNTER_FROM = 900;
const withCommas = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const SEND_ERROR = "코멘트를 보내지 못했어요. 쓴 글은 그대로 있어요. 다시 보내 주세요.";

/**
 * T-18 하단 고정 코멘트 입력(design 3장 FeedbackComposer). [보내기]는 canSend일 때만 누른다.
 * 보내는 중: 입력 읽기만(surface-sunken), x disabled, 버튼 busy "보내는 중". 실패: 입력 위 InlineAlert.
 */
export function FeedbackComposer({
  value,
  onChangeText,
  time,
  onRemoveTime,
  canSend,
  sending,
  failed,
  inactive = false,
  onSend,
}: {
  value: string;
  onChangeText: (text: string) => void;
  time: ComposerTime;
  onRemoveTime: () => void;
  canSend: boolean;
  sending: boolean;
  failed: boolean;
  /** 로딩 중: 입력 surface-sunken, [보내기] disabled */
  inactive?: boolean;
  onSend: () => void;
}) {
  const length = codePointLength(value.trim());
  const over = length > MAX_FEEDBACK_BODY_LENGTH;
  const readOnly = sending || inactive;
  const disabled = !canSend || readOnly;
  // 하단 고정 영역: 아래 padding에 아래쪽 안전 영역을 더한다(design 13장, #105). 스크롤 쪽은 다시 더하지 않는다.
  // Android 키보드가 떠 있으면 KeyboardAvoidingView가 이미 올려 주므로 더하지 않는다(#116)
  const safeBottom = useComposerBottomPadding(spacing.space3);
  return (
    <View style={[styles.composer, safeBottom]}>
      {time.kind === "attached" ? (
        <View style={styles.composerTop}>
          <View style={styles.attachChip}>
            <Icon name="clock" size={16} color={colors.primaryPressed} />
            <Text style={styles.timeChipText}>{`${timeLabel(time.seconds)} 시점에 달아요`}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="시점 빼기"
              accessibilityState={{ disabled: sending }}
              disabled={sending}
              hitSlop={8}
              onPress={onRemoveTime}
              style={({ pressed }) => [styles.removeTime, pressed && styles.pressed]}
            >
              <Icon
                name="x"
                size={16}
                color={sending ? colors.inkDisabled : colors.primaryPressed}
              />
            </Pressable>
          </View>
        </View>
      ) : (
        <Text style={styles.caption}>
          {time.kind === "removed"
            ? "시점 없이 보내요. 영상을 다시 멈추면 시점이 붙어요."
            : "영상을 멈추면 그 시점에 코멘트를 달아요."}
        </Text>
      )}
      {failed ? <InlineAlert text={SEND_ERROR} /> : null}
      <View style={styles.inputRow}>
        <TextInput
          accessibilityLabel="피드백 코멘트"
          placeholder="코멘트를 써 주세요"
          placeholderTextColor={colors.inkMuted}
          multiline
          value={value}
          onChangeText={onChangeText}
          editable={!readOnly}
          style={[
            styles.input,
            value.length > 0 && styles.inputFilled,
            over && styles.inputOver,
            readOnly && styles.inputReadOnly,
            inputTextStyle(true),
          ]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="보내기"
          accessibilityState={{ disabled, busy: sending }}
          disabled={disabled}
          onPress={onSend}
          style={({ pressed }) => [
            styles.send,
            disabled ? styles.sendDisabled : null,
            pressed && !disabled && styles.sendPressed,
          ]}
        >
          {sending ? <ActivityIndicator size="small" color={colors.inkDisabled} /> : null}
          <Text style={[styles.sendLabel, disabled && styles.sendLabelDisabled]}>
            {sending ? "보내는 중" : "보내기"}
          </Text>
        </Pressable>
      </View>
      {length >= COUNTER_FROM ? (
        <View style={styles.counterLine}>
          <Text style={[styles.caption, styles.counterHint, over && styles.dangerText]}>
            {over ? "1,000자까지 보낼 수 있어요." : ""}
          </Text>
          <Text style={[styles.caption, styles.counter, over && styles.dangerText]}>
            {`${withCommas(length)} / ${withCommas(MAX_FEEDBACK_BODY_LENGTH)}`}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// SubmissionPager
// ---------------------------------------------------------------------------

/** T-18 이전·다음 제출: secondary 둘(48, 같은 너비) + 가운데 "2 / 3". 첫·마지막에서는 그 버튼 disabled */
export function SubmissionPager({
  ordinal,
  total,
  onPrev,
  onNext,
}: {
  ordinal: number;
  total: number;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
}) {
  return (
    <View accessibilityLabel="제출 넘기기" style={styles.pager}>
      <PagerButton label="이전 제출" icon="chevron-left" onPress={onPrev} />
      <Text style={styles.pagerCount}>{`${ordinal} / ${total}`}</Text>
      <PagerButton label="다음 제출" icon="chevron-right" iconAfter onPress={onNext} />
    </View>
  );
}

function PagerButton({
  label,
  icon,
  iconAfter = false,
  onPress,
}: {
  label: string;
  icon: "chevron-left" | "chevron-right";
  iconAfter?: boolean;
  onPress: (() => void) | null;
}) {
  const disabled = onPress === null;
  const color = disabled ? colors.inkDisabled : colors.ink;
  const glyph = <Icon name={icon} size={20} color={color} />;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress ?? undefined}
      style={({ pressed }) => [
        styles.pagerButton,
        disabled && styles.pagerButtonDisabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      {iconAfter ? null : glyph}
      <Text style={[styles.pagerLabel, { color }]}>{label}</Text>
      {iconAfter ? glyph : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.85 },
  section: { gap: spacing.space1 },
  caption: { ...typography.caption, color: colors.inkMuted },
  body: { ...typography.body, color: colors.ink },
  // TimeMarkerBar
  markerBar: {
    height: 32,
    backgroundColor: colors.videoBg,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.12)",
  },
  markerTrackArea: { position: "absolute", left: 16, right: 16, top: 0, bottom: 0 },
  markerTrack: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 14,
    height: 2,
    borderRadius: radii.radiusFull,
    backgroundColor: "rgba(255,255,255,0.24)",
  },
  marker: {
    position: "absolute",
    top: 7,
    width: 4,
    height: 16,
    marginLeft: -2,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.primarySoft,
  },
  draftMarker: {
    position: "absolute",
    top: 8,
    width: 14,
    height: 14,
    marginLeft: -7,
    borderRadius: radii.radiusFull,
    borderWidth: 2,
    borderColor: colors.onPrimary,
    backgroundColor: colors.videoBg,
  },
  // FeedbackList
  listCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
    overflow: "hidden",
  },
  emptyCard: {
    alignItems: "center",
    paddingVertical: spacing.space6,
    paddingHorizontal: spacing.space4,
    gap: spacing.space2,
  },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.neutralSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { ...typography.bodyStrong, color: colors.ink, textAlign: "center" },
  emptyDescription: { ...typography.caption, color: colors.inkMuted, textAlign: "center" },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.space3,
    padding: spacing.space4,
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  rowBody: { flex: 1, minWidth: 0, gap: spacing.space1 },
  timeTouch: {
    minWidth: sizes.touchMin,
    minHeight: sizes.touchMin,
    marginVertical: -8,
    marginLeft: -4,
    paddingHorizontal: 4,
    justifyContent: "center",
  },
  timeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space1,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.primarySoft,
  },
  timeChipOnGlow: { backgroundColor: colors.surface },
  timeChipText: {
    ...typography.label,
    color: colors.primaryPressed,
    fontVariant: ["tabular-nums"],
  },
  // FeedbackComposer
  composer: {
    backgroundColor: colors.surface,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.screenX,
    gap: spacing.space2,
    ...shadows.shadowBottomBar,
  },
  composerTop: { flexDirection: "row", alignItems: "center" },
  attachChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 32,
    paddingLeft: spacing.space3,
    paddingRight: spacing.space1,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.primarySoft,
  },
  removeTime: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: spacing.space2 },
  input: {
    flex: 1,
    minHeight: 48,
    maxHeight: 120,
    paddingVertical: spacing.space3,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: colors.lineControl,
    borderRadius: radii.radiusMd,
    backgroundColor: colors.surface,
    ...typography.body,
    color: colors.ink,
    textAlignVertical: "top",
  },
  inputFilled: { borderWidth: 2, borderColor: colors.primary },
  inputOver: { borderWidth: 2, borderColor: colors.danger },
  inputReadOnly: { backgroundColor: colors.surfaceSunken },
  send: {
    minHeight: sizes.buttonMd,
    paddingHorizontal: 18,
    borderRadius: radii.radiusMd,
    backgroundColor: colors.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.space1,
  },
  sendDisabled: { backgroundColor: colors.surfaceSunken, borderWidth: 1, borderColor: colors.line },
  sendPressed: { backgroundColor: colors.primaryPressed },
  sendLabel: { ...typography.bodyStrong, color: colors.onPrimary },
  sendLabelDisabled: { color: colors.inkDisabled },
  counterLine: { flexDirection: "row", gap: spacing.space2 },
  counterHint: { flex: 1 },
  counter: { fontVariant: ["tabular-nums"] },
  dangerText: { color: colors.dangerInk },
  // SubmissionPager
  pager: { flexDirection: "row", alignItems: "center", gap: spacing.space2 },
  pagerButton: {
    flex: 1,
    minHeight: sizes.buttonMd,
    paddingHorizontal: spacing.space3,
    borderRadius: radii.radiusMd,
    borderWidth: 1,
    borderColor: colors.lineControl,
    backgroundColor: colors.surface,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.space1,
  },
  pagerButtonDisabled: { borderColor: colors.line, backgroundColor: colors.surfaceSunken },
  pagerLabel: withWeight(typography.label, "700"),
  pagerCount: {
    ...typography.caption,
    color: colors.inkMuted,
    minWidth: 40,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
});
