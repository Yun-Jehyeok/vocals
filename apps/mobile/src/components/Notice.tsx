// 링크 공유 부품(docs/design.md 3장, #81): LinkBox · InfoNote.
import { StyleSheet, Text, View } from "react-native";
import { colors, radii, spacing, typography } from "../theme";
import type { IconName } from "./Icon";
import { Icon } from "./Icon";

/**
 * LinkBox: 복사·공유할 링크 한 줄. surface-sunken, 모서리 10, 여백 14/16, link 20(primary) + 링크 글자 body-strong ink.
 * 링크는 줄바꿈(말줄임·축소 없음), 길게 눌러 선택. 누르는 동작 없음(복사는 [링크 복사]).
 */
export function LinkBox({ link }: { link: string }) {
  return (
    <View style={styles.linkBox}>
      <Icon name="link" size={20} color={colors.primary} />
      <Text selectable style={styles.linkText}>
        {link}
      </Text>
    </View>
  );
}

/**
 * InfoNote: 오류가 아닌 도움 안내 상자. primary-soft, 모서리 10, 여백 12/16, info 20 + body primary-pressed. 닫기 없음.
 * 아이콘은 바꿀 수 있다(S-11 채팅 안내는 message, #179)
 */
export function InfoNote({ text, icon = "info" }: { text: string; icon?: IconName }) {
  return (
    <View style={styles.note}>
      <Icon name={icon} size={20} color={colors.primaryPressed} />
      <Text style={styles.noteText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  linkBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.space2,
    backgroundColor: colors.surfaceSunken,
    borderRadius: radii.radiusMd,
    paddingVertical: 14,
    paddingHorizontal: spacing.space4,
  },
  linkText: { ...typography.bodyStrong, color: colors.ink, flex: 1, flexWrap: "wrap" },
  note: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.space2,
    backgroundColor: colors.primarySoft,
    borderRadius: radii.radiusMd,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.space4,
  },
  noteText: { ...typography.body, color: colors.primaryPressed, flex: 1 },
});
