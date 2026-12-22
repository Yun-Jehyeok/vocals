// 트레이너 화면이 같이 쓰는 배지·줄·모양(docs/design.md 3장 상태 배지, ListItem, 4장 T-06·T-11·T-12).
import type { AttendanceStatus } from "@vocals/shared";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Icon } from "../../components/Icon";
import type { BadgeTone } from "../../components/StatusBadge";
import { StatusBadge } from "../../components/StatusBadge";
import type { TrainerSession } from "../../data/trainer";
import { colors, radii, sizes, spacing, typography, withWeight } from "../../theme";

type Badge = { label: string; tone: BadgeTone };

/**
 * 출결 배지(design 3장): 미체크는 회차가 끝났을 때만(ATT-03), 시작 전·진행 중 none은 배지 없음(#71).
 */
export function attendanceBadge(attendance: AttendanceStatus, sessionEnded: boolean): Badge | null {
  switch (attendance) {
    case "none":
      return sessionEnded ? { label: "미체크", tone: "warning" } : null;
    case "present":
      return { label: "출석", tone: "success" };
    case "absent":
      return { label: "결석", tone: "danger" };
    case "makeup":
      return { label: "보강", tone: "primary" };
    case "pre_canceled":
      return { label: "사전 취소", tone: "neutral" };
  }
}

/** 회차 종류 배지 1:1 / 그룹 (design 3장, group_class_id 없음/있음) */
export function sessionKindBadge(session: { group_class_id: string | null }): Badge {
  return { label: session.group_class_id ? "그룹" : "1:1", tone: "primary" };
}

export const CANCELED_BADGE: Badge = { label: "취소됨", tone: "neutral" };

/** 보강 회차 배지(T-11 줄·T-12 머리, #178 design T-12): lesson_sessions.kind = makeup */
export const MAKEUP_SESSION_BADGE: Badge = { label: "보강", tone: "primary" };

export function isEnded(session: { ends_at: string }, now: Date): boolean {
  return new Date(session.ends_at).getTime() < now.getTime();
}

/** 회차 메타: 1:1은 학생 닉네임, 그룹은 "반 이름 · n명" (design T-06·T-11) */
export function sessionWho(session: TrainerSession): string {
  if (session.group_class_id) {
    return `${session.group_name ?? "그룹"} · ${session.attendees.length}명`;
  }
  return session.attendees.map((a) => a.nickname).join(", ");
}

export function Badges({ badges }: { badges: (Badge | null | undefined)[] }) {
  const list = badges.filter((b): b is Badge => Boolean(b));
  if (list.length === 0) return null;
  return (
    <View style={styles.badges}>
      {list.map((b) => (
        <StatusBadge key={b.label} label={b.label} tone={b.tone} />
      ))}
    </View>
  );
}

/** 카드 안 목록 줄(ListItem): [앞] · 제목+메타 · [뒤]. onPress가 있으면 줄 전체가 버튼 */
export function ListRow({
  divider,
  onPress,
  leading,
  children,
  trailing,
  accessibilityLabel,
}: {
  divider: boolean;
  onPress?: (() => void) | undefined;
  /** 버튼 줄의 읽는 이름(주간 캘린더 회차 카드, #181) */
  accessibilityLabel?: string | undefined;
  leading?: ReactNode;
  children: ReactNode;
  trailing?: ReactNode;
}) {
  const body = (
    <>
      {leading}
      <View style={styles.rowMain}>{children}</View>
      {trailing}
    </>
  );
  if (!onPress) return <View style={[styles.row, divider && styles.rowDivider]}>{body}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.row, divider && styles.rowDivider, pressed && styles.pressed]}
    >
      {body}
    </Pressable>
  );
}

/** 아이콘 원(1:1 user, 그룹 users) */
export function KindIcon({ group }: { group: boolean }) {
  return (
    <View style={styles.iconCircle}>
      <Icon name={group ? "users" : "user"} size={20} color={colors.primaryPressed} />
    </View>
  );
}

export function Chevron() {
  return <Icon name="chevron-right" size={20} color={colors.lineControl} />;
}

export const trainerStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSunken },
  detailScreen: { flex: 1, backgroundColor: colors.surface },
  fill: { flex: 1 },
  content: { paddingHorizontal: spacing.screenX, gap: spacing.space8 },
  detailContent: { padding: spacing.screenX, gap: spacing.space8, paddingBottom: spacing.space8 },
  section: { gap: spacing.space3 },
  listCard: { paddingVertical: 0, gap: 0 },
  rowTitle: { ...typography.bodyStrong, color: colors.ink, flexShrink: 1 },
  rowTitleMuted: { ...typography.bodyStrong, color: colors.inkMuted, flexShrink: 1 },
  rowLine: { flexDirection: "row", alignItems: "center", gap: spacing.space2, flexWrap: "wrap" },
  meta: { ...typography.caption, color: colors.inkMuted },
  dayLabel: { ...withWeight(typography.label, "700"), color: colors.inkMuted },
  title1: { ...typography.title1, color: colors.ink },
  title2: { ...typography.title2, color: colors.ink },
  body: { ...typography.body, color: colors.ink },
  bodyMuted: { ...typography.body, color: colors.inkMuted },
  metaLine: { flexDirection: "row", alignItems: "center", gap: spacing.space2 },
  metaLineText: { ...typography.body, color: colors.inkMuted, flexShrink: 1 },
  pressed: { opacity: 0.85 },
});

const styles = StyleSheet.create({
  badges: { flexDirection: "row", gap: spacing.space2, flexWrap: "wrap" },
  row: {
    minHeight: sizes.listItemMin,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    paddingVertical: spacing.space3,
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  rowMain: { flex: 1, gap: spacing.space1 },
  pressed: { opacity: 0.85 },
  iconCircle: {
    width: sizes.avatarSm,
    height: sizes.avatarSm,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
});
