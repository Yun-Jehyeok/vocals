// 인수 테스트: 이슈 #76 영상 업로드·재생(Mux) — 완료 조건 1~5(서버 함수 create-video-upload)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #76 완료 조건 1~5, 팀장 결정 2026-12-11 #76 (1)(2)(5), docs/erd.md 5장 "업로드·재생"·"쓰기 경로",
//   docs/tech-stack.md 3.3 "Mux 연결 방식", PRD HW-04, HW-06, HW-12, HW-14, NFR-04
//
// 계약(이름·입력·결과·오류 코드, Mux 대역)은 76-fixture.ts 머리말. 요약:
//   createVideoUpload({ db, env, fetch }, { callerId, body: { purpose: "example" } | { purpose: "practice", homework_id } })
//     → { ok: true, video_id, upload_url } | { ok: false, error }
// 판정 방법(#81·#82와 같다): 테스트마다 바깥 트랜잭션을 열고 되돌린다. 서버 함수에는 service_role 연결을 savepoint로 준다.
//   주요 성공 경로는 PGlite 그대로와 postgres.js 직렬화 흉내(79-fixture.ts postgresJsRunner) 두 가지로 돈다.
//   거절이면 판정 표 전체(76-fixture.ts ALL_TABLES)가 부르기 전과 같고, Mux에 업로드를 만들지 않는다.
// 개발 전에는 core.ts가 없어 이 파일의 서버 함수 테스트가 모두 실패한다. 정상이다. 준비 상태 확인은 개발 전에도 통과한다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ENV,
  HW,
  TK,
  TR76,
  U,
  asService,
  createBundle76Db,
  envWithout,
  inTx,
  loadCreateVideoUpload,
  muxDouble,
  postgresJsRunner,
  savepointDb,
  snapshot,
  suspend,
  uuid76,
  withdraw,
} from "./76-fixture.ts";
import type { Env, MuxDouble, Setup, UploadResult } from "./76-fixture.ts";

let db: PGlite;
beforeAll(async () => {
  db = await createBundle76Db();
});
afterAll(async () => {
  await db?.close();
});

type Driver = "pglite" | "postgres.js";
type Ctx = {
  tx: Transaction;
  mux: MuxDouble;
  call: (callerId: string | null, body: unknown, env?: Env) => Promise<UploadResult>;
  rows: <R>(sql: string, params?: unknown[]) => Promise<R[]>;
};

async function world<T>(
  fn: (ctx: Ctx) => Promise<T>,
  o: { setup?: Setup; driver?: Driver; mux?: MuxDouble } = {},
): Promise<T> {
  const createVideoUpload = await loadCreateVideoUpload();
  return inTx(
    db,
    async (tx) => {
      const mux = o.mux ?? muxDouble();
      const videoDb = savepointDb(
        tx,
        o.driver === "postgres.js" ? postgresJsRunner(tx) : undefined,
      );
      return fn({
        tx,
        mux,
        call: async (callerId, body, env = ENV) => {
          const result = await createVideoUpload(
            { db: videoDb, env, fetch: mux.fetch },
            { callerId, body },
          );
          await asService(tx);
          return result;
        },
        rows: async <R>(sql: string, params: unknown[] = []) => {
          await asService(tx);
          return (await tx.query<R>(sql, params)).rows;
        },
      });
    },
    o.setup,
  );
}

type VideoRow = {
  id: string;
  owner_id: string;
  purpose: string;
  upload_status: string;
  ticket_id: string | null;
  storage_key: string | null;
  duration_sec: number | null;
  hidden_in_library: boolean;
  visibility: string;
};
const videoById = async (ctx: Ctx, id: string) =>
  (
    await ctx.rows<VideoRow>(
      `select id, owner_id, purpose::text, upload_status::text, ticket_id, storage_key, duration_sec,
              hidden_in_library, visibility::text
         from public.videos where id = $1`,
      [id],
    )
  )[0];

const uploadCalls = (mux: MuxDouble) =>
  mux.calls.filter((c) => c.method === "POST" && c.path === "/video/v1/uploads");
type Settings = Record<string, unknown>;
const settingsOf = (mux: MuxDouble, i = 0): Settings =>
  ((uploadCalls(mux)[i]?.body as { new_asset_settings?: Settings } | null)?.new_asset_settings ??
    {}) as Settings;
const policies = (s: Settings) => {
  const p = s.playback_policies ?? s.playback_policy;
  return Array.isArray(p) ? p : p === undefined ? [] : [p];
};

/** 성공해야 하는 호출: 새 videos 행 하나 + Mux 업로드 하나(signed·passthrough = 행 id) */
async function expectCreated(
  ctx: Ctx,
  callerId: string,
  body: unknown,
  expected: { purpose: "example" | "practice"; ticket_id: string | null },
) {
  const before = (await ctx.rows<{ n: number }>(`select count(*)::int as n from public.videos`))[0]
    ?.n;
  const result = await ctx.call(callerId, body);
  expect(result).toMatchObject({ ok: true });
  if (!result.ok) return;
  expect(typeof result.video_id).toBe("string");
  expect(result.upload_url).toBe(ctx.mux.uploadUrls[0]);
  const after = (await ctx.rows<{ n: number }>(`select count(*)::int as n from public.videos`))[0]
    ?.n;
  expect(after).toBe((before ?? 0) + 1);
  const row = await videoById(ctx, result.video_id);
  expect(row).toMatchObject({
    owner_id: callerId,
    purpose: expected.purpose,
    upload_status: "uploading",
    ticket_id: expected.ticket_id,
    storage_key: null,
    duration_sec: null,
    hidden_in_library: false,
    visibility: "private",
  });
  expect(uploadCalls(ctx.mux)).toHaveLength(1);
  const settings = settingsOf(ctx.mux);
  expect(policies(settings)).toEqual(["signed"]);
  expect(settings.passthrough).toBe(result.video_id);
  return result;
}

const REFUSED = ["unauthenticated", "forbidden", "not_found"];
/** 거절되어야 하는 호출: 오류, 표 그대로, Mux 업로드 없음 */
async function expectRefused(ctx: Ctx, callerId: string | null, body: unknown, codes = REFUSED) {
  const before = await snapshot(ctx.tx);
  const result = await ctx.call(callerId, body);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(codes).toContain(result.error);
  expect(await snapshot(ctx.tx)).toEqual(before);
  expect(uploadCalls(ctx.mux)).toHaveLength(0);
}

const EXAMPLE = { purpose: "example" };
const practice = (homeworkId: string) => ({ purpose: "practice", homework_id: homeworkId });

// ===========================================================================
// 준비 상태 확인 (개발 전에도 통과)
// ===========================================================================

describe("#76 준비 상태 확인(서버로 보면 판정 대상이 있다)", () => {
  const one = async (sql: string, params: unknown[]) => (await db.query(sql, params)).rows.length;
  it("T1 approved, 대기·거절 트레이너가 있다", async () => {
    expect(
      await one(
        `select 1 from public.trainer_profiles where user_id = any($1::uuid[]) and approval_status::text = any($2::text[])`,
        [
          [U.T1, TR76.PENDING, TR76.REJECTED],
          ["approved", "pending", "rejected"],
        ],
      ),
    ).toBe(3);
  });
  it("HW1의 대상은 학생A, 회차 참여 수강권은 TK.A(학생A의 다른 수강권 TK.AS가 함께 있다)", async () => {
    const r = await db.query<{ ticket_id: string }>(
      `select a.ticket_id from public.homeworks h
         join public.session_attendees a on a.session_id = h.session_id and a.student_id = $2
         join public.homework_targets t on t.homework_id = h.id and t.student_id = $2
        where h.id = $1`,
      [HW.HW1, U.SA],
    );
    expect(r.rows).toEqual([{ ticket_id: TK.A }]);
    expect(
      await one(`select 1 from public.tickets where id = $1 and status = 'active'`, [TK.AS]),
    ).toBe(1);
  });
  it("HW3의 대상은 학생G뿐이고 학생H는 같은 회차(같은 반)에 참여한다", async () => {
    const r = await db.query<{ student_id: string }>(
      `select student_id from public.homework_targets where homework_id = $1`,
      [HW.HW3],
    );
    expect(r.rows).toEqual([{ student_id: U.SG }]);
    expect(
      await one(
        `select 1 from public.homeworks h join public.session_attendees a on a.session_id = h.session_id
          where h.id = $1 and a.student_id = $2`,
        [HW.HW3, U.SH],
      ),
    ).toBe(1);
  });
});

// ===========================================================================
// 1. 예시 영상 업로드 — 허용
// ===========================================================================

describe("#76 1 HW-04 approved·suspended 트레이너는 예시 영상 업로드를 받는다", () => {
  it.each<[string, Driver]>([
    ["PGlite", "pglite"],
    ["postgres.js 직렬화", "postgres.js"],
  ])(
    "HW-04 approved 트레이너(T1): videos 행(example·uploading·owner = 본인·ticket 없음)과 업로드 주소 (%s)",
    async (_label, driver) => {
      await world(
        (ctx) => expectCreated(ctx, U.T1, EXAMPLE, { purpose: "example", ticket_id: null }),
        { driver },
      );
    },
  );

  it("HW-04 suspended 트레이너(정지된 T1)도 받는다(ADM-02 기존 학생에게 숙제)", async () => {
    await world(
      (ctx) => expectCreated(ctx, U.T1, EXAMPLE, { purpose: "example", ticket_id: null }),
      { setup: suspend(U.T1) },
    );
  });

  it("NFR-04 Mux 업로드 요청: Basic 인증(MUX_TOKEN_ID:MUX_TOKEN_SECRET), 재생 정책 signed만, 화질 basic·최대 해상도 1080p·cors_origin 별표(이슈 129, tech-stack 3.3)", async () => {
    await world(async (ctx) => {
      const result = await ctx.call(U.T1, EXAMPLE);
      expect(result.ok).toBe(true);
      const call = uploadCalls(ctx.mux)[0];
      expect(call?.url).toBe("https://api.mux.com/video/v1/uploads");
      const basic = `Basic ${Buffer.from(`${ENV.MUX_TOKEN_ID}:${ENV.MUX_TOKEN_SECRET}`).toString("base64")}`;
      expect(call?.authorization).toBe(basic);
      const s = settingsOf(ctx.mux);
      expect(policies(s)).toEqual(["signed"]);
      expect(s.video_quality).toBe("basic");
      expect(s.max_resolution_tier).toBe("1080p");
      expect((uploadCalls(ctx.mux)[0]?.body as { cors_origin?: unknown } | null)?.cors_origin).toBe(
        "*",
      );
    });
  });

  it("HW-04 body의 다른 값(owner_id·ticket_id·upload_status·storage_key)은 쓰지 않는다", async () => {
    await world(async (ctx) => {
      const result = await ctx.call(U.T1, {
        purpose: "example",
        owner_id: U.T2,
        ticket_id: TK.A,
        upload_status: "ready",
        storage_key: "qa76-forged",
        duration_sec: 10,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(await videoById(ctx, result.video_id)).toMatchObject({
        owner_id: U.T1,
        ticket_id: null,
        upload_status: "uploading",
        storage_key: null,
        duration_sec: null,
      });
    });
  });

  it("HW-04 profile(TRN-07)은 #76 범위가 아니라 만들지 않는다", async () => {
    await world((ctx) =>
      expectRefused(ctx, U.T1, { purpose: "profile" }, ["invalid_request", "forbidden"]),
    );
  });
});

// ===========================================================================
// 2. 예시 영상 업로드 — 거절
// ===========================================================================

describe("#76 2 HW-04 pending·rejected 트레이너, 학생, 탈퇴한 사용자, 로그인하지 않은 요청은 예시 영상 업로드를 받지 못한다", () => {
  it.each<[string, string | null, Setup | undefined]>([
    ["승인 대기(pending) 트레이너", TR76.PENDING, undefined],
    ["승인 거절(rejected) 트레이너", TR76.REJECTED, undefined],
    ["학생(학생A)", U.SA, undefined],
    ["운영자", U.ADMIN, undefined],
    ["탈퇴한 트레이너(T1 users.status withdrawn)", U.T1, withdraw(U.T1)],
    ["로그인하지 않은 요청", null, undefined],
  ])("HW-04 %s → 거절, videos 행 없음", async (_label, caller, setup) => {
    await world((ctx) => expectRefused(ctx, caller, EXAMPLE), setup ? { setup } : {});
  });

  it("HW-04 로그인하지 않은 요청의 코드는 unauthenticated", async () => {
    await world((ctx) => expectRefused(ctx, null, EXAMPLE, ["unauthenticated"]));
  });

  it("HW-04 body 모양이 틀리면 invalid_request(행 없음)", async () => {
    await world(async (ctx) => {
      await expectRefused(ctx, U.T1, null, ["invalid_request"]);
      await expectRefused(ctx, U.T1, { purpose: "lecture" }, ["invalid_request"]);
      await expectRefused(ctx, U.SA, { purpose: "practice", homework_id: "not-a-uuid" }, [
        "invalid_request",
        "not_found",
      ]);
    });
  });
});

// ===========================================================================
// 3. 연습 영상 업로드 — 허용
// ===========================================================================

describe("#76 3 HW-06 HW-14 숙제 대상인 active 학생은 그 숙제로 연습 영상 업로드를 받는다", () => {
  it.each<[string, Driver]>([
    ["PGlite", "pglite"],
    ["postgres.js 직렬화", "postgres.js"],
  ])(
    "HW-14 학생A·HW1: ticket_id = HW1 회차(LS.A1) 학생A 참여 행의 수강권 TK.A(일회권 TK.AS가 아님) (%s)",
    async (_label, driver) => {
      await world(
        (ctx) =>
          expectCreated(ctx, U.SA, practice(HW.HW1), { purpose: "practice", ticket_id: TK.A }),
        { driver },
      );
    },
  );

  it("HW-06 그룹 숙제: 학생G·HW2 → ticket_id TK.G, 학생H·HW2 → TK.H, 학생G·HW3 → TK.G", async () => {
    await world((ctx) =>
      expectCreated(ctx, U.SG, practice(HW.HW2), { purpose: "practice", ticket_id: TK.G }),
    );
    await world((ctx) =>
      expectCreated(ctx, U.SH, practice(HW.HW2), { purpose: "practice", ticket_id: TK.H }),
    );
    await world((ctx) =>
      expectCreated(ctx, U.SG, practice(HW.HW3), { purpose: "practice", ticket_id: TK.G }),
    );
  });

  it("HW-14 수강권이 끝난 학생(학생C)도 지난 숙제(HW_C)로 올릴 수 있다(마감·수강권 상태를 보지 않음, erd 5장)", async () => {
    await world(async (ctx) => {
      const ticket = (
        await ctx.rows<{ ticket_id: string }>(
          `select a.ticket_id from public.homeworks h join public.session_attendees a
             on a.session_id = h.session_id and a.student_id = $2 where h.id = $1`,
          [HW.HW_C, U.SC],
        )
      )[0]?.ticket_id;
      expect(ticket).toBe(TK.C);
      await expectCreated(ctx, U.SC, practice(HW.HW_C), { purpose: "practice", ticket_id: TK.C });
    });
  });
});

// ===========================================================================
// 4. 연습 영상 업로드 — 거절
// ===========================================================================

describe("#76 4 HW-12 그 숙제의 대상이 아닌 학생과 트레이너는 그 숙제로 연습 영상 업로드를 받지 못한다", () => {
  it.each<[string, string | null, string, Setup | undefined]>([
    ["같은 반 다른 학생(학생H·HW3)", U.SH, HW.HW3, undefined],
    ["다른 트레이너의 학생(학생B·HW1)", U.SB, HW.HW1, undefined],
    ["다른 숙제의 대상(학생A·HW2)", U.SA, HW.HW2, undefined],
    ["숙제 트레이너(T1·HW1)", U.T1, HW.HW1, undefined],
    ["다른 트레이너(T2·HW1)", U.T2, HW.HW1, undefined],
    ["운영자(HW1)", U.ADMIN, HW.HW1, undefined],
    ["탈퇴한 대상 학생(학생A·HW1)", U.SA, HW.HW1, withdraw(U.SA)],
    ["없는 숙제(학생A)", U.SA, uuid76(999), undefined],
    ["로그인하지 않은 요청(HW1)", null, HW.HW1, undefined],
  ])("HW-12 %s → 거절, videos 행 없음", async (_label, caller, homework, setup) => {
    await world((ctx) => expectRefused(ctx, caller, practice(homework)), setup ? { setup } : {});
  });

  it("HW-12 남의 숙제와 없는 숙제는 같은 결과다", async () => {
    await world(async (ctx) => {
      const other = await ctx.call(U.SB, practice(HW.HW1));
      const missing = await ctx.call(U.SB, practice(uuid76(999)));
      expect(other).toEqual(missing);
    });
  });
});

// ===========================================================================
// 5. 비밀값 없음
// ===========================================================================

describe("#76 5 NFR-04 Mux 비밀값이 없으면 create-video-upload는 not_configured이고 행을 만들지 않는다", () => {
  it.each<[string, Env]>([
    ["MUX_TOKEN_ID 없음", envWithout("MUX_TOKEN_ID")],
    ["MUX_TOKEN_SECRET 없음", envWithout("MUX_TOKEN_SECRET")],
    ["MUX_TOKEN_SECRET 빈 글자", { ...ENV, MUX_TOKEN_SECRET: "" }],
    ["비밀값 전부 없음", {}],
  ])("NFR-04 %s: 예시(T1)·연습(학생A·HW1) 모두 not_configured", async (_label, env) => {
    await world(async (ctx) => {
      for (const [caller, body] of [
        [U.T1, EXAMPLE],
        [U.SA, practice(HW.HW1)],
      ] as const) {
        const before = await snapshot(ctx.tx);
        const result = await ctx.call(caller, body, env);
        expect(result).toMatchObject({ ok: false, error: "not_configured" });
        expect(await snapshot(ctx.tx)).toEqual(before);
      }
      expect(ctx.mux.calls).toHaveLength(0);
    });
  });
});

// ===========================================================================
// QA 판정 단계 추가 (#76): Mux가 업로드 주소를 주지 못하면 행이 남지 않는다
// 근거: erd 5장 "업로드·재생" — videos 행은 업로드 주소를 주기 전에 uploading으로 만든다(주소를 못 주면 웹훅이 올 일이 없어
//   uploading으로 영영 남는다), tech-stack 3.3 "Mux 연결 방식". 오류 코드 이름은 문서에 없어 보지 않는다(ok: false만).
// ===========================================================================

describe("#76 1 3 NFR-03 Mux 업로드 만들기가 실패하면 오류를 돌려주고 videos 행을 남기지 않는다", () => {
  it.each<[string, Parameters<typeof muxDouble>[0]]>([
    ["Mux 500", { failUploads: true }],
    ["Mux에 닿지 못함(네트워크 오류)", { failUploadsWith: "throw" }],
    ["응답에 업로드 주소 없음", { failUploadsWith: "no_url" }],
    ["업로드 주소가 https가 아님", { failUploadsWith: "http_url" }],
  ])(
    "NFR-03 %s: 예시(T1)·연습(학생A·HW1) 모두 ok가 아니고 표가 그대로다",
    async (_label, options) => {
      await world(
        async (ctx) => {
          for (const [caller, body] of [
            [U.T1, EXAMPLE],
            [U.SA, practice(HW.HW1)],
          ] as const) {
            const before = await snapshot(ctx.tx);
            const result = await ctx.call(caller, body);
            expect(result.ok).toBe(false);
            expect(await snapshot(ctx.tx)).toEqual(before);
          }
          expect(uploadCalls(ctx.mux)).toHaveLength(2);
        },
        { mux: muxDouble(options) },
      );
    },
  );
});
