// InfoRow(docs/design.md 3장, #73): 라벨-값 읽기 전용 줄. 최소 높이 48, 여백 12/16, 줄 사이 1 line.
// 라벨 너비 88·caption ink-muted, 값 body ink(줄바꿈). 누르는 동작 없음. T-08 본인인증 정보.
// 값 자리에 글 대신 다른 것(S-11 내 출결 배지, #179)을 둘 때는 children을 준다.
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { colors, sizes, spacing, typography } from "../theme";

export function InfoRow({
  label,
  value,
  divider,
  children,
}: {
  label: string;
  value?: string;
  divider: boolean;
  children?: ReactNode;
}) {
  return (
    <View style={[styles.row, divider && styles.divider]}>
      <Text style={styles.label}>{label}</Text>
      {children ?? <Text style={styles.value}>{value}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: sizes.touchMin,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.space4,
  },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  label: { ...typography.caption, color: colors.inkMuted, width: 88 },
  value: { ...typography.body, color: colors.ink, flex: 1 },
});
