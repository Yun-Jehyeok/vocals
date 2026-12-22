// T-12 일정 변경·회차 취소와 T-14 보강 만들기(이슈 #178, SCH-03, SCH-06, SCH-08). 쓰기는 서버 함수 manage-session 한 번뿐이다.
// 회차·참여 행을 앱이 직접 쓰지 않는다(결정 T1: 클라이언트 시간 수정 정책을 없앴다). ends_at·status·kind는 보내지 않는다.
// 오류 내용은 화면 문구로만 바꾸고 로그에 남기지 않는다. 테이블·컬럼 이름은 docs/erd.md 그대로다.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { TicketStatus } from "@vocals/shared";
import { makeupAvailable } from "@vocals/shared";
import { must } from "../lib/useLoader";

export type ManageSessionBody =
  | { action: "reschedule"; session_id: string; starts_at: string }
  | { action: "cancel"; session_id: string }
  | { action: "makeup"; ticket_id: string; starts_at: string; duration_min: number };

/** 화면이 다르게 다루는 서버 오류 코드(design 5장 #178). 그 밖·연결 오류는 failed */
export type ManageSessionError =
  | "not_changeable"
  | "not_found"
  | "has_homework"
  | "starts_in_past"
  | "exceeds_valid_until"
  | "no_makeup_left"
  | "failed";

export type ManageSessionResult =
  { ok: true; session_id: string } | { ok: false; error: ManageSessionError };

const KNOWN: readonly ManageSessionError[] = [
  "not_changeable",
  "not_found",
  "has_homework",
  "starts_in_past",
  "exceeds_valid_until",
  "no_makeup_left",
];

/** manage-session 한 번. 오류 코드는 functions.invoke 오류의 context(응답) 본문에서 읽는다 */
export async function manageSession(
  client: SupabaseClient,
  body: ManageSessionBody,
): Promise<ManageSessionResult> {
  try {
    const { data, error } = await client.functions.invoke("manage-session", { body });
    if (!error) {
      const result = data as { ok?: unknown; session_id?: unknown } | null;
      return result?.ok === true && typeof result.session_id === "string"
        ? { ok: true, session_id: result.session_id }
        : { ok: false, error: "failed" };
    }
    const context = (error as { context?: unknown }).context as
      { status?: unknown; json?: () => Promise<unknown> } | undefined;
    if (!context || typeof context.json !== "function") return { ok: false, error: "failed" };
    let code: unknown = null;
    try {
      code = ((await context.json()) as { error?: unknown } | null)?.error;
    } catch {
      code = null;
    }
    const known = KNOWN.find((k) => k === code);
    return { ok: false, error: known ?? "failed" };
  } catch {
    return { ok: false, error: "failed" };
  }
}

// ---------------------------------------------------------------------------
// T-14 보강 만들기
// ---------------------------------------------------------------------------

export interface MakeupTarget {
  ticket_id: string;
  student_id: string;
  nickname: string;
  profile_image_url: string | null;
  ticket: {
    lesson_type: string;
    ticket_type: string;
    total_sessions: number;
    remaining_sessions: number;
    valid_until: string;
    status: TicketStatus;
  };
  /** 보강 가능 횟수(결정 T4) */
  available: number;
  /** 레슨 길이 기본값(분): 그 수강권 회차의 최근 길이, 회차가 없으면 상품 길이. 모르면 null */
  duration_min: number | null;
}

/** null = 만들 수 없음(내 학생의 수강권이 아님 또는 끝난 수강권) */
export async function loadMakeupTarget(
  client: SupabaseClient,
  trainerId: string,
  ticketId: string,
): Promise<MakeupTarget | null> {
  const [ticketRes, attendeeRes] = await Promise.all([
    client
      .from("tickets")
      .select(
        "id, lesson_type, ticket_type, total_sessions, remaining_sessions, valid_until, status, enrollments!inner(student_id, trainer_id, users!student_id(nickname, profile_image_url)), lesson_products(duration_min)",
      )
      .eq("id", ticketId)
      .maybeSingle(),
    client
      .from("session_attendees")
      .select("attendance, lesson_sessions!inner(starts_at, ends_at, status)")
      .eq("ticket_id", ticketId),
  ]);
  const t = must(ticketRes) as {
    id: string;
    lesson_type: string;
    ticket_type: string;
    total_sessions: number;
    remaining_sessions: number;
    valid_until: string;
    status: TicketStatus;
    enrollments: {
      student_id: string;
      trainer_id: string;
      users: { nickname: string; profile_image_url: string | null } | null;
    } | null;
    lesson_products: { duration_min: number } | null;
  } | null;
  if (!t || !t.enrollments || t.enrollments.trainer_id !== trainerId || t.status === "ended")
    return null;
  const rows = must(attendeeRes) as {
    attendance: string;
    lesson_sessions: { starts_at: string; ends_at: string; status: string } | null;
  }[];
  const sessions = rows.flatMap((r) => (r.lesson_sessions ? [r] : []));
  const unchecked = sessions.filter(
    (r) => r.attendance === "none" && r.lesson_sessions?.status === "scheduled",
  ).length;
  const latest = [...sessions].sort((a, b) =>
    String(b.lesson_sessions?.starts_at).localeCompare(String(a.lesson_sessions?.starts_at)),
  )[0]?.lesson_sessions;
  const latestMinutes = latest
    ? Math.round(
        (new Date(latest.ends_at).getTime() - new Date(latest.starts_at).getTime()) / 60_000,
      )
    : null;
  return {
    ticket_id: t.id,
    student_id: t.enrollments.student_id,
    nickname: t.enrollments.users?.nickname ?? "",
    profile_image_url: t.enrollments.users?.profile_image_url ?? null,
    ticket: {
      lesson_type: t.lesson_type,
      ticket_type: t.ticket_type,
      total_sessions: t.total_sessions,
      remaining_sessions: t.remaining_sessions,
      valid_until: t.valid_until,
      status: t.status,
    },
    available: makeupAvailable({
      remaining_sessions: t.remaining_sessions,
      scheduled_unchecked: unchecked,
    }),
    duration_min: latestMinutes ?? t.lesson_products?.duration_min ?? null,
  };
}

/** T-14 주소(ticket = tickets.id) */
export function makeupPath(ticketId: string): string {
  return `/makeup/${ticketId}`;
}
