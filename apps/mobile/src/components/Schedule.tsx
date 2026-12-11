// 고정 일정 입력 부품(docs/design.md 3장, #82): WeekdayPicker · ScheduleSlotRow.
import { formatSeoulTime12, formatSeoulTime24, seoulDate, seoulInstant } from "@vocals/shared";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radii, sizes, spacing, typography, withWeight } from "../theme";
import { DateTimePickerField } from "./DueDatePicker";
import { Icon } from "./Icon";

/** 시각 선택기를 처음 열면 놓는 시각(design 5장 #82: 레슨이 많은 오후 7:00) */
const DEFAULT_SLOT_TIME = "19:00";
const HH_MM = /^\d{2}:\d{2}$/;

/** "HH:MM"(Asia/Seoul) → 오늘 그 시각의 Date(선택기 값) */
function slotTimeDate(time: string): Date {
  return new Date(seoulInstant(seoulDate(new Date()), time));
}

/** 일요일부터(요일 0 = 일) */
export const WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"] as const;

/**
 * WeekdayPicker: 한 줄에 요일 하나 고르기. 칩 7개가 줄 너비를 똑같이 나눔(사이 4), 높이 48, 모서리 10, 글자 16.
 * 꺼짐 surface + 1 line-control + ink 500, 켜짐 2 primary + primary-soft + primary-pressed 굵게, 오류 줄은 켜진 칩 테두리 danger.
 * 켜진 칩을 다시 눌러도 꺼지지 않는다. 묶음 radiogroup, 칩 radio + accessibilityState selected·checked, 칩 읽기 이름 “월요일”.
 */
export function WeekdayPicker({
  label,
  value,
  onChange,
  error = false,
  disabled = false,
}: {
  /** 묶음 읽기 이름(“요일·시각 1 요일”) */
  label: string;
  value: number | null;
  onChange: (weekday: number) => void;
  error?: boolean;
  disabled?: boolean;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.weekdays}>
      {WEEKDAY_LABELS.map((day, weekday) => {
        const on = value === weekday;
        return (
          <Pressable
            key={day}
            accessibilityRole="radio"
            accessibilityLabel={`${day}요일`}
            accessibilityState={{ selected: on, checked: on, disabled }}
            disabled={disabled}
            onPress={() => {
              if (!on) onChange(weekday);
            }}
            style={({ pressed }) => [
              styles.chip,
              on ? styles.chipOn : styles.chipOff,
              on && error ? styles.chipError : null,
              disabled && styles.chipDisabled,
              pressed && styles.pressed,
            ]}
          >
            <Text maxFontSizeMultiplier={1.5} style={on ? styles.chipTextOn : styles.chipText}>
              {day}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export interface SlotDraft {
  /** 줄을 구분하는 값(화면 key). 줄 번호와 다르다 */
  key: number;
  weekday: number | null;
  /** "HH:MM"(24시간) */
  time: string;
}

/**
 * ScheduleSlotRow: 고정 일정의 요일·시각 한 줄. 카드(surface, 1 line, 모서리 16, 여백 12/16/16, 사이 12):
 * 머리 “요일·시각 n” + 삭제(줄이 2개 이상일 때만) → WeekdayPicker → “시각” PickerField(clock, 5분 간격, 처음 오후 7:00) → 오류(alert 16 + caption danger-ink).
 */
export function ScheduleSlotRow({
  index,
  slot,
  removable,
  disabled,
  error,
  onChange,
  onRemove,
}: {
  index: number;
  slot: SlotDraft;
  removable: boolean;
  disabled: boolean;
  error: string | null;
  onChange: (next: SlotDraft) => void;
  onRemove: () => void;
}) {
  const name = `요일·시각 ${index + 1}`;
  return (
    <View accessibilityLabel={name} style={styles.row}>
      <View style={styles.rowHead}>
        <Text style={styles.rowTitle}>{name}</Text>
        {removable ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${name} 삭제`}
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={onRemove}
            style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
          >
            <Icon name="trash-2" size={20} color={colors.inkMuted} />
          </Pressable>
        ) : null}
      </View>
      <WeekdayPicker
        label={`${name} 요일`}
        value={slot.weekday}
        error={Boolean(error)}
        disabled={disabled}
        onChange={(weekday) => onChange({ ...slot, weekday })}
      />
      <DateTimePickerField
        label="시각"
        mode="time"
        minuteInterval={5}
        value={HH_MM.test(slot.time) ? slotTimeDate(slot.time) : null}
        initialValue={() => slotTimeDate(DEFAULT_SLOT_TIME)}
        valueText={HH_MM.test(slot.time) ? formatSeoulTime12(slotTimeDate(slot.time)) : null}
        placeholder="시각을 골라 주세요"
        emptyLabel="고르지 않음"
        disabled={disabled}
        error={Boolean(error)}
        onChange={(at) => onChange({ ...slot, time: formatSeoulTime24(at) })}
      />
      {error ? (
        <View style={styles.error}>
          <Icon name="alert-circle" size={16} color={colors.dangerInk} />
          <Text accessibilityRole="alert" style={styles.errorText}>
            {error}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  weekdays: { flexDirection: "row", gap: spacing.space1 },
  chip: {
    flex: 1,
    minWidth: 0,
    minHeight: sizes.touchMin,
    borderRadius: radii.radiusMd,
    alignItems: "center",
    justifyContent: "center",
  },
  chipOff: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.lineControl },
  chipOn: { backgroundColor: colors.primarySoft, borderWidth: 2, borderColor: colors.primary },
  chipError: { borderColor: colors.danger },
  chipDisabled: { opacity: 0.6 },
  chipText: { ...withWeight(typography.body, "500"), color: colors.ink },
  chipTextOn: { ...withWeight(typography.body, "700"), color: colors.primaryPressed },
  row: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
    paddingTop: spacing.space3,
    paddingHorizontal: spacing.space4,
    paddingBottom: spacing.space4,
    gap: spacing.space3,
  },
  rowHead: { flexDirection: "row", alignItems: "center", minHeight: sizes.touchMin },
  rowTitle: { ...withWeight(typography.label, "700"), color: colors.ink, flex: 1 },
  remove: {
    width: sizes.touchMin,
    height: sizes.touchMin,
    alignItems: "center",
    justifyContent: "center",
    marginRight: -spacing.space3,
  },
  error: { flexDirection: "row", alignItems: "flex-start", gap: spacing.space1 },
  errorText: { ...typography.caption, color: colors.dangerInk, flex: 1 },
  pressed: { opacity: 0.85 },
});
