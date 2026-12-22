// 회차 시간 변경·회차 취소·보강 만들기 서버 함수의 핵심 처리 (이슈 #178, 팀장 결정 T1~T5(추천안),
// docs/erd.md 4장 "회차 시간 변경·회차 취소·보강"·"쓰기 경로"·8장 schedule_changed, 결정 2026-11-19(트레이너 취소 = 사전 취소),
// SCH-03, SCH-06, SCH-08, ATT-01, ATT-02, NOTI-02, ADM-02, AUTH-07)
//
// Deno 진입점(index.ts)과 나눈다. 이 파일은 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
// 규칙(대상 회차·끝 시각·시각 검사·보강 가능 횟수·레슨 길이)은 @vocals/shared 함수를 쓰고 여기서 다시 만들지 않는다.
//
// 세 동작(T-12·T-14). 동작마다 db.transaction 하나로 쓰고, 실패하면 아무것도 쓰지 않는다(알림·푸시도 없다).
// - reschedule: 자기 회차(시작 전·scheduled·차감 없음)의 starts_at을 옮기고 ends_at은 원래 길이만큼 따라간다.
//               새 시각은 지금보다 뒤이고 그 Asia/Seoul 날짜가 참여 행 수강권 모두의 valid_until 이하. kind·참여 행·숙제는 그대로.
// - cancel:     자기 회차(같은 조건)를 canceled로, 미체크 참여 행은 pre_canceled·canceled_by trainer(차감 없음, ATT-02).
//               학생이 스스로 사전 취소한 행은 그대로. 숙제가 붙은 회차는 has_homework. 이미 취소된 자기 회차는 바꾸지 않고 ok.
// - makeup:     끝나지 않은 자기 학생 수강권 하나에 보강 회차(makeup·고정 일정·반 없음·offline·scheduled)와 참여 행(none) 하나.
//               보강 가능 횟수(remaining − 예정 미체크 참여 행)가 0이면 no_makeup_left. 수강권 행을 잠가 동시에 불려도 한 번만.
// - 회차 행을 잠그고(for update) 상태를 본다 → 같은 회차가 동시에 두 번 불려도 한 번만 바뀐다.
// - 정지된 트레이너도 한다(ADM-02). 탈퇴한 트레이너·학생·운영자는 not_trainer.
// - 없거나 남의 것은 같은 결과(not_found).
// - 클라이언트가 보낸 ends_at·status·kind·trainer_id·student_id·group_class_id·fixed_schedule_id는 쓰지 않는다.
// - 학생 알림 행: 그 회차 참여 행 중 canceled_by = student가 아닌 행마다 schedule_changed { ticket_id: 그 행의 수강권 }(결정 T5).
//   트랜잭션이 끝난 뒤 공통 보내기 동작으로 푸시(#85). deps.env·deps.fetch가 없으면 건너뛰고, 실패해도 결과는 그대로다.
// - 로그를 남기지 않는다(요청 본문·사용자 id를 다루지 않게, CLAUDE.md 보안).
import {
  canChangeSession,
  isMakeupDuration,
  makeupAvailable,
  rescheduledEndsAt,
  sessionStartError,
} from "@vocals/shared";
import { pushPendingAfterWork } from "../_shared/push.ts";
import type { PushDeps } from "../_shared/push.ts";

export interface SessionSql {
  query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

/** 서버 권한(RLS를 거치지 않는) Postgres 연결. transaction(fn)은 fn이 던지면 전부 되돌린다 */
export interface SessionDb extends SessionSql {
  transaction<T>(fn: (tx: SessionSql) => Promise<T>): Promise<T>;
}

export const MANAGE_SESSION_ACTIONS = ["reschedule", "cancel", "makeup"] as const;
export type ManageSessionAction = (typeof MANAGE_SESSION_ACTIONS)[number];

export const MANAGE_SESSION_ERROR_CODES = [
  "unauthenticated",
  "not_trainer",
  "not_found",
  "not_changeable",
  "has_homework",
  "invalid_request",
  "starts_in_past",
  "exceeds_valid_until",
  "no_makeup_left",
] as const;
export type ManageSessionErrorCode = (typeof MANAGE_SESSION_ERROR_CODES)[number];

export type ManageSessionResult =
  { ok: true; session_id: string } | { ok: false; error: ManageSessionErrorCode };

export interface ManageSessionInput {
  /** 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null */
  callerId: string | null;
  /**
   * 시간 변경: { action: "reschedule", session_id, starts_at }
   * 회차 취소: { action: "cancel", session_id }
   * 보강:     { action: "makeup", ticket_id, starts_at, duration_min }
   * starts_at은 시간대가 붙은 ISO 8601 시각 글자, duration_min은 10~240 정수. 다른 키는 쓰지 않는다
   */
  body: unknown;
  /** 지금 시각. "시작 전"과 "새 시작 시각이 지금보다 뒤"의 기준. 진입점은 new Date()를 넘긴다 */
  now: Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 시간대가 붙은 ISO 8601 시각: 2026-12-24T19:00:00+09:00, 2026-12-24T10:00:00.000Z */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

function parseInstant(v: unknown): Date | null {
  if (typeof v !== "string" || !INSTANT.test(v)) return null;
  const at = new Date(v);
  return Number.isNaN(at.getTime()) ? null : at;
}

class Rejected extends Error {
  constructor(readonly code: ManageSessionErrorCode) {
    super(code);
  }
}

type Request =
  | { action: "reschedule"; sessionId: string; startsAt: Date }
  | { action: "cancel"; sessionId: string }
  | { action: "makeup"; ticketId: string; startsAt: Date; durationMin: number };

/** body 모양 검사. 틀리면 null → invalid_request */
function parseBody(body: unknown): Request | null {
  if (!isObject(body)) return null;
  const action = body.action;
  if (action === "cancel") {
    return isUuid(body.session_id) ? { action, sessionId: body.session_id } : null;
  }
  if (action === "reschedule") {
    const startsAt = parseInstant(body.starts_at);
    if (!isUuid(body.session_id) || !startsAt) return null;
    return { action, sessionId: body.session_id, startsAt };
  }
  if (action === "makeup") {
    const startsAt = parseInstant(body.starts_at);
    if (!isUuid(body.ticket_id) || !startsAt || !isMakeupDuration(body.duration_min)) return null;
    return { action, ticketId: body.ticket_id, startsAt, durationMin: body.duration_min };
  }
  return null;
}

/** 부른 사람: role = trainer이고 탈퇴하지 않음 (users 행이 없거나 학생·운영자·탈퇴면 not_trainer) */
async function requireTrainer(tx: SessionSql, callerId: string): Promise<void> {
  const r = await tx.query<{ role: string; status: string }>(
    `select role::text as role, status::text as status from public.users where id = $1::uuid`,
    [callerId],
  );
  const me = r.rows[0];
  if (!me || me.role !== "trainer" || me.status !== "active") throw new Rejected("not_trainer");
}

type LockedSession = {
  status: string;
  starts_ms: number;
  ends_ms: number;
  has_deducted: boolean;
};

/** 부른 트레이너의 회차를 잠가 읽는다. 없거나 남의 것이면 not_found */
async function lockOwnSession(
  tx: SessionSql,
  callerId: string,
  sessionId: string,
): Promise<LockedSession> {
  const r = await tx.query<LockedSession>(
    `select s.status::text as status,
            extract(epoch from s.starts_at)::float8 * 1000 as starts_ms,
            extract(epoch from s.ends_at)::float8 * 1000 as ends_ms,
            exists (
              select 1 from public.session_attendees a where a.session_id = s.id and a.deducted
            ) as has_deducted
       from public.lesson_sessions s
      where s.id = $1::uuid and s.trainer_id = $2::uuid
      for update of s`,
    [sessionId, callerId],
  );
  const s = r.rows[0];
  if (!s) throw new Rejected("not_found");
  return {
    status: s.status,
    starts_ms: Number(s.starts_ms),
    ends_ms: Number(s.ends_ms),
    has_deducted: s.has_deducted === true,
  };
}

const changeable = (s: LockedSession, now: Date) =>
  canChangeSession(
    { status: s.status, starts_at: new Date(s.starts_ms), has_deducted: s.has_deducted },
    now,
  );

/** 학생 알림 행 (NOTI-02, 결정 T5): 스스로 사전 취소하지 않은 참여 학생마다 그 행의 수강권으로 하나 */
async function notifyAttendees(tx: SessionSql, sessionId: string): Promise<void> {
  await tx.query(
    `insert into public.notifications (user_id, type, payload)
     select a.student_id, 'schedule_changed', jsonb_build_object('ticket_id', a.ticket_id)
       from public.session_attendees a
      where a.session_id = $1::uuid and a.canceled_by is distinct from 'student'`,
    [sessionId],
  );
}

/** reschedule: 회차 시간 변경 (SCH-03, 완료 조건 1~4) */
async function reschedule(
  tx: SessionSql,
  callerId: string,
  req: Extract<Request, { action: "reschedule" }>,
  now: Date,
): Promise<boolean> {
  const s = await lockOwnSession(tx, callerId, req.sessionId);
  if (!changeable(s, now)) throw new Rejected("not_changeable");

  const tickets = await tx.query<{ valid_until: string }>(
    `select t.valid_until::text as valid_until
       from public.session_attendees a
       join public.tickets t on t.id = a.ticket_id
      where a.session_id = $1::uuid`,
    [req.sessionId],
  );
  const error = sessionStartError({
    starts_at: req.startsAt,
    now,
    valid_until: tickets.rows.map((t) => t.valid_until),
  });
  if (error) throw new Rejected(error);

  const endsAt = rescheduledEndsAt(
    { starts_at: new Date(s.starts_ms), ends_at: new Date(s.ends_ms) },
    req.startsAt,
  );
  await tx.query(
    `update public.lesson_sessions set starts_at = $2::timestamptz, ends_at = $3::timestamptz
      where id = $1::uuid`,
    [req.sessionId, req.startsAt.toISOString(), endsAt.toISOString()],
  );
  await notifyAttendees(tx, req.sessionId);
  return true;
}

/** cancel: 트레이너 회차 취소 = 사전 취소, 차감 없음 (SCH-06, ATT-02, 결정 2026-11-19, 완료 조건 6·7) */
async function cancel(
  tx: SessionSql,
  callerId: string,
  req: Extract<Request, { action: "cancel" }>,
  now: Date,
): Promise<boolean> {
  const s = await lockOwnSession(tx, callerId, req.sessionId);
  // 같은 회차를 두 번 취소해도 결과가 같다: 이미 취소된 자기 회차는 아무것도 바꾸지 않고 성공(알림도 다시 만들지 않는다)
  if (s.status === "canceled") return false;
  if (!changeable(s, now)) throw new Rejected("not_changeable");

  const homework = await tx.query<{ id: string }>(
    `select id from public.homeworks where session_id = $1::uuid limit 1`,
    [req.sessionId],
  );
  if (homework.rows.length > 0) throw new Rejected("has_homework");

  await tx.query(`update public.lesson_sessions set status = 'canceled' where id = $1::uuid`, [
    req.sessionId,
  ]);
  await tx.query(
    `update public.session_attendees
        set attendance = 'pre_canceled', canceled_by = 'trainer'
      where session_id = $1::uuid and attendance = 'none'`,
    [req.sessionId],
  );
  await notifyAttendees(tx, req.sessionId);
  return true;
}

/** makeup: 보강 회차 만들기 (SCH-08, 결정 T3·T4, 완료 조건 9·10) */
async function makeup(
  tx: SessionSql,
  callerId: string,
  req: Extract<Request, { action: "makeup" }>,
  now: Date,
): Promise<string> {
  // 수강권 행을 잠근다: 같은 수강권에 동시에 불리면 나중 것은 앞의 것이 만든 회차를 센다
  const ticket = await tx.query<{
    status: string;
    remaining_sessions: number;
    valid_until: string;
    student_id: string;
  }>(
    `select t.status::text as status, t.remaining_sessions, t.valid_until::text as valid_until, e.student_id
       from public.tickets t
       join public.enrollments e on e.id = t.enrollment_id
      where t.id = $1::uuid and e.trainer_id = $2::uuid
      for update of t`,
    [req.ticketId, callerId],
  );
  const t = ticket.rows[0];
  if (!t || t.status === "ended") throw new Rejected("not_found");

  const unchecked = await tx.query<{ n: number }>(
    `select count(*)::int as n
       from public.session_attendees a
       join public.lesson_sessions s on s.id = a.session_id
      where a.ticket_id = $1::uuid and a.attendance = 'none' and s.status = 'scheduled'`,
    [req.ticketId],
  );
  const available = makeupAvailable({
    remaining_sessions: Number(t.remaining_sessions),
    scheduled_unchecked: Number(unchecked.rows[0]?.n ?? 0),
  });
  if (available < 1) throw new Rejected("no_makeup_left");

  const error = sessionStartError({ starts_at: req.startsAt, now, valid_until: [t.valid_until] });
  if (error) throw new Rejected(error);

  const endsAt = new Date(req.startsAt.getTime() + req.durationMin * 60_000);
  const session = await tx.query<{ id: string }>(
    `insert into public.lesson_sessions (trainer_id, fixed_schedule_id, group_class_id, kind, mode, starts_at, ends_at, status)
     values ($1::uuid, null, null, 'makeup', 'offline', $2::timestamptz, $3::timestamptz, 'scheduled')
     returning id`,
    [callerId, req.startsAt.toISOString(), endsAt.toISOString()],
  );
  const sessionId = session.rows[0]?.id;
  if (!sessionId) throw new Error("lesson_sessions insert returned no row");

  await tx.query(
    `insert into public.session_attendees (session_id, ticket_id, student_id)
     values ($1::uuid, $2::uuid, $3::uuid)`,
    [sessionId, req.ticketId, t.student_id],
  );
  await notifyAttendees(tx, sessionId);
  return sessionId;
}

/** 회차 시간 변경·회차 취소·보강 만들기 (이슈 #178) */
export async function manageSession(
  deps: { db: SessionDb } & PushDeps,
  input: ManageSessionInput,
): Promise<ManageSessionResult> {
  const callerId = input.callerId;
  if (!isUuid(callerId)) return { ok: false, error: "unauthenticated" };

  const req = parseBody(input.body);
  if (!req) return { ok: false, error: "invalid_request" };

  const now = input.now;
  let sessionId: string;
  let changed: boolean;
  try {
    [sessionId, changed] = await deps.db.transaction(
      async (tx): Promise<[string, boolean]> => {
        await requireTrainer(tx, callerId);
        if (req.action === "reschedule")
          return [req.sessionId, await reschedule(tx, callerId, req, now)];
        if (req.action === "cancel") return [req.sessionId, await cancel(tx, callerId, req, now)];
        return [await makeup(tx, callerId, req, now), true];
      },
    );
  } catch (error) {
    if (error instanceof Rejected) return { ok: false, error: error.code };
    throw error;
  }
  // 푸시 (NOTI-02, #85): 트랜잭션이 끝난 뒤. 실패해도 결과는 성공 그대로
  if (changed) await pushPendingAfterWork(deps.db, deps);
  return { ok: true, session_id: sessionId };
}
