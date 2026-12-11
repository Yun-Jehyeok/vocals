// 인수 테스트: 이슈 #84 채팅 — 완료 조건 11(학생 ↔ 학생 대화 보내기)·14~18(서버 함수 send-message)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #84 완료 조건 11·14~18, 팀장 결정 2026-12-11 #84 (3)(5)(6), docs/erd.md 7장 "채팅 서버 쪽 동작"·8장,
//   PRD CHAT-03, CHAT-05, CHAT-07, CHAT-08, DM-01, DM-03, DM-04, DM-05, DM-06, ADM-04
//
// 계약(입력·결과·오류 코드·판정 차례)은 84-fixture.ts 머리말에 있다. 요약:
//   import { sendMessage } from "supabase/functions/send-message/core.ts"
//   sendMessage({ db, forbiddenWords? }, { callerId, body: { room_id, body } })
//     → { ok: true, message: { id, room_id, sender_id, kind: "text", body, created_at } }
//     | { ok: false, error: "unauthenticated" | "invalid_request" | "not_member" | "restricted" | "invalid_body" | "forbidden_word" }
//
// 판정 방법: 84-open-direct-chat.test.ts와 같다(바깥 트랜잭션 + savepoint, 실패 시 판정 표 그대로, 성공 경로 두 드라이버).
//   개발 전에는 core.ts가 없어 모두 실패한다. 정상이다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DM,
  ST,
  TR,
  createBundle84Db,
  groupRoomOf,
  loadSendMessage,
  postgresJsRunner,
  savepointDb,
  snapshot,
  uuid84,
} from "./84-fixture.ts";
import type { SendResult } from "./84-fixture.ts";

let db: PGlite;
let roomN: string;
let roomN2: string;

beforeAll(async () => {
  db = await createBundle84Db();
  roomN = (await groupRoomOf(db, TR.N))!;
  roomN2 = (await groupRoomOf(db, TR.N2))!;
});
afterAll(async () => {
  await db?.close();
});

type Driver = "pglite" | "postgres.js";
type Ctx = {
  tx: Transaction;
  send: (
    callerId: string | null,
    body: unknown,
    forbiddenWords?: readonly string[],
  ) => Promise<SendResult>;
};

async function inWorld<T>(fn: (ctx: Ctx) => Promise<T>, driver: Driver = "pglite"): Promise<T> {
  const sendMessage = await loadSendMessage();
  let result: T | undefined;
  let failure: unknown;
  let failed = false;
  await db.transaction(async (tx) => {
    try {
      await tx.exec("set local role service_role");
      const chatDb = savepointDb(tx, driver === "postgres.js" ? postgresJsRunner(tx) : undefined);
      result = await fn({
        tx,
        send: (callerId, body, forbiddenWords) =>
          sendMessage(
            forbiddenWords === undefined ? { db: chatDb } : { db: chatDb, forbiddenWords },
            { callerId, body },
          ),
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
  codes: string[],
  forbiddenWords?: readonly string[],
): Promise<SendResult> {
  const before = await snapshot(ctx.tx);
  const result = await ctx.send(callerId, body, forbiddenWords);
  expect(result.ok, JSON.stringify(result)).toBe(false);
  if (!result.ok) expect(codes).toContain(result.error);
  expect(await snapshot(ctx.tx)).toEqual(before);
  return result;
}

type Stored = {
  id: string;
  room_id: string;
  sender_id: string;
  kind: string;
  body: string | null;
  image_url: string | null;
  hidden_by: string | null;
};

/** 성공 결과와 저장된 행이 같은지 보고 저장된 행을 돌려준다 */
async function expectStored(tx: Transaction, result: SendResult): Promise<Stored> {
  if (!result.ok) throw new Error(`성공해야 하는데 실패했다: ${JSON.stringify(result)}`);
  const r = await tx.query<Stored>(
    `select id::text, room_id::text, sender_id::text, kind::text, body, image_url, hidden_by::text
     from public.messages where id = $1`,
    [result.message.id],
  );
  expect(r.rows).toHaveLength(1);
  const row = r.rows[0]!;
  expect(result.message).toMatchObject({
    id: row.id,
    room_id: row.room_id,
    sender_id: row.sender_id,
    kind: "text",
    body: row.body,
  });
  expect(result.message.created_at).toBeTruthy();
  expect(row).toMatchObject({ kind: "text", image_url: null, hidden_by: null });
  return row;
}

const msg = (roomId: string, body: unknown) => ({ room_id: roomId, body });
const messageCount = async (tx: Transaction) =>
  Number(
    (await tx.query<{ n: number }>(`select count(*)::int as n from public.messages`)).rows[0]?.n,
  );

describe("완료 조건 14 [CHAT-05, DM-04] 현재 참여자가 보낸 글", () => {
  for (const driver of ["pglite", "postgres.js"] as const) {
    it(`CHAT-05: 단체 채팅방 참여자G1의 글은 앞뒤 공백을 지운 kind = text 메시지가 된다(${driver})`, async () => {
      await inWorld(async ({ tx, send }) => {
        const row = await expectStored(tx, await send(ST.G1, msg(roomN, "  오늘 숙제 했어요 \n")));
        expect(row).toMatchObject({ room_id: roomN, sender_id: ST.G1, body: "오늘 숙제 했어요" });
      }, driver);
    });
  }

  it("CHAT-05: 단체 채팅방의 트레이너(admin)도 보낼 수 있다", async () => {
    await inWorld(async ({ tx, send }) => {
      const row = await expectStored(tx, await send(TR.N, msg(roomN, "공지입니다")));
      expect(row.sender_id).toBe(TR.N);
    });
  });

  it("DM-04: 1:1 대화(Q ↔ N)에서 양쪽 모두 보낼 수 있다", async () => {
    await inWorld(async ({ tx, send }) => {
      await expectStored(tx, await send(ST.Q, msg(DM.Q_N, "레슨 시간 문의")));
      await expectStored(tx, await send(TR.N, msg(DM.Q_N, "네 답변드려요")));
    });
  });

  it("CHAT-05: 경계 — 1000자는 저장되고, 앞뒤 공백을 빼면 1000자인 글도 저장된다", async () => {
    await inWorld(async ({ tx, send }) => {
      const thousand = "가".repeat(1000);
      expect((await expectStored(tx, await send(ST.G1, msg(roomN, thousand)))).body).toBe(thousand);
      expect((await expectStored(tx, await send(ST.G1, msg(roomN, ` ${thousand}\n`)))).body).toBe(
        thousand,
      );
    });
  });

  for (const [name, body] of [
    ["빈 글", ""],
    ["공백뿐인 글", "   \n\t"],
    ["1001자", "가".repeat(1001)],
  ] as const) {
    it(`CHAT-05·DM-04: ${name}은 invalid_body이고 저장되지 않는다`, async () => {
      await inWorld((ctx) => expectRejected(ctx, ST.G1, msg(roomN, body), ["invalid_body"]));
    });
  }

  for (const [name, body] of [
    ["kind = image", { room_id: DM.Q_N, body: "사진", kind: "image" }],
    ["image_url 있음", { room_id: DM.Q_N, body: "사진", image_url: "https://example.test/a.jpg" }],
    ["image_url만", { room_id: DM.Q_N, image_url: "https://example.test/a.jpg" }],
  ] as const) {
    it(`CHAT-05·DM-04: 사진 보내기(${name})는 받지 않고 저장되지 않는다`, async () => {
      await inWorld((ctx) => expectRejected(ctx, ST.Q, body, ["invalid_request", "invalid_body"]));
    });
  }
});

describe("완료 조건 11 [DM-03] 이미 만든 학생 ↔ 학생 대화는 단체 채팅방을 나간 뒤에도 보낼 수 있다", () => {
  it("DM-03: 단체 채팅방을 스스로 나간 학생F가 G1과의 1:1 대화에 보낼 수 있다", async () => {
    await inWorld(async ({ tx, send }) => {
      const row = await expectStored(tx, await send(ST.F, msg(DM.G1_F, "잘 지내요?")));
      expect(row).toMatchObject({ room_id: DM.G1_F, sender_id: ST.F });
    });
  });
});

describe("완료 조건 15 [CHAT-03, DM-01] 참여자가 아니면 not_member", () => {
  for (const [name, caller, room] of [
    ["스스로 나간 학생F(단체 채팅방)", ST.F, "N"],
    ["내보내진 학생K(단체 채팅방)", ST.K, "N"],
    ["참여자가 아닌 학생X(단체 채팅방)", ST.X, "N"],
    ["다른 방 참여자G3(N 단체 채팅방)", ST.G3, "N"],
    ["참여자가 아닌 학생X(1:1 대화 Q ↔ N)", ST.X, DM.Q_N],
    ["다른 트레이너N2(1:1 대화 Q ↔ N)", TR.N2, DM.Q_N],
    ["탈퇴한 학생WD(참여 행이 남은 단체 채팅방)", ST.WD, "N"],
    ["없는 방", ST.G1, uuid84(998)],
  ] as const) {
    it(`CHAT-03·DM-01: ${name}이 보내면 not_member이고 저장되지 않는다`, async () => {
      await inWorld((ctx) =>
        expectRejected(ctx, caller, msg(room === "N" ? roomN : room, "안녕하세요"), ["not_member"]),
      );
    });
  }

  it("CHAT-03: ticket_ended로 나간 학생도 not_member다", async () => {
    await inWorld(async (ctx) => {
      await ctx.tx.query(
        `update public.tickets set status = 'ended', end_reason = 'used_up', remaining_sessions = 0
         where enrollment_id = (select id from public.enrollments where student_id = $1 and trainer_id = $2)`,
        [ST.G3, TR.N2],
      );
      await ctx.tx.query(
        `update public.chat_members set left_at = coalesce(left_at, now()), left_reason = coalesce(left_reason, 'ticket_ended')
         where room_id = $1 and user_id = $2`,
        [roomN2, ST.G3],
      );
      await expectRejected(ctx, ST.G3, msg(roomN2, "안녕하세요"), ["not_member"]);
    });
  });
});

describe("완료 조건 16 [ADM-04] 이용 제한 중이면 restricted", () => {
  it("ADM-04: 이용 제한 중인 학생R이 단체 채팅방에 보내면 restricted이고 저장되지 않는다", async () => {
    await inWorld((ctx) => expectRejected(ctx, ST.R, msg(roomN, "안녕하세요"), ["restricted"]));
  });
  it("ADM-04: 이용 제한 중인 학생R이 이미 있는 1:1 대화에 보내도 restricted다", async () => {
    await inWorld((ctx) => expectRejected(ctx, ST.R, msg(DM.R_G1, "안녕하세요"), ["restricted"]));
  });
  it("ADM-04: 제한이 풀린 학생G2는 보낼 수 있다", async () => {
    await inWorld(async ({ tx, send }) => {
      await expectStored(tx, await send(ST.G2, msg(roomN, "다시 왔어요")));
    });
  });
});

describe("완료 조건 17 [CHAT-07, DM-05] 금칙어", () => {
  it("CHAT-07: 기본 목록(빈 목록)이면 어떤 글도 저장된다", async () => {
    await inWorld(async ({ tx, send }) => {
      await expectStored(tx, await send(ST.G1, msg(roomN, "계좌로 직접 보내 주세요")));
    });
  });
  it("CHAT-07·DM-05: 목록에 단어가 있으면 그 단어가 든 글은 forbidden_word이고 저장되지 않는다", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, ST.G1, msg(roomN, "이건 금칙어예요"), ["forbidden_word"], ["금칙"]);
      await expectRejected(
        ctx,
        ST.Q,
        msg(DM.Q_N, "직거래 하실래요"),
        ["forbidden_word"],
        ["직거래"],
      );
    });
  });
  it("CHAT-07: 목록이 있어도 단어가 없는 글은 저장된다", async () => {
    await inWorld(async ({ tx, send }) => {
      await expectStored(tx, await send(ST.G1, msg(roomN, "평범한 인사"), ["금칙"]));
    });
  });
});

describe("완료 조건 18 [CHAT-08, DM-06] send-message는 notifications 행을 만들지 않는다", () => {
  it("CHAT-08·DM-06: 단체 채팅방·1:1 대화에 보내도 notifications 행 수가 같다", async () => {
    await inWorld(async ({ tx, send }) => {
      const before = Number(
        (await tx.query<{ n: number }>(`select count(*)::int as n from public.notifications`))
          .rows[0]?.n,
      );
      await expectStored(tx, await send(ST.G1, msg(roomN, "단체 채팅방 글")));
      await expectStored(tx, await send(ST.Q, msg(DM.Q_N, "1:1 글")));
      const after = Number(
        (await tx.query<{ n: number }>(`select count(*)::int as n from public.notifications`))
          .rows[0]?.n,
      );
      expect(after).toBe(before);
    });
  });
});

describe("요청 모양·로그인·판정 차례", () => {
  it("로그인하지 않았으면 unauthenticated", async () => {
    await inWorld((ctx) =>
      expectRejected(ctx, null, msg(roomN, "안녕하세요"), ["unauthenticated"]),
    );
  });

  for (const [name, body] of [
    ["본문 없음", null],
    ["객체가 아님", "안녕하세요"],
    ["room_id 없음", { body: "안녕하세요" }],
    ["room_id가 uuid가 아님", { room_id: "abc", body: "안녕하세요" }],
    ["body가 문자열이 아님", { room_id: uuid84(997), body: 12 }],
    ["body 없음", { room_id: uuid84(997) }],
  ] as const) {
    it(`${name}이면 invalid_request`, async () => {
      await inWorld((ctx) => expectRejected(ctx, ST.G1, body, ["invalid_request"]));
    });
  }

  it("판정 차례: 참여자가 아니면 글이 틀려도 not_member, 제한 중이면 글이 틀려도 restricted", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, ST.X, msg(roomN, "   "), ["not_member"]);
      await expectRejected(ctx, ST.R, msg(roomN, "   "), ["restricted"]);
      await expectRejected(ctx, ST.G1, msg(roomN, "   "), ["invalid_body"], ["금칙"]);
    });
  });

  it("실패한 호출 뒤 메시지 수가 그대로다(묶음 확인)", async () => {
    await inWorld(async (ctx) => {
      const before = await messageCount(ctx.tx);
      await ctx.send(ST.X, msg(roomN, "안녕하세요"));
      await ctx.send(ST.G1, msg(roomN, ""));
      expect(await messageCount(ctx.tx)).toBe(before);
    });
  });
});
