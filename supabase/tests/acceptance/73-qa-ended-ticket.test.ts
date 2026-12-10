// 인수 테스트(판정 때 QA가 더함): 이슈 #73 — 끝난(ended) 수강권의 참여 행은 남은 횟수와 상관없이 기록하지 못한다
// (QA가 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #73 판정 [질문](ended 수강권인데 남은 횟수가 있는 참여 행) → 팀장 결정 A(2026-12-09, PM 사후 확인 예정,
//   되돌릴 수 있음): ended 수강권(expired·refunded 등, 남은 횟수와 무관)의 참여 행은 기록할 수 없고 아무것도 바뀌지 않는다.
//   오류 코드는 새 이름을 만들지 않고 기존 not_recordable을 쓴다(73-fixture.ts 서버 함수 계약).
//   PRD ATT-03, PAY-05, PAY-07, STL-02, docs/erd.md 3장 수강권 상태
//
// 발견한 문제(판정 때): 만료(expired)·남은 2회는 서버 함수가 500으로 끝났고, 환불(refunded)·남은 1회는 기록되어
//   end_reason이 used_up으로 덮이고 회당 금액이 들어갔다.
//
// 준비: 지난 회차와 none 참여 행은 기존 준비 데이터(createBundle73Db)를 그대로 쓰고, 수강권 상태만 테스트 안에서
//   서버(service_role)로 바꾼다(바깥 트랜잭션은 끝나면 되돌린다).
//   - LS.A2(12/01, 학생A none, TK.A): TK.A를 ended·expired, 남은 2회로
//   - LS.AS(12/07 일회권, 학생A none, TK.AS 1회 남음): TK.AS를 ended·refunded, 남은 1회 그대로
//   - LS.R1A(12/05 그룹, 학생G·학생H none): TK.H만 ended·expired, 남은 8회 그대로
//   허용 짝은 같은 회차·같은 남은 횟수에서 status = active(end_reason 없음)만 다르다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  LS,
  NOW,
  TK,
  U,
  createBundle73Db,
  loadCheckAttendance,
  savepointDb,
  snapshot,
} from "./73-fixture.ts";
import type { CheckResult, Setup } from "./73-fixture.ts";

let db: PGlite;

beforeAll(async () => {
  db = await createBundle73Db();
});
afterAll(async () => {
  await db?.close();
});

type Rec = { student_id: string; attendance: string };
const body = (sessionId: string, records: Rec[]) => ({ session_id: sessionId, records });
const rec = (studentId: string, attendance: string): Rec => ({ student_id: studentId, attendance });

type Ctx = {
  tx: Transaction;
  check: (callerId: string | null, b: unknown) => Promise<CheckResult>;
  one: <R>(sql: string, params?: unknown[]) => Promise<R>;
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
        check: (callerId, b) =>
          checkAttendance({ db: attendanceDb }, { callerId, body: b, now: NOW }),
        one: async <R>(sql: string, params: unknown[] = []) => {
          const r = await tx.query<R>(sql, params);
          if (r.rows.length !== 1) throw new Error(`한 행이어야 한다(${r.rows.length}행): ${sql}`);
          return r.rows[0] as R;
        },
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

/** 서버(service_role)가 수강권 상태·남은 횟수를 바꾼 상태 */
const ticketState =
  (
    ticketId: string,
    status: "active" | "ended",
    endReason: "expired" | "refunded" | null,
    remaining?: number,
  ): Setup =>
  async (tx) => {
    await tx.exec("set local role service_role");
    await tx.query(
      `update public.tickets
          set status = $2::public.tickets_status,
              end_reason = $3::public.tickets_end_reason,
              remaining_sessions = coalesce($4::int, remaining_sessions)
        where id = $1`,
      [ticketId, status, endReason, remaining ?? null],
    );
    await tx.exec("reset role");
  };

type TicketRow = { remaining_sessions: number; status: string; end_reason: string | null };
const ticket = (ctx: Ctx, ticketId: string) =>
  ctx.one<TicketRow>(
    `select remaining_sessions, status::text, end_reason::text from public.tickets where id = $1`,
    [ticketId],
  );
type AttendeeRow = { attendance: string; deducted: boolean; session_amount: number | null };
const attendee = (ctx: Ctx, sessionId: string, studentId: string) =>
  ctx.one<AttendeeRow>(
    `select attendance::text, deducted, session_amount
       from public.session_attendees where session_id = $1 and student_id = $2`,
    [sessionId, studentId],
  );

/** 실패해야 하는 호출: not_recordable, 판정 표(참여 행·수강권·알림·영상·회차) 불변 */
async function expectNotRecordable(ctx: Ctx, b: unknown) {
  const before = await snapshot(ctx.tx);
  const result = await ctx.check(U.T1, b);
  expect(result).toEqual({ ok: false, error: "not_recordable" });
  expect(await snapshot(ctx.tx)).toEqual(before);
}

// ===========================================================================
// 준비 상태 확인 (setup이 정말 그 상태를 만든다. 개발 전에도 통과)
// ===========================================================================

describe("#73 준비 상태 확인 — 끝난 수강권 setup", () => {
  const inSetup = async <T>(setup: Setup, fn: (tx: Transaction) => Promise<T>) => {
    let out: T | undefined;
    await db.transaction(async (tx) => {
      await setup(tx);
      out = await fn(tx);
      await tx.rollback();
    });
    return out as T;
  };
  const read = (tx: Transaction, id: string) =>
    tx
      .query<TicketRow>(
        `select remaining_sessions, status::text, end_reason::text from public.tickets where id = $1`,
        [id],
      )
      .then((r) => {
        const row = r.rows[0];
        if (!row) throw new Error(`수강권이 없다: ${id}`);
        return row;
      });
  const none = (tx: Transaction, sessionId: string, studentId: string) =>
    tx
      .query<{ attendance: string }>(
        `select attendance::text from public.session_attendees where session_id = $1 and student_id = $2`,
        [sessionId, studentId],
      )
      .then((r) => r.rows[0]?.attendance);

  it("PAY-05 TK.A ended·expired 2회 남음, LS.A2 학생A none", async () => {
    await inSetup(ticketState(TK.A, "ended", "expired", 2), async (tx) => {
      expect(await read(tx, TK.A)).toEqual({
        remaining_sessions: 2,
        status: "ended",
        end_reason: "expired",
      });
      expect(await none(tx, LS.A2, U.SA)).toBe("none");
    });
  });
  it("PAY-07 TK.AS ended·refunded 1회 남음, LS.AS 학생A none", async () => {
    await inSetup(ticketState(TK.AS, "ended", "refunded"), async (tx) => {
      expect(await read(tx, TK.AS)).toEqual({
        remaining_sessions: 1,
        status: "ended",
        end_reason: "refunded",
      });
      expect(await none(tx, LS.AS, U.SA)).toBe("none");
    });
  });
  it("PAY-05 TK.H만 ended·expired 8회 남음, LS.R1A 학생G·학생H none, TK.G active", async () => {
    await inSetup(ticketState(TK.H, "ended", "expired"), async (tx) => {
      expect(await read(tx, TK.H)).toEqual({
        remaining_sessions: 8,
        status: "ended",
        end_reason: "expired",
      });
      expect((await read(tx, TK.G)).status).toBe("active");
      expect(await none(tx, LS.R1A, U.SG)).toBe("none");
      expect(await none(tx, LS.R1A, U.SH)).toBe("none");
    });
  });
});

// ===========================================================================
// 끝난 수강권의 참여 행은 기록하지 못한다
// ===========================================================================

describe("#73 ATT-03 끝난(ended) 수강권의 참여 행은 남은 횟수가 있어도 기록하지 못한다 — PAY-05, PAY-07, STL-02", () => {
  it("ATT-03 PAY-05 만료(expired)·남은 2회 수강권(LS.A2 학생A 출석) → not_recordable, 아무것도 바뀌지 않음", async () => {
    await inWorld(
      async (ctx) => {
        await expectNotRecordable(ctx, body(LS.A2, [rec(U.SA, "present")]));
        expect(await ticket(ctx, TK.A)).toEqual({
          remaining_sessions: 2,
          status: "ended",
          end_reason: "expired",
        });
      },
      ticketState(TK.A, "ended", "expired", 2),
    );
  });
  it("ATT-03 PAY-05 만료(expired)·남은 2회 수강권, 결석도 → not_recordable", async () => {
    await inWorld(
      (ctx) => expectNotRecordable(ctx, body(LS.A2, [rec(U.SA, "absent")])),
      ticketState(TK.A, "ended", "expired", 2),
    );
  });
  it("ATT-03 허용 짝: 같은 회차·남은 2회, active 수강권은 기록한다(2 → 1)", async () => {
    await inWorld(
      async (ctx) => {
        expect(await ctx.check(U.T1, body(LS.A2, [rec(U.SA, "present")]))).toEqual({ ok: true });
        expect(await ticket(ctx, TK.A)).toMatchObject({ remaining_sessions: 1, status: "active" });
        expect(await attendee(ctx, LS.A2, U.SA)).toMatchObject({
          attendance: "present",
          deducted: true,
        });
      },
      ticketState(TK.A, "active", null, 2),
    );
  });

  it("ATT-03 PAY-07 STL-02 환불(refunded)·남은 1회 일회권(LS.AS 학생A 출석) → not_recordable, end_reason·금액 그대로", async () => {
    await inWorld(
      async (ctx) => {
        await expectNotRecordable(ctx, body(LS.AS, [rec(U.SA, "present")]));
        expect(await ticket(ctx, TK.AS)).toEqual({
          remaining_sessions: 1,
          status: "ended",
          end_reason: "refunded",
        });
        expect(await attendee(ctx, LS.AS, U.SA)).toEqual({
          attendance: "none",
          deducted: false,
          session_amount: null,
        });
      },
      ticketState(TK.AS, "ended", "refunded"),
    );
  });
  it("ATT-03 허용 짝: 같은 일회권 회차·남은 1회, active 수강권은 기록한다(→ ended·used_up)", async () => {
    await inWorld(async (ctx) => {
      expect(await ctx.check(U.T1, body(LS.AS, [rec(U.SA, "present")]))).toEqual({ ok: true });
      expect(await ticket(ctx, TK.AS)).toEqual({
        remaining_sessions: 0,
        status: "ended",
        end_reason: "used_up",
      });
    });
  });

  it("ATT-03 PAY-05 그룹 회차(LS.R1A)에서 학생H 수강권만 ended·expired(남은 8회) → 학생G·학생H 함께 보내면 not_recordable, 둘 다 그대로", async () => {
    await inWorld(
      async (ctx) => {
        await expectNotRecordable(ctx, body(LS.R1A, [rec(U.SG, "present"), rec(U.SH, "present")]));
        expect(await attendee(ctx, LS.R1A, U.SG)).toMatchObject({
          attendance: "none",
          deducted: false,
        });
        expect(await ticket(ctx, TK.G)).toMatchObject({ remaining_sessions: 8, status: "active" });
      },
      ticketState(TK.H, "ended", "expired"),
    );
  });
  it("ATT-03 PAY-05 그룹 회차에서 ended 학생H 하나만 보내도 not_recordable", async () => {
    await inWorld(
      (ctx) => expectNotRecordable(ctx, body(LS.R1A, [rec(U.SH, "absent")])),
      ticketState(TK.H, "ended", "expired"),
    );
  });
  it("ATT-03 허용 짝: 같은 그룹 회차, 둘 다 active면 학생G·학생H 함께 기록한다", async () => {
    await inWorld(async (ctx) => {
      expect(
        await ctx.check(U.T1, body(LS.R1A, [rec(U.SG, "present"), rec(U.SH, "present")])),
      ).toEqual({ ok: true });
      expect((await attendee(ctx, LS.R1A, U.SG)).attendance).toBe("present");
      expect((await attendee(ctx, LS.R1A, U.SH)).attendance).toBe("present");
      expect(await ticket(ctx, TK.H)).toMatchObject({ remaining_sessions: 7, status: "active" });
    });
  });
});
