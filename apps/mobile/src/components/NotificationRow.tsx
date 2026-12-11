// NotificationRow(docs/design.md 3장 #85): C-06 한 줄, 줄 전체가 버튼.
// 최소 높이 72, 여백 12/20, 줄 사이 1 line. 아이콘 원 40 + 아이콘 20, 가운데 고정 문구(body, 읽지 않음 700·읽음 400)
// + 받은 시각(caption), 오른쪽 [읽지 않음 점 8] + chevron-right 20.
// 라벨 “읽지 않음, 연습 영상에 피드백이 달렸어요, 오늘 오후 7:42” / 읽은 줄은 “읽지 않음, ” 없이.
import { notificationText, UNKNOWN_NOTIFICATION_TEXT } from "@vocals/shared";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radii, spacing, typography, withWeight } from "../theme";
import type { IconName } from "./Icon";
import { Icon } from "./Icon";

/**
 * 종류별 아이콘(design: 숙제 music, 피드백 message, 수강권 ticket, 일정 calendar, 모르는 종류 bell).
 * 아이콘 세트(Feather)에 ticket이 없어 수강권은 credit-card를 쓴다 — 디자인 확인 대상.
 */
const ICONS: Record<string, IconName> = {
  homework_created: "music",
  feedback_added: "message-square",
  ticket_one_left: "credit-card",
  schedule_set: "calendar",
  schedule_changed: "calendar",
};

export function NotificationRow({
  type,
  unread,
  when,
  first,
  onPress,
}: {
  type: string;
  unread: boolean;
  /** 받은 시각 글(“오늘 오후 7:42”) */
  when: string;
  /** 첫 줄이면 위 구분선이 없다 */
  first: boolean;
  onPress: () => void;
}) {
  const text = notificationText(type) ?? UNKNOWN_NOTIFICATION_TEXT;
  const icon = ICONS[type] ?? "bell";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${unread ? "읽지 않음, " : ""}${text}, ${when}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, !first && styles.divider, pressed && styles.pressed]}
    >
      <View style={[styles.iconCircle, unread ? styles.iconUnread : styles.iconRead]}>
        <Icon name={icon} size={20} color={unread ? colors.primaryPressed : colors.inkMuted} />
      </View>
      <View style={styles.main}>
        <Text style={unread ? styles.textUnread : styles.text}>{text}</Text>
        <Text style={styles.when}>{when}</Text>
      </View>
      {unread ? <View style={styles.dot} /> : null}
      <Icon name="chevron-right" size={20} color={colors.lineControl} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.screenX,
    backgroundColor: colors.surface,
  },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  pressed: { backgroundColor: colors.surfaceSunken },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: radii.radiusFull,
    alignItems: "center",
    justifyContent: "center",
  },
  iconUnread: { backgroundColor: colors.primarySoft },
  iconRead: { backgroundColor: colors.neutralSoft },
  main: { flex: 1, gap: 2 },
  text: { ...typography.body, color: colors.ink },
  textUnread: { ...withWeight(typography.body, "700"), color: colors.ink },
  when: { ...typography.caption, color: colors.inkMuted },
  dot: { width: 8, height: 8, borderRadius: radii.radiusFull, backgroundColor: colors.primary },
});
