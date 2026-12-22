// 학생 일정 조회(S-10·S-11, 이슈 #179, SCH-09, ATT-05, HW-01). 테이블·컬럼 이름은 docs/erd.md 그대로다.
// 읽기만 한다(쓰기·rpc·서버 함수 없음). 읽을 수 있는 행은 기존 RLS가 정한다(erd 4장: 학생은 자기 참여 행이 있는 회차와
// 자기 참여 행만). 여기서는 내 참여 행(session_attendees.student_id = 나)으로 한 번 더 거른다.
// 취소·보강 표시는 #178 계약을 따른다: 트레이너 취소 = lesson_sessions.status canceled(+ 참여 행 pre_canceled·trainer),
// 학생 사전 취소 = scheduled + pre_canceled·student, 보강 회차 = kind makeup, 시간 변경 = 같은 회차의 starts_at·ends_at.
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AttendanceStatus,
  CanceledBy,
  LessonSessionKind,
  LessonSessionStatus,
} from "@vocals/shared";
import { PAST_SESSIONS_PAGE_SIZE, homeworkState, homeworkTitle } from "@vocals/shared";
import { must } from "../lib/useLoader";
import type { MyHomework } from "./student";

export interface StudentSession {
  id: string;
  kind: LessonSessionKind;
  status: LessonSessionStatus;
  starts_at: string;
  ends_at: string;
  trainer_id: string;
  trainer_name: string;
  /** 그룹 회차면 반 이름(group_class_id가 있으면 그룹) */
  group: boolean;
  group_name: string | null;
  /** 내 참여 행 */
  attendance: AttendanceStatus;
  canceled_by: CanceledBy | null;
}

const SESSION_COLUMNS =
  "id, kind, status, starts_at, ends_at, trainer_id, group_class_id, trainer_profiles(display_name), group_classes(name), session_attendees!inner(student_id, attendance, canceled_by)";

interface SessionRow {
  id: string;
  kind: LessonSessionKind;
  status: LessonSessionStatus;
  starts_at: string;
  ends_at: string;
  trainer_id: string;
  group_class_id: string | null;
  trainer_profiles: { display_name: string | null } | null;
  group_classes: { name: string } | null;
  session_attendees: {
    student_id: string;
    attendance: AttendanceStatus;
    canceled_by: CanceledBy | null;
  }[];
}

function toSession(row: SessionRow, studentId: string): StudentSession {
  const mine = row.session_attendees.find((a) => a.student_id === studentId);
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    trainer_id: row.trainer_id,
    trainer_name: row.trainer_profiles?.display_name ?? "",
    group: Boolean(row.group_class_id),
    group_name: row.group_classes?.name ?? null,
    attendance: mine?.attendance ?? "none",
    canceled_by: mine?.canceled_by ?? null,
  };
}

/** 내 참여 행이 있는 회차(트레이너로 거르면 그 트레이너 것만) */
function mySessions(client: SupabaseClient, studentId: string, trainerId: string | null) {
  const query = client
    .from("lesson_sessions")
    .select(SESSION_COLUMNS)
    .eq("session_attendees.student_id", studentId);
  return trainerId ? query.eq("trainer_id", trainerId) : query;
}

export interface StudentSchedule {
  /** 다가오는 레슨: 끝나지 않은 회차(ends_at > 지금, 진행 중 포함), 이른 순, 모두 */
  upcoming: StudentSession[];
  /** 지난 레슨 첫 쪽: 끝난 회차(ends_at ≤ 지금, 결정 T3), 최근 순, PAST_SESSIONS_PAGE_SIZE개 */
  past: StudentSession[];
  /** 지난 레슨이 더 있을 수 있다 */
  hasMorePast: boolean;
}

export async function loadStudentSchedule(
  client: SupabaseClient,
  studentId: string,
  trainerId: string | null,
  now: Date,
): Promise<StudentSchedule> {
  const [upcoming, past] = await Promise.all([
    mySessions(client, studentId, trainerId)
      .gt("ends_at", now.toISOString())
      .order("starts_at", { ascending: true })
      .order("id", { ascending: true }),
    loadPastSessions(client, studentId, trainerId, now, 0),
  ]);
  return {
    upcoming: (must(upcoming) as SessionRow[]).map((r) => toSession(r, studentId)),
    past: past.sessions,
    hasMorePast: past.hasMore,
  };
}

/** 지난 레슨 한 쪽(offset부터 PAST_SESSIONS_PAGE_SIZE개, 최근 순, 결정 T2) */
export async function loadPastSessions(
  client: SupabaseClient,
  studentId: string,
  trainerId: string | null,
  now: Date,
  offset: number,
): Promise<{ sessions: StudentSession[]; hasMore: boolean }> {
  const rows = must(
    await mySessions(client, studentId, trainerId)
      .lte("ends_at", now.toISOString())
      .order("starts_at", { ascending: false })
      .order("id", { ascending: true })
      .range(offset, offset + PAST_SESSIONS_PAGE_SIZE - 1),
  ) as SessionRow[];
  return {
    sessions: rows.map((r) => toSession(r, studentId)),
    hasMore: rows.length === PAST_SESSIONS_PAGE_SIZE,
  };
}

/** 내가 수강하는 트레이너(트레이너 칩, 수강 관계를 만든 순) */
export async function loadMyTrainers(
  client: SupabaseClient,
  studentId: string,
): Promise<{ id: string; name: string }[]> {
  const rows = must(
    await client
      .from("enrollments")
      .select("trainer_id, created_at, trainer_profiles(display_name)")
      .eq("student_id", studentId)
      .order("created_at", { ascending: true }),
  ) as { trainer_id: string; trainer_profiles: { display_name: string | null } | null }[];
  return rows.map((r) => ({ id: r.trainer_id, name: r.trainer_profiles?.display_name ?? "" }));
}

// ---------------------------------------------------------------------------
// S-11 레슨 회차 상세(학생)
// ---------------------------------------------------------------------------

export interface StudentSessionDetail {
  session: StudentSession;
  /** 트레이너 프로필 레슨 장소(없으면 null) */
  place: string | null;
  /** 이 회차에서 받은 숙제(HW-01) */
  homeworks: MyHomework[];
}

/** 볼 수 없으면(내 참여 행이 없는 회차·없는 회차 — RLS로 0행) null */
export async function loadStudentSessionDetail(
  client: SupabaseClient,
  studentId: string,
  sessionId: string,
  now: Date,
): Promise<StudentSessionDetail | null> {
  const [session, homeworks] = await Promise.all([
    client
      .from("lesson_sessions")
      .select(
        "id, kind, status, starts_at, ends_at, trainer_id, group_class_id, trainer_profiles(display_name, lesson_place), group_classes(name), session_attendees!inner(student_id, attendance, canceled_by)",
      )
      .eq("id", sessionId)
      .eq("session_attendees.student_id", studentId)
      .maybeSingle(),
    client
      .from("homeworks")
      .select(
        "id, description, due_at, trainer_id, created_at, trainer_profiles(display_name), homework_targets!inner(student_id)",
      )
      .eq("session_id", sessionId)
      .eq("homework_targets.student_id", studentId)
      .order("created_at", { ascending: true }),
  ]);
  const row = must(session) as
    (SessionRow & { trainer_profiles: { lesson_place: string | null } | null }) | null;
  if (!row) return null;
  const homeworkRows = must(homeworks) as {
    id: string;
    description: string;
    due_at: string;
    trainer_id: string;
    trainer_profiles: { display_name: string | null } | null;
  }[];
  const counts = new Map<string, number>();
  if (homeworkRows.length > 0) {
    const submissions = must(
      await client
        .from("submissions")
        .select("homework_id")
        .eq("student_id", studentId)
        .in(
          "homework_id",
          homeworkRows.map((h) => h.id),
        ),
    ) as { homework_id: string }[];
    for (const s of submissions) counts.set(s.homework_id, (counts.get(s.homework_id) ?? 0) + 1);
  }
  return {
    session: toSession(row, studentId),
    place: row.trainer_profiles?.lesson_place ?? null,
    homeworks: homeworkRows.map((h) => {
      const submissionCount = counts.get(h.id) ?? 0;
      const state = homeworkState({ due_at: h.due_at, submission_count: submissionCount }, now);
      return {
        id: h.id,
        title: homeworkTitle(h.description),
        due_at: h.due_at,
        trainer_id: h.trainer_id,
        trainer_name: h.trainer_profiles?.display_name ?? "",
        submission_count: submissionCount,
        submitted: state.submitted,
        deadline: state.deadline,
      };
    }),
  };
}
