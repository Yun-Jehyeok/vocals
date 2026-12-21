// 인수 테스트: 이슈 #149 출결 미체크 알림 — 서버 함수 scheduled-pushes(대상 고르기·알림 행·보내기·부른 쪽 확인)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #149 완료 조건 "대상 고르기와 알림 행"·"보내기"·"부른 쪽 확인", docs/decisions.md 2026-12-21 #149 (1)~(4),
//   docs/erd.md 8장 `attendance_unchecked`·"푸시 보내기"·"예약 보내기", docs/tech-stack.md 3.6, PRD ATT-04, ATT-03, NOTI-01, NOTI-02
// 함수 계약과 준비 데이터는 149-fixture.ts 머리말, Expo 대역은 85-fixture.ts 머리말에 있다.
//
// 시각: 함수의 "지금"은 DB now()다. 테스트는 한 트랜잭션(inTx) 안에서 회차를 now() 기준으로 만들고 같은 트랜잭션에서 함수를 부르므로
//   now()가 같다. 그래서 경계(정확히 1시간·정확히 25시간)를 그대로 본다.
// 동시 호출(DB 고유 제약): PGlite는 연결이 하나라 트랜잭션이 차례로 돈다. 커밋하는 연결로 두 번 동시에 불러 "한 줄"을 보고,
//   고유 인덱스 자체는 같은 회차의 두 번째 행 insert가 거부되는지로 본다. 실 PostgreSQL 두 연결 경합은 판정 때 따로 확인한다.
// 개발 전에는 scheduled-pushes/core.ts가 없어 대부분 실패한다. 정상이다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { service } from "../helpers/db.ts";
import { attemptWrite } from "../helpers/rls-matrix.ts";
import {
  AUTH,
  BODY,
  CRON_SECRET,
  ENV,
  EXPO_ACCESS_TOKEN,
  EXPO_PUSH_URL,
  SEED,
  TITLE,
  TOKEN,
  TTOKEN,
  TYPE,
  allNicknames,
  committingDb,
  createBundle149Db,
  expoDouble,
  inTx,
  insertNotification,
  insertSession,
  loadScheduledPushes,
  postgresJsRunner,
  pushedIds,
  savepointDb,
  setStatus,
  tokenRows,
  unchecked,
  uncheckedSessions,
  uuid149,
} from "./149-fixture.ts";
import type { ExpoDouble, KindName, ScheduledResult } from "./149-fixture.ts";

let db: PGlite;
beforeAll(async () => {
  db = await createBundle149Db();
});
afterAll(async () => {
  await db?.close();
});

type Driver = "pglite" | "postgres.js";
type Env = { CRON_SECRET?: string; EXPO_ACCESS_TOKEN?: string };
type Ctx = {
  tx: Transaction;
  run: (o?: {
    expo?: ExpoDouble;
    env?: Env;
    authorization?: string | null;
  }) => Promise<ScheduledResult>;
};

async function inWorld<T>(fn: (ctx: Ctx) => Promise<T>, driver: Driver = "pglite"): Promise<T> {
  const scheduledPushes = await loadScheduledPushes();
  return inTx(db, async (tx) => {
    const pushDb = savepointDb(tx, driver === "postgres.js" ? postgresJsRunner(tx) : undefined);
    return fn({
      tx,
      run: (o = {}) =>
        scheduledPushes(
          { db: pushDb, env: o.env ?? ENV, fetch: (o.expo ?? expoDouble()).fetch },
          { authorization: o.authorization === undefined ? AUTH : o.authorization },
        ),
    });
  });
}

const sid = (n: number) => uuid149(n);
const session = (tx: Transaction, n: number, kind: KindName, endsAgo: string, more = {}) =>
  insertSession(tx, { id: sid(n), kind, endsAgo, ...more });

// ===========================================================================
// 준비 확인
// ===========================================================================

describe("#149 준비 확인 — ATT-04", () => {
  it("ATT-04 seed의 회차는 모두 창(ends_at+1시간 ~ +25시간) 밖이다", async () => {
    const r = await inTx(db, (tx) =>
      tx.query(
        `select id from public.lesson_sessions
          where ends_at + interval '1 hour' <= now() and now() < ends_at + interval '25 hours'`,
      ),
    );
    expect(r.rows).toEqual([]);
  });

  it("ATT-04 준비 데이터의 회차는 트리거를 지난다(대상이 아닌 끝난 회차 하나)", async () => {
    await inTx(db, async (tx) => {
      await session(tx, 1, "T13_GROUP", "3 hours", { attendances: ["present", "present"] });
      const r = await tx.query(`select 1 from public.session_attendees where session_id = $1`, [
        sid(1),
      ]);
      expect(r.rows).toHaveLength(2);
    });
  });
});

// ===========================================================================
// 대상 고르기와 알림 행
// ===========================================================================

describe("#149 미체크 회차마다 트레이너에게 attendance_unchecked 한 줄 — ATT-04", () => {
  it.each<Driver>(["pglite", "postgres.js"])(
    "ATT-04 종료 2시간 뒤 미체크 1:1 회차 → 그 트레이너(T12)에게 type attendance_unchecked, payload { session_id } 한 줄 (%s)",
    async (driver) => {
      await inWorld(async ({ tx, run }) => {
        await session(tx, 11, "T12_PRIVATE", "2 hours");
        expect(await run()).toEqual({ ok: true });
        const rows = await unchecked(tx);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          user_id: SEED.trainerUnlisted,
          type: TYPE,
          payload: { session_id: sid(11) },
          read_at: null,
        });
      }, driver);
    },
  );

  it("ATT-04 payload에는 session_id 하나만 있다", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 12, "T13_GROUP", "90 minutes");
      await run();
      const rows = await unchecked(tx);
      expect(rows.map((r) => r.payload)).toEqual([{ session_id: sid(12) }]);
    });
  });

  it("ATT-04 회차가 여럿이면 회차마다 한 줄씩, 각 회차의 트레이너에게", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 21, "T12_PRIVATE", "2 hours");
      await session(tx, 22, "T13_GROUP", "5 hours");
      await session(tx, 23, "T12_PRIVATE", "20 hours");
      await run();
      const rows = await unchecked(tx);
      const bySession = Object.fromEntries(
        rows.map((r) => [(r.payload as { session_id: string }).session_id, r.user_id]),
      );
      expect(bySession).toEqual({
        [sid(21)]: SEED.trainerUnlisted,
        [sid(22)]: SEED.trainerPilot,
        [sid(23)]: SEED.trainerUnlisted,
      });
    });
  });
});

describe("#149 종료 1시간·25시간 경계 — ATT-04", () => {
  it.each<[string, string, boolean]>([
    ["종료 59분 뒤 → 만들지 않는다", "59 minutes", false],
    ["종료 59분 59초 뒤 → 만들지 않는다", "59 minutes 59 seconds", false],
    ["종료 정확히 1시간 뒤 → 만든다", "1 hour", true],
    ["종료 1시간 1분 뒤 → 만든다", "61 minutes", true],
    ["종료 24시간 59분 뒤 → 만든다", "24 hours 59 minutes", true],
    ["종료 정확히 25시간 뒤 → 만들지 않는다", "25 hours", false],
    ["종료 25시간 1분 뒤 → 만들지 않는다", "25 hours 1 minute", false],
    ["종료 3일 뒤(예약 작업을 처음 켰을 때의 오래된 회차) → 만들지 않는다", "3 days", false],
    ["아직 끝나지 않은 회차(종료 30분 전) → 만들지 않는다", "-30 minutes", false],
  ])("ATT-04 %s", async (_n, endsAgo, made) => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 31, "T12_PRIVATE", endsAgo);
      expect(await run()).toEqual({ ok: true });
      expect(await uncheckedSessions(tx)).toEqual(made ? [sid(31)] : []);
    });
  });

  it("ATT-04 59분 뒤에 부른 뒤 1시간이 지나 다시 부르면 그때 만든다(앞 호출이 막지 않는다)", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 32, "T12_PRIVATE", "59 minutes");
      await run();
      expect(await uncheckedSessions(tx)).toEqual([]);
      // 같은 트랜잭션에서 시각을 옮길 수 없어 회차를 1분 앞당긴다(= 1분 뒤 다시 부름)
      await tx.query(
        `update public.lesson_sessions set starts_at = starts_at - interval '1 minute',
                ends_at = ends_at - interval '1 minute' where id = $1`,
        [sid(32)],
      );
      await run();
      expect(await uncheckedSessions(tx)).toEqual([sid(32)]);
    });
  });
});

describe("#149 체크가 끝났거나 기록할 수 없는 회차는 만들지 않는다 — ATT-04, ATT-03", () => {
  it.each<[string, KindName, ("none" | "present" | "absent" | "makeup" | "pre_canceled")[]]>([
    ["1:1 출석", "T12_PRIVATE", ["present"]],
    ["1:1 결석", "T12_PRIVATE", ["absent"]],
    ["1:1 보강", "T12_PRIVATE", ["makeup"]],
    ["1:1 사전 취소만 남음", "T12_PRIVATE", ["pre_canceled"]],
    ["그룹 모두 체크(출석·사전 취소)", "T13_GROUP", ["present", "pre_canceled"]],
    ["그룹 모두 체크(결석·출석)", "T13_GROUP", ["absent", "present"]],
  ])("ATT-04 %s → 만들지 않는다", async (_n, kind, attendances) => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 41, kind, "2 hours", { attendances });
      expect(await run()).toEqual({ ok: true });
      expect(await unchecked(tx)).toEqual([]);
    });
  });

  it("ATT-04 취소된(canceled) 회차는 미체크 행이 있어도 만들지 않는다", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 42, "T12_PRIVATE", "2 hours", { status: "canceled" });
      await run();
      expect(await unchecked(tx)).toEqual([]);
    });
  });

  it("ATT-03 미체크 행이 모두 끝난(ended) 수강권의 행인 회차는 만들지 않는다", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 43, "T12_ENDED", "2 hours");
      await run();
      expect(await unchecked(tx)).toEqual([]);
    });
  });

  it("ATT-03 그룹에서 미체크 학생의 수강권만 끝났으면(다른 학생은 체크) 만들지 않는다", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 44, "T13_GROUP", "2 hours", { attendances: ["present", "none"] });
      await tx.query(
        `update public.tickets set status = 'ended', end_reason = 'expired' where id = $1`,
        ["00000000-0000-4000-8002-000000000047"],
      );
      await run();
      expect(await unchecked(tx)).toEqual([]);
    });
  });

  it("ATT-04 그룹에서 한 명만 미체크(다른 한 명은 출석)여도 만든다", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 45, "T13_GROUP", "2 hours", { attendances: ["present", "none"] });
      await run();
      expect(await uncheckedSessions(tx)).toEqual([sid(45)]);
    });
  });
});

describe("#149 그룹 레슨도 회차에 한 줄, 같은 회차는 다시 만들지 않는다 — ATT-04", () => {
  it("ATT-04 그룹 회차에 미체크 학생 둘 → 알림 행은 하나(트레이너 T13에게)", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 51, "T13_GROUP", "2 hours");
      await run();
      const rows = await unchecked(tx);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.user_id).toBe(SEED.trainerPilot);
    });
  });

  it("ATT-04 같은 회차로 세 번 불러도 한 줄이고, 그사이 읽어도(read_at) 다시 만들지 않는다", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 52, "T13_GROUP", "2 hours");
      expect(await run()).toEqual({ ok: true });
      expect(await run()).toEqual({ ok: true });
      await tx.query(
        `update public.notifications set read_at = now() where type = 'attendance_unchecked'`,
      );
      expect(await run()).toEqual({ ok: true });
      expect(await uncheckedSessions(tx)).toEqual([sid(52)]);
    });
  });

  it("ATT-04 같은 회차의 알림이 이미 있으면(앞선 호출이 만든 것) 함수는 실패하지 않고 줄을 더하지 않는다", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 53, "T12_PRIVATE", "2 hours");
      await insertNotification(tx, SEED.trainerUnlisted, TYPE, { session_id: sid(53) }, "1 day");
      expect(await run()).toEqual({ ok: true });
      expect(await uncheckedSessions(tx)).toEqual([sid(53)]);
    });
  });

  it("ATT-04 동시에 두 번 불러도(커밋하는 연결) 그 회차의 attendance_unchecked는 하나, 트레이너 기기마다 한 번", async () => {
    const own = await createBundle149Db();
    try {
      const scheduledPushes = await loadScheduledPushes();
      await own.transaction(async (tx) => {
        await tx.exec("set local role service_role");
        await insertSession(tx, { id: sid(54), kind: "T13_GROUP", endsAgo: "2 hours" });
      });
      const expo = expoDouble();
      const results = await Promise.all(
        [0, 1].map(() =>
          scheduledPushes(
            { db: committingDb(own), env: ENV, fetch: expo.fetch },
            { authorization: AUTH },
          ),
        ),
      );
      for (const r of results) expect(r).toEqual({ ok: true });
      expect(await uncheckedSessions(own)).toEqual([sid(54)]);
      expect(expo.to(TTOKEN.T13_IOS)).toHaveLength(1);
      expect(expo.to(TTOKEN.T13_ANDROID)).toHaveLength(1);
    } finally {
      await own.close();
    }
  });
});

describe("#149 같은 회차의 attendance_unchecked 두 줄을 DB가 막는다(고유 인덱스) — ATT-04", () => {
  const first = async (tx: Transaction) => {
    await tx.exec("set local role service_role");
    await insertSession(tx, { id: sid(61), kind: "T12_PRIVATE", endsAgo: "2 hours" });
    await insertSession(tx, { id: sid(62), kind: "T12_PRIVATE", endsAgo: "3 hours" });
    await tx.query(
      `insert into public.notifications (user_id, type, payload) values ($1, 'attendance_unchecked', $2::jsonb)`,
      [SEED.trainerUnlisted, JSON.stringify({ session_id: sid(61) })],
    );
    await tx.exec("reset role");
  };
  const insertSql = (sessionId: string, type = TYPE) => ({
    sql: `insert into public.notifications (user_id, type, payload) values ($1, $2, $3::jsonb)`,
    params: [SEED.trainerUnlisted, type, JSON.stringify({ session_id: sessionId })],
    setup: first,
  });

  it("ATT-04 같은 session_id의 attendance_unchecked 두 번째 줄 → 거부", async () => {
    expect(await attemptWrite(db, service, insertSql(sid(61)))).toBe("reject");
  });
  it("ATT-04 받는 사람이 달라도 같은 회차면 거부", async () => {
    expect(
      await attemptWrite(db, service, {
        ...insertSql(sid(61)),
        params: [SEED.trainerPilot, TYPE, JSON.stringify({ session_id: sid(61) })],
      }),
    ).toBe("reject");
  });
  it("ATT-04 다른 회차의 attendance_unchecked → 허용(짝)", async () => {
    expect(await attemptWrite(db, service, insertSql(sid(62)))).toBe("allow");
  });
  it("NOTI-02 다른 type은 같은 payload여도 막지 않는다(부분 인덱스)", async () => {
    expect(await attemptWrite(db, service, insertSql(sid(61), "schedule_set"))).toBe("allow");
  });
});

describe("#149 받는 사람: 탈퇴한 트레이너는 빼고 정지 트레이너는 받는다, 다른 사람에게는 생기지 않는다 — ATT-04, NOTI-02", () => {
  it("ATT-04 트레이너가 탈퇴(users.status = withdrawn)했으면 만들지 않는다", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 71, "T12_PRIVATE", "2 hours");
      await setStatus(tx, SEED.trainerUnlisted, "withdrawn");
      expect(await run()).toEqual({ ok: true });
      expect(await unchecked(tx)).toEqual([]);
    });
  });

  it("ATT-04 승인 상태가 정지(suspended)인 트레이너(T16)에게는 만든다", async () => {
    await inWorld(async ({ tx, run }) => {
      const st = await tx.query<{ approval_status: string; status: string }>(
        `select tp.approval_status::text, u.status::text from public.trainer_profiles tp
           join public.users u on u.id = tp.user_id where tp.user_id = $1`,
        [SEED.trainerSuspended],
      );
      expect(st.rows[0]).toEqual({ approval_status: "suspended", status: "active" });
      await session(tx, 72, "T16_PRIVATE", "2 hours");
      await run();
      const rows = await unchecked(tx);
      expect(rows.map((r) => r.user_id)).toEqual([SEED.trainerSuspended]);
    });
  });

  it("NOTI-02 학생·다른 트레이너·운영자에게는 attendance_unchecked가 생기지 않는다(다른 종류의 알림도 새로 생기지 않는다)", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 73, "T13_GROUP", "2 hours");
      await session(tx, 74, "T12_PRIVATE", "2 hours");
      const before = await tx.query<{ n: number }>(
        `select count(*)::int as n from public.notifications where type <> 'attendance_unchecked'`,
      );
      await run();
      const rows = await unchecked(tx);
      expect(rows.map((r) => r.user_id).sort()).toEqual(
        [SEED.trainerPilot, SEED.trainerUnlisted].sort(),
      );
      for (const who of [SEED.student1, SEED.student2, SEED.trainerApproved, SEED.admin])
        expect(rows.map((r) => r.user_id)).not.toContain(who);
      const after = await tx.query<{ n: number }>(
        `select count(*)::int as n from public.notifications where type <> 'attendance_unchecked'`,
      );
      expect(after.rows[0]?.n).toBe(before.rows[0]?.n);
    });
  });
});

// ===========================================================================
// 보내기
// ===========================================================================

describe("#149 만든 알림을 공통 보내기 동작으로 보낸다 — ATT-04, NOTI-01", () => {
  it.each<Driver>(["pglite", "postgres.js"])(
    "ATT-04 T13 그룹 회차 → T13의 기기 둘로 한 번씩, 제목·본문은 고정 문구, data { notification_id, type, payload }, 표시 줄 (%s)",
    async (driver) => {
      await inWorld(async ({ tx, run }) => {
        await session(tx, 81, "T13_GROUP", "2 hours");
        const expo = expoDouble();
        expect(await run({ expo })).toEqual({ ok: true });
        const [row] = await unchecked(tx);
        if (!row) throw new Error("알림 행이 없다");
        const got = expo.deliveries();
        expect(got.map((x) => x.token).sort()).toEqual([TTOKEN.T13_ANDROID, TTOKEN.T13_IOS].sort());
        for (const x of got) {
          expect(x.title).toBe(TITLE);
          expect(x.body).toBe(BODY);
          expect(x.data).toEqual({
            notification_id: row.id,
            type: TYPE,
            payload: { session_id: sid(81) },
          });
        }
        expect(await pushedIds(tx)).toEqual([row.id]);
      }, driver);
    },
  );

  it("NOTI-01 Expo 요청: POST EXPO_PUSH_URL, Authorization Bearer EXPO_ACCESS_TOKEN, JSON", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 82, "T12_PRIVATE", "2 hours");
      const expo = expoDouble();
      await run({ expo });
      expect(expo.calls.length).toBeGreaterThan(0);
      for (const call of expo.calls) {
        expect(call.url).toBe(EXPO_PUSH_URL);
        expect(call.method).toBe("POST");
        expect(call.authorization).toBe(`Bearer ${EXPO_ACCESS_TOKEN}`);
        expect(call.contentType ?? "").toMatch(/application\/json/);
      }
      expect(expo.to(TTOKEN.T12)).toHaveLength(1);
    });
  });

  it("NOTI-02 푸시 글에 이름(트레이너·학생 닉네임)·회차 시각이 없다", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 83, "T13_GROUP", "2 hours");
      const expo = expoDouble();
      await run({ expo });
      const names = await allNicknames(tx);
      expect(expo.deliveries().length).toBeGreaterThan(0);
      for (const x of expo.deliveries()) {
        const text = `${x.title}\n${x.body}`;
        for (const name of names) expect(text).not.toContain(name);
        expect(text).not.toMatch(/\d{1,2}:\d{2}|\d+월|\d+일/);
      }
    });
  });

  it("ATT-04 다른 사람(학생)의 기기로는 가지 않는다", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 84, "T13_GROUP", "2 hours");
      const expo = expoDouble();
      await run({ expo });
      for (const t of [TOKEN.S2_IOS, TOKEN.S2_ANDROID, TOKEN.T11, TOKEN.S1_SEED, TTOKEN.T12])
        expect(expo.to(t)).toEqual([]);
    });
  });

  it("ATT-04 기기가 없는 트레이너에게도 알림 행과 표시 줄은 남는다(목록·다음 호출에서 다시 보내지 않음)", async () => {
    await inWorld(async ({ tx, run }) => {
      await tx.query(`delete from public.push_tokens where user_id = $1`, [SEED.trainerUnlisted]);
      await session(tx, 85, "T12_PRIVATE", "2 hours");
      const expo = expoDouble();
      expect(await run({ expo })).toEqual({ ok: true });
      const [row] = await unchecked(tx);
      expect(expo.deliveries()).toEqual([]);
      expect(await pushedIds(tx)).toEqual([row?.id]);
    });
  });

  it("ATT-04 다음 호출에서는 같은 알림을 다시 보내지 않는다", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 86, "T13_GROUP", "2 hours");
      await run();
      const again = expoDouble();
      await run({ expo: again });
      expect(again.deliveries()).toEqual([]);
    });
  });
});

describe("#149 같은 호출이 앱이 보내지 못한 최근 10분 알림도 보낸다 — NOTI-02", () => {
  it("NOTI-02 만든 지 3분, 표시 줄 없는 homework_created(학생2) → 학생2 기기 둘로 보내고 표시 줄을 남긴다", async () => {
    await inWorld(async ({ tx, run }) => {
      const id = await insertNotification(
        tx,
        SEED.student2,
        "homework_created",
        { homework_id: uuid149(901) },
        "3 minutes",
      );
      const expo = expoDouble();
      expect(await run({ expo })).toEqual({ ok: true });
      expect(
        expo
          .deliveries()
          .map((x) => x.token)
          .sort(),
      ).toEqual([TOKEN.S2_ANDROID, TOKEN.S2_IOS].sort());
      for (const x of expo.deliveries())
        expect(x.data).toEqual({
          notification_id: id,
          type: "homework_created",
          payload: { homework_id: uuid149(901) },
        });
      expect(await pushedIds(tx)).toEqual([id]);
    });
  });

  it("NOTI-02 attendance_unchecked와 빠진 알림을 한 호출에서 함께 보낸다", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 91, "T12_PRIVATE", "2 hours");
      const hw = await insertNotification(
        tx,
        SEED.student2,
        "schedule_set",
        {},
        "9 minutes 30 seconds",
      );
      const expo = expoDouble();
      await run({ expo });
      const [row] = await unchecked(tx);
      expect(await pushedIds(tx)).toEqual([hw, row?.id as string].sort());
      expect(expo.to(TTOKEN.T12)).toHaveLength(1);
      expect(expo.to(TOKEN.S2_IOS)).toHaveLength(1);
    });
  });

  it("NOTI-02 만든 지 10분 30초 지난 알림, 이미 표시 줄이 있는 알림은 보내지 않는다", async () => {
    await inWorld(async ({ tx, run }) => {
      const stale = await insertNotification(
        tx,
        SEED.student2,
        "schedule_set",
        {},
        "10 minutes 30 seconds",
      );
      const marked = await insertNotification(
        tx,
        SEED.student2,
        "schedule_changed",
        {},
        "1 minute",
      );
      await tx.query(`insert into public.notification_pushes (notification_id) values ($1)`, [
        marked,
      ]);
      const expo = expoDouble();
      expect(await run({ expo })).toEqual({ ok: true });
      expect(expo.deliveries()).toEqual([]);
      expect(await pushedIds(tx)).toEqual([marked]);
      expect(await pushedIds(tx)).not.toContain(stale);
    });
  });

  it("NOTI-02 준비 데이터의 오래된 알림(seed, 하루 전)은 보내지 않는다", async () => {
    await inWorld(async ({ tx, run }) => {
      const expo = expoDouble();
      expect(await run({ expo })).toEqual({ ok: true });
      expect(expo.calls).toEqual([]);
      expect(await pushedIds(tx)).toEqual([]);
    });
  });
});

describe("#149 EXPO_ACCESS_TOKEN이 없으면 행은 만들고 보내지 않는다 — NOTI-01", () => {
  it.each<[string, Env]>([
    ["키 없음", { CRON_SECRET }],
    ["빈 값", { CRON_SECRET, EXPO_ACCESS_TOKEN: "" }],
  ])("NOTI-01 %s → ok, 알림 행은 있고 Expo 호출·표시 줄은 없다", async (_n, env) => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 101, "T12_PRIVATE", "2 hours");
      const expo = expoDouble();
      expect(await run({ expo, env })).toEqual({ ok: true });
      expect(await uncheckedSessions(tx)).toEqual([sid(101)]);
      expect(expo.calls).toEqual([]);
      expect(await pushedIds(tx)).toEqual([]);
    });
  });

  it("NOTI-01 비밀값이 나중에 생기면 10분 안이면 다음 호출에서 보낸다(행은 하나 그대로)", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 102, "T12_PRIVATE", "2 hours");
      await run({ env: { CRON_SECRET } });
      const expo = expoDouble();
      await run({ expo });
      expect(expo.to(TTOKEN.T12)).toHaveLength(1);
      expect(await uncheckedSessions(tx)).toEqual([sid(102)]);
    });
  });
});

describe("#149 Expo 쪽 실패는 함수를 실패로 만들지 않는다 — NOTI-01", () => {
  it.each<["throw" | "http500"]>([["throw"], ["http500"]])(
    "NOTI-01 Expo %s → ok, 알림 행과 표시 줄이 남고 토큰 줄은 그대로",
    async (mode) => {
      await inWorld(async ({ tx, run }) => {
        await session(tx, 111, "T13_GROUP", "2 hours");
        const before = await tokenRows(tx);
        expect(await run({ expo: expoDouble({ mode }) })).toEqual({ ok: true });
        const [row] = await unchecked(tx);
        expect(row).toBeDefined();
        expect(await pushedIds(tx)).toEqual([row?.id]);
        expect(await tokenRows(tx)).toEqual(before);
      });
    },
  );

  it("NOTI-01 오류 티켓 DeviceNotRegistered → 그 토큰 줄만 지운다, 다른 오류는 둔다", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 112, "T13_GROUP", "2 hours");
      const before = await tokenRows(tx);
      const expo = expoDouble({ deadTokens: [TTOKEN.T13_IOS], errorTokens: [TTOKEN.T13_ANDROID] });
      expect(await run({ expo })).toEqual({ ok: true });
      expect(await tokenRows(tx)).toEqual(before.filter((r) => r.token !== TTOKEN.T13_IOS));
      expect(await uncheckedSessions(tx)).toEqual([sid(112)]);
    });
  });
});

// ===========================================================================
// 부른 쪽 확인
// ===========================================================================

describe("#149 CRON_SECRET이 없으면 not_configured, 아무것도 만들지 않는다 — ATT-04", () => {
  it.each<[string, Env, string | null]>([
    ["키 없음", { EXPO_ACCESS_TOKEN }, AUTH],
    ["빈 값", { CRON_SECRET: "", EXPO_ACCESS_TOKEN }, "Bearer "],
    ["키 없음, 헤더도 없음", { EXPO_ACCESS_TOKEN }, null],
  ])(
    "ATT-04 %s → not_configured, 알림 행·표시 줄·Expo 호출 없음",
    async (_n, env, authorization) => {
      await inWorld(async ({ tx, run }) => {
        await session(tx, 121, "T12_PRIVATE", "2 hours");
        const recent = await insertNotification(tx, SEED.student2, "schedule_set", {}, "1 minute");
        const expo = expoDouble();
        expect(await run({ expo, env, authorization })).toEqual({
          ok: false,
          error: "not_configured",
        });
        expect(await unchecked(tx)).toEqual([]);
        expect(await pushedIds(tx)).toEqual([]);
        expect(expo.calls).toEqual([]);
        expect(recent).toBeTruthy();
      });
    },
  );
});

describe("#149 Authorization이 없거나 틀리면 unauthorized, 아무것도 바꾸지 않는다 — ATT-04", () => {
  const JWT =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIwMDAwMDAwMC0wMDAwLTQwMDAtODAwMC0wMDAwMDAwMDAwMTEiLCJyb2xlIjoiYXV0aGVudGljYXRlZCJ9.qa149-signature";
  it.each<[string, string | null]>([
    ["헤더 없음", null],
    ["빈 값", ""],
    ["Bearer만", "Bearer "],
    ["틀린 비밀값", "Bearer qa149-wrong-secret"],
    ["로그인 사용자의 JWT", `Bearer ${JWT}`],
    ["Bearer 없이 비밀값만", CRON_SECRET],
    ["비밀값 뒤에 글자가 더 붙음", `${AUTH}x`],
    ["비밀값 앞부분만", `Bearer ${CRON_SECRET.slice(0, -1)}`],
    ["다른 방식(Basic)", `Basic ${CRON_SECRET}`],
  ])("ATT-04 %s → unauthorized", async (_n, authorization) => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 131, "T12_PRIVATE", "2 hours");
      await insertNotification(tx, SEED.student2, "schedule_set", {}, "1 minute");
      const before = await tokenRows(tx);
      const expo = expoDouble();
      expect(await run({ expo, authorization })).toEqual({ ok: false, error: "unauthorized" });
      expect(await unchecked(tx)).toEqual([]);
      expect(await pushedIds(tx)).toEqual([]);
      expect(expo.calls).toEqual([]);
      expect(await tokenRows(tx)).toEqual(before);
    });
  });

  it("ATT-04 맞는 비밀값(Bearer <CRON_SECRET>) → ok(짝)", async () => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 132, "T12_PRIVATE", "2 hours");
      expect(await run({ authorization: AUTH })).toEqual({ ok: true });
      expect(await uncheckedSessions(tx)).toEqual([sid(132)]);
    });
  });
});

describe("#149 응답과 로그에 알림 id·사용자 id·토큰·회차 id·비밀값이 없다 — NOTI-02", () => {
  async function capture<T>(
    fn: () => Promise<T>,
  ): Promise<{ result: T | undefined; logs: string }> {
    const lines: string[] = [];
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
        lines.push(
          args
            .map((a) =>
              a instanceof Error
                ? `${a.name} ${a.message} ${a.stack ?? ""}`
                : typeof a === "string"
                  ? a
                  : JSON.stringify(a),
            )
            .join(" "),
        );
      }),
    );
    let result: T | undefined;
    try {
      result = await fn();
    } catch (error) {
      lines.push(`(던짐) ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      for (const s of spies) s.mockRestore();
    }
    return { result, logs: lines.join("\n") };
  }

  const secretsOf = async (tx: Transaction) => {
    const ids = (await unchecked(tx)).map((r) => r.id);
    return [
      ...ids,
      sid(141),
      SEED.trainerPilot,
      SEED.student1,
      SEED.student2,
      TTOKEN.T13_IOS,
      TTOKEN.T13_ANDROID,
      CRON_SECRET,
      EXPO_ACCESS_TOKEN,
    ];
  };

  it.each<[string, () => ExpoDouble]>([
    ["성공", () => expoDouble()],
    ["Expo 던짐", () => expoDouble({ mode: "throw" })],
    ["Expo 500", () => expoDouble({ mode: "http500" })],
    ["DeviceNotRegistered", () => expoDouble({ deadTokens: [TTOKEN.T13_IOS] })],
  ])("NOTI-02 %s: 결과는 { ok: true }뿐이고 로그에 비밀 값이 없다", async (_n, make) => {
    await inWorld(async ({ tx, run }) => {
      await session(tx, 141, "T13_GROUP", "2 hours");
      const { result, logs } = await capture(() => run({ expo: make() }));
      expect(result).toEqual({ ok: true });
      for (const s of await secretsOf(tx)) expect(logs).not.toContain(s);
    });
  });

  it.each<[string, Env, string | null]>([
    ["unauthorized(틀린 비밀값)", ENV, "Bearer qa149-wrong-secret"],
    ["not_configured", { EXPO_ACCESS_TOKEN }, AUTH],
  ])(
    "NOTI-02 %s: 결과에 오류 코드 말고 없고, 로그에 받은 헤더·비밀값이 없다",
    async (_n, env, authorization) => {
      await inWorld(async ({ tx, run }) => {
        await session(tx, 141, "T13_GROUP", "2 hours");
        const { result, logs } = await capture(() => run({ env, authorization }));
        expect(Object.keys(result ?? {}).sort()).toEqual(["error", "ok"]);
        for (const s of [CRON_SECRET, "qa149-wrong-secret", sid(141), SEED.trainerPilot])
          expect(logs).not.toContain(s);
      });
    },
  );

  it("NOTI-02 DB 오류(내부 오류)여도 로그와 던진 오류에 비밀값·회차 id가 없다", async () => {
    const scheduledPushes = await loadScheduledPushes();
    const failing = {
      query: async () => {
        throw Object.assign(new Error("qa149 db down"), { code: "08006" });
      },
      transaction: async () => {
        throw Object.assign(new Error("qa149 db down"), { code: "08006" });
      },
    };
    const { result, logs } = await capture(() =>
      scheduledPushes(
        { db: failing, env: ENV, fetch: expoDouble().fetch },
        { authorization: AUTH },
      ),
    );
    if (result !== undefined) expect(result).toEqual({ ok: false, error: "internal" });
    for (const s of [CRON_SECRET, EXPO_ACCESS_TOKEN]) expect(logs).not.toContain(s);
  });
});
