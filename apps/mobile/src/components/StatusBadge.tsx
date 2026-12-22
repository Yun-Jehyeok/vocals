// StatusBadge(docs/design.md 3장): 높이 24, 좌우 8, 모서리 6, micro 12. 톤 5개. 글자 확대는 1.5배까지(1장 원칙 3).
import type { StudentSessionStatus, TicketHistoryStatus, TicketStatus } from "@vocals/shared";
import { StyleSheet, Text, View } from "react-native";
import { colors, radii, spacing, typography } from "../theme";

export type BadgeTone = "neutral" | "primary" | "success" | "warning" | "danger";

const TONES: Record<BadgeTone, { background: string; ink: string }> = {
  neutral: { background: colors.neutralSoft, ink: colors.inkMuted },
  primary: { background: colors.primarySoft, ink: colors.primaryPressed },
  success: { background: colors.successSoft, ink: colors.successInk },
  warning: { background: colors.warningSoft, ink: colors.warningInk },
  danger: { background: colors.dangerSoft, ink: colors.dangerInk },
};

export function StatusBadge({ label, tone }: { label: string; tone: BadgeTone }) {
  const { background, ink } = TONES[tone];
  return (
    <View style={[styles.badge, { backgroundColor: background }]}>
      <Text maxFontSizeMultiplier={1.5} style={[styles.label, { color: ink }]}>
        {label}
      </Text>
    </View>
  );
}

/** 목록 줄의 숙제 배지 하나(design S-13·S-04): 마감 배지가 있으면 그것, 없으면 미제출/제출됨 */
export function homeworkListBadge(state: {
  submitted: boolean;
  deadline: "due_soon" | "overdue" | null;
}): { label: string; tone: BadgeTone } {
  const all = homeworkBadges(state);
  return all[all.length - 1] as { label: string; tone: BadgeTone };
}

/** 숙제 상세의 배지(design S-14, 3장 상태 배지, HW-11): 미제출/제출됨 + 마감 임박/마감 지남 */
export function homeworkBadges(state: {
  submitted: boolean;
  deadline: "due_soon" | "overdue" | null;
}): { label: string; tone: BadgeTone }[] {
  if (state.submitted) return [{ label: "제출됨", tone: "success" }];
  const badges: { label: string; tone: BadgeTone }[] = [{ label: "미제출", tone: "neutral" }];
  if (state.deadline === "due_soon") badges.push({ label: "마감 임박", tone: "warning" });
  if (state.deadline === "overdue") badges.push({ label: "마감 지남", tone: "danger" });
  return badges;
}

/** 학생 일정 상태 배지(design 3장 '학생 일정 (#179)', 출결 배지와 같은 톤). 상태가 없으면 null */
export function studentSessionBadge(
  status: StudentSessionStatus | null,
): { label: string; tone: BadgeTone } | null {
  switch (status) {
    case "canceled":
      return { label: "취소됨", tone: "neutral" };
    case "present":
      return { label: "출석", tone: "success" };
    case "absent":
      return { label: "결석", tone: "danger" };
    case "makeup":
      return { label: "보강", tone: "primary" };
    case "pre_canceled":
      return { label: "사전 취소", tone: "neutral" };
    case "unchecked":
      return { label: "출결 전", tone: "warning" };
    case null:
      return null;
  }
}

/** 수강권 상태 배지(design 3장 수강권: 일정 대기 warning · 진행 중 primary · 종료 neutral) */
export function ticketStatusBadge(status: TicketStatus): { label: string; tone: BadgeTone } {
  switch (status) {
    case "waiting_schedule":
      return { label: "일정 대기", tone: "warning" };
    case "active":
      return { label: "진행 중", tone: "primary" };
    case "ended":
      return { label: "종료", tone: "neutral" };
  }
}

/** 수강권 출결 내역 배지(design 3장 '수강권 출결 내역 (#180)'): 학생 일정 배지 + 예정(neutral) */
export function ticketHistoryBadge(status: TicketHistoryStatus): {
  label: string;
  tone: BadgeTone;
} {
  if (status === "upcoming") return { label: "예정", tone: "neutral" };
  return studentSessionBadge(status) as { label: string; tone: BadgeTone };
}

const styles = StyleSheet.create({
  badge: {
    minHeight: 24,
    paddingHorizontal: spacing.space2,
    paddingVertical: 2,
    borderRadius: radii.radiusSm,
    alignSelf: "flex-start",
    justifyContent: "center",
  },
  label: { ...typography.micro },
});
