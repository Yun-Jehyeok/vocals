// 인수 테스트: 이슈 #73 트레이너 출결 체크 — 완료 조건 A1~A9(DB·서버 함수)와 D1(함수 배포·보안)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #73 완료 조건 A·D1, docs/erd.md 3·4·5·8장(문서 PR #86), docs/decisions.md 2026-12-09 #73 (1)(2),
//   PRD ATT-01~03, ATT-06, STL-02, PAY-05, PAY-07, NOTI-02, HW-14, AUTH-07, AUTH-09, ADM-02
//
// 서버 함수는 이 레포의 첫 Edge Function이다. Deno 진입점은 로컬에서 돌릴 수 없으므로 핵심 처리(core.ts)를 직접 불러 판정한다.
// 계약(함수 이름·입력·오류 코드)은 73-fixture.ts 머리말에 있다. 요약:
//   import { checkAttendance } from "supabase/functions/check-attendance/core.ts"
//   checkAttendance({ db }, { callerId, body: { session_id, records: [{ student_id, attendance }] }, now })
//     → { ok: true } | { ok: false, error: "unauthenticated" | "forbidden" | "not_found" | "not_recordable"
//                                       | "already_recorded" | "no_remaining_sessions" | "invalid_attendance" | "invalid_request" }
//
// 판정 방법
//   - 테스트마다 바깥 트랜잭션 하나를 열고(끝나면 되돌린다) 서버 함수에는 service_role 연결을 savepoint 트랜잭션으로 준다
//     (73-fixture.ts savepointDb). 실패하면 판정 표(참여 행·수강권·알림·영상·회차)가 부르기 전과 같아야 한다.
//   - "동시에 두 번"은 PGlite가 연결 하나라 실제 병렬 실행은 만들 수 없다. 커밋하는 연결로 두 호출을 함께 보내
//     (PGlite가 차례로 실행) 한 번만 차감되는지 본다. 행 잠금(for update) 자체는 판정 때 코드로 확인한다.
//   - 개발 전에는 core.ts가 없어 서버 함수 테스트가 모두 실패한다. 정상이다.
//     A6·A9(기존 권한 회귀)·준비 상태 확인은 개발 전에도 통과한다(짝 테스트로 판정이 헛돌지 않음을 보인다).
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { sessionAmount } from "@vocals/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUPABASE_DIR, asUser, service } from "../helpers/db.ts";
import { attempt } from "../helpers/rls-matrix.ts";
import { SEED } from "../helpers/seed-ids.ts";
import {
  AS_EARLY_PURGE,
  FUNCTION_DIR,
  LS,
  LS73,
  NOW,
  NOW_PLUS_1Y,
  SA73,
  TK,
  TK73,
  U,
  U73,
  V,
  V73,
  committingDb,
  createBundle73Db,
  loadCheckAttendance,
  savepointDb,
  snapshot,
  suspendT1,
  withdrawT1,
} from "./73-fixture.ts";
import type { CheckResult, Setup } from "./73-fixture.ts";

let db: PGlite;

beforeAll(async () => {
  db = await createBundle73Db();
});
afterAll(async () => {
  await db?.close();
});

type Attendance = "present" | "absent" | "makeup" | "none" | "pre_canceled";
type Rec = { student_id: string; attendance: Attendance | string };
const body = (sessionId: string, records: Rec[]) => ({ session_id: sessionId, records });
const rec = (studentId: string, attendance: Attendance | string): Rec => ({
  student_id: studentId,
  attendance,
});

type Ctx = {
  tx: Transaction;
  check: (callerId: string | null, b: unknown, now?: Date) => Promise<CheckResult>;
  one: <R>(sql: string, params?: unknown[]) => Promise<R>;
  rows: <R>(sql: string, params?: unknown[]) => Promise<R[]>;
};

/** 바깥 트랜잭션 안에서 setup(관리자) → service_role로 fn. 끝나면 항상 되돌린다 */
async function inWorld<T>(fn: (ctx: Ctx) => Promise<T>, setup?: Setup): Promise<T> {
  const checkAttendance = await loadCheckAttendance();
  let result: T | undefined;
  let failure: unknown;
  let failed = false;
  await db.transaction(async (tx) => {
    try {
      if (setup) await setup(tx);
      await tx.exec("set local role service_role");
      const attendanceDb = savepointDb(tx);
      const ctx: Ctx = {
        tx,
        check: (callerId, b, now = NOW) =>
          checkAttendance({ db: attendanceDb }, { callerId, body: b, now }),
        one: async <R>(sql: string, params: unknown[] = []) => {
          const r = await tx.query<R>(sql, params);
          if (r.rows.length !== 1) throw new Error(`한 행이어야 한다(${r.rows.length}행): ${sql}`);
          return r.rows[0] as R;
        },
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

type AttendeeRow = {
  attendance: string;
  deducted: boolean;
  session_amount: number | null;
  checked_at: Date | null;
};
type TicketRow = {
  remaining_sessions: number;
  status: string;
  end_reason: string | null;
};
const attendee = (ctx: Ctx, sessionId: string, studentId: string) =>
  ctx.one<AttendeeRow>(
    `select attendance::text, deducted, session_amount, checked_at
       from public.session_attendees where session_id = $1 and student_id = $2`,
    [sessionId, studentId],
  );
const ticket = (ctx: Ctx, ticketId: string) =>
  ctx.one<TicketRow>(
    `select remaining_sessions, status::text, end_reason::text from public.tickets where id = $1`,
    [ticketId],
  );
const oneLeftCount = async (ctx: Ctx, studentId?: string, ticketId?: string) =>
  (
    await ctx.one<{ n: number }>(
      `select count(*)::int as n from public.notifications
        where type = 'ticket_one_left'
          and ($1::uuid is null or user_id = $1::uuid)
          and ($2::text is null or payload->>'ticket_id' = $2::text)`,
      [studentId ?? null, ticketId ?? null],
    )
  ).n;
const sameTime = (a: Date | string | null, b: Date | string) =>
  a !== null && new Date(a).getTime() === new Date(b).getTime();

/** 실패해야 하는 호출: 실패 코드와 "아무것도 바뀌지 않음" */
async function expectRejected(
  ctx: Ctx,
  callerId: string | null,
  b: unknown,
  codes: string[],
  now: Date = NOW,
) {
  const before = await snapshot(ctx.tx);
  const result = await ctx.check(callerId, b, now);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(codes).toContain(result.error);
  expect(await snapshot(ctx.tx)).toEqual(before);
}
async function expectOk(ctx: Ctx, callerId: string | null, b: unknown, now: Date = NOW) {
  const result = await ctx.check(callerId, b, now);
  expect(result).toMatchObject({ ok: true });
}

const NOT_TRAINER = ["forbidden", "not_found"];

// ===========================================================================
// 준비 상태 확인 (개발 전에도 통과)
// ===========================================================================

describe("#73 준비 상태 확인(서버로 보면 판정 대상 행이 있다)", () => {
  const exists = (sql: string, params: unknown[]) =>
    attempt(db, service, "select", { sql, params });
  it.each([
    [
      "LS.A2 지난 1:1 회차, 학생A none, TK.A 3회 남음",
      `select 1 from public.session_attendees a join public.lesson_sessions s on s.id = a.session_id
         join public.tickets t on t.id = a.ticket_id
        where a.session_id = $1 and a.student_id = $2 and a.attendance = 'none' and s.status = 'scheduled'
          and s.starts_at < '2026-12-10 12:00:00+09' and t.remaining_sessions = 3`,
      [LS.A2, U.SA],
    ],
    [
      "LS.MK 보강 회차, 학생A none",
      `select 1 from public.session_attendees a join public.lesson_sessions s on s.id = a.session_id
        where a.id = $1 and s.kind = 'makeup' and a.attendance = 'none'`,
      [SA73.MK_A],
    ],
    [
      "LS.AS 일회권 회차, 학생A none, TK.AS 1회 남음",
      `select 1 from public.session_attendees a join public.lesson_sessions s on s.id = a.session_id
         join public.tickets t on t.id = a.ticket_id
        where a.session_id = $1 and a.student_id = $2 and s.kind = 'single' and a.attendance = 'none' and t.remaining_sessions = 1`,
      [LS.AS, U.SA],
    ],
    [
      "LS.R1B 시작 전, 학생G none",
      `select 1 from public.session_attendees a join public.lesson_sessions s on s.id = a.session_id
        where a.id = $1 and s.starts_at > '2026-12-10 12:00:00+09'`,
      [SA73.R1B_G],
    ],
    [
      "LS73.CANCELED canceled, 학생A none",
      `select 1 from public.session_attendees a join public.lesson_sessions s on s.id = a.session_id
        where a.id = $1 and s.status = 'canceled' and a.attendance = 'none'`,
      [SA73.CANCELED_A],
    ],
    [
      "LS73.R1C 학생H 사전 취소",
      `select 1 from public.session_attendees where id = $1 and attendance = 'pre_canceled'`,
      [SA73.R1C_H],
    ],
    [
      "LS73.ZERO 학생A none, 수강권 0회 남음",
      `select 1 from public.session_attendees a join public.tickets t on t.id = a.ticket_id
        where a.id = $1 and a.attendance = 'none' and t.remaining_sessions = 0`,
      [SA73.ZERO_A],
    ],
    [
      "TK73.SIX 6회 100,000원, 참여 행 6개",
      `select 1 from public.tickets t where t.id = $1 and t.total_sessions = 6 and t.price_paid = 100000
          and (select count(*) from public.session_attendees a where a.ticket_id = t.id and a.attendance = 'none') = 6`,
      [TK73.SIX],
    ],
    [
      "TK73.PILOT 파일럿 무료 0원 2회",
      `select 1 from public.tickets t join public.enrollments e on e.id = t.enrollment_id
        where t.id = $1 and e.pilot_free and t.price_paid = 0 and t.remaining_sessions = 2`,
      [TK73.PILOT],
    ],
    [
      "TK.AS 연습 영상 3개(purge_after 없음·이름·늦음)",
      `select 1 from public.videos where ticket_id = $1 and purpose = 'practice' having count(*) = 3`,
      [TK.AS],
    ],
  ])("%s", async (_name, sql, params) => {
    expect(await exists(sql, params)).toBe("allow");
  });
});

// ===========================================================================
// A1 부를 수 있는 사람
// ===========================================================================

describe("#73 A1 그 회차의 트레이너만 기록한다 — ATT-03, ADM-02, AUTH-07", () => {
  const b = body(LS.A2, [rec(U.SA, "present")]);
  it.each([
    ["다른 트레이너(T2)", U.T2],
    ["그 회차의 학생(학생A)", U.SA],
    ["운영자", SEED.admin],
    ["없는 사용자", "00000000-0000-4000-8073-0000000000ff"],
  ])("ATT-03 %s가 부르면 실패하고 아무것도 바뀌지 않는다", async (_n, caller) => {
    await inWorld((ctx) => expectRejected(ctx, caller, b, NOT_TRAINER));
  });
  it("ATT-03 로그인하지 않으면(anon) unauthenticated, 아무것도 바뀌지 않는다", async () => {
    await inWorld((ctx) => expectRejected(ctx, null, b, ["unauthenticated"]));
  });
  it("AUTH-07 탈퇴한 트레이너(T1)가 부르면 실패하고 아무것도 바뀌지 않는다", async () => {
    await inWorld((ctx) => expectRejected(ctx, U.T1, b, NOT_TRAINER), withdrawT1);
  });
  it("ADM-02 정지된 트레이너(T1)는 기록한다", async () => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U.T1, b);
      expect((await attendee(ctx, LS.A2, U.SA)).attendance).toBe("present");
    }, suspendT1);
  });
  it("ATT-03 허용 짝: 그 회차의 트레이너(T1)는 기록한다", async () => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U.T1, b);
      expect((await attendee(ctx, LS.A2, U.SA)).attendance).toBe("present");
    });
  });
  it("ATT-03 T2는 자기 회차(LS.B1)는 기록하지만 T1은 그 회차를 기록하지 못한다", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, U.T1, body(LS.B1, [rec(U.SB, "present")]), NOT_TRAINER);
      await expectOk(ctx, U.T2, body(LS.B1, [rec(U.SB, "present")]));
    });
  });
});

// ===========================================================================
// A2 차감 기록
// ===========================================================================

describe("#73 A2 출석·결석·보강은 차감하고 회차 금액을 sessionAmount로 넣는다 — ATT-02, STL-02", () => {
  it("ATT-02 STL-02 1:1 출석: deducted, session_amount = sessionAmount(200000, 4, 2번째), checked_at = now, 남은 횟수 3 → 2", async () => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U.T1, body(LS.A2, [rec(U.SA, "present")]));
      const row = await attendee(ctx, LS.A2, U.SA);
      expect(row.attendance).toBe("present");
      expect(row.deducted).toBe(true);
      expect(row.session_amount).toBe(
        sessionAmount({ pricePaid: 200000, totalSessions: 4, deductionNumber: 2 }),
      );
      expect(sameTime(row.checked_at, NOW)).toBe(true);
      expect(await ticket(ctx, TK.A)).toEqual({
        remaining_sessions: 2,
        status: "active",
        end_reason: null,
      });
    });
  });
  it("ATT-02 STL-02 그룹 회차 출석·결석을 한 번에: 둘 다 차감, 회차 금액 floor(240000 / 8), 수강권마다 1회 감소", async () => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U.T1, body(LS.R1A, [rec(U.SG, "present"), rec(U.SH, "absent")]));
      const g = await attendee(ctx, LS.R1A, U.SG);
      const h = await attendee(ctx, LS.R1A, U.SH);
      expect([g.attendance, h.attendance]).toEqual(["present", "absent"]);
      expect([g.deducted, h.deducted]).toEqual([true, true]);
      const amount = sessionAmount({ pricePaid: 240000, totalSessions: 8, deductionNumber: 1 });
      expect([g.session_amount, h.session_amount]).toEqual([amount, amount]);
      expect((await ticket(ctx, TK.G)).remaining_sessions).toBe(7);
      expect((await ticket(ctx, TK.H)).remaining_sessions).toBe(7);
    });
  });
  it("ATT-02 보강 회차의 '보강'도 차감한다(1:1 정기권의 보강 회차)", async () => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U.T1, body(LS.MK, [rec(U.SA, "makeup")]));
      const row = await attendee(ctx, LS.MK, U.SA);
      expect(row.attendance).toBe("makeup");
      expect(row.deducted).toBe(true);
      expect(row.session_amount).toBe(50000);
      expect((await ticket(ctx, TK.A)).remaining_sessions).toBe(2);
    });
  });
  it("STL-02 기록하지 않은 참여 행(같은 그룹 회차의 학생H)은 none·차감 없음·session_amount 비어 있음, 수강권 그대로", async () => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U.T1, body(LS.R1A, [rec(U.SG, "present")]));
      const h = await attendee(ctx, LS.R1A, U.SH);
      expect(h).toEqual({
        attendance: "none",
        deducted: false,
        session_amount: null,
        checked_at: null,
      });
      expect((await ticket(ctx, TK.H)).remaining_sessions).toBe(8);
    });
  });
});

// ===========================================================================
// A3 끝까지 차감하면 회차 금액의 합 = 결제 금액
// ===========================================================================

describe("#73 A3 한 수강권을 끝까지 차감하면 회차 금액의 합이 price_paid — STL-02", () => {
  it("STL-02 6회 100,000원: 16,666 × 5 + 16,670 = 100,000, 마지막에 ended·used_up", async () => {
    await inWorld(async (ctx) => {
      for (const [i, sid] of LS73.SIX.entries()) {
        const at = new Date(NOW.getTime() + i * 60_000);
        await expectOk(ctx, U.T1, body(sid, [rec(U73.S6, i % 2 === 0 ? "present" : "absent")]), at);
      }
      const amounts = await ctx.rows<{ session_amount: number }>(
        `select a.session_amount from public.session_attendees a
           join public.lesson_sessions s on s.id = a.session_id
          where a.ticket_id = $1 order by a.checked_at, s.starts_at`,
        [TK73.SIX],
      );
      expect(amounts.map((r) => r.session_amount)).toEqual([
        16666, 16666, 16666, 16666, 16666, 16670,
      ]);
      expect(amounts.reduce((s, r) => s + r.session_amount, 0)).toBe(100000);
      expect(await ticket(ctx, TK73.SIX)).toEqual({
        remaining_sessions: 0,
        status: "ended",
        end_reason: "used_up",
      });
    });
  });
  it("STL-02 파일럿 무료 수강권(0원)은 회차 금액이 모두 0(비어 있지 않음)", async () => {
    await inWorld(async (ctx) => {
      for (const [i, sid] of LS73.PILOT.entries()) {
        await expectOk(
          ctx,
          U.T1,
          body(sid, [rec(U73.SP, "present")]),
          new Date(NOW.getTime() + i * 60_000),
        );
      }
      const amounts = await ctx.rows<{ session_amount: number | null; deducted: boolean }>(
        `select session_amount, deducted from public.session_attendees where ticket_id = $1`,
        [TK73.PILOT],
      );
      expect(amounts).toEqual([
        { session_amount: 0, deducted: true },
        { session_amount: 0, deducted: true },
      ]);
      expect((await ticket(ctx, TK73.PILOT)).status).toBe("ended");
    });
  });
});

// ===========================================================================
// A4 기록할 수 없는 경우
// ===========================================================================

describe("#73 A4 기록할 수 없는 회차·행·값은 실패하고 아무것도 바뀌지 않는다 — ATT-01, ATT-03, ATT-06 (결정 2026-12-09 (1))", () => {
  it("ATT-03 시작 전 회차(LS.R1B 12/12)", async () => {
    await inWorld((ctx) =>
      expectRejected(ctx, U.T1, body(LS.R1B, [rec(U.SG, "present")]), ["not_recordable"]),
    );
  });
  it("ATT-03 시작 시각 1ms 전은 실패, 시작 시각과 같으면 기록한다(starts_at ≤ now)", async () => {
    const startsAt = new Date("2026-12-01T19:00:00+09:00"); // LS.A2
    await inWorld(async (ctx) => {
      await expectRejected(
        ctx,
        U.T1,
        body(LS.A2, [rec(U.SA, "present")]),
        ["not_recordable"],
        new Date(startsAt.getTime() - 1),
      );
      await expectOk(ctx, U.T1, body(LS.A2, [rec(U.SA, "present")]), startsAt);
    });
  });
  it("ATT-03 canceled 회차(참여 행이 none이어도)", async () => {
    await inWorld((ctx) =>
      expectRejected(ctx, U.T1, body(LS73.CANCELED, [rec(U.SA, "absent")]), ["not_recordable"]),
    );
  });
  it.each([
    ["이미 출석으로 기록한 행(LS.A1)", LS.A1, U.SA, "absent"],
    ["사전 취소한 행(LS73.R1C 학생H)", LS73.R1C, U.SH, "present"],
  ])("ATT-06 %s은 다시 기록하지 못한다(출결 수정은 범위 밖)", async (_n, sid, student, value) => {
    await inWorld((ctx) =>
      expectRejected(ctx, U.T1, body(sid, [rec(student, value)]), ["already_recorded"]),
    );
  });
  it("ATT-03 허용 짝: 같은 회차(LS73.R1C)의 none 학생G는 기록한다", async () => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U.T1, body(LS73.R1C, [rec(U.SG, "present")]));
      expect((await attendee(ctx, LS73.R1C, U.SH)).attendance).toBe("pre_canceled");
    });
  });
  it("PAY-05 남은 횟수가 0인 수강권의 참여 행(LS73.ZERO)", async () => {
    await inWorld((ctx) =>
      expectRejected(ctx, U.T1, body(LS73.ZERO, [rec(U.SA, "present")]), ["no_remaining_sessions"]),
    );
  });
  it.each([
    ["일반 회차(LS.A2)에 보강", LS.A2, "makeup"],
    ["일반 회차(LS.A2)에 사전 취소", LS.A2, "pre_canceled"],
    ["일반 회차(LS.A2)에 미체크", LS.A2, "none"],
    ["보강 회차(LS.MK)에 출석", LS.MK, "present"],
    ["보강 회차(LS.MK)에 사전 취소", LS.MK, "pre_canceled"],
    ["일회권 회차(LS.AS)에 보강", LS.AS, "makeup"],
    ["없는 값", LS.A2, "late"],
  ])("ATT-01 %s → invalid_attendance", async (_n, sid, value) => {
    await inWorld((ctx) =>
      expectRejected(ctx, U.T1, body(sid, [rec(U.SA, value)]), ["invalid_attendance"]),
    );
  });
  it.each([
    ["일반 회차 결석", LS.A2, "absent"],
    ["보강 회차 결석", LS.MK, "absent"],
    ["일회권 회차 출석", LS.AS, "present"],
    ["일회권 회차 결석", LS.AS, "absent"],
  ])("ATT-01 허용 짝: %s", async (_n, sid, value) => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U.T1, body(sid, [rec(U.SA, value)]));
      expect((await attendee(ctx, sid, U.SA)).attendance).toBe(value);
    });
  });
  it.each([
    ["빈 records", body(LS.A2, [])],
    ["같은 학생 두 번", body(LS.A2, [rec(U.SA, "present"), rec(U.SA, "absent")])],
    ["그 회차 참여 행이 없는 학생(학생B)", body(LS.A2, [rec(U.SB, "present")])],
    ["session_id 없음", { records: [rec(U.SA, "present")] }],
    ["body가 객체가 아님", "present"],
  ])("ATT-03 요청이 틀림(%s) → invalid_request", async (_n, b) => {
    await inWorld((ctx) => expectRejected(ctx, U.T1, b, ["invalid_request"]));
  });
  it("ATT-03 없는 회차 id → not_found(또는 forbidden)", async () => {
    await inWorld((ctx) =>
      expectRejected(
        ctx,
        U.T1,
        body("00000000-0000-4000-8073-0000000000fe", [rec(U.SA, "present")]),
        NOT_TRAINER,
      ),
    );
  });
});

// ===========================================================================
// A5 한 번에 여러 학생, 전부 아니면 전무, 두 번 불러도 한 번 차감
// ===========================================================================

describe("#73 A5 여러 학생을 한 번에, 하나라도 실패하면 전부 그대로, 두 번 불러도 한 번만 차감 — ATT-03, STL-02", () => {
  it.each([
    ["뒤 학생이 틀린 값", [rec(U.SG, "present"), rec(U.SH, "makeup")]],
    ["앞 학생이 틀린 값", [rec(U.SG, "makeup"), rec(U.SH, "present")]],
    ["뒤 학생이 그 회차에 없음", [rec(U.SG, "present"), rec(U.SA, "present")]],
  ])("STL-02 그룹 회차 %s → 둘 다 바뀌지 않는다", async (_n, records) => {
    await inWorld(async (ctx) => {
      const before = await snapshot(ctx.tx);
      const result = await ctx.check(U.T1, body(LS.R1A, records));
      expect(result.ok).toBe(false);
      expect(await snapshot(ctx.tx)).toEqual(before);
    });
  });
  it("STL-02 같은 회차를 순서대로 두 번 부르면 두 번째는 already_recorded, 차감 1번", async () => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U.T1, body(LS.A2, [rec(U.SA, "present")]));
      await expectRejected(ctx, U.T1, body(LS.A2, [rec(U.SA, "present")]), ["already_recorded"]);
      expect((await ticket(ctx, TK.A)).remaining_sessions).toBe(2);
    });
  });

  describe("커밋하는 연결로 함께 보낸 두 호출", () => {
    let fresh: PGlite;
    beforeAll(async () => {
      fresh = await createBundle73Db();
    });
    afterAll(async () => {
      await fresh?.close();
    });
    it("STL-02 같은 행을 두 번 함께 불러도 하나만 성공하고 한 번만 차감된다", async () => {
      const checkAttendance = await loadCheckAttendance();
      const attendanceDb = committingDb(fresh);
      const call = () =>
        checkAttendance(
          { db: attendanceDb },
          { callerId: U.T1, body: body(LS.A2, [rec(U.SA, "present")]), now: NOW },
        );
      const results = await Promise.all([call(), call()]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      const failed = results.find((r) => !r.ok);
      expect(failed).toMatchObject({ ok: false, error: "already_recorded" });
      const t = await fresh.query<{ remaining_sessions: number }>(
        `select remaining_sessions from public.tickets where id = $1`,
        [TK.A],
      );
      expect(t.rows[0]?.remaining_sessions).toBe(2);
    });
  });
});

// ===========================================================================
// A6 클라이언트는 직접 쓰지 못한다 (기존 권한 회귀 + 새 DB 함수 실행 권한)
// ===========================================================================

describe("#73 A6 클라이언트는 session_attendees·tickets 차감 칸을 직접 쓰지 못한다 — ATT-03, PAY-05 (erd 4장 쓰기 경로)", () => {
  const cases = {
    "참여 행 출결 update": {
      sql: `update public.session_attendees set attendance = 'present', deducted = true, checked_at = now() where id = $1`,
      params: [SA73.MK_A],
    },
    "참여 행 insert": {
      sql: `insert into public.session_attendees (session_id, ticket_id, student_id) values ($1, $2, $3)`,
      params: [LS.A3, TK.A, U.SA],
    },
    "수강권 remaining_sessions update": {
      sql: `update public.tickets set remaining_sessions = remaining_sessions - 1 where id = $1`,
      params: [TK.A],
    },
    "수강권 status update": {
      sql: `update public.tickets set status = 'ended', end_reason = 'used_up' where id = $1`,
      params: [TK.A],
    },
    "1회 남음 알림 insert": {
      sql: `insert into public.notifications (user_id, type, payload) values ($1, 'ticket_one_left', jsonb_build_object('ticket_id', $2::text))`,
      params: [U.SA, TK.A],
    },
  } as const;
  for (const [name, c] of Object.entries(cases)) {
    const op = c.sql.trimStart().startsWith("insert") ? "insert" : "update";
    it.each([
      ["트레이너(T1)", U.T1],
      ["학생(학생A)", U.SA],
    ])(`ATT-03 %s × ${name} → 차단`, async (_n, uid) => {
      expect(await attempt(db, asUser(uid), op, { sql: c.sql, params: [...c.params] })).toBe(
        "deny",
      );
    });
    it(`ATT-03 짝: 서버(service_role) × ${name} → 허용`, async () => {
      expect(await attempt(db, service, op, { sql: c.sql, params: [...c.params] })).toBe("allow");
    });
  }

  const WRITING_FUNCTIONS_OPEN_TO_CLIENTS = `
      select p.oid::regprocedure::text as fn
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname not in ('pg_catalog', 'information_schema', 'auth', 'extensions', 'storage')
         and p.prorettype <> 'trigger'::regtype
         and p.prosrc ~* '(update|insert\\s+into)\\s+(public\\.)?(session_attendees|tickets|notifications|videos)\\M'
         and (has_function_privilege('anon', p.oid, 'execute')
              or has_function_privilege('authenticated', p.oid, 'execute'))
       order by 1`;
  it("ATT-03 참여 행·수강권·알림·영상을 쓰는 DB 함수(RPC)가 있으면 anon·authenticated에게 실행 권한이 없다", async () => {
    const r = await db.query<{ fn: string }>(WRITING_FUNCTIONS_OPEN_TO_CLIENTS);
    expect(r.rows.map((x) => x.fn)).toEqual([]);
  });
  it("ATT-03 짝: 클라이언트가 실행할 수 있는 쓰기 함수를 만들면 위 검사가 찾는다", async () => {
    const found = await db.transaction(async (tx) => {
      await tx.exec(`
        create function public.qa73_probe(t uuid) returns void language sql security definer
        as $$ update public.tickets set remaining_sessions = remaining_sessions - 1 where id = t $$;
        grant execute on function public.qa73_probe(uuid) to authenticated;`);
      const r = await tx.query<{ fn: string }>(WRITING_FUNCTIONS_OPEN_TO_CLIENTS);
      await tx.rollback();
      return r.rows.map((x) => x.fn);
    });
    expect(found).toContain("qa73_probe(uuid)");
  });
});

// ===========================================================================
// A7 1회 남음 알림 행
// ===========================================================================

describe("#73 A7 차감으로 남은 횟수가 1이 되면 ticket_one_left 알림 행 하나 — PAY-07, NOTI-02 (erd 8장)", () => {
  it("PAY-07 NOTI-02 TK.A 3 → 2(알림 없음) → 1(학생A에게 ticket_one_left, payload.ticket_id = TK.A 하나)", async () => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U.T1, body(LS.A2, [rec(U.SA, "present")]));
      expect(await oneLeftCount(ctx)).toBe(0);
      await expectOk(ctx, U.T1, body(LS.MK, [rec(U.SA, "makeup")]));
      expect((await ticket(ctx, TK.A)).remaining_sessions).toBe(1);
      expect(await oneLeftCount(ctx)).toBe(1);
      expect(await oneLeftCount(ctx, U.SA, TK.A)).toBe(1);
      const n = await ctx.one<{ payload: unknown; read_at: Date | null }>(
        `select payload, read_at from public.notifications where type = 'ticket_one_left'`,
      );
      expect(n).toEqual({ payload: { ticket_id: TK.A }, read_at: null });
    });
  });
  it("PAY-07 1이 아닌 차감(8 → 7, 1 → 0)에서는 생기지 않는다", async () => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U.T1, body(LS.R1A, [rec(U.SG, "present"), rec(U.SH, "present")]));
      await expectOk(ctx, U.T1, body(LS.AS, [rec(U.SA, "present")]));
      expect(await oneLeftCount(ctx)).toBe(0);
    });
  });
});

// ===========================================================================
// A8 횟수 소진 → ended·used_up, 연습 영상 purge_after
// ===========================================================================

describe("#73 A8 차감으로 0이 되면 ended·used_up, 그 수강권 연습 영상 purge_after = 기록 시각 + 1년 — PAY-05, HW-14", () => {
  it("PAY-05 HW-14 일회권 TK.AS 1 → 0: ended·used_up, 연습 영상 purge_after(없던 것·늦던 것 → now + 1년, 이르던 것 그대로)", async () => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U.T1, body(LS.AS, [rec(U.SA, "present")]));
      expect(await ticket(ctx, TK.AS)).toEqual({
        remaining_sessions: 0,
        status: "ended",
        end_reason: "used_up",
      });
      const purge = async (vid: string) =>
        (
          await ctx.one<{ purge_after: Date | null }>(
            `select purge_after from public.videos where id = $1`,
            [vid],
          )
        ).purge_after;
      expect(sameTime(await purge(V.PA_AS), NOW_PLUS_1Y)).toBe(true);
      expect(sameTime(await purge(V73.AS_LATE), NOW_PLUS_1Y)).toBe(true);
      expect(sameTime(await purge(V73.AS_EARLY), AS_EARLY_PURGE)).toBe(true);
    });
  });
  it("HW-14 다른 수강권의 연습 영상, 예시·프로필 영상은 바뀌지 않는다", async () => {
    await inWorld(async (ctx) => {
      const others = `select id, purge_after, purge_notified_at from public.videos
                       where ticket_id is distinct from $1 order by id`;
      const before = await ctx.rows(others, [TK.AS]);
      await expectOk(ctx, U.T1, body(LS.AS, [rec(U.SA, "present")]));
      expect(await ctx.rows(others, [TK.AS])).toEqual(before);
      // 짝: 판정 대상에 다른 수강권 연습 영상(PA1)·예시(EX1)·프로필(PR1)이 들어 있다
      const ids = (before as { id: string }[]).map((r) => r.id);
      expect([V.PA1, V.EX1, V.PR1].filter((x) => !ids.includes(x))).toEqual([]);
    });
  });
  it("PAY-05 0이 되지 않은 차감(TK.A 3 → 2)은 수강권을 끝내지 않고 영상 purge_after를 정하지 않는다", async () => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U.T1, body(LS.A2, [rec(U.SA, "present")]));
      expect((await ticket(ctx, TK.A)).status).toBe("active");
      const r = await ctx.rows<{ purge_after: Date | null }>(
        `select purge_after from public.videos where ticket_id = $1`,
        [TK.A],
      );
      expect(r.length).toBeGreaterThan(0);
      expect(r.every((x) => x.purge_after === null)).toBe(true);
    });
  });
});

// ===========================================================================
// A9 트레이너의 학생 개인정보 읽기 (기존 정책 회귀)
// ===========================================================================

describe("#73 A9 트레이너는 끝나지 않은 수강권이 있는 자기 학생의 user_private_profiles만 읽는다 — AUTH-09", () => {
  const read = (trainer: string, student: string) =>
    attempt(db, asUser(trainer), "select", {
      sql: `select 1 from public.user_private_profiles where user_id = $1`,
      params: [student],
    });
  it.each([
    ["T1 × 학생A(active) → 허용", U.T1, U.SA, "allow"],
    ["T1 × 학생G(그룹 active) → 허용", U.T1, U.SG, "allow"],
    ["T1 × 학생C(수강권 모두 ended) → 차단", U.T1, U.SC, "deny"],
    ["T1 × 학생B(T2의 학생) → 차단", U.T1, U.SB, "deny"],
    ["T2 × 학생A(T1의 학생) → 차단", U.T2, U.SA, "deny"],
    ["T2 × 학생B(active) → 허용", U.T2, U.SB, "allow"],
  ] as const)("AUTH-09 %s", async (_n, trainer, student, expected) => {
    expect(await read(trainer, student)).toBe(expected);
  });
  it("AUTH-09 출결 체크로 마지막 수강권이 used_up이 되면 그 학생(S6) 개인정보를 더는 읽지 못한다", async () => {
    await inWorld(async (ctx) => {
      const canRead = async () => {
        await ctx.tx.query("select set_config('request.jwt.claims', $1, true)", [
          JSON.stringify({ role: "authenticated", sub: U.T1 }),
        ]);
        await ctx.tx.exec("set local role authenticated");
        const r = await ctx.tx.query(
          `select 1 from public.user_private_profiles where user_id = $1`,
          [U73.S6],
        );
        await ctx.tx.exec("set local role service_role");
        return r.rows.length > 0;
      };
      expect(await canRead()).toBe(true);
      for (const [i, sid] of LS73.SIX.entries()) {
        await expectOk(
          ctx,
          U.T1,
          body(sid, [rec(U73.S6, "present")]),
          new Date(NOW.getTime() + i * 60_000),
        );
      }
      expect(await canRead()).toBe(false);
    });
  });
});

// ===========================================================================
// A2 구현이 공유 규칙을 쓴다(정적 검사) · D1 배포 절차·비밀 값·로그
// ===========================================================================

const REPO_DIR = join(SUPABASE_DIR, "..");
function functionFiles(): string[] {
  if (!existsSync(FUNCTION_DIR)) return [];
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(p);
    }
  };
  walk(join(SUPABASE_DIR, "functions"));
  return out;
}
const codeFiles = () => functionFiles().filter((p) => /\.(ts|js|mjs|tsx)$/.test(p));

describe("#73 A2 서버 함수는 packages/shared의 sessionAmount·isDeducted를 가져다 쓴다 — ATT-02, STL-02", () => {
  it("STL-02 check-attendance 폴더 코드가 sessionAmount와 isDeducted를 부른다(같은 규칙을 다시 만들지 않음)", () => {
    const files = codeFiles().filter((p) => p.startsWith(FUNCTION_DIR));
    expect(files.length).toBeGreaterThan(0);
    const all = files.map((p) => readFileSync(p, "utf8")).join("\n");
    expect(all).toMatch(/\bsessionAmount\s*\(/);
    expect(all).toMatch(/\bisDeducted\s*\(/);
  });
});

describe("#73 D1 함수 배포 절차·비밀 값·로그 — CLAUDE.md 보안, AUTH-09", () => {
  const readme = () => readFileSync(join(SUPABASE_DIR, "README.md"), "utf8");
  /** "함수"와 "배포"가 든 제목부터 같은 단계 이하의 다음 제목 전까지 */
  function deploySection(): string {
    const lines = readme().split("\n");
    const start = lines.findIndex((l) => /^#{2,4}\s/.test(l) && /함수/.test(l) && /배포/.test(l));
    if (start < 0) throw new Error("supabase/README.md에 '함수'와 '배포'가 든 제목이 없다 (D1)");
    const level = (lines[start]?.match(/^#+/)?.[0] ?? "##").length;
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => {
      const m = l.match(/^(#+)\s/);
      return m !== null && (m[1] as string).length <= level;
    });
    return rest.slice(0, end < 0 ? undefined : end).join("\n");
  }
  it("D1 README 함수 배포 절: PM이 CLI로(functions deploy), 대상 ref(lzymeasuarakudsbsvpt) 확인, 하지 말 것", () => {
    const s = deploySection();
    expect(s).toMatch(/PM/);
    expect(s).toMatch(/supabase(@[\d.]+)?\s+functions\s+deploy\b[^\n]*check-attendance/);
    expect(s).toContain("lzymeasuarakudsbsvpt");
    expect(s).toMatch(/하지 말 것/);
  });
  it("D1 함수 폴더에 비밀 값(JWT·secret key·.env 파일)이 없다", () => {
    const files = functionFiles();
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((p) => /(^|\/)\.env/.test(p)).map((p) => relative(REPO_DIR, p))).toEqual(
      [],
    );
    const leaks = files.filter((p) =>
      /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}|sb_secret_[A-Za-z0-9_-]{8,}|postgres(ql)?:\/\/[^\s'"`]*:[^\s'"`@]+@/.test(
        readFileSync(p, "utf8"),
      ),
    );
    expect(leaks.map((p) => relative(REPO_DIR, p))).toEqual([]);
  });
  // #76부터 Mux 함수 셋은 docs/tech-stack.md 3.3 비밀값 표의 이름을 함수별로 읽는다(팀장 결정 2026-12-11 #76 (1)).
  // #85부터 푸시를 보내는 함수 넷은 tech-stack 3.6 표의 EXPO_ACCESS_TOKEN을 읽는다(팀장 결정 2026-12-11 #85 (5)).
  //   register-push-token·unregister-push-token은 표에서 "없음"이다.
  // #169부터 delete-account는 tech-stack 3.12의 애플 토큰 취소 비밀값 셋을 읽는다(팀장 결정 2026-12-22 #169 T1·T2).
  // #178부터 manage-session(회차 시간 변경·취소·보강)은 tech-stack 3.6 표의 EXPO_ACCESS_TOKEN을 읽는다(이슈 #178 데이터 변경).
  // #172부터 purge-expired는 tech-stack 3.2의 CRON_SECRET·MUX_TOKEN_ID·MUX_TOKEN_SECRET을 읽는다(이슈 #172 완료 조건 1).
  // 표에 없는 함수와 _shared는 계속 SUPABASE_ 뿐이다.
  const EXTRA_ENV_BY_FUNCTION: Record<string, string[]> = {
    "create-video-upload": ["MUX_TOKEN_ID", "MUX_TOKEN_SECRET"],
    "video-playback": ["MUX_SIGNING_KEY_ID", "MUX_SIGNING_PRIVATE_KEY"],
    "mux-webhook": ["MUX_WEBHOOK_SECRET", "MUX_TOKEN_ID", "MUX_TOKEN_SECRET"],
    "send-pending-pushes": ["EXPO_ACCESS_TOKEN"],
    "check-attendance": ["EXPO_ACCESS_TOKEN"],
    "set-fixed-schedule": ["EXPO_ACCESS_TOKEN"],
    "manage-session": ["EXPO_ACCESS_TOKEN"],
    "send-message": ["EXPO_ACCESS_TOKEN"],
    "scheduled-pushes": ["CRON_SECRET", "EXPO_ACCESS_TOKEN"],
    "delete-account": ["APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY"],
    "purge-expired": ["CRON_SECRET", "MUX_TOKEN_ID", "MUX_TOKEN_SECRET"],
  };
  it("D1 함수가 읽는 환경 변수는 Supabase가 주는 것(SUPABASE_ 로 시작)과 tech-stack 3.3·3.6 표의 그 함수 비밀값뿐이다(#85 NOTI-01 EXPO_ACCESS_TOKEN)", () => {
    const bad = codeFiles().flatMap((p) => {
      const fn = relative(join(SUPABASE_DIR, "functions"), p).split(/[\\/]/)[0] as string;
      const extra = EXTRA_ENV_BY_FUNCTION[fn] ?? [];
      return [...readFileSync(p, "utf8").matchAll(/Deno\.env\.get\(\s*["'`]([^"'`]+)["'`]\s*\)/g)]
        .map((m) => m[1] as string)
        .filter((n) => !n.startsWith("SUPABASE_") && !extra.includes(n))
        .map((n) => `${relative(REPO_DIR, p)}: ${n}`);
    });
    expect(bad).toEqual([]);
  });
  it("D1 AUTH-09 함수 로그(console.*)에 실명·생년월일·전화번호 칸을 넣지 않는다", () => {
    const bad = codeFiles().flatMap((p) =>
      readFileSync(p, "utf8")
        .split("\n")
        .filter((l) => /console\.\w+\(/.test(l) && /legal_name|birth_date|phone|실명|전화/.test(l))
        .map((l) => `${relative(REPO_DIR, p)}: ${l.trim()}`),
    );
    expect(bad).toEqual([]);
  });
});
