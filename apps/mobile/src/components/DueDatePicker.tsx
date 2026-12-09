// PickerField(docs/design.md 3장 #71): 고르는 칸(날짜·시간). TextField와 같은 라벨·상자 52·모서리 10·도움말.
// 상자 안 calendar 20 + 값 + chevron-down 20. 값 없음은 안내 문구(ink-muted). 누르면 기기 기본 날짜·시간 선택기.
// 고른 값은 Asia/Seoul 기준으로 보여 주고 저장한다(design 5장 T-15 마감일): 선택기에 timeZoneName을 준다.
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radii, spacing, typography, withWeight } from "../theme";
import { BottomSheet } from "./BottomSheet";
import { Button } from "./Button";
import { Icon } from "./Icon";

const TIME_ZONE = "Asia/Seoul";

interface PickerFieldProps {
  label: string;
  /** 보여 줄 값(없으면 placeholder) */
  valueText: string | null;
  placeholder: string;
  helper?: string | undefined;
  disabled?: boolean;
  /** 지금 고른 값(선택기를 열 때 시작 값) */
  value: Date | null;
  onChange: (value: Date) => void;
}

export function DateTimePickerField({
  label,
  valueText,
  placeholder,
  helper,
  disabled = false,
  value,
  onChange,
}: PickerFieldProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [draft, setDraft] = useState<Date>(() => value ?? new Date());

  const open = () => {
    const start = value ?? new Date();
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        value: start,
        mode: "date",
        timeZoneName: TIME_ZONE,
        onChange: (event, date) => {
          if (event.type !== "set" || !date) return;
          DateTimePickerAndroid.open({
            value: date,
            mode: "time",
            timeZoneName: TIME_ZONE,
            onChange: (timeEvent, time) => {
              if (timeEvent.type === "set" && time) onChange(time);
            },
          });
        },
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
        accessibilityLabel={`${label}, ${valueText ?? placeholder}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={open}
        style={({ pressed }) => [
          styles.box,
          disabled && styles.boxDisabled,
          pressed && styles.pressed,
        ]}
      >
        <Icon name="calendar" size={20} color={colors.inkMuted} />
        <Text style={[styles.value, !valueText && styles.placeholder]}>
          {valueText ?? placeholder}
        </Text>
        <Icon name="chevron-down" size={20} color={colors.lineControl} />
      </Pressable>
      {helper ? <Text style={styles.helper}>{helper}</Text> : null}
      {Platform.OS === "ios" ? (
        <BottomSheet visible={sheetOpen} title={label} onClose={() => setSheetOpen(false)}>
          {sheetOpen ? (
            <DateTimePicker
              value={draft}
              mode="datetime"
              display="inline"
              locale="ko-KR"
              timeZoneName={TIME_ZONE}
              onChange={(_, date) => {
                if (date) setDraft(date);
              }}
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
  boxDisabled: { backgroundColor: colors.surfaceSunken },
  pressed: { opacity: 0.85 },
  value: { ...typography.body, color: colors.ink, flex: 1 },
  placeholder: { color: colors.inkMuted },
  helper: { ...typography.caption, color: colors.inkMuted },
});
