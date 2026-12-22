// TicketRow(docs/design.md 3장, #180): 학생 수강권(S-06) 한 줄. 줄 전체가 버튼 하나(→ S-07).
// SessionRow와 같은 카드 안 줄(최소 높이 64, 여백 12, 사이 12, 줄 사이 1 line, 화살표 없음).
// 왼쪽: 수강권 이름(body-strong) → “한소리 · 남은 1회 / 총 8회” → 끝나지 않은 수강권만 “2027년 9월 15일까지”.
// 오른쪽: 수강권 상태 배지 하나(진행 중·일정 대기·종료).
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { MyTicket } from "../data/tickets";
import { ticketCounts, ticketName, yearDate } from "../lib/format";
import { colors, sizes, spacing, typography } from "../theme";
import { StatusBadge, ticketStatusBadge } from "./StatusBadge";

export function TicketRow({
  ticket,
  divider,
  onPress,
}: {
  ticket: MyTicket;
  divider: boolean;
  onPress: () => void;
}) {
  const name = ticketName(ticket);
  const counts = ticketCounts(ticket);
  const validUntil = ticket.status === "ended" ? null : `${yearDate(ticket.valid_until)}까지`;
  const badge = ticketStatusBadge(ticket.status);
  const label = [name, ticket.trainer_name, counts, validUntil, badge.label]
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
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.meta}>{`${ticket.trainer_name} · ${counts}`}</Text>
        {validUntil ? <Text style={styles.meta}>{validUntil}</Text> : null}
      </View>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <StatusBadge label={badge.label} tone={badge.tone} />
      </View>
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
  name: { ...typography.bodyStrong, color: colors.ink },
  meta: { ...typography.caption, color: colors.inkMuted },
});
