// 인수 테스트: 이슈 #85 푸시 알림 — 완료 조건 1~5(기기 토큰 등록·해제 서버 함수, push_tokens·notification_pushes 권한)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 팀장 결정 2026-12-11 #85 (3)(4), docs/erd.md 8장 "기기 토큰 등록·해제"·notification_pushes, tech-stack 3.6, PRD NOTI-01, NOTI-02
// 함수 계약은 85-fixture.ts 머리말에 있다. 사람은 seed(학생1·2, 트레이너 11~16, 운영자 99)를 쓴다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, asUser, queryAs } from "../helpers/db.ts";
import { attempt, describeRlsMatrix } from "../helpers/rls-matrix.ts";
import { NEW_USER_ID } from "../helpers/seed-ids.ts";
import {
  SEED,
  TOKEN,
  createBundle85Db,
  expoToken,
  inTx,
  insertNotification,
  loadRegisterPushToken,
  loadUnregisterPushToken,
  postgresJsRunner,
  savepointDb,
  setStatus,
  tokenRows,
} from "./85-fixture.ts";
import type { PushResult } from "./85-fixture.ts";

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
  register: (callerId: string | null, body: unknown) => Promise<PushResult>;
  unregister: (callerId: string | null, body: unknown) => Promise<PushResult>;
};

async function inWorld<T>(fn: (ctx: Ctx) => Promise<T>, driver: Driver = "pglite"): Promise<T> {
  const registerPushToken = await loadRegisterPushToken();
  const unregisterPushToken = await loadUnregisterPushToken();
  return inTx(db, async (tx) => {
    const pushDb = savepointDb(tx, driver === "postgres.js" ? postgresJsRunner(tx) : undefined);
    return fn({
      tx,
      register: (callerId, body) => registerPushToken({ db: pushDb }, { callerId, body }),
      unregister: (callerId, body) => unregisterPushToken({ db: pushDb }, { callerId, body }),
    });
  });
}

const rowsOf = (rows: { user_id: string; token: string; platform: string }[], token: string) =>
  rows.filter((r) => r.token === token);

// ===========================================================================
// 완료 조건 1: 등록
// ===========================================================================

describe("#85 완료 조건 1 register-push-token 등록 — NOTI-01", () => {
  it.each<Driver>(["pglite", "postgres.js"])(
    "active 사용자가 새 토큰을 등록하면 자기 줄 하나가 생긴다 (%s)",
    async (driver) => {
      await inWorld(async ({ tx, register }) => {
        const token = expoToken("new-1");
        const result = await register(SEED.student1, { token, platform: "ios" });
        expect(result).toMatchObject({ ok: true });
        expect(rowsOf(await tokenRows(tx), token)).toEqual([
          { user_id: SEED.student1, token, platform: "ios" },
        ]);
      }, driver);
    },
  );

  it("ExpoPushToken[…] 형식도 받는다", async () => {
    await inWorld(async ({ tx, register }) => {
      const token = "ExpoPushToken[qa85-alt-form]";
      expect(await register(SEED.trainerApproved, { token, platform: "android" })).toMatchObject({
        ok: true,
      });
      expect(rowsOf(await tokenRows(tx), token)).toHaveLength(1);
    });
  });

  it("같은 사람이 같은 토큰을 다시 등록하면 줄이 늘지 않고 플랫폼만 바뀐다", async () => {
    await inWorld(async ({ tx, register }) => {
      const before = (await tokenRows(tx)).length;
      expect(
        await register(SEED.student2, { token: TOKEN.S2_IOS, platform: "android" }),
      ).toMatchObject({ ok: true });
      const after = await tokenRows(tx);
      expect(after).toHaveLength(before);
      expect(rowsOf(after, TOKEN.S2_IOS)).toEqual([
        { user_id: SEED.student2, token: TOKEN.S2_IOS, platform: "android" },
      ]);
    });
  });

  it("같은 사람이 같은 토큰을 같은 값으로 다시 등록해도 줄은 하나", async () => {
    await inWorld(async ({ tx, register }) => {
      const token = expoToken("twice");
      await register(SEED.student1, { token, platform: "ios" });
      expect(await register(SEED.student1, { token, platform: "ios" })).toMatchObject({ ok: true });
      expect(rowsOf(await tokenRows(tx), token)).toHaveLength(1);
    });
  });

  it("다른 토큰을 더 등록하면 그 사람의 줄이 둘이 된다(기기 여러 대)", async () => {
    await inWorld(async ({ tx, register }) => {
      await register(SEED.trainerApproved, { token: expoToken("t11-second"), platform: "android" });
      const mine = (await tokenRows(tx)).filter((r) => r.user_id === SEED.trainerApproved);
      expect(mine.map((r) => r.token).sort()).toEqual([TOKEN.T11, expoToken("t11-second")].sort());
    });
  });
});

// ===========================================================================
// 완료 조건 2: 다른 사람의 줄에 있던 토큰
// ===========================================================================

describe("#85 완료 조건 2 다른 사용자의 토큰을 등록하면 부른 사람으로 옮긴다 — NOTI-01", () => {
  it.each<Driver>(["pglite", "postgres.js"])(
    "학생2의 토큰을 트레이너가 등록하면 그 줄은 트레이너 것이 되고 학생2의 그 줄은 없다 (%s)",
    async (driver) => {
      await inWorld(async ({ tx, register }) => {
        const before = (await tokenRows(tx)).length;
        const result = await register(SEED.trainerApproved, {
          token: TOKEN.S2_IOS,
          platform: "android",
        });
        expect(result).toMatchObject({ ok: true });
        const after = await tokenRows(tx);
        expect(after).toHaveLength(before);
        expect(rowsOf(after, TOKEN.S2_IOS)).toEqual([
          { user_id: SEED.trainerApproved, token: TOKEN.S2_IOS, platform: "android" },
        ]);
        // 학생2의 다른 기기 줄은 그대로
        expect(rowsOf(after, TOKEN.S2_ANDROID)).toEqual([
          { user_id: SEED.student2, token: TOKEN.S2_ANDROID, platform: "android" },
        ]);
      }, driver);
    },
  );
});

// ===========================================================================
// 완료 조건 3: 거절
// ===========================================================================

describe("#85 완료 조건 3 register-push-token 거절과 아무것도 바뀌지 않음 — NOTI-01", () => {
  it("로그인하지 않았으면 unauthenticated", async () => {
    await inWorld(async ({ tx, register }) => {
      const before = await tokenRows(tx);
      expect(await register(null, { token: expoToken("anon"), platform: "ios" })).toEqual({
        ok: false,
        error: "unauthenticated",
      });
      expect(await tokenRows(tx)).toEqual(before);
    });
  });

  it("users 행이 없는 사람은 not_allowed", async () => {
    await inWorld(async ({ tx, register }) => {
      const before = await tokenRows(tx);
      expect(await register(NEW_USER_ID, { token: expoToken("nouser"), platform: "ios" })).toEqual({
        ok: false,
        error: "not_allowed",
      });
      expect(await tokenRows(tx)).toEqual(before);
    });
  });

  it("탈퇴한 사람은 not_allowed (자기 토큰을 다시 등록해도)", async () => {
    await inWorld(async ({ tx, register }) => {
      await setStatus(tx, SEED.student2, "withdrawn");
      const before = await tokenRows(tx);
      expect(await register(SEED.student2, { token: expoToken("wd"), platform: "ios" })).toEqual({
        ok: false,
        error: "not_allowed",
      });
      expect(await register(SEED.student2, { token: TOKEN.S2_IOS, platform: "android" })).toEqual({
        ok: false,
        error: "not_allowed",
      });
      expect(await tokenRows(tx)).toEqual(before);
    });
  });

  const long = `ExponentPushToken[${"a".repeat(200)}]`;
  it.each<[string, unknown]>([
    ["본문이 객체가 아님", "ExponentPushToken[x]"],
    ["본문 없음", null],
    ["token 없음", { platform: "ios" }],
    ["token이 문자열이 아님", { token: 123, platform: "ios" }],
    ["Expo 형식이 아님(FCM 토큰 모양)", { token: "fcm:abcdef", platform: "android" }],
    ["Expo 형식이 아님(접두어만)", { token: "ExponentPushToken", platform: "ios" }],
    ["Expo 형식이 아님(빈 괄호)", { token: "ExponentPushToken[]", platform: "ios" }],
    ["Expo 형식이 아님(닫는 괄호 없음)", { token: "ExponentPushToken[abc", platform: "ios" }],
    ["빈 문자열", { token: "", platform: "ios" }],
    ["200자 넘음", { token: long, platform: "ios" }],
    ["platform 없음", { token: expoToken("np") }],
    ["platform이 ios·android가 아님(web)", { token: expoToken("web"), platform: "web" }],
    ["platform 대문자", { token: expoToken("up"), platform: "IOS" }],
  ])("%s → invalid_request, 바뀌는 것 없음", async (_name, body) => {
    await inWorld(async ({ tx, register }) => {
      const before = await tokenRows(tx);
      expect(await register(SEED.student1, body)).toEqual({ ok: false, error: "invalid_request" });
      expect(await tokenRows(tx)).toEqual(before);
    });
  });

  it("200자 정확히인 Expo 형식 토큰은 받는다(경계)", async () => {
    await inWorld(async ({ tx, register }) => {
      const prefix = "ExponentPushToken[";
      const token = `${prefix}${"b".repeat(200 - prefix.length - 1)}]`;
      expect(token).toHaveLength(200);
      expect(await register(SEED.student1, { token, platform: "ios" })).toMatchObject({ ok: true });
      expect(rowsOf(await tokenRows(tx), token)).toHaveLength(1);
    });
  });

  it("형식이 틀리면 다른 사람의 같은 줄도 옮기지 않는다", async () => {
    await inWorld(async ({ tx, register }) => {
      const before = await tokenRows(tx);
      // seed 토큰은 Expo 형식이 아니다
      expect(await register(SEED.student2, { token: TOKEN.S1_SEED, platform: "ios" })).toEqual({
        ok: false,
        error: "invalid_request",
      });
      expect(await tokenRows(tx)).toEqual(before);
    });
  });
});

// ===========================================================================
// 완료 조건 4: 해제
// ===========================================================================

describe("#85 완료 조건 4 unregister-push-token은 자기 토큰 줄만 지운다 — NOTI-01", () => {
  it.each<Driver>(["pglite", "postgres.js"])(
    "자기 토큰이면 그 줄만 지운다 (%s)",
    async (driver) => {
      await inWorld(async ({ tx, unregister }) => {
        const before = await tokenRows(tx);
        const result = await unregister(SEED.student2, { token: TOKEN.S2_IOS });
        expect(result).toMatchObject({ ok: true });
        expect(await tokenRows(tx)).toEqual(before.filter((r) => r.token !== TOKEN.S2_IOS));
      }, driver);
    },
  );

  it("다른 사람의 토큰이면 아무 줄도 지우지 않는다", async () => {
    await inWorld(async ({ tx, unregister }) => {
      const before = await tokenRows(tx);
      await unregister(SEED.trainerApproved, { token: TOKEN.S2_IOS });
      expect(await tokenRows(tx)).toEqual(before);
    });
  });

  it("없는 토큰이면 아무것도 바뀌지 않는다", async () => {
    await inWorld(async ({ tx, unregister }) => {
      const before = await tokenRows(tx);
      await unregister(SEED.student2, { token: expoToken("never") });
      expect(await tokenRows(tx)).toEqual(before);
    });
  });

  it("로그인하지 않았으면 unauthenticated, 바뀌는 것 없음", async () => {
    await inWorld(async ({ tx, unregister }) => {
      const before = await tokenRows(tx);
      expect(await unregister(null, { token: TOKEN.S2_IOS })).toEqual({
        ok: false,
        error: "unauthenticated",
      });
      expect(await tokenRows(tx)).toEqual(before);
    });
  });

  it.each<[string, unknown]>([
    ["본문이 객체가 아님", TOKEN.S2_IOS],
    ["token 없음", {}],
    ["token이 문자열이 아님", { token: 1 }],
  ])("%s → invalid_request, 바뀌는 것 없음", async (_n, body) => {
    await inWorld(async ({ tx, unregister }) => {
      const before = await tokenRows(tx);
      expect(await unregister(SEED.student2, body)).toEqual({
        ok: false,
        error: "invalid_request",
      });
      expect(await tokenRows(tx)).toEqual(before);
    });
  });
});

// ===========================================================================
// 완료 조건 5: 권한
// ===========================================================================

const ACTORS = {
  anon,
  학생1: asUser(SEED.student1),
  학생2: asUser(SEED.student2),
  트레이너11: asUser(SEED.trainerApproved),
  운영자: asUser(SEED.admin),
};

/** 학생2에게 서버가 만든 알림 하나와 그 푸시 표시(준비 작업, 서버 권한) */
const N_PUSHED = "00000000-0000-4000-8085-000000000901";
const pushedSetup = async (tx: Transaction) => {
  await tx.exec("set local role service_role");
  await tx.query(
    `insert into public.notifications (id, user_id, type, payload) values ($1, $2, 'schedule_set', '{}')`,
    [N_PUSHED, SEED.student2],
  );
  await tx.query(`insert into public.notification_pushes (notification_id) values ($1)`, [
    N_PUSHED,
  ]);
  await tx.exec("reset role");
};
const S2_IOS_ID_SQL = `(select id from public.push_tokens where token = '${TOKEN.S2_IOS}')`;

describeRlsMatrix(
  {
    title: "#85 완료 조건 5 push_tokens·notification_pushes 권한 — NOTI-01, NOTI-02",
    actors: ACTORS,
    cases: {
      "push_tokens:학생2 ios": {
        select: {
          sql: `select 1 from public.push_tokens where token = $1`,
          params: [TOKEN.S2_IOS],
        },
        insert: {
          sql: `insert into public.push_tokens (user_id, token, platform) values ($1, 'ExponentPushToken[qa85-client]', 'ios')`,
          params: [SEED.student2],
        },
        update: {
          sql: `update public.push_tokens set platform = 'android' where id = ${S2_IOS_ID_SQL}`,
        },
        delete: { sql: `delete from public.push_tokens where id = ${S2_IOS_ID_SQL}` },
      },
      "push_tokens:남의 줄로 옮기기": {
        update: {
          sql: `update public.push_tokens set user_id = $1 where token = $2`,
          params: [SEED.student1, TOKEN.S2_IOS],
        },
      },
      notification_pushes: {
        select: {
          sql: `select 1 from public.notification_pushes where notification_id = $1`,
          params: [N_PUSHED],
          setup: pushedSetup,
        },
        insert: {
          sql: `insert into public.notification_pushes (notification_id) values ($1)`,
          params: [N_PUSHED],
          setup: async (tx) => {
            await tx.exec("set local role service_role");
            await tx.query(
              `insert into public.notifications (id, user_id, type, payload) values ($1, $2, 'schedule_set', '{}')`,
              [N_PUSHED, SEED.student2],
            );
            await tx.exec("reset role");
          },
        },
        update: {
          sql: `update public.notification_pushes set notification_id = notification_id where notification_id = $1`,
          params: [N_PUSHED],
          setup: pushedSetup,
        },
        delete: {
          sql: `delete from public.notification_pushes where notification_id = $1`,
          params: [N_PUSHED],
          setup: pushedSetup,
        },
      },
    },
    rows: [
      // 역할        테이블                       select   insert   update   delete
      ["학생2", "push_tokens:학생2 ios", "allow", "deny", "deny", "deny"],
      ["학생1", "push_tokens:학생2 ios", "deny", "deny", "deny", "deny"],
      ["트레이너11", "push_tokens:학생2 ios", "deny", "deny", "deny", "deny"],
      ["운영자", "push_tokens:학생2 ios", "deny", "deny", "deny", "deny"],
      ["anon", "push_tokens:학생2 ios", "deny", "deny", "deny", "deny"],
      ["학생1", "push_tokens:남의 줄로 옮기기", "-", "-", "deny", "-"],
      ["학생2", "push_tokens:남의 줄로 옮기기", "-", "-", "deny", "-"],

      ["학생2", "notification_pushes", "deny", "deny", "deny", "deny"],
      ["학생1", "notification_pushes", "deny", "deny", "deny", "deny"],
      ["트레이너11", "notification_pushes", "deny", "deny", "deny", "deny"],
      ["운영자", "notification_pushes", "deny", "deny", "deny", "deny"],
      ["anon", "notification_pushes", "deny", "deny", "deny", "deny"],
    ],
  },
  { db: () => db },
);

describe("#85 완료 조건 5 notification_pushes 모양 — NOTI-02", () => {
  it("RLS가 켜져 있고 정책이 하나도 없다(서버만 쓰고 읽는다)", async () => {
    const r = await db.query<{ rls: boolean; policies: number }>(`
      select c.relrowsecurity as rls,
        (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = 'notification_pushes') as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'notification_pushes'`);
    expect(r.rows).toEqual([{ rls: true, policies: 0 }]);
  });

  it("notification_id가 PK이고 notifications를 가리킨다(알림당 한 줄)", async () => {
    await inTx(db, async (tx) => {
      const id = await insertNotification(tx, SEED.student2, "schedule_set", {});
      await tx.query(`insert into public.notification_pushes (notification_id) values ($1)`, [id]);
      await tx.exec("savepoint dup");
      await expect(
        tx.query(`insert into public.notification_pushes (notification_id) values ($1)`, [id]),
      ).rejects.toThrow();
      await tx.exec("rollback to savepoint dup");
      await expect(
        tx.query(`insert into public.notification_pushes (notification_id) values ($1)`, [
          "00000000-0000-4000-8085-00000000dead",
        ]),
      ).rejects.toThrow();
    });
  });

  it("학생2는 자기 알림이 처리됐는지 알 수 없다(본인 알림이어도 표시 줄을 못 읽는다)", async () => {
    expect(
      await attempt(db, asUser(SEED.student2), "select", {
        sql: `select 1 from public.notification_pushes where notification_id = $1`,
        params: [N_PUSHED],
        setup: pushedSetup,
      }),
    ).toBe("deny");
  });

  it("학생2는 자기 토큰 줄만 읽는다(seed의 남의 토큰은 안 보인다)", async () => {
    const r = await queryAs<{ token: string }>(
      db,
      asUser(SEED.student2),
      `select token from public.push_tokens order by token`,
    );
    expect(r.rows.map((x) => x.token)).toEqual([TOKEN.S2_ANDROID, TOKEN.S2_IOS].sort());
  });
});
