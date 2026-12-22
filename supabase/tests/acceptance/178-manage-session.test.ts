// 인수 테스트: 이슈 #178 트레이너 일정 변경·회차 취소·보강 만들기 — 서버 함수 manage-session
//   완료 조건 1(대상)·2·3·4·6·7·10·11·12·14(서버)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #178 완료 조건, 팀장 결정 T1~T5(추천안), docs/erd.md 4장 "회차 시간 변경·회차 취소·보강"·8장 schedule_changed,
//   docs/tech-stack.md 3.6, 결정 2026-11-19(트레이너 취소 = 사전 취소), PRD SCH-03, SCH-06, SCH-08, ATT-01, ATT-02, NOTI-02
//
// 계약(함수 이름·입력·결과·오류 코드)은 178-fixture.ts 머리말에 있다. 요약:
//   import { manageSession } from "supabase/functions/manage-session/core.ts"
//   manageSession({ db, env?, fetch? }, { callerId, body, now })
//     body: { action: "reschedule", session_id, starts_at } | { action: "cancel", session_id }
//         | { action: "makeup", ticket_id, starts_at, duration_min }
//     → { ok: true, session_id } | { ok: false, error: "unauthenticated" | "not_trainer" | "not_found" | "not_changeable"
//         | "has_homework" | "invalid_request" | "starts_in_past" | "exceeds_valid_until" | "no_makeup_left" }
//
// 판정 방법(#82와 같다)
//   - 테스트마다 바깥 트랜잭션 하나를 열고(끝나면 되돌린다) 서버 함수에는 service_role 연결을 savepoint 트랜잭션으로 준다.
//   - 실패하면 판정 표 전체(178-fixture.ts ALL_TABLES)가 부르기 전과 같아야 한다.
//   - 주요 성공 경로는 PGlite 그대로와 "postgres.js 직렬화 흉내"(79-fixture.ts postgresJsRunner) 두 가지로 돌린다.
//   - "동시에 두 번"은 커밋하는 연결로 두 호출을 함께 보낸다(따로 만든 DB, PGlite는 연결 하나라 실제 병렬은 아니다).
//   - 개발 전에는 core.ts가 없어 서버 함수 테스트가 모두 실패한다. 정상이다. "준비 데이터" 확인은 개발 전에도 통과한다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUPABASE_DIR } from "../helpers/db.ts";
import { loadCheckAttendance } from "./73-fixture.ts";
import { ENV, PHRASE, expoDouble } from "./85-fixture.ts";
import type { FetchLike } from "./85-fixture.ts";
import {
  FUNCTION_DIR,
  HW_ON_A_HW,
  LS,
  NICK,
  NOW,
  SEED,
  ST,
  TK,
  TOKEN,
  TR,
  committingDb,
  createBundle178Db,
  kst,
  loadManageSession,
  postgresJsRunner,
  savepointDb,
  snapshot,
  uuid178,
} from "./178-fixture.ts";
import type { ManageResult } from "./178-fixture.ts";

let db: PGlite;

beforeAll(async () => {
  db = await createBundle178Db();
});
afterAll(async () => {
  await db?.close();
});

type Driver = "pglite" | "postgres.js";
type PushOpts = { env?: { EXPO_ACCESS_TOKEN?: string }; fetch?: FetchLike };
type Ctx = {
  tx: Transaction;
  call: (
    callerId: string | null,
    body: unknown,
    opts?: { now?: Date } & PushOpts,
  ) => Promise<ManageResult>;
  rows: <R>(sql: string, params?: unknown[]) => Promise<R[]>;
};

/** 바깥 트랜잭션 안에서 service_role로 fn. 끝나면 항상 되돌린다 */
async function inWorld<T>(fn: (ctx: Ctx) => Promise<T>, driver: Driver = "pglite"): Promise<T> {
  const manageSession = await loadManageSession();
  let result: T | undefined;
  let failure: unknown;
  let failed = false;
  await db.transaction(async (tx) => {
    try {
      await tx.exec("set local role service_role");
      const sessionDb = savepointDb(
        tx,
        driver === "postgres.js" ? postgresJsRunner(tx) : undefined,
      );
      const ctx: Ctx = {
        tx,
        call: (callerId, body, opts = {}) =>
          manageSession(
            {
              db: sessionDb,
              ...(opts.env ? { env: opts.env } : {}),
              ...(opts.fetch ? { fetch: opts.fetch } : {}),
            },
            { callerId, body, now: opts.now ?? NOW },
          ),
        rows: async <R>(sql: string, params: unknown[] = []) =>
          (await tx.query<R>(sql, params)).rows,
      };
      result = await fn(ctx);
    } catch (error) {
      failed = true;
      failure = error;
    }
    await tx.rollback();
  });
  if (failed) throw failure;
  return result as T;
}

/** 실패해야 하는 호출: 실패 코드와 "아무것도 바뀌지 않음" */
async function expectRejected(
  ctx: Ctx,
  callerId: string | null,
  body: unknown,
  codes: string[],
  now: Date = NOW,
): Promise<void> {
  const before = await snapshot(ctx.tx);
  const result = await ctx.call(callerId, body, { now });
  expect(result.ok, JSON.stringify(result)).toBe(false);
  if (!result.ok) expect(codes).toContain(result.error);
  expect(await snapshot(ctx.tx)).toEqual(before);
}

function okSession(result: ManageResult): string {
  if (!result.ok) throw new Error(`성공해야 하는데 실패했다: ${JSON.stringify(result)}`);
  expect(typeof result.session_id).toBe("string");
  return result.session_id;
}

const reschedule = (sessionId: string, startsAt: unknown, extra: Record<string, unknown> = {}) => ({
  action: "reschedule",
  session_id: sessionId,
  starts_at: startsAt,
  ...extra,
});
const cancel = (sessionId: string, extra: Record<string, unknown> = {}) => ({
  action: "cancel",
  session_id: sessionId,
  ...extra,
});
const makeup = (
  ticketId: string,
  startsAt: unknown,
  durationMin: unknown = 50,
  extra: Record<string, unknown> = {},
) => ({
  action: "makeup",
  ticket_id: ticketId,
  starts_at: startsAt,
  duration_min: durationMin,
  ...extra,
});

type SessionRow = {
  id: string;
  trainer_id: string;
  kind: string;
  mode: string;
  status: string;
  fixed_schedule_id: string | null;
  group_class_id: string | null;
  starts: string;
  ends: string;
};
async function sessionRow(ctx: Ctx, id: string): Promise<SessionRow | undefined> {
  const [row] = await ctx.rows<SessionRow>(
    `select id::text, trainer_id::text, kind::text, mode::text, status::text,
            fixed_schedule_id::text, group_class_id::text,
            to_char(starts_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') as starts,
            to_char(ends_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') as ends
       from public.lesson_sessions where id = $1`,
    [id],
  );
  return row;
}
type AttendeeRow = {
  id: string;
  ticket_id: string;
  student_id: string;
  attendance: string;
  canceled_by: string | null;
  deducted: boolean;
  session_amount: number | null;
  checked_at: string | null;
};
async function attendees(ctx: Ctx, sessionId: string): Promise<AttendeeRow[]> {
  return ctx.rows<AttendeeRow>(
    `select id::text, ticket_id::text, student_id::text, attendance::text, canceled_by::text, deducted,
            session_amount, checked_at::text
       from public.session_attendees where session_id = $1 order by student_id`,
    [sessionId],
  );
}
async function remaining(ctx: Ctx, ticketId: string): Promise<number> {
  const [r] = await ctx.rows<{ n: number }>(
    `select remaining_sessions as n from public.tickets where id = $1`,
    [ticketId],
  );
  return Number(r?.n);
}
type NewNotification = { id: string; user_id: string; type: string; payload: unknown };
/** 이번 트랜잭션에서 만든 알림(준비 데이터·seed 알림은 하루 전으로 옮겨 두었다) */
async function newNotifications(ctx: Ctx): Promise<NewNotification[]> {
  return ctx.rows<NewNotification>(
    `select id::text, user_id::text, type::text, payload
       from public.notifications where created_at > now() - interval '1 hour'
      order by user_id, id`,
  );
}
/** 보강 가능 횟수(결정 T4)를 DB에서 직접 센다 */
async function makeupAvailable(ctx: Ctx, ticketId: string): Promise<number> {
  const [r] = await ctx.rows<{ n: number }>(
    `select t.remaining_sessions - (
              select count(*) from public.session_attendees a
                join public.lesson_sessions s on s.id = a.session_id
               where a.ticket_id = t.id and a.attendance = 'none' and s.status = 'scheduled'
            )::int as n
       from public.tickets t where t.id = $1`,
    [ticketId],
  );
  return Number(r?.n);
}

const NEXT_TIME = "2026-12-25T20:30:00+09:00";

// ===========================================================================
// 준비 데이터 (개발 전에도 통과)
// ===========================================================================

describe("#178 준비 데이터 — 대상 회차·보강 가능 횟수(결정 T4)", () => {
  it("SCH-08: TK.A 보강 가능 1(남은 6 − 예정 미체크 5: 지난 미체크·오늘·12/24·12/26·보강), TK.B 0, TK.G 7", async () => {
    await db.transaction(async (tx) => {
      const ctx = {
        tx,
        rows: async <R>(s: string, p: unknown[] = []) => (await tx.query<R>(s, p)).rows,
      };
      expect(await makeupAvailable(ctx as Ctx, TK.A)).toBe(1);
      expect(await makeupAvailable(ctx as Ctx, TK.B)).toBe(0);
      expect(await makeupAvailable(ctx as Ctx, TK.G)).toBe(7);
      await tx.rollback();
    });
  });
});

// ===========================================================================
// 1·4·14 대상과 권한 (서버)
// ===========================================================================

describe("#178 완료 조건 1·4·14 시간 변경·취소 대상과 부른 사람 — SCH-03, SCH-06, ADM-02, AUTH-07 (결정 T1·T2)", () => {
  const NOT_TARGET: [string, string][] = [
    ["이미 시작했고 끝나지 않은 회차(오늘 14:30)", LS.A_NOW],
    ["지난 미체크 회차", LS.A_PAST],
    ["지난 출석(차감) 회차", LS.A_DONE],
    ["취소된 회차", LS.A_CANCELED],
    ["시작 전이지만 차감된 참여 행이 있는 회차", LS.A_DEDUCTED],
  ];
  for (const [what, sessionId] of NOT_TARGET) {
    it(`SCH-03: ${what}의 시간 변경 → not_changeable, 아무것도 바뀌지 않는다`, async () => {
      await inWorld(async (ctx) => {
        await expectRejected(ctx, TR.ME, reschedule(sessionId, NEXT_TIME), ["not_changeable"]);
      });
    });
    it(`SCH-06: ${what}의 취소 → not_changeable(취소된 회차는 ok도 됨), 아무것도 바뀌지 않는다`, async () => {
      await inWorld(async (ctx) => {
        const before = await snapshot(ctx.tx);
        const result = await ctx.call(TR.ME, cancel(sessionId));
        if (sessionId === LS.A_CANCELED && result.ok) expect(result.session_id).toBe(sessionId);
        else {
          expect(result.ok).toBe(false);
          if (!result.ok) expect(result.error).toBe("not_changeable");
        }
        expect(await snapshot(ctx.tx)).toEqual(before);
      });
    });
  }

  it.each<[string, string | null, string, string[]]>([
    ["로그인 안 함", null, LS.A_NEXT, ["unauthenticated"]],
    ["학생(그 회차의 학생)", ST.A, LS.A_NEXT, ["not_trainer", "not_found"]],
    ["운영자", SEED.admin, LS.A_NEXT, ["not_trainer", "not_found"]],
    ["다른 트레이너", TR.OTHER, LS.A_NEXT, ["not_found"]],
    ["내가 남의 회차를", TR.ME, LS.O1, ["not_found"]],
    ["탈퇴한 트레이너가 자기 회차를", TR.WD, LS.W1, ["not_trainer", "not_found"]],
    ["없는 회차", TR.ME, uuid178(999), ["not_found"]],
  ])(
    "SCH-03·SCH-06·AUTH-07: %s → 시간 변경·취소 모두 거절, 아무것도 바뀌지 않는다",
    async (_w, caller, sessionId, codes) => {
      await inWorld(async (ctx) => {
        await expectRejected(ctx, caller, reschedule(sessionId, NEXT_TIME), codes);
        await expectRejected(ctx, caller, cancel(sessionId), codes);
      });
    },
  );

  it("ADM-02: 정지된 트레이너는 자기 회차의 시간을 바꾸고 취소한다", async () => {
    await inWorld(async (ctx) => {
      expect(
        okSession(await ctx.call(TR.SUSP, reschedule(LS.S1, "2026-12-25T17:00:00+09:00"))),
      ).toBe(LS.S1);
      expect((await sessionRow(ctx, LS.S1))?.starts).toBe("2026-12-25 17:00");
      expect(okSession(await ctx.call(TR.SUSP, cancel(LS.S1)))).toBe(LS.S1);
      expect((await sessionRow(ctx, LS.S1))?.status).toBe("canceled");
    });
  });
});

// ===========================================================================
// 2 시간 변경
// ===========================================================================

describe("#178 완료 조건 2 시간 변경: starts_at이 바뀌고 ends_at은 원래 길이만큼, 나머지는 그대로 — SCH-03 (결정 T1)", () => {
  for (const driver of ["pglite", "postgres.js"] as const) {
    it(`SCH-03 (${driver}): 12/24 19:00(50분) → 12/25 20:30이면 끝은 21:20, 종류·고정 일정·참여 행·수강권·숙제는 그대로`, async () => {
      await inWorld(async (ctx) => {
        const before = await sessionRow(ctx, LS.A_NEXT);
        const attendeesBefore = await attendees(ctx, LS.A_NEXT);
        const tables = await snapshot(ctx.tx, [
          "tickets",
          "homeworks",
          "fixed_schedules",
          "fixed_schedule_slots",
        ]);
        expect(okSession(await ctx.call(TR.ME, reschedule(LS.A_NEXT, NEXT_TIME)))).toBe(LS.A_NEXT);
        expect(await sessionRow(ctx, LS.A_NEXT)).toEqual({
          ...before,
          starts: "2026-12-25 20:30",
          ends: "2026-12-25 21:20",
        });
        expect(await attendees(ctx, LS.A_NEXT)).toEqual(attendeesBefore);
        expect(
          await snapshot(ctx.tx, [
            "tickets",
            "homeworks",
            "fixed_schedules",
            "fixed_schedule_slots",
          ]),
        ).toEqual(tables);
      }, driver);
    });
  }

  it("SCH-03: 다른 회차는 바뀌지 않는다(회차 수 그대로, 새 회차가 생기지 않는다)", async () => {
    await inWorld(async (ctx) => {
      const others = await ctx.rows(
        `select * from public.lesson_sessions where id <> $1 order by id`,
        [LS.A_NEXT],
      );
      okSession(await ctx.call(TR.ME, reschedule(LS.A_NEXT, NEXT_TIME)));
      expect(
        await ctx.rows(`select * from public.lesson_sessions where id <> $1 order by id`, [
          LS.A_NEXT,
        ]),
      ).toEqual(others);
    });
  });

  it("SCH-03: UTC로 쓴 시각(…Z)도 같은 순간으로 받는다", async () => {
    await inWorld(async (ctx) => {
      okSession(await ctx.call(TR.ME, reschedule(LS.A_NEXT, "2026-12-25T11:30:00Z")));
      expect((await sessionRow(ctx, LS.A_NEXT))?.starts).toBe("2026-12-25 20:30");
      expect((await sessionRow(ctx, LS.A_NEXT))?.ends).toBe("2026-12-25 21:20");
    });
  });

  it("SCH-03: body의 ends_at·status·kind·fixed_schedule_id·trainer_id는 쓰지 않는다", async () => {
    await inWorld(async (ctx) => {
      okSession(
        await ctx.call(
          TR.ME,
          reschedule(LS.A_NEXT, NEXT_TIME, {
            ends_at: "2026-12-25T23:59:00+09:00",
            status: "canceled",
            kind: "makeup",
            fixed_schedule_id: null,
            trainer_id: TR.OTHER,
          }),
        ),
      );
      const row = await sessionRow(ctx, LS.A_NEXT);
      expect(row).toMatchObject({
        ends: "2026-12-25 21:20",
        status: "scheduled",
        kind: "regular",
        trainer_id: TR.ME,
      });
      expect(row?.fixed_schedule_id).not.toBeNull();
    });
  });

  it("SCH-03 결정 T2: 숙제가 붙은 회차도 시간은 바꾼다(숙제는 그 회차에 그대로, 마감 그대로)", async () => {
    await inWorld(async (ctx) => {
      const hwBefore = await ctx.rows(`select * from public.homeworks where id = $1`, [HW_ON_A_HW]);
      okSession(await ctx.call(TR.ME, reschedule(LS.A_HW, "2026-12-27T19:00:00+09:00")));
      expect((await sessionRow(ctx, LS.A_HW))?.starts).toBe("2026-12-27 19:00");
      expect(await ctx.rows(`select * from public.homeworks where id = $1`, [HW_ON_A_HW])).toEqual(
        hwBefore,
      );
    });
  });

  it("SCH-03 SCH-05: 학생이 사전 취소한 참여 행은 그대로 둔다(1:1 회차의 시간 변경)", async () => {
    await inWorld(async (ctx) => {
      const before = await attendees(ctx, LS.A_STU);
      okSession(await ctx.call(TR.ME, reschedule(LS.A_STU, "2026-12-30T19:00:00+09:00")));
      expect(await attendees(ctx, LS.A_STU)).toEqual(before);
    });
  });
});

// ===========================================================================
// 3 시각·유효기간 검사
// ===========================================================================

describe("#178 완료 조건 3 새 시작 시각이 지금 이전이거나 유효기간 뒤면 저장하지 않는다 — SCH-03", () => {
  it.each<[string, string]>([
    ["지금과 같은 시각", "2026-12-22T15:00:00+09:00"],
    ["지금보다 1분 앞", "2026-12-22T14:59:00+09:00"],
    ["어제", "2026-12-21T19:00:00+09:00"],
  ])("SCH-03: %s → starts_in_past", async (_w, at) => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, TR.ME, reschedule(LS.A_NEXT, at), ["starts_in_past"]);
    });
  });

  it("SCH-03: 지금보다 1분 뒤는 저장된다", async () => {
    await inWorld(async (ctx) => {
      okSession(await ctx.call(TR.ME, reschedule(LS.A_NEXT, "2026-12-22T15:01:00+09:00")));
      expect((await sessionRow(ctx, LS.A_NEXT))?.starts).toBe("2026-12-22 15:01");
    });
  });

  it.each<[string, string]>([
    ["유효기간 다음 날 00:00(서울)", "2027-01-11T00:00:00+09:00"],
    ["UTC로는 유효기간 날이지만 서울로는 다음 날 00:30", "2027-01-10T15:30:00Z"],
  ])("SCH-03: TK.B(유효기간 2027-01-10) 회차를 %s로 → exceeds_valid_until", async (_w, at) => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, TR.ME, reschedule(LS.B1, at), ["exceeds_valid_until"]);
    });
  });

  it("SCH-03: 유효기간 마지막 날 23:30(서울) 시작은 저장된다(끝이 다음 날이어도)", async () => {
    await inWorld(async (ctx) => {
      okSession(await ctx.call(TR.ME, reschedule(LS.B1, "2027-01-10T23:30:00+09:00")));
      expect(await sessionRow(ctx, LS.B1)).toMatchObject({
        starts: "2027-01-10 23:30",
        ends: "2027-01-11 00:30",
      });
    });
  });

  it.each<[string, unknown]>([
    ["body 없음", null],
    ["action 없음", { session_id: LS.A_NEXT, starts_at: NEXT_TIME }],
    ["모르는 action", { action: "delete", session_id: LS.A_NEXT }],
    ["starts_at 없음", { action: "reschedule", session_id: LS.A_NEXT }],
    ["starts_at이 시각이 아님", reschedule(LS.A_NEXT, "내일 저녁")],
    ["starts_at이 숫자", reschedule(LS.A_NEXT, 1766662200000)],
    ["session_id 없음", { action: "cancel" }],
  ])("SCH-03: %s → invalid_request(또는 not_found), 아무것도 바뀌지 않는다", async (_w, body) => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, TR.ME, body, ["invalid_request", "not_found"]);
    });
  });
});

// ===========================================================================
// 6·7 회차 취소
// ===========================================================================

describe("#178 완료 조건 6 회차 취소 = 사전 취소, 차감 없음 — SCH-06, ATT-01, ATT-02 (결정 2026-11-19)", () => {
  for (const driver of ["pglite", "postgres.js"] as const) {
    it(`SCH-06 ATT-02 (${driver}): 12/24 회차 취소 → canceled, 참여 행 pre_canceled·trainer·미차감, 남은 횟수 6 그대로, 시각 그대로`, async () => {
      await inWorld(async (ctx) => {
        const before = await sessionRow(ctx, LS.A_NEXT);
        const [rowBefore] = await attendees(ctx, LS.A_NEXT);
        expect(okSession(await ctx.call(TR.ME, cancel(LS.A_NEXT)))).toBe(LS.A_NEXT);
        expect(await sessionRow(ctx, LS.A_NEXT)).toEqual({ ...before, status: "canceled" });
        const rows = await attendees(ctx, LS.A_NEXT);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          id: rowBefore?.id,
          ticket_id: TK.A,
          student_id: ST.A,
          attendance: "pre_canceled",
          canceled_by: "trainer",
          deducted: false,
          session_amount: null,
        });
        expect(await remaining(ctx, TK.A)).toBe(6);
      }, driver);
    });
  }

  it("SCH-06: 그룹 회차 취소 → 미체크 학생은 pre_canceled·trainer, 스스로 사전 취소한 학생은 canceled_by student 그대로, 수강권 그대로", async () => {
    await inWorld(async (ctx) => {
      const hBefore = (await attendees(ctx, LS.GR)).find((a) => a.student_id === ST.H);
      const tickets = await snapshot(ctx.tx, ["tickets"]);
      okSession(await ctx.call(TR.ME, cancel(LS.GR)));
      expect((await sessionRow(ctx, LS.GR))?.status).toBe("canceled");
      const rows = await attendees(ctx, LS.GR);
      expect(rows.find((a) => a.student_id === ST.G)).toMatchObject({
        attendance: "pre_canceled",
        canceled_by: "trainer",
        deducted: false,
        session_amount: null,
      });
      expect(rows.find((a) => a.student_id === ST.H)).toEqual(hBefore);
      expect(await snapshot(ctx.tx, ["tickets"])).toEqual(tickets);
    });
  });

  it("SCH-06: 학생이 사전 취소한 1:1 회차도 취소되고 그 참여 행은 canceled_by student 그대로", async () => {
    await inWorld(async (ctx) => {
      const before = await attendees(ctx, LS.A_STU);
      okSession(await ctx.call(TR.ME, cancel(LS.A_STU)));
      expect((await sessionRow(ctx, LS.A_STU))?.status).toBe("canceled");
      expect(await attendees(ctx, LS.A_STU)).toEqual(before);
    });
  });

  it("SCH-06: 같은 회차를 두 번 취소해도 결과가 같다(두 번째는 ok 또는 not_changeable, 표·알림이 그대로)", async () => {
    await inWorld(async (ctx) => {
      okSession(await ctx.call(TR.ME, cancel(LS.A_NEXT)));
      const after = await snapshot(ctx.tx);
      const second = await ctx.call(TR.ME, cancel(LS.A_NEXT));
      if (!second.ok) expect(second.error).toBe("not_changeable");
      expect(await snapshot(ctx.tx)).toEqual(after);
    });
  });

  it("SCH-06: 다른 회차의 참여 행·회차는 바뀌지 않는다", async () => {
    await inWorld(async (ctx) => {
      const others = await ctx.rows(
        `select a.*, s.status as s_status from public.session_attendees a
           join public.lesson_sessions s on s.id = a.session_id where s.id <> $1 order by a.id`,
        [LS.A_NEXT],
      );
      okSession(await ctx.call(TR.ME, cancel(LS.A_NEXT)));
      expect(
        await ctx.rows(
          `select a.*, s.status as s_status from public.session_attendees a
             join public.lesson_sessions s on s.id = a.session_id where s.id <> $1 order by a.id`,
          [LS.A_NEXT],
        ),
      ).toEqual(others);
    });
  });

  it("SCH-06 SCH-08: 취소하면 남는 횟수가 보강 가능 횟수로 돌아온다(1 → 2)", async () => {
    await inWorld(async (ctx) => {
      expect(await makeupAvailable(ctx, TK.A)).toBe(1);
      okSession(await ctx.call(TR.ME, cancel(LS.A_NEXT)));
      expect(await makeupAvailable(ctx, TK.A)).toBe(2);
    });
  });
});

describe("#178 완료 조건 7 숙제가 붙은 회차는 취소하지 않는다 — SCH-06 (결정 T2)", () => {
  it("SCH-06: 숙제가 있는 12/26 회차 취소 → has_homework, 아무것도 바뀌지 않는다", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, TR.ME, cancel(LS.A_HW), ["has_homework"]);
    });
  });
});

// ===========================================================================
// 10·11 보강
// ===========================================================================

describe("#178 완료 조건 10 보강 만들기: makeup 회차 하나와 참여 행 하나 — SCH-08 (결정 T3·T4)", () => {
  for (const driver of ["pglite", "postgres.js"] as const) {
    it(`SCH-08 (${driver}): TK.A 보강 12/28 11:00 50분 → 새 회차(makeup·고정 일정·반 없음·offline·scheduled)와 참여 행(none·미차감)`, async () => {
      await inWorld(async (ctx) => {
        const countBefore = (await ctx.rows(`select id from public.lesson_sessions`)).length;
        const id = okSession(await ctx.call(TR.ME, makeup(TK.A, "2026-12-28T11:00:00+09:00", 50)));
        expect((await ctx.rows(`select id from public.lesson_sessions`)).length).toBe(
          countBefore + 1,
        );
        expect(await sessionRow(ctx, id)).toEqual({
          id,
          trainer_id: TR.ME,
          kind: "makeup",
          mode: "offline",
          status: "scheduled",
          fixed_schedule_id: null,
          group_class_id: null,
          starts: "2026-12-28 11:00",
          ends: "2026-12-28 11:50",
        });
        const rows = await attendees(ctx, id);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          ticket_id: TK.A,
          student_id: ST.A,
          attendance: "none",
          canceled_by: null,
          deducted: false,
          session_amount: null,
          checked_at: null,
        });
        expect(await remaining(ctx, TK.A)).toBe(6);
        expect(await makeupAvailable(ctx, TK.A)).toBe(0);
      }, driver);
    });
  }

  it("SCH-08 결정 T4: 보강 가능 1을 쓴 뒤 두 번째 보강 → no_makeup_left(지난 미체크 회차도 센다)", async () => {
    await inWorld(async (ctx) => {
      okSession(await ctx.call(TR.ME, makeup(TK.A, "2026-12-28T11:00:00+09:00")));
      await expectRejected(ctx, TR.ME, makeup(TK.A, "2026-12-30T11:00:00+09:00"), [
        "no_makeup_left",
      ]);
    });
  });

  it("SCH-08: 보강 가능 0인 수강권(TK.B) → no_makeup_left", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, TR.ME, makeup(TK.B, "2026-12-28T11:00:00+09:00"), [
        "no_makeup_left",
      ]);
    });
  });

  it("SCH-08: 끝난 수강권(TK.E) → no_makeup_left 또는 not_found", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, TR.ME, makeup(TK.E, "2026-12-28T11:00:00+09:00"), [
        "no_makeup_left",
        "not_found",
      ]);
    });
  });

  it("SCH-08: 취소로 남은 횟수가 생기면 그만큼 보강을 만든다(취소 1 → 보강 2개까지, 세 번째는 no_makeup_left)", async () => {
    await inWorld(async (ctx) => {
      okSession(await ctx.call(TR.ME, cancel(LS.A_NEXT)));
      okSession(await ctx.call(TR.ME, makeup(TK.A, "2026-12-28T11:00:00+09:00")));
      okSession(await ctx.call(TR.ME, makeup(TK.A, "2026-12-30T11:00:00+09:00")));
      await expectRejected(ctx, TR.ME, makeup(TK.A, "2027-01-04T11:00:00+09:00"), [
        "no_makeup_left",
      ]);
    });
  });

  it("SCH-08: 그룹 수강권 학생의 보강도 개별 회차(반 없음)", async () => {
    await inWorld(async (ctx) => {
      const id = okSession(await ctx.call(TR.ME, makeup(TK.G, "2026-12-28T11:00:00+09:00", 60)));
      expect(await sessionRow(ctx, id)).toMatchObject({
        kind: "makeup",
        group_class_id: null,
        fixed_schedule_id: null,
        ends: "2026-12-28 12:00",
      });
      expect((await attendees(ctx, id)).map((a) => [a.student_id, a.ticket_id])).toEqual([
        [ST.G, TK.G],
      ]);
    });
  });

  it.each<[string, unknown]>([
    ["9분", 9],
    ["241분", 241],
    ["정수가 아님(50.5)", 50.5],
    ['글자("50")', "50"],
    ["null", null],
  ])("SCH-08: 레슨 길이 %s → invalid_request", async (_w, minutes) => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, TR.ME, makeup(TK.A, "2026-12-28T11:00:00+09:00", minutes), [
        "invalid_request",
      ]);
    });
  });

  it("SCH-08: 레슨 길이 없음(키가 없다) → invalid_request", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(
        ctx,
        TR.ME,
        { action: "makeup", ticket_id: TK.A, starts_at: "2026-12-28T11:00:00+09:00" },
        ["invalid_request"],
      );
    });
  });

  it.each<[number, string]>([
    [10, "2026-12-28 11:10"],
    [240, "2026-12-28 15:00"],
  ])("SCH-08: 레슨 길이 경계 %i분은 저장된다(끝 %s)", async (minutes, ends) => {
    await inWorld(async (ctx) => {
      const id = okSession(
        await ctx.call(TR.ME, makeup(TK.A, "2026-12-28T11:00:00+09:00", minutes)),
      );
      expect((await sessionRow(ctx, id))?.ends).toBe(ends);
    });
  });

  it("SCH-08 SCH-03: 시작 시각이 지금 이전 → starts_in_past", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, TR.ME, makeup(TK.A, "2026-12-22T15:00:00+09:00"), [
        "starts_in_past",
      ]);
    });
  });

  it("SCH-08 SCH-03: 유효기간(2027-12-22) 다음 날 → exceeds_valid_until, 마지막 날 23:00은 저장", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, TR.ME, makeup(TK.A, "2027-12-23T00:00:00+09:00"), [
        "exceeds_valid_until",
      ]);
      const id = okSession(await ctx.call(TR.ME, makeup(TK.A, "2027-12-22T23:00:00+09:00")));
      expect((await sessionRow(ctx, id))?.starts).toBe("2027-12-22 23:00");
    });
  });

  it("SCH-08: body의 kind·group_class_id·fixed_schedule_id·student_id·ends_at은 쓰지 않는다", async () => {
    await inWorld(async (ctx) => {
      const id = okSession(
        await ctx.call(
          TR.ME,
          makeup(TK.A, "2026-12-28T11:00:00+09:00", 50, {
            kind: "regular",
            group_class_id: uuid178(41),
            fixed_schedule_id: uuid178(61),
            student_id: ST.B,
            ends_at: "2026-12-28T23:00:00+09:00",
            status: "canceled",
          }),
        ),
      );
      expect(await sessionRow(ctx, id)).toMatchObject({
        kind: "makeup",
        group_class_id: null,
        fixed_schedule_id: null,
        status: "scheduled",
        ends: "2026-12-28 11:50",
      });
      expect((await attendees(ctx, id)).map((a) => a.student_id)).toEqual([ST.A]);
    });
  });

  it.each<[string, string | null, string, string[]]>([
    ["로그인 안 함", null, TK.A, ["unauthenticated"]],
    ["학생 본인", ST.A, TK.A, ["not_trainer", "not_found"]],
    ["운영자", SEED.admin, TK.A, ["not_trainer", "not_found"]],
    ["다른 트레이너가 내 학생 수강권에", TR.OTHER, TK.A, ["not_found"]],
    ["내가 남의 학생 수강권에", TR.ME, TK.O, ["not_found"]],
    ["탈퇴한 트레이너가 자기 학생 수강권에", TR.WD, TK.W, ["not_trainer", "not_found"]],
    ["없는 수강권", TR.ME, uuid178(998), ["not_found"]],
  ])("SCH-08 AUTH-07: %s → 거절, 아무것도 바뀌지 않는다", async (_w, caller, ticketId, codes) => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, caller, makeup(ticketId, "2026-12-28T11:00:00+09:00"), codes);
    });
  });

  it("ADM-02: 정지된 트레이너도 자기 학생 보강을 만든다", async () => {
    await inWorld(async (ctx) => {
      const id = okSession(await ctx.call(TR.SUSP, makeup(TK.S, "2026-12-28T11:00:00+09:00")));
      expect((await sessionRow(ctx, id))?.trainer_id).toBe(TR.SUSP);
    });
  });
});

describe("#178 완료 조건 11 보강 회차도 시간 변경·취소·출결 체크(1회 차감)를 한다 — SCH-08, SCH-03, SCH-06, ATT-01, ATT-02", () => {
  it("SCH-03 SCH-08: 보강 회차(40분) 시간 변경 → 끝은 40분 뒤, 종류는 makeup 그대로", async () => {
    await inWorld(async (ctx) => {
      okSession(await ctx.call(TR.ME, reschedule(LS.A_MK, "2027-01-03T11:00:00+09:00")));
      expect(await sessionRow(ctx, LS.A_MK)).toMatchObject({
        kind: "makeup",
        starts: "2027-01-03 11:00",
        ends: "2027-01-03 11:40",
      });
    });
  });

  it("SCH-06 SCH-08: 보강 회차 취소 → canceled, 참여 행 pre_canceled·trainer, 차감 없음", async () => {
    await inWorld(async (ctx) => {
      okSession(await ctx.call(TR.ME, cancel(LS.A_MK)));
      expect((await sessionRow(ctx, LS.A_MK))?.status).toBe("canceled");
      expect((await attendees(ctx, LS.A_MK))[0]).toMatchObject({
        attendance: "pre_canceled",
        canceled_by: "trainer",
        deducted: false,
      });
      expect(await remaining(ctx, TK.A)).toBe(6);
    });
  });

  it("ATT-01 ATT-02: 새로 만든 보강 회차는 시작 뒤 출결 체크(check-attendance)에서 '보강'으로 1회 차감된다", async () => {
    await inWorld(async (ctx) => {
      const id = okSession(await ctx.call(TR.ME, makeup(TK.A, "2026-12-28T11:00:00+09:00")));
      const checkAttendance = await loadCheckAttendance();
      const result = await checkAttendance(
        { db: savepointDb(ctx.tx) },
        {
          callerId: TR.ME,
          body: { session_id: id, records: [{ student_id: ST.A, attendance: "makeup" }] },
          now: new Date(kst("2026-12-28T12:00:00")),
        },
      );
      expect(result).toMatchObject({ ok: true });
      expect((await attendees(ctx, id))[0]).toMatchObject({ attendance: "makeup", deducted: true });
      expect(await remaining(ctx, TK.A)).toBe(5);
    });
  });
});

// ===========================================================================
// 동시에 두 번 (따로 만든 DB, 커밋한다)
// ===========================================================================

describe("#178 완료 조건 6·10 동시에 두 번 불려도 한 번만 — SCH-06, SCH-08", () => {
  let cdb: PGlite;
  beforeAll(async () => {
    cdb = await createBundle178Db();
  });
  afterAll(async () => {
    await cdb?.close();
  });

  it("SCH-06: 같은 회차 취소 두 번을 함께 → 회차 canceled, 학생 알림 하나", async () => {
    const manageSession = await loadManageSession();
    const c = committingDb(cdb);
    const results = await Promise.all([
      manageSession({ db: c }, { callerId: TR.ME, body: cancel(LS.B1), now: NOW }),
      manageSession({ db: c }, { callerId: TR.ME, body: cancel(LS.B1), now: NOW }),
    ]);
    expect(results.some((r) => r.ok)).toBe(true);
    for (const r of results) if (!r.ok) expect(r.error).toBe("not_changeable");
    const s = await cdb.query<{ status: string }>(
      `select status::text from public.lesson_sessions where id = $1`,
      [LS.B1],
    );
    expect(s.rows[0]?.status).toBe("canceled");
    const n = await cdb.query<{ n: number }>(
      `select count(*)::int as n from public.notifications
        where user_id = $1 and type = 'schedule_changed' and created_at > now() - interval '1 hour'`,
      [ST.B],
    );
    expect(n.rows[0]?.n).toBe(1);
  });

  it("SCH-08 결정 T4: 보강 가능 1인 수강권에 보강 두 번을 함께 → 하나만 생기고 나머지는 no_makeup_left", async () => {
    const manageSession = await loadManageSession();
    const c = committingDb(cdb);
    const count = async () =>
      (
        await cdb.query<{ n: number }>(
          `select count(*)::int as n from public.session_attendees a join public.lesson_sessions s on s.id = a.session_id
            where a.ticket_id = $1 and s.kind = 'makeup'`,
          [TK.A],
        )
      ).rows[0]?.n;
    const before = await count();
    const results = await Promise.all([
      manageSession(
        { db: c },
        { callerId: TR.ME, body: makeup(TK.A, "2026-12-28T11:00:00+09:00"), now: NOW },
      ),
      manageSession(
        { db: c },
        { callerId: TR.ME, body: makeup(TK.A, "2026-12-29T11:00:00+09:00"), now: NOW },
      ),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const failed = results.find((r) => !r.ok);
    expect(failed && !failed.ok ? failed.error : null).toBe("no_makeup_left");
    expect(await count()).toBe((before ?? 0) + 1);
  });
});

// ===========================================================================
// 12 알림·푸시
// ===========================================================================

describe("#178 완료 조건 12 성공하면 사전 취소하지 않은 참여 학생마다 schedule_changed, 푸시 — NOTI-02 (결정 T5)", () => {
  it.each<[string, (ctx: Ctx) => Promise<string>, [string, string][]]>([
    [
      "1:1 시간 변경",
      async (ctx) => okSession(await ctx.call(TR.ME, reschedule(LS.A_NEXT, NEXT_TIME))),
      [[ST.A, TK.A]],
    ],
    [
      "1:1 취소",
      async (ctx) => okSession(await ctx.call(TR.ME, cancel(LS.A_NEXT))),
      [[ST.A, TK.A]],
    ],
    [
      "그룹 취소(빠진학생 제외)",
      async (ctx) => okSession(await ctx.call(TR.ME, cancel(LS.GR))),
      [[ST.G, TK.G]],
    ],
    [
      "그룹 시간 변경(빠진학생 제외)",
      async (ctx) =>
        okSession(await ctx.call(TR.ME, reschedule(LS.GR, "2026-12-27T11:00:00+09:00"))),
      [[ST.G, TK.G]],
    ],
    [
      "보강 만들기",
      async (ctx) => okSession(await ctx.call(TR.ME, makeup(TK.A, "2026-12-28T11:00:00+09:00"))),
      [[ST.A, TK.A]],
    ],
    [
      "학생만 사전 취소한 1:1 회차 취소(받는 사람 없음)",
      async (ctx) => okSession(await ctx.call(TR.ME, cancel(LS.A_STU))),
      [],
    ],
  ])("NOTI-02: %s → 받는 학생·수강권이 기대와 같다", async (_w, act, expected) => {
    await inWorld(async (ctx) => {
      await act(ctx);
      const rows = await newNotifications(ctx);
      expect(rows.map((n) => [n.user_id, n.type, n.payload])).toEqual(
        expected
          .map(([student, ticket]) => [student, "schedule_changed", { ticket_id: ticket }])
          .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      );
    });
  });

  it("NOTI-02: 실패한 호출(숙제 있는 회차 취소·시간 검사 실패·남의 회차)은 알림을 만들지 않는다", async () => {
    await inWorld(async (ctx) => {
      await ctx.call(TR.ME, cancel(LS.A_HW));
      await ctx.call(TR.ME, reschedule(LS.A_NEXT, "2026-12-21T19:00:00+09:00"));
      await ctx.call(TR.OTHER, cancel(LS.A_NEXT));
      expect(await newNotifications(ctx)).toEqual([]);
    });
  });

  it("NOTI-01 NOTI-02: 트랜잭션 뒤 푸시 — 받는 학생 기기로 한 번, data에 알림 id·type·payload, 고정 문구만(이름 없음)", async () => {
    await inWorld(async (ctx) => {
      const expo = expoDouble();
      okSession(await ctx.call(TR.ME, cancel(LS.GR), { env: ENV, fetch: expo.fetch }));
      const [n] = await newNotifications(ctx);
      expect(n).toBeTruthy();
      const toG = expo.to(TOKEN.G);
      expect(toG.map((d) => d.data)).toEqual([
        { notification_id: n!.id, type: "schedule_changed", payload: { ticket_id: TK.G } },
      ]);
      expect(expo.to(TOKEN.H)).toEqual([]);
      expect(expo.to(TOKEN.A)).toEqual([]);
      const text = `${toG[0]?.title ?? ""}\n${toG[0]?.body ?? ""}`;
      expect(text).toContain(PHRASE.schedule_changed);
      for (const name of Object.values(NICK)) expect(text).not.toContain(name);
      const pushed = await ctx.rows<{ id: string }>(
        `select notification_id::text as id from public.notification_pushes where notification_id = $1`,
        [n!.id],
      );
      expect(pushed).toHaveLength(1);
    });
  });

  it.each<["throw" | "http500"]>([["throw"], ["http500"]])(
    "NOTI-02 (#85 규칙): 푸시가 실패해도(%s) 동작은 성공하고 알림 행은 남는다",
    async (mode) => {
      await inWorld(async (ctx) => {
        const result = await ctx.call(TR.ME, reschedule(LS.A_NEXT, NEXT_TIME), {
          env: ENV,
          fetch: expoDouble({ mode }).fetch,
        });
        expect(result).toMatchObject({ ok: true, session_id: LS.A_NEXT });
        expect((await sessionRow(ctx, LS.A_NEXT))?.starts).toBe("2026-12-25 20:30");
        expect(await newNotifications(ctx)).toHaveLength(1);
      });
    },
  );

  it("NOTI-02: EXPO_ACCESS_TOKEN이 없으면 Expo를 부르지 않고 동작은 성공", async () => {
    await inWorld(async (ctx) => {
      const expo = expoDouble();
      expect(
        await ctx.call(TR.ME, makeup(TK.A, "2026-12-28T11:00:00+09:00"), {
          env: {},
          fetch: expo.fetch,
        }),
      ).toMatchObject({ ok: true });
      expect(expo.calls).toEqual([]);
      expect(await newNotifications(ctx)).toHaveLength(1);
    });
  });

  it("NOTI-02: 실패한 호출은 Expo를 부르지 않는다", async () => {
    await inWorld(async (ctx) => {
      const expo = expoDouble();
      const result = await ctx.call(TR.ME, cancel(LS.A_HW), { env: ENV, fetch: expo.fetch });
      expect(result.ok).toBe(false);
      expect(expo.calls).toEqual([]);
    });
  });
});

// ===========================================================================
// 배포 준비 (정적)
// ===========================================================================

describe("#178 서버 함수 폴더·배포 안내 — SCH-03, SCH-06, SCH-08 (tech-stack 3.6)", () => {
  it("supabase/functions/manage-session/에 index.ts(Deno.serve)와 core.ts가 있다", () => {
    expect(existsSync(join(FUNCTION_DIR, "index.ts"))).toBe(true);
    expect(existsSync(join(FUNCTION_DIR, "core.ts"))).toBe(true);
    expect(readFileSync(join(FUNCTION_DIR, "index.ts"), "utf8")).toMatch(/Deno\.serve\(/);
  });

  it("supabase/README.md 함수 배포 명령에 manage-session이 있다(PM이 테스트 프로젝트에 배포)", () => {
    const readme = readFileSync(join(SUPABASE_DIR, "README.md"), "utf8");
    expect(readme).toMatch(
      /supabase(@[\d.]+)?\s+functions\s+deploy\s+manage-session\s+--project-ref\s+lzymeasuarakudsbsvpt/,
    );
  });

  it("CLAUDE.md 보안: 함수 코드의 로그(console.*)에 요청 본문·사용자 id를 넣지 않는다", () => {
    const files = ["index.ts", "core.ts"].map((f) => join(FUNCTION_DIR, f)).filter(existsSync);
    expect(files.length).toBe(2);
    const bad = files.flatMap((p) =>
      readFileSync(p, "utf8")
        .split("\n")
        .filter(
          (l) =>
            /console\.\w+\(/.test(l) &&
            /payload|body|callerId|caller_id|user_id|student_id/.test(l),
        ),
    );
    expect(bad).toEqual([]);
  });
});
