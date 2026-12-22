// T-14 보강 만들기(#178, SCH-08, SCH-03, ATT-02, NOTI-02, design T-14). T-08에서 push, 앱바 “보강 회차 만들기”, 탭바 없음.
// [InlineAlert(서버 오류일 때만)] → 학생 카드 → InfoNote → PickerField 날짜(비어 있음, 오늘 ~ 유효기간) → PickerField 시각(비어 있음)
// → TextField 레슨 길이(분, 처음 값 = 그 수강권 회차의 최근 길이) → 하단 [저장]. 날짜·시각·길이가 비면 [저장] disabled.
// 앱이 먼저 검사한다(지난 시각·길이 10~240·유효기간, 서버를 부르지 않고 칸 오류, 입력값 유지). 저장은 서버 함수 manage-session makeup 한 번.
// 성공하면 T-08로 돌아가 다시 읽고 Toast(만든 일시). no_makeup_left는 InlineAlert + [저장] disabled, not_found는 T-08로 돌아간다.
import {
  MAKEUP_DURATION_MIN_MAX,
  MAKEUP_DURATION_MIN_MIN,
  formatSeoulDate,
  formatSeoulTime12,
  formatSeoulTime24,
  isMakeupDuration,
  seoulDate,
  seoulInstant,
  sessionStartError,
} from "@vocals/shared";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import type { ScrollViewInstance } from "react-native";
import { AccessibilityInfo, ScrollView, StyleSheet, Text, View } from "react-native";
import { useTrainer } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import { DateTimePickerField } from "../../components/DueDatePicker";
import { BottomActions, InlineAlert, TextField } from "../../components/Form";
import { Avatar } from "../../components/Media";
import { InfoNote } from "../../components/Notice";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import { useToast } from "../../components/Toast";
import type { MakeupTarget } from "../../data/sessionManage";
import { loadMakeupTarget, manageSession } from "../../data/sessionManage";
import { initials, ticketName } from "../../lib/format";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { useGoToTrainerTab, useTrainerData } from "../../navigation/TrainerShell";
import { colors, radii, spacing } from "../../theme";
import { Badges, trainerStyles as ts } from "./common";
import {
  exceedsMessage,
  fullDay,
  pickerDateLabel,
  pickerTimeLabel,
  startsAtOf,
} from "./sessionTime";

const PAST_MESSAGE = "지금보다 뒤 시각으로 골라 주세요. 지난 시각으로는 만들 수 없어요.";
const MINUTES_MESSAGE = `${MAKEUP_DURATION_MIN_MIN}~${MAKEUP_DURATION_MIN_MAX}분으로 입력해 주세요.`;
const FAILED_MESSAGE = "보강 회차를 만들지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.";
const NO_LEFT_MESSAGE =
  "남은 횟수가 모두 일정에 잡혀 있어 보강을 만들 수 없어요. 학생 상세로 돌아가 주세요.";

export function MakeupScreen({ ticketId }: { ticketId: string }) {
  const trainer = useTrainer();
  const { client } = useAuth();
  const router = useRouter();
  const goToTab = useGoToTrainerTab();
  const trainerId = trainer?.me.id ?? null;
  // 저장 뒤 데이터 버전이 바뀌어도 이 화면은 다시 읽지 않는다(곧 돌아간다)
  const loader = useLoader(
    async () => {
      if (!client || !trainerId) throw new Error("no client");
      return loadMakeupTarget(client, trainerId, ticketId);
    },
    `${Boolean(client)}:${trainerId}:${ticketId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : goToTab("students"));

  return (
    <View style={ts.detailScreen}>
      <AppBar title="보강 회차 만들기" onBack={back} />
      {loader.state.status === "loading" ? (
        <>
          <View style={ts.fill}>{showSkeleton ? <FormSkeleton /> : null}</View>
          <BottomActions>
            <Button label="저장" disabled onPress={() => undefined} />
          </BottomActions>
        </>
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="수강권 정보를 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : loader.state.data === null ? (
        <StateView
          icon="lock"
          title="보강을 만들 수 없어요"
          description="내 학생의 끝나지 않은 수강권에만 보강을 만들 수 있어요."
        >
          <Button label="돌아가기" variant="secondary" onPress={back} />
        </StateView>
      ) : (
        <MakeupForm target={loader.state.data} onLeave={back} />
      )}
    </View>
  );
}

type SaveState = "idle" | "saving" | "failed" | "no_left";

function MakeupForm({ target, onLeave }: { target: MakeupTarget; onLeave: () => void }) {
  const { client } = useAuth();
  const { changed } = useTrainerData();
  const { showToast } = useToast();
  const [today] = useState(() => seoulDate(new Date()));
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [minutes, setMinutes] = useState(
    target.duration_min !== null ? String(target.duration_min) : "",
  );
  const [fieldError, setFieldError] = useState<{
    date?: string;
    time?: string;
    minutes?: string;
  }>({});
  const [save, setSave] = useState<SaveState>(target.available < 1 ? "no_left" : "idle");
  const sending = useRef(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const saving = save === "saving";
  const validUntil = target.ticket.valid_until;

  const edited = (field: "date" | "time" | "minutes") => {
    setFieldError((prev) => {
      const next = { ...prev };
      delete next[field];
      if (field !== "minutes") {
        delete next.date;
        delete next.time;
      }
      return next;
    });
    if (save === "failed") setSave("idle");
  };

  const canPress =
    date.length > 0 && time.length > 0 && minutes.length > 0 && save !== "no_left" && !saving;

  const showAlert = (next: SaveState) => {
    setSave(next);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    AccessibilityInfo.announceForAccessibility(
      next === "no_left" ? NO_LEFT_MESSAGE : FAILED_MESSAGE,
    );
  };

  const submit = async () => {
    const startsAt = startsAtOf(date, time);
    if (!client || !startsAt || sending.current) return;
    const value = /^\d+$/.test(minutes) ? Number(minutes) : null;
    const errors: typeof fieldError = {};
    if (!isMakeupDuration(value)) errors.minutes = MINUTES_MESSAGE;
    const timeError = sessionStartError({
      starts_at: startsAt,
      now: new Date(),
      valid_until: [validUntil],
    });
    if (timeError === "starts_in_past") errors.time = PAST_MESSAGE;
    if (timeError === "exceeds_valid_until") errors.date = exceedsMessage(validUntil, today);
    setFieldError(errors);
    if (Object.keys(errors).length > 0 || value === null) return;

    sending.current = true;
    setSave("saving");
    const result = await manageSession(client, {
      action: "makeup",
      ticket_id: target.ticket_id,
      starts_at: startsAt,
      duration_min: value,
    });
    sending.current = false;
    if (result.ok) {
      changed();
      showToast(
        `보강 회차를 만들었어요. ${formatSeoulDate(startsAt)} ${formatSeoulTime12(startsAt)}`,
      );
      onLeave();
      return;
    }
    switch (result.error) {
      case "starts_in_past":
        setSave("idle");
        setFieldError({ time: PAST_MESSAGE });
        return;
      case "exceeds_valid_until":
        setSave("idle");
        setFieldError({ date: exceedsMessage(validUntil, today) });
        return;
      case "no_makeup_left":
        showAlert("no_left");
        return;
      case "not_found":
        changed();
        onLeave();
        return;
      default:
        showAlert("failed");
    }
  };

  const alert = save === "failed" ? FAILED_MESSAGE : save === "no_left" ? NO_LEFT_MESSAGE : null;
  return (
    <>
      <ScrollView
        ref={scrollRef}
        style={ts.fill}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {alert ? <InlineAlert text={alert} /> : null}
        <View style={styles.studentCard}>
          <Avatar
            imageUrl={target.profile_image_url}
            text={initials(target.nickname, "start")}
            size={40}
          />
          <View style={ts.fill}>
            <Text style={ts.rowTitle}>{target.nickname}</Text>
            <Text style={ts.meta}>
              {`${ticketName(target.ticket)} · 보강 가능 ${target.available}회`}
            </Text>
          </View>
          <Badges
            badges={[
              target.ticket.status === "active"
                ? { label: "진행 중", tone: "primary" }
                : { label: "일정 대기", tone: "warning" },
            ]}
          />
        </View>
        <InfoNote text="보강 회차는 고정 일정과 따로 하나만 잡혀요. 저장하면 학생에게 알림이 가요." />
        <DateTimePickerField
          label="날짜"
          mode="date"
          value={date ? new Date(seoulInstant(date)) : null}
          valueText={date ? pickerDateLabel(date, today) : null}
          placeholder="날짜를 골라 주세요"
          emptyLabel="고르지 않음"
          initialValue={() => new Date(seoulInstant(today))}
          minimumDate={new Date(seoulInstant(today))}
          maximumDate={new Date(seoulInstant(validUntil))}
          helper={`오늘부터 수강권 유효기간인 ${fullDay(validUntil)}까지 고를 수 있어요.`}
          error={fieldError.date ?? null}
          disabled={saving}
          onChange={(at) => {
            edited("date");
            setDate(seoulDate(at));
          }}
        />
        <DateTimePickerField
          label="시각"
          mode="time"
          value={time ? new Date(seoulInstant(date || today, time)) : null}
          valueText={time ? pickerTimeLabel(time) : null}
          placeholder="시각을 골라 주세요"
          emptyLabel="고르지 않음"
          minuteInterval={5}
          error={fieldError.time ?? null}
          disabled={saving}
          onChange={(at) => {
            edited("time");
            setTime(formatSeoulTime24(at));
          }}
        />
        <TextField
          label="레슨 길이"
          value={minutes}
          onChangeText={(v) => {
            edited("minutes");
            setMinutes(v.trim());
          }}
          placeholder="예: 50"
          helper={`${MAKEUP_DURATION_MIN_MIN}~${MAKEUP_DURATION_MIN_MAX}분. 이 수강권 회차 길이로 채웠어요.`}
          error={fieldError.minutes ?? null}
          keyboardType="number-pad"
          editable={!saving}
          unit="분"
        />
      </ScrollView>
      <BottomActions>
        <Button
          label={saving ? "저장하는 중" : "저장"}
          accessibilityLabel="저장"
          busy={saving}
          disabled={!canPress}
          onPress={() => void submit()}
        />
      </BottomActions>
    </>
  );
}

function FormSkeleton() {
  return (
    <Skeleton style={styles.content}>
      <SkeletonBlock height={66} radius={radii.radiusLg} />
      <SkeletonBlock height={72} radius={radii.radiusMd} />
      <SkeletonBlock height={80} radius={radii.radiusMd} />
      <SkeletonBlock height={80} radius={radii.radiusMd} />
      <SkeletonBlock height={80} radius={radii.radiusMd} />
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.screenX,
    paddingTop: spacing.space4,
    paddingBottom: spacing.space8,
    gap: spacing.space6,
  },
  studentCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.space4,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
  },
});
