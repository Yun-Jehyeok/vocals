// 학생 수강권 조회(S-06 수강권 목록·S-07 수강권 상세, 이슈 #180, PAY-03, PAY-05, ATT-05, SCH-01).
// 테이블·컬럼 이름은 docs/erd.md 그대로다. 읽기만 한다(쓰기·rpc·서버 함수 없음).
// 읽을 수 있는 행은 기존 RLS가 정한다(erd 3·4장: 학생은 자기 수강 관계의 수강권(끝난 것 포함), 그 수강권의 고정 일정,
// 자기 참여 행과 그 회차). 여기서는 내 수강 관계(enrollments.student_id = 나)·내 참여 행으로 한 번 더 거른다.
// 결제 표(payments)와 결제 금액(price_paid)은 읽지 않는다(결정 T3: 파일럿에는 결제 화면이 없다).
// "이 수강권의 회차"는 내 참여 행의 수강권(session_attendees.ticket_id)으로 고른다(erd 4장, lesson_sessions에는 수강권이 없다).
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AttendanceStatus,
  CanceledBy,
  LessonSessionKind,
  LessonSessionStatus,
  TicketEndReason,
  TicketStatus,
} from "@vocals/shared";
import { fixedScheduleAt, groupStudentTickets, seoulDate, sortFixedSlots } from "@vocals/shared";
import { must } from "../lib/useLoader";
import { WITHDRAWN_NAME } from "./chat";

export interface MyTicket {
  id: string;
  status: TicketStatus;
  end_reason: TicketEndReason | null;
  lesson_type: string;
  ticket_type: string;
  total_sessions: number;
  remaining_sessions: number;
  valid_until: string;
  created_at: string;
  trainer_id: string;
  trainer_name: string;
}

const TICKET_COLUMNS =
  "id, status, end_reason, lesson_type, ticket_type, total_sessions, remaining_sessions, valid_until, created_at";

interface TicketRowData extends Omit<MyTicket, "trainer_id" | "trainer_name"> {
  enrollments: {
    trainer_id: string;
    created_at: string;
    trainer_profiles: { display_name: string | null } | null;
  };
}

/** 트레이너 이름. 탈퇴한 트레이너의 프로필은 RLS로 0행이라(#169 trainer_profiles_select) 읽지 못하면 "탈퇴한 사용자"(AUTH-08, erd 2장) */
export function ticketTrainerName(profile: { display_name: string | null } | null): string {
  return profile?.display_name ?? WITHDRAWN_NAME;
}

function toTicket({ enrollments, ...t }: TicketRowData): MyTicket {
  return {
    ...t,
    trainer_id: enrollments.trainer_id,
    trainer_name: ticketTrainerName(enrollments.trainer_profiles),
  };
}

export interface MyTickets {
  /** 듣고 있는 수강권: 진행 중 → 일정 대기, 유효기간 이른 순 */
  current: MyTicket[];
  /** 끝난 수강권: 최근에 끝난 순(packages/shared groupStudentTickets) */
  ended: MyTicket[];
  /** 수강권이 있는 트레이너(칩, 수강 관계를 만든 순) */
  trainers: { id: string; name: string }[];
}

/** S-06: 내 수강권 모두(끝난 것 포함, PAY-03) */
export async function loadMyTickets(client: SupabaseClient, studentId: string): Promise<MyTickets> {
  const rows = must(
    await client
      .from("tickets")
      .select(
        `${TICKET_COLUMNS}, enrollments!inner(student_id, trainer_id, created_at, trainer_profiles(display_name))`,
      )
      .eq("enrollments.student_id", studentId),
  ) as TicketRowData[];
  const enrolledAt = new Map<string, string>();
  for (const r of rows) {
    const prev = enrolledAt.get(r.enrollments.trainer_id);
    if (!prev || r.enrollments.created_at < prev)
      enrolledAt.set(r.enrollments.trainer_id, r.enrollments.created_at);
  }
  const tickets = rows.map(toTicket);
  const names = new Map(tickets.map((t) => [t.trainer_id, t.trainer_name]));
  const trainers = [...names.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort(
      (a, b) =>
        (enrolledAt.get(a.id) ?? "").localeCompare(enrolledAt.get(b.id) ?? "") ||
        a.name.localeCompare(b.name),
    );
  return { ...groupStudentTickets(tickets), trainers };
}

// ---------------------------------------------------------------------------
// S-07 수강권 상세
// ---------------------------------------------------------------------------

export interface TicketSlot {
  weekday: number;
  start_time: string;
}

export interface TicketHistoryRow {
  /** lesson_sessions.id(→ S-11) */
  id: string;
  kind: LessonSessionKind;
  status: LessonSessionStatus;
  starts_at: string;
  ends_at: string;
  /** 내 참여 행 */
  attendance: AttendanceStatus;
  canceled_by: CanceledBy | null;
}

export interface TicketDetail {
  ticket: MyTicket;
  /** 지금 걸린 고정 일정의 요일·시각(요일 순). 없으면 빈 배열 */
  slots: TicketSlot[];
  /** 예정된 변경(적용일이 오늘 뒤, SCH-04). 없으면 null */
  upcoming: { effective_from: string; slots: TicketSlot[] } | null;
  /** 이 수강권 회차(예정 회차 포함), starts_at 내림차순 */
  history: TicketHistoryRow[];
}

type FixedScheduleRow = {
  effective_from: string;
  effective_to: string | null;
  fixed_schedule_slots: TicketSlot[];
};

/** 볼 수 없으면(다른 학생 수강권·없는 id — RLS로 0행) null */
export async function loadTicketDetail(
  client: SupabaseClient,
  studentId: string,
  ticketId: string,
  now: Date,
): Promise<TicketDetail | null> {
  const [ticketRes, sessionRes] = await Promise.all([
    client
      .from("tickets")
      .select(
        `${TICKET_COLUMNS}, enrollments!inner(student_id, trainer_id, created_at, trainer_profiles(display_name)), fixed_schedules(effective_from, effective_to, fixed_schedule_slots(weekday, start_time))`,
      )
      .eq("id", ticketId)
      .eq("enrollments.student_id", studentId)
      .maybeSingle(),
    client
      .from("lesson_sessions")
      .select(
        "id, kind, status, starts_at, ends_at, session_attendees!inner(student_id, ticket_id, attendance, canceled_by)",
      )
      .eq("session_attendees.student_id", studentId)
      .eq("session_attendees.ticket_id", ticketId)
      .order("starts_at", { ascending: false })
      .order("id", { ascending: true }),
  ]);
  const row = must(ticketRes) as (TicketRowData & { fixed_schedules: FixedScheduleRow[] }) | null;
  if (!row) return null;
  const sessions = must(sessionRes) as {
    id: string;
    kind: LessonSessionKind;
    status: LessonSessionStatus;
    starts_at: string;
    ends_at: string;
    session_attendees: {
      student_id: string;
      ticket_id: string;
      attendance: AttendanceStatus;
      canceled_by: CanceledBy | null;
    }[];
  }[];
  const { fixed_schedules: schedules, ...ticketRow } = row;
  const { current, upcoming } = fixedScheduleAt(schedules ?? [], seoulDate(now));
  return {
    ticket: toTicket(ticketRow),
    slots: current ? sortFixedSlots(current.fixed_schedule_slots) : [],
    upcoming: upcoming
      ? {
          effective_from: upcoming.effective_from,
          slots: sortFixedSlots(upcoming.fixed_schedule_slots),
        }
      : null,
    history: sessions.map((s) => {
      const mine = s.session_attendees.find(
        (a) => a.student_id === studentId && a.ticket_id === ticketId,
      );
      return {
        id: s.id,
        kind: s.kind,
        status: s.status,
        starts_at: s.starts_at,
        ends_at: s.ends_at,
        attendance: mine?.attendance ?? "none",
        canceled_by: mine?.canceled_by ?? null,
      };
    }),
  };
}
