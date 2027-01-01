// PickerField(docs/design.md 3장 #71·#82): 고르는 칸(날짜·시간). TextField와 같은 라벨·상자 52·모서리 10·도움말.
// 상자 안 calendar(시각만 고르는 칸은 clock) 20 + 값 + chevron-down 20. 값 없음은 안내 문구(ink-muted). 오류는 테두리 2 danger.
// 누르면 기기 기본 날짜·시간 선택기: iOS는 BottomSheet 안 선택기 + [고르기], Android는 기기 대화상자.
// mode: datetime(날짜 → 시각, T-15 마감일) · date(날짜만, T-09 시작일·적용일) · time(시각만, T-09 시각, 5분 간격).
// 고른 값은 Asia/Seoul 기준으로 보여 주고 저장한다(design 5장 T-15 마감일): 선택기에 timeZoneName을 준다.
// 웹(#193, design 3장 PickerField 웹): 칸 모양은 같고, 누르면 BottomSheet 안 브라우저 입력(input date·time, 날짜·시각 두 칸)
//   + caption + [고르기]. [고르기]를 눌러야 값이 바뀐다. 넣은 날짜·시각은 Asia/Seoul로 읽는다(브라우저 시간대와 관계없음).
//   datetimepicker는 웹을 지원하지 않아 부르지 않는다.
import type { DateTimePickerChangeEvent } from "@react-native-community/datetimepicker";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { formatSeoulTime24, seoulDate, seoulInstant } from "@vocals/shared";
import { createElement, useState } from "react";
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
  const [webDraft, setWebDraft] = useState<WebDraft>({ date: "", time: WEB_DEFAULT_TIME });
  const errorText = typeof error === "string" && error.length > 0 ? error : null;
  const hasError = Boolean(error);

  const open = () => {
    if (Platform.OS === "web") {
      const base = initialValue?.() ?? null;
      setWebDraft({
        date: value ? seoulDate(value) : "",
        time: value ? formatSeoulTime24(value) : base ? formatSeoulTime24(base) : WEB_DEFAULT_TIME,
      });
      setSheetOpen(true);
      return;
    }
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
      {Platform.OS === "web" ? (
        <BottomSheet visible={sheetOpen} title={label} onClose={() => setSheetOpen(false)}>
          {sheetOpen ? (
            <WebPickerInputs
              mode={mode}
              draft={webDraft}
              min={minimumDate ? seoulDate(minimumDate) : undefined}
              max={maximumDate ? seoulDate(maximumDate) : undefined}
              onChange={setWebDraft}
            />
          ) : null}
          <Text style={styles.helper}>한국 시간(서울) 기준이에요.</Text>
          <Button
            label="고르기"
            disabled={
              webValue(mode, webDraft, value ?? initialValue?.() ?? null, {
                min: minimumDate,
                max: maximumDate,
              }) === null
            }
            onPress={() => {
              const next = webValue(mode, webDraft, value ?? initialValue?.() ?? null, {
                min: minimumDate,
                max: maximumDate,
              });
              if (!next) return;
              setSheetOpen(false);
              onChange(next);
            }}
          />
        </BottomSheet>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// 웹 입력(#193)
// ---------------------------------------------------------------------------

/** 웹 시트의 입력 값: 날짜 "YYYY-MM-DD"(없으면 ""), 시각 "HH:MM"(24시간) */
interface WebDraft {
  date: string;
  time: string;
}

/** 값이 없을 때 시각 칸(오후 7:00, #82와 같음) */
const WEB_DEFAULT_TIME = "19:00";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * 웹 입력 값 → 고른 순간. 넣지 않은 부분(date 모드의 시각, time 모드의 날짜)은 지금 값(없으면 시작 값, 그것도 없으면
 * 오늘 0시)의 서울 날짜·시각을 쓴다. 형식이 틀리거나 날짜가 min·max(서울 날짜) 밖이면 null.
 */
function webValue(
  mode: PickerMode,
  draft: WebDraft,
  base: Date | null,
  range: { min?: Date | undefined; max?: Date | undefined },
): Date | null {
  const time = draft.time.slice(0, 5);
  const date = mode === "time" ? seoulDate(base ?? new Date()) : draft.date.trim();
  const at = mode === "date" ? (base ? formatSeoulTime24(base) : "00:00") : time;
  if (!DATE_RE.test(date) || !TIME_RE.test(at)) return null;
  if (mode !== "time") {
    if (range.min && date < seoulDate(range.min)) return null;
    if (range.max && date > seoulDate(range.max)) return null;
  }
  const next = new Date(seoulInstant(date, at));
  return Number.isNaN(next.getTime()) ? null : next;
}

/** 브라우저 입력 칸(react-native-web가 그리는 host 요소). TextField 상자와 같은 52·모서리 10·글자 16 */
function webInput(props: {
  type: "date" | "time";
  label: string;
  value: string;
  min?: string | undefined;
  max?: string | undefined;
  step?: number;
  onValue: (value: string) => void;
}) {
  return createElement("input", {
    type: props.type,
    "aria-label": props.label,
    value: props.value,
    ...(props.min ? { min: props.min } : {}),
    ...(props.max ? { max: props.max } : {}),
    ...(props.step ? { step: props.step } : {}),
    onChange: (event: { target: { value: string } }) => props.onValue(event.target.value),
    style: WEB_INPUT_STYLE,
  });
}

function WebPickerInputs({
  mode,
  draft,
  min,
  max,
  onChange,
}: {
  mode: PickerMode;
  draft: WebDraft;
  min: string | undefined;
  max: string | undefined;
  onChange: (next: WebDraft) => void;
}) {
  return (
    <View style={styles.webInputs}>
      {mode !== "time" ? (
        <View style={styles.field}>
          <Text style={styles.label}>날짜</Text>
          {webInput({
            type: "date",
            label: "날짜",
            value: draft.date,
            min,
            max,
            onValue: (date) => onChange({ ...draft, date }),
          })}
        </View>
      ) : null}
      {mode !== "date" ? (
        <View style={styles.field}>
          <Text style={styles.label}>시각</Text>
          {webInput({
            type: "time",
            label: "시각",
            value: draft.time,
            step: 300,
            onValue: (time) => onChange({ ...draft, time }),
          })}
        </View>
      ) : null}
    </View>
  );
}

/** 브라우저 input의 CSS(react-native 스타일이 아니라 DOM 스타일) */
const WEB_INPUT_STYLE = {
  boxSizing: "border-box",
  width: "100%",
  height: 52,
  borderRadius: radii.radiusMd,
  border: `1px solid ${colors.lineControl}`,
  backgroundColor: colors.surface,
  color: colors.ink,
  padding: `0 ${spacing.space4}px`,
  fontSize: 16,
  fontFamily: "inherit",
} as const;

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
  webInputs: { gap: spacing.space4 },
});
