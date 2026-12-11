// 인수 테스트(판정 때 QA가 더함): 이슈 #82 — 개발이 해석한 부분과 권한
// (QA가 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #82 완료 조건 6·7·8·12·13·14·15, 팀장 결정 2026-12-11 #82 (1)(2)(4)(5), docs/erd.md 3장 "파일럿 수강권 발급"·
//   4장 "고정 일정 입력·수정", PRD PLT-03, PLT-05, SCH-03, SCH-04, ATT-02
//
// - 발급 판정 순서(팀장이 받아들인 해석): 수강 관계가 내 것인지(not_found) → 파일럿인지(not_pilot) →
//   pilot_free·학생 active(not_found) → 수강권이 이미 있는지(already_issued). 남의 수강 관계는 파일럿이 해제된 트레이너에게도
//   not_found라 남의 것이 있는지 드러나지 않는다.
// - 첫 일정·수정은 트레이너의 승인 상태(approval_status)를 보지 않는다(정지·파일럿 해제와 같이 수업은 이어 간다).
//   탈퇴(users.status)만 막는다.
// - 수정: 회차의 참여 행이 하나라도 none이 아니거나 차감됐으면 지우지 않는다. 지울 회차가 0개여도 기존 일정을 닫고
//   새 일정·요일 줄을 만들고 학생에게 schedule_changed 알림을 남긴다(회차는 만들지 않는다).
// - 권한: 다른 트레이너·학생·로그인 안 한 사람은 발급된 파일럿 수강권과 그 일정·회차·참여 행·알림, 수강 관계를 직접 쓰지 못한다.
//   서버 함수만 쓴다(tickets 클라이언트 insert 권한 없음).
// 실제 Postgres 16 두 연결에서의 동시 발급(수강권 1개)은 판정 때 임시 클러스터에서 따로 확인했다(PR #96 QA 표).
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, asUser } from "../helpers/db.ts";
import { describeRlsMatrix } from "../helpers/rls-matrix.ts";
import {
  EN,
  FS,
  LS,
  NOW,
  PR,
  ST,
  TK,
  TODAY,
  TR,
  committingDb,
  createBundle82Db,
  loadSetFixedSchedule,
  savepointDb,
  snapshot,
  uuid82,
} from "./82-fixture.ts";
import type { ScheduleResult } from "./82-fixture.ts";

type Ctx = {
  tx: Transaction;
  call: (callerId: string | null, body: unknown, now?: Date) => Promise<ScheduleResult>;
  rows: <R>(sql: string, params?: unknown[]) => Promise<R[]>;
};

let db: PGlite;
beforeAll(async () => {
  db = await createBundle82Db();
});
afterAll(async () => {
  await db?.close();
});

/** 바깥 트랜잭션 안에서 service_role로 fn. 끝나면 항상 되돌린다 */
async function inWorld<T>(fn: (ctx: Ctx) => Promise<T>): Promise<T> {
  const setFixedSchedule = await loadSetFixedSchedule();
  let result: T | undefined;
  let failure: unknown;
  let failed = false;
  await db.transaction(async (tx) => {
    try {
      await tx.exec("set local role service_role");
      const scheduleDb = savepointDb(tx);
      result = await fn({
        tx,
        call: (callerId, body, now = NOW) =>
          setFixedSchedule({ db: scheduleDb }, { callerId, body, now }),
        rows: async <R>(sql: string, params: unknown[] = []) =>
          (await tx.query<R>(sql, params)).rows,
      });
    } catch (error) {
      failed = true;
      failure = error;
    }
    await tx.rollback();
  });
  if (failed) throw failure;
  return result as T;
}

async function expectRejected(
  ctx: Ctx,
  callerId: string | null,
  body: unknown,
  code: string,
  now: Date = NOW,
): Promise<ScheduleResult> {
  const before = await snapshot(ctx.tx);
  const result = await ctx.call(callerId, body, now);
  expect(result).toMatchObject({ ok: false, error: code });
  expect(await snapshot(ctx.tx)).toEqual(before);
  return result;
}

function okTicket(result: ScheduleResult): string {
  if (!result.ok) throw new Error(`성공해야 하는데 실패했다: ${JSON.stringify(result)}`);
  return result.ticket_id;
}

const issue = (enrollmentId: string) => ({
  mode: "issue",
  enrollment_id: enrollmentId,
  session_count: 8,
  duration_min: 50,
  effective_from: TODAY,
  slots: [
    { weekday: 1, start_time: "10:00" },
    { weekday: 4, start_time: "19:00" },
  ],
});
const change = (ticketId: string, effectiveFrom: string = TODAY) => ({
  mode: "change",
  ticket_id: ticketId,
  effective_from: effectiveFrom,
  slots: [{ weekday: 4, start_time: "20:00" }],
});

/** 상품 없는 파일럿 무료 수강권 행을 서버로 직접 넣는다(판정 준비) */
const insertPilotTicket = (ctx: Ctx, id: string, enrollmentId: string) =>
  ctx.tx.query(
    `insert into public.tickets (id, enrollment_id, product_id, lesson_type, ticket_type, total_sessions, remaining_sessions,
                                 price_paid, fee_rate, valid_until, status)
     values ($1, $2, null, 'private', 'regular', 8, 8, 0, null, '2027-12-14', 'active')`,
    [id, enrollmentId],
  );

// ===========================================================================
// 발급 판정 순서
// ===========================================================================

describe("#82 QA 발급 판정 순서: 내 수강 관계 → 파일럿 → pilot_free·학생 active → 이미 발급 — PLT-03, PLT-05, SCH-03", () => {
  it("SCH-03 파일럿이 해제된 트레이너가 남의 수강 관계로 불러도 not_pilot이 아니라 not_found(없는 수강 관계와 같은 결과)", async () => {
    await inWorld(async (ctx) => {
      const others = await expectRejected(ctx, TR.UNPILOT, issue(EN.D_PILOT2), "not_found");
      const missing = await expectRejected(ctx, TR.UNPILOT, issue(uuid82(998)), "not_found");
      expect(others).toEqual(missing);
    });
  });
  it("PLT-05 파일럿이 해제된 트레이너의 자기 pilot_free 수강 관계에 수강권이 이미 있으면 already_issued가 아니라 not_pilot", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, TR.UNPILOT, issue(EN.F_UNPILOT), "not_pilot");
    });
  });
  it("PLT-03 pilot_free = false 수강 관계에 수강권이 있으면 already_issued가 아니라 not_found", async () => {
    await inWorld(async (ctx) => {
      await ctx.tx.query(
        `insert into public.tickets (id, enrollment_id, product_id, lesson_type, ticket_type, total_sessions,
                                     remaining_sessions, price_paid, fee_rate, valid_until, status)
         values ($1, $2, $3, 'private', 'regular', 8, 8, 320000, 0.08, '2027-11-20', 'waiting_schedule')`,
        [uuid82(901), EN.C_PILOT, PR.P_PRIV8],
      );
      await expectRejected(ctx, TR.PILOT, issue(EN.C_PILOT), "not_found");
    });
  });
  it("PLT-03 탈퇴한 학생의 pilot_free 수강 관계에 수강권이 있으면 already_issued가 아니라 not_found", async () => {
    await inWorld(async (ctx) => {
      await insertPilotTicket(ctx, uuid82(902), EN.WD_PILOT);
      await expectRejected(ctx, TR.PILOT, issue(EN.WD_PILOT), "not_found");
    });
  });
});

// ===========================================================================
// 첫 일정·수정은 승인 상태를 보지 않는다
// ===========================================================================

describe("#82 QA 첫 일정·수정은 트레이너 승인 상태를 보지 않는다(탈퇴만 막는다) — SCH-01, SCH-03, SCH-04", () => {
  it.each(["pending", "rejected"] as const)(
    "SCH-03 승인 상태가 %s로 바뀐 트레이너도 결제한 수강권의 첫 일정과 수정을 한다",
    async (approval) => {
      await inWorld(async (ctx) => {
        await ctx.tx.query(
          `update public.trainer_profiles set approval_status = $2 where user_id = $1`,
          [TR.NORMAL, approval],
        );
        okTicket(
          await ctx.call(TR.NORMAL, {
            mode: "first",
            ticket_id: TK.WAIT,
            effective_from: "2026-12-16",
            slots: [{ weekday: 3, start_time: "18:00" }],
          }),
        );
        okTicket(await ctx.call(TR.NORMAL, change(TK.ACT)));
        const status = await ctx.rows<{ status: string }>(
          `select status::text from public.tickets where id = $1`,
          [TK.WAIT],
        );
        expect(status[0]?.status).toBe("active");
      });
    },
  );
});

// ===========================================================================
// 수정: 참여 행 하나라도 none이 아니면 남김, 지울 회차 0개
// ===========================================================================

describe("#82 QA 수정 때 지울 회차 판정 — SCH-04, ATT-02", () => {
  it("ATT-02 회차의 참여 행이 하나라도 none이 아니면(다른 학생의 사전 취소) 그 수강권 참여 행이 none이어도 지우지 않는다", async () => {
    await inWorld(async (ctx) => {
      await ctx.tx.query(
        `insert into public.enrollments (id, student_id, trainer_id, source, pilot_free) values ($1, $2, $3, 'marketplace', false)`,
        [uuid82(903), ST.C, TR.NORMAL],
      );
      await ctx.tx.query(
        `insert into public.tickets (id, enrollment_id, product_id, lesson_type, ticket_type, total_sessions,
                                     remaining_sessions, price_paid, fee_rate, valid_until, status)
         values ($1, $2, $3, 'private', 'regular', 4, 4, 200000, 0.08, '2027-11-20', 'active')`,
        [uuid82(904), uuid82(903), PR.N_PRIV4],
      );
      await ctx.tx.query(
        `insert into public.session_attendees (session_id, ticket_id, student_id, attendance, canceled_by)
         values ($1, $2, $3, 'pre_canceled', 'student')`,
        [LS.ACT8, uuid82(904), ST.C],
      );
      okTicket(await ctx.call(TR.NORMAL, change(TK.ACT)));
      const left = await ctx.rows<{ id: string }>(
        `select id from public.lesson_sessions where id = any($1::uuid[]) order by id`,
        [[LS.ACT4, LS.ACT8, LS.ACT9]],
      );
      expect(left.map((r) => r.id)).toEqual([LS.ACT8]);
      // 지운 2개(ACT4·ACT9)만큼만 다시 만든다: 목 20:00 12/17·12/24
      const fresh = await ctx.rows<{ starts_at: string }>(
        `select to_char(s.starts_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') as starts_at
           from public.lesson_sessions s join public.fixed_schedules f on f.id = s.fixed_schedule_id
          where f.ticket_id = $1 and f.effective_to is null order by s.starts_at`,
        [TK.ACT],
      );
      expect(fresh.map((r) => r.starts_at)).toEqual(["2026-12-17 20:00", "2026-12-24 20:00"]);
    });
  });

  it("SCH-04 지울 회차가 0개여도 기존 일정을 닫고 새 일정·요일 줄과 schedule_changed 알림을 만든다(회차·남은 횟수는 그대로)", async () => {
    const later = new Date("2027-01-12T20:00:00+09:00"); // ACT9(1/12 19:00)도 이미 시작
    await inWorld(async (ctx) => {
      const sessionsBefore = await ctx.rows(
        `select row_to_json(s)::text as s from public.lesson_sessions s
          where s.id in (select session_id from public.session_attendees where ticket_id = $1) order by s.id`,
        [TK.ACT],
      );
      const attendeesBefore = await ctx.rows(
        `select row_to_json(a)::text as a from public.session_attendees a where ticket_id = $1 order by id`,
        [TK.ACT],
      );
      const ticketBefore = await ctx.rows(
        `select row_to_json(t)::text as t from public.tickets t where id = $1`,
        [TK.ACT],
      );

      okTicket(await ctx.call(TR.NORMAL, change(TK.ACT, "2027-01-13"), later));

      expect(
        await ctx.rows(
          `select row_to_json(s)::text as s from public.lesson_sessions s
            where s.id in (select session_id from public.session_attendees where ticket_id = $1) order by s.id`,
          [TK.ACT],
        ),
      ).toEqual(sessionsBefore);
      expect(
        await ctx.rows(
          `select row_to_json(a)::text as a from public.session_attendees a where ticket_id = $1 order by id`,
          [TK.ACT],
        ),
      ).toEqual(attendeesBefore);
      expect(
        await ctx.rows(`select row_to_json(t)::text as t from public.tickets t where id = $1`, [
          TK.ACT,
        ]),
      ).toEqual(ticketBefore);

      const schedules = await ctx.rows<{
        id: string;
        effective_from: string;
        effective_to: string | null;
      }>(
        `select id, effective_from::text, effective_to::text from public.fixed_schedules
          where ticket_id = $1 order by effective_from, id`,
        [TK.ACT],
      );
      const old = schedules.find((s) => s.id === FS.ACT);
      const fresh = schedules.find((s) => s.id !== FS.ACT && s.effective_to === null);
      expect(old?.effective_to).toBe("2027-01-12");
      expect(fresh?.effective_from).toBe("2027-01-13");
      expect(
        await ctx.rows(
          `select weekday, to_char(start_time, 'HH24:MI') as start_time from public.fixed_schedule_slots
            where fixed_schedule_id = $1`,
          [fresh?.id],
        ),
      ).toEqual([{ weekday: 4, start_time: "20:00" }]);
      expect(
        await ctx.rows(`select id from public.lesson_sessions where fixed_schedule_id = $1`, [
          fresh?.id,
        ]),
      ).toEqual([]);
      expect(
        await ctx.rows(
          `select type, payload from public.notifications where user_id = $1 and type = 'schedule_changed'`,
          [ST.E],
        ),
      ).toEqual([{ type: "schedule_changed", payload: { ticket_id: TK.ACT } }]);
    });
  });
});

// ===========================================================================
// 권한: 발급된 파일럿 수강권과 그 일정·회차를 클라이언트가 직접 쓰지 못한다
// ===========================================================================

let rlsDb: PGlite;
const PILOT_TICKET = `(select id from public.tickets where enrollment_id = '${EN.A_PILOT}')`;
const FIRST_SESSION = `(select a.session_id from public.session_attendees a join public.lesson_sessions s on s.id = a.session_id
                         where a.ticket_id = ${PILOT_TICKET} order by s.starts_at limit 1)`;

describe("#82 QA 권한 준비: 파일럿 트레이너가 A에게 수강권을 발급해 둔다", () => {
  beforeAll(async () => {
    rlsDb = await createBundle82Db();
    const setFixedSchedule = await loadSetFixedSchedule();
    const result = await setFixedSchedule(
      { db: committingDb(rlsDb) },
      { callerId: TR.PILOT, body: issue(EN.A_PILOT), now: NOW },
    );
    if (!result.ok) throw new Error(`권한 판정 준비 발급 실패: ${JSON.stringify(result)}`);
  });
  afterAll(async () => {
    await rlsDb?.close();
  });

  it("PLT-03 준비: 수강권 1개·회차 8개", async () => {
    const r = await rlsDb.query<{ n: number }>(
      `select count(*)::int as n from public.session_attendees where ticket_id = ${PILOT_TICKET}`,
    );
    expect(r.rows[0]?.n).toBe(8);
  });

  describeRlsMatrix(
    {
      title:
        "#82 QA 발급된 파일럿 수강권·일정·회차·알림·수강 관계는 서버 함수만 쓴다 — PLT-03, SCH-03, SCH-01",
      actors: {
        학생: asUser(ST.A),
        다른학생: asUser(ST.B),
        파일럿: asUser(TR.PILOT),
        다른트레이너: asUser(TR.PILOT2),
        anon,
      },
      cases: {
        "tickets:A의 파일럿 수강권": {
          select: { sql: `select id from public.tickets where id = ${PILOT_TICKET}` },
          update: {
            sql: `update public.tickets set remaining_sessions = 100, total_sessions = 100 where id = ${PILOT_TICKET}`,
          },
          delete: { sql: `delete from public.tickets where id = ${PILOT_TICKET}` },
        },
        "tickets:A의 파일럿 수강권(반 배정 칸)": {
          update: {
            sql: `update public.tickets set group_class_id = null where id = ${PILOT_TICKET}`,
          },
        },
        "tickets:B에게 새 파일럿 수강권": {
          insert: {
            sql: `insert into public.tickets (enrollment_id, product_id, lesson_type, ticket_type, total_sessions,
                                              remaining_sessions, price_paid, fee_rate, valid_until, status)
                  values ($1, null, 'private', 'regular', 8, 8, 0, null, '2027-12-14', 'active')`,
            params: [EN.B_PILOT],
          },
        },
        "enrollments:A ↔ 파일럿": {
          select: { sql: `select id from public.enrollments where id = $1`, params: [EN.A_PILOT] },
          update: {
            sql: `update public.enrollments set pilot_free = false where id = $1`,
            params: [EN.A_PILOT],
          },
        },
        "fixed_schedules:A의 고정 일정": {
          insert: {
            sql: `insert into public.fixed_schedules (ticket_id, effective_from) values (${PILOT_TICKET}, '2027-02-01')`,
          },
          update: {
            sql: `update public.fixed_schedules set effective_to = '2026-12-31' where ticket_id = ${PILOT_TICKET}`,
          },
          delete: { sql: `delete from public.fixed_schedules where ticket_id = ${PILOT_TICKET}` },
        },
        "fixed_schedule_slots:A의 요일 줄": {
          insert: {
            sql: `insert into public.fixed_schedule_slots (fixed_schedule_id, weekday, start_time)
                  values ((select id from public.fixed_schedules where ticket_id = ${PILOT_TICKET}), 6, '09:00')`,
          },
          delete: {
            sql: `delete from public.fixed_schedule_slots
                   where fixed_schedule_id = (select id from public.fixed_schedules where ticket_id = ${PILOT_TICKET})`,
          },
        },
        "lesson_sessions:A의 첫 회차": {
          insert: {
            sql: `insert into public.lesson_sessions (trainer_id, kind, mode, starts_at, ends_at, status)
                  values ($1, 'regular', 'offline', '2027-01-20 10:00+09', '2027-01-20 10:50+09', 'scheduled')`,
            params: [TR.PILOT],
          },
          delete: { sql: `delete from public.lesson_sessions where id = ${FIRST_SESSION}` },
        },
        "session_attendees:A의 첫 회차 참여 행": {
          update: {
            sql: `update public.session_attendees set deducted = true where session_id = ${FIRST_SESSION}`,
          },
          delete: {
            sql: `delete from public.session_attendees where session_id = ${FIRST_SESSION}`,
          },
        },
        "notifications:A에게 schedule_set": {
          insert: {
            sql: `insert into public.notifications (user_id, type, payload)
                  values ($1, 'schedule_set', jsonb_build_object('ticket_id', $2::text))`,
            params: [ST.A, uuid82(999)],
          },
        },
      },
      rows: [
        ["학생", "tickets:A의 파일럿 수강권", "allow", "-", "deny", "deny"],
        ["다른학생", "tickets:A의 파일럿 수강권", "deny", "-", "deny", "deny"],
        ["파일럿", "tickets:A의 파일럿 수강권", "allow", "-", "deny", "deny"],
        ["다른트레이너", "tickets:A의 파일럿 수강권", "deny", "-", "deny", "deny"],
        ["anon", "tickets:A의 파일럿 수강권", "deny", "-", "deny", "deny"],
        ["학생", "tickets:A의 파일럿 수강권(반 배정 칸)", "-", "-", "deny", "-"],
        ["다른트레이너", "tickets:A의 파일럿 수강권(반 배정 칸)", "-", "-", "deny", "-"],
        ["학생", "tickets:B에게 새 파일럿 수강권", "-", "deny", "-", "-"],
        ["다른학생", "tickets:B에게 새 파일럿 수강권", "-", "deny", "-", "-"],
        ["파일럿", "tickets:B에게 새 파일럿 수강권", "-", "deny", "-", "-"],
        ["다른트레이너", "tickets:B에게 새 파일럿 수강권", "-", "deny", "-", "-"],
        ["anon", "tickets:B에게 새 파일럿 수강권", "-", "deny", "-", "-"],
        ["학생", "enrollments:A ↔ 파일럿", "allow", "-", "deny", "-"],
        ["파일럿", "enrollments:A ↔ 파일럿", "allow", "-", "deny", "-"],
        ["다른트레이너", "enrollments:A ↔ 파일럿", "deny", "-", "deny", "-"],
        ["anon", "enrollments:A ↔ 파일럿", "deny", "-", "deny", "-"],
        ["학생", "fixed_schedules:A의 고정 일정", "-", "deny", "deny", "deny"],
        ["파일럿", "fixed_schedules:A의 고정 일정", "-", "deny", "deny", "deny"],
        ["다른트레이너", "fixed_schedules:A의 고정 일정", "-", "deny", "deny", "deny"],
        ["anon", "fixed_schedules:A의 고정 일정", "-", "deny", "deny", "deny"],
        ["학생", "fixed_schedule_slots:A의 요일 줄", "-", "deny", "-", "deny"],
        ["파일럿", "fixed_schedule_slots:A의 요일 줄", "-", "deny", "-", "deny"],
        ["다른트레이너", "fixed_schedule_slots:A의 요일 줄", "-", "deny", "-", "deny"],
        ["학생", "lesson_sessions:A의 첫 회차", "-", "deny", "-", "deny"],
        ["파일럿", "lesson_sessions:A의 첫 회차", "-", "deny", "-", "deny"],
        ["다른트레이너", "lesson_sessions:A의 첫 회차", "-", "deny", "-", "deny"],
        ["anon", "lesson_sessions:A의 첫 회차", "-", "deny", "-", "deny"],
        ["학생", "session_attendees:A의 첫 회차 참여 행", "-", "-", "deny", "deny"],
        ["파일럿", "session_attendees:A의 첫 회차 참여 행", "-", "-", "deny", "deny"],
        ["다른트레이너", "session_attendees:A의 첫 회차 참여 행", "-", "-", "deny", "deny"],
        ["학생", "notifications:A에게 schedule_set", "-", "deny", "-", "-"],
        ["파일럿", "notifications:A에게 schedule_set", "-", "deny", "-", "-"],
        ["다른트레이너", "notifications:A에게 schedule_set", "-", "deny", "-", "-"],
        ["anon", "notifications:A에게 schedule_set", "-", "deny", "-", "-"],
      ],
    },
    { db: () => rlsDb },
  );
});
