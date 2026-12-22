// T-08 학생 상세(AUTH-09, PAY-08, ATT-05, HW-11, design T-08, 결정 2026-12-08 (8)). 탭바 없음.
// 머리(사진 56 + 닉네임 + “…부터 수강”) → 본인인증 정보(InfoRow) → 수강권(카드) → 출결(지난 회차 최근 순) → 숙제.
// 수강권이 모두 끝난 학생은 본인인증 정보 섹션을 그리지 않는다. 끝나지 않은 수강권이 있는데 본인인증 행이 없으면
// '본인인증 정보 없음'. 내 학생이 아니면 '볼 수 없음'.
// [일정 입력]/[일정 수정]은 1:1 정기권이면 T-09를 연다(#82). 그룹·일회권의 일정 버튼과 [환불 처리](T-20)는
// 이번 범위 밖이라 "준비 중" 안내만(#73). [보강 만들기]는 보강 가능 횟수(결정 T4)가 1 이상이면 T-14를 열고, 0이면 disabled와
// 이유 한 줄(#178, design T-08 [보강 만들기]). 수강권 없는 파일럿 학생은 본인인증 정보 없이 “아직 수강권이 없어요” + [일정 입력](T-09 발급 모드).
// 개인정보 값은 화면에만 그리고 로그에 남기지 않는다.
import { formatSeoulTime12 } from "@vocals/shared";
import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useTrainer } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { InfoRow } from "../../components/InfoRow";
import { Card, SectionHeader, useSafeBottomPadding } from "../../components/Layout";
import { Avatar } from "../../components/Media";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import type { BadgeTone } from "../../components/StatusBadge";
import type {
  FixedSlot,
  StudentAttendanceRow,
  StudentDetailData,
  StudentTicket,
} from "../../data/trainerStudents";
import { opensScheduleInput, scheduleInputPath } from "../../data/fixedSchedule";
import { makeupPath } from "../../data/sessionManage";
import { loadStudentDetail } from "../../data/trainerStudents";
import { dueLabel, initials, minutesBetween, sessionWhen, ticketName } from "../../lib/format";
import { markUserRequest } from "../../lib/loadingClock";
import { showPreparing } from "../../lib/preparing";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { useGoToTrainerTab, useTrainerData } from "../../navigation/TrainerShell";
import { colors, radii, spacing, typography } from "../../theme";
import { Badges, ListRow, attendanceBadge, isEnded, trainerStyles as ts } from "./common";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

const TICKET_BADGES: Record<StudentTicket["status"], { label: string; tone: BadgeTone }> = {
  waiting_schedule: { label: "일정 대기", tone: "warning" },
  active: { label: "진행 중", tone: "primary" },
  ended: { label: "종료", tone: "neutral" },
};

export function StudentDetailScreen({ studentId }: { studentId: string }) {
  const trainer = useTrainer();
  const { client } = useAuth();
  const { version } = useTrainerData();
  const router = useRouter();
  const goToTab = useGoToTrainerTab();
  const trainerId = trainer?.me.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !trainerId) throw new Error("no client");
      const now = new Date();
      return { now, detail: await loadStudentDetail(client, trainerId, studentId, now) };
    },
    `${Boolean(client)}:${trainerId}:${studentId}:${version}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : goToTab("students"));

  return (
    <View style={ts.detailScreen}>
      <AppBar title="학생" onBack={back} />
      {loader.state.status === "loading" ? (
        <View style={ts.fill}>{showSkeleton ? <DetailSkeleton /> : null}</View>
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="학생 정보를 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : loader.state.data.detail === null ? (
        <StateView icon="lock" title="이 학생을 볼 수 없어요" description="내 학생만 볼 수 있어요.">
          <Button label="학생 목록으로" variant="secondary" onPress={() => goToTab("students")} />
        </StateView>
      ) : (
        <Detail detail={loader.state.data.detail} now={loader.state.data.now} />
      )}
    </View>
  );
}

function Detail({ detail, now }: { detail: StudentDetailData; now: Date }) {
  // 하단 바 없음: 마지막 카드가 시스템 바에 가리지 않게 아래쪽 안전 영역을 더한다(#105)
  const safeBottom = useSafeBottomPadding(spacing.space8);
  return (
    <ScrollView style={ts.fill} contentContainerStyle={[ts.detailContent, safeBottom]}>
      <View style={styles.head}>
        <Avatar
          imageUrl={detail.profile_image_url}
          text={initials(detail.nickname, "start")}
          size={56}
        />
        <View style={ts.fill}>
          <Text accessibilityRole="header" style={ts.title1}>
            {detail.nickname}
          </Text>
          <Text style={ts.meta}>{`${longDate(detail.since)}부터 수강`}</Text>
        </View>
      </View>

      {detail.pending_pilot_enrollment_id ? (
        <View style={ts.section}>
          <SectionHeader title="수강권" />
          <NoTicketCard enrollmentId={detail.pending_pilot_enrollment_id} />
        </View>
      ) : (
        <>
          <Identity identity={detail.identity} />
          <View style={ts.section}>
            <SectionHeader title="수강권" count={detail.tickets.length} />
            {detail.tickets.map((t) => (
              <TicketCard key={t.id} ticket={t} />
            ))}
          </View>
        </>
      )}

      <View style={ts.section}>
        <SectionHeader title="출결" count={detail.attendances.length} />
        {detail.attendances.length === 0 ? (
          <Card>
            <Text style={ts.bodyMuted}>아직 지난 레슨이 없어요.</Text>
          </Card>
        ) : (
          <Card style={ts.listCard}>
            {detail.attendances.map((a, i) => (
              <ListRow
                key={a.session_id}
                divider={i > 0}
                trailing={<Badges badges={[attendanceBadge(a.attendance, isEnded(a, now))]} />}
              >
                <Text style={ts.rowTitle}>{sessionWhen(a.starts_at, now)}</Text>
                <Text style={ts.meta}>{attendanceMeta(a)}</Text>
              </ListRow>
            ))}
          </Card>
        )}
      </View>

      <View style={ts.section}>
        <SectionHeader title="숙제" count={detail.homeworks.length} />
        {detail.homeworks.length === 0 ? (
          <Card>
            <Text style={ts.bodyMuted}>이 학생에게 낸 숙제가 없어요.</Text>
          </Card>
        ) : (
          <Card style={ts.listCard}>
            {detail.homeworks.map((h, i) => (
              <ListRow
                key={h.id}
                divider={i > 0}
                trailing={
                  <Badges
                    badges={[
                      h.submitted
                        ? { label: "제출됨", tone: "success" }
                        : { label: "미제출", tone: "neutral" },
                    ]}
                  />
                }
              >
                <Text numberOfLines={2} style={ts.rowTitle}>
                  {h.title}
                </Text>
                <Text style={ts.meta}>{`마감 ${dueLabel(h.due_at, now)}`}</Text>
              </ListRow>
            ))}
          </Card>
        )}
      </View>
    </ScrollView>
  );
}

/** 본인인증 정보(AUTH-09): 끝나지 않은 수강권이 있는 동안만 */
function Identity({ identity }: { identity: StudentDetailData["identity"] }) {
  if (identity.kind === "ended") {
    return (
      <Text style={ts.meta}>수강권이 모두 끝나 실명·생년월일·휴대폰 번호는 보이지 않아요.</Text>
    );
  }
  return (
    <View style={ts.section}>
      <SectionHeader title="본인인증 정보" />
      {identity.kind === "missing" ? (
        <Card>
          <View style={styles.missing}>
            <View style={styles.missingIcon}>
              <Icon name="shield" size={20} color={colors.inkMuted} />
            </View>
            <View style={ts.fill}>
              <Text style={ts.rowTitle}>본인인증 정보 없음</Text>
              <Text style={ts.bodyMuted}>본인인증을 하지 않고 가입한 학생이에요.</Text>
            </View>
          </View>
        </Card>
      ) : (
        <>
          <View style={styles.infoCard}>
            <InfoRow label="실명" value={identity.legal_name} divider={false} />
            <InfoRow label="생년월일" value={longDate(identity.birth_date)} divider />
            <InfoRow label="휴대폰" value={phoneLabel(identity.phone)} divider />
          </View>
          <Text style={ts.meta}>끝나지 않은 수강권이 있는 동안만 보여요.</Text>
        </>
      )}
    </View>
  );
}

/** 수강권 없는 파일럿 학생(design T-08 #82, PLT-03): calendar 원 40 + 안내 + ‘일정 대기’ → primary [일정 입력] */
function NoTicketCard({ enrollmentId }: { enrollmentId: string }) {
  const router = useRouter();
  return (
    <Card>
      <View style={styles.missing}>
        <View style={styles.calendarIcon}>
          <Icon name="calendar" size={20} color={colors.primaryPressed} />
        </View>
        <View style={ts.fill}>
          <Text style={ts.rowTitle}>아직 수강권이 없어요</Text>
          <Text style={ts.meta}>
            파일럿 링크로 수강을 시작한 학생이에요. 일정을 입력하면 무료 수강권이 함께 발급돼요.
          </Text>
        </View>
        <Badges badges={[TICKET_BADGES.waiting_schedule]} />
      </View>
      <Button
        label="일정 입력"
        size="md"
        onPress={() => {
          markUserRequest();
          router.push(scheduleInputPath("enrollment", enrollmentId));
        }}
      />
    </Card>
  );
}

function TicketCard({ ticket }: { ticket: StudentTicket }) {
  const router = useRouter();
  const ended = ticket.status === "ended";
  const hasSchedule = ticket.slots.length > 0 || ticket.upcoming !== null;
  const scheduleLabel = hasSchedule ? "일정 수정" : "일정 입력";
  const openSchedule = () => {
    if (!opensScheduleInput(ticket)) {
      showPreparing(scheduleLabel);
      return;
    }
    markUserRequest();
    router.push(scheduleInputPath("ticket", ticket.id));
  };
  const name = ticket.group_name
    ? `${ticket.group_name} · ${ticketName(ticket)}`
    : ticketName(ticket);
  return (
    <Card>
      <View style={ts.rowLine}>
        <Text style={ts.rowTitle}>{name}</Text>
        <Badges badges={[TICKET_BADGES[ticket.status]]} />
      </View>
      <Text style={ts.meta}>
        {`남은 ${ticket.remaining_sessions}회 / ${ticket.total_sessions}회 · ${longDate(ticket.valid_until)}까지`}
      </Text>
      {ended ? null : (
        <>
          <View style={styles.scheduleLine}>
            <Icon name="calendar" size={18} color={colors.inkMuted} />
            <View style={ts.fill}>
              {ticket.slots.length > 0 || !ticket.upcoming ? (
                <Text style={styles.scheduleText}>
                  {ticket.slots.length > 0 ? slotsLabel(ticket.slots) : "고정 일정 없음"}
                </Text>
              ) : null}
              {ticket.upcoming ? (
                <Text style={ticket.slots.length > 0 ? ts.meta : styles.scheduleText}>
                  {`${shortDate(ticket.upcoming.effective_from)}부터 ${slotsLabel(ticket.upcoming.slots)}`}
                </Text>
              ) : null}
            </View>
            <View>
              <Button label={scheduleLabel} variant="text" size="md" onPress={openSchedule} />
            </View>
          </View>
          <View style={styles.buttons}>
            <View style={ts.fill}>
              <Button
                label="보강 만들기"
                variant="secondary"
                size="md"
                disabled={ticket.makeup_available < 1}
                onPress={() => {
                  markUserRequest();
                  router.push(makeupPath(ticket.id));
                }}
              />
            </View>
            <View style={ts.fill}>
              <Button
                label="환불 처리"
                variant="secondary"
                size="md"
                onPress={() => showPreparing("환불 처리")}
              />
            </View>
          </View>
          {ticket.makeup_available > 0 ? (
            <Text style={ts.meta}>{`보강으로 잡을 수 있는 횟수 ${ticket.makeup_available}회`}</Text>
          ) : (
            <View style={styles.makeupNote}>
              <Icon name="info" size={16} color={colors.inkMuted} />
              <Text style={[ts.meta, ts.fill]}>
                남은 횟수가 모두 일정에 잡혀 있어요. 회차를 취소하면 보강을 만들 수 있어요.
              </Text>
            </View>
          )}
        </>
      )}
    </Card>
  );
}

/** “1:1 · 50분” · “1:1 · 취소된 회차” · “1:1 · 보강 회차 · 50분” */
function attendanceMeta(a: StudentAttendanceRow): string {
  const kind = a.group ? "그룹" : "1:1";
  if (a.status === "canceled") return `${kind} · 취소된 회차`;
  const minutes = `${minutesBetween(a.starts_at, a.ends_at)}분`;
  return a.kind === "makeup" ? `${kind} · 보강 회차 · ${minutes}` : `${kind} · ${minutes}`;
}

/** “매주 토 오전 9:30” (여러 요일은 쉼표로) */
function slotsLabel(slots: FixedSlot[]): string {
  return `매주 ${slots
    .map((s) => `${WEEKDAYS[s.weekday] ?? ""} ${formatSeoulTime12(slotInstant(s.start_time))}`)
    .join(", ")}`;
}

/** "09:30:00"(서울 시각) → 그 시각을 나타내는 Date(서울 형식 함수에 넘기려고 1970-01-01 서울 기준으로 만든다) */
function slotInstant(time: string): Date {
  return new Date(`1970-01-01T${time.slice(0, 8)}+09:00`);
}

/** "2026-11-25" → “11월 25일” */
function shortDate(day: string): string {
  const [, m, d] = day.split("-").map(Number);
  return `${m}월 ${d}일`;
}

/** "2026-10-05" 또는 ISO 시각 → “2026년 10월 5일” (날짜만 쓰는 값은 그 날짜 그대로, 시각은 서울 날짜) */
function longDate(value: string): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value
    : new Date(new Date(value).getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [y, m, d] = day.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

/** "01012345678" → “010-1234-5678” */
function phoneLabel(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 11) return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  return phone;
}

function DetailSkeleton() {
  return (
    <Skeleton style={ts.detailContent}>
      <SkeletonBlock width={56} height={56} radius={radii.radiusFull} />
      <SkeletonBlock width="60%" height={30} />
      <SkeletonBlock height={144} radius={radii.radiusLg} />
      <SkeletonBlock height={160} radius={radii.radiusLg} />
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: spacing.space4 },
  infoCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
    overflow: "hidden",
  },
  missing: { flexDirection: "row", alignItems: "center", gap: spacing.space3 },
  missingIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.neutralSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  calendarIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  scheduleLine: { flexDirection: "row", alignItems: "center", gap: spacing.space2 },
  scheduleText: { ...typography.body, color: colors.ink },
  buttons: { flexDirection: "row", gap: spacing.space2 },
  makeupNote: { flexDirection: "row", alignItems: "flex-start", gap: spacing.space2 },
});
