// 화면 안 공통 묶음(docs/design.md 3장 Card·ListItem, 5장 오류 한 줄).
import type { ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radii, sizes, spacing, typography } from "../theme";
import { Icon } from "./Icon";

/** Card: 바탕 surface, 테두리 1 line, 모서리 16, 안 여백 16, 줄 묶음 사이 12. 그림자 없음 */
export function Card({
  children,
  onPress,
  style,
}: {
  children: ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  if (!onPress) return <View style={[styles.card, style]}>{children}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, style, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

/** 섹션 제목(title-2) + 오른쪽 글자 버튼(label, '전체 보기') */
export function SectionHeader({
  title,
  count,
  action,
}: {
  title: string;
  count?: number | undefined;
  action?: { label: string; onPress: () => void } | undefined;
}) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionTitleRow}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          {title}
        </Text>
        {count !== undefined ? <Text style={styles.count}>{count}</Text> : null}
      </View>
      {action ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={12}
          onPress={action.onPress}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        >
          <Text style={styles.actionLabel}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** 일부 섹션만 실패했을 때 그 자리 한 줄: "이 부분을 불러오지 못했어요 · 다시 시도" (design 5장) */
export function SectionError({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={styles.errorLine}>
      <Icon name="alert-circle" size={18} color={colors.dangerInk} />
      <Text style={styles.errorText}>이 부분을 불러오지 못했어요 · </Text>
      <Pressable accessibilityRole="button" hitSlop={12} onPress={onRetry}>
        <Text style={styles.errorAction}>다시 시도</Text>
      </Pressable>
    </View>
  );
}

/** 빈 섹션 카드 한 줄 */
export function EmptyLine({ text }: { text: string }) {
  return (
    <Card>
      <Text style={styles.emptyText}>{text}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
    padding: spacing.space4,
    gap: spacing.space3,
  },
  pressed: { opacity: 0.85 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: sizes.touchMin,
  },
  sectionTitleRow: { flexDirection: "row", alignItems: "center", gap: spacing.space2 },
  sectionTitle: { ...typography.title2, color: colors.ink },
  count: { ...typography.label, color: colors.inkMuted },
  action: { minHeight: sizes.touchMin, justifyContent: "center" },
  actionLabel: { ...typography.label, color: colors.primary },
  errorLine: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.space1,
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.radiusMd,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.space4,
  },
  errorText: { ...typography.body, color: colors.dangerInk },
  errorAction: {
    ...typography.bodyStrong,
    color: colors.dangerInk,
    textDecorationLine: "underline",
  },
  emptyText: { ...typography.body, color: colors.inkMuted },
});
