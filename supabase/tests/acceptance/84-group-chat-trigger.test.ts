// 인수 테스트: 이슈 #84 채팅 — 완료 조건 1~7(단체 채팅방 만들기·들어가기·나가기·다시 들어오기, 참여 행 검사)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #84 완료 조건 1~7, 팀장 결정 2026-12-11 #84 (1)(2), docs/erd.md 7장 "채팅 서버 쪽 동작"·8장,
//   PRD CHAT-01, CHAT-02, CHAT-03, CHAT-06, PLT-03
//
// 계약(DB 쪽, 이름은 개발이 정한다)
//   - tickets after insert / after update of status 트리거(security definer)
//       insert가 끝나지 않은 상태(waiting_schedule·active)면:
//         그 트레이너(수강 관계의 trainer_id)의 group 방이 없으면 만들고 트레이너 admin 참여 행을 넣는다.
//         학생 참여 행이 없으면 member로 넣고, left_reason이 self·ticket_ended면 다시 참여 상태(left_at·left_reason null,
//         joined_at = now())로 바꾼다. kicked는 그대로 둔다.
//       ended로 바뀌고 그 학생에게 그 트레이너의 끝나지 않은 수강권이 남지 않으면:
//         참여 중(left_at null)인 그 학생 행을 left_at = now(), left_reason = 'ticket_ended'로 바꾼다. 이미 나간 행은 그대로.
//       ended가 아닌 상태로 다시 바뀌는 일은 없으므로(erd 3장) 판정하지 않는다.
//   - private.chat_members_before_write: 학생이 참여 상태로 들어갈 때 "그 트레이너의 끝나지 않은 수강권"을
//     상품(lesson_products)이 아니라 수강 관계(private.enrollment_trainer_id·enrollment_student_id)로 찾는다.
//
// 판정 방법
//   - 테스트마다 바깥 트랜잭션 하나를 열고 service_role로 바꾼 뒤 수강권을 만들거나 바꾸고 결과를 본다. 끝나면 되돌린다.
//   - 완료 조건 1은 #82 서버 함수 set-fixed-schedule(이미 있음)로 파일럿 수강권을 발급한다.
//   - "나가기 전 메시지를 읽지 못한다"는 그 학생(authenticated)으로 messages를 읽어 본다(RLS messages_select).
//   - 개발 전에는 트리거가 없어 대부분 실패한다. 정상이다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AT,
  EN,
  MSG,
  PR,
  ST,
  TICKET_COLUMNS,
  TK,
  TR,
  createBundle84Db,
  groupMemberOf,
  groupRoomOf,
  membersOf,
  productTicketValues,
  savepointDb,
  uuid84,
} from "./84-fixture.ts";
import { NOW, loadSetFixedSchedule } from "./82-fixture.ts";

let db: PGlite;

beforeAll(async () => {
  db = await createBundle84Db();
});
afterAll(async () => {
  await db?.close();
});

/** 바깥 트랜잭션 안에서 service_role로 fn. 끝나면 항상 되돌린다 */
async function inWorld<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  let result: T | undefined;
  let failure: unknown;
  let failed = false;
  await db.transaction(async (tx) => {
    try {
      await tx.exec("set local role service_role");
      result = await fn(tx);
    } catch (error) {
      failed = true;
      failure = error;
    }
    await tx.rollback();
  });
  if (failed) throw failure;
  return result as T;
}

/** 지금 트랜잭션 안에서 그 사용자(authenticated)로 SQL을 읽고 service_role로 되돌아온다 */
async function readAs<R>(tx: Transaction, userId: string, sql: string, params: unknown[] = []) {
  await tx.exec("reset role");
  await tx.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ role: "authenticated", sub: userId }),
  ]);
  await tx.exec("set local role authenticated");
  try {
    return (await tx.query<R>(sql, params)).rows;
  } finally {
    await tx.exec("reset role");
    await tx.exec("set local role service_role");
  }
}

/** 바깥 트랜잭션 안에서 savepoint로 SQL을 해 보고 되돌린다(실패해도 바깥 트랜잭션은 이어진다) */
async function trySql(tx: Transaction, sql: string, params: unknown[] = []) {
  await tx.exec("savepoint qa84_try");
  try {
    await tx.query(sql, params);
    await tx.exec("release savepoint qa84_try");
    return { ok: true as const };
  } catch (error) {
    await tx.exec("rollback to savepoint qa84_try");
    return { ok: false as const, error };
  }
}

const newTicket = (
  tx: Transaction,
  id: string,
  enrollment: string,
  product: string,
  status: "waiting_schedule" | "active" = "waiting_schedule",
) =>
  tx.exec(
    `insert into public.tickets ${TICKET_COLUMNS} values ${productTicketValues(id, enrollment, product, status)}`,
  );

const endTicket = (tx: Transaction, id: string) =>
  tx.query(
    `update public.tickets set status = 'ended', end_reason = 'used_up', remaining_sessions = 0 where id = $1`,
    [id],
  );

/** 상품 없는 파일럿 수강권(#82, payment 없음·0원) */
const pilotTicket = (tx: Transaction, id: string, enrollment: string) =>
  tx.query(
    `insert into public.tickets (id, enrollment_id, product_id, lesson_type, ticket_type, total_sessions, remaining_sessions,
       price_paid, fee_rate, valid_until, status)
     values ($1, $2, null, 'private', 'regular', 8, 8, 0, null, '2027-12-14', 'active')`,
    [id, enrollment],
  );

const groupRoomCount = async (tx: Transaction, trainerId: string) =>
  Number(
    (
      await tx.query<{ n: number }>(
        `select count(*)::int as n from public.chat_rooms where type = 'group' and trainer_id = $1`,
        [trainerId],
      )
    ).rows[0]?.n,
  );

const isCurrent = (m: { left_at: string | null; left_reason: string | null } | null) =>
  m !== null && m.left_at === null && m.left_reason === null;

describe("준비 상태(개발 전에도 통과)", () => {
  it("N 단체 채팅방에 F(self)·K(kicked) 나간 행과 현재 참여자가 있다", async () => {
    const f = await groupMemberOf(db, TR.N, ST.F);
    const k = await groupMemberOf(db, TR.N, ST.K);
    expect(f?.left_reason).toBe("self");
    expect(k?.left_reason).toBe("kicked");
    expect(isCurrent(await groupMemberOf(db, TR.N, ST.E))).toBe(true);
    expect(await groupMemberOf(db, TR.N, ST.C)).toBeNull();
  });
});

describe("완료 조건 1 [CHAT-01, CHAT-03] 파일럿 첫 수강권 발급에 단체 채팅방이 생긴다", () => {
  const issue = (enrollment: string) => ({
    mode: "issue",
    enrollment_id: enrollment,
    session_count: 8,
    duration_min: 50,
    effective_from: "2026-12-14",
    slots: [
      { weekday: 1, start_time: "10:00" },
      { weekday: 4, start_time: "19:00" },
    ],
  });

  it("CHAT-01: 발급 전에는 파일럿 트레이너의 단체 채팅방이 없다", async () => {
    expect(await groupRoomOf(db, TR.PILOT)).toBeNull();
  });

  it("CHAT-01·CHAT-03: set-fixed-schedule로 첫 학생에게 발급하면 방 하나, 트레이너 admin·학생 member가 생기고, 두 번째 학생은 참여 행만 더해진다", async () => {
    const setFixedSchedule = await loadSetFixedSchedule();
    await inWorld(async (tx) => {
      const scheduleDb = savepointDb(tx);
      const first = await setFixedSchedule(
        { db: scheduleDb },
        { callerId: TR.PILOT, body: issue(EN.A_P), now: NOW },
      );
      expect(first).toMatchObject({ ok: true });

      expect(await groupRoomCount(tx, TR.PILOT)).toBe(1);
      const room = await groupRoomOf(tx, TR.PILOT);
      const afterFirst = await membersOf(tx, room!);
      expect(afterFirst.map((m) => [m.user_id, m.member_role, m.left_at, m.left_reason])).toEqual(
        [
          [ST.A, "member", null, null],
          [TR.PILOT, "admin", null, null],
        ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      );
      expect(afterFirst.every((m) => m.muted === false)).toBe(true);

      const second = await setFixedSchedule(
        { db: scheduleDb },
        { callerId: TR.PILOT, body: issue(EN.B_P), now: NOW },
      );
      expect(second).toMatchObject({ ok: true });
      expect(await groupRoomCount(tx, TR.PILOT)).toBe(1);
      expect(await groupRoomOf(tx, TR.PILOT)).toBe(room);
      const afterSecond = await membersOf(tx, room!);
      expect(afterSecond).toHaveLength(3);
      expect(afterSecond.find((m) => m.user_id === ST.B)).toMatchObject({
        member_role: "member",
        left_at: null,
        left_reason: null,
      });
      // 첫 학생·트레이너 행은 그대로
      for (const before of afterFirst) {
        expect(afterSecond.find((m) => m.user_id === before.user_id)).toEqual(before);
      }
    });
  });

  it("CHAT-01: 같은 트레이너에게 수강권이 더 생겨도 단체 채팅방은 하나뿐이다(상품 수강권, 이미 방이 있는 N)", async () => {
    await inWorld(async (tx) => {
      const room = await groupRoomOf(tx, TR.N);
      await newTicket(tx, uuid84(301), EN.G1_N, PR.N, "waiting_schedule");
      await newTicket(tx, uuid84(302), EN.C_N, PR.N, "active");
      expect(await groupRoomCount(tx, TR.N)).toBe(1);
      expect(await groupRoomOf(tx, TR.N)).toBe(room);
      const admins = (await membersOf(tx, room!)).filter((m) => m.member_role === "admin");
      expect(admins.map((m) => m.user_id)).toEqual([TR.N]);
    });
  });
});

describe("완료 조건 2 [CHAT-01] 끝나지 않은 수강권이 없는 트레이너에게는 단체 채팅방이 없다", () => {
  it("CHAT-01: 수강 관계·수강권이 없는 승인 트레이너에게 방이 없다", async () => {
    expect(await groupRoomOf(db, TR.EMPTY)).toBeNull();
  });
  it("CHAT-01: 끝난 수강권만 있는 승인 트레이너에게 방이 없다", async () => {
    expect(await groupRoomOf(db, TR.ENDONLY)).toBeNull();
  });
  it("CHAT-01: 수강 관계만 있고 수강권이 없는 승인 트레이너에게 방이 없다", async () => {
    expect(await groupRoomOf(db, TR.N3)).toBeNull();
    expect(await groupRoomOf(db, TR.PILOT)).toBeNull();
  });
  it("CHAT-01: 끝난 수강권 행을 새로 만들어도 방이 생기지 않는다", async () => {
    await inWorld(async (tx) => {
      await tx.exec(
        `insert into public.tickets ${TICKET_COLUMNS} values ${productTicketValues(uuid84(303), EN.C3_N3, PR.N3, "ended")}`,
      );
      expect(await groupRoomOf(tx, TR.N3)).toBeNull();
    });
  });
});

describe("완료 조건 3 [CHAT-02, CHAT-03] 상품 있는 일정 대기 수강권으로도 들어간다", () => {
  it("CHAT-02: 방이 있는 트레이너(N)의 waiting_schedule 수강권이 생기면 학생C가 member로 참여한다", async () => {
    await inWorld(async (tx) => {
      await newTicket(tx, uuid84(311), EN.C_N, PR.N, "waiting_schedule");
      const c = await groupMemberOf(tx, TR.N, ST.C);
      expect(c).toMatchObject({ member_role: "member", left_at: null, left_reason: null });
    });
  });

  it("CHAT-01·CHAT-02: 방이 없는 트레이너(N3)의 첫 waiting_schedule 수강권이면 방과 admin·member 행이 생긴다", async () => {
    await inWorld(async (tx) => {
      await newTicket(tx, uuid84(312), EN.C3_N3, PR.N3, "waiting_schedule");
      const room = await groupRoomOf(tx, TR.N3);
      expect(room).not.toBeNull();
      const rows = await membersOf(tx, room!);
      expect(rows.map((m) => [m.user_id, m.member_role, m.left_at])).toEqual(
        [
          [ST.C3, "member", null],
          [TR.N3, "admin", null],
        ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      );
    });
  });

  it("CHAT-02: 다른 트레이너의 수강권은 이 트레이너 방에 넣지 않는다(학생C는 N2 방에 없다)", async () => {
    await inWorld(async (tx) => {
      await newTicket(tx, uuid84(313), EN.C_N, PR.N, "waiting_schedule");
      expect(await groupMemberOf(tx, TR.N2, ST.C)).toBeNull();
    });
  });
});

describe("완료 조건 4 [CHAT-02] 참여 행 검사는 수강 관계로 본다", () => {
  it("CHAT-02·PLT-03: 상품 없는 파일럿 수강권 학생의 참여 행은 참여 행 검사를 통과한다", async () => {
    await inWorld(async (tx) => {
      await pilotTicket(tx, uuid84(321), EN.A_P);
      const room = await groupRoomOf(tx, TR.PILOT);
      expect(room).not.toBeNull();
      expect(isCurrent(await groupMemberOf(tx, TR.PILOT, ST.A))).toBe(true);
      // 트리거와 상관없이 검사 자체: 행을 지우고 서버가 다시 넣어도 통과한다
      await tx.query(`delete from public.chat_members where room_id = $1 and user_id = $2`, [
        room,
        ST.A,
      ]);
      const r = await trySql(
        tx,
        `insert into public.chat_members (room_id, user_id, member_role) values ($1, $2, 'member')`,
        [room, ST.A],
      );
      expect(r.ok).toBe(true);
    });
  });

  it("CHAT-02: 그 트레이너의 끝나지 않은 수강권이 없는 학생(관계 없음·수강권 없음·끝난 수강권만)을 참여 상태로 넣으면 실패한다", async () => {
    for (const student of [ST.X, ST.C, ST.H]) {
      await inWorld(async (tx) => {
        const room = await groupRoomOf(tx, TR.N);
        const r = await trySql(
          tx,
          `insert into public.chat_members (room_id, user_id, member_role) values ($1, $2, 'member')`,
          [room, student],
        );
        expect(r.ok, `학생 ${student}`).toBe(false);
      });
    }
  });

  it("CHAT-02: 파일럿 학생이라도 다른 트레이너의 방에는 넣지 못한다", async () => {
    await inWorld(async (tx) => {
      await pilotTicket(tx, uuid84(322), EN.A_P);
      const room = await groupRoomOf(tx, TR.N);
      const r = await trySql(
        tx,
        `insert into public.chat_members (room_id, user_id, member_role) values ($1, $2, 'member')`,
        [room, ST.A],
      );
      expect(r.ok).toBe(false);
    });
  });
});

describe("완료 조건 5 [CHAT-03] 수강권이 모두 끝나면 ticket_ended로 나간다", () => {
  it("CHAT-03: 끝나지 않은 수강권이 하나라도 남으면 참여 행은 그대로다", async () => {
    await inWorld(async (tx) => {
      const before = await groupMemberOf(tx, TR.N, ST.E);
      await endTicket(tx, TK.E1);
      expect(await groupMemberOf(tx, TR.N, ST.E)).toEqual(before);
    });
  });

  it("CHAT-03: 마지막 끝나지 않은 수강권이 ended가 되면 left_at과 left_reason = ticket_ended가 된다", async () => {
    await inWorld(async (tx) => {
      await endTicket(tx, TK.E1);
      await endTicket(tx, TK.E2);
      const e = await groupMemberOf(tx, TR.N, ST.E);
      expect(e?.left_reason).toBe("ticket_ended");
      expect(e?.left_at).not.toBeNull();
      // 다른 참여자는 그대로
      expect(isCurrent(await groupMemberOf(tx, TR.N, ST.G1))).toBe(true);
      // 트레이너 admin 행도 그대로
      expect(isCurrent(await groupMemberOf(tx, TR.N, TR.N))).toBe(true);
    });
  });

  it("CHAT-03: 이미 self로 나간 행은 수강권이 끝나도 바뀌지 않는다", async () => {
    await inWorld(async (tx) => {
      const before = await groupMemberOf(tx, TR.N, ST.F);
      await endTicket(tx, TK.F);
      expect(await groupMemberOf(tx, TR.N, ST.F)).toEqual(before);
    });
  });

  it("CHAT-06: 이미 kicked로 나간 행은 수강권이 끝나도 바뀌지 않는다", async () => {
    await inWorld(async (tx) => {
      const before = await groupMemberOf(tx, TR.N, ST.K);
      await endTicket(tx, TK.K);
      expect(await groupMemberOf(tx, TR.N, ST.K)).toEqual(before);
    });
  });

  it("CHAT-03: 다른 트레이너의 수강권이 끝나도 이 방의 참여 행은 바뀌지 않는다", async () => {
    await inWorld(async (tx) => {
      const before = await groupMemberOf(tx, TR.N, ST.G1);
      await endTicket(tx, TK.G3);
      expect(await groupMemberOf(tx, TR.N, ST.G1)).toEqual(before);
      expect((await groupMemberOf(tx, TR.N2, ST.G3))?.left_reason).toBe("ticket_ended");
    });
  });
});

describe("완료 조건 6 [CHAT-03] self·ticket_ended로 나간 학생은 새 수강권으로 다시 들어온다", () => {
  it("CHAT-03: self로 나간 학생F에게 새 수강권이 생기면 참여 상태가 되고 joined_at이 새로 써진다", async () => {
    await inWorld(async (tx) => {
      await newTicket(tx, uuid84(331), EN.F_N, PR.N, "waiting_schedule");
      const f = await groupMemberOf(tx, TR.N, ST.F);
      expect(f).toMatchObject({ left_at: null, left_reason: null, member_role: "member" });
      expect(new Date(f!.joined_at).getTime()).toBeGreaterThan(new Date(AT.F_LEFT).getTime());
      // 행이 하나뿐이다(다시 넣기가 아니라 다시 들어오기)
      const room = await groupRoomOf(tx, TR.N);
      expect((await membersOf(tx, room!)).filter((m) => m.user_id === ST.F)).toHaveLength(1);
    });
  });

  it("CHAT-03: ticket_ended로 나간 학생E에게 새 수강권이 생기면 다시 참여 상태가 된다", async () => {
    await inWorld(async (tx) => {
      await endTicket(tx, TK.E1);
      await endTicket(tx, TK.E2);
      const left = await groupMemberOf(tx, TR.N, ST.E);
      expect(left?.left_reason).toBe("ticket_ended");
      await newTicket(tx, uuid84(332), EN.E_N, PR.N, "waiting_schedule");
      const back = await groupMemberOf(tx, TR.N, ST.E);
      expect(back).toMatchObject({ left_at: null, left_reason: null });
      expect(new Date(back!.joined_at).getTime()).toBeGreaterThan(new Date(AT.JOINED).getTime());
    });
  });

  it("CHAT-03: 다시 들어온 학생F는 나가기 전 메시지(자기 메시지 포함)를 읽지 못하고, 다시 들어온 뒤 메시지는 읽는다", async () => {
    await inWorld(async (tx) => {
      await newTicket(tx, uuid84(333), EN.F_N, PR.N, "waiting_schedule");
      const room = await groupRoomOf(tx, TR.N);
      const fresh = uuid84(334);
      await tx.query(
        `insert into public.messages (id, room_id, sender_id, kind, body, created_at)
         values ($1, $2, $3, 'text', 'qa84 다시 들어온 뒤', now() + interval '1 second')`,
        [fresh, room, ST.G1],
      );
      const seen = await readAs<{ id: string }>(
        tx,
        ST.F,
        `select id from public.messages where room_id = $1`,
        [room],
      );
      const ids = seen.map((r) => r.id);
      expect(ids).not.toContain(MSG.N_OLD_G1);
      expect(ids).not.toContain(MSG.N_OLD_F);
      expect(ids).toContain(fresh);
    });
  });
});

describe("완료 조건 7 [CHAT-06] kicked로 나간 학생은 자동으로 다시 들어오지 않는다", () => {
  it("CHAT-06: 내보내진 학생K에게 새 수강권이 생겨도 참여 행은 kicked 그대로다", async () => {
    await inWorld(async (tx) => {
      const before = await groupMemberOf(tx, TR.N, ST.K);
      await newTicket(tx, uuid84(341), EN.K_N, PR.N, "waiting_schedule");
      expect(await groupMemberOf(tx, TR.N, ST.K)).toEqual(before);
      await newTicket(tx, uuid84(342), EN.K_N, PR.N, "active");
      expect(await groupMemberOf(tx, TR.N, ST.K)).toEqual(before);
    });
  });
});
