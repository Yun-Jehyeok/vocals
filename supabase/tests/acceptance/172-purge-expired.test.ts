// 인수 테스트: 이슈 #172 탈퇴 계정 보관 기간 뒤 실제 삭제 배치 — 서버 함수 purge-expired (완료 조건 1~13, 데이터 변경)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #172 완료 조건 1~13·"데이터 변경", docs/erd.md 2장 "보관 기간 뒤 삭제 배치"·5장 "보관 기한"(문서 PR #173),
//   docs/tech-stack.md 3.2 "보관 기간 뒤 삭제 배치", PRD AUTH-07, AUTH-08, HW-14, NFR-04.
// 결정 D1~D6은 답이 없어 모두 추천 A로 썼다. D1(지우는 범위)·D6(삭제 뒤 재가입)은 PM 답 대기라 추천안 기준이다.
//   PM이 다르게 정하면 QA가 고친다.
// 함수 계약·준비 데이터·대역·해석은 172-fixture.ts 머리말에 있다.
// 판정 방법: #169와 같다(바깥 트랜잭션 + savepoint, 성공 경로 두 드라이버, 동시 호출은 커밋하는 연결 둘).
//   외부 호출(Mux·Storage·Auth 관리 API)은 테스트 안에서만 대역으로 바꾼다(tech-stack 3.2·3.3).
//   개발 전에는 core.ts와 purged_at 컬럼이 없어 모두 실패한다. 정상이다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { asUser } from "../helpers/db.ts";
import { attemptWrite } from "../helpers/rls-matrix.ts";
import {
  AUTH,
  BLOCK,
  BUCKET,
  CRON_SECRET,
  DM,
  ENV,
  IDENTITY_SA,
  INITIAL_FILES,
  KEY,
  MSG,
  MSG172,
  MUX_BASIC,
  NICKNAME,
  NOTI,
  P,
  PRIVATE_SA,
  PURGED_ACCOUNTS,
  PURGED_KEYS,
  PURGED_NICKNAME,
  PURGED_VIDEOS,
  Q,
  REPORT,
  RESTRICTION,
  REVIEW,
  SEED,
  SKIPPED_ACCOUNTS,
  V172,
  VID,
  assetIdOf,
  authDouble,
  committingDb,
  createBundle172Db,
  filesOf,
  loadPurgeExpired,
  muxDouble,
  othersSnapshot,
  postgresJsRunner,
  purgedAccountIds,
  purgedVideoIds,
  savepointDb,
  snapshot,
  storageDouble,
} from "./172-fixture.ts";
import type {
  AuthDouble,
  Env,
  MuxDouble,
  PurgeOk,
  PurgeResult,
  StorageDouble,
} from "./172-fixture.ts";

let db: PGlite;
beforeAll(async () => {
  db = await createBundle172Db();
});
afterAll(async () => {
  await db?.close();
});
afterEach(() => {
  vi.restoreAllMocks();
});

type Driver = "pglite" | "postgres.js";
type RunOptions = { env?: Env; authorization?: string | null; limit?: number };
type Ctx = {
  tx: Transaction;
  mux: MuxDouble;
  storage: StorageDouble;
  auth: AuthDouble;
  run: (o?: RunOptions) => Promise<PurgeResult>;
};
type WorldOptions = {
  driver?: Driver;
  setup?: (tx: Transaction) => Promise<void>;
  mux?: MuxDouble;
  storage?: StorageDouble;
  auth?: AuthDouble;
};

async function inWorld<T>(fn: (ctx: Ctx) => Promise<T>, options: WorldOptions = {}): Promise<T> {
  const purgeExpired = await loadPurgeExpired();
  let result: T | undefined;
  let failure: unknown;
  let failed = false;
  await db.transaction(async (tx) => {
    try {
      if (options.setup) await options.setup(tx);
      await tx.exec("set local role service_role");
      const purgeDb = savepointDb(
        tx,
        options.driver === "postgres.js" ? postgresJsRunner(tx) : undefined,
      );
      const mux = options.mux ?? muxDouble();
      const storage = options.storage ?? storageDouble();
      const auth = options.auth ?? authDouble();
      result = await fn({
        tx,
        mux,
        storage,
        auth,
        run: (o = {}) =>
          purgeExpired(
            {
              db: purgeDb,
              env: o.env ?? { ...ENV },
              fetch: mux.fetch,
              storage,
              auth,
              ...(o.limit === undefined ? {} : { limit: o.limit }),
            },
            { authorization: o.authorization === undefined ? AUTH : o.authorization },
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

const one = async <R>(q: Transaction | PGlite, sql: string, params: unknown[] = []) =>
  (await q.query<R>(sql, params)).rows[0];
const count = async (q: Transaction | PGlite, sql: string, params: unknown[] = []) =>
  Number((await one<{ n: number }>(q, `select count(*)::int as n from (${sql}) s`, params))?.n);

function expectOk(result: PurgeResult): asserts result is PurgeOk {
  expect(result, JSON.stringify(result)).toEqual(expect.objectContaining({ ok: true }));
}
const sorted = (xs: readonly string[]) => [...xs].sort();
const nearNow = (v: unknown) => {
  const t = new Date(v as string).getTime();
  expect(Number.isNaN(t)).toBe(false);
  expect(Math.abs(t - Date.now())).toBeLessThan(10 * 60_000);
};

const userRow = (q: Transaction | PGlite, id: string) =>
  one<{ role: string; nickname: string; profile_image_url: string | null; status: string }>(
    q,
    `select role::text, nickname, profile_image_url, status::text from public.users where id = $1`,
    [id],
  );
const recordRow = (q: Transaction | PGlite, id: string) =>
  one<Record<string, unknown>>(
    q,
    `select to_jsonb(x) as r from public.user_account_records x where x.user_id = $1`,
    [id],
  ).then((r) => (r ? ((r as { r: Record<string, unknown> }).r ?? undefined) : undefined));
const purgedAtOf = async (q: Transaction | PGlite, table: "videos" | "records", id: string) => {
  const sql =
    table === "videos"
      ? `select to_jsonb(x)->>'purged_at' as p from public.videos x where x.id = $1`
      : `select to_jsonb(x)->>'purged_at' as p from public.user_account_records x where x.user_id = $1`;
  return (await one<{ p: string | null }>(q, sql, [id]))?.p ?? null;
};
const authUserIds = (a: AuthDouble) => sorted(a.calls.map((c) => c.userId));
const muxGets = (m: MuxDouble) =>
  m.calls.filter((c) => c.method === "GET").map((c) => c.path.split("/").pop() as string);
const muxDeletes = (m: MuxDouble) =>
  m.calls.filter((c) => c.method === "DELETE").map((c) => c.path.split("/").pop() as string);

/** SA의 public 행(지우는 행) 개수 — 한 트랜잭션 판정용 */
async function saRows(q: Transaction | PGlite) {
  return {
    private: await count(q, `select 1 from public.user_private_profiles where user_id = $1`, [
      P.SA,
    ]),
    tokens: await count(q, `select 1 from public.push_tokens where user_id = $1`, [P.SA]),
    notifications: await count(q, `select 1 from public.notifications where user_id = $1`, [P.SA]),
    messages: await count(q, `select 1 from public.messages where sender_id = $1`, [P.SA]),
    members: await count(q, `select 1 from public.chat_members where user_id = $1`, [P.SA]),
    reviews: await count(q, `select 1 from public.reviews where student_id = $1`, [P.SA]),
    blocks: await count(q, `select 1 from public.blocks where blocker_id = $1 or blocked_id = $1`, [
      P.SA,
    ]),
    nickname: (await userRow(q, P.SA))?.nickname,
  };
}
/** 준비 데이터의 SA public 행 개수(beforeAll에서 읽는다) */
let SA_BEFORE: Awaited<ReturnType<typeof saRows>>;
beforeAll(async () => {
  SA_BEFORE = await saRows(db);
  expect(SA_BEFORE).toEqual(
    expect.objectContaining({ private: 1, reviews: 1, blocks: 2, nickname: NICKNAME.SA }),
  );
  for (const k of ["tokens", "notifications", "messages", "members"] as const)
    expect(SA_BEFORE[k]).toBeGreaterThan(0);
});

// ===========================================================================
// 완료 조건 1: 부른 쪽 확인
// ===========================================================================

describe("#172 완료 조건 1 [AUTH-08] 비밀값이 없으면 not_configured, Authorization이 틀리면 unauthorized — 아무것도 바꾸지 않는다", () => {
  const { CRON_SECRET: _c, ...noCron } = ENV;
  const { MUX_TOKEN_ID: _i, ...noMuxId } = ENV;
  const { MUX_TOKEN_SECRET: _s, ...noMuxSecret } = ENV;
  it.each<[string, Env, string | null]>([
    ["CRON_SECRET 없음", noCron, AUTH],
    ["CRON_SECRET 빈 값", { ...ENV, CRON_SECRET: "" }, "Bearer "],
    ["MUX_TOKEN_ID 없음", noMuxId, AUTH],
    ["MUX_TOKEN_ID 빈 값", { ...ENV, MUX_TOKEN_ID: "" }, AUTH],
    ["MUX_TOKEN_SECRET 없음", noMuxSecret, AUTH],
    ["MUX_TOKEN_SECRET 빈 값", { ...ENV, MUX_TOKEN_SECRET: "" }, AUTH],
    ["비밀값 셋 모두 없음, 헤더도 없음", {}, null],
  ])(
    "AUTH-08 %s → not_configured, Mux·Storage·Auth를 부르지 않고 DB가 그대로",
    async (_n, env, authorization) => {
      await inWorld(async ({ tx, run, mux, storage, auth }) => {
        const before = await snapshot(tx);
        expect(await run({ env, authorization })).toEqual({ ok: false, error: "not_configured" });
        expect(await snapshot(tx)).toEqual(before);
        expect(mux.calls).toEqual([]);
        expect(storage.calls).toEqual([]);
        expect(auth.calls).toEqual([]);
      });
    },
  );

  const JWT =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIwMDAwMDAwMC0wMDAwLTQwMDAtODAwMC0wMDAwMDAwMDAwOTkiLCJyb2xlIjoiYXV0aGVudGljYXRlZCJ9.qa172-signature";
  it.each<[string, string | null]>([
    ["헤더 없음", null],
    ["빈 값", ""],
    ["Bearer만", "Bearer "],
    ["틀린 비밀값", "Bearer qa172-wrong-secret"],
    ["로그인 사용자(운영자)의 JWT", `Bearer ${JWT}`],
    ["Bearer 없이 비밀값만", CRON_SECRET],
    ["비밀값 뒤에 글자가 더 붙음", `${AUTH}x`],
    ["비밀값 앞부분만", `Bearer ${CRON_SECRET.slice(0, -1)}`],
    ["다른 방식(Basic)", `Basic ${CRON_SECRET}`],
    ["Mux 비밀값", `Bearer ${ENV.MUX_TOKEN_SECRET}`],
  ])(
    "AUTH-08 %s → unauthorized, Mux·Storage·Auth를 부르지 않고 DB가 그대로",
    async (_n, authorization) => {
      await inWorld(async ({ tx, run, mux, storage, auth }) => {
        const before = await snapshot(tx);
        expect(await run({ authorization })).toEqual({ ok: false, error: "unauthorized" });
        expect(await snapshot(tx)).toEqual(before);
        expect(mux.calls).toEqual([]);
        expect(storage.calls).toEqual([]);
        expect(auth.calls).toEqual([]);
      });
    },
  );

  it("AUTH-08 맞는 비밀값(Bearer <CRON_SECRET>) → ok(짝)", async () => {
    await inWorld(async ({ run }) => {
      expectOk(await run());
    });
  });
});

// ===========================================================================
// 기본 실행(완료 조건 2~9 공통): 두 드라이버
// ===========================================================================

describe("#172 기본 실행 [AUTH-08, HW-14] 지울 계정 SA·TA, 지울 영상 9개만 처리한다", () => {
  for (const driver of ["pglite", "postgres.js"] as const) {
    it(`AUTH-08: 계정은 SA·TA만, 영상은 탈퇴 영상과 예고 30일 지난 영상만 purged_at이 생긴다(${driver})`, async () => {
      await inWorld(
        async ({ tx, run, auth }) => {
          const result = await run();
          expectOk(result);
          expect(await purgedAccountIds(tx)).toEqual(sorted([...PURGED_ACCOUNTS, Q.WPUR]));
          expect(await purgedVideoIds(tx)).toEqual(sorted([...PURGED_VIDEOS, V172.N_DONE]));
          expect(authUserIds(auth)).toEqual(sorted(PURGED_ACCOUNTS));
        },
        { driver },
      );
    });
  }

  it("AUTH-08: 결과 건수 — 영상 9개 처리·실패 0, 계정 2개 처리·결제 행으로 건너뜀 3·실패 0", async () => {
    await inWorld(async ({ run }) => {
      const result = await run();
      expectOk(result);
      expect(result.videos.purged).toBe(PURGED_VIDEOS.length);
      expect(result.videos.failed).toBe(0);
      expect(result.accounts.purged).toBe(PURGED_ACCOUNTS.length);
      expect(result.accounts.skipped).toBe(SKIPPED_ACCOUNTS.length);
      expect(result.accounts.failed).toBe(0);
    });
  });
});

// ===========================================================================
// 완료 조건 2: 지울 계정
// ===========================================================================

describe("#172 완료 조건 2 [AUTH-08] withdrawn·삭제일 지남·purged_at 없음·운영자 아님인 계정만", () => {
  it.each<[string, string]>([
    ["active인데 기록 행의 purge_after가 지난 학생(SB)", P.SB],
    ["purge_after가 미래인 탈퇴 학생(SC)", P.SC],
    ["purge_after가 미래인 탈퇴 학생(WD)", P.WD],
    ["기록 행이 없는 탈퇴 학생(WN)", Q.WN],
    ["탈퇴한 운영자(WADM)", Q.WADM],
    ["이미 끝난 계정(WPUR, purged_at 있음)", Q.WPUR],
    ["active 트레이너(TB)", P.TB],
  ])(
    "AUTH-08 %s는 건드리지 않는다(users·기록 행·사진 파일 그대로, Auth를 부르지 않음)",
    async (_n, id) => {
      await inWorld(async ({ tx, run, storage, auth }) => {
        const user = await userRow(tx, id);
        const record = await recordRow(tx, id);
        expectOk(await run());
        expect(await userRow(tx, id)).toEqual(user);
        expect(await recordRow(tx, id)).toEqual(record);
        expect(filesOf(storage, BUCKET, id)).toEqual(
          sorted(INITIAL_FILES[BUCKET]?.filter((p) => p.startsWith(`${id}/`)) ?? []),
        );
        expect(storage.calls.filter((c) => JSON.stringify(c.arg).includes(id))).toEqual([]);
        expect(auth.calls.map((c) => c.userId)).not.toContain(id);
      });
    },
  );

  it("AUTH-08 purge_after가 지금과 같으면 지운다(경계: 이르거나 같음)", async () => {
    await inWorld(
      async ({ tx, run }) => {
        expectOk(await run());
        expect(await purgedAccountIds(tx)).toContain(P.SA);
      },
      {
        setup: async (tx) => {
          await tx.query(
            `update public.user_account_records set purge_after = now() where user_id = $1`,
            [P.SA],
          );
        },
      },
    );
  });

  it("AUTH-08 purge_after가 1분 뒤면 지우지 않는다(경계)", async () => {
    await inWorld(
      async ({ tx, run, auth }) => {
        expectOk(await run());
        expect(await purgedAccountIds(tx)).not.toContain(P.SA);
        expect(await purgedAtOf(tx, "records", P.SA)).toBeNull();
        expect(await saRows(tx)).toEqual(SA_BEFORE);
        expect(auth.calls.map((c) => c.userId)).not.toContain(P.SA);
      },
      {
        setup: async (tx) => {
          await tx.query(
            `update public.user_account_records set purge_after = now() + interval '1 minute' where user_id = $1`,
            [P.SA],
          );
        },
      },
    );
  });

  it("AUTH-08 지우기 직전에 DB에서 조건을 다시 본다 — 그사이 active로 바뀐 계정의 public 행은 그대로, Auth를 부르지 않고 purged_at도 없다", async () => {
    const storage = storageDouble();
    await inWorld(
      async ({ tx, run, auth }) => {
        storage.beforeRemove = async (_bucket, paths) => {
          if (paths.some((p) => p.startsWith(`${P.SA}/`)))
            await tx.query(`update public.users set status = 'active' where id = $1`, [P.SA]);
        };
        expectOk(await run());
        expect(await purgedAtOf(tx, "records", P.SA)).toBeNull();
        expect(await saRows(tx)).toEqual(SA_BEFORE);
        expect(auth.calls.map((c) => c.userId)).not.toContain(P.SA);
        // 다른 계정은 계속 처리한다
        expect(await purgedAccountIds(tx)).toContain(P.TA);
      },
      { storage },
    );
  });
});

// ===========================================================================
// 완료 조건 3·4: 지울 영상과 Mux
// ===========================================================================

describe("#172 완료 조건 3 [AUTH-08, HW-14] 탈퇴자 영상과 예고 기록 + 30일 지난 영상만(결정 D3)", () => {
  it.each<[string, string]>([
    ["예고 29일 전(30일 안 지남)", V172.N_RECENT],
    ["예고 기록 없는 수강권 종료 연습 영상", V172.N_NONE],
    ["purge_after 미래(예고는 40일 전)", V172.N_FUTURE],
    ["purge_after 없음(active 학생 SB)", VID.SB_P1],
    ["purge_after 없음(active 트레이너 TB)", VID.TB_EXAMPLE],
    ["결제 행이 이어진 탈퇴 학생(WPAY)의 영상(해석: 계정 건너뜀에 듦)", V172.WPAY],
  ])("HW-14 %s → purged_at 없음, Mux를 부르지 않는다", async (_n, id) => {
    await inWorld(async ({ tx, run, mux }) => {
      const key = (
        await one<{ k: string | null }>(
          tx,
          `select storage_key as k from public.videos where id = $1`,
          [id],
        )
      )?.k;
      expectOk(await run());
      expect(await purgedAtOf(tx, "videos", id)).toBeNull();
      if (key) {
        expect(muxGets(mux)).not.toContain(key);
        expect(muxDeletes(mux)).not.toContain(assetIdOf(key));
      }
    });
  });

  it("HW-14 이미 purged_at이 있는 영상은 다시 부르지 않고 purged_at도 그대로다", async () => {
    await inWorld(async ({ tx, run, mux }) => {
      const before = await purgedAtOf(tx, "videos", V172.N_DONE);
      expect(before).not.toBeNull();
      expectOk(await run());
      expect(await purgedAtOf(tx, "videos", V172.N_DONE)).toBe(before);
      expect(muxGets(mux)).not.toContain("qa172-n-done");
    });
  });

  it("HW-14 올린 사람이 탈퇴했으면 계정 삭제일이 아직이어도 영상 purge_after가 지났으면 지운다(SC_P1, 계정 SC는 그대로)", async () => {
    await inWorld(async ({ tx, run }) => {
      expectOk(await run());
      expect(await purgedAtOf(tx, "videos", VID.SC_P1)).not.toBeNull();
      expect(await purgedAtOf(tx, "records", P.SC)).toBeNull();
      expect((await userRow(tx, P.SC))?.nickname).toBe("큐에이에스씨");
    });
  });

  it("HW-14 영상 purge_after가 지금과 같고 예고 31일 전이면 지운다(경계), 1분 뒤면 지우지 않는다", async () => {
    await inWorld(
      async ({ tx, run }) => {
        expectOk(await run());
        expect(await purgedAtOf(tx, "videos", V172.N_NONE)).not.toBeNull();
        expect(await purgedAtOf(tx, "videos", V172.N_RECENT)).toBeNull();
      },
      {
        setup: async (tx) => {
          await tx.query(
            `update public.videos set purge_after = now(), purge_notified_at = now() - interval '31 days' where id = $1`,
            [V172.N_NONE],
          );
          await tx.query(
            `update public.videos set purge_after = now() + interval '1 minute', purge_notified_at = now() - interval '31 days' where id = $1`,
            [V172.N_RECENT],
          );
        },
      },
    );
  });

  it("HW-14 탈퇴자 영상이라도 purge_after가 없으면 지우지 않는다", async () => {
    await inWorld(
      async ({ tx, run }) => {
        expectOk(await run());
        expect(await purgedAtOf(tx, "videos", VID.SC_P1)).toBeNull();
      },
      {
        setup: async (tx) => {
          await tx.query(`update public.videos set purge_after = null where id = $1`, [VID.SC_P1]);
        },
      },
    );
  });
});

describe("#172 완료 조건 4 [AUTH-08, HW-14] 재생 ID로 Mux 자산을 찾아 지운 뒤 purged_at, 영상 행·연결은 남긴다", () => {
  it("HW-14 storage_key마다 GET playback-ids/<재생 ID> → DELETE assets/<자산 id>(Basic MUX_TOKEN_ID:MUX_TOKEN_SECRET), 그 밖의 재생 ID는 부르지 않는다", async () => {
    await inWorld(async ({ run, mux }) => {
      expectOk(await run());
      expect(sorted(muxGets(mux))).toEqual(sorted(PURGED_KEYS));
      expect(sorted(muxDeletes(mux))).toEqual(sorted(PURGED_KEYS.map(assetIdOf)));
      expect(sorted(mux.deleted)).toEqual(sorted(PURGED_KEYS.map(assetIdOf)));
      for (const c of mux.calls) expect(c.authorization).toBe(MUX_BASIC);
    });
  });

  it("HW-14 storage_key가 없는 행(업로드 중·실패)은 Mux를 부르지 않고 purged_at만 쓴다", async () => {
    await inWorld(async ({ tx, run, mux }) => {
      expectOk(await run());
      for (const id of [V172.SA_FAILED, V172.N_UPLOADING])
        expect(await purgedAtOf(tx, "videos", id)).not.toBeNull();
      expect(mux.calls.filter((c) => /null|undefined/.test(c.path))).toEqual([]);
      expect(mux.calls).toHaveLength(PURGED_KEYS.length * 2);
    });
  });

  it("HW-14 purged_at은 지금 시각이다", async () => {
    await inWorld(async ({ tx, run }) => {
      expectOk(await run());
      for (const id of PURGED_VIDEOS) nearNow(await purgedAtOf(tx, "videos", id));
    });
  });

  it.each<[string, "lookup404" | "delete404", string]>([
    ["재생 ID 조회가 404(자산이 이미 없음)", "lookup404", KEY.SA_P1],
    ["자산 삭제가 404(이미 지워짐)", "delete404", KEY.TA_EXAMPLE],
  ])(
    "HW-14 %s → 이미 지워진 것으로 보고 purged_at을 쓴다, 계정 단계도 이어간다",
    async (_n, mode, key) => {
      await inWorld(
        async ({ tx, run, mux }) => {
          expectOk(await run());
          const id = (
            await one<{ id: string }>(
              tx,
              `select id::text from public.videos where storage_key = $1`,
              [key],
            )
          )?.id as string;
          expect(await purgedAtOf(tx, "videos", id)).not.toBeNull();
          if (mode === "lookup404") expect(muxDeletes(mux)).not.toContain(assetIdOf(key));
          expect(await purgedAccountIds(tx)).toEqual(expect.arrayContaining([P.SA, P.TA]));
        },
        { mux: muxDouble({ [key]: mode }) },
      );
    },
  );

  it("D1 영상 행·storage_key·숙제 예시·제출 연결·프로필 영상 행은 그대로다(Mux 자산만 없음)", async () => {
    await inWorld(async ({ tx, run }) => {
      const q = `select json_build_object(
        'videos', (select json_agg(to_jsonb(v) - 'purged_at' order by v.id) from public.videos v),
        'homework_videos', (select json_agg(h order by h.id) from public.homework_videos h),
        'submissions', (select json_agg(s order by s.id) from public.submissions s)) as s`;
      const before = (await one<{ s: unknown }>(tx, q))?.s;
      expectOk(await run());
      expect((await one<{ s: unknown }>(tx, q))?.s).toEqual(before);
    });
  });
});

// ===========================================================================
// 완료 조건 5: 영상이 모두 지워진 뒤에만 계정 단계
// ===========================================================================

describe("#172 완료 조건 5 [AUTH-08] 계정 단계는 그 사람이 올린 영상이 모두 purged_at을 가진 뒤에만", () => {
  it("AUTH-08 SA 사진 폴더를 지울 때 SA가 올린 영상은 이미 모두 purged_at이 있다(같은 실행 안에서 영상부터)", async () => {
    const storage = storageDouble();
    const seen: (string | null)[] = [];
    await inWorld(
      async ({ tx, run }) => {
        storage.beforeRemove = async (_b, paths) => {
          if (!paths.some((p) => p.startsWith(`${P.SA}/`)) || seen.length) return;
          const r = await tx.query<{ p: string | null }>(
            `select to_jsonb(x)->>'purged_at' as p from public.videos x where x.owner_id = $1`,
            [P.SA],
          );
          for (const row of r.rows) seen.push(row.p);
        };
        expectOk(await run());
        expect(seen.length).toBe(4);
        for (const p of seen) expect(p).not.toBeNull();
      },
      { storage },
    );
  });

  it.each<[string, "http500" | "throw", string, string]>([
    ["SA 영상 Mux 삭제 500", "http500", KEY.SA_P2, P.SA],
    ["TA 영상 Mux 조회 네트워크 오류", "throw", KEY.TA_PROFILE, P.TA],
  ])(
    "AUTH-08 %s → 그 영상은 purged_at 없음, 그 계정은 사진·public 행·Auth 모두 그대로, 다른 계정은 처리한다. 다음 실행에서 끝난다",
    async (_n, mode, key, owner) => {
      const storage = storageDouble();
      const auth = authDouble();
      await inWorld(
        async ({ tx, run, mux }) => {
          const result = await run();
          expectOk(result);
          expect(result.videos.failed).toBeGreaterThanOrEqual(1);
          const vid = (
            await one<{ id: string }>(
              tx,
              `select id::text from public.videos where storage_key = $1`,
              [key],
            )
          )?.id as string;
          expect(await purgedAtOf(tx, "videos", vid)).toBeNull();
          expect(await purgedAtOf(tx, "records", owner)).toBeNull();
          expect(filesOf(storage, BUCKET, owner).length).toBeGreaterThan(0);
          expect(auth.calls.map((c) => c.userId)).not.toContain(owner);
          const nick = owner === P.SA ? NICKNAME.SA : NICKNAME.TA;
          expect((await userRow(tx, owner))?.nickname).toBe(nick);
          const other = owner === P.SA ? P.TA : P.SA;
          expect(await purgedAccountIds(tx)).toContain(other);

          // 다음 실행(Mux가 정상) — 처음부터 다시 해서 끝난다
          mux.modes.clear();
          const again = await run();
          expectOk(again);
          expect(await purgedAtOf(tx, "videos", vid)).not.toBeNull();
          expect(await purgedAccountIds(tx)).toEqual(expect.arrayContaining([P.SA, P.TA]));
          expect((await userRow(tx, owner))?.nickname).toBe(PURGED_NICKNAME);
        },
        { mux: muxDouble({ [key]: mode }), storage, auth },
      );
    },
  );
});

// ===========================================================================
// 완료 조건 6: Storage 프로필 사진 폴더 전체
// ===========================================================================

describe("#172 완료 조건 6 [AUTH-06, AUTH-08] Storage profile-images/<user_id>/ 폴더의 파일을 모두 지운다", () => {
  it("AUTH-06 SA·TA 폴더는 비고(지금 사진이 아닌 파일·하위 폴더 파일도), 다른 사람 폴더·다른 버킷은 그대로다", async () => {
    await inWorld(async ({ run, storage }) => {
      expectOk(await run());
      expect(filesOf(storage, BUCKET, P.SA)).toEqual([]);
      expect(filesOf(storage, BUCKET, P.TA)).toEqual([]);
      for (const id of [P.SB, P.SC, P.TV, Q.WPAY, Q.WPUR])
        expect(filesOf(storage, BUCKET, id)).toEqual(
          sorted(INITIAL_FILES[BUCKET]?.filter((p) => p.startsWith(`${id}/`)) ?? []),
        );
      expect(filesOf(storage, "chat-images", P.SA)).toEqual([`${P.SA}/m1720001.jpg`]);
      expect(storage.calls.every((c) => c.bucket === BUCKET)).toBe(true);
    });
  });

  it("AUTH-06 목록이 한 번에 한 파일씩만 와도(목록 한도) 빌 때까지 지운다", async () => {
    await inWorld(
      async ({ run, storage }) => {
        expectOk(await run());
        expect(filesOf(storage, BUCKET, P.SA)).toEqual([]);
        expect(filesOf(storage, BUCKET, P.TA)).toEqual([]);
      },
      { storage: storageDouble({ pageSize: 1 }) },
    );
  });

  it("AUTH-06 폴더가 이미 비어 있으면 성공이다(계정 삭제가 끝난다)", async () => {
    const storage = storageDouble();
    for (const p of [...(storage.files.get(BUCKET) ?? [])])
      if (p.startsWith(`${P.SA}/`)) storage.files.get(BUCKET)?.delete(p);
    await inWorld(
      async ({ tx, run }) => {
        expectOk(await run());
        expect(await purgedAccountIds(tx)).toContain(P.SA);
      },
      { storage },
    );
  });

  it("AUTH-06 사진 폴더는 public 행보다 먼저 지운다(지울 때 SA의 user_private_profiles가 아직 있다, erd 2장 순서)", async () => {
    const storage = storageDouble();
    const privateAtRemove: number[] = [];
    await inWorld(
      async ({ tx, run }) => {
        storage.beforeRemove = async (_b, paths) => {
          if (paths.some((p) => p.startsWith(`${P.SA}/`)) && privateAtRemove.length === 0)
            privateAtRemove.push(
              await count(tx, `select 1 from public.user_private_profiles where user_id = $1`, [
                P.SA,
              ]),
            );
        };
        expectOk(await run());
        expect(privateAtRemove).toEqual([1]);
      },
      { storage },
    );
  });
});

// ===========================================================================
// 완료 조건 7: public 행 (D1 추천 A)
// ===========================================================================

describe("#172 완료 조건 7 [AUTH-08] public 행 — 지우는 것(D1 추천 A, PM 답 대기)", () => {
  it.each<[string, string, unknown[]]>([
    [
      "user_private_profiles(SA)",
      `select 1 from public.user_private_profiles where user_id = $1`,
      [P.SA],
    ],
    [
      "trainer_business_profiles(TA)",
      `select 1 from public.trainer_business_profiles where trainer_id = $1`,
      [P.TA],
    ],
    ["trainer_genres(TA)", `select 1 from public.trainer_genres where trainer_id = $1`, [P.TA]],
    [
      "trainer_profile_videos(TA)",
      `select 1 from public.trainer_profile_videos where trainer_id = $1`,
      [P.TA],
    ],
    [
      "push_tokens(SA·TA)",
      `select 1 from public.push_tokens where user_id = any($1::uuid[])`,
      [[P.SA, P.TA]],
    ],
    [
      "받은 notifications(SA·TA)",
      `select 1 from public.notifications where user_id = any($1::uuid[])`,
      [[P.SA, P.TA]],
    ],
    [
      "그 알림의 notification_pushes",
      `select 1 from public.notification_pushes where notification_id = $1`,
      [NOTI.SA_1],
    ],
    [
      "보낸 messages(SA 단체방·1:1, TA 단체방)",
      `select 1 from public.messages where id = any($1::uuid[])`,
      [[MSG.SA_GROUP, MSG.SA_DM, MSG172.TA_GROUP]],
    ],
    [
      "자기 chat_members(SA·TA)",
      `select 1 from public.chat_members where user_id = any($1::uuid[])`,
      [[P.SA, P.TA]],
    ],
    [
      "쓴 reviews(SA)와 그 답글",
      `select 1 from public.reviews r left join public.review_replies x on x.review_id = r.id where r.id = $1
        union all select 1 from public.review_replies where review_id = $1`,
      [REVIEW.SA_TA],
    ],
    [
      "쓴 review_replies(TA가 SB 후기에 단 답글)",
      `select 1 from public.review_replies where review_id = $1`,
      [REVIEW.SB_TA],
    ],
    [
      "차단했거나 차단당한 blocks(SA)",
      `select 1 from public.blocks where id = any($1::uuid[])`,
      [[BLOCK.SA_SC, BLOCK.SB_SA]],
    ],
  ])("AUTH-08 %s → 없다", async (_n, sql, params) => {
    await inWorld(async ({ tx, run }) => {
      expect(await count(tx, sql, params)).toBeGreaterThan(0);
      expectOk(await run());
      expect(await count(tx, sql, params)).toBe(0);
    });
  });
});

describe("#172 완료 조건 7 [AUTH-08] public 행 — 남기고 비우는 것", () => {
  it("AUTH-08 users: 닉네임 '탈퇴한 사용자'(닉네임 규칙 안), 사진 주소 null, status withdrawn·role 그대로", async () => {
    await inWorld(async ({ tx, run }) => {
      expectOk(await run());
      expect(await userRow(tx, P.SA)).toEqual({
        role: "student",
        nickname: PURGED_NICKNAME,
        profile_image_url: null,
        status: "withdrawn",
      });
      expect(await userRow(tx, P.TA)).toEqual({
        role: "trainer",
        nickname: PURGED_NICKNAME,
        profile_image_url: null,
        status: "withdrawn",
      });
    });
  });

  it("AUTH-08 trainer_profiles(TA): 사람이 쓴 글(이름·소개·경력·레슨 장소)을 비우고 listed = false, user_id·link_slug·approval_status는 그대로", async () => {
    await inWorld(async ({ tx, run }) => {
      const q = `select user_id::text, display_name, bio, career, lesson_place, listed, link_slug, approval_status::text
                 from public.trainer_profiles where user_id = $1`;
      const before = await one<Record<string, unknown>>(tx, q, [P.TA]);
      expect(before?.bio).toBe("qa172 소개글");
      expectOk(await run());
      expect(await one(tx, q, [P.TA])).toEqual({
        ...before,
        display_name: null,
        bio: null,
        career: null,
        lesson_place: null,
        listed: false,
      });
    });
  });

  it("AUTH-08 user_account_records(SA): identity_key = null, purged_at = 지금(행은 하나 남는다)", async () => {
    await inWorld(async ({ tx, run }) => {
      expect((await recordRow(tx, P.SA))?.identity_key).toBe(IDENTITY_SA);
      expectOk(await run());
      const r = await recordRow(tx, P.SA);
      expect(r?.identity_key).toBeNull();
      nearNow(r?.purged_at);
      expect(
        await count(tx, `select 1 from public.user_account_records where user_id = $1`, [P.SA]),
      ).toBe(1);
    });
  });
});

describe("#172 완료 조건 7 [AUTH-08] public 행 — 바꾸지 않는 것(함께 쓰는 기록, 상대방 기록)", () => {
  it("AUTH-08 수강 관계·수강권·회차·출결·숙제·대상·제출·피드백·상대방 메시지·채팅방·다른 학생 후기·신고·이용 제한·영상 행과 다른 사람 행이 모두 그대로다", async () => {
    await inWorld(async ({ tx, run }) => {
      const before = await othersSnapshot(tx, PURGED_ACCOUNTS);
      expectOk(await run());
      expect(await othersSnapshot(tx, PURGED_ACCOUNTS)).toEqual(before);
    });
  });

  it("AUTH-08 대표 행 확인: SB가 TA에게 쓴 후기, SB의 1:1 메시지, SA의 신고·이용 제한, TB가 받은 알림과 표시 줄, TB의 차단이 남는다", async () => {
    await inWorld(async ({ tx, run }) => {
      expectOk(await run());
      expect(await count(tx, `select 1 from public.reviews where id = $1`, [REVIEW.SB_TA])).toBe(1);
      expect(await count(tx, `select 1 from public.messages where id = $1`, [MSG.SB_DM])).toBe(1);
      expect(await count(tx, `select 1 from public.chat_rooms where id = $1`, [DM.SA_SB])).toBe(1);
      expect(await count(tx, `select 1 from public.reports where id = $1`, [REPORT.BY_SA])).toBe(1);
      expect(
        await count(tx, `select 1 from public.user_restrictions where id = $1`, [
          RESTRICTION.ON_SA,
        ]),
      ).toBe(1);
      expect(
        await count(tx, `select 1 from public.notification_pushes where notification_id = $1`, [
          NOTI.TB_ABOUT_SA,
        ]),
      ).toBe(1);
      expect(await count(tx, `select 1 from public.blocks where id = $1`, [BLOCK.TB_SC])).toBe(1);
    });
  });

  it("D6 public 어디에도 SA의 연계정보·소셜 계정 식별값·실명·전화번호가 남지 않는다(추천 A, PM 답 대기)", async () => {
    await inWorld(async ({ tx, run }) => {
      expectOk(await run());
      const all = JSON.stringify(await snapshot(tx)).replace(
        /"auth_(users|identities)":\[[^\]]*\]/g,
        "",
      );
      for (const s of [
        IDENTITY_SA,
        PRIVATE_SA.legal_name,
        PRIVATE_SA.phone,
        NICKNAME.SA,
        NICKNAME.TA,
      ])
        expect(all).not.toContain(s);
    });
  });
});

/** SA 한 사람만 대상이 되게(TA 삭제일을 미룸) 하고 실패 트리거를 단다 */
async function failingPublicStage(tx: Transaction, table: string, event: string, when: string) {
  await tx.query(
    `update public.user_account_records set purge_after = now() + interval '1 day' where user_id = $1`,
    [P.TA],
  );
  await tx.exec(`
    create function public.qa172_fail() returns trigger language plpgsql as $$
    begin raise exception 'qa172 중간 실패'; end $$;
    create trigger qa172_fail before ${event} on public.${table}
      for each row when (${when}) execute function public.qa172_fail();
  `);
}

describe("#172 완료 조건 7 [AUTH-08] public 단계는 한 트랜잭션 — 중간에 실패하면 그 계정의 public 행이 모두 그대로", () => {
  it.each<[string, string, string, string]>([
    ["메시지 지우기", "messages", "delete", `old.sender_id = '${P.SA}'`],
    [
      "닉네임 바꾸기",
      "users",
      "update",
      `old.id = '${P.SA}' and new.nickname is distinct from old.nickname`,
    ],
  ])(
    "AUTH-08 %s에서 실패 → SA의 public 행·기록 그대로, Auth를 부르지 않고 purged_at 없음",
    async (_n, table, event, when) => {
      await inWorld(
        async ({ tx, run, auth }) => {
          const before = await othersSnapshot(tx, []);
          const result = await run();
          expectOk(result);
          expect(result.accounts.failed).toBeGreaterThanOrEqual(1);
          expect(await othersSnapshot(tx, [])).toEqual(before);
          expect(await saRows(tx)).toEqual(SA_BEFORE);
          expect(await purgedAtOf(tx, "records", P.SA)).toBeNull();
          expect(auth.calls.map((c) => c.userId)).not.toContain(P.SA);
        },
        { setup: (tx) => failingPublicStage(tx, table, event, when) },
      );
    },
  );
});

// ===========================================================================
// 완료 조건 8: auth soft delete (D2), 삭제 뒤 재가입 (D6)
// ===========================================================================

describe("#172 완료 조건 8 [AUTH-08] auth.users는 관리 API soft delete(deleteUser(id, true))로 지운다(결정 D2)", () => {
  it("AUTH-08 SA·TA마다 deleteUser(id, true) 한 번, 다른 사람은 부르지 않는다", async () => {
    await inWorld(async ({ run, auth }) => {
      expectOk(await run());
      expect(sorted(auth.calls.map((c) => `${c.userId}:${c.soft}`))).toEqual(
        sorted(PURGED_ACCOUNTS.map((id) => `${id}:true`)),
      );
    });
  });

  it("AUTH-08 deleteUser를 부를 때 public 단계는 끝났고(닉네임·개인정보) purged_at은 아직 없다(완료 조건 9 순서)", async () => {
    const auth = authDouble();
    const seen: unknown[] = [];
    await inWorld(
      async ({ tx, run }) => {
        auth.onCall = async (userId) => {
          if (userId !== P.SA) return;
          seen.push({
            nickname: (await userRow(tx, P.SA))?.nickname,
            private: await count(
              tx,
              `select 1 from public.user_private_profiles where user_id = $1`,
              [P.SA],
            ),
            purged_at: await purgedAtOf(tx, "records", P.SA),
          });
        };
        expectOk(await run());
        expect(seen).toEqual([{ nickname: PURGED_NICKNAME, private: 0, purged_at: null }]);
      },
      { auth },
    );
  });

  it("AUTH-08 auth 사용자가 이미 없으면(404) 성공으로 보고 purged_at을 쓴다(완료 조건 11)", async () => {
    const auth = authDouble();
    auth.deleted.add(P.SA);
    await inWorld(
      async ({ tx, run }) => {
        expectOk(await run());
        expect(await purgedAccountIds(tx)).toContain(P.SA);
      },
      { auth },
    );
  });

  it("D6 삭제가 끝난 뒤 같은 소셜 계정으로 로그인하면 새 auth 사용자로 새 가입이 된다(추천 A, PM 답 대기) — 남은 행이 막지 않는다", async () => {
    const { loadCompleteSignup } = await import("./79-fixture.ts");
    const completeSignup = await loadCompleteSignup();
    const NEW = "00000000-0000-4000-8172-000000000999";
    await inWorld(async ({ tx, run }) => {
      expectOk(await run());
      // Auth가 같은 카카오 계정에 새 id를 준다(soft delete로 옛 신원이 지워졌다)
      await tx.exec("reset role");
      await tx.query(
        `insert into auth.users (id, email) values ($1, 'qa172-new-sa@example.test')`,
        [NEW],
      );
      await tx.exec("set local role service_role");
      const r = await completeSignup(
        { db: savepointDb(tx) },
        { callerId: NEW, body: { role: "student", nickname: NICKNAME.SA } },
      );
      expect(r).toEqual({ ok: true });
      expect((await userRow(tx, NEW))?.status).toBe("active");
      expect((await recordRow(tx, NEW))?.identity_key ?? null).toBeNull();
    });
  });
});

// ===========================================================================
// 완료 조건 9: purged_at은 마지막
// ===========================================================================

describe("#172 완료 조건 9 [AUTH-08] purged_at은 사진·public·auth가 모두 끝난 뒤에만", () => {
  it.each<["http500" | "throw"]>([["http500"], ["throw"]])(
    "AUTH-08 auth 삭제 실패(%s) → public 단계는 끝났지만 purged_at 없음, 다른 계정은 처리. 다음 실행에서 처음부터 다시 해 끝난다",
    async (mode) => {
      const auth = authDouble({ [P.SA]: mode });
      await inWorld(
        async ({ tx, run }) => {
          const result = await run();
          expectOk(result);
          expect(result.accounts.failed).toBeGreaterThanOrEqual(1);
          expect((await userRow(tx, P.SA))?.nickname).toBe(PURGED_NICKNAME);
          expect(await purgedAtOf(tx, "records", P.SA)).toBeNull();
          expect(await purgedAccountIds(tx)).toContain(P.TA);

          auth.failFor.clear();
          expectOk(await run());
          expect(await purgedAccountIds(tx)).toContain(P.SA);
          expect(auth.calls.filter((c) => c.userId === P.SA)).toHaveLength(2);
        },
        { auth },
      );
    },
  );

  it.each<["list" | "remove"]>([["list"], ["remove"]])(
    "AUTH-06 사진 폴더 %s 실패 → SA의 public 행 그대로, Auth를 부르지 않고 purged_at 없음. 다음 실행에서 끝난다",
    async (op) => {
      const storage = storageDouble({ failFor: { [P.SA]: op } });
      const auth = authDouble();
      await inWorld(
        async ({ tx, run }) => {
          const result = await run();
          expectOk(result);
          expect(result.accounts.failed).toBeGreaterThanOrEqual(1);
          expect(await saRows(tx)).toEqual(SA_BEFORE);
          expect(await purgedAtOf(tx, "records", P.SA)).toBeNull();
          expect(auth.calls.map((c) => c.userId)).not.toContain(P.SA);
          expect(await purgedAccountIds(tx)).toContain(P.TA);

          storage.failFor.clear();
          expectOk(await run());
          expect(await purgedAccountIds(tx)).toContain(P.SA);
          expect(filesOf(storage, BUCKET, P.SA)).toEqual([]);
        },
        { storage, auth },
      );
    },
  );
});

// ===========================================================================
// 완료 조건 10: 결제·환불·정산 행이 이어진 계정은 건너뜀 (D4)
// ===========================================================================

describe("#172 완료 조건 10 [AUTH-08] 결제·환불 행이 이어진 계정은 아무것도 지우지 않고 건너뛴다(결정 D4)", () => {
  it.each<[string, string]>([
    ["상품이 결제된 탈퇴 트레이너(TV, lesson_products → payments)", P.TV],
    ["결제한 탈퇴 학생(WPAY, payments.student_id)", Q.WPAY],
    ["환불 요청이 있는 탈퇴 학생(WREF, 자기 수강권 refund_requests)", Q.WREF],
  ])("AUTH-08 %s → users·기록·사진·영상·Auth 모두 그대로", async (_n, id) => {
    await inWorld(async ({ tx, run, storage, auth }) => {
      const user = await userRow(tx, id);
      const record = await recordRow(tx, id);
      const videos = await tx.query(
        `select to_jsonb(v) as v from public.videos v where owner_id = $1 order by id`,
        [id],
      );
      const files = filesOf(storage, BUCKET, id);
      const result = await run();
      expectOk(result);
      expect(await userRow(tx, id)).toEqual(user);
      expect(await recordRow(tx, id)).toEqual(record);
      expect(
        (
          await tx.query(
            `select to_jsonb(v) as v from public.videos v where owner_id = $1 order by id`,
            [id],
          )
        ).rows,
      ).toEqual(videos.rows);
      expect(filesOf(storage, BUCKET, id)).toEqual(files);
      expect(auth.calls.map((c) => c.userId)).not.toContain(id);
    });
  });

  it("AUTH-08 결과에는 건너뛴 건수만 남는다(3), 다음 실행에서도 다시 건너뛴다", async () => {
    await inWorld(async ({ run }) => {
      const first = await run();
      expectOk(first);
      expect(first.accounts.skipped).toBe(3);
      const second = await run();
      expectOk(second);
      expect(second.accounts.skipped).toBe(3);
    });
  });

  it("AUTH-08 결제 행이 없어지면(환불 요청이 없는 학생이 되면) 다음 실행에서 지운다(짝)", async () => {
    await inWorld(
      async ({ tx, run }) => {
        expectOk(await run());
        expect(await purgedAccountIds(tx)).toContain(Q.WREF);
      },
      {
        setup: async (tx) => {
          await tx.query(
            `delete from public.refund_requests where ticket_id in
            (select t.id from public.tickets t join public.enrollments e on e.id = t.enrollment_id where e.student_id = $1)`,
            [Q.WREF],
          );
        },
      },
    );
  });

  // 경계(개발이 짚은 빈칸): 결제 행이 이어진 탈퇴 계정의 영상에 예고 기록 + 30일이 지났을 때.
  // 해석: 완료 조건 3 (나)(HW-14 예고 규칙)는 올린 사람의 상태와 상관없이 적용되고, 완료 조건 10·erd 2장의 건너뜀은
  //   "계정" 단계다(erd 2장 대상 계정, 5장 실제 삭제). active 학생이었어도 지워질 영상이 탈퇴·결제로 더 오래 남지 않는다.
  //   기획 확인 대기(`[질문] 받는 역할: 기획`, PR #174 판정 댓글). 다르게 정하면 QA가 고친다.
  it("AUTH-08·HW-14 결제 행이 이어진 탈퇴 학생(WPAY)이라도 예고 기록 + 30일이 지난 영상은 지우고, 계정은 그대로 건너뛴다", async () => {
    await inWorld(
      async ({ tx, run, mux, storage, auth }) => {
        const user = await userRow(tx, Q.WPAY);
        const record = await recordRow(tx, Q.WPAY);
        const files = filesOf(storage, BUCKET, Q.WPAY);
        const result = await run();
        expectOk(result);
        expect(await purgedAtOf(tx, "videos", V172.WPAY)).not.toBeNull();
        expect(muxGets(mux)).toContain("qa172-wpay");
        expect(await userRow(tx, Q.WPAY)).toEqual(user);
        expect(await recordRow(tx, Q.WPAY)).toEqual(record);
        expect(filesOf(storage, BUCKET, Q.WPAY)).toEqual(files);
        expect(auth.calls.map((c) => c.userId)).not.toContain(Q.WPAY);
        expect(result.accounts.skipped).toBe(3);
        // 영상이 모두 purged_at을 가져도 결제 행 때문에 계정 단계는 다음 실행에서도 시작하지 않는다
        const again = await run();
        expectOk(again);
        expect(again.accounts.skipped).toBe(3);
        expect(await recordRow(tx, Q.WPAY)).toEqual(record);
        expect(auth.calls.map((c) => c.userId)).not.toContain(Q.WPAY);
      },
      {
        setup: async (tx) => {
          await tx.query(
            `update public.videos set purge_notified_at = now() - interval '31 days' where id = $1`,
            [V172.WPAY],
          );
        },
      },
    );
  });

  it("AUTH-08·HW-14 결제 행이 이어진 탈퇴 학생(WPAY) 영상의 예고가 29일 전이면 지우지 않는다(경계 짝)", async () => {
    await inWorld(
      async ({ tx, run, mux }) => {
        expectOk(await run());
        expect(await purgedAtOf(tx, "videos", V172.WPAY)).toBeNull();
        expect(muxGets(mux)).not.toContain("qa172-wpay");
      },
      {
        setup: async (tx) => {
          await tx.query(
            `update public.videos set purge_notified_at = now() - interval '29 days' where id = $1`,
            [V172.WPAY],
          );
        },
      },
    );
  });
});

// ===========================================================================
// 완료 조건 11: 재시도·멱등·동시 호출
// ===========================================================================

describe("#172 완료 조건 11 [AUTH-08] 여러 번·동시에 불려도 결과가 같다", () => {
  it("AUTH-08 끝난 뒤 다시 부르면 바꾸는 것도 외부 호출도 없다(Mux·사진 지우기·Auth 0번)", async () => {
    await inWorld(async ({ tx, run, mux, storage, auth }) => {
      expectOk(await run());
      const after = await snapshot(tx);
      const counts = {
        mux: mux.calls.length,
        remove: storage.calls.filter((c) => c.op === "remove").length,
        auth: auth.calls.length,
      };
      const again = await run();
      expectOk(again);
      expect(again.videos.purged).toBe(0);
      expect(again.accounts.purged).toBe(0);
      expect(await snapshot(tx)).toEqual(after);
      expect(mux.calls.length).toBe(counts.mux);
      expect(storage.calls.filter((c) => c.op === "remove").length).toBe(counts.remove);
      expect(auth.calls.length).toBe(counts.auth);
    });
  });

  it("AUTH-08 동시에 두 번 불려도(커밋하는 연결 둘) 둘 다 ok이고 결과는 한 번 부른 것과 같다", async () => {
    const own = await createBundle172Db();
    try {
      const purgeExpired = await loadPurgeExpired();
      const before = await othersSnapshot(own, PURGED_ACCOUNTS);
      const mux = muxDouble();
      const storage = storageDouble();
      const auth = authDouble();
      const deps = () => ({
        db: committingDb(own),
        env: { ...ENV },
        fetch: mux.fetch,
        storage,
        auth,
      });
      const results = await Promise.all([
        purgeExpired(deps(), { authorization: AUTH }),
        purgeExpired(deps(), { authorization: AUTH }),
      ]);
      for (const r of results) expectOk(r);
      expect(await purgedAccountIds(own)).toEqual(sorted([...PURGED_ACCOUNTS, Q.WPUR]));
      expect(await purgedVideoIds(own)).toEqual(sorted([...PURGED_VIDEOS, V172.N_DONE]));
      expect(await othersSnapshot(own, PURGED_ACCOUNTS)).toEqual(before);
      expect((await userRow(own, P.SA))?.nickname).toBe(PURGED_NICKNAME);
      expect(sorted(mux.deleted)).toEqual(sorted(PURGED_KEYS.map(assetIdOf)));
      expect(auth.calls.every((c) => c.soft)).toBe(true);
      expect(sorted([...auth.deleted])).toEqual(sorted(PURGED_ACCOUNTS));
    } finally {
      await own.close();
    }
  });
});

// ===========================================================================
// 완료 조건 12: 한 번 실행의 상한 (D5)
// ===========================================================================

describe("#172 완료 조건 12 [AUTH-08] 한 번에 처리하는 계정·영상 수에 상한이 있고 남은 것은 다음 실행에서", () => {
  it("AUTH-08 limit 1 → 한 실행에 새로 지우는 영상·계정이 각각 1개 이하, SA(영상 4개)는 첫 실행에 끝나지 않는다", async () => {
    await inWorld(async ({ tx, run }) => {
      const v0 = (await purgedVideoIds(tx)).length;
      const a0 = (await purgedAccountIds(tx)).length;
      expectOk(await run({ limit: 1 }));
      expect((await purgedVideoIds(tx)).length - v0).toBeLessThanOrEqual(1);
      expect((await purgedAccountIds(tx)).length - a0).toBeLessThanOrEqual(1);
      expect(await purgedAccountIds(tx)).not.toContain(P.SA);
    });
  });

  it("AUTH-08 limit 1로 여러 번 부르면 결국 한 번에 다 한 것과 같아진다(건너뛴 계정 때문에 멈추지 않는다)", async () => {
    await inWorld(async ({ tx, run, mux, auth }) => {
      for (let i = 0; i < 40; i++) {
        const r = await run({ limit: 1 });
        expectOk(r);
        if (r.videos.purged === 0 && r.accounts.purged === 0 && i > 0) break;
      }
      expect(await purgedAccountIds(tx)).toEqual(sorted([...PURGED_ACCOUNTS, Q.WPUR]));
      expect(await purgedVideoIds(tx)).toEqual(sorted([...PURGED_VIDEOS, V172.N_DONE]));
      expect(sorted(mux.deleted)).toEqual(sorted(PURGED_KEYS.map(assetIdOf)));
      expect(authUserIds(auth)).toEqual(sorted(PURGED_ACCOUNTS));
    });
  });

  it("AUTH-08 limit을 주지 않으면 기본 상한(10 이상)으로 이 준비 데이터(영상 9·계정 2)를 한 번에 끝낸다", async () => {
    await inWorld(async ({ tx, run }) => {
      expectOk(await run());
      expect(await purgedAccountIds(tx)).toEqual(sorted([...PURGED_ACCOUNTS, Q.WPUR]));
    });
  });
});

// ===========================================================================
// 완료 조건 13: 응답·로그에 개인정보·id·비밀값 없음
// ===========================================================================

describe("#172 완료 조건 13 [NFR-04, AUTH-08] 응답과 로그에는 단계별 건수와 실패 종류만", () => {
  function capture() {
    const lines: string[] = [];
    for (const m of ["log", "info", "warn", "error", "debug"] as const)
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
      });
    return lines;
  }

  it("NFR-04 실패가 섞인 실행(Mux 500·사진 지우기 실패·Auth 500)의 응답·로그에 사용자·영상 id, 닉네임, 이메일, 실명, 전화번호, 파일 경로, 재생 ID, 자산 id, 비밀값이 없다", async () => {
    const lines = capture();
    const storage = storageDouble({ failFor: { [P.TA]: "remove" } });
    const auth = authDouble({ [P.SA]: "http500" });
    await inWorld(
      async ({ tx, run }) => {
        const result = await run();
        expectOk(result);
        const text = `${JSON.stringify(result)}\n${lines.join("\n")}`;
        const ids = (
          await tx.query<{ id: string }>(
            `select id::text from public.users union select id::text from public.videos
             union select id::text from auth.users`,
          )
        ).rows.map((r) => r.id);
        const nicknames = (
          await tx.query<{ n: string }>(
            `select nickname as n from public.users where nickname <> $1`,
            [PURGED_NICKNAME],
          )
        ).rows.map((r) => r.n);
        const keys = (
          await tx.query<{ k: string }>(
            `select storage_key as k from public.videos where storage_key is not null`,
          )
        ).rows.map((r) => r.k);
        const banned = [
          ...ids,
          ...nicknames,
          NICKNAME.SA,
          NICKNAME.TA,
          ...keys,
          ...keys.map(assetIdOf),
          ...Object.values(INITIAL_FILES).flat(),
          "@example.test",
          PRIVATE_SA.legal_name,
          PRIVATE_SA.phone,
          IDENTITY_SA,
          CRON_SECRET,
          ENV.MUX_TOKEN_ID,
          ENV.MUX_TOKEN_SECRET,
          MUX_BASIC.slice("Basic ".length),
        ];
        for (const s of banned) expect(text).not.toContain(s);
        expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
      },
      { mux: muxDouble({ [KEY.SA_P2]: "http500" }), storage, auth },
    );
  });

  it("NFR-04 응답은 ok와 숫자·짧은 영문 낱말(실패 종류)만 담는다", async () => {
    await inWorld(
      async ({ run }) => {
        const result = await run();
        expectOk(result);
        const bad: string[] = [];
        const walk = (v: unknown, path: string) => {
          if (typeof v === "number" || typeof v === "boolean") return;
          if (typeof v === "string") {
            if (!/^[a-z0-9_ .:-]{0,40}$/.test(v)) bad.push(`${path}=${v}`);
            return;
          }
          if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${path}[${i}]`));
          if (v && typeof v === "object")
            for (const [k, x] of Object.entries(v)) {
              if (!/^[a-z0-9_]{1,40}$/.test(k)) bad.push(`${path}.${k}`);
              walk(x, `${path}.${k}`);
            }
          else if (v !== null) bad.push(path);
        };
        walk(result, "result");
        expect(bad).toEqual([]);
      },
      { mux: muxDouble({ [KEY.SA_P2]: "http500" }), auth: authDouble({ [P.TA]: "throw" }) },
    );
  });
});

// ===========================================================================
// 데이터 변경: purged_at 두 컬럼
// ===========================================================================

describe("#172 데이터 변경 [AUTH-08, HW-14] user_account_records.purged_at·videos.purged_at(timestamptz, null 허용)", () => {
  it.each(["user_account_records", "videos"])("AUTH-08 %s.purged_at", async (table) => {
    const r = await db.query<{ t: string; n: string }>(
      `select data_type as t, is_nullable as n from information_schema.columns
        where table_schema = 'public' and table_name = $1 and column_name = 'purged_at'`,
      [table],
    );
    expect(r.rows).toEqual([{ t: "timestamp with time zone", n: "YES" }]);
  });

  it("AUTH-08 users.status에 새 값이 없다(enum 변경 없음)", async () => {
    const r = await db.query<{ r: string }>(
      `select enum_range(null::public.users_status)::text as r`,
    );
    expect(r.rows[0]?.r.replace(/[{}]/g, "").split(",").sort()).toEqual(["active", "withdrawn"]);
  });

  it.each<[string, string, string, unknown[]]>([
    [
      "영상 주인(SB)이 자기 영상 purged_at",
      P.SB,
      `update public.videos set purged_at = now() where id = $1`,
      [VID.SB_P1],
    ],
    [
      "본인(SB)이 자기 기록 행 purged_at",
      P.SB,
      `update public.user_account_records set purged_at = now() where user_id = $1`,
      [P.SB],
    ],
    [
      "운영자가 학생 기록 행 purged_at",
      SEED.admin,
      `update public.user_account_records set purged_at = now() where user_id = $1`,
      [P.SB],
    ],
  ])("AUTH-08 앱(로그인 사용자)은 purged_at을 쓸 수 없다: %s", async (_n, actor, sql, params) => {
    expect(await attemptWrite(db, asUser(actor), { sql, params })).toBe("reject");
  });
});
