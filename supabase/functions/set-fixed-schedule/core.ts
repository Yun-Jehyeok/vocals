// 고정 일정 입력·수정과 파일럿 수강권 발급 서버 함수의 핵심 처리 (이슈 #82, 팀장 결정 2026-12-11 #82 (1)~(5),
// docs/erd.md 3장 "파일럿 수강권 발급"·4장 "고정 일정 입력·수정"·8장, PLT-03, PLT-04, PLT-05, STL-06, SCH-01, SCH-03,
// SCH-04, PAY-05, ATT-02)
//
// Deno 진입점(index.ts)과 나눈다. 이 파일은 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
// 규칙(입력 검사·회차 시각·valid_until·유효기간 넘음)은 @vocals/shared의 함수를 쓰고 여기서 다시 만들지 않는다.
//
// 세 모드(T-09). 모드마다 db.transaction 하나로 쓰고, 실패하면 아무것도 쓰지 않는다.
// - issue:  파일럿 첫 수강권 발급과 첫 일정. 부른 트레이너가 approved·is_pilot·탈퇴 아님, 수강 관계가 그 트레이너의 것이고
//           pilot_free, 학생 active, 그 수강 관계에 수강권이 하나도 없을 때. 수강권은 상품·결제·반 없음, private·regular,
//           total = remaining = 입력 횟수, price_paid 0, fee_rate null, active, valid_until = 발급일(Asia/Seoul) 1년 뒤.
//           수강 관계 행을 잠그고(for update) 수강권이 있는지 본다 → 동시에 두 번 불려도 하나만 생기고 나중 것은 already_issued.
// - first:  결제한 waiting_schedule 1:1 정기권의 첫 일정. 회차 수 = remaining_sessions, 길이 = 상품 duration_min. 수강권 → active.
// - change: active 1:1 정기권의 고정 일정 수정(SCH-04). 적용일 0시(Asia/Seoul)와 지금 중 늦은 시각 이후에 시작하는
//           regular·scheduled 회차 중 참여 행이 모두 none·미차감인 것만 지우고, 지운 개수만큼 새 요일·시각으로 적용일부터 다시
//           만든다. 길이는 지운 회차 중 가장 이른 것의 길이. 기존 일정 effective_to = max(적용일 전날, 기존 effective_from).
// - first·change는 정지된 트레이너, 파일럿이 해제된 트레이너도 한다. 탈퇴한 트레이너(users.status withdrawn)는 not_trainer.
// - 대상이 없거나 남의 것이거나 조건에 맞지 않는 상태는 모두 같은 결과(not_found)로 끝낸다(erd 4장, SCH-03).
// - 클라이언트가 보낸 금액·수수료율·상태·상품·유효기간·횟수(발급 외) 같은 값은 쓰지 않는다(PLT-03).
// - 학생 알림 행: issue·first → schedule_set, change → schedule_changed, payload { ticket_id }(erd 8장).
//   트랜잭션이 끝난 뒤 공통 보내기 동작으로 푸시를 보낸다(#85). deps.env·deps.fetch가 없으면 건너뛰고, 실패해도 결과는 그대로다.
// - 여러 값(요일 줄·회차 시각·회차 id)은 배열 파라미터 대신 JSON 글자 하나로 넘긴다(드라이버마다 배열 직렬화가 달라서).
// - 로그를 남기지 않는다(요청 본문·사용자 id를 다루지 않게, CLAUDE.md 보안).
import {
  buildSessionStarts,
  FIXED_SCHEDULE_MODES,
  pilotTicketValidUntil,
  seoulInstant,
  sessionsExceedValidUntil,
  validateFixedScheduleInput,
} from "@vocals/shared";
import type { FixedScheduleMode, FixedScheduleSlot, NotificationPayloads } from "@vocals/shared";
import { pushPendingAfterWork } from "../_shared/push.ts";
import type { PushDeps } from "../_shared/push.ts";

export interface ScheduleSql {
  query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

/** 서버 권한(RLS를 거치지 않는) Postgres 연결. transaction(fn)은 fn이 던지면 전부 되돌린다 */
export interface ScheduleDb extends ScheduleSql {
  transaction<T>(fn: (tx: ScheduleSql) => Promise<T>): Promise<T>;
}

export const SET_FIXED_SCHEDULE_ERROR_CODES = [
  "unauthenticated",
  "not_trainer",
  "not_found",
  "not_pilot",
  "already_issued",
  "invalid_request",
  "exceeds_valid_until",
] as const;
export type SetFixedScheduleErrorCode = (typeof SET_FIXED_SCHEDULE_ERROR_CODES)[number];

export type SetFixedScheduleResult =
  { ok: true; ticket_id: string } | { ok: false; error: SetFixedScheduleErrorCode };

export interface SetFixedScheduleInput {
  /** 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null */
  callerId: string | null;
  /**
   * 발급:   { mode: "issue",  enrollment_id, session_count, duration_min, effective_from, slots }
   * 첫 일정: { mode: "first",  ticket_id, effective_from, slots }
   * 수정:   { mode: "change", ticket_id, effective_from, slots }
   * effective_from "YYYY-MM-DD", slots [{ weekday 0~6 (0 = 일요일), start_time "HH:MM" }] (Asia/Seoul). 다른 키는 쓰지 않는다
   */
  body: unknown;
  /** 지금 시각. 오늘 판정·지금보다 뒤인 슬롯·발급일·수정 때 지울 회차의 기준. 진입점은 new Date()를 넘긴다 */
  now: Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

class Rejected extends Error {
  constructor(readonly code: SetFixedScheduleErrorCode) {
    super(code);
  }
}

type Request =
  | {
      mode: "issue";
      enrollmentId: string;
      sessionCount: number;
      durationMin: number;
      effectiveFrom: string;
      slots: FixedScheduleSlot[];
    }
  | {
      mode: "first" | "change";
      ticketId: string;
      effectiveFrom: string;
      slots: FixedScheduleSlot[];
    };

/** body 모양과 입력값(@vocals/shared validateFixedScheduleInput) 검사. 틀리면 null → invalid_request */
function parseBody(body: unknown, now: Date): Request | null {
  if (!isObject(body)) return null;
  const mode = body.mode;
  if (typeof mode !== "string" || !(FIXED_SCHEDULE_MODES as readonly string[]).includes(mode))
    return null;
  if (!Array.isArray(body.slots) || typeof body.effective_from !== "string") return null;

  const input = {
    mode: mode as FixedScheduleMode,
    effective_from: body.effective_from,
    slots: body.slots as FixedScheduleSlot[],
    ...(mode === "issue"
      ? {
          session_count: body.session_count as number,
          duration_min: body.duration_min as number,
        }
      : {}),
  };
  if (!validateFixedScheduleInput(input, now).ok) return null;
  // 검사를 통과한 슬롯에서 요일·시각만 옮긴다(다른 키는 쓰지 않는다)
  const slots = input.slots.map((s) => ({ weekday: s.weekday, start_time: s.start_time }));

  if (mode === "issue") {
    if (!isUuid(body.enrollment_id)) return null;
    return {
      mode,
      enrollmentId: body.enrollment_id,
      sessionCount: body.session_count as number,
      durationMin: body.duration_min as number,
      effectiveFrom: input.effective_from,
      slots,
    };
  }
  if (!isUuid(body.ticket_id)) return null;
  return {
    mode: mode as "first" | "change",
    ticketId: body.ticket_id,
    effectiveFrom: input.effective_from,
    slots,
  };
}

/** 부른 사람: role = trainer이고 탈퇴하지 않음 (users 행이 없거나 학생·운영자·탈퇴면 not_trainer) */
async function requireTrainer(tx: ScheduleSql, callerId: string): Promise<void> {
  const r = await tx.query<{ role: string; status: string }>(
    `select role::text as role, status::text as status from public.users where id = $1::uuid`,
    [callerId],
  );
  const me = r.rows[0];
  if (!me || me.role !== "trainer" || me.status !== "active") throw new Rejected("not_trainer");
}

/** 고정 일정·요일 줄·회차·참여 행을 만든다(erd 4장 "만드는 행"). 고정 일정 id를 돌려준다 */
async function createSchedule(
  tx: ScheduleSql,
  o: {
    ticketId: string;
    trainerId: string;
    studentId: string;
    effectiveFrom: string;
    slots: FixedScheduleSlot[];
    starts: string[];
    durationSeconds: number;
  },
): Promise<string> {
  const schedule = await tx.query<{ id: string }>(
    `insert into public.fixed_schedules (ticket_id, effective_from)
     values ($1::uuid, $2::date)
     returning id`,
    [o.ticketId, o.effectiveFrom],
  );
  const scheduleId = schedule.rows[0]?.id;
  if (!scheduleId) throw new Error("fixed_schedules insert returned no row");

  await tx.query(
    `insert into public.fixed_schedule_slots (fixed_schedule_id, weekday, start_time)
     select $1::uuid, x.weekday, x.start_time::time
       from json_to_recordset(($2::text)::json) as x(weekday int, start_time text)`,
    [scheduleId, JSON.stringify(o.slots)],
  );

  if (o.starts.length > 0) {
    const sessions = await tx.query<{ id: string }>(
      `insert into public.lesson_sessions (trainer_id, fixed_schedule_id, kind, mode, starts_at, ends_at, status)
       select $1::uuid, $2::uuid, 'regular', 'offline', x.starts_at,
              x.starts_at + $4::float8 * interval '1 second', 'scheduled'
         from (select value::timestamptz as starts_at
                 from json_array_elements_text(($3::text)::json)) as x
       returning id`,
      [o.trainerId, scheduleId, JSON.stringify(o.starts), o.durationSeconds],
    );
    await tx.query(
      `insert into public.session_attendees (session_id, ticket_id, student_id)
       select x.value::uuid, $2::uuid, $3::uuid from json_array_elements_text(($1::text)::json) as x`,
      [JSON.stringify(sessions.rows.map((s) => s.id)), o.ticketId, o.studentId],
    );
  }
  return scheduleId;
}

/** 학생 알림 행 (PAY-05, SCH-04, erd 8장). 푸시는 트랜잭션이 끝난 뒤 보낸다(#85) */
async function notifyStudent(
  tx: ScheduleSql,
  studentId: string,
  type: "schedule_set" | "schedule_changed",
  ticketId: string,
): Promise<void> {
  const payload: NotificationPayloads[typeof type] = { ticket_id: ticketId };
  await tx.query(
    `insert into public.notifications (user_id, type, payload) values ($1::uuid, $2::text, ($3::text)::jsonb)`,
    [studentId, type, JSON.stringify(payload)],
  );
}

/** issue: 파일럿 첫 수강권 발급과 첫 일정 (PLT-03, PLT-04, PLT-05, STL-06, SCH-01) */
async function issue(
  tx: ScheduleSql,
  callerId: string,
  req: Extract<Request, { mode: "issue" }>,
  now: Date,
): Promise<string> {
  // 수강 관계를 잠근다: 같은 수강 관계로 동시에 불리면 나중 것은 앞의 것이 끝난 뒤 수강권을 본다
  const enrollment = await tx.query<{ student_id: string; pilot_free: boolean; status: string }>(
    `select e.student_id, e.pilot_free, s.status::text as status
       from public.enrollments e
       join public.users s on s.id = e.student_id
      where e.id = $1::uuid and e.trainer_id = $2::uuid
      for update of e`,
    [req.enrollmentId, callerId],
  );
  const e = enrollment.rows[0];
  if (!e) throw new Rejected("not_found");

  // PLT-05: approved·is_pilot 트레이너만 발급한다(정지·승인 전·파일럿 해제는 not_pilot)
  const profile = await tx.query<{ approval_status: string; is_pilot: boolean }>(
    `select approval_status::text as approval_status, is_pilot
       from public.trainer_profiles where user_id = $1::uuid`,
    [callerId],
  );
  const p = profile.rows[0];
  if (!p || p.approval_status !== "approved" || p.is_pilot !== true)
    throw new Rejected("not_pilot");

  if (e.pilot_free !== true || e.status !== "active") throw new Rejected("not_found");

  // 수강권이 하나라도 있으면(끝난 것 포함) 발급하지 않는다(다시 발급은 이번 범위 밖, 팀장 결정 #82 (7))
  const existing = await tx.query<{ id: string }>(
    `select id from public.tickets where enrollment_id = $1::uuid limit 1`,
    [req.enrollmentId],
  );
  if (existing.rows.length > 0) throw new Rejected("already_issued");

  const validUntil = pilotTicketValidUntil(now);
  const starts = buildSessionStarts({
    effective_from: req.effectiveFrom,
    slots: req.slots,
    count: req.sessionCount,
    now,
  });
  if (sessionsExceedValidUntil(starts, validUntil)) throw new Rejected("exceeds_valid_until");

  const ticket = await tx.query<{ id: string }>(
    `insert into public.tickets
       (enrollment_id, product_id, payment_id, group_class_id, lesson_type, ticket_type,
        total_sessions, remaining_sessions, price_paid, fee_rate, valid_until, status)
     values ($1::uuid, null, null, null, 'private', 'regular', $2::int, $2::int, 0, null, $3::date, 'active')
     returning id`,
    [req.enrollmentId, req.sessionCount, validUntil],
  );
  const ticketId = ticket.rows[0]?.id;
  if (!ticketId) throw new Error("tickets insert returned no row");

  await createSchedule(tx, {
    ticketId,
    trainerId: callerId,
    studentId: e.student_id,
    effectiveFrom: req.effectiveFrom,
    slots: req.slots,
    starts,
    durationSeconds: req.durationMin * 60,
  });
  await notifyStudent(tx, e.student_id, "schedule_set", ticketId);
  return ticketId;
}

type LockedTicket = {
  status: string;
  lesson_type: string;
  ticket_type: string;
  remaining_sessions: number;
  valid_until: string;
  student_id: string;
  duration_min: number | null;
};

/** 부른 트레이너의 수강권을 잠가 읽는다. 없거나 남의 것이면 null (SCH-03: 같은 결과) */
async function lockOwnTicket(
  tx: ScheduleSql,
  callerId: string,
  ticketId: string,
): Promise<LockedTicket | null> {
  const r = await tx.query<LockedTicket>(
    `select t.status::text as status, t.lesson_type::text as lesson_type, t.ticket_type::text as ticket_type,
            t.remaining_sessions, t.valid_until::text as valid_until, e.student_id, p.duration_min
       from public.tickets t
       join public.enrollments e on e.id = t.enrollment_id
       left join public.lesson_products p on p.id = t.product_id
      where t.id = $1::uuid and e.trainer_id = $2::uuid
      for update of t`,
    [ticketId, callerId],
  );
  return r.rows[0] ?? null;
}

const isPrivateRegular = (t: LockedTicket) =>
  t.lesson_type === "private" && t.ticket_type === "regular";

/** first: 결제한 waiting_schedule 1:1 정기권의 첫 일정 (SCH-01, PAY-05) */
async function first(
  tx: ScheduleSql,
  callerId: string,
  req: Extract<Request, { mode: "first" | "change" }>,
  now: Date,
): Promise<string> {
  const t = await lockOwnTicket(tx, callerId, req.ticketId);
  if (!t || t.status !== "waiting_schedule" || !isPrivateRegular(t) || t.duration_min === null)
    throw new Rejected("not_found");

  const starts = buildSessionStarts({
    effective_from: req.effectiveFrom,
    slots: req.slots,
    count: t.remaining_sessions,
    now,
  });
  if (sessionsExceedValidUntil(starts, t.valid_until)) throw new Rejected("exceeds_valid_until");

  await createSchedule(tx, {
    ticketId: req.ticketId,
    trainerId: callerId,
    studentId: t.student_id,
    effectiveFrom: req.effectiveFrom,
    slots: req.slots,
    starts,
    durationSeconds: t.duration_min * 60,
  });
  await tx.query(`update public.tickets set status = 'active' where id = $1::uuid`, [req.ticketId]);
  await notifyStudent(tx, t.student_id, "schedule_set", req.ticketId);
  return req.ticketId;
}

/** change: active 1:1 정기권의 고정 일정 수정 (SCH-04, ATT-02) */
async function change(
  tx: ScheduleSql,
  callerId: string,
  req: Extract<Request, { mode: "first" | "change" }>,
  now: Date,
): Promise<string> {
  const t = await lockOwnTicket(tx, callerId, req.ticketId);
  if (!t || t.status !== "active" || !isPrivateRegular(t)) throw new Rejected("not_found");

  const current = await tx.query<{ id: string }>(
    `select id from public.fixed_schedules
      where ticket_id = $1::uuid and effective_to is null
      for update`,
    [req.ticketId],
  );
  if (current.rows.length !== 1) throw new Rejected("not_found");
  const currentId = current.rows[0]?.id as string;

  // 지울 회차: 적용일 0시(Asia/Seoul)와 지금 중 늦은 시각 이후에 시작하는 그 수강권의 regular·scheduled 회차 중
  // 참여 행이 모두 none·미차감인 것. 사전 취소·취소·보강·지난·차감된 회차는 남는다(SCH-04, ATT-02)
  const deletable = await tx.query<{ id: string; seconds: number }>(
    `select s.id, extract(epoch from (s.ends_at - s.starts_at))::float8 as seconds
       from public.lesson_sessions s
      where s.kind = 'regular'
        and s.status = 'scheduled'
        and s.starts_at >= $2::timestamptz
        and s.starts_at > $3::timestamptz
        and exists (
          select 1 from public.session_attendees a where a.session_id = s.id and a.ticket_id = $1::uuid
        )
        and not exists (
          select 1 from public.session_attendees a
           where a.session_id = s.id and (a.attendance <> 'none' or a.deducted)
        )
      order by s.starts_at, s.id
      for update of s`,
    [req.ticketId, seoulInstant(req.effectiveFrom), now.toISOString()],
  );
  const removed = deletable.rows;
  const starts = buildSessionStarts({
    effective_from: req.effectiveFrom,
    slots: req.slots,
    count: removed.length,
    now,
  });
  if (sessionsExceedValidUntil(starts, t.valid_until)) throw new Rejected("exceeds_valid_until");

  if (removed.length > 0) {
    // 참여 행은 FK(on delete cascade)로 함께 지워진다. 차감된 회차는 트리거가 막는다(위에서 이미 뺐다)
    await tx.query(
      `delete from public.lesson_sessions
        where id in (select value::uuid from json_array_elements_text(($1::text)::json))`,
      [JSON.stringify(removed.map((s) => s.id))],
    );
  }

  // 기존 일정 effective_to = 적용일 전날, 그게 기존 effective_from보다 앞이면 effective_from
  await tx.query(
    `update public.fixed_schedules
        set effective_to = greatest($2::date - 1, effective_from)
      where id = $1::uuid`,
    [currentId, req.effectiveFrom],
  );

  await createSchedule(tx, {
    ticketId: req.ticketId,
    trainerId: callerId,
    studentId: t.student_id,
    effectiveFrom: req.effectiveFrom,
    slots: req.slots,
    starts,
    // 새 회차 길이 = 지운 회차 중 가장 이른 것의 길이(지운 회차가 없으면 만들 회차도 없다)
    durationSeconds: removed[0]?.seconds ?? 0,
  });
  await notifyStudent(tx, t.student_id, "schedule_changed", req.ticketId);
  return req.ticketId;
}

/** 고정 일정 입력·수정과 파일럿 수강권 발급 (이슈 #82 완료 조건 1~15) */
export async function setFixedSchedule(
  deps: { db: ScheduleDb } & PushDeps,
  input: SetFixedScheduleInput,
): Promise<SetFixedScheduleResult> {
  const callerId = input.callerId;
  if (!isUuid(callerId)) return { ok: false, error: "unauthenticated" };

  const now = input.now;
  const req = parseBody(input.body, now);
  if (!req) return { ok: false, error: "invalid_request" };

  let ticketId: string;
  try {
    ticketId = await deps.db.transaction(async (tx) => {
      await requireTrainer(tx, callerId);
      if (req.mode === "issue") return issue(tx, callerId, req, now);
      if (req.mode === "first") return first(tx, callerId, req, now);
      return change(tx, callerId, req, now);
    });
  } catch (error) {
    if (error instanceof Rejected) return { ok: false, error: error.code };
    throw error;
  }
  // 푸시 (NOTI-02, #85): 트랜잭션이 끝난 뒤. 실패해도 일정 결과는 성공 그대로
  await pushPendingAfterWork(deps.db, deps);
  return { ok: true, ticket_id: ticketId };
}
