// T-13 출결 체크(ATT-01, ATT-02, ATT-03, design T-13, 결정 2026-12-09 (1)(3)). 탭바 없음.
// 머리(T-12와 같은 모양) → 안내 상자 → 학생(AttendanceChoice) → 하단 고정 [출결 저장].
// 고를 수 있는 값은 selectableAttendances, 기록할 수 있는 학생은 canRecordAttendance(packages/shared)로 정한다
// (끝난 수강권의 학생은 고르지 못한다, 팀장 결정 2026-12-09).
// [출결 저장]은 고를 수 있는 학생을 모두 골라야 켜지고(팀장 결정), 서버 함수 check-attendance를 한 번 부른다.
// 성공하면 들어온 화면(T-12·T-06)으로 돌아가고 그 화면은 다시 불러온다. 실패하면 남고 고른 값을 지우지 않는다.
// 이미 기록한 회차·시작 전 회차·취소된 회차는 읽기 전용이다. 출결 수정 안내는 넣지 않는다(결정 (3)).
import type { AttendanceStatus } from "@vocals/shared";
import { canRecordAttendance, selectableAttendances } from "@vocals/shared";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { AccessibilityInfo, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTrainer } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { AppBar } from "../../components/AppBar";
import { AttendanceChoice } from "../../components/AttendanceChoice";
import { Button } from "../../components/Button";
import type { IconName } from "../../components/Icon";
import { Icon } from "../../components/Icon";
import { SectionHeader, useSafeBottomPadding } from "../../components/Layout";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import type { SessionAttendee, TrainerSession } from "../../data/trainer";
import { checkAttendance, loadAttendanceSession } from "../../data/trainer";
import { initials, minutesBetween, sessionWhen, ticketName, timeRange } from "../../lib/format";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { useGoToTrainerTab, useTrainerData } from "../../navigation/TrainerShell";
import { colors, radii, shadows, spacing, typography } from "../../theme";
import {
  Badges,
  CANCELED_BADGE,
  attendanceBadge,
  isEnded,
  sessionKindBadge,
  trainerStyles as ts,
} from "./common";

const MAKEUP_BADGE = { label: "보강 회차", tone: "primary" } as const;

export function AttendanceCheckScreen({ sessionId }: { sessionId: string }) {
  const trainer = useTrainer();
  const { client } = useAuth();
  const router = useRouter();
  const goToTab = useGoToTrainerTab();
  const trainerId = trainer?.me.id ?? null;
  // 저장 뒤 데이터 버전이 바뀌어도 이 화면은 다시 읽지 않는다(곧 돌아간다)
  const loader = useLoader(
    async () => {
      if (!client || !trainerId) throw new Error("no client");
      return {
        now: new Date(),
        session: await loadAttendanceSession(client, trainerId, sessionId),
      };
    },
    `${Boolean(client)}:${trainerId}:${sessionId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : goToTab("home"));

  return (
    <View style={ts.detailScreen}>
      <AppBar title="출결 체크" onBack={back} />
      {loader.state.status === "loading" ? (
        <>
          <View style={ts.fill}>{showSkeleton ? <CheckSkeleton /> : null}</View>
          <BottomBar>
            <Button label="출결 저장" disabled onPress={() => undefined} />
          </BottomBar>
        </>
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="회차를 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : loader.state.data.session === null ? (
        <StateView
          icon="lock"
          title="이 회차를 볼 수 없어요"
          description="내 레슨 회차만 볼 수 있어요."
        >
          <Button label="홈으로" variant="secondary" onPress={() => goToTab("home")} />
        </StateView>
      ) : (
        <CheckForm session={loader.state.data.session} now={loader.state.data.now} onDone={back} />
      )}
    </View>
  );
}

type SaveState = "idle" | "saving" | "failed";

function CheckForm({
  session,
  now,
  onDone,
}: {
  session: TrainerSession;
  now: Date;
  onDone: () => void;
}) {
  const { client } = useAuth();
  const { changed } = useTrainerData();
  const [picked, setPicked] = useState<Record<string, AttendanceStatus>>({});
  const [save, setSave] = useState<SaveState>("idle");
  const savingRef = useRef(false);

  const canceled = session.status === "canceled";
  const notStarted = !canceled && new Date(session.starts_at).getTime() > now.getTime();
  const options = selectableAttendances(session.kind);
  const recordable = session.attendees.filter((attendee) =>
    canRecordAttendance({ session, attendee }, now),
  );
  const recordableIds = new Set(recordable.map((a) => a.student_id));
  // 끝난 수강권의 none 학생(기록 불가, 공유 규칙)이 남아 있으면 "모두 기록했어요"라고 하지 않는다
  const allRecorded =
    !canceled && !notStarted && session.attendees.every((a) => a.attendance !== "none");
  const allPicked = recordable.length > 0 && recordable.every((a) => picked[a.student_id]);
  const saving = save === "saving";
  // 기록할 학생이 없으면(읽기 전용) 하단 저장 바가 없다: 그때만 아래쪽 안전 영역을 더한다(#105)
  const safeBottom = useSafeBottomPadding(spacing.space8, recordable.length > 0);

  const submit = async () => {
    if (!client || !allPicked || savingRef.current) return;
    savingRef.current = true;
    setSave("saving");
    try {
      await checkAttendance(
        client,
        session.id,
        recordable.map((a) => ({
          student_id: a.student_id,
          attendance: picked[a.student_id] as AttendanceStatus,
        })),
      );
    } catch {
      savingRef.current = false;
      setSave("failed");
      AccessibilityInfo.announceForAccessibility(SAVE_ERROR);
      return;
    }
    changed();
    onDone();
  };

  const rowBadge = (a: SessionAttendee) => {
    if (notStarted) return null;
    if (canceled && a.attendance === "none") return attendanceBadge("pre_canceled", true);
    return attendanceBadge(a.attendance, isEnded(session, now));
  };

  return (
    <>
      <ScrollView style={ts.fill} contentContainerStyle={[styles.content, safeBottom]}>
        <SessionHeader session={session} now={now} />

        {canceled ? (
          <NoticeCard
            icon="x"
            title="취소된 회차예요"
            body="취소된 회차에는 출결을 기록하지 않아요."
          />
        ) : notStarted ? (
          <NoticeCard
            icon="clock"
            title="아직 시작하지 않은 회차예요"
            body="회차가 시작되면 출결을 기록할 수 있어요."
          />
        ) : allRecorded ? (
          <NoticeCard
            icon="check"
            tone="success"
            title="출결을 모두 기록했어요"
            body="기록한 출결은 학생의 레슨 기록에도 보여요."
          />
        ) : null}

        <View style={ts.section}>
          <SectionHeader title="학생" count={session.attendees.length} />
          {recordable.length > 0 ? <Guide session={session} /> : null}
          <View style={styles.listCard}>
            {session.attendees.map((a, i) => {
              const choosable = recordableIds.has(a.student_id);
              return (
                <AttendanceChoice
                  key={a.student_id}
                  nickname={a.nickname}
                  avatarText={initials(a.nickname, "start")}
                  meta={attendeeMeta(a)}
                  divider={i > 0}
                  options={choosable ? options : undefined}
                  value={picked[a.student_id] ?? null}
                  disabled={saving}
                  onChange={(value) => {
                    if (savingRef.current) return;
                    setPicked((prev) => ({ ...prev, [a.student_id]: value }));
                  }}
                  badge={choosable ? null : rowBadge(a)}
                />
              );
            })}
          </View>
        </View>
      </ScrollView>

      {recordable.length > 0 ? (
        <BottomBar>
          {save === "failed" ? (
            <View
              accessibilityRole="alert"
              accessibilityLiveRegion="assertive"
              style={styles.saveError}
            >
              <Icon name="alert-circle" size={16} color={colors.dangerInk} />
              <Text style={styles.saveErrorText}>{SAVE_ERROR}</Text>
            </View>
          ) : !allPicked ? (
            <Text style={styles.hint}>모든 학생의 출결을 골라 주세요.</Text>
          ) : null}
          <Button
            label={saving ? "저장하는 중" : "출결 저장"}
            accessibilityLabel="출결 저장"
            busy={saving}
            disabled={!allPicked}
            onPress={() => void submit()}
          />
        </BottomBar>
      ) : null}
    </>
  );
}

const SAVE_ERROR = "출결을 저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.";

/** 학생 줄 메타: “1:1 정기권 8회 · 남은 2회” */
function attendeeMeta(a: SessionAttendee): string {
  if (!a.ticket) return "";
  return `${ticketName(a.ticket)} · 남은 ${a.ticket.remaining_sessions}회`;
}

/** 머리: 배지(1:1/그룹·보강 회차·취소됨) → 일시 → 시간·길이 → 학생 또는 반 (T-12와 같은 모양) */
function SessionHeader({ session, now }: { session: TrainerSession; now: Date }) {
  const group = Boolean(session.group_class_id);
  const first = session.attendees[0];
  const who = group
    ? `${session.group_name ?? "그룹"} · 학생 ${session.attendees.length}명`
    : [first?.nickname, first?.ticket ? ticketName(first.ticket) : null]
        .filter(Boolean)
        .join(" · ");
  return (
    <View style={styles.header}>
      <Badges
        badges={[
          sessionKindBadge(session),
          session.kind === "makeup" ? MAKEUP_BADGE : null,
          session.status === "canceled" ? CANCELED_BADGE : null,
        ]}
      />
      <Text accessibilityRole="header" style={ts.title1}>
        {sessionWhen(session.starts_at, now)}
      </Text>
      <View style={ts.metaLine}>
        <Icon name="clock" size={18} color={colors.inkMuted} />
        <Text style={styles.metaText}>
          {`${timeRange(session.starts_at, session.ends_at)} · ${minutesBetween(session.starts_at, session.ends_at)}분`}
        </Text>
      </View>
      <View style={ts.metaLine}>
        <Icon name={group ? "users" : "user"} size={18} color={colors.inkMuted} />
        <Text style={styles.metaText}>{who}</Text>
      </View>
    </View>
  );
}

/** 안내 상자(alert 18 + caption) */
function Guide({ session }: { session: TrainerSession }) {
  const text =
    session.kind === "makeup"
      ? "보강 회차예요. 학생이 오면 보강, 오지 않으면 결석으로 기록해요. 둘 다 수강권 1회를 차감해요."
      : session.attendees.some((a) => a.attendance === "pre_canceled")
        ? "출석·결석은 수강권 1회를 차감해요. 사전 취소한 학생은 기록하지 않고 차감하지 않아요."
        : "출석·결석은 수강권 1회를 차감해요.";
  return (
    <View style={styles.guide}>
      <Icon name="alert-circle" size={18} color={colors.inkMuted} />
      <Text style={styles.guideText}>{text}</Text>
    </View>
  );
}

/** 읽기 전용 상태 안내 카드(아이콘 원 + 제목 + 설명) */
function NoticeCard({
  icon,
  title,
  body,
  tone = "neutral",
}: {
  icon: IconName;
  title: string;
  body: string;
  tone?: "neutral" | "success";
}) {
  const circle =
    tone === "success"
      ? { backgroundColor: colors.successSoft, ink: colors.successInk }
      : { backgroundColor: colors.neutralSoft, ink: colors.inkMuted };
  return (
    <View style={styles.notice}>
      <View style={[styles.noticeIcon, { backgroundColor: circle.backgroundColor }]}>
        <Icon name={icon} size={20} color={circle.ink} />
      </View>
      <View style={ts.fill}>
        <Text style={styles.noticeTitle}>{title}</Text>
        <Text style={styles.noticeBody}>{body}</Text>
      </View>
    </View>
  );
}

function BottomBar({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bottomBar, { paddingBottom: insets.bottom + spacing.space3 }]}>
      {children}
    </View>
  );
}

function CheckSkeleton() {
  return (
    <Skeleton style={styles.content}>
      <SkeletonBlock width={80} height={24} />
      <SkeletonBlock width="70%" height={30} />
      <SkeletonBlock width="50%" height={18} />
      <SkeletonBlock height={140} radius={radii.radiusLg} />
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.screenX,
    paddingTop: spacing.space4,
    paddingBottom: spacing.space8,
    gap: spacing.space6,
    backgroundColor: colors.surfaceSunken,
    flexGrow: 1,
  },
  header: { gap: spacing.space2 },
  metaText: { ...typography.caption, color: colors.inkMuted, flexShrink: 1 },
  guide: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.space2,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.space4,
  },
  guideText: { ...typography.caption, color: colors.inkMuted, flex: 1 },
  listCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
    overflow: "hidden",
  },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
    padding: spacing.space4,
  },
  noticeIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.radiusFull,
    alignItems: "center",
    justifyContent: "center",
  },
  noticeTitle: { ...typography.bodyStrong, color: colors.ink },
  noticeBody: { ...typography.body, color: colors.inkMuted },
  hint: { ...typography.caption, color: colors.inkMuted },
  saveError: { flexDirection: "row", alignItems: "center", gap: spacing.space1 },
  saveErrorText: { ...typography.caption, color: colors.dangerInk, flex: 1 },
  bottomBar: {
    paddingHorizontal: spacing.screenX,
    paddingVertical: spacing.space3,
    gap: spacing.space2,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    ...shadows.shadowBottomBar,
  },
});
