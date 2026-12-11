// 인수 테스트: 이슈 #84 채팅 — 완료 조건 8~13·18(서버 함수 open-direct-chat)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #84 완료 조건 8~13·18, 팀장 결정 2026-12-11 #84 (1)(4)(6), docs/erd.md 7장 "채팅 서버 쪽 동작"·8장,
//   PRD DM-01, DM-02, DM-03, DM-05, DM-06, CHAT-07, CHAT-08, ADM-04, AUTH-09
//
// 계약(입력·결과·오류 코드)은 84-fixture.ts 머리말에 있다. 요약:
//   import { openDirectChat } from "supabase/functions/open-direct-chat/core.ts"
//   openDirectChat({ db }, { callerId, body: { user_id } })
//     → { ok: true, room_id } | { ok: false, error: "unauthenticated" | "invalid_request" | "restricted" | "not_allowed" }
//
// 판정 방법(#82와 같다)
//   - 테스트마다 바깥 트랜잭션 하나를 열고(끝나면 되돌린다) 서버 함수에는 service_role 연결을 savepoint 트랜잭션으로 준다.
//   - 실패하면 판정 표(84-fixture.ts CHAT_TABLES)가 부르기 전과 같아야 한다.
//   - 주요 성공 경로는 PGlite 그대로와 postgres.js 직렬화 흉내(79-fixture.ts postgresJsRunner) 두 가지로 돌린다.
//   - "동시에 두 번"은 새 DB에서 커밋하는 연결로 두 호출을 함께 보내 방이 하나만 생기는지 본다(실제 두 연결은 판정 때 확인).
//   - 개발 전에는 core.ts가 없어 모두 실패한다. 정상이다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DM,
  SEED,
  ST,
  TR,
  committingDb,
  createBundle84Db,
  directRoomsBetween,
  loadOpenDirectChat,
  membersOf,
  postgresJsRunner,
  savepointDb,
  snapshot,
  uuid84,
} from "./84-fixture.ts";
import type { OpenResult } from "./84-fixture.ts";

let db: PGlite;

beforeAll(async () => {
  db = await createBundle84Db();
});
afterAll(async () => {
  await db?.close();
});

type Driver = "pglite" | "postgres.js";
type Ctx = {
  tx: Transaction;
  open: (callerId: string | null, body: unknown) => Promise<OpenResult>;
};

async function inWorld<T>(fn: (ctx: Ctx) => Promise<T>, driver: Driver = "pglite"): Promise<T> {
  const openDirectChat = await loadOpenDirectChat();
  let result: T | undefined;
  let failure: unknown;
  let failed = false;
  await db.transaction(async (tx) => {
    try {
      await tx.exec("set local role service_role");
      const chatDb = savepointDb(tx, driver === "postgres.js" ? postgresJsRunner(tx) : undefined);
      result = await fn({
        tx,
        open: (callerId, body) => openDirectChat({ db: chatDb }, { callerId, body }),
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

/** 실패해야 하는 호출: 오류 코드와 "아무것도 바뀌지 않음" */
async function expectRejected(
  ctx: Ctx,
  callerId: string | null,
  body: unknown,
  codes: string[],
): Promise<OpenResult> {
  const before = await snapshot(ctx.tx);
  const result = await ctx.open(callerId, body);
  expect(result.ok, JSON.stringify(result)).toBe(false);
  if (!result.ok) expect(codes).toContain(result.error);
  expect(await snapshot(ctx.tx)).toEqual(before);
  return result;
}

function okRoom(result: OpenResult): string {
  if (!result.ok) throw new Error(`성공해야 하는데 실패했다: ${JSON.stringify(result)}`);
  expect(typeof result.room_id).toBe("string");
  return result.room_id;
}

const to = (userId: string) => ({ user_id: userId });

/** 새로 만든 방: direct, trainer_id null, 두 사람 member 현재 참여, muted false */
async function expectNewDirectRoom(tx: Transaction, roomId: string, a: string, b: string) {
  const room = await tx.query<{ type: string; trainer_id: string | null }>(
    `select type::text, trainer_id::text from public.chat_rooms where id = $1`,
    [roomId],
  );
  expect(room.rows).toEqual([{ type: "direct", trainer_id: null }]);
  const members = await membersOf(tx, roomId);
  expect(members.map((m) => m.user_id).sort()).toEqual([a, b].sort());
  for (const m of members) {
    expect(m).toMatchObject({
      member_role: "member",
      muted: false,
      left_at: null,
      left_reason: null,
    });
  }
}

const notificationCount = async (tx: Transaction) =>
  Number(
    (await tx.query<{ n: number }>(`select count(*)::int as n from public.notifications`)).rows[0]
      ?.n,
  );

describe("완료 조건 8 [DM-01] 학생 → 수강 관계 없는 approved 트레이너 문의", () => {
  for (const driver of ["pglite", "postgres.js"] as const) {
    it(`DM-01: 학생X가 트레이너N에게 열면 direct 방과 두 member 참여 행이 생긴다(${driver})`, async () => {
      await inWorld(async ({ tx, open }) => {
        expect(await directRoomsBetween(tx, ST.X, TR.N)).toEqual([]);
        const room = okRoom(await open(ST.X, to(TR.N)));
        await expectNewDirectRoom(tx, room, ST.X, TR.N);
        expect(await directRoomsBetween(tx, ST.X, TR.N)).toEqual([room]);
      }, driver);
    });
  }

  it("DM-01: 다시 부르면(어느 쪽이 불러도) 같은 방을 돌려주고 방·참여 행이 늘지 않는다", async () => {
    await inWorld(async ({ tx, open }) => {
      const room = okRoom(await open(ST.X, to(TR.N)));
      const before = await snapshot(tx);
      expect(okRoom(await open(ST.X, to(TR.N)))).toBe(room);
      expect(await snapshot(tx)).toEqual(before);
    });
  });

  it("DM-01: 동시에 두 번 불려도 방은 하나이고 두 호출 모두 그 방을 돌려준다", async () => {
    const openDirectChat = await loadOpenDirectChat();
    const fresh = await createBundle84Db();
    try {
      const chatDb = committingDb(fresh);
      const results = await Promise.all([
        openDirectChat({ db: chatDb }, { callerId: ST.X, body: to(TR.N) }),
        openDirectChat({ db: chatDb }, { callerId: ST.X, body: to(TR.N) }),
      ]);
      const rooms = results.map(okRoom);
      expect(rooms[0]).toBe(rooms[1]);
      expect(await directRoomsBetween(fresh, ST.X, TR.N)).toEqual([rooms[0]]);
      expect(await membersOf(fresh, rooms[0]!)).toHaveLength(2);
    } finally {
      await fresh.close();
    }
  });
});

describe("완료 조건 9 [DM-01] 트레이너 승인 상태", () => {
  for (const [name, trainer] of [
    ["pending", TR.PEND],
    ["rejected", TR.REJ],
    ["탈퇴한", TR.WD],
    ["수강 관계가 없는 suspended", TR.SUSP],
  ] as const) {
    it(`DM-01: 학생X가 ${name} 트레이너에게 열면 not_allowed이고 아무것도 생기지 않는다`, async () => {
      await inWorld((ctx) => expectRejected(ctx, ST.X, to(trainer), ["not_allowed"]));
    });
  }

  it("DM-01: 수강 관계가 있는 suspended 트레이너에게는 열린다(학생S → SUSP)", async () => {
    await inWorld(async ({ tx, open }) => {
      const room = okRoom(await open(ST.S, to(TR.SUSP)));
      await expectNewDirectRoom(tx, room, ST.S, TR.SUSP);
    });
  });
});

describe("완료 조건 10 [DM-02] 트레이너 → 학생", () => {
  it("DM-02·AUTH-09: 트레이너N은 끝나지 않은 수강권이 있는 자기 학생E에게 열 수 있다", async () => {
    await inWorld(async ({ tx, open }) => {
      const room = okRoom(await open(TR.N, to(ST.E)));
      await expectNewDirectRoom(tx, room, TR.N, ST.E);
    });
  });

  for (const [name, student] of [
    ["수강권이 모두 끝난 학생H", ST.H],
    ["수강 관계만 있고 수강권이 없는 학생C", ST.C],
    ["다른 트레이너의 학생G3", ST.G3],
    ["관계가 없는 학생X", ST.X],
  ] as const) {
    it(`DM-02: 트레이너N이 ${name}에게 열면 not_allowed다`, async () => {
      await inWorld((ctx) => expectRejected(ctx, TR.N, to(student), ["not_allowed"]));
    });
  }

  it("DM-02: 이미 1:1 대화가 있는 학생(문의한 학생Q)에게는 그 방을 돌려주고 아무것도 늘지 않는다", async () => {
    await inWorld(async ({ tx, open }) => {
      const before = await snapshot(tx);
      expect(okRoom(await open(TR.N, to(ST.Q)))).toBe(DM.Q_N);
      expect(await snapshot(tx)).toEqual(before);
    });
  });
});

describe("완료 조건 11 [DM-03] 학생 ↔ 학생", () => {
  it("DM-03: 같은 단체 채팅방의 현재 참여자 G1·G2는 서로 열 수 있다", async () => {
    await inWorld(async ({ tx, open }) => {
      const room = okRoom(await open(ST.G1, to(ST.G2)));
      await expectNewDirectRoom(tx, room, ST.G1, ST.G2);
      expect(okRoom(await open(ST.G2, to(ST.G1)))).toBe(room);
    });
  });

  for (const [name, a, b] of [
    ["스스로 나간 학생F → 현재 참여자G2", ST.F, ST.G2],
    ["현재 참여자G2 → 스스로 나간 학생F", ST.G2, ST.F],
    ["내보내진 학생K → 현재 참여자G2", ST.K, ST.G2],
    ["서로 다른 트레이너의 방에 있는 G3 → G1", ST.G3, ST.G1],
    ["단체 채팅방이 없는 학생X → G1", ST.X, ST.G1],
  ] as const) {
    it(`DM-03: ${name}은 not_allowed다`, async () => {
      await inWorld((ctx) => expectRejected(ctx, a, to(b), ["not_allowed"]));
    });
  }

  it("DM-03: 이미 만든 학생 ↔ 학생 대화(G1 ↔ F)는 F가 단체 채팅방을 나간 뒤에도 열린다(양쪽 모두)", async () => {
    await inWorld(async ({ open }) => {
      expect(okRoom(await open(ST.F, to(ST.G1)))).toBe(DM.G1_F);
      expect(okRoom(await open(ST.G1, to(ST.F)))).toBe(DM.G1_F);
    });
  });
});

describe("완료 조건 12 [CHAT-07, DM-05] 차단과 그 밖의 '열 수 없음'은 같은 오류다", () => {
  it("DM-05: 상대를 차단한 학생Y → 트레이너N, 트레이너N이 차단한 학생Z → 트레이너N 모두 not_allowed다", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, ST.Y, to(TR.N), ["not_allowed"]);
      await expectRejected(ctx, ST.Z, to(TR.N), ["not_allowed"]);
    });
  });

  it("DM-05: 차단·자기 자신·없는 사용자·트레이너끼리·탈퇴한 상대의 결과 객체가 모두 같다(차단 여부를 드러내지 않는다)", async () => {
    await inWorld(async (ctx) => {
      const results = [
        await expectRejected(ctx, ST.Y, to(TR.N), ["not_allowed"]),
        await expectRejected(ctx, ST.Z, to(TR.N), ["not_allowed"]),
        await expectRejected(ctx, ST.X, to(ST.X), ["not_allowed"]),
        await expectRejected(ctx, ST.X, to(uuid84(999)), ["not_allowed"]),
        await expectRejected(ctx, TR.N, to(TR.N2), ["not_allowed"]),
        await expectRejected(ctx, ST.G1, to(ST.WD), ["not_allowed"]),
      ];
      for (const r of results) expect(r).toEqual(results[0]);
    });
  });

  it("DM-01: 운영자는 열지 못하고(여는 쪽이든 상대든) 같은 not_allowed다", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, SEED.admin, to(ST.X), ["not_allowed"]);
      await expectRejected(ctx, ST.X, to(SEED.admin), ["not_allowed"]);
    });
  });
});

describe("완료 조건 13 [ADM-04] 이용 제한", () => {
  it("ADM-04: 이용 제한 중인 학생R이 새 대화를 열면(approved 트레이너N2) restricted이고 방이 생기지 않는다", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, ST.R, to(TR.N2), ["restricted"]);
      expect(await directRoomsBetween(ctx.tx, ST.R, TR.N2)).toEqual([]);
    });
  });

  it("ADM-04: 이용 제한 중인 학생R도 이미 있는 대화(R ↔ G1)는 열린다", async () => {
    await inWorld(async ({ open }) => {
      expect(okRoom(await open(ST.R, to(ST.G1)))).toBe(DM.R_G1);
    });
  });

  it("ADM-04: 다른 사람(트레이너N)이 제한 중인 학생R에게 새 대화를 여는 것은 된다", async () => {
    await inWorld(async ({ tx, open }) => {
      const room = okRoom(await open(TR.N, to(ST.R)));
      await expectNewDirectRoom(tx, room, TR.N, ST.R);
    });
  });

  it("ADM-04: 제한이 풀린 학생G2는 새 대화를 열 수 있다", async () => {
    await inWorld(async ({ tx, open }) => {
      const room = okRoom(await open(ST.G2, to(TR.N2)));
      await expectNewDirectRoom(tx, room, ST.G2, TR.N2);
    });
  });
});

describe("완료 조건 18 [DM-06] 1:1 대화 열기는 notifications 행을 만들지 않는다", () => {
  it("DM-06: 새로 열어도, 있는 방을 돌려줘도 notifications 행 수가 같다", async () => {
    await inWorld(async ({ tx, open }) => {
      const before = await notificationCount(tx);
      okRoom(await open(ST.X, to(TR.N)));
      okRoom(await open(TR.N, to(ST.Q)));
      expect(await notificationCount(tx)).toBe(before);
    });
  });
});

describe("요청 모양·로그인 [DM-01]", () => {
  it("DM-01: 로그인하지 않았으면 unauthenticated", async () => {
    await inWorld((ctx) => expectRejected(ctx, null, to(TR.N), ["unauthenticated"]));
  });

  for (const [name, body] of [
    ["본문 없음", null],
    ["객체가 아님", "user_id"],
    ["user_id 없음", {}],
    ["user_id가 uuid가 아님", { user_id: "abc" }],
    ["user_id가 문자열이 아님", { user_id: 12 }],
  ] as const) {
    it(`DM-01: ${name}이면 invalid_request`, async () => {
      await inWorld((ctx) => expectRejected(ctx, ST.X, body, ["invalid_request"]));
    });
  }

  it("DM-01: 탈퇴한 사용자가 부르면 not_allowed 또는 unauthenticated이고 아무것도 생기지 않는다", async () => {
    await inWorld((ctx) =>
      expectRejected(ctx, ST.WD, to(ST.G1), ["not_allowed", "unauthenticated"]),
    );
  });
});
