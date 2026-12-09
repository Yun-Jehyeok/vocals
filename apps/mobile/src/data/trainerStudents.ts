// 트레이너 학생 화면의 조회(이슈 #73): T-07 학생 목록, T-08 학생 상세. 테이블·컬럼 이름은 docs/erd.md 그대로다.
// 읽기 권한은 기존 RLS가 정한다. 트레이너는 자기 수강 관계의 학생·수강권·회차·숙제만 보인다.
// 본인인증 정보(user_private_profiles)는 끝나지 않은 수강권이 있는 동안만 RLS가 보여 준다(AUTH-09).
// 개인정보 값은 화면에만 쓰고 로그에 남기지 않는다(CLAUDE.md 보안).
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AttendanceStatus,
  LessonSessionKind,
  LessonSessionStatus,
  TicketStatus,
} from "@vocals/shared";
import { homeworkTitle } from "@vocals/shared";
import { must } from "../lib/useLoader";

interface TicketBase {
  id: string;
  lesson_type: string;
  ticket_type: string;
  total_sessions: number;
  remaining_sessions: number;
  status: TicketStatus;
}

const byNickname = (a: { nickname: string }, b: { nickname: string }) =>
  a.nickname.localeCompare(b.nickname, "ko");

// ---------------------------------------------------------------------------
// T-07 학생 목록
// ---------------------------------------------------------------------------

export interface StudentTicketLine extends TicketBase {
  group_name: string | null;
}

export interface StudentListItem {
  student_id: string;
  nickname: string;
  profile_image_url: string | null;
  tickets: StudentTicketLine[];
  /** 일정 대기 수강권이 있다 (PAY-05) */
  waiting: boolean;
}

/**
 * 수강 중인 학생: 끝나지 않은(waiting_schedule·active) 수강권이 있는 학생만 (PAY-08, design T-07).
 * 순서: 일정 대기 학생 먼저, 그다음 닉네임 가나다순.
 */
export async function loadMyStudents(
  client: SupabaseClient,
  trainerId: string,
): Promise<StudentListItem[]> {
  const rows = must(
    await client
      .from("tickets")
      .select(
        "id, lesson_type, ticket_type, total_sessions, remaining_sessions, status, created_at, group_classes(name), enrollments!inner(trainer_id, student_id, users!student_id(nickname, profile_image_url))",
      )
      .neq("status", "ended")
      .eq("enrollments.trainer_id", trainerId)
      .order("created_at"),
  ) as (TicketBase & {
    group_classes: { name: string } | null;
    enrollments: {
      trainer_id: string;
      student_id: string;
      users: { nickname: string; profile_image_url: string | null } | null;
    };
  })[];
  const students = new Map<string, StudentListItem>();
  for (const row of rows) {
    if (row.enrollments.trainer_id !== trainerId) continue;
    const sid = row.enrollments.student_id;
    const item = students.get(sid) ?? {
      student_id: sid,
      nickname: row.enrollments.users?.nickname ?? "",
      profile_image_url: row.enrollments.users?.profile_image_url ?? null,
      tickets: [],
      waiting: false,
    };
    item.tickets.push({
      id: row.id,
      lesson_type: row.lesson_type,
      ticket_type: row.ticket_type,
      total_sessions: row.total_sessions,
      remaining_sessions: row.remaining_sessions,
      status: row.status,
      group_name: row.group_classes?.name ?? null,
    });
    if (row.status === "waiting_schedule") item.waiting = true;
    students.set(sid, item);
  }
  return [...students.values()].sort((a, b) =>
    a.waiting === b.waiting ? byNickname(a, b) : a.waiting ? -1 : 1,
  );
}

// ---------------------------------------------------------------------------
// T-08 학생 상세
// ---------------------------------------------------------------------------

export interface FixedSlot {
  weekday: number;
  start_time: string;
}

export interface StudentTicket extends TicketBase {
  valid_until: string;
  group_name: string | null;
  /** 지금 걸린 고정 일정의 요일·시각. 없으면 빈 배열 */
  slots: FixedSlot[];
}

export interface StudentAttendanceRow {
  session_id: string;
  starts_at: string;
  ends_at: string;
  status: LessonSessionStatus;
  kind: LessonSessionKind;
  group: boolean;
  attendance: AttendanceStatus;
}

export interface StudentHomeworkRow {
  id: string;
  title: string;
  due_at: string;
  submitted: boolean;
}

export interface StudentDetailData {
  student_id: string;
  nickname: string;
  profile_image_url: string | null;
  /** 수강 관계를 맺은 때 */
  since: string;
  /**
   * 본인인증 정보(AUTH-09). ended = 수강권이 모두 끝나 보이지 않음, missing = 끝나지 않은 수강권이 있는데 행이 없음
   */
  identity:
    | { kind: "shown"; legal_name: string; birth_date: string; phone: string }
    | { kind: "missing" }
    | { kind: "ended" };
  tickets: StudentTicket[];
  /** 지난 회차(시작한 회차) 최근 순 (ATT-05) */
  attendances: StudentAttendanceRow[];
  /** 이 학생에게 낸 숙제, 마감 가까운 순 (HW-11) */
  homeworks: StudentHomeworkRow[];
}

type FixedScheduleRow = {
  effective_from: string;
  effective_to: string | null;
  fixed_schedule_slots: FixedSlot[];
};

/** 오늘(서울 날짜 "YYYY-MM-DD")에 걸린 고정 일정의 요일·시각 */
function currentSlots(schedules: FixedScheduleRow[], today: string): FixedSlot[] {
  const current = schedules
    .filter(
      (s) => s.effective_from <= today && (s.effective_to === null || s.effective_to >= today),
    )
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0];
  if (!current) return [];
  return [...current.fixed_schedule_slots].sort(
    (a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time),
  );
}

/** 서울 날짜 "YYYY-MM-DD" */
function seoulDate(now: Date): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** null = 볼 수 없음(내 학생이 아님: 수강 관계가 RLS로 0행) */
export async function loadStudentDetail(
  client: SupabaseClient,
  trainerId: string,
  studentId: string,
  now: Date,
): Promise<StudentDetailData | null> {
  const [enrollmentRes, userRes, privateRes, attendanceRes, targetRes, submissionRes] =
    await Promise.all([
      client
        .from("enrollments")
        .select(
          "id, trainer_id, created_at, tickets(id, lesson_type, ticket_type, total_sessions, remaining_sessions, status, valid_until, created_at, group_classes(name, fixed_schedules(effective_from, effective_to, fixed_schedule_slots(weekday, start_time))), fixed_schedules(effective_from, effective_to, fixed_schedule_slots(weekday, start_time)))",
        )
        .eq("student_id", studentId)
        .eq("trainer_id", trainerId)
        .maybeSingle(),
      client
        .from("users")
        .select("id, nickname, profile_image_url")
        .eq("id", studentId)
        .maybeSingle(),
      client
        .from("user_private_profiles")
        .select("legal_name, birth_date, phone")
        .eq("user_id", studentId)
        .maybeSingle(),
      client
        .from("session_attendees")
        .select(
          "attendance, lesson_sessions!inner(id, trainer_id, starts_at, ends_at, status, kind, group_class_id)",
        )
        .eq("student_id", studentId)
        .eq("lesson_sessions.trainer_id", trainerId),
      client
        .from("homework_targets")
        .select("homework_id, homeworks!inner(id, trainer_id, description, due_at)")
        .eq("student_id", studentId)
        .eq("homeworks.trainer_id", trainerId),
      client.from("submissions").select("homework_id").eq("student_id", studentId),
    ]);

  const enrollment = must(enrollmentRes) as {
    id: string;
    trainer_id: string;
    created_at: string;
    tickets: (TicketBase & {
      valid_until: string;
      created_at: string;
      group_classes: { name: string; fixed_schedules: FixedScheduleRow[] } | null;
      fixed_schedules: FixedScheduleRow[];
    })[];
  } | null;
  if (!enrollment || enrollment.trainer_id !== trainerId) return null;
  const user = must(userRes) as {
    id: string;
    nickname: string;
    profile_image_url: string | null;
  } | null;
  const identityRow = must(privateRes) as {
    legal_name: string;
    birth_date: string;
    phone: string;
  } | null;
  const attendanceRows = must(attendanceRes) as {
    attendance: AttendanceStatus;
    lesson_sessions: {
      id: string;
      trainer_id: string;
      starts_at: string;
      ends_at: string;
      status: LessonSessionStatus;
      kind: LessonSessionKind;
      group_class_id: string | null;
    };
  }[];
  const targetRows = must(targetRes) as {
    homework_id: string;
    homeworks: { id: string; trainer_id: string; description: string; due_at: string };
  }[];
  const submitted = new Set(
    (must(submissionRes) as { homework_id: string }[]).map((s) => s.homework_id),
  );

  const today = seoulDate(now);
  const tickets: StudentTicket[] = [...enrollment.tickets]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((t) => ({
      id: t.id,
      lesson_type: t.lesson_type,
      ticket_type: t.ticket_type,
      total_sessions: t.total_sessions,
      remaining_sessions: t.remaining_sessions,
      status: t.status,
      valid_until: t.valid_until,
      group_name: t.group_classes?.name ?? null,
      slots: currentSlots(
        t.group_classes ? t.group_classes.fixed_schedules : t.fixed_schedules,
        today,
      ),
    }));
  const hasOpenTicket = tickets.some((t) => t.status !== "ended");
  const identity: StudentDetailData["identity"] = !hasOpenTicket
    ? { kind: "ended" }
    : identityRow
      ? { kind: "shown", ...identityRow }
      : { kind: "missing" };

  const attendances = attendanceRows
    .filter((a) => a.lesson_sessions.trainer_id === trainerId)
    .filter((a) => new Date(a.lesson_sessions.starts_at).getTime() <= now.getTime())
    .map((a) => ({
      session_id: a.lesson_sessions.id,
      starts_at: a.lesson_sessions.starts_at,
      ends_at: a.lesson_sessions.ends_at,
      status: a.lesson_sessions.status,
      kind: a.lesson_sessions.kind,
      group: Boolean(a.lesson_sessions.group_class_id),
      attendance: a.attendance,
    }))
    .sort((a, b) => b.starts_at.localeCompare(a.starts_at));

  const homeworks = targetRows
    .filter((t) => t.homeworks.trainer_id === trainerId)
    .map((t) => ({
      id: t.homeworks.id,
      title: homeworkTitle(t.homeworks.description),
      due_at: t.homeworks.due_at,
      submitted: submitted.has(t.homeworks.id),
    }))
    .sort((a, b) => a.due_at.localeCompare(b.due_at));

  return {
    student_id: studentId,
    nickname: user?.nickname ?? "",
    profile_image_url: user?.profile_image_url ?? null,
    since: enrollment.created_at,
    identity,
    tickets,
    attendances,
    homeworks,
  };
}
