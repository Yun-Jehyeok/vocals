// AttendanceChoice(docs/design.md 3장, #73): 학생 한 명의 출결 고르기 줄.
// 안 여백 16, 줄 사이 1 line. 위: 사진 40 + 닉네임(body-strong) + 메타(caption). 아래: 고르기 버튼 2개(사이 8, 높이 48,
// 모서리 10, 글자 16). 꺼짐 surface + 1 line-control + ink 500. 켜짐 2 테두리 + soft 바탕 + 굵게 + check 18.
// 기록할 수 없는 줄은 버튼 없이 오른쪽 StatusBadge만. 묶음 radiogroup(“닉네임 출결”), 버튼 radio + checked, 글자는 값 하나.
import type { AttendanceStatus } from "@vocals/shared";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radii, sizes, spacing, typography, withWeight } from "../theme";
import { Icon } from "./Icon";
import { Avatar } from "./Media";
import type { BadgeTone } from "./StatusBadge";
import { StatusBadge } from "./StatusBadge";

/** 고르기 버튼 글자(design 3장 출결 배지 글자와 같다) */
export const ATTENDANCE_CHOICE_LABELS: Partial<Record<AttendanceStatus, string>> = {
  present: "출석",
  absent: "결석",
  makeup: "보강",
};

/** 켜진 버튼 색: 출석 success, 결석 danger, 보강 primary */
const ON_COLORS: Partial<
  Record<AttendanceStatus, { border: string; background: string; ink: string }>
> = {
  present: { border: colors.successInk, background: colors.successSoft, ink: colors.successInk },
  absent: { border: colors.dangerInk, background: colors.dangerSoft, ink: colors.dangerInk },
  makeup: { border: colors.primary, background: colors.primarySoft, ink: colors.primaryPressed },
};

interface AttendanceChoiceProps {
  nickname: string;
  avatarText: string;
  meta: string;
  divider: boolean;
  /** 고를 수 있는 값(selectableAttendances). 없으면 badge만 */
  options?: readonly AttendanceStatus[] | undefined;
  value?: AttendanceStatus | null;
  onChange?: (value: AttendanceStatus) => void;
  disabled?: boolean;
  badge?: { label: string; tone: BadgeTone } | null | undefined;
}

export function AttendanceChoice({
  nickname,
  avatarText,
  meta,
  divider,
  options,
  value = null,
  onChange,
  disabled = false,
  badge,
}: AttendanceChoiceProps) {
  const choosable = Boolean(options && options.length > 0);
  return (
    <View style={[styles.row, divider && styles.divider]}>
      <View style={styles.top}>
        <Avatar imageUrl={null} text={avatarText} size={sizes.avatarSm} />
        <View style={styles.names}>
          <Text style={styles.nickname}>{nickname}</Text>
          <Text style={styles.meta}>{meta}</Text>
        </View>
        {!choosable && badge ? <StatusBadge label={badge.label} tone={badge.tone} /> : null}
      </View>
      {choosable ? (
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={`${nickname} 출결`}
          style={styles.choices}
        >
          {options?.map((option) => {
            const checked = value === option;
            const on = checked ? ON_COLORS[option] : undefined;
            return (
              <Pressable
                key={option}
                accessibilityRole="radio"
                accessibilityState={{ checked, disabled }}
                disabled={disabled}
                onPress={() => onChange?.(option)}
                style={({ pressed }) => [
                  styles.choice,
                  on && { borderWidth: 2, borderColor: on.border, backgroundColor: on.background },
                  pressed && !disabled && styles.pressed,
                ]}
              >
                {on ? <Icon name="check" size={18} color={on.ink} /> : null}
                <Text
                  style={[styles.choiceLabel, on && { ...styles.choiceLabelOn, color: on.ink }]}
                >
                  {ATTENDANCE_CHOICE_LABELS[option]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { padding: spacing.space4, gap: spacing.space3, backgroundColor: colors.surface },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  top: { flexDirection: "row", alignItems: "center", gap: spacing.space3 },
  names: { flex: 1, gap: 2 },
  nickname: { ...typography.bodyStrong, color: colors.ink },
  meta: { ...typography.caption, color: colors.inkMuted },
  choices: { flexDirection: "row", gap: spacing.space2 },
  choice: {
    flex: 1,
    minHeight: sizes.buttonMd,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: radii.radiusMd,
    borderWidth: 1,
    borderColor: colors.lineControl,
    backgroundColor: colors.surface,
  },
  choiceLabel: { ...withWeight(typography.body, "500"), color: colors.ink },
  choiceLabelOn: withWeight(typography.body, "700"),
  pressed: { opacity: 0.85 },
});
