// T-09 고정 일정 입력·수정과 파일럿 수강권 발급(#82, SCH-01, SCH-03, SCH-04, PLT-03, PLT-04, PLT-05, design T-09). 탭바 없음.
// 세 모드: 발급(수강권 없는 파일럿 학생, 횟수·레슨 길이·시작일·요일·시각) · 첫 일정(결제한 waiting_schedule 1:1 정기권, 시작일·요일·시각)
// · 수정(active 1:1 정기권, 적용일·요일·시각, 지금 일정을 채워 보인다).
// 위에서부터 [InlineAlert(서버 오류)] → 학생 카드 → InfoNote → (첫 일정·수정) 수강권 InfoRow → 입력 칸 → 요일·시각 → 하단 고정 버튼.
// 저장 흐름(design 5장 #82): 칸 검사(실패면 칸 오류만, 서버 호출 없음) → 저장 중(모두 disabled) → 성공하면 들어온 화면으로 돌아가
// 다시 읽고 토스트 2초. 유효기간 넘음·파일럿 아님은 같은 화면 InlineAlert(입력값 유지), 연결·서버 오류는 [다시 시도](같은 body),
// 이미 발급됨·대상 없음은 안내 없이 돌아가 다시 읽는다. 금액·수수료율·상태·유효기간은 보내지 않는다(서버가 정한다).
//
// 시작일·적용일·시각은 design 3장 PickerField(기기 선택기)다. 칸에는 “11월 23일 (월)”·“오후 7:00”(Asia/Seoul),
// 보내는 값은 "YYYY-MM-DD"·"HH:MM"(design 5장 #82 날짜·시각 표시).
import type { FixedScheduleSlot } from "@vocals/shared";
import {
  PILOT_DURATION_MIN_MAX,
  PILOT_DURATION_MIN_MIN,
  PILOT_SESSION_COUNT_MAX,
  PILOT_SESSION_COUNT_MIN,
  duplicateSlotRows,
  formatSeoulDate,
  formatSeoulMonthDay,
  isDateString,
  isSlotTime,
  sameSlotSet,
  seoulDate,
  seoulInstant,
  seoulParts,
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
import { InfoRow } from "../../components/InfoRow";
import { Avatar } from "../../components/Media";
import { InfoNote } from "../../components/Notice";
import type { SlotDraft } from "../../components/Schedule";
import { ScheduleSlotRow } from "../../components/Schedule";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import type { BadgeTone } from "../../components/StatusBadge";
import { useToast } from "../../components/Toast";
import type {
  FixedScheduleBody,
  SaveScheduleResult,
  ScheduleTarget,
  TicketTarget,
} from "../../data/fixedSchedule";
import {
  loadIssueTarget,
  loadTicketTarget,
  saveFixedSchedule,
  seoulToday,
} from "../../data/fixedSchedule";
import { initials, ticketName } from "../../lib/format";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { useGoToTrainerTab, useTrainerData } from "../../navigation/TrainerShell";
import { colors, radii, spacing, typography, withWeight } from "../../theme";
import { Badges, trainerStyles as ts } from "./common";

type Mode = ScheduleTarget["mode"];

const TITLE: Record<Mode, string> = {
  issue: "수강권 발급",
  first: "일정 입력",
  change: "일정 수정",
};
const SAVE_LABEL: Record<Mode, string> = {
  issue: "수강권 발급",
  first: "일정 저장",
  change: "수정 저장",
};
const SAVING_LABEL: Record<Mode, string> = {
  issue: "발급하는 중",
  first: "저장하는 중",
  change: "저장하는 중",
};
const DONE_TOAST: Record<Mode, string> = {
  issue: "수강권을 발급했어요",
  first: "일정을 저장했어요",
  change: "일정을 바꿨어요",
};
const EXCEEDS: Record<Mode, string> = {
  issue: "유효기간 안에 회차를 다 만들 수 없어요. 횟수를 줄이거나 요일·시각을 더해 주세요.",
  first: "유효기간 안에 회차를 다 만들 수 없어요. 요일·시각을 더하거나 시작일을 앞당겨 주세요.",
  change: "유효기간 안에 회차를 다 만들 수 없어요. 요일·시각을 더하거나 적용일을 앞당겨 주세요.",
};
const NOT_PILOT = "파일럿이 끝나 무료 수강권을 발급할 수 없어요.";
const FAILED: Record<Mode, string> = {
  issue: "수강권을 발급하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.",
  first: "일정을 저장하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.",
  change: "일정을 저장하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.",
};
const MSG = {
  count: `${PILOT_SESSION_COUNT_MIN}~${PILOT_SESSION_COUNT_MAX}회로 입력해 주세요.`,
  minutes: `${PILOT_DURATION_MIN_MIN}~${PILOT_DURATION_MIN_MAX}분으로 입력해 주세요.`,
  duplicate: "같은 요일·시각이 이미 있어요. 다른 요일이나 시각을 골라 주세요.",
  time: "시각을 골라 주세요.",
};

export function ScheduleInputScreen({ kind, id }: { kind: "enrollment" | "ticket"; id: string }) {
  const trainer = useTrainer();
  const { client } = useAuth();
  const router = useRouter();
  const goToTab = useGoToTrainerTab();
  const trainerId = trainer?.me.id ?? null;
  // 저장 뒤 데이터 버전이 바뀌어도 이 화면은 다시 읽지 않는다(곧 돌아간다)
  const loader = useLoader(
    async (): Promise<ScheduleTarget | null> => {
      if (!client || !trainerId) throw new Error("no client");
      return kind === "enrollment"
        ? loadIssueTarget(client, trainerId, id)
        : loadTicketTarget(client, trainerId, id);
    },
    `${Boolean(client)}:${trainerId}:${kind}:${id}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : goToTab("home"));
  const loaded = loader.state.status === "ready" ? loader.state.data : null;
  const title = loaded ? TITLE[loaded.mode] : kind === "enrollment" ? TITLE.issue : TITLE.first;

  return (
    <View style={ts.detailScreen}>
      <AppBar title={title} onBack={back} />
      {loader.state.status === "loading" ? (
        <>
          <View style={ts.fill}>{showSkeleton ? <FormSkeleton /> : null}</View>
          <BottomActions>
            <Button
              label={kind === "enrollment" ? SAVE_LABEL.issue : SAVE_LABEL.first}
              disabled
              onPress={() => undefined}
            />
          </BottomActions>
        </>
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="일정 정보를 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : loader.state.data === null ? (
        <StateView
          icon="lock"
          title="일정을 입력할 수 없어요"
          description="내 학생의 1:1 정기권이나 수강권 없는 파일럿 학생만 입력할 수 있어요."
        >
          <Button label="돌아가기" variant="secondary" onPress={back} />
        </StateView>
      ) : (
        <ScheduleForm target={loader.state.data} onLeave={back} />
      )}
    </View>
  );
}

type SaveState =
  | { status: "idle" }
  | { status: "saving" }
  | { status: "exceeds" }
  | { status: "not_pilot" }
  | { status: "failed" };

let nextKey = 1;
function draftsOf(slots: FixedScheduleSlot[]): SlotDraft[] {
  if (slots.length === 0) return [{ key: nextKey++, weekday: null, time: "" }];
  return slots.map((s) => ({ key: nextKey++, weekday: s.weekday, time: s.start_time.slice(0, 5) }));
}

/** 숫자만 쓴 글자면 그 수, 아니면 null(붙여 넣은 글자 포함) */
function wholeNumber(text: string): number | null {
  return /^\d+$/.test(text) ? Number(text) : null;
}

function ScheduleForm({ target, onLeave }: { target: ScheduleTarget; onLeave: () => void }) {
  const { client } = useAuth();
  const { changed } = useTrainerData();
  const { showToast } = useToast();
  const mode = target.mode;
  const [today] = useState(() => seoulToday());
  const [count, setCount] = useState("");
  const [minutes, setMinutes] = useState("");
  const [from, setFrom] = useState(today);
  const [rows, setRows] = useState<SlotDraft[]>(() =>
    draftsOf(target.mode === "change" ? target.slots : []),
  );
  const [showErrors, setShowErrors] = useState(false);
  const [save, setSave] = useState<SaveState>({ status: "idle" });
  const lastBody = useRef<FixedScheduleBody | null>(null);
  const sending = useRef(false);
  const scrollRef = useRef<ScrollViewInstance>(null);

  const saving = save.status === "saving";
  const fromLabel = mode === "change" ? "적용일" : "시작일";

  // 칸·칩을 바꾸면 서버 오류 안내가 사라지고 버튼이 원래 이름으로 돌아간다(파일럿 아님은 그대로)
  const edited = () => {
    if (save.status === "exceeds" || save.status === "failed") setSave({ status: "idle" });
  };
  const updateRow = (index: number, next: SlotDraft) => {
    edited();
    setRows((prev) => prev.map((r, i) => (i === index ? next : r)));
  };

  // ---- 칸 검사(SCH-01, SCH-04, PLT-03): 보이는 것은 저장을 누른 뒤부터, 고치면 바로 사라진다
  const countValue = wholeNumber(count);
  const minutesValue = wholeNumber(minutes);
  const countError =
    mode === "issue" &&
    (countValue === null ||
      countValue < PILOT_SESSION_COUNT_MIN ||
      countValue > PILOT_SESSION_COUNT_MAX)
      ? MSG.count
      : null;
  const minutesError =
    mode === "issue" &&
    (minutesValue === null ||
      minutesValue < PILOT_DURATION_MIN_MIN ||
      minutesValue > PILOT_DURATION_MIN_MAX)
      ? MSG.minutes
      : null;
  const fromError = !isDateString(from)
    ? `${fromLabel}을 골라 주세요.`
    : from < today
      ? `${fromLabel}은 오늘이나 그 뒤로 골라 주세요.`
      : null;
  const duplicates = new Set(
    duplicateSlotRows(rows.map((r) => ({ weekday: r.weekday, start_time: r.time }))),
  );
  const rowErrors = rows.map((r, i) =>
    !isSlotTime(r.time) ? MSG.time : duplicates.has(i) ? MSG.duplicate : null,
  );
  const hasError =
    Boolean(countError || minutesError || fromError) || rowErrors.some((e) => e !== null);

  const slots: FixedScheduleSlot[] = rows.map((r) => ({
    weekday: r.weekday ?? -1,
    start_time: r.time,
  }));
  const requiredFilled =
    (mode !== "issue" || (count.length > 0 && minutes.length > 0)) &&
    from.length > 0 &&
    rows.every((r) => r.weekday !== null && r.time.length > 0);
  const unchanged = target.mode === "change" && sameSlotSet(slots, target.slots);
  const canPress = requiredFilled && !unchanged && save.status !== "not_pilot" && !saving;

  const send = async (body: FixedScheduleBody) => {
    if (!client || sending.current) return;
    sending.current = true;
    lastBody.current = body;
    setSave({ status: "saving" });
    let result: SaveScheduleResult;
    try {
      result = await saveFixedSchedule(client, body);
    } finally {
      sending.current = false;
    }
    if (result === "saved" || result === "stale") {
      changed();
      if (result === "saved") showToast(DONE_TOAST[mode]);
      onLeave();
      return;
    }
    const next: SaveState =
      result === "exceeds_valid_until"
        ? { status: "exceeds" }
        : result === "not_pilot"
          ? { status: "not_pilot" }
          : { status: "failed" };
    setSave(next);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    AccessibilityInfo.announceForAccessibility(alertText(next) ?? "");
  };

  const submit = () => {
    setShowErrors(true);
    if (!canPress || hasError) return;
    const cleanSlots = rows.map((r) => ({ weekday: r.weekday as number, start_time: r.time }));
    const body: FixedScheduleBody =
      target.mode === "issue"
        ? {
            mode: "issue",
            enrollment_id: target.enrollment_id,
            session_count: countValue as number,
            duration_min: minutesValue as number,
            effective_from: from,
            slots: cleanSlots,
          }
        : {
            mode: target.mode,
            ticket_id: target.ticket_id,
            effective_from: from,
            slots: cleanSlots,
          };
    void send(body);
  };

  const alertText = (state: SaveState): string | null =>
    state.status === "exceeds"
      ? EXCEEDS[mode]
      : state.status === "not_pilot"
        ? NOT_PILOT
        : state.status === "failed"
          ? FAILED[mode]
          : null;
  const alert = alertText(save);

  return (
    <>
      <ScrollView
        ref={scrollRef}
        style={ts.fill}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {alert ? <InlineAlert text={alert} /> : null}
        <StudentCard target={target} />
        <InfoNote text={guideText(target)} />
        {target.mode !== "issue" ? <TicketInfo target={target} /> : null}

        {target.mode === "issue" ? (
          <View style={styles.pair}>
            <View style={ts.fill}>
              <TextField
                label="횟수"
                value={count}
                onChangeText={(v) => {
                  edited();
                  setCount(v.trim());
                }}
                placeholder="예: 8"
                helper={`${PILOT_SESSION_COUNT_MIN}~${PILOT_SESSION_COUNT_MAX}회`}
                error={showErrors ? countError : null}
                keyboardType="number-pad"
                editable={!saving}
                unit="회"
              />
            </View>
            <View style={ts.fill}>
              <TextField
                label="레슨 길이"
                value={minutes}
                onChangeText={(v) => {
                  edited();
                  setMinutes(v.trim());
                }}
                placeholder="예: 50"
                helper={`${PILOT_DURATION_MIN_MIN}~${PILOT_DURATION_MIN_MAX}분`}
                error={showErrors ? minutesError : null}
                keyboardType="number-pad"
                editable={!saving}
                unit="분"
              />
            </View>
          </View>
        ) : null}

        <DateTimePickerField
          label={fromLabel}
          mode="date"
          value={isDateString(from) ? new Date(seoulInstant(from)) : null}
          valueText={isDateString(from) ? dateLabel(from, today) : null}
          placeholder={`${fromLabel}을 골라 주세요`}
          emptyLabel="고르지 않음"
          minimumDate={new Date(seoulInstant(today))}
          helper={
            mode === "change" ? "이날부터 새 요일·시각으로 바뀌어요." : "오늘부터 고를 수 있어요."
          }
          error={showErrors ? fromError : null}
          disabled={saving}
          onChange={(at) => {
            edited();
            setFrom(seoulDate(at));
          }}
        />

        <View style={styles.slots}>
          <View style={styles.slotsHead}>
            <Text style={styles.slotsTitle}>요일·시각</Text>
            <Text style={ts.meta}>
              {target.mode === "change" && target.slots.length > 0
                ? `지금: ${slotsLabel(target.slots)}`
                : "줄마다 요일 하나와 시각을 골라요."}
            </Text>
          </View>
          {rows.map((row, i) => (
            <ScheduleSlotRow
              key={row.key}
              index={i}
              slot={row}
              removable={rows.length > 1}
              disabled={saving}
              error={showErrors ? (rowErrors[i] ?? null) : null}
              onChange={(next) => updateRow(i, next)}
              onRemove={() => {
                edited();
                setRows((prev) => prev.filter((_, j) => j !== i));
              }}
            />
          ))}
          <Button
            label="요일·시각 추가"
            icon="plus"
            variant="secondary"
            size="md"
            disabled={saving}
            onPress={() => {
              edited();
              setRows((prev) => [...prev, { key: nextKey++, weekday: null, time: "" }]);
            }}
          />
        </View>
      </ScrollView>
      <BottomActions>
        {save.status === "failed" ? (
          <Button
            label="다시 시도"
            icon="refresh-cw"
            onPress={() => {
              if (lastBody.current) void send(lastBody.current);
            }}
          />
        ) : (
          <Button
            label={saving ? SAVING_LABEL[mode] : SAVE_LABEL[mode]}
            accessibilityLabel={SAVE_LABEL[mode]}
            busy={saving}
            disabled={!canPress}
            onPress={submit}
          />
        )}
      </BottomActions>
    </>
  );
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** “매주 토 오전 9:30” (T-08 고정 일정 줄과 같은 모양) */
function slotsLabel(slots: FixedScheduleSlot[]): string {
  return `매주 ${slots.map((s) => `${WEEKDAYS[s.weekday] ?? ""} ${time12(s.start_time)}`).join(", ")}`;
}

/** "2026-11-23" → “11월 23일 (월)”, 올해가 아니면 “2027년 1월 5일 (화)” (design 3장 PickerField #82) */
function dateLabel(date: string, today: string): string {
  const at = seoulInstant(date);
  const sameYear = seoulParts(at).year === Number(today.slice(0, 4));
  return sameYear ? formatSeoulDate(at) : `${seoulParts(at).year}년 ${formatSeoulDate(at)}`;
}

/** "19:00" → “오후 7:00” */
function time12(time: string): string {
  const [h, m] = time.split(":").map(Number) as [number, number];
  const half = h < 12 ? "오전" : "오후";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${half} ${hour}:${String(m).padStart(2, "0")}`;
}

function guideText(target: ScheduleTarget): string {
  if (target.mode === "issue")
    return "무료로 발급되고 유효기간은 발급일부터 1년이에요. 저장하면 시작일부터 회차가 만들어지고 학생에게 알림이 가요.";
  if (target.mode === "first")
    return `저장하면 시작일부터 남은 ${target.ticket.remaining_sessions}회의 레슨이 만들어지고 학생에게 알림이 가요.`;
  return "적용일 이후 아직 하지 않은 회차만 바뀌어요. 지난 회차·사전 취소·보강 회차는 그대로예요.";
}

const STATUS_BADGE: Record<Mode, { label: string; tone: BadgeTone }> = {
  issue: { label: "일정 대기", tone: "warning" },
  first: { label: "일정 대기", tone: "warning" },
  change: { label: "진행 중", tone: "primary" },
};

function StudentCard({ target }: { target: ScheduleTarget }) {
  const caption =
    target.mode === "issue"
      ? `파일럿 링크로 수강 시작 · ${formatSeoulMonthDay(target.since)}`
      : target.mode === "first"
        ? `${ticketName(target.ticket)} 결제 · ${formatSeoulMonthDay(target.ticket.created_at)}`
        : `${ticketName(target.ticket)} · 남은 ${target.ticket.remaining_sessions}회`;
  return (
    <View style={styles.studentCard}>
      <Avatar
        imageUrl={target.student.profile_image_url}
        text={initials(target.student.nickname, "start")}
        size={40}
      />
      <View style={ts.fill}>
        <Text style={ts.rowTitle}>{target.student.nickname}</Text>
        <Text style={ts.meta}>{caption}</Text>
      </View>
      <Badges badges={[STATUS_BADGE[target.mode]]} />
    </View>
  );
}

/** 첫 일정·수정 모드의 수강권 정보(읽기 전용) */
function TicketInfo({ target }: { target: TicketTarget }) {
  const t = target.ticket;
  const [y, m, d] = t.valid_until.split("-").map(Number);
  return (
    <View style={styles.infoCard}>
      <InfoRow label="수강권" value={ticketName(t)} divider={false} />
      <InfoRow
        label="레슨 길이"
        value={target.duration_min ? `${target.duration_min}분` : "-"}
        divider
      />
      <InfoRow
        label="남은 회차"
        value={`${t.remaining_sessions}회 / ${t.total_sessions}회`}
        divider
      />
      <InfoRow label="유효기간" value={`${y}년 ${m}월 ${d}일까지`} divider />
    </View>
  );
}

function FormSkeleton() {
  return (
    <Skeleton style={styles.content}>
      <SkeletonBlock height={66} radius={radii.radiusLg} />
      <SkeletonBlock height={72} radius={radii.radiusMd} />
      <SkeletonBlock height={96} radius={radii.radiusMd} />
      <SkeletonBlock height={200} radius={radii.radiusLg} />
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
  pair: { flexDirection: "row", gap: spacing.space3, alignItems: "flex-start" },
  slots: { gap: spacing.space3 },
  slotsHead: { gap: 2 },
  slotsTitle: { ...withWeight(typography.label, "700"), color: colors.ink },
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
  infoCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
    overflow: "hidden",
  },
});
