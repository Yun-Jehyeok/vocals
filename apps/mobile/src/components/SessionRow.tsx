// SessionRow(docs/design.md 3장, #179): 학생 일정(S-10) 회차 한 줄. 줄 전체가 버튼 하나(→ S-11).
// S-13 숙제 줄과 같은 카드 안 줄(최소 높이 64, 여백 12, 사이 12, 줄 사이 1 line, 화살표 없음).
// 왼쪽: 날짜(날짜와 요일이 한 Text, 오늘도 날짜로) + [보강 회차면 '보강' 배지] → 시각(시작·끝 모두 오전/오후)
// → "트레이너 · 1:1" / "트레이너 · 그룹 · 반 이름". 오른쪽: 상태 배지 하나(없으면 비움).
// 트레이너가 취소한 회차는 날짜 글을 ink-muted로(줄 그음 없음).
import { studentSessionStatus } from "@vocals/shared";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { StudentSession } from "../data/studentSchedule";
import { fullTimeRange, scheduleDate } from "../lib/format";
import { colors, sizes, spacing, typography } from "../theme";
import { StatusBadge, studentSessionBadge } from "./StatusBadge";

/** "한소리 · 1:1" · "윤가람 · 그룹 · 저녁 그룹반" */
export function sessionWhoLine(session: StudentSession): string {
  return [
    session.trainer_name,
    session.group ? "그룹" : "1:1",
    session.group ? session.group_name : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function SessionRow({
  session,
  now,
  divider,
  onPress,
}: {
  session: StudentSession;
  now: Date;
  divider: boolean;
  onPress: () => void;
}) {
  const date = scheduleDate(session.starts_at, now);
  const time = fullTimeRange(session.starts_at, session.ends_at);
  const who = sessionWhoLine(session);
  const badge = studentSessionBadge(studentSessionStatus({ session, attendee: session }, now));
  const makeup = session.kind === "makeup";
  const canceled = session.status === "canceled";
  const label = [
    `${date} ${time}`,
    session.trainer_name,
    session.group ? ["그룹", session.group_name].filter(Boolean).join(" ") : "1:1",
    makeup ? "보강" : null,
    badge?.label ?? null,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, divider && styles.divider, pressed && styles.pressed]}
    >
      <View style={styles.main}>
        <View style={styles.titleLine}>
          <Text style={[styles.date, canceled && styles.dateCanceled]}>{date}</Text>
          {makeup ? <StatusBadge label="보강" tone="primary" /> : null}
        </View>
        <Text style={styles.meta}>{time}</Text>
        <Text style={styles.meta}>{who}</Text>
      </View>
      {badge ? (
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <StatusBadge label={badge.label} tone={badge.tone} />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: sizes.listItemMin,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    paddingVertical: spacing.space3,
  },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  pressed: { opacity: 0.85 },
  main: { flex: 1, gap: spacing.space1 },
  titleLine: { flexDirection: "row", alignItems: "center", gap: spacing.space2, flexWrap: "wrap" },
  date: { ...typography.bodyStrong, color: colors.ink, flexShrink: 1 },
  dateCanceled: { color: colors.inkMuted },
  meta: { ...typography.caption, color: colors.inkMuted },
});
