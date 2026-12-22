// T-12 일정 변경 시트(#178, SCH-03, design T-12 “일정 변경 시트”). BottomSheet “회차 일정 바꾸기”.
// caption “지금: …” → PickerField 날짜(처음 값 = 지금 회차 날짜, 오늘 ~ 유효기간) → PickerField 시각(처음 값 = 지금 시작 시각)
// → InfoNote → [저장](값이 지금과 같으면 disabled). 끝 시각은 서버가 원래 길이만큼 옮긴다(ends_at은 보내지 않는다).
// 앱이 먼저 검사한다(지금 이후·유효기간, 누른 순간·Asia/Seoul). 서버 starts_in_past·exceeds_valid_until도 같은 칸 오류.
// not_changeable·not_found는 부모가 시트를 닫고 다시 불러와 안내한다. 그 밖·연결 오류는 시트 맨 위 InlineAlert(입력값 유지).
import {
  formatSeoulDate,
  formatSeoulTime24,
  seoulDate,
  seoulInstant,
  sessionStartError,
} from "@vocals/shared";
import { useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, Text, View } from "react-native";
import { useAuth } from "../../auth/AuthProvider";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { DateTimePickerField } from "../../components/DueDatePicker";
import { InlineAlert } from "../../components/Form";
import { InfoNote } from "../../components/Notice";
import type { TrainerSession } from "../../data/trainer";
import { manageSession } from "../../data/sessionManage";
import { minutesBetween, timeRange } from "../../lib/format";
import { colors, spacing, typography } from "../../theme";
import {
  earliestValidUntil,
  exceedsMessage,
  fullDay,
  pickerDateLabel,
  pickerTimeLabel,
  startsAtOf,
} from "./sessionTime";

export type RescheduleOutcome = "saved" | "stale";

const PAST_MESSAGE = "지금보다 뒤 시각으로 골라 주세요. 지난 시각으로는 옮길 수 없어요.";
const FAILED_MESSAGE = "일정을 바꾸지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.";

export function RescheduleSheet({
  session,
  onClose,
  onDone,
}: {
  session: TrainerSession;
  onClose: () => void;
  /** saved: 바꿈 · stale: 바꿀 수 없는 회차(not_changeable·not_found) */
  onDone: (outcome: RescheduleOutcome) => void;
}) {
  return (
    <BottomSheet visible title="회차 일정 바꾸기" onClose={onClose}>
      <RescheduleForm session={session} onDone={onDone} />
    </BottomSheet>
  );
}

function RescheduleForm({
  session,
  onDone,
}: {
  session: TrainerSession;
  onDone: (outcome: RescheduleOutcome) => void;
}) {
  const { client } = useAuth();
  const [today] = useState(() => seoulDate(new Date()));
  const initialDate = seoulDate(session.starts_at);
  const initialTime = formatSeoulTime24(session.starts_at);
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState(initialTime);
  const [fieldError, setFieldError] = useState<"past" | "exceeds" | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);

  const validUntil = session.attendees
    .map((a) => a.ticket?.valid_until)
    .filter((v): v is string => typeof v === "string");
  const lastDay = earliestValidUntil(validUntil);
  const unchanged = date === initialDate && time === initialTime;

  const edited = () => {
    setFieldError(null);
    setFailed(false);
  };

  const save = async () => {
    const startsAt = startsAtOf(date, time);
    if (!client || !startsAt || sending.current) return;
    const local = sessionStartError({
      starts_at: startsAt,
      now: new Date(),
      valid_until: validUntil,
    });
    if (local) {
      setFieldError(local === "starts_in_past" ? "past" : "exceeds");
      return;
    }
    sending.current = true;
    setSaving(true);
    setFailed(false);
    const result = await manageSession(client, {
      action: "reschedule",
      session_id: session.id,
      starts_at: startsAt,
    });
    sending.current = false;
    setSaving(false);
    if (result.ok) {
      onDone("saved");
      return;
    }
    if (result.error === "starts_in_past") setFieldError("past");
    else if (result.error === "exceeds_valid_until") setFieldError("exceeds");
    else if (result.error === "not_changeable" || result.error === "not_found") onDone("stale");
    else {
      setFailed(true);
      AccessibilityInfo.announceForAccessibility(FAILED_MESSAGE);
    }
  };

  const minutes = minutesBetween(session.starts_at, session.ends_at);
  return (
    <View style={styles.form}>
      {failed ? <InlineAlert text={FAILED_MESSAGE} /> : null}
      <Text style={styles.caption}>
        {`지금: ${formatSeoulDate(session.starts_at)} ${timeRange(session.starts_at, session.ends_at)} · ${minutes}분`}
      </Text>
      <DateTimePickerField
        label="날짜"
        mode="date"
        value={new Date(seoulInstant(date))}
        valueText={pickerDateLabel(date, today)}
        placeholder="날짜를 골라 주세요"
        minimumDate={new Date(seoulInstant(today))}
        maximumDate={lastDay ? new Date(seoulInstant(lastDay)) : undefined}
        helper={lastDay ? `수강권 유효기간인 ${fullDay(lastDay)}까지 고를 수 있어요.` : undefined}
        error={fieldError === "exceeds" && lastDay ? exceedsMessage(lastDay, today) : null}
        disabled={saving}
        onChange={(at) => {
          edited();
          setDate(seoulDate(at));
        }}
      />
      <DateTimePickerField
        label="시각"
        mode="time"
        value={new Date(seoulInstant(date, time))}
        valueText={pickerTimeLabel(time)}
        placeholder="시각을 골라 주세요"
        minuteInterval={5}
        helper="레슨 길이는 그대로예요. 끝나는 시각도 함께 바뀌어요."
        error={fieldError === "past" ? PAST_MESSAGE : null}
        disabled={saving}
        onChange={(at) => {
          edited();
          setTime(formatSeoulTime24(at));
        }}
      />
      <InfoNote text="저장하면 학생에게 일정이 바뀌었다는 알림이 가요." />
      <Button
        label={saving ? "저장하는 중" : "저장"}
        accessibilityLabel="저장"
        busy={saving}
        disabled={unchanged || saving}
        onPress={() => void save()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.space4, paddingTop: spacing.space1 },
  caption: { ...typography.caption, color: colors.inkMuted },
});
