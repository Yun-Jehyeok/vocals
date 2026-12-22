// PickerField(docs/design.md 3장 #71·#82): 고르는 칸(날짜·시간). TextField와 같은 라벨·상자 52·모서리 10·도움말.
// 상자 안 calendar(시각만 고르는 칸은 clock) 20 + 값 + chevron-down 20. 값 없음은 안내 문구(ink-muted). 오류는 테두리 2 danger.
// 누르면 기기 기본 날짜·시간 선택기: iOS는 BottomSheet 안 선택기 + [고르기], Android는 기기 대화상자.
// mode: datetime(날짜 → 시각, T-15 마감일) · date(날짜만, T-09 시작일·적용일) · time(시각만, T-09 시각, 5분 간격).
// 고른 값은 Asia/Seoul 기준으로 보여 주고 저장한다(design 5장 T-15 마감일): 선택기에 timeZoneName을 준다.
import type { DateTimePickerChangeEvent } from "@react-native-community/datetimepicker";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radii, spacing, typography, withWeight } from "../theme";
import { BottomSheet } from "./BottomSheet";
import { Button } from "./Button";
import type { IconName } from "./Icon";
import { Icon } from "./Icon";

const TIME_ZONE = "Asia/Seoul";

type PickerMode = "datetime" | "date" | "time";
type MinuteInterval = 1 | 2 | 3 | 4 | 5 | 6 | 10 | 12 | 15 | 20 | 30;

interface PickerFieldProps {
  label: string;
  /** 보여 줄 값(없으면 placeholder) */
  valueText: string | null;
  placeholder: string;
  /** 값이 없을 때 읽기 이름에 붙는 말(기본: placeholder). 예: “시각, 고르지 않음” */
  emptyLabel?: string | undefined;
  helper?: string | undefined;
  /** 칸 아래 오류 글(테두리 2 danger). true면 테두리만(오류 글은 부모가 그린다) */
  error?: string | boolean | null | undefined;
  disabled?: boolean;
  /** 지금 고른 값(선택기를 열 때 시작 값) */
  value: Date | null;
  /** 값이 없을 때 선택기를 여는 값(기본: 지금) */
  initialValue?: (() => Date) | undefined;
  mode?: PickerMode;
  minimumDate?: Date | undefined;
  /** 고를 수 있는 마지막 날(#178 회차 날짜: 수강권 valid_until) */
  maximumDate?: Date | undefined;
  minuteInterval?: MinuteInterval | undefined;
  onChange: (value: Date) => void;
}

export function DateTimePickerField({
  label,
  valueText,
  placeholder,
  emptyLabel,
  helper,
  error = null,
  disabled = false,
  value,
  initialValue,
  mode = "datetime",
  minimumDate,
  maximumDate,
  minuteInterval,
  onChange,
}: PickerFieldProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [draft, setDraft] = useState<Date>(() => value ?? initialValue?.() ?? new Date());
  const errorText = typeof error === "string" && error.length > 0 ? error : null;
  const hasError = Boolean(error);

  const open = () => {
    const start = value ?? initialValue?.() ?? new Date();
    if (Platform.OS === "android") {
      const set = (next: (date: Date) => void) => (_event: DateTimePickerChangeEvent, date: Date) =>
        next(date);
      const openTime = (from: Date) =>
        DateTimePickerAndroid.open({
          value: from,
          mode: "time",
          timeZoneName: TIME_ZONE,
          ...(minuteInterval ? { minuteInterval } : {}),
          onValueChange: set(onChange),
        });
      if (mode === "time") {
        openTime(start);
        return;
      }
      DateTimePickerAndroid.open({
        value: start,
        mode: "date",
        timeZoneName: TIME_ZONE,
        ...(minimumDate ? { minimumDate } : {}),
        ...(maximumDate ? { maximumDate } : {}),
        onValueChange: set(mode === "date" ? onChange : openTime),
      });
      return;
    }
    setDraft(start);
    setSheetOpen(true);
  };

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${valueText ?? emptyLabel ?? placeholder}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={open}
        style={({ pressed }) => [
          styles.box,
          hasError && styles.boxError,
          disabled && styles.boxDisabled,
          pressed && styles.pressed,
        ]}
      >
        <Icon name={ICON[mode]} size={20} color={colors.inkMuted} />
        <Text
          style={[styles.value, !valueText && styles.placeholder, disabled && styles.valueDisabled]}
        >
          {valueText ?? placeholder}
        </Text>
        <Icon name="chevron-down" size={20} color={colors.lineControl} />
      </Pressable>
      {errorText ? (
        <Text accessibilityRole="alert" style={[styles.helper, styles.errorText]}>
          {errorText}
        </Text>
      ) : helper ? (
        <Text style={styles.helper}>{helper}</Text>
      ) : null}
      {Platform.OS === "ios" ? (
        <BottomSheet visible={sheetOpen} title={label} onClose={() => setSheetOpen(false)}>
          {sheetOpen ? (
            <DateTimePicker
              value={draft}
              mode={mode}
              display={mode === "time" ? "spinner" : "inline"}
              locale="ko-KR"
              timeZoneName={TIME_ZONE}
              {...(minimumDate ? { minimumDate } : {})}
              {...(maximumDate ? { maximumDate } : {})}
              {...(minuteInterval ? { minuteInterval } : {})}
              onValueChange={(_, date) => setDraft(date)}
            />
          ) : null}
          <Button
            label="고르기"
            onPress={() => {
              setSheetOpen(false);
              onChange(draft);
            }}
          />
        </BottomSheet>
      ) : null}
    </View>
  );
}

const ICON: Record<PickerMode, IconName> = {
  datetime: "calendar",
  date: "calendar",
  time: "clock",
};

const styles = StyleSheet.create({
  field: { gap: spacing.space2 },
  label: { ...withWeight(typography.label, "700"), color: colors.ink },
  box: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space2,
    borderWidth: 1,
    borderColor: colors.lineControl,
    borderRadius: radii.radiusMd,
    paddingHorizontal: spacing.space4,
    backgroundColor: colors.surface,
  },
  boxError: { borderWidth: 2, borderColor: colors.danger },
  boxDisabled: { backgroundColor: colors.surfaceSunken },
  pressed: { opacity: 0.85 },
  value: { ...typography.body, color: colors.ink, flex: 1 },
  placeholder: { color: colors.inkMuted },
  valueDisabled: { color: colors.inkDisabled },
  helper: { ...typography.caption, color: colors.inkMuted },
  errorText: { color: colors.dangerInk },
});
