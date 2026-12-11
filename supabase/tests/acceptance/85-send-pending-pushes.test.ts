// 인수 테스트: 이슈 #85 푸시 알림 — 완료 조건 7·8·9·11·12(send-pending-pushes와 공통 보내기 동작)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 팀장 결정 2026-12-11 #85 (3)(4)(5)(6), docs/erd.md 8장 notification_pushes·"공통 보내기 동작", tech-stack 3.6,
//   docs/screens.md C-06 종류별 고정 문구, PRD NOTI-01, NOTI-02
// 함수·Expo 대역 계약은 85-fixture.ts 머리말에 있다.
//
// 동시 호출(완료 조건 7): PGlite는 연결이 하나라 트랜잭션이 차례로 돈다. 그래도 "가져가기(조회) → Expo 부르기 → 표시"처럼
//   조회와 표시가 다른 트랜잭션이면 Expo 대역이 응답 전에 양보하는 틈에 두 호출이 같은 알림을 가져가 두 번 보낸다(여기서 잡힌다).
//   한 트랜잭션 안의 조회와 표시 사이 경합(잠금 없는 select → insert)은 PGlite로 재현되지 않는다.
//   #83·#84처럼 판정 때 실 PostgreSQL 16 임시 클러스터에서 두 연결로 동시에 불러 따로 확인한다(판정 기록에 남긴다).
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NEW_USER_ID } from "../helpers/seed-ids.ts";
import {
  ENV,
  EXPO_ACCESS_TOKEN,
  EXPO_PUSH_URL,
  PHRASE,
  SEED,
  TOKEN,
  allNicknames,
  committingDb,
  createBundle85Db,
  expoDouble,
  inTx,
  insertNotification,
  loadSendPendingPushes,
  postgresJsRunner,
  pushedIds,
  savepointDb,
  setStatus,
  tokenRows,
} from "./85-fixture.ts";
import type { ExpoDouble, PushResult } from "./85-fixture.ts";

let db: PGlite;
beforeAll(async () => {
  db = await createBundle85Db();
});
afterAll(async () => {
  await db?.close();
});

type Driver = "pglite" | "postgres.js";
type Ctx = {
  tx: Transaction;
  send: (
    callerId: string | null,
    expo: ExpoDouble,
    env?: { EXPO_ACCESS_TOKEN?: string },
  ) => Promise<PushResult>;
};

async function inWorld<T>(fn: (ctx: Ctx) => Promise<T>, driver: Driver = "pglite"): Promise<T> {
  const sendPendingPushes = await loadSendPendingPushes();
  return inTx(db, async (tx) => {
    const pushDb = savepointDb(tx, driver === "postgres.js" ? postgresJsRunner(tx) : undefined);
    return fn({
      tx,
      send: (callerId, expo, env = ENV) =>
        sendPendingPushes({ db: pushDb, env, fetch: expo.fetch }, { callerId }),
    });
  });
}

const CALLER = SEED.trainerApproved;
const S2_TOKENS = [TOKEN.S2_ANDROID, TOKEN.S2_IOS].sort();
const FRESH = "9 minutes 30 seconds";
const STALE = "10 minutes 30 seconds";

// ===========================================================================
// 완료 조건 7: 보내기 한 번
// ===========================================================================

describe("#85 완료 조건 7 만든 지 10분 안의 표시 없는 알림을 한 번 보낸다 — NOTI-01, NOTI-02", () => {
  it.each<Driver>(["pglite", "postgres.js"])(
    "학생2의 새 알림 → 학생2의 기기 둘로 한 번씩, notification_pushes 줄이 생긴다 (%s)",
    async (driver) => {
      await inWorld(async ({ tx, send }) => {
        const id = await insertNotification(tx, SEED.student2, "schedule_set", {
          ticket_id: "00000000-0000-4000-8085-000000000101",
        });
        const expo = expoDouble();
        expect(await send(CALLER, expo)).toEqual({ ok: true });
        expect(
          expo
            .deliveries()
            .map((d) => d.token)
            .sort(),
        ).toEqual(S2_TOKENS);
        expect(await pushedIds(tx)).toEqual([id]);
      }, driver);
    },
  );

  it("Expo 요청: POST EXPO_PUSH_URL, Authorization Bearer 비밀값, JSON, 한 요청에 메시지 100개 이하", async () => {
    await inWorld(async ({ tx, send }) => {
      await insertNotification(tx, SEED.student2, "schedule_set", {});
      const expo = expoDouble();
      await send(CALLER, expo);
      expect(expo.calls.length).toBeGreaterThan(0);
      for (const call of expo.calls) {
        expect(call.url).toBe(EXPO_PUSH_URL);
        expect(call.method).toBe("POST");
        expect(call.authorization).toBe(`Bearer ${EXPO_ACCESS_TOKEN}`);
        expect(call.contentType ?? "").toMatch(/application\/json/);
        expect(call.messages.length).toBeLessThanOrEqual(100);
      }
    });
  });

  it("부른 사람이 받는 사람이 아니어도(트레이너가 부름) 학생의 알림을 보낸다. 다시 부르면 아무것도 보내지 않는다", async () => {
    await inWorld(async ({ tx, send }) => {
      await insertNotification(tx, SEED.student2, "feedback_added", {
        submission_id: "00000000-0000-4000-8085-000000000102",
      });
      const first = expoDouble();
      await send(CALLER, first);
      expect(first.deliveries()).toHaveLength(2);
      const again = expoDouble();
      expect(await send(CALLER, again)).toEqual({ ok: true });
      expect(again.deliveries()).toEqual([]);
      const byStudent = expoDouble();
      await send(SEED.student2, byStudent);
      expect(byStudent.deliveries()).toEqual([]);
    });
  });

  it("여러 사람의 알림을 한 번에: 받는 사람마다 자기 기기로만 간다", async () => {
    await inWorld(async ({ tx, send }) => {
      const a = await insertNotification(tx, SEED.student2, "schedule_changed", {});
      const b = await insertNotification(tx, SEED.trainerApproved, "schedule_set", {});
      const expo = expoDouble();
      await send(SEED.student1, expo);
      const dataOf = (token: string) =>
        expo.to(token).map((d) => (d.data as { notification_id?: string }).notification_id);
      expect(dataOf(TOKEN.S2_IOS)).toEqual([a]);
      expect(dataOf(TOKEN.S2_ANDROID)).toEqual([a]);
      expect(dataOf(TOKEN.T11)).toEqual([b]);
      expect(expo.deliveries()).toHaveLength(3);
      expect(await pushedIds(tx)).toEqual([a, b].sort());
    });
  });

  it("이미 notification_pushes 줄이 있는 알림은 보내지 않는다", async () => {
    await inWorld(async ({ tx, send }) => {
      const id = await insertNotification(tx, SEED.student2, "schedule_set", {});
      await tx.query(`insert into public.notification_pushes (notification_id) values ($1)`, [id]);
      const expo = expoDouble();
      await send(CALLER, expo);
      expect(expo.deliveries()).toEqual([]);
    });
  });

  it("동시에 세 번 불려도 한 알림은 기기마다 한 번만 간다(커밋하는 연결)", async () => {
    const own = await createBundle85Db();
    try {
      const sendPendingPushes = await loadSendPendingPushes();
      const id = await own.transaction(async (tx) => {
        await tx.exec("set local role service_role");
        return insertNotification(tx, SEED.student2, "schedule_set", {});
      });
      const expo = expoDouble();
      const results = await Promise.all(
        [CALLER, SEED.student1, SEED.student2].map((callerId) =>
          sendPendingPushes({ db: committingDb(own), env: ENV, fetch: expo.fetch }, { callerId }),
        ),
      );
      for (const r of results) expect(r).toEqual({ ok: true });
      expect(expo.to(TOKEN.S2_IOS)).toHaveLength(1);
      expect(expo.to(TOKEN.S2_ANDROID)).toHaveLength(1);
      expect(await pushedIds(own)).toEqual([id]);
    } finally {
      await own.close();
    }
  });
});

// ===========================================================================
// 완료 조건 8: 10분 경계·탈퇴·기기 없음
// ===========================================================================

describe("#85 완료 조건 8 10분 지난 알림·탈퇴한 받는 사람·기기 없는 받는 사람 — NOTI-01, NOTI-02", () => {
  it("만든 지 9분 30초 → 보낸다 / 10분 30초 → 보내지 않고 표시도 없다(목록에는 남는다)", async () => {
    await inWorld(async ({ tx, send }) => {
      const fresh = await insertNotification(tx, SEED.student2, "schedule_set", {}, FRESH);
      const stale = await insertNotification(tx, SEED.student2, "schedule_changed", {}, STALE);
      const expo = expoDouble();
      await send(CALLER, expo);
      const ids = expo
        .deliveries()
        .map((d) => (d.data as { notification_id?: string }).notification_id);
      expect(ids).toContain(fresh);
      expect(ids).not.toContain(stale);
      expect(await pushedIds(tx)).toEqual([fresh]);
      const kept = await tx.query(`select 1 from public.notifications where id = $1`, [stale]);
      expect(kept.rows).toHaveLength(1);
    });
  });

  it("준비 데이터의 오래된 알림(seed 8006-71~73)은 보내지 않는다", async () => {
    await inWorld(async ({ tx, send }) => {
      const expo = expoDouble();
      expect(await send(CALLER, expo)).toEqual({ ok: true });
      expect(expo.deliveries()).toEqual([]);
      expect(await pushedIds(tx)).toEqual([]);
    });
  });

  it("받는 사람이 탈퇴했으면 보내지 않는다", async () => {
    await inWorld(async ({ tx, send }) => {
      await insertNotification(tx, SEED.student2, "schedule_set", {});
      await setStatus(tx, SEED.student2, "withdrawn");
      const expo = expoDouble();
      expect(await send(CALLER, expo)).toEqual({ ok: true });
      expect(expo.deliveries()).toEqual([]);
    });
  });

  it("받는 사람에게 기기가 없으면 보내지 않지만 표시 줄은 만든다", async () => {
    await inWorld(async ({ tx, send }) => {
      const id = await insertNotification(tx, SEED.trainerPilot, "schedule_set", {});
      const expo = expoDouble();
      expect(await send(CALLER, expo)).toEqual({ ok: true });
      expect(expo.deliveries()).toEqual([]);
      expect(await pushedIds(tx)).toEqual([id]);
    });
  });
});

// ===========================================================================
// 완료 조건 9: 내용
// ===========================================================================

describe("#85 완료 조건 9 푸시 내용과 돌려주는 값 — NOTI-02", () => {
  const cases: [keyof typeof PHRASE, Record<string, string>][] = [
    ["homework_created", { homework_id: "00000000-0000-4000-8085-000000000111" }],
    ["feedback_added", { submission_id: "00000000-0000-4000-8085-000000000112" }],
    ["ticket_one_left", { ticket_id: "00000000-0000-4000-8085-000000000113" }],
    ["schedule_set", { ticket_id: "00000000-0000-4000-8085-000000000114" }],
    ["schedule_changed", { ticket_id: "00000000-0000-4000-8085-000000000115" }],
  ];

  it.each(cases)(
    "%s: data는 { notification_id, type, payload }, 제목·본문에 고정 문구가 있고 이름이 없다",
    async (type, payload) => {
      await inWorld(async ({ tx, send }) => {
        const id = await insertNotification(tx, SEED.student2, type, payload);
        const expo = expoDouble();
        await send(CALLER, expo);
        const names = await allNicknames(tx);
        const got = expo.deliveries();
        expect(got).toHaveLength(2);
        for (const d of got) {
          expect(d.data).toEqual({ notification_id: id, type, payload });
          const text = `${d.title}\n${d.body}`;
          expect(text).toContain(PHRASE[type]);
          for (const name of names) expect(text).not.toContain(name);
        }
      });
    },
  );

  it("돌려주는 값에 알림 id·받는 사람·토큰·문구가 없다", async () => {
    await inWorld(async ({ tx, send }) => {
      const id = await insertNotification(tx, SEED.student2, "schedule_set", {});
      const result = await send(CALLER, expoDouble());
      const json = JSON.stringify(result);
      for (const secret of [id, SEED.student2, TOKEN.S2_IOS, TOKEN.S2_ANDROID, PHRASE.schedule_set])
        expect(json).not.toContain(secret);
    });
  });
});

// ===========================================================================
// 완료 조건 11: Expo 거절
// ===========================================================================

describe("#85 완료 조건 11 Expo 거절 처리 — NOTI-01", () => {
  it("DeviceNotRegistered면 그 토큰 줄만 지우고 표시 줄은 남는다", async () => {
    await inWorld(async ({ tx, send }) => {
      const id = await insertNotification(tx, SEED.student2, "schedule_set", {});
      const before = await tokenRows(tx);
      const expo = expoDouble({ deadTokens: [TOKEN.S2_IOS] });
      expect(await send(CALLER, expo)).toEqual({ ok: true });
      expect(await tokenRows(tx)).toEqual(before.filter((r) => r.token !== TOKEN.S2_IOS));
      expect(await pushedIds(tx)).toEqual([id]);
    });
  });

  it("다른 오류(MessageRateExceeded)는 토큰 줄을 두고 다시 보내지 않는다", async () => {
    await inWorld(async ({ tx, send }) => {
      await insertNotification(tx, SEED.student2, "schedule_set", {});
      const before = await tokenRows(tx);
      const expo = expoDouble({ errorTokens: [TOKEN.S2_IOS] });
      await send(CALLER, expo);
      expect(await tokenRows(tx)).toEqual(before);
      // 같은 호출 안에서 다시 보내지 않는다
      expect(expo.to(TOKEN.S2_IOS)).toHaveLength(1);
      const again = expoDouble();
      await send(CALLER, again);
      expect(again.deliveries()).toEqual([]);
    });
  });

  it.each<["throw" | "http500"]>([["throw"], ["http500"]])(
    "Expo 호출이 실패해도(%s) 함수는 ok, 표시 줄이 남아 다시 보내지 않고 토큰 줄은 그대로",
    async (mode) => {
      await inWorld(async ({ tx, send }) => {
        const id = await insertNotification(tx, SEED.student2, "schedule_set", {});
        const before = await tokenRows(tx);
        expect(await send(CALLER, expoDouble({ mode }))).toEqual({ ok: true });
        expect(await pushedIds(tx)).toEqual([id]);
        expect(await tokenRows(tx)).toEqual(before);
        const again = expoDouble();
        await send(CALLER, again);
        expect(again.deliveries()).toEqual([]);
      });
    },
  );
});

// ===========================================================================
// 완료 조건 12: 비밀값 없음, 부른 사람
// ===========================================================================

describe("#85 완료 조건 12 EXPO_ACCESS_TOKEN이 없으면 not_configured — NOTI-01", () => {
  it.each<[string, { EXPO_ACCESS_TOKEN?: string }]>([
    ["키 없음", {}],
    ["빈 값", { EXPO_ACCESS_TOKEN: "" }],
  ])("%s → not_configured, Expo를 부르지 않고 표시 줄도 없다", async (_n, env) => {
    await inWorld(async ({ tx, send }) => {
      await insertNotification(tx, SEED.student2, "schedule_set", {});
      const expo = expoDouble();
      expect(await send(CALLER, expo, env)).toEqual({ ok: false, error: "not_configured" });
      expect(expo.calls).toEqual([]);
      expect(await pushedIds(tx)).toEqual([]);
    });
  });

  it("비밀값이 나중에 생기면 10분 안의 알림은 그때 보낸다(표시가 없었으므로)", async () => {
    await inWorld(async ({ tx, send }) => {
      const id = await insertNotification(tx, SEED.student2, "schedule_set", {});
      await send(CALLER, expoDouble(), {});
      const expo = expoDouble();
      await send(CALLER, expo);
      expect(expo.deliveries()).toHaveLength(2);
      expect(await pushedIds(tx)).toEqual([id]);
    });
  });
});

describe("#85 완료 조건 7 send-pending-pushes를 부를 수 있는 사람 — NOTI-01", () => {
  it("로그인하지 않았으면 unauthenticated, 아무것도 보내지 않는다", async () => {
    await inWorld(async ({ tx, send }) => {
      await insertNotification(tx, SEED.student2, "schedule_set", {});
      const expo = expoDouble();
      expect(await send(null, expo)).toEqual({ ok: false, error: "unauthenticated" });
      expect(expo.calls).toEqual([]);
      expect(await pushedIds(tx)).toEqual([]);
    });
  });

  it.each<[string, string, (tx: Transaction) => Promise<void>]>([
    ["users 행 없음", NEW_USER_ID, async () => {}],
    ["탈퇴한 사람", SEED.student1, (tx) => setStatus(tx, SEED.student1, "withdrawn")],
  ])("%s → not_allowed, 아무것도 보내지 않는다", async (_n, callerId, setup) => {
    await inWorld(async ({ tx, send }) => {
      await setup(tx);
      await insertNotification(tx, SEED.student2, "schedule_set", {});
      const expo = expoDouble();
      expect(await send(callerId, expo)).toEqual({ ok: false, error: "not_allowed" });
      expect(expo.calls).toEqual([]);
      expect(await pushedIds(tx)).toEqual([]);
    });
  });
});
