// AppBar(docs/design.md 3장): 높이 56 + safe area. 뒤로 가기(48) + 제목(title-2). 오른쪽 행동 없음.
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, sizes, spacing, typography } from "../theme";
import { Icon } from "./Icon";

export function AppBar({ title, onBack }: { title: string; onBack: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingTop: insets.top }]}>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="뒤로 가기"
          onPress={onBack}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}
        >
          <Icon name="chevron-left" color={colors.ink} />
        </Pressable>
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
  pressed: { opacity: 0.85 },
  title: { ...typography.title2, color: colors.ink, flex: 1 },
});
