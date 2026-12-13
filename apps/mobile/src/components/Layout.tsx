// 화면 안 공통 묶음(docs/design.md 3장 Card·ListItem, 5장 오류 한 줄, 13장 safe area).
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radii, sizes, spacing, typography } from "../theme";
import { Icon } from "./Icon";

/**
 * 아래 여백 + 아래쪽 안전 영역(#105, NFR-01, design 13장 "하단 고정 영역에 safe area를 더한다").
 * - 하단 고정 바·탭바 없이 스크롤로 끝나는 화면: 스크롤 콘텐츠의 아래 여백(base, 보통 space8)에 insets.bottom을 더한다.
 *   Android edge-to-edge에서 마지막 내용이 시스템 내비게이션 바에 가리지 않게 한다.
 * - 하단 고정 영역(입력창 등): 그 영역의 아래 padding(base, 보통 space3)에 더한다.
 * - hasBottomBar: 아래에 고정 바(BottomActions·화면의 bottomBar·TabBar·입력 영역)가 있으면 그 바가 이미 더하므로
 *   스크롤에는 다시 더하지 않는다(base 그대로).
 */
export function safeBottomPadding(base: number, insetBottom: number, hasBottomBar = false): number {
  return hasBottomBar ? base : base + Math.max(0, insetBottom);
}

/** safeBottomPadding을 지금 기기의 아래쪽 안전 영역으로 계산한 style 조각 */
export function useSafeBottomPadding(
  base: number,
  hasBottomBar = false,
): { paddingBottom: number } {
  const insets = useSafeAreaInsets();
  return { paddingBottom: safeBottomPadding(base, insets.bottom, hasBottomBar) };
}

/**
 * Android에서 키보드가 떠 있는가(#116, NFR-01). iOS는 늘 false라 iOS 동작은 그대로다.
 * Android(edge-to-edge)는 keyboardWill*을 보내지 않으므로 keyboardDidShow·keyboardDidHide를 듣는다.
 * 높이 0인 keyboardDidShow(떠 있는 키보드 등)는 아래를 덮지 않으므로 떠 있지 않은 것으로 본다.
 */
export function useAndroidKeyboardShown(): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (Platform.OS !== "android") return undefined;
    const subs = [
      Keyboard.addListener("keyboardDidShow", (e) =>
        setShown((e?.endCoordinates?.height ?? 0) > 0),
      ),
      Keyboard.addListener("keyboardDidHide", () => setShown(false)),
    ];
    return () => subs.forEach((s) => s.remove());
  }, []);
  return shown;
}

/**
 * 키보드 위에 붙는 하단 고정 입력(ChatComposer·FeedbackComposer)의 아래 padding(#105·#116).
 * 평소에는 base + insets.bottom. Android에서 키보드가 떠 있으면 KeyboardAvoidingView가 키보드(+ 내비게이션 바)
 * 높이만큼 이미 올려 주므로 안전 영역을 다시 더하지 않고 base만 둔다. 키보드가 내려가면 원래대로 돌아온다.
 */
export function useComposerBottomPadding(base: number): { paddingBottom: number } {
  const insets = useSafeAreaInsets();
  const keyboardShown = useAndroidKeyboardShown();
  return { paddingBottom: safeBottomPadding(base, insets.bottom, keyboardShown) };
}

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
