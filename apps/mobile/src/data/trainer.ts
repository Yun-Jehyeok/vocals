// 트레이너 첫 흐름 화면의 조회·쓰기(이슈 #71). 테이블·컬럼 이름은 docs/erd.md 그대로다.
// 읽기·쓰기 권한은 기존 RLS가 정한다(완료 조건 A, 스키마 변경 없음). 트레이너는 자기 회차·숙제만 보인다.
// 규칙(출결 미체크, 마감·대상 기본값, 새 제출, 숙제 상태)은 packages/shared 함수를 쓴다.
// 쓰기는 T-15 숙제 등록(homeworks insert → 돌려받은 id로 [homework_videos insert(#76)] → homework_targets insert, 결정 7)과
// T-16 보관함에서 숨기기(videos.hidden_in_library = true, #76)뿐이다.
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AttendanceStatus,
  LessonSessionKind,
  LessonSessionStatus,
  TicketStatus,
} from "@vocals/shared";
import {
  canChangeSession,
  canRecordAttendance,
  defaultHomeworkDueAt,
  defaultHomeworkTargets,
  homeworkState,
  homeworkTitle,
  isNewSubmission,
  isSameSeoulDay,
  needsAttendanceCheck,
  seoulWeekRange,
} from "@vocals/shared";
import { must } from "../lib/useLoader";
import type { Section } from "./student";
import { loadPendingPilots } from "./trainerStudents";

type TicketBrief = { lesson_type: string; ticket_type: string; total_sessions: number };
type AttendeeTicket = TicketBrief & {
  remaining_sessions: number;
  status: TicketStatus;
  /** 수강권 유효기간 "YYYY-MM-DD"(#178 일정 변경 검사) */
  valid_until: string;
};

export interface SessionAttendee {
  student_id: string;
  nickname: string;
  attendance: AttendanceStatus;
  /** 차감된 참여 행인가(#178: 차감된 회차는 시간 변경·취소를 하지 않는다) */
  deducted: boolean;
  ticket_id: string | null;
  ticket: AttendeeTicket | null;
}

export interface TrainerSession {
  id: string;
  starts_at: string;
  ends_at: string;
  status: LessonSessionStatus;
  kind: LessonSessionKind;
  group_class_id: string | null;
  group_name: string | null;
  attendees: SessionAttendee[];
}

interface SessionRow {
  id: string;
  trainer_id: string;
  starts_at: string;
  ends_at: string;
  status: LessonSessionStatus;
  kind: LessonSessionKind;
  group_class_id: string | null;
  group_classes: { name: string } | null;
  session_attendees: {
    student_id: string;
    attendance: AttendanceStatus;
    deducted: boolean;
    ticket_id: string | null;
    users: { nickname: string } | null;
    tickets: AttendeeTicket | null;
  }[];
}

const SESSION_SELECT =
  "id, trainer_id, starts_at, ends_at, status, kind, group_class_id, group_classes(name), session_attendees(student_id, attendance, deducted, ticket_id, users!student_id(nickname), tickets(lesson_type, ticket_type, total_sessions, remaining_sessions, status, valid_until))";

const byNickname = (a: { nickname: string }, b: { nickname: string }) =>
  a.nickname.localeCompare(b.nickname, "ko");

function toSession(row: SessionRow): TrainerSession {
  return {
    id: row.id,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    status: row.status,
    kind: row.kind,
    group_class_id: row.group_class_id,
    group_name: row.group_classes?.name ?? null,
    attendees: row.session_attendees
      .map((a) => ({
        student_id: a.student_id,
        nickname: a.users?.nickname ?? "",
        attendance: a.attendance,
        deducted: a.deducted === true,
        ticket_id: a.ticket_id,
        ticket: a.tickets,
      }))
      .sort(byNickname),
  };
}

/** 회차가 끝났고 출결 미체크 학생이 있는지 (ATT-03). 끝난 수강권의 학생은 기록할 수 없어 세지 않는다(공유 규칙) */
export function sessionNeedsCheck(session: TrainerSession, now: Date): boolean {
  return needsAttendanceCheck({ session, attendees: session.attendees }, now);
}

/**
 * 출결을 기록할 학생이 있는지 (ATT-03, 결정 2026-12-09 (1)): 회차가 시작했고(끝나기 전 포함) none 학생이 있다.
 * 끝난(ended) 수강권의 학생은 남은 횟수가 있어도 기록하지 않는다(PAY-05, 팀장 결정 2026-12-09).
 * T-12 [출결 체크]를 보일지 정한다. 판정은 공유 규칙 canRecordAttendance를 쓴다.
 */
export function sessionHasRecordable(session: TrainerSession, now: Date): boolean {
  return session.attendees.some((attendee) => canRecordAttendance({ session, attendee }, now));
}

/**
 * T-12 “회차 관리”(일정 변경·회차 취소)를 그릴 회차인가 (SCH-03, SCH-06, 결정 T2, #178):
 * 시작 전·scheduled·차감된 참여 행 없음. 판정은 공유 규칙 canChangeSession을 쓴다(서버 manage-session과 같다).
 */
export function sessionChangeable(session: TrainerSession, now: Date): boolean {
  return canChangeSession(
    {
      status: session.status,
      starts_at: session.starts_at,
      has_deducted: session.attendees.some((a) => a.deducted),
    },
    now,
  );
}

/** 내 회차 전부(시작 순). T-06·T-11 */
export async function loadMySessions(
  client: SupabaseClient,
  trainerId: string,
): Promise<TrainerSession[]> {
  const rows = must(
    await client
      .from("lesson_sessions")
      .select(SESSION_SELECT)
      .eq("trainer_id", trainerId)
      .order("starts_at"),
  ) as SessionRow[];
  return rows.map(toSession);
}

/**
 * T-11 주간 캘린더(SCH-09, #181): 그 주(Asia/Seoul 월요일 0시부터 다음 월요일 0시 전)에 시작하는 내 회차, 시작 순.
 * 다른 트레이너의 회차는 RLS로 오지 않지만, 혹시 와도 트레이너 화면에는 내 회차만 둔다(완료 조건 8).
 */
export async function loadMyWeekSessions(
  client: SupabaseClient,
  trainerId: string,
  weekStart: string,
): Promise<TrainerSession[]> {
  const { from, to } = seoulWeekRange(weekStart);
  const rows = must(
    await client
      .from("lesson_sessions")
      .select(SESSION_SELECT)
      .eq("trainer_id", trainerId)
      .gte("starts_at", from)
      .lt("starts_at", to)
      .order("starts_at"),
  ) as SessionRow[];
  return rows.filter((r) => r.trainer_id === trainerId).map(toSession);
}

// ---------------------------------------------------------------------------
// T-06 트레이너 홈
// ---------------------------------------------------------------------------

/**
 * 일정 입력이 필요한 학생 한 줄. ticket: 결제한 waiting_schedule 수강권(PAY-05),
 * enrollment: 수강권 없는 파일럿 수강 관계(PLT-03, #82 결정 2026-12-11 (6))
 */
export type WaitingStudent =
  | { kind: "ticket"; ticket_id: string; nickname: string; created_at: string; ticket: TicketBrief }
  | { kind: "enrollment"; enrollment_id: string; nickname: string; created_at: string };

export interface NewSubmission {
  id: string;
  homework_id: string;
  homework_title: string;
  nickname: string;
  submitted_at: string;
}

export interface RefundRequestRow {
  id: string;
  created_at: string;
  nickname: string;
  ticket: TicketBrief;
}

export interface TrainerHomeData {
  /** 오늘(서울) 회차, 가까운 순 (SCH-09) */
  today: TrainerSession[];
  /** 끝났고 출결 미체크 학생이 있는 회차, 오래된 순 (ATT-03) */
  attendance: TrainerSession[];
  /** 일정 입력이 필요한 학생: waiting_schedule 수강권과 수강권 없는 파일럿 학생, 오래된 순 (PAY-05, PLT-03) */
  waiting: Section<WaitingStudent[]>;
  /** 피드백이 하나도 없는 제출 (HW-11, 2026-11-22 결정) */
  submissions: Section<NewSubmission[]>;
  /** 처리 전 환불 요청 (PAY-10) */
  refunds: Section<RefundRequestRow[]>;
}

async function section<T>(run: () => Promise<T>): Promise<Section<T>> {
  try {
    return { ok: true, data: await run() };
  } catch {
    return { ok: false };
  }
}

/**
 * 회차를 못 읽으면 홈 전체 오류(던진다). 나머지 섹션은 따로 실패할 수 있다(design 5장 한 줄 오류).
 */
export async function loadTrainerHome(
  client: SupabaseClient,
  trainerId: string,
  now: Date,
): Promise<TrainerHomeData> {
  const [sessions, waiting, submissions, refunds] = await Promise.all([
    loadMySessions(client, trainerId),
    section(async (): Promise<WaitingStudent[]> => {
      const [ticketRes, pilots] = await Promise.all([
        client
          .from("tickets")
          .select(
            "id, lesson_type, ticket_type, total_sessions, created_at, enrollments!inner(trainer_id, users!student_id(nickname))",
          )
          .eq("status", "waiting_schedule")
          .eq("enrollments.trainer_id", trainerId)
          .order("created_at"),
        loadPendingPilots(client, trainerId),
      ]);
      const rows = must(ticketRes) as (TicketBrief & {
        id: string;
        created_at: string;
        enrollments: { trainer_id: string; users: { nickname: string } | null };
      })[];
      const waiting: WaitingStudent[] = [
        ...rows.map((r) => ({
          kind: "ticket" as const,
          ticket_id: r.id,
          nickname: r.enrollments.users?.nickname ?? "",
          created_at: r.created_at,
          ticket: {
            lesson_type: r.lesson_type,
            ticket_type: r.ticket_type,
            total_sessions: r.total_sessions,
          },
        })),
        ...pilots.map((p) => ({
          kind: "enrollment" as const,
          enrollment_id: p.enrollment_id,
          nickname: p.nickname,
          created_at: p.created_at,
        })),
      ];
      return waiting.sort((a, b) => a.created_at.localeCompare(b.created_at));
    }),
    section(async () => {
      const rows = must(
        await client
          .from("submissions")
          .select(
            "id, homework_id, submitted_at, homeworks!inner(description, trainer_id), users!student_id(nickname), feedback_comments(id)",
          )
          .eq("homeworks.trainer_id", trainerId)
          .order("submitted_at", { ascending: false }),
      ) as {
        id: string;
        homework_id: string;
        submitted_at: string;
        homeworks: { description: string };
        users: { nickname: string } | null;
        feedback_comments: { id: string }[];
      }[];
      return rows
        .filter((r) => isNewSubmission({ feedback_count: r.feedback_comments.length }))
        .map((r) => ({
          id: r.id,
          homework_id: r.homework_id,
          homework_title: homeworkTitle(r.homeworks.description),
          nickname: r.users?.nickname ?? "",
          submitted_at: r.submitted_at,
        }));
    }),
    section(async () => {
      const rows = must(
        await client
          .from("refund_requests")
          .select(
            "id, created_at, tickets!inner(lesson_type, ticket_type, total_sessions, enrollments!inner(trainer_id, users!student_id(nickname)))",
          )
          .eq("status", "requested")
          .order("created_at"),
      ) as {
        id: string;
        created_at: string;
        tickets: TicketBrief & {
          enrollments: { trainer_id: string; users: { nickname: string } | null };
        };
      }[];
      // RLS가 내 학생의 요청만 보여 주지만, 화면은 내 수강 관계의 것만 한 번 더 거른다
      return rows
        .filter((r) => r.tickets.enrollments.trainer_id === trainerId)
        .map((r) => ({
          id: r.id,
          created_at: r.created_at,
          nickname: r.tickets.enrollments.users?.nickname ?? "",
          ticket: {
            lesson_type: r.tickets.lesson_type,
            ticket_type: r.tickets.ticket_type,
            total_sessions: r.tickets.total_sessions,
          },
        }));
    }),
  ]);
  return {
    today: sessions.filter((s) => isSameSeoulDay(s.starts_at, now)),
    attendance: sessions.filter((s) => sessionNeedsCheck(s, now)),
    waiting,
    submissions,
    refunds,
  };
}

// ---------------------------------------------------------------------------
// T-12 회차 상세
// ---------------------------------------------------------------------------

export interface SessionHomework {
  id: string;
  title: string;
  due_at: string;
  target_count: number;
  submitted_count: number;
}

export interface SessionDetailData {
  session: TrainerSession;
  homeworks: SessionHomework[];
}

async function loadOwnSession(
  client: SupabaseClient,
  trainerId: string,
  sessionId: string,
): Promise<TrainerSession | null> {
  const row = must(
    await client.from("lesson_sessions").select(SESSION_SELECT).eq("id", sessionId).maybeSingle(),
  ) as SessionRow | null;
  // 다른 트레이너의 회차는 RLS로 0행이다. 혹시 보이더라도(운영자 등) 트레이너 화면에서는 내 회차만 연다
  if (!row || row.trainer_id !== trainerId) return null;
  return toSession(row);
}

/** null = 볼 수 없음(내 회차가 아님) */
export async function loadSessionDetail(
  client: SupabaseClient,
  trainerId: string,
  sessionId: string,
): Promise<SessionDetailData | null> {
  const [session, homeworks] = await Promise.all([
    loadOwnSession(client, trainerId, sessionId),
    client
      .from("homeworks")
      .select(
        "id, description, due_at, created_at, homework_targets(student_id), submissions(student_id)",
      )
      .eq("session_id", sessionId)
      .order("created_at"),
  ]);
  if (!session) return null;
  const rows = must(homeworks) as {
    id: string;
    description: string;
    due_at: string;
    homework_targets: { student_id: string }[];
    submissions: { student_id: string }[];
  }[];
  return {
    session,
    homeworks: rows.map((h) => {
      const targets = new Set(h.homework_targets.map((t) => t.student_id));
      const submitted = new Set(
        h.submissions.map((s) => s.student_id).filter((id) => targets.has(id)),
      );
      return {
        id: h.id,
        title: homeworkTitle(h.description),
        due_at: h.due_at,
        target_count: targets.size,
        submitted_count: submitted.size,
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// T-15 숙제 등록
// ---------------------------------------------------------------------------

export interface RegisterFormData {
  session: TrainerSession;
  /** 마감 기본값: 같은 수강권·같은 반의 다음 scheduled 회차 시작(HW-02, 결정 5). 없으면 null */
  defaultDueAt: string | null;
  /** 대상 기본값(HW-03, 결정 6) */
  defaultTargets: string[];
}

/** null = 볼 수 없음(내 회차가 아님) */
export async function loadRegisterForm(
  client: SupabaseClient,
  trainerId: string,
  sessionId: string,
): Promise<RegisterFormData | null> {
  const session = await loadOwnSession(client, trainerId, sessionId);
  if (!session) return null;
  const later = must(
    await client
      .from("lesson_sessions")
      .select("id, starts_at, status, group_class_id, session_attendees(ticket_id)")
      .eq("trainer_id", trainerId)
      .gt("starts_at", session.starts_at)
      .order("starts_at"),
  ) as {
    id: string;
    starts_at: string;
    status: LessonSessionStatus;
    group_class_id: string | null;
    session_attendees: { ticket_id: string | null }[];
  }[];
  const ticketId = session.group_class_id ? null : (session.attendees[0]?.ticket_id ?? null);
  return {
    session,
    defaultDueAt: defaultHomeworkDueAt({
      session,
      ticketId,
      sessions: later.map((s) => ({
        id: s.id,
        starts_at: s.starts_at,
        status: s.status,
        group_class_id: s.group_class_id,
        ticket_ids: s.session_attendees.flatMap((a) => (a.ticket_id ? [a.ticket_id] : [])),
      })),
    }),
    defaultTargets: defaultHomeworkTargets({ session, attendees: session.attendees }),
  };
}

/** 숙제 만들기. 돌려받은 id로 대상을 잇는다(클라이언트는 id를 정하지 않는다). 실패하면 던진다 */
export async function createHomework(
  client: SupabaseClient,
  input: { trainerId: string; sessionId: string; description: string; dueAt: string },
): Promise<string> {
  const row = must(
    await client
      .from("homeworks")
      .insert({
        session_id: input.sessionId,
        trainer_id: input.trainerId,
        description: input.description,
        due_at: input.dueAt,
      })
      .select("id")
      .single(),
  ) as { id: string } | null;
  if (!row?.id) throw new Error("no id");
  return row.id;
}

/** 대상 학생 잇기(HW-03). 숙제가 이미 있으면 이것만 다시 부른다(결정 7) */
export async function linkHomeworkTargets(
  client: SupabaseClient,
  homeworkId: string,
  studentIds: readonly string[],
): Promise<void> {
  must(
    await client
      .from("homework_targets")
      .insert(studentIds.map((student_id) => ({ homework_id: homeworkId, student_id }))),
  );
}

/**
 * 예시 영상 붙이기(HW-04). ready 영상만, 한 숙제에 3개까지(팀장 결정 2026-12-11 #76 (6)). 붙일 영상이 없으면 아무것도 하지 않는다.
 * 대상 잇기보다 먼저 부른다: 학생에게는 대상이 이어져야 숙제가 보이므로 영상이 빠진 숙제가 먼저 보이지 않는다.
 */
export async function linkHomeworkVideos(
  client: SupabaseClient,
  homeworkId: string,
  videoIds: readonly string[],
): Promise<void> {
  if (videoIds.length === 0) return;
  must(
    await client
      .from("homework_videos")
      .insert(videoIds.map((video_id) => ({ homework_id: homeworkId, video_id }))),
  );
}

// ---------------------------------------------------------------------------
// T-16 영상 보관함 (#76, HW-05)
// ---------------------------------------------------------------------------

export interface LibraryVideo {
  id: string;
  duration_sec: number | null;
  created_at: string;
}

/** 내 예시 영상 중 숨기지 않은 ready만, 최근 올린 순(팀장 결정 2026-12-11 #76 (7)) */
export async function loadVideoLibrary(
  client: SupabaseClient,
  trainerId: string,
): Promise<LibraryVideo[]> {
  return must(
    await client
      .from("videos")
      .select("id, duration_sec, created_at")
      .eq("owner_id", trainerId)
      .eq("purpose", "example")
      .eq("upload_status", "ready")
      .eq("hidden_in_library", false)
      .order("created_at", { ascending: false }),
  ) as LibraryVideo[];
}

/** 보관함에서 숨기기(되돌리기 없음). 이미 붙인 숙제에서는 학생이 계속 본다. 실패하면 던진다 */
export async function hideLibraryVideo(client: SupabaseClient, videoId: string): Promise<void> {
  must(await client.from("videos").update({ hidden_in_library: true }).eq("id", videoId));
}

// ---------------------------------------------------------------------------
// T-17 숙제 제출 현황
// ---------------------------------------------------------------------------

export interface TargetStatus {
  student_id: string;
  nickname: string;
  submission_count: number;
  last_submitted_at: string | null;
  /** 이 숙제에 낸 마지막 제출(T-17 → T-18, #83) */
  last_submission_id: string | null;
  has_feedback: boolean;
  state: ReturnType<typeof homeworkState>;
}

export interface HomeworkStatusData {
  id: string;
  title: string;
  description: string;
  due_at: string;
  session_starts_at: string | null;
  /** 그룹은 반 이름, 1:1은 학생 닉네임 */
  who: string | null;
  submitted: TargetStatus[];
  pending: TargetStatus[];
}

/** null = 볼 수 없음(내가 낸 숙제가 아님) */
export async function loadHomeworkStatus(
  client: SupabaseClient,
  trainerId: string,
  homeworkId: string,
  now: Date,
): Promise<HomeworkStatusData | null> {
  const row = must(
    await client
      .from("homeworks")
      .select(
        "id, trainer_id, description, due_at, lesson_sessions(starts_at, group_classes(name)), homework_targets(student_id, users!student_id(nickname)), submissions(id, student_id, submitted_at, feedback_comments(id))",
      )
      .eq("id", homeworkId)
      .maybeSingle(),
  ) as {
    id: string;
    trainer_id: string;
    description: string;
    due_at: string;
    lesson_sessions: { starts_at: string; group_classes: { name: string } | null } | null;
    homework_targets: { student_id: string; users: { nickname: string } | null }[];
    submissions: {
      id: string;
      student_id: string;
      submitted_at: string;
      feedback_comments: { id: string }[];
    }[];
  } | null;
  if (!row || row.trainer_id !== trainerId) return null;
  // 대상이 아닌 학생은 보이지 않는다(HW-12)
  const targets: TargetStatus[] = row.homework_targets.map((t) => {
    const mine = row.submissions.filter((s) => s.student_id === t.student_id);
    const latest = [...mine].sort((a, b) => a.submitted_at.localeCompare(b.submitted_at)).at(-1);
    return {
      student_id: t.student_id,
      nickname: t.users?.nickname ?? "",
      submission_count: mine.length,
      last_submitted_at: latest?.submitted_at ?? null,
      last_submission_id: latest?.id ?? null,
      has_feedback: mine.some((s) => s.feedback_comments.length > 0),
      state: homeworkState({ due_at: row.due_at, submission_count: mine.length }, now),
    };
  });
  targets.sort(byNickname);
  const groupName = row.lesson_sessions?.group_classes?.name ?? null;
  return {
    id: row.id,
    title: homeworkTitle(row.description),
    description: row.description,
    due_at: row.due_at,
    session_starts_at: row.lesson_sessions?.starts_at ?? null,
    who: groupName ?? (targets.length === 1 ? (targets[0]?.nickname ?? null) : null),
    submitted: targets.filter((t) => t.state.submitted),
    pending: targets.filter((t) => !t.state.submitted),
  };
}

// ---------------------------------------------------------------------------
// T-13 출결 체크 (이슈 #73)
// ---------------------------------------------------------------------------

/** null = 볼 수 없음(내 회차가 아님) */
export async function loadAttendanceSession(
  client: SupabaseClient,
  trainerId: string,
  sessionId: string,
): Promise<TrainerSession | null> {
  return loadOwnSession(client, trainerId, sessionId);
}

export interface AttendanceRecord {
  student_id: string;
  attendance: AttendanceStatus;
}

/**
 * 출결 기록(ATT-01~03). 서버 함수 check-attendance 한 번에 고른 학생 전원을 보낸다.
 * 차감·남은 횟수·1회 남음 알림은 서버가 한다. 실패하면 던진다(오류 내용은 화면·로그에 쓰지 않는다).
 */
export async function checkAttendance(
  client: SupabaseClient,
  sessionId: string,
  records: readonly AttendanceRecord[],
): Promise<void> {
  const { error } = await client.functions.invoke("check-attendance", {
    body: { session_id: sessionId, records },
  });
  if (error) throw new Error("check-attendance failed");
}
