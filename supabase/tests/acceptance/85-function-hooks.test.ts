// 인수 테스트: 이슈 #85 푸시 알림 — 완료 조건 10·12(다른 함수 부분)·13·14·15
//   (check-attendance·set-fixed-schedule 끝난 뒤 푸시, send-message 채팅 푸시)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 팀장 결정 2026-12-11 #85 (3)(5)(6), 2026-12-11 #84(채팅 받는 사람), docs/erd.md 8장 "이 동작을 부르는 곳"·채팅 새 메시지,
//   tech-stack 3.6, docs/screens.md C-06 고정 문구, PRD NOTI-01, NOTI-02, PAY-07, PAY-05, SCH-04, CHAT-08, DM-06
// 함수·Expo 대역 계약은 85-fixture.ts 머리말에 있다(deps에 env·fetch를 더한다. 없으면 푸시를 건너뛴다).
//
// 준비 데이터: #73(출결, createBundle73Db), #82(고정 일정, createBundle82Db), #84(채팅, createBundle84Db)를 그대로 쓰고,
//   각 묶음의 기존 알림은 하루 전 것으로 옮긴다(ageNotifications, 이번 호출이 만든 알림만 "10분 안"이 되게).
//   기기 토큰은 테스트 안에서 서버 권한으로 더한다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  LS as LS73,
  NOW as NOW73,
  TK as TK73,
  U as U73,
  createBundle73Db,
  loadCheckAttendance,
  savepointDb as savepointDb73,
} from "./73-fixture.ts";
import {
  NOW as NOW82,
  TK as TK82,
  TR as TR82,
  createBundle82Db,
  loadSetFixedSchedule,
  savepointDb as savepointDb82,
} from "./82-fixture.ts";
import {
  DM,
  ST as ST84,
  TR as TR84,
  createBundle84Db,
  groupRoomOf,
  loadSendMessage,
  savepointDb as savepointDb84,
} from "./84-fixture.ts";
import {
  ENV,
  PHRASE,
  ageNotifications,
  allNicknames,
  expoDouble,
  expoToken,
  pushedIds,
} from "./85-fixture.ts";
import type { ExpoDouble, FetchLike } from "./85-fixture.ts";

type Env = { EXPO_ACCESS_TOKEN?: string };
type Result = { ok: boolean; [key: string]: unknown };
/** 기존 함수에 #85가 더하는 deps(env·fetch) */
type WithPush<D> = D & { env?: Env; fetch?: FetchLike };
type Called = (deps: WithPush<{ db: unknown }>, input: Record<string, unknown>) => Promise<Result>;

async function rollingBack<T>(db: PGlite, fn: (tx: Transaction) => Promise<T>): Promise<T> {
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

async function addToken(tx: Transaction, userId: string, tag: string): Promise<string> {
  const token = expoToken(tag);
  await tx.query(
    `insert into public.push_tokens (user_id, token, platform) values ($1, $2, 'ios')`,
    [userId, token],
  );
  return token;
}

async function newNotifications(tx: Transaction, type: string) {
  const r = await tx.query<{ id: string; user_id: string; payload: unknown }>(
    `select id::text, user_id::text, payload from public.notifications
     where type = $1 and created_at > now() - interval '1 minute' order by id`,
    [type],
  );
  return r.rows;
}

async function notificationCount(tx: Transaction): Promise<number> {
  const r = await tx.query<{ n: number }>(`select count(*)::int as n from public.notifications`);
  return r.rows[0]?.n ?? 0;
}

function expectFixedText(expo: ExpoDouble, phrase: string, names: string[], extra: string[] = []) {
  for (const d of expo.deliveries()) {
    const text = `${d.title}\n${d.body}`;
    expect(text).toContain(phrase);
    for (const s of [...names, ...extra]) expect(text).not.toContain(s);
  }
}

// ===========================================================================
// 완료 조건 10·12: check-attendance (ticket_one_left)
// ===========================================================================

describe("#85 완료 조건 10 check-attendance가 끝난 뒤 ticket_one_left 푸시 — PAY-07, NOTI-01, NOTI-02", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await ageNotifications(await createBundle73Db());
  });
  afterAll(async () => {
    await db?.close();
  });

  /** TK.A 3 → 2 → 1: 두 번째 출결에서 학생A에게 ticket_one_left가 생긴다(#73 A7) */
  async function runToOneLeft(tx: Transaction, deps: { env?: Env; fetch?: FetchLike }) {
    const check = (await loadCheckAttendance()) as unknown as Called;
    const d = { db: savepointDb73(tx), ...deps };
    const first = await check(d, {
      callerId: U73.T1,
      body: { session_id: LS73.A2, records: [{ student_id: U73.SA, attendance: "present" }] },
      now: NOW73,
    });
    const second = await check(d, {
      callerId: U73.T1,
      body: { session_id: LS73.MK, records: [{ student_id: U73.SA, attendance: "makeup" }] },
      now: NOW73,
    });
    return [first, second];
  }

  it("학생A의 기기로 data { notification_id, type: ticket_one_left, payload } 한 번, 표시 줄이 생긴다", async () => {
    await rollingBack(db, async (tx) => {
      const token = await addToken(tx, U73.SA, "sa-73");
      const expo = expoDouble();
      const results = await runToOneLeft(tx, { env: ENV, fetch: expo.fetch });
      for (const r of results) expect(r).toMatchObject({ ok: true });
      const [n] = await newNotifications(tx, "ticket_one_left");
      expect(n).toBeTruthy();
      expect(expo.to(token).map((d) => d.data)).toEqual([
        { notification_id: n!.id, type: "ticket_one_left", payload: { ticket_id: TK73.A } },
      ]);
      expect(await pushedIds(tx)).toEqual([n!.id]);
      expectFixedText(expo, PHRASE.ticket_one_left, await allNicknames(tx));
    });
  });

  it.each<["throw" | "http500"]>([["throw"], ["http500"]])(
    "푸시가 실패해도(%s) 출결은 성공하고 알림 행은 남는다",
    async (mode) => {
      await rollingBack(db, async (tx) => {
        await addToken(tx, U73.SA, "sa-73-fail");
        const results = await runToOneLeft(tx, { env: ENV, fetch: expoDouble({ mode }).fetch });
        for (const r of results) expect(r).toEqual({ ok: true });
        expect(await newNotifications(tx, "ticket_one_left")).toHaveLength(1);
      });
    },
  );

  it("완료 조건 12: EXPO_ACCESS_TOKEN이 없으면 출결은 전과 같이 성공하고 Expo를 부르지 않으며 표시 줄도 없다", async () => {
    await rollingBack(db, async (tx) => {
      await addToken(tx, U73.SA, "sa-73-noenv");
      const expo = expoDouble();
      const results = await runToOneLeft(tx, { env: {}, fetch: expo.fetch });
      for (const r of results) expect(r).toEqual({ ok: true });
      expect(await newNotifications(tx, "ticket_one_left")).toHaveLength(1);
      expect(expo.calls).toEqual([]);
      expect(await pushedIds(tx)).toEqual([]);
    });
  });

  it("완료 조건 12: env·fetch를 주지 않으면(기존 호출 모양) 전과 같이 성공한다", async () => {
    await rollingBack(db, async (tx) => {
      const results = await runToOneLeft(tx, {});
      for (const r of results) expect(r).toEqual({ ok: true });
      expect(await pushedIds(tx)).toEqual([]);
    });
  });
});

// ===========================================================================
// 완료 조건 10·12: set-fixed-schedule (schedule_set·schedule_changed)
// ===========================================================================

describe("#85 완료 조건 10 set-fixed-schedule이 끝난 뒤 schedule_set·schedule_changed 푸시 — PAY-05, SCH-04, NOTI-01, NOTI-02", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await ageNotifications(await createBundle82Db());
  });
  afterAll(async () => {
    await db?.close();
  });

  const first = (ticketId: string) => ({
    mode: "first",
    ticket_id: ticketId,
    effective_from: "2026-12-16",
    slots: [
      { weekday: 3, start_time: "18:00" },
      { weekday: 6, start_time: "11:00" },
    ],
  });
  const change = (ticketId: string) => ({
    mode: "change",
    ticket_id: ticketId,
    effective_from: "2026-12-14",
    slots: [{ weekday: 4, start_time: "20:00" }],
  });

  async function studentOf(tx: Transaction, ticketId: string): Promise<string> {
    const r = await tx.query<{ id: string }>(
      `select e.student_id::text as id from public.tickets t join public.enrollments e on e.id = t.enrollment_id where t.id = $1`,
      [ticketId],
    );
    const id = r.rows[0]?.id;
    if (!id) throw new Error("준비 데이터: 수강권의 학생을 찾지 못했다");
    return id;
  }

  async function call(tx: Transaction, body: unknown, deps: { env?: Env; fetch?: FetchLike }) {
    const set = (await loadSetFixedSchedule()) as unknown as Called;
    return set({ db: savepointDb82(tx), ...deps }, { callerId: TR82.NORMAL, body, now: NOW82 });
  }

  it.each<[string, "schedule_set" | "schedule_changed", string, (id: string) => unknown]>([
    ["첫 일정", "schedule_set", TK82.WAIT, first],
    ["일정 수정", "schedule_changed", TK82.ACT, change],
  ])(
    "%s → 학생의 기기로 %s 한 번, data에 알림 id·payload, 표시 줄이 생긴다",
    async (_n, type, ticketId, body) => {
      await rollingBack(db, async (tx) => {
        const student = await studentOf(tx, ticketId);
        const token = await addToken(tx, student, `st-82-${type}`);
        const expo = expoDouble();
        expect(await call(tx, body(ticketId), { env: ENV, fetch: expo.fetch })).toMatchObject({
          ok: true,
        });
        const [n] = await newNotifications(tx, type);
        expect(n).toBeTruthy();
        expect(expo.to(token).map((d) => d.data)).toEqual([
          { notification_id: n!.id, type, payload: { ticket_id: ticketId } },
        ]);
        expect(await pushedIds(tx)).toEqual([n!.id]);
        expectFixedText(expo, PHRASE[type], await allNicknames(tx));
      });
    },
  );

  it.each<["throw" | "http500"]>([["throw"], ["http500"]])(
    "푸시가 실패해도(%s) 일정 입력은 성공하고 알림 행은 남는다",
    async (mode) => {
      await rollingBack(db, async (tx) => {
        await addToken(tx, await studentOf(tx, TK82.WAIT), "st-82-fail");
        const result = await call(tx, first(TK82.WAIT), {
          env: ENV,
          fetch: expoDouble({ mode }).fetch,
        });
        expect(result).toMatchObject({ ok: true, ticket_id: TK82.WAIT });
        expect(await newNotifications(tx, "schedule_set")).toHaveLength(1);
      });
    },
  );

  it("완료 조건 12: EXPO_ACCESS_TOKEN이 없으면 전과 같이 성공하고 Expo를 부르지 않으며 표시 줄도 없다", async () => {
    await rollingBack(db, async (tx) => {
      await addToken(tx, await studentOf(tx, TK82.WAIT), "st-82-noenv");
      const expo = expoDouble();
      const result = await call(tx, first(TK82.WAIT), { env: {}, fetch: expo.fetch });
      expect(result).toMatchObject({ ok: true, ticket_id: TK82.WAIT });
      expect(await newNotifications(tx, "schedule_set")).toHaveLength(1);
      expect(expo.calls).toEqual([]);
      expect(await pushedIds(tx)).toEqual([]);
    });
  });

  it("실패한 호출(없는 수강권)은 푸시를 보내지 않는다", async () => {
    await rollingBack(db, async (tx) => {
      const expo = expoDouble();
      const set = (await loadSetFixedSchedule()) as unknown as Called;
      const result = await set(
        { db: savepointDb82(tx), env: ENV, fetch: expo.fetch },
        { callerId: TR82.NORMAL, body: first("00000000-0000-4000-8085-00000000beef"), now: NOW82 },
      );
      expect(result.ok).toBe(false);
      expect(expo.deliveries()).toEqual([]);
    });
  });
});

// ===========================================================================
// 완료 조건 13·14·15·12: send-message 채팅 푸시
// ===========================================================================

describe("#85 완료 조건 13·14·15 send-message 채팅 푸시 — CHAT-08, DM-06, NOTI-01", () => {
  let db: PGlite;
  let roomN: string;
  beforeAll(async () => {
    db = await createBundle84Db();
    roomN = (await groupRoomOf(db, TR84.N))!;
  });
  afterAll(async () => {
    await db?.close();
  });

  /** 방 N 사람마다 기기 하나. G2는 방 N 알림 끔, E는 G1을 차단 */
  async function setupRoomN(tx: Transaction) {
    const tokens: Record<string, string> = {};
    for (const [name, id] of Object.entries({
      N: TR84.N,
      E: ST84.E,
      F: ST84.F,
      K: ST84.K,
      G1: ST84.G1,
      G2: ST84.G2,
      R: ST84.R,
      WD: ST84.WD,
    }))
      tokens[name] = await addToken(tx, id, `chat-${name}`);
    await tx.query(
      `update public.chat_members set muted = true where room_id = $1 and user_id = $2`,
      [roomN, ST84.G2],
    );
    await tx.query(`insert into public.blocks (blocker_id, blocked_id) values ($1, $2)`, [
      ST84.E,
      ST84.G1,
    ]);
    return tokens;
  }

  async function send(
    tx: Transaction,
    callerId: string,
    roomId: string,
    text: string,
    deps: { env?: Env; fetch?: FetchLike },
  ) {
    const sendMessage = (await loadSendMessage()) as unknown as Called;
    return sendMessage(
      { db: savepointDb84(tx), ...deps },
      { callerId, body: { room_id: roomId, body: text } },
    );
  }

  const TEXT = "#85 비밀 연습 메모 여기 적었어요";

  it("완료 조건 13 단체 채팅방: 보낸 사람·나간 사람·알림 끈 사람·보낸 사람을 차단한 사람·탈퇴한 사람을 빼고 보낸다(트레이너 N, 학생 R)", async () => {
    await rollingBack(db, async (tx) => {
      const tokens = await setupRoomN(tx);
      const before = await notificationCount(tx);
      const expo = expoDouble();
      expect(await send(tx, ST84.G1, roomN, TEXT, { env: ENV, fetch: expo.fetch })).toMatchObject({
        ok: true,
      });
      expect(
        expo
          .deliveries()
          .map((d) => d.token)
          .sort(),
      ).toEqual([tokens.N!, tokens.R!].sort());
      expect(await notificationCount(tx)).toBe(before);
      expect(await pushedIds(tx)).toEqual([]);
    });
  });

  it("완료 조건 15 채팅 푸시 data는 { type: chat_message, room_id }뿐, 제목·본문에 고정 문구만(메시지 글·보낸 사람·방 이름 없음)", async () => {
    await rollingBack(db, async (tx) => {
      await setupRoomN(tx);
      const expo = expoDouble();
      await send(tx, ST84.G1, roomN, TEXT, { env: ENV, fetch: expo.fetch });
      expect(expo.deliveries().length).toBeGreaterThan(0);
      for (const d of expo.deliveries())
        expect(d.data).toEqual({ type: "chat_message", room_id: roomN });
      // 방 이름은 따로 없다(단체 방 이름 = 트레이너 닉네임, allNicknames에 든다)
      expectFixedText(expo, PHRASE.chat_message, await allNicknames(tx), [TEXT]);
    });
  });

  it("완료 조건 14 1:1 대화: 상대에게 보낸다", async () => {
    await rollingBack(db, async (tx) => {
      const tokens = await setupRoomN(tx);
      const expo = expoDouble();
      expect(await send(tx, ST84.G1, DM.G1_F, TEXT, { env: ENV, fetch: expo.fetch })).toMatchObject(
        {
          ok: true,
        },
      );
      expect(expo.deliveries().map((d) => d.token)).toEqual([tokens.F!]);
      expect(expo.deliveries()[0]!.data).toEqual({ type: "chat_message", room_id: DM.G1_F });
    });
  });

  it.each<[string, (tx: Transaction) => Promise<unknown>]>([
    [
      "상대가 그 대화 알림을 끔",
      (tx) =>
        tx.query(
          `update public.chat_members set muted = true where room_id = $1 and user_id = $2`,
          [DM.G1_F, ST84.F],
        ),
    ],
    [
      "상대가 보낸 사람을 차단함",
      (tx) =>
        tx.query(`insert into public.blocks (blocker_id, blocked_id) values ($1, $2)`, [
          ST84.F,
          ST84.G1,
        ]),
    ],
    [
      "상대가 탈퇴함",
      (tx) => tx.query(`update public.users set status = 'withdrawn' where id = $1`, [ST84.F]),
    ],
  ])("완료 조건 14 1:1 대화: %s → 보내지 않는다", async (_n, setup) => {
    await rollingBack(db, async (tx) => {
      await setupRoomN(tx);
      await setup(tx);
      const expo = expoDouble();
      await send(tx, ST84.G1, DM.G1_F, TEXT, { env: ENV, fetch: expo.fetch });
      expect(expo.deliveries()).toEqual([]);
    });
  });

  it("완료 조건 11 채팅 푸시에서도 DeviceNotRegistered면 그 토큰 줄을 지운다", async () => {
    await rollingBack(db, async (tx) => {
      const tokens = await setupRoomN(tx);
      await send(tx, ST84.G1, DM.G1_F, TEXT, {
        env: ENV,
        fetch: expoDouble({ deadTokens: [tokens.F!] }).fetch,
      });
      const r = await tx.query(`select 1 from public.push_tokens where token = $1`, [tokens.F]);
      expect(r.rows).toEqual([]);
    });
  });

  it.each<["throw" | "http500"]>([["throw"], ["http500"]])(
    "완료 조건 15 푸시가 실패해도(%s) 메시지 보내기는 성공하고 메시지가 저장된다",
    async (mode) => {
      await rollingBack(db, async (tx) => {
        await setupRoomN(tx);
        const result = await send(tx, ST84.G1, roomN, TEXT, {
          env: ENV,
          fetch: expoDouble({ mode }).fetch,
        });
        expect(result).toMatchObject({ ok: true, message: { room_id: roomN, body: TEXT } });
        const r = await tx.query(`select 1 from public.messages where room_id = $1 and body = $2`, [
          roomN,
          TEXT,
        ]);
        expect(r.rows).toHaveLength(1);
      });
    },
  );

  it("완료 조건 12 EXPO_ACCESS_TOKEN이 없으면 메시지는 전과 같이 보내지고 Expo를 부르지 않는다", async () => {
    await rollingBack(db, async (tx) => {
      await setupRoomN(tx);
      const expo = expoDouble();
      const result = await send(tx, ST84.G1, roomN, TEXT, { env: {}, fetch: expo.fetch });
      expect(result).toMatchObject({ ok: true });
      expect(expo.calls).toEqual([]);
    });
  });

  it("거절된 메시지(방 참여자 아님)는 푸시를 보내지 않는다", async () => {
    await rollingBack(db, async (tx) => {
      await setupRoomN(tx);
      const expo = expoDouble();
      const result = await send(tx, ST84.F, roomN, TEXT, { env: ENV, fetch: expo.fetch });
      expect(result).toMatchObject({ ok: false, error: "not_member" });
      expect(expo.calls).toEqual([]);
    });
  });
});
