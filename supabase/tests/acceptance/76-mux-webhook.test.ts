// 인수 테스트: 이슈 #76 영상 업로드·재생(Mux) — 완료 조건 6~10(서버 함수 mux-webhook)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #76 완료 조건 6~10, 팀장 결정 2026-12-11 #76 (2)(3), docs/erd.md 5장 "업로드·재생",
//   docs/tech-stack.md 3.3 "Mux 연결 방식"(웹훅), PRD HW-08, HW-09, NFR-04
//
// 계약은 76-fixture.ts 머리말. 요약:
//   muxWebhook({ db, env, fetch }, { rawBody, signature: "t=<초>,v1=<hex HMAC-SHA256(secret, `${t}.${rawBody}`)>", now })
//     → { ok: true } | { ok: false, error }
// 이벤트 본문은 Mux 웹훅 모양을 따른다: { type, id, created_at, object: { type, id }, data: { … } }.
// 판정 대상 행은 준비 작업으로 만든 uploading 행(76-fixture.ts insertUploading)이다.
// 개발 전에는 core.ts가 없어 모두 실패한다. 정상이다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ENV,
  TK,
  U,
  V,
  asService,
  assetIdOf,
  createBundle76Db,
  envWithout,
  inTx,
  insertUploading,
  loadMuxWebhook,
  muxDouble,
  postgresJsRunner,
  savepointDb,
  signWebhook,
  snapshot,
  uuid76,
} from "./76-fixture.ts";
import type { Env, MuxDouble, Setup, WebhookResult } from "./76-fixture.ts";

let db: PGlite;
beforeAll(async () => {
  db = await createBundle76Db();
});
afterAll(async () => {
  await db?.close();
});

const NOW = new Date("2026-12-14T15:00:00+09:00");
/** 판정 대상: T1의 예시 영상 업로드 중, 학생A의 연습 영상 업로드 중 */
const VID = { EX: uuid76(101), PR: uuid76(102) } as const;
const setupUploading: Setup = async (tx) => {
  await insertUploading(VID.EX, U.T1, "example", null)(tx);
  await insertUploading(VID.PR, U.SA, "practice", TK.A)(tx);
};

type Ctx = {
  tx: Transaction;
  mux: MuxDouble;
  send: (
    event: unknown,
    o?: { at?: Date; now?: Date; secret?: string; env?: Env; signature?: string | null },
  ) => Promise<WebhookResult>;
  video: (id: string) => Promise<VideoRow | undefined>;
};
type VideoRow = {
  upload_status: string;
  duration_sec: number | null;
  storage_key: string | null;
  purpose: string;
  owner_id: string;
  ticket_id: string | null;
};

async function world<T>(
  fn: (ctx: Ctx) => Promise<T>,
  o: { setup?: Setup; driver?: "pglite" | "postgres.js" } = {},
): Promise<T> {
  const muxWebhook = await loadMuxWebhook();
  return inTx(
    db,
    async (tx) => {
      const mux = muxDouble();
      const videoDb = savepointDb(
        tx,
        o.driver === "postgres.js" ? postgresJsRunner(tx) : undefined,
      );
      return fn({
        tx,
        mux,
        send: async (event, s = {}) => {
          const rawBody = JSON.stringify(event);
          const signature =
            s.signature !== undefined
              ? s.signature
              : signWebhook(rawBody, s.at ?? NOW, s.secret ?? ENV.MUX_WEBHOOK_SECRET);
          const result = await muxWebhook(
            { db: videoDb, env: s.env ?? ENV, fetch: mux.fetch },
            { rawBody, signature, now: s.now ?? NOW },
          );
          await asService(tx);
          return result;
        },
        video: async (id) => {
          await asService(tx);
          return (
            await tx.query<VideoRow>(
              `select upload_status::text, duration_sec, storage_key, purpose::text, owner_id, ticket_id
                 from public.videos where id = $1`,
              [id],
            )
          ).rows[0];
        },
      });
    },
    o.setup ?? setupUploading,
  );
}

let eventSeq = 0;
const envelope = (type: string, objectType: "asset" | "upload", data: Record<string, unknown>) => ({
  type,
  id: `qa76-event-${++eventSeq}`,
  created_at: NOW.toISOString(),
  environment: { name: "Development", id: "qa76env" },
  object: { type: objectType, id: data.id },
  data,
});
const playbackIdFor = (videoId: string) => `qa76pb${videoId.slice(-6)}`;
/** video.asset.ready (signed 재생 ID 하나) */
const assetReady = (videoId: string, duration: number, extra: Record<string, unknown> = {}) => {
  const pid = playbackIdFor(videoId);
  return envelope("video.asset.ready", "asset", {
    id: assetIdOf(pid),
    status: "ready",
    duration,
    passthrough: videoId,
    upload_id: `qa76up-${videoId.slice(-4)}`,
    playback_ids: [{ id: pid, policy: "signed" }],
    video_quality: "basic",
    max_resolution_tier: "1080p",
    ...extra,
  });
};
const assetErrored = (videoId: string) =>
  envelope("video.asset.errored", "asset", {
    id: `asset-err-${videoId.slice(-4)}`,
    status: "errored",
    passthrough: videoId,
    errors: { type: "invalid_input", messages: ["QA 대역"] },
  });
const uploadEvent = (
  type: "video.upload.errored" | "video.upload.cancelled",
  videoId: string,
  status: string,
) =>
  envelope(type, "upload", {
    id: `qa76up-${videoId.slice(-4)}`,
    status,
    timeout: 3600,
    new_asset_settings: { passthrough: videoId, playback_policies: ["signed"] },
    ...(type === "video.upload.errored"
      ? { error: { type: "invalid_file", message: "QA 대역" } }
      : {}),
  });

const deletes = (mux: MuxDouble) =>
  mux.calls.filter((c) => c.method === "DELETE" && c.path.startsWith("/video/v1/assets/"));

// ===========================================================================
// 6. 자산 준비 → ready
// ===========================================================================

describe("#76 6 HW-09 올바른 서명의 '자산 준비' 이벤트(길이 1~300초, 반올림)면 uploading 행이 ready가 된다", () => {
  it.each<[string, "pglite" | "postgres.js"]>([
    ["PGlite", "pglite"],
    ["postgres.js 직렬화", "postgres.js"],
  ])(
    "HW-09 예시 영상 41.6초 → ready, duration_sec 42, storage_key = signed 재생 ID (%s)",
    async (_l, driver) => {
      await world(
        async (ctx) => {
          const result = await ctx.send(assetReady(VID.EX, 41.6));
          expect(result).toMatchObject({ ok: true });
          expect(await ctx.video(VID.EX)).toMatchObject({
            upload_status: "ready",
            duration_sec: 42,
            storage_key: playbackIdFor(VID.EX),
            purpose: "example",
            owner_id: U.T1,
          });
          expect(deletes(ctx.mux)).toHaveLength(0);
        },
        { driver },
      );
    },
  );

  it("HW-09 연습 영상도 같다(ticket_id는 그대로 TK.A)", async () => {
    await world(async (ctx) => {
      expect(await ctx.send(assetReady(VID.PR, 120.2))).toMatchObject({ ok: true });
      expect(await ctx.video(VID.PR)).toMatchObject({
        upload_status: "ready",
        duration_sec: 120,
        storage_key: playbackIdFor(VID.PR),
        ticket_id: TK.A,
      });
    });
  });

  it("HW-09 다른 행은 바뀌지 않는다", async () => {
    await world(async (ctx) => {
      const other = await ctx.video(VID.PR);
      await ctx.send(assetReady(VID.EX, 30));
      expect(await ctx.video(VID.PR)).toEqual(other);
    });
  });

  it("NFR-04 public 재생 ID가 함께 있어도 storage_key는 signed 재생 ID다", async () => {
    await world(async (ctx) => {
      const event = assetReady(VID.EX, 30, {
        playback_ids: [
          { id: "qa76publicpb", policy: "public" },
          { id: playbackIdFor(VID.EX), policy: "signed" },
        ],
      });
      await ctx.send(event);
      expect((await ctx.video(VID.EX))?.storage_key).toBe(playbackIdFor(VID.EX));
    });
  });

  it.each([
    [0.5, 1],
    [1, 1],
    [299.5, 300],
    [300, 300],
    [300.4, 300],
  ])("HW-08 길이 %s초 → ready, duration_sec %s", async (raw, rounded) => {
    await world(async (ctx) => {
      await ctx.send(assetReady(VID.EX, raw));
      expect(await ctx.video(VID.EX)).toMatchObject({
        upload_status: "ready",
        duration_sec: rounded,
      });
      expect(deletes(ctx.mux)).toHaveLength(0);
    });
  });
});

// ===========================================================================
// 7. 길이 벗어남 → failed + 자산 삭제
// ===========================================================================

describe("#76 7 HW-08 반올림한 길이가 300초를 넘거나 1초 미만이면 failed이고 Mux 자산 삭제를 요청한다", () => {
  it.each([300.5, 301, 312.75, 0.4, 0.1])(
    "HW-08 길이 %s초 → failed, 자산 삭제 요청",
    async (raw) => {
      await world(async (ctx) => {
        const event = assetReady(VID.EX, raw);
        expect(await ctx.send(event)).toMatchObject({ ok: true });
        const row = await ctx.video(VID.EX);
        expect(row?.upload_status).toBe("failed");
        expect(row?.duration_sec).toBeNull();
        const del = deletes(ctx.mux);
        expect(del).toHaveLength(1);
        expect(del[0]?.path).toBe(`/video/v1/assets/${event.data.id as string}`);
        const basic = `Basic ${Buffer.from(`${ENV.MUX_TOKEN_ID}:${ENV.MUX_TOKEN_SECRET}`).toString("base64")}`;
        expect(del[0]?.authorization).toBe(basic);
      });
    },
  );

  it("HW-08 경계: 300.4초는 ready(300), 300.5초는 failed", async () => {
    await world(async (ctx) => {
      await ctx.send(assetReady(VID.EX, 300.4));
      await ctx.send(assetReady(VID.PR, 300.5));
      expect(await ctx.video(VID.EX)).toMatchObject({ upload_status: "ready", duration_sec: 300 });
      expect((await ctx.video(VID.PR))?.upload_status).toBe("failed");
    });
  });
});

// ===========================================================================
// 8. 오류·취소·시간 초과 → failed
// ===========================================================================

describe("#76 8 HW-09 업로드 오류, 자산 오류, 업로드 취소·시간 초과 이벤트를 받으면 uploading 행이 failed가 된다", () => {
  it.each<[string, (id: string) => unknown]>([
    ["video.upload.errored", (id) => uploadEvent("video.upload.errored", id, "errored")],
    ["video.asset.errored", (id) => assetErrored(id)],
    [
      "video.upload.cancelled(취소)",
      (id) => uploadEvent("video.upload.cancelled", id, "cancelled"),
    ],
    [
      "video.upload.cancelled(시간 초과 timed_out)",
      (id) => uploadEvent("video.upload.cancelled", id, "timed_out"),
    ],
  ])("HW-09 %s → failed", async (_label, make) => {
    await world(async (ctx) => {
      expect(await ctx.send(make(VID.PR))).toMatchObject({ ok: true });
      expect(await ctx.video(VID.PR)).toMatchObject({
        upload_status: "failed",
        duration_sec: null,
        storage_key: null,
      });
    });
  });
});

// ===========================================================================
// 9. 서명 거절
// ===========================================================================

describe("#76 9 NFR-04 서명이 틀리거나 5분보다 오래됐거나 MUX_WEBHOOK_SECRET이 없으면 거절하고 아무것도 바꾸지 않는다", () => {
  const sec = 1000;
  it.each<[string, Parameters<Ctx["send"]>[1]]>([
    ["다른 비밀값으로 서명", { secret: "qa76-wrong-secret" }],
    ["서명 헤더 없음", { signature: null }],
    ["서명 헤더 모양이 틀림", { signature: "v1=deadbeef" }],
    ["서명 시각이 5분 1초 전", { at: new Date(NOW.getTime() - 301 * sec) }],
    ["서명 시각이 10분 전", { at: new Date(NOW.getTime() - 600 * sec) }],
    ["MUX_WEBHOOK_SECRET 없음", { env: envWithout("MUX_WEBHOOK_SECRET") }],
    ["MUX_WEBHOOK_SECRET 빈 글자", { env: { ...ENV, MUX_WEBHOOK_SECRET: "" } }],
  ])("NFR-04 %s → 거절", async (_label, opts) => {
    await world(async (ctx) => {
      const before = await snapshot(ctx.tx);
      const result = await ctx.send(assetReady(VID.EX, 30), opts);
      expect(result.ok).toBe(false);
      expect(await snapshot(ctx.tx)).toEqual(before);
      expect(ctx.mux.calls).toHaveLength(0);
    });
  });

  it("NFR-04 본문을 바꾸면(서명은 원래 본문 것) 거절", async () => {
    await world(async (ctx) => {
      const before = await snapshot(ctx.tx);
      const original = JSON.stringify(assetReady(VID.EX, 30));
      const signature = signWebhook(original, NOW);
      const result = await ctx.send(assetReady(VID.EX, 31), { signature });
      expect(result.ok).toBe(false);
      expect(await snapshot(ctx.tx)).toEqual(before);
    });
  });

  it("NFR-04 서명 시각이 4분 59초 전이면 받아들인다(경계)", async () => {
    await world(async (ctx) => {
      const result = await ctx.send(assetReady(VID.EX, 30), {
        at: new Date(NOW.getTime() - 299 * sec),
      });
      expect(result).toMatchObject({ ok: true });
      expect((await ctx.video(VID.EX))?.upload_status).toBe("ready");
    });
  });

  it("NFR-04 거절은 실제 저장 행에도 손대지 않는다(이미 ready인 준비 데이터 영상 EX1 포함)", async () => {
    await world(async (ctx) => {
      const before = await snapshot(ctx.tx);
      await ctx.send(assetErrored(V.EX1), { secret: "qa76-wrong-secret" });
      expect(await snapshot(ctx.tx)).toEqual(before);
    });
  });
});

// ===========================================================================
// 10. 이미 끝난 행·모르는 영상·다루지 않는 이벤트
// ===========================================================================

describe("#76 10 HW-09 ready·failed 행은 다시 바뀌지 않고, 모르는 passthrough·다루지 않는 이벤트는 성공으로 답한다", () => {
  it("HW-09 같은 '자산 준비'가 다시 와도(길이·재생 ID가 달라도) 그대로", async () => {
    await world(async (ctx) => {
      await ctx.send(assetReady(VID.EX, 41.6));
      const first = await ctx.video(VID.EX);
      expect(await ctx.send(assetReady(VID.EX, 41.6))).toMatchObject({ ok: true });
      expect(await ctx.video(VID.EX)).toEqual(first);
      expect(
        await ctx.send(
          assetReady(VID.EX, 99, { playback_ids: [{ id: "qa76otherpb", policy: "signed" }] }),
        ),
      ).toMatchObject({ ok: true });
      expect(await ctx.video(VID.EX)).toEqual(first);
    });
  });

  it("HW-09 ready 행에 오류·취소 이벤트가 와도 그대로(자산 삭제도 하지 않음)", async () => {
    await world(async (ctx) => {
      await ctx.send(assetReady(VID.EX, 41.6));
      const first = await ctx.video(VID.EX);
      await ctx.send(assetErrored(VID.EX));
      await ctx.send(uploadEvent("video.upload.cancelled", VID.EX, "cancelled"));
      expect(await ctx.video(VID.EX)).toEqual(first);
      expect(deletes(ctx.mux)).toHaveLength(0);
    });
  });

  it("HW-09 failed 행에 '자산 준비'(허용 길이)가 와도 failed 그대로", async () => {
    await world(async (ctx) => {
      await ctx.send(uploadEvent("video.upload.errored", VID.PR, "errored"));
      const first = await ctx.video(VID.PR);
      expect(first?.upload_status).toBe("failed");
      expect(await ctx.send(assetReady(VID.PR, 30))).toMatchObject({ ok: true });
      expect(await ctx.video(VID.PR)).toEqual(first);
    });
  });

  it("HW-09 준비 데이터의 ready 영상(EX1)·failed 영상(PA_FAILED)에 이벤트가 와도 그대로", async () => {
    await world(async (ctx) => {
      const before = await snapshot(ctx.tx);
      await ctx.send(assetReady(V.EX1, 30));
      await ctx.send(assetErrored(V.EX1));
      await ctx.send(assetReady(V.PA_FAILED, 30));
      expect(await snapshot(ctx.tx)).toEqual(before);
    });
  });

  it.each<[string, unknown]>([
    ["없는 영상 id", assetReady(uuid76(999), 30)],
    ["uuid 모양이 아닌 passthrough", assetReady("not-a-uuid", 30)],
    [
      "passthrough 없음",
      {
        ...assetReady(VID.EX, 30),
        data: { ...assetReady(VID.EX, 30).data, passthrough: undefined },
      },
    ],
    [
      "다루지 않는 이벤트 video.asset.created",
      envelope("video.asset.created", "asset", {
        id: "asset-x",
        status: "preparing",
        passthrough: uuid76(101),
      }),
    ],
    [
      "다루지 않는 이벤트 video.upload.asset_created",
      envelope("video.upload.asset_created", "upload", {
        id: "qa76up-x",
        asset_id: "asset-x",
        status: "asset_created",
        new_asset_settings: { passthrough: uuid76(101) },
      }),
    ],
    [
      "다루지 않는 이벤트 video.asset.static_renditions.ready",
      envelope("video.asset.static_renditions.ready", "asset", {
        id: "asset-x",
        passthrough: uuid76(101),
      }),
    ],
  ])("HW-09 %s → ok, 아무것도 바꾸지 않음", async (_label, event) => {
    await world(async (ctx) => {
      const before = await snapshot(ctx.tx);
      expect(await ctx.send(event)).toMatchObject({ ok: true });
      expect(await snapshot(ctx.tx)).toEqual(before);
    });
  });
});

// ===========================================================================
// QA 판정 단계 추가 (#76)
// - 7: failed와 자산 삭제는 함께 일어난다(erd 5장 "길이가 벗어나면 failed로 두고 Mux 자산을 지운다").
//   삭제가 실패하면 성공으로 답하지 않는다(Mux가 다시 보내게). 다시 온 이벤트에서 삭제가 되면 failed다.
// - 6·NFR-04: storage_key는 signed 재생 ID다(erd 5장, tech-stack 3.3 "public 재생 ID를 만들지 않음").
//   signed 재생 ID가 없는 자산은 ready가 되지 않고 public 재생 ID가 storage_key에 들어가지 않는다.
// ===========================================================================

describe("#76 7 HW-08 길이가 벗어난 자산의 삭제가 실패하면 성공으로 답하지 않고, 다시 온 이벤트에서 지우고 failed가 된다", () => {
  it("HW-08 삭제 500 → ok 아님, 행은 uploading 그대로 → 같은 이벤트 재전송(삭제 성공) → failed, 삭제 요청 2번", async () => {
    const failing = { failDeletes: true };
    await world(async (ctx) => {
      const mux = muxDouble(failing);
      // 대역을 바꿔 끼운 world: ctx.send는 ctx.mux를 쓰므로 같은 대역을 직접 부른다
      const muxWebhook = await loadMuxWebhook();
      const videoDb = savepointDb(ctx.tx);
      const event = assetReady(VID.EX, 312.75);
      const rawBody = JSON.stringify(event);
      const send = async () => {
        const r = await muxWebhook(
          { db: videoDb, env: ENV, fetch: mux.fetch },
          { rawBody, signature: signWebhook(rawBody, NOW, ENV.MUX_WEBHOOK_SECRET), now: NOW },
        );
        await asService(ctx.tx);
        return r;
      };
      const first = await send();
      expect(first.ok).toBe(false);
      expect((await ctx.video(VID.EX))?.upload_status).toBe("uploading");
      expect(deletes(mux)).toHaveLength(1);

      failing.failDeletes = false;
      expect(await send()).toMatchObject({ ok: true });
      expect((await ctx.video(VID.EX))?.upload_status).toBe("failed");
      expect(deletes(mux)).toHaveLength(2);
      expect(deletes(mux)[1]?.path).toBe(
        `/video/v1/assets/${encodeURIComponent(assetIdOf(playbackIdFor(VID.EX)))}`,
      );
    });
  });
});

describe("#76 6 NFR-04 signed 재생 ID가 없는 '자산 준비'는 ready가 되지 않고 public 재생 ID를 저장하지 않는다", () => {
  it.each<[string, unknown]>([
    ["public 재생 ID만", [{ id: "qa76public1", policy: "public" }]],
    ["재생 ID 없음", []],
  ])("NFR-04 %s → ready 아님, storage_key 비어 있음", async (_label, playbackIds) => {
    await world(async (ctx) => {
      expect(await ctx.send(assetReady(VID.EX, 41.6, { playback_ids: playbackIds }))).toMatchObject(
        { ok: true },
      );
      const row = await ctx.video(VID.EX);
      expect(row?.upload_status).not.toBe("ready");
      expect(row?.storage_key).toBeNull();
    });
  });
});
