// 출결 체크 서버 함수의 핵심 처리 (이슈 #73, erd 4장 "출결 체크", ATT-01~03, STL-02, PAY-05, PAY-07, HW-14)
//
// Deno 진입점(index.ts)과 나눈다. 이 파일은 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
// 규칙(차감 여부·회차 금액·기록 가능·차감 뒤 수강권·purge_after)은 @vocals/shared의 함수를 쓰고 여기서 다시 만들지 않는다.
//
// 쓰기(참여 행·수강권·알림·영상 purge_after)는 db.transaction 하나 안에서 한다. 판정 실패는 트랜잭션 안에서 던져
// 전부 되돌리고 { ok: false, error }로 돌려준다. 같은 행·수강권을 동시에 부르면 행 잠금(for update)으로 차례로 처리한다.
// 로그를 남기지 않는다(개인정보를 다루지 않게, CLAUDE.md 보안).
// 트랜잭션이 끝난 뒤 공통 보내기 동작으로 그 알림(ticket_one_left)을 푸시로 보낸다(#85, erd 8장). deps.env·deps.fetch가
// 없으면 건너뛰고, 푸시가 실패해도 결과는 그대로다.
import {
  ATTENDANCE_STATUSES,
  canRecordAttendance,
  isDeducted,
  practicePurgeAfter,
  selectableAttendances,
  sessionAmount,
  ticketAcceptsAttendance,
  ticketAfterDeduction,
} from "@vocals/shared";
import type {
  AttendanceStatus,
  LessonSessionKind,
  LessonSessionStatus,
  NotificationPayloads,
  TicketStatus,
} from "@vocals/shared";
import { pushPendingAfterWork } from "../_shared/push.ts";
import type { PushDeps } from "../_shared/push.ts";

export interface AttendanceSql {
  query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

/** 서버 권한(RLS를 거치지 않는) Postgres 연결. transaction(fn)은 fn이 던지면 전부 되돌린다 */
export interface AttendanceDb extends AttendanceSql {
  transaction<T>(fn: (tx: AttendanceSql) => Promise<T>): Promise<T>;
}

export const CHECK_ATTENDANCE_ERROR_CODES = [
  "unauthenticated",
  "forbidden",
  "not_found",
  "not_recordable",
  "already_recorded",
  "no_remaining_sessions",
  "invalid_attendance",
  "invalid_request",
] as const;
export type CheckAttendanceErrorCode = (typeof CHECK_ATTENDANCE_ERROR_CODES)[number];

export type CheckAttendanceResult = { ok: true } | { ok: false; error: CheckAttendanceErrorCode };

export interface CheckAttendanceInput {
  /** 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null */
  callerId: string | null;
  /** { session_id, records: [{ student_id, attendance }] } (erd 4장 컬럼 이름) */
  body: unknown;
  /** 기록 시각: checked_at, 시작 판정, purge_after 계산의 기준 */
  now: Date;
}

interface RecordRequest {
  student_id: string;
  attendance: string;
}

class Rejected extends Error {
  constructor(readonly code: CheckAttendanceErrorCode) {
    super(code);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** body 모양 확인. 값(attendance)이 맞는지는 회차를 읽은 뒤 본다(invalid_attendance) */
function parseBody(body: unknown): { sessionId: string; records: RecordRequest[] } | null {
  if (!isObject(body) || !isUuid(body.session_id)) return null;
  const records = body.records;
  if (!Array.isArray(records) || records.length === 0) return null;
  const parsed: RecordRequest[] = [];
  const seen = new Set<string>();
  for (const r of records) {
    if (!isObject(r) || !isUuid(r.student_id) || typeof r.attendance !== "string") return null;
    const studentId = r.student_id.toLowerCase();
    if (seen.has(studentId)) return null;
    seen.add(studentId);
    parsed.push({ student_id: studentId, attendance: r.attendance });
  }
  return { sessionId: body.session_id.toLowerCase(), records: parsed };
}

const isAttendanceStatus = (v: string): v is AttendanceStatus =>
  (ATTENDANCE_STATUSES as readonly string[]).includes(v);

interface SessionRow {
  trainer_id: string;
  kind: LessonSessionKind;
  status: LessonSessionStatus;
  starts_at: string | Date;
  trainer_status: string | null;
}
interface AttendeeRow {
  id: string;
  student_id: string;
  ticket_id: string;
  attendance: AttendanceStatus;
}
interface TicketRow {
  id: string;
  remaining_sessions: number;
  total_sessions: number;
  price_paid: number;
  status: TicketStatus;
}
interface VideoRow {
  id: string;
  purge_after: string | Date | null;
}

async function record(
  tx: AttendanceSql,
  sessionId: string,
  requests: RecordRequest[],
  callerId: string,
  now: Date,
): Promise<void> {
  // 회차와 부른 사람 (ATT-03, ADM-02 정지 허용, AUTH-07 탈퇴 불가)
  const session = (
    await tx.query<SessionRow>(
      `select s.trainer_id, s.kind::text as kind, s.status::text as status, s.starts_at,
              u.status::text as trainer_status
         from public.lesson_sessions s
         left join public.users u on u.id = s.trainer_id
        where s.id = $1::uuid
        for share of s`,
      [sessionId],
    )
  ).rows[0];
  if (!session) throw new Rejected("not_found");
  if (session.trainer_id !== callerId || session.trainer_status !== "active") {
    throw new Rejected("forbidden");
  }

  // 회차가 기록할 수 있는 상태인지 (결정 2026-12-09 (1))
  const sessionOpen = canRecordAttendance(
    {
      session: { status: session.status, starts_at: session.starts_at },
      attendee: { attendance: "none" },
    },
    now,
  );
  if (!sessionOpen) throw new Rejected("not_recordable");

  // 참여 행 잠금(id 순서). 잠근 뒤의 값으로 판정해 같은 행을 두 번 기록하지 않는다
  const attendees = (
    await tx.query<AttendeeRow>(
      `select a.id, a.student_id, a.ticket_id, a.attendance::text as attendance
         from public.session_attendees a
        where a.session_id = $1::uuid
          and a.student_id in (select jsonb_array_elements_text(($2::text)::jsonb)::uuid)
        order by a.id
        for update`,
      [sessionId, JSON.stringify(requests.map((r) => r.student_id))],
    )
  ).rows;
  const byStudent = new Map(attendees.map((a) => [a.student_id, a]));
  if (requests.some((r) => !byStudent.has(r.student_id))) throw new Rejected("invalid_request");

  const selectable = selectableAttendances(session.kind);
  const planned: { attendee: AttendeeRow; attendance: AttendanceStatus }[] = [];
  for (const r of requests) {
    const attendee = byStudent.get(r.student_id) as AttendeeRow;
    const recordable = canRecordAttendance(
      { session: { status: session.status, starts_at: session.starts_at }, attendee },
      now,
    );
    if (!recordable) throw new Rejected("already_recorded");
    // 고를 수 있는 값은 모두 차감이다(ATT-02). 차감하지 않는 값(사전 취소·미체크)은 서버 함수가 기록하지 않는다
    if (
      !isAttendanceStatus(r.attendance) ||
      !selectable.includes(r.attendance) ||
      !isDeducted(r.attendance)
    ) {
      throw new Rejected("invalid_attendance");
    }
    planned.push({ attendee, attendance: r.attendance });
  }

  // 수강권 잠금(id 순서). 같은 수강권을 동시에 차감해도 차례로 처리한다 (STL-02)
  const ticketIds = [...new Set(planned.map((p) => p.attendee.ticket_id))].sort();
  const tickets = new Map(
    (
      await tx.query<TicketRow>(
        `select t.id, t.remaining_sessions, t.total_sessions, t.price_paid, t.status::text as status
           from public.tickets t
          where t.id in (select jsonb_array_elements_text(($1::text)::jsonb)::uuid)
          order by t.id
          for update`,
        [JSON.stringify(ticketIds)],
      )
    ).rows.map((t) => [t.id, t]),
  );

  const checkedAt = now.toISOString();
  for (const { attendee, attendance } of planned) {
    const ticket = tickets.get(attendee.ticket_id);
    if (!ticket) throw new Error("참여 행의 수강권을 찾지 못했다");
    if (ticket.remaining_sessions < 1) throw new Rejected("no_remaining_sessions");
    // 끝난(ended) 수강권은 남은 횟수가 있어도(만료·환불) 기록하지 않는다. 잠근 뒤의 상태로 본다
    // (ATT-03, PAY-05, 팀장 결정 2026-12-09 끝난 수강권). 하나라도 해당되면 트랜잭션째 되돌려 아무것도 바꾸지 않는다
    if (!ticketAcceptsAttendance(ticket)) throw new Rejected("not_recordable");
    // 몇 번째 차감 = total_sessions − remaining_sessions + 1 (차감 전 값, erd 4장)
    const amount = sessionAmount({
      pricePaid: ticket.price_paid,
      totalSessions: ticket.total_sessions,
      deductionNumber: ticket.total_sessions - ticket.remaining_sessions + 1,
    });
    const after = ticketAfterDeduction({
      remaining_sessions: ticket.remaining_sessions,
      status: ticket.status,
    });

    await tx.query(
      `update public.session_attendees
          set attendance = $2::public.session_attendees_attendance, deducted = true,
              session_amount = $3::integer, checked_at = $4::timestamptz
        where id = $1::uuid`,
      [attendee.id, attendance, amount, checkedAt],
    );
    await tx.query(
      `update public.tickets
          set remaining_sessions = $2::integer, status = $3::public.tickets_status,
              end_reason = $4::public.tickets_end_reason
        where id = $1::uuid`,
      [ticket.id, after.remaining_sessions, after.status, after.end_reason],
    );
    ticket.remaining_sessions = after.remaining_sessions;
    ticket.status = after.status;

    // 1회 남음 알림 행 (PAY-07, erd 8장). 푸시는 트랜잭션이 끝난 뒤 보낸다(#85)
    if (after.one_left) {
      const payload: NotificationPayloads["ticket_one_left"] = { ticket_id: ticket.id };
      await tx.query(
        `insert into public.notifications (user_id, type, payload) values ($1::uuid, 'ticket_one_left', ($2::text)::jsonb)`,
        [attendee.student_id, JSON.stringify(payload)],
      );
    }

    // 횟수 소진: 그 수강권의 연습 영상 purge_after (HW-14, erd 5장)
    if (after.status === "ended") {
      const videos = (
        await tx.query<VideoRow>(
          `select v.id, v.purge_after from public.videos v
            where v.ticket_id = $1::uuid and v.purpose = 'practice'
            order by v.id
            for update`,
          [ticket.id],
        )
      ).rows;
      for (const v of videos) {
        const purgeAfter = practicePurgeAfter(now, v.purge_after);
        if (v.purge_after !== null && new Date(v.purge_after).getTime() === purgeAfter.getTime()) {
          continue;
        }
        await tx.query(
          `update public.videos set purge_after = $2::timestamptz where id = $1::uuid`,
          [v.id, purgeAfter.toISOString()],
        );
      }
    }
  }
}

/**
 * 한 회차의 미체크 참여 행들을 처음 기록한다 (ATT-01~03). 하나라도 실패하면 아무것도 바꾸지 않는다.
 */
export async function checkAttendance(
  deps: { db: AttendanceDb } & PushDeps,
  input: CheckAttendanceInput,
): Promise<CheckAttendanceResult> {
  const { callerId, body, now } = input;
  if (!callerId) return { ok: false, error: "unauthenticated" };
  if (!isUuid(callerId)) return { ok: false, error: "forbidden" };
  const parsed = parseBody(body);
  if (!parsed) return { ok: false, error: "invalid_request" };

  try {
    await deps.db.transaction((tx) =>
      record(tx, parsed.sessionId, parsed.records, callerId.toLowerCase(), now),
    );
  } catch (error) {
    if (error instanceof Rejected) return { ok: false, error: error.code };
    throw error;
  }
  // 푸시 (NOTI-02, #85): 트랜잭션이 끝난 뒤. 실패해도 출결 결과는 성공 그대로
  await pushPendingAfterWork(deps.db, deps);
  return { ok: true };
}
