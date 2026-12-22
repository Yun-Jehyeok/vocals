// AppBar(docs/design.md 3장): 높이 56 + safe area. 뒤로 가기(48) + 제목(title-2). 오른쪽 행동 없음.
// 뒤로 가기가 없는 화면(C-04 "가입", T-02 "vocals", #79)은 onBack을 주지 않는다.
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, sizes, spacing, typography } from "../theme";
import { Icon } from "./Icon";

export function AppBar({
  title,
  onBack,
  backDisabled = false,
}: {
  title: string;
  onBack?: () => void;
  /** 뒤로 가기를 잠시 막는다(#169 C-08 탈퇴하는 중) */
  backDisabled?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingTop: insets.top }]}>
      <View style={styles.row}>
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="뒤로 가기"
            accessibilityState={backDisabled ? { disabled: true } : undefined}
            disabled={backDisabled}
            onPress={onBack}
            style={({ pressed }) => [styles.back, pressed && !backDisabled && styles.pressed]}
          >
            <Icon name="chevron-left" color={backDisabled ? colors.inkDisabled : colors.ink} />
          </Pressable>
        ) : (
          <View style={styles.noBack} />
        )}
        <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>
          {title}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.line },
  row: {
    minHeight: sizes.appBar,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.space1,
  },
  back: {
    width: sizes.touchMin,
    height: sizes.touchMin,
    alignItems: "center",
    justifyContent: "center",
  },
  noBack: { width: spacing.space4 },
  pressed: { opacity: 0.85 },
  title: { ...typography.title2, color: colors.ink, flex: 1 },
});
