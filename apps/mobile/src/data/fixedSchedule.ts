// T-09 고정 일정 입력·수정과 파일럿 수강권 발급(이슈 #82, SCH-01, SCH-04, PLT-03, PLT-04, PLT-05).
// 읽기는 기존 RLS로 한다. 쓰기는 서버 함수 set-fixed-schedule 한 번뿐이다(금액·수수료율·상태·유효기간은 서버가 정한다).
// 테이블·컬럼 이름은 docs/erd.md 그대로다. 오류 내용은 화면 문구로만 바꾸고 로그에 남기지 않는다.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FixedScheduleSlot, TicketStatus } from "@vocals/shared";
import { seoulDate } from "@vocals/shared";
import { must } from "../lib/useLoader";

type FixedScheduleRow = {
  effective_from: string;
  effective_to: string | null;
  fixed_schedule_slots: FixedScheduleSlot[];
};

export interface ScheduleStudent {
  student_id: string;
  nickname: string;
  profile_image_url: string | null;
}

/** T-09 발급 모드: 수강권 없는 파일럿 수강 관계 */
export interface IssueTarget {
  mode: "issue";
  enrollment_id: string;
  student: ScheduleStudent;
  /** 수강 관계를 맺은 때(“파일럿 링크로 수강 시작 · 11월 20일”) */
  since: string;
}

/** T-09 첫 일정(waiting_schedule)·수정(active) 모드: 1:1 정기권 */
export interface TicketTarget {
  mode: "first" | "change";
  ticket_id: string;
  student: ScheduleStudent;
  ticket: {
    lesson_type: string;
    ticket_type: string;
    total_sessions: number;
    remaining_sessions: number;
    valid_until: string;
    status: TicketStatus;
    created_at: string;
  };
  /** 레슨 길이(분): 상품 길이, 상품이 없으면(파일럿) 남은 회차의 길이. 모르면 null */
  duration_min: number | null;
  /** 지금 이어지는 고정 일정(effective_to 없음)의 요일·시각, 요일·시각 순. 없으면 빈 배열 */
  slots: FixedScheduleSlot[];
}

export type ScheduleTarget = IssueTarget | TicketTarget;

const bySlot = (a: FixedScheduleSlot, b: FixedScheduleSlot) =>
  a.weekday - b.weekday || a.start_time.localeCompare(b.start_time);

/** 시각 "09:30:00" → "09:30" */
const hhmm = (time: string) => time.slice(0, 5);

/** null = 발급할 수 없음(내 수강 관계가 아님, 파일럿 아님, 이미 수강권 있음, 탈퇴한 학생) */
export async function loadIssueTarget(
  client: SupabaseClient,
  trainerId: string,
  enrollmentId: string,
): Promise<IssueTarget | null> {
  const row = must(
    await client
      .from("enrollments")
      .select(
        "id, trainer_id, student_id, pilot_free, created_at, users!student_id(nickname, profile_image_url, status), tickets(id)",
      )
      .eq("id", enrollmentId)
      .eq("trainer_id", trainerId)
      .maybeSingle(),
  ) as {
    id: string;
    trainer_id: string;
    student_id: string;
    pilot_free: boolean;
    created_at: string;
    users: { nickname: string; profile_image_url: string | null; status: string } | null;
    tickets: { id: string }[];
  } | null;
  if (
    !row ||
    row.trainer_id !== trainerId ||
    row.pilot_free !== true ||
    row.tickets.length > 0 ||
    row.users?.status !== "active"
  )
    return null;
  return {
    mode: "issue",
    enrollment_id: row.id,
    student: {
      student_id: row.student_id,
      nickname: row.users.nickname,
      profile_image_url: row.users.profile_image_url,
    },
    since: row.created_at,
  };
}

/** null = 일정을 넣을 수 없음(내 수강권이 아님, 1:1 정기권이 아님, 끝난 수강권) */
export async function loadTicketTarget(
  client: SupabaseClient,
  trainerId: string,
  ticketId: string,
): Promise<TicketTarget | null> {
  const row = must(
    await client
      .from("tickets")
      .select(
        "id, status, lesson_type, ticket_type, total_sessions, remaining_sessions, valid_until, created_at, lesson_products(duration_min), enrollments!inner(trainer_id, student_id, users!student_id(nickname, profile_image_url)), fixed_schedules(effective_from, effective_to, fixed_schedule_slots(weekday, start_time)), session_attendees(lesson_sessions(starts_at, ends_at, kind, status))",
      )
      .eq("id", ticketId)
      .eq("enrollments.trainer_id", trainerId)
      .maybeSingle(),
  ) as {
    id: string;
    status: TicketStatus;
    lesson_type: string;
    ticket_type: string;
    total_sessions: number;
    remaining_sessions: number;
    valid_until: string;
    created_at: string;
    lesson_products: { duration_min: number } | null;
    enrollments: {
      trainer_id: string;
      student_id: string;
      users: { nickname: string; profile_image_url: string | null } | null;
    };
    fixed_schedules: FixedScheduleRow[];
    session_attendees: {
      lesson_sessions: { starts_at: string; ends_at: string; kind: string; status: string } | null;
    }[];
  } | null;
  if (!row || row.enrollments.trainer_id !== trainerId) return null;
  if (row.lesson_type !== "private" || row.ticket_type !== "regular") return null;
  if (row.status !== "waiting_schedule" && row.status !== "active") return null;

  const regular = row.session_attendees
    .map((a) => a.lesson_sessions)
    .filter((s): s is NonNullable<typeof s> => s !== null && s.kind === "regular")
    .sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  const last = regular[0];
  const duration =
    row.lesson_products?.duration_min ??
    (last
      ? Math.round((new Date(last.ends_at).getTime() - new Date(last.starts_at).getTime()) / 60_000)
      : null);

  const open = [...row.fixed_schedules]
    .filter((s) => s.effective_to === null)
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0];

  return {
    mode: row.status === "waiting_schedule" ? "first" : "change",
    ticket_id: row.id,
    student: {
      student_id: row.enrollments.student_id,
      nickname: row.enrollments.users?.nickname ?? "",
      profile_image_url: row.enrollments.users?.profile_image_url ?? null,
    },
    ticket: {
      lesson_type: row.lesson_type,
      ticket_type: row.ticket_type,
      total_sessions: row.total_sessions,
      remaining_sessions: row.remaining_sessions,
      valid_until: row.valid_until,
      status: row.status,
      created_at: row.created_at,
    },
    duration_min: duration,
    slots: open
      ? open.fixed_schedule_slots
          .map((s) => ({ weekday: s.weekday, start_time: hhmm(s.start_time) }))
          .sort(bySlot)
      : [],
  };
}

/** 서버 함수 body (QA 계약 = supabase/functions/set-fixed-schedule) */
export type FixedScheduleBody =
  | {
      mode: "issue";
      enrollment_id: string;
      session_count: number;
      duration_min: number;
      effective_from: string;
      slots: FixedScheduleSlot[];
    }
  | {
      mode: "first" | "change";
      ticket_id: string;
      effective_from: string;
      slots: FixedScheduleSlot[];
    };

/**
 * saved: 저장함 · exceeds_valid_until: 유효기간 안에 회차를 다 만들 수 없음(PLT-04) · not_pilot: 파일럿 해제(PLT-05)
 * stale: 이미 발급됨(already_issued)·대상 없음(not_found) → T-08로 돌아가 다시 읽는다
 * failed: 연결 오류·그 밖의 서버 오류([다시 시도])
 */
export type SaveScheduleResult = "saved" | "exceeds_valid_until" | "not_pilot" | "stale" | "failed";

const BY_STATUS: Record<number, SaveScheduleResult> = {
  404: "stale",
  409: "stale",
  422: "exceeds_valid_until",
};

function fromCode(code: unknown): SaveScheduleResult | null {
  switch (code) {
    case "exceeds_valid_until":
    case "not_pilot":
      return code;
    case "already_issued":
    case "not_found":
      return "stale";
    case "invalid_request":
    case "not_trainer":
    case "unauthenticated":
      return "failed";
    default:
      return null;
  }
}

/** set-fixed-schedule 한 번. 오류 코드는 functions.invoke 오류의 context(응답) 본문에서 읽는다 */
export async function saveFixedSchedule(
  client: SupabaseClient,
  body: FixedScheduleBody,
): Promise<SaveScheduleResult> {
  try {
    const { data, error } = await client.functions.invoke("set-fixed-schedule", { body });
    if (!error) return (data as { ok?: unknown } | null)?.ok === true ? "saved" : "failed";
    const context = (error as { context?: unknown }).context as
      { status?: unknown; json?: () => Promise<unknown> } | undefined;
    if (!context) return "failed";
    let code: unknown = null;
    if (typeof context.json === "function") {
      try {
        code = ((await context.json()) as { error?: unknown } | null)?.error;
      } catch {
        code = null;
      }
    }
    const known = fromCode(code);
    if (known) return known;
    return (typeof context.status === "number" && BY_STATUS[context.status]) || "failed";
  } catch {
    return "failed";
  }
}

/** 오늘(서울) "YYYY-MM-DD" */
export function seoulToday(now: Date = new Date()): string {
  return seoulDate(now);
}

/** T-09 주소. enrollment = 발급 모드(수강권 없는 파일럿 수강 관계), ticket = 첫 일정·수정 모드 */
export function scheduleInputPath(kind: "enrollment" | "ticket", id: string): string {
  return `/fixed-schedule/${kind}/${id}`;
}

/** T-09를 여는 1:1 정기권인가(그룹·일회권의 일정 버튼은 아직 '준비 중', #82) */
export function opensScheduleInput(ticket: { lesson_type: string; ticket_type: string }): boolean {
  return ticket.lesson_type === "private" && ticket.ticket_type === "regular";
}
