// BottomSheet(docs/design.md 3장·5장): 뒤 sheet-scrim, 시트 surface·위 모서리 16·손잡이 40×4,
// 제목 title-2 + 닫기 48, 최대 높이 80%. 여러 값 시트는 [초기화][적용], 한 값 시트는 고르면 바로 닫힌다.
// 바탕 누르기·뒤로 가기로 닫는다. 웹에서는 시트 판이 한 단(web-max-width) 폭·가운데(#194).
import type { ReactNode } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radii, sizes, spacing, typography } from "../theme";
import { Button } from "./Button";
import { Icon } from "./Icon";

interface BottomSheetProps {
  visible: boolean;
  /** 빈 글이면 제목 줄 없이 닫기만(#84 ProfileSheet) */
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** 여러 값 시트의 [초기화][적용] */
  footer?: { onReset: () => void; onApply: () => void };
}

export function BottomSheet({ visible, title, onClose, children, footer }: BottomSheetProps) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="시트 닫기"
          onPress={onClose}
          style={styles.scrim}
        />
        <View
          style={[
            styles.sheet,
            Platform.OS === "web" && styles.sheetWeb,
            { paddingBottom: insets.bottom + spacing.space4 },
          ]}
        >
          <View style={styles.handle} />
          <View style={styles.header}>
            {title ? (
              <Text accessibilityRole="header" style={styles.title}>
                {title}
              </Text>
            ) : (
              <View style={styles.titleSpacer} />
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="닫기"
              onPress={onClose}
              style={styles.close}
            >
              <Icon name="x" color={colors.ink} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.body}>{children}</ScrollView>
          {footer ? (
            <View style={styles.footer}>
              <View style={styles.footerButton}>
                <Button label="초기화" variant="secondary" onPress={footer.onReset} />
              </View>
              <View style={styles.footerButton}>
                <Button label="적용" onPress={footer.onApply} />
              </View>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

/** 라디오 줄(56). 한 값 시트·가격대 시트 */
export function RadioRow({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.radioRow, pressed && styles.pressed]}
    >
      <Text style={[styles.radioLabel, selected && styles.radioLabelSelected]}>{label}</Text>
      <View style={[styles.radio, selected && styles.radioSelected]}>
        {selected ? <View style={styles.radioDot} /> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: colors.sheetScrim },
  sheet: {
    maxHeight: "80%",
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.radiusLg,
    borderTopRightRadius: radii.radiusLg,
    paddingTop: spacing.space2,
  },
  // #194 웹: Modal은 한 단 밖(body)에 그려지므로 시트 판을 한 단과 같은 폭·가운데에 둔다(design.md 2.7). 뒤 scrim은 창 전체
  sheetWeb: { width: "100%", maxWidth: sizes.webMaxWidth, alignSelf: "center" },
  handle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.line,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: spacing.screenX,
    paddingRight: spacing.space2,
    minHeight: sizes.touchMin + spacing.space2,
  },
  title: { ...typography.title2, color: colors.ink, flex: 1 },
  titleSpacer: { flex: 1 },
  close: {
    width: sizes.touchMin,
    height: sizes.touchMin,
    alignItems: "center",
    justifyContent: "center",
  },
  body: { paddingHorizontal: spacing.screenX, paddingBottom: spacing.space4, gap: spacing.space2 },
  footer: {
    flexDirection: "row",
    gap: spacing.space3,
    paddingHorizontal: spacing.screenX,
    paddingTop: spacing.space3,
  },
  footerButton: { flex: 1 },
  radioRow: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pressed: { opacity: 0.85 },
  radioLabel: { ...typography.body, color: colors.ink },
  radioLabelSelected: { ...typography.bodyStrong },
  radio: {
    width: 22,
    height: 22,
    borderRadius: radii.radiusFull,
    borderWidth: 2,
    borderColor: colors.lineControl,
    alignItems: "center",
    justifyContent: "center",
  },
  radioSelected: { borderColor: colors.primary },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.primary,
  },
});
