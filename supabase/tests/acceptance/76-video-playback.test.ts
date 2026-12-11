// 인수 테스트: 이슈 #76 영상 업로드·재생(Mux) — 완료 조건 5(재생 쪽)·11~14(서버 함수 video-playback)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #76 완료 조건 5·11~14, 팀장 결정 2026-12-11 #76 (4), docs/erd.md 5장 "숙제 영상은 … 볼 수 있다"·"업로드·재생",
//   docs/tech-stack.md 3.3 "재생(NFR-04)", PRD HW-12, HW-14, NFR-04
//
// 계약은 76-fixture.ts 머리말. 요약:
//   videoPlayback({ db, env }, { callerId, body: { video_id }, now }) → { ok: true, url, token } | { ok: false, error }
// 준비 데이터(35-fixture.ts)의 영상을 쓴다. now는 실제 지금 시각을 넘긴다(PC1의 purge_after 2026-06-01은 지났다).
// 토큰 검증은 테스트가 가진 공개 키로 한다(76-fixture.ts SIGNING_PUBLIC_KEY_PEM).
// 개발 전에는 core.ts가 없어 모두 실패한다. 정상이다.
import { createPublicKey, verify } from "node:crypto";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ENV,
  SIGNING_PUBLIC_KEY_PEM,
  U,
  V,
  asService,
  createBundle76Db,
  envWithout,
  inTx,
  loadVideoPlayback,
  postgresJsRunner,
  savepointDb,
  setVideo,
  snapshot,
  storageKeyOf,
  suspend,
  uuid76,
} from "./76-fixture.ts";
import type { Env, PlaybackResult, Setup } from "./76-fixture.ts";

let db: PGlite;
beforeAll(async () => {
  db = await createBundle76Db();
});
afterAll(async () => {
  await db?.close();
});

type Ctx = {
  tx: Transaction;
  play: (
    callerId: string | null,
    videoId: unknown,
    o?: { env?: Env; now?: Date },
  ) => Promise<PlaybackResult>;
};

async function world<T>(
  fn: (ctx: Ctx) => Promise<T>,
  o: { setup?: Setup; driver?: "pglite" | "postgres.js" } = {},
): Promise<T> {
  const videoPlayback = await loadVideoPlayback();
  return inTx(
    db,
    async (tx) => {
      const videoDb = savepointDb(
        tx,
        o.driver === "postgres.js" ? postgresJsRunner(tx) : undefined,
      );
      return fn({
        tx,
        play: async (callerId, videoId, p = {}) => {
          const result = await videoPlayback(
            { db: videoDb, env: p.env ?? ENV },
            { callerId, body: { video_id: videoId }, now: p.now ?? new Date() },
          );
          await asService(tx);
          return result;
        },
      });
    },
    o.setup,
  );
}

/** 받아야 한다: 토큰과 그 영상의 재생 주소 */
async function expectGranted(ctx: Ctx, caller: string, videoId: string) {
  const result = await ctx.play(caller, videoId);
  expect(result).toMatchObject({ ok: true });
  if (!result.ok) return;
  expect(result.url).toBe(
    `https://stream.mux.com/${storageKeyOf(videoId)}.m3u8?token=${result.token}`,
  );
}
/** 받지 못한다: 토큰 없음, 표 그대로 */
async function expectDenied(ctx: Ctx, caller: string | null, videoId: unknown) {
  const before = await snapshot(ctx.tx);
  const result = await ctx.play(caller, videoId);
  expect(result.ok).toBe(false);
  expect(result).not.toHaveProperty("token");
  expect(result).not.toHaveProperty("url");
  if (!result.ok)
    expect(["unauthenticated", "not_found", "forbidden", "invalid_request"]).toContain(
      result.error,
    );
  expect(await snapshot(ctx.tx)).toEqual(before);
}

// ===========================================================================
// 11. 연습 영상
// ===========================================================================

describe("#76 11 NFR-04 HW-12 연습 영상 토큰은 올린 학생과, 제출된 뒤 그 숙제의 트레이너에게만 준다", () => {
  it.each<[string, string, string]>([
    ["올린 학생(학생A), 제출된 영상 PA1", U.SA, V.PA1],
    ["올린 학생(학생A), 제출 전 영상 PA2", U.SA, V.PA2],
    ["숙제 트레이너(T1), 제출된 PA1(HW1)", U.T1, V.PA1],
    ["숙제 트레이너(T1), 그룹 숙제에 제출된 PG1(HW2)", U.T1, V.PG1],
    ["올린 학생(학생G), 제출 전 PG2", U.SG, V.PG2],
  ])("HW-12 %s → 받음", async (_label, caller, video) => {
    await world((ctx) => expectGranted(ctx, caller, video));
  });

  it("HW-12 postgres.js 직렬화로도 같다(학생A·PA1)", async () => {
    await world((ctx) => expectGranted(ctx, U.SA, V.PA1), { driver: "postgres.js" });
  });

  it("ADM-02 정지된 숙제 트레이너도 제출된 연습 영상을 본다(피드백을 계속 단다, erd 5장)", async () => {
    await world((ctx) => expectGranted(ctx, U.T1, V.PA1), { setup: suspend(U.T1) });
  });

  it.each<[string, string | null, string]>([
    ["같은 반 다른 학생(학생H)이 학생G의 제출 영상 PG1", U.SH, V.PG1],
    ["같은 반 다른 학생(학생G)이 학생H의 제출 영상 PH1", U.SG, V.PH1],
    ["다른 트레이너(T2)가 PA1", U.T2, V.PA1],
    ["제출 전 숙제 트레이너(T1)가 PA2", U.T1, V.PA2],
    ["제출 전 숙제 트레이너(T1)가 PG2", U.T1, V.PG2],
    ["운영자가 PA1", U.ADMIN, V.PA1],
    ["다른 학생(학생B)이 PA1", U.SB, V.PA1],
    ["로그인하지 않은 요청이 PA1", null, V.PA1],
  ])("HW-12 %s → 받지 못함", async (_label, caller, video) => {
    await world((ctx) => expectDenied(ctx, caller, video));
  });
});

// ===========================================================================
// 12. 예시 영상
// ===========================================================================

describe("#76 12 NFR-04 HW-12 예시 영상 토큰은 올린 트레이너와, 그 영상이 붙은 숙제의 대상 학생에게만 준다", () => {
  it.each<[string, string, string]>([
    ["올린 트레이너(T1), 붙은 EX1", U.T1, V.EX1],
    ["올린 트레이너(T1), 어디에도 안 붙은 EX_FREE", U.T1, V.EX_FREE],
    ["올린 트레이너(T1), 숨긴 EX_HIDDEN", U.T1, V.EX_HIDDEN],
    ["HW1 대상 학생A, EX1", U.SA, V.EX1],
    ["HW2 대상 학생G, EX2", U.SG, V.EX2],
    ["HW2 대상 학생H, EX2", U.SH, V.EX2],
    ["HW2 대상 학생H, 보관함에서 숨긴 EX_HIDDEN(HW-05)", U.SH, V.EX_HIDDEN],
    ["HW3 대상 학생G, EX3", U.SG, V.EX3],
  ])("HW-12 %s → 받음", async (_label, caller, video) => {
    await world((ctx) => expectGranted(ctx, caller, video));
  });

  it("HW-05 붙은 뒤에 숨겨도 대상 학생은 계속 받는다(EX1을 숨긴 뒤 학생A)", async () => {
    await world((ctx) => expectGranted(ctx, U.SA, V.EX1), {
      setup: setVideo(V.EX1, { hidden_in_library: true }),
    });
  });

  it.each<[string, string | null, string]>([
    ["대상이 아닌 학생(학생H)이 HW3에만 붙은 EX3", U.SH, V.EX3],
    ["대상이 아닌 학생(학생A)이 EX2", U.SA, V.EX2],
    ["어디에도 안 붙은 EX_FREE를 학생A", U.SA, V.EX_FREE],
    ["다른 트레이너(T2)가 EX1", U.T2, V.EX1],
    ["T1이 T2의 EX_T2", U.T1, V.EX_T2],
    ["운영자가 EX1", U.ADMIN, V.EX1],
    ["로그인하지 않은 요청이 EX1", null, V.EX1],
  ])("HW-12 %s → 받지 못함", async (_label, caller, video) => {
    await world((ctx) => expectDenied(ctx, caller, video));
  });
});

// ===========================================================================
// 13. ready 아님·purge_after 지남
// ===========================================================================

describe("#76 13 NFR-04 HW-14 ready가 아닌 영상, purge_after가 지난 영상은 누구에게도 토큰을 주지 않는다", () => {
  it.each<[string, string, string]>([
    ["uploading 예시 영상(올린 T1)", U.T1, V.EX_UPLOADING],
    ["uploading 연습 영상(올린 학생A)", U.SA, V.PA_UPLOADING],
    ["failed 연습 영상(올린 학생A)", U.SA, V.PA_FAILED],
    ["purge_after가 지난 제출 영상 PC1(올린 학생C)", U.SC, V.PC1],
    ["purge_after가 지난 제출 영상 PC1(숙제 트레이너 T1)", U.T1, V.PC1],
  ])("HW-14 %s → 받지 못함", async (_label, caller, video) => {
    await world((ctx) => expectDenied(ctx, caller, video));
  });

  it("HW-14 purge_after가 아직 오지 않았으면 받는다(PC1의 purge_after를 먼 미래로)", async () => {
    await world((ctx) => expectGranted(ctx, U.SC, V.PC1), {
      setup: setVideo(V.PC1, { purge_after: "2999-01-01 00:00:00+09", purge_notified_at: null }),
    });
  });

  it("HW-14 purge_after 경계: now가 purge_after 1초 전이면 받고, 1초 뒤면 받지 못한다", async () => {
    const at = new Date("2027-03-01T00:00:00+09:00");
    await world(
      async (ctx) => {
        const before = await ctx.play(U.SA, V.PA1, { now: new Date(at.getTime() - 1000) });
        expect(before.ok).toBe(true);
        const after = await ctx.play(U.SA, V.PA1, { now: new Date(at.getTime() + 1000) });
        expect(after.ok).toBe(false);
      },
      { setup: setVideo(V.PA1, { purge_after: at.toISOString() }) },
    );
  });

  it("없는 영상·uuid가 아닌 id → 받지 못함", async () => {
    await world(async (ctx) => {
      await expectDenied(ctx, U.SA, uuid76(999));
      await expectDenied(ctx, U.SA, "not-a-uuid");
      await expectDenied(ctx, U.SA, null);
    });
  });
});

// ===========================================================================
// 14. 토큰 모양
// ===========================================================================

type Jwt = { header: Record<string, unknown>; claims: Record<string, unknown>; valid: boolean };
function decodeJwt(token: string): Jwt {
  const [h, c, s] = token.split(".");
  if (!h || !c || !s) throw new Error("JWT 세 부분이 아니다");
  const json = (part: string) =>
    JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
  const valid = verify(
    "RSA-SHA256",
    Buffer.from(`${h}.${c}`),
    createPublicKey(SIGNING_PUBLIC_KEY_PEM),
    Buffer.from(s, "base64url"),
  );
  return { header: json(h), claims: json(c), valid };
}

describe("#76 14 NFR-04 토큰은 RS256, kid = MUX_SIGNING_KEY_ID, aud v, sub = storage_key, 1시간 이내 만료", () => {
  it.each<[string, string, string]>([
    ["연습 영상(학생A·PA1)", U.SA, V.PA1],
    ["예시 영상(학생G·EX2)", U.SG, V.EX2],
  ])("NFR-04 %s", async (_label, caller, video) => {
    await world(async (ctx) => {
      const now = new Date();
      const result = await ctx.play(caller, video, { now });
      expect(result).toMatchObject({ ok: true });
      if (!result.ok) return;
      const jwt = decodeJwt(result.token);
      expect(jwt.valid).toBe(true);
      expect(jwt.header).toMatchObject({ alg: "RS256", kid: ENV.MUX_SIGNING_KEY_ID });
      expect(jwt.claims.sub).toBe(storageKeyOf(video));
      expect(jwt.claims.aud).toBe("v");
      const exp = jwt.claims.exp as number;
      expect(typeof exp).toBe("number");
      const nowSec = Math.floor(now.getTime() / 1000);
      expect(exp).toBeGreaterThan(nowSec);
      expect(exp).toBeLessThanOrEqual(nowSec + 3600 + 5);
      expect(result.url).toBe(
        `https://stream.mux.com/${storageKeyOf(video)}.m3u8?token=${result.token}`,
      );
    });
  });

  it("NFR-04 영상마다 sub가 다르다(다른 영상 토큰으로 재생할 수 없음)", async () => {
    await world(async (ctx) => {
      const a = await ctx.play(U.SA, V.PA1);
      const b = await ctx.play(U.SA, V.PA2);
      if (!a.ok || !b.ok) throw new Error("두 영상 모두 토큰을 받아야 한다");
      expect(decodeJwt(a.token).claims.sub).not.toBe(decodeJwt(b.token).claims.sub);
    });
  });
});

// ===========================================================================
// 5. 비밀값 없음(재생 쪽)
// ===========================================================================

describe("#76 5 NFR-04 Mux 서명 비밀값이 없으면 video-playback은 not_configured이고 아무것도 바꾸지 않는다", () => {
  it.each<[string, Env]>([
    ["MUX_SIGNING_KEY_ID 없음", envWithout("MUX_SIGNING_KEY_ID")],
    ["MUX_SIGNING_PRIVATE_KEY 없음", envWithout("MUX_SIGNING_PRIVATE_KEY")],
    ["MUX_SIGNING_PRIVATE_KEY 빈 글자", { ...ENV, MUX_SIGNING_PRIVATE_KEY: "" }],
    ["비밀값 전부 없음", {}],
  ])("NFR-04 %s → not_configured", async (_label, env) => {
    await world(async (ctx) => {
      const before = await snapshot(ctx.tx);
      const result = await ctx.play(U.SA, V.PA1, { env });
      expect(result).toMatchObject({ ok: false, error: "not_configured" });
      expect(await snapshot(ctx.tx)).toEqual(before);
    });
  });
});
