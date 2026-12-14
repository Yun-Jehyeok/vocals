// 인수 테스트: 이슈 132(버그, 원래 이슈 76) mux-webhook이 uploading 행을 failed로 바꿀 때 이유 종류를 로그 한 줄로 남긴다
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 132 완료 조건 1~4, PRD HW-08(길이 제한), HW-09(오류·취소 → failed), NFR-04(비밀값·개인정보를 남기지 않는다),
//   이슈 76 계약(76-fixture.ts 머리말), 이슈 126 로그 판정 방식(126-mux-failure-log.test.ts)
//
// 판정 방법(76·126과 같다): 테스트마다 바깥 트랜잭션을 열고 되돌린다. Mux는 가짜 fetch(muxDouble)로 대신한다.
//   console.log·info·warn·error·debug를 감시한다. 로그 형식(레벨·접두어·순서)은 개발이 고른다. 판정:
//   - 이유 낱말(이슈 그대로): asset_errored, upload_errored, upload_cancelled, duration_out_of_range, no_signed_playback_id.
//   - uploading → failed가 되면 그 이유 낱말이 든 console 줄이 정확히 하나이고, 그 줄에 줄바꿈이 없고, 다른 이유 낱말은 없다.
//   - asset_errored는 Mux가 준 error type(data.errors.type)이 있으면 그 값도 그 줄에 있다(짧은 값일 때). error messages는 없다.
//   - duration_out_of_range는 Mux가 준 길이(초)를 반올림한 정수가 그 줄에 있다(소수 그대로는 없다).
//   - 어떤 console 출력에도 영상 id(= passthrough)·자산 id·재생 id·업로드 id·토큰(MUX_TOKEN_ID·MUX_TOKEN_SECRET·Basic 값)·
//     웹훅 비밀값·서명 값·사용자 id·이메일이 없다.
//   - 응답·상태 변경·자산 삭제는 그대로다: { ok: true }, 행 failed, 길이·재생 ID 문제면 자산 DELETE 한 번, 오류·취소면 Mux 호출 없음.
//   - ready로 바뀔 때와 무시하는 이벤트는 로그를 남기지 않아도 된다(판정하지 않는다).
// 지금 코드는 failed로 바꿀 때 로그를 남기지 않아 로그 판정 테스트가 실패한다. 응답·상태·삭제 판정은 통과한다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ENV,
  TK,
  U,
  asService,
  inTx,
  insertUploading,
  loadMuxWebhook,
  muxDouble,
  createBundle76Db,
  savepointDb,
  signWebhook,
  uuid76,
} from "./76-fixture.ts";
import type { MuxDouble, Setup, WebhookResult } from "./76-fixture.ts";

let db: PGlite;
let emails: string[] = [];
beforeAll(async () => {
  db = await createBundle76Db();
  emails = (
    await db.query<{ email: string }>(
      `select email from auth.users where id = any($1::uuid[]) and email is not null`,
      [[U.T1, U.SA]],
    )
  ).rows.map((r) => r.email);
});
afterAll(async () => {
  await db?.close();
});

// ---------------------------------------------------------------------------
// console 감시 (126과 같다)
// ---------------------------------------------------------------------------

const LEVELS = ["log", "info", "warn", "error", "debug"] as const;
type Level = (typeof LEVELS)[number];
let logs: { level: Level; line: string }[] = [];
const show = (v: unknown): string => {
  if (typeof v === "string") return v;
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
};
beforeEach(() => {
  logs = [];
  for (const level of LEVELS)
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logs.push({ level, line: args.map(show).join(" ") });
    });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const REASONS = [
  "asset_errored",
  "upload_errored",
  "upload_cancelled",
  "duration_out_of_range",
  "no_signed_playback_id",
] as const;
type Reason = (typeof REASONS)[number];

/** 이유 낱말이 든 console 줄 */
const reasonLines = () =>
  logs.filter(({ line }) => REASONS.some((r) => line.includes(r))).map(({ line }) => line);

// ---------------------------------------------------------------------------
// 이벤트 (76-mux-webhook.test.ts와 같은 모양)
// ---------------------------------------------------------------------------

const NOW = new Date("2026-12-14T14:09:00Z");
const VID = { EX: uuid76(1321), PR: uuid76(1322) } as const;
const setupUploading: Setup = async (tx) => {
  await insertUploading(VID.EX, U.T1, "example", null)(tx);
  await insertUploading(VID.PR, U.SA, "practice", TK.A)(tx);
};

let eventSeq = 0;
const envelope = (type: string, objectType: "asset" | "upload", data: Record<string, unknown>) => ({
  type,
  id: `qa132-event-${++eventSeq}`,
  created_at: NOW.toISOString(),
  environment: { name: "Development", id: "qa132env" },
  object: { type: objectType, id: data.id },
  data,
});
const playbackIdFor = (videoId: string) => `qa132pb${videoId.slice(-6)}`;
const assetIdFor = (videoId: string) => `qa132asset${videoId.slice(-6)}`;
const uploadIdFor = (videoId: string) => `qa132up${videoId.slice(-6)}`;
const PUBLIC_PB = "qa132publicpb";

const assetReady = (videoId: string, duration: unknown, extra: Record<string, unknown> = {}) =>
  envelope("video.asset.ready", "asset", {
    id: assetIdFor(videoId),
    status: "ready",
    duration,
    passthrough: videoId,
    upload_id: uploadIdFor(videoId),
    playback_ids: [{ id: playbackIdFor(videoId), policy: "signed" }],
    video_quality: "basic",
    max_resolution_tier: "1080p",
    ...extra,
  });
const ERROR_MESSAGE = "qa132 secret-ish message about the input file";
const assetErrored = (videoId: string, errors: unknown) =>
  envelope("video.asset.errored", "asset", {
    id: assetIdFor(videoId),
    status: "errored",
    passthrough: videoId,
    upload_id: uploadIdFor(videoId),
    ...(errors === undefined ? {} : { errors }),
  });
const uploadEvent = (
  type: "video.upload.errored" | "video.upload.cancelled",
  videoId: string,
  status: string,
) =>
  envelope(type, "upload", {
    id: uploadIdFor(videoId),
    status,
    timeout: 3600,
    cors_origin: "*",
    new_asset_settings: { passthrough: videoId, playback_policies: ["signed"] },
    ...(type === "video.upload.errored"
      ? { error: { type: "invalid_file", message: ERROR_MESSAGE } }
      : {}),
  });

type Sent = {
  result: WebhookResult;
  status: string | undefined;
  deletes: string[];
  calls: number;
  signature: string;
};

async function send(event: unknown, videoId: string, mux: MuxDouble = muxDouble()): Promise<Sent> {
  const muxWebhook = await loadMuxWebhook();
  return inTx(
    db,
    async (tx: Transaction) => {
      const rawBody = JSON.stringify(event);
      const signature = signWebhook(rawBody, NOW);
      const result = await muxWebhook(
        { db: savepointDb(tx), env: ENV, fetch: mux.fetch },
        { rawBody, signature, now: NOW },
      );
      await asService(tx);
      const status = (
        await tx.query<{ s: string }>(
          `select upload_status::text as s from public.videos where id = $1`,
          [videoId],
        )
      ).rows[0]?.s;
      return {
        result,
        status,
        deletes: mux.calls
          .filter((c) => c.method === "DELETE" && c.path.startsWith("/video/v1/assets/"))
          .map((c) => c.path),
        calls: mux.calls.length,
        signature,
      };
    },
    setupUploading,
  );
}

/** 어떤 console 출력에도 있으면 안 되는 글자 */
function forbiddenTexts(videoId: string, signature: string, extra: string[] = []): string[] {
  const basic = Buffer.from(`${ENV.MUX_TOKEN_ID}:${ENV.MUX_TOKEN_SECRET}`).toString("base64");
  const v1 = signature.split("v1=")[1] ?? "";
  return [
    videoId,
    videoId.replace(/-/g, ""),
    VID.EX,
    VID.PR,
    assetIdFor(videoId),
    playbackIdFor(videoId),
    uploadIdFor(videoId),
    PUBLIC_PB,
    ENV.MUX_TOKEN_ID,
    ENV.MUX_TOKEN_SECRET,
    basic,
    ENV.MUX_WEBHOOK_SECRET,
    signature,
    v1,
    "Authorization",
    "authorization",
    "Basic",
    U.T1,
    U.SA,
    TK.A,
    ...emails,
    ...extra,
  ].filter((t) => t !== "");
}

function expectNoSecrets(videoId: string, signature: string, extra: string[] = []) {
  for (const { level, line } of logs)
    for (const text of forbiddenTexts(videoId, signature, extra))
      expect(line.includes(text), `console.${level}에 "${text}"가 있다: ${line}`).toBe(false);
}

/** 이유 한 줄 판정: 그 이유 낱말이 든 줄이 정확히 하나, 줄바꿈 없음, 다른 이유 낱말 없음. 그 줄을 돌려준다 */
function expectReasonLine(reason: Reason): string {
  const lines = reasonLines();
  expect(lines, `이유 낱말이 든 console 줄 하나 (${reason})`).toHaveLength(1);
  const line = lines[0] as string;
  expect(line).toContain(reason);
  expect(line).not.toMatch(/[\r\n]/);
  for (const other of REASONS) if (other !== reason) expect(line).not.toContain(other);
  return line;
}

/** 반올림한 정수 초가 낱말로 있다(앞뒤가 숫자·소수점이 아니다) */
const hasInt = (line: string, n: number) => new RegExp(`(^|[^0-9.])${n}(?![0-9.])`).test(line);

// ===========================================================================
// 1·3. 응답·상태 변경·자산 삭제는 그대로다 (지금도 통과해야 한다)
// ===========================================================================

type Case = { label: string; reason: Reason; videoId: string; event: unknown; deletes: 0 | 1 };
const CASES: Case[] = [
  {
    label: "video.asset.errored(error type invalid_input)",
    reason: "asset_errored",
    videoId: VID.PR,
    event: assetErrored(VID.PR, { type: "invalid_input", messages: [ERROR_MESSAGE] }),
    deletes: 0,
  },
  {
    label: "video.asset.errored(errors 없음)",
    reason: "asset_errored",
    videoId: VID.PR,
    event: assetErrored(VID.PR, undefined),
    deletes: 0,
  },
  {
    label: "video.upload.errored",
    reason: "upload_errored",
    videoId: VID.PR,
    event: uploadEvent("video.upload.errored", VID.PR, "errored"),
    deletes: 0,
  },
  {
    label: "video.upload.cancelled(취소)",
    reason: "upload_cancelled",
    videoId: VID.EX,
    event: uploadEvent("video.upload.cancelled", VID.EX, "cancelled"),
    deletes: 0,
  },
  {
    label: "video.upload.cancelled(시간 초과 timed_out)",
    reason: "upload_cancelled",
    videoId: VID.PR,
    event: uploadEvent("video.upload.cancelled", VID.PR, "timed_out"),
    deletes: 0,
  },
  {
    label: "video.asset.ready 길이 312.75초",
    reason: "duration_out_of_range",
    videoId: VID.EX,
    event: assetReady(VID.EX, 312.75),
    deletes: 1,
  },
  {
    label: "video.asset.ready 길이 300.5초",
    reason: "duration_out_of_range",
    videoId: VID.PR,
    event: assetReady(VID.PR, 300.5),
    deletes: 1,
  },
  {
    label: "video.asset.ready 길이 0.4초",
    reason: "duration_out_of_range",
    videoId: VID.PR,
    event: assetReady(VID.PR, 0.4),
    deletes: 1,
  },
  {
    label: "video.asset.ready public 재생 ID만",
    reason: "no_signed_playback_id",
    videoId: VID.EX,
    event: assetReady(VID.EX, 41.6, { playback_ids: [{ id: PUBLIC_PB, policy: "public" }] }),
    deletes: 1,
  },
  {
    label: "video.asset.ready 재생 ID 빈 배열",
    reason: "no_signed_playback_id",
    videoId: VID.PR,
    event: assetReady(VID.PR, 41.6, { playback_ids: [] }),
    deletes: 1,
  },
  {
    label: "video.asset.ready 재생 ID 없음",
    reason: "no_signed_playback_id",
    videoId: VID.PR,
    event: assetReady(VID.PR, 41.6, { playback_ids: undefined }),
    deletes: 1,
  },
];
const byLabel = CASES.map((c) => [c.label, c] as const);

describe("132 3 HW-08 HW-09 mux-webhook: failed로 바꿀 때 응답·상태 변경·자산 삭제는 그대로다(76과 같다)", () => {
  it.each(byLabel)("HW-09 %s → ok, 행 failed, 자산 삭제 횟수 그대로", async (_label, c) => {
    const sent = await send(c.event, c.videoId);
    expect(sent.result).toEqual({ ok: true });
    expect(sent.status).toBe("failed");
    expect(sent.deletes).toHaveLength(c.deletes);
    if (c.deletes === 0) expect(sent.calls).toBe(0);
  });
});

// ===========================================================================
// 1·2. 이유 종류 한 줄, id·비밀값 없음
// ===========================================================================

describe("132 1·2 NFR-04 HW-09 mux-webhook: uploading → failed면 이유 종류를 console 한 줄로 남기고 id·비밀값은 남기지 않는다", () => {
  it.each(byLabel)(
    "NFR-04 %s → 이유 낱말 한 줄, 영상·자산·재생·업로드 id·passthrough·토큰·서명·이메일 없음",
    async (_label, c) => {
      const sent = await send(c.event, c.videoId);
      expectReasonLine(c.reason);
      expectNoSecrets(c.videoId, sent.signature, [ERROR_MESSAGE]);
    },
  );
});

describe("132 1 NFR-04 HW-09 asset_errored: Mux가 준 error type을 짧게 함께 남긴다", () => {
  it("HW-09 errors.type invalid_input → 그 줄에 asset_errored와 invalid_input, messages 없음", async () => {
    await send(assetErrored(VID.PR, { type: "invalid_input", messages: [ERROR_MESSAGE] }), VID.PR);
    const line = expectReasonLine("asset_errored");
    expect(line).toContain("invalid_input");
    expect(line).not.toContain(ERROR_MESSAGE);
  });

  it("HW-09 errors 없음 → asset_errored 한 줄(error type 없이도 남긴다)", async () => {
    await send(assetErrored(VID.PR, undefined), VID.PR);
    expectReasonLine("asset_errored");
  });

  it.each<[string, unknown]>([
    ["줄바꿈 주입", "invalid_input\n[mux] upload_cancelled"],
    ["아주 긴 값(200자)", `x${"y".repeat(199)}`],
    ["이메일 모양", "qa132-leak@example.test"],
  ])(
    "NFR-04 errors.type %s → 한 줄 그대로(줄바꿈 없음), 그 값을 통째로 남기지 않음",
    async (_label, type) => {
      const sent = await send(assetErrored(VID.PR, { type, messages: [ERROR_MESSAGE] }), VID.PR);
      const line = expectReasonLine("asset_errored");
      expect(line).not.toContain(type as string);
      expectNoSecrets(VID.PR, sent.signature, [ERROR_MESSAGE, "qa132-leak@example.test"]);
    },
  );
});

describe("132 1 HW-08 duration_out_of_range: Mux가 준 길이를 반올림한 초를 함께 남긴다", () => {
  it.each<[number, number]>([
    [312.75, 313],
    [300.5, 301],
    [0.4, 0],
    [3600.2, 3600],
  ])(
    "HW-08 길이 %f초 → duration_out_of_range 한 줄에 %i, 소수 그대로는 없음",
    async (raw, rounded) => {
      await send(assetReady(VID.EX, raw), VID.EX);
      const line = expectReasonLine("duration_out_of_range");
      expect(hasInt(line, rounded), `"${line}"에 반올림한 초 ${rounded}`).toBe(true);
      if (!Number.isInteger(raw)) expect(line).not.toContain(String(raw));
    },
  );
});

describe("132 1 NFR-04 no_signed_playback_id: 길이는 맞지만 signed 재생 ID가 없으면 그 이유를 남긴다", () => {
  it("NFR-04 길이 41.6초, public 재생 ID만 → no_signed_playback_id 한 줄, duration_out_of_range 아님, public 재생 ID 없음", async () => {
    const sent = await send(
      assetReady(VID.EX, 41.6, { playback_ids: [{ id: PUBLIC_PB, policy: "public" }] }),
      VID.EX,
    );
    expectReasonLine("no_signed_playback_id");
    expectNoSecrets(VID.EX, sent.signature);
  });
});

// ===========================================================================
// QA 판정 추가(개발 뒤): 경계값
//   - Mux가 준 길이가 숫자가 아니면(문자열·null·없음) 그래도 duration_out_of_range 한 줄이고, 그 값을 그대로 적지 않는다.
//   - 길이 300.4초(반올림 300, 허용 안)는 ready이고 이유 낱말이 든 줄이 없다(실패가 아닌데 실패 로그를 남기지 않는다).
//   - 자산 삭제가 실패해 행을 되돌리면(uploading 그대로) 이유 줄이 없고, 삭제 실패 원인 console.error 한 줄만 남는다.
//   - 이미 failed·ready인 행에 다시 실패 이벤트가 오면(uploading → failed가 아니다) 이유 줄이 없고 상태는 그대로다.
// ===========================================================================

describe("132 1 HW-08 QA 경계값: Mux가 준 길이가 숫자가 아니어도 duration_out_of_range 한 줄", () => {
  it.each<[string, unknown]>([
    ["문자열 312.75", "312.75"],
    ["null", null],
    ["없음", undefined],
  ])(
    "HW-08 길이 %s → ok, 행 failed, 자산 삭제 한 번, duration_out_of_range 한 줄",
    async (_l, d) => {
      const sent = await send(assetReady(VID.EX, d), VID.EX);
      expect(sent.result).toEqual({ ok: true });
      expect(sent.status).toBe("failed");
      expect(sent.deletes).toHaveLength(1);
      const line = expectReasonLine("duration_out_of_range");
      expect(line).not.toContain("312.75");
      expectNoSecrets(VID.EX, sent.signature);
    },
  );
});

describe("132 3 HW-08 QA 경계값: 길이 300.4초(반올림 300)는 ready이고 이유 줄이 없다", () => {
  it("HW-08 길이 300.4초 → ready, 자산 삭제 없음, 이유 낱말 줄 없음", async () => {
    const sent = await send(assetReady(VID.PR, 300.4), VID.PR);
    expect(sent.result).toEqual({ ok: true });
    expect(sent.status).toBe("ready");
    expect(sent.deletes).toHaveLength(0);
    expect(reasonLines()).toHaveLength(0);
  });
});

describe("132 1·3 NFR-04 HW-08 QA 경계값: 자산 삭제가 실패해 되돌리면 이유 줄 없이 삭제 실패 한 줄만", () => {
  it.each<[string, unknown, Reason]>([
    ["길이 312.75초", 312.75, "duration_out_of_range"],
    ["public 재생 ID만", 41.6, "no_signed_playback_id"],
  ])(
    "HW-08 %s + 자산 삭제 500 → upstream_failed, 행 uploading, 이유 줄 없음, console.error 한 줄",
    async (_l, d, _r) => {
      const extra = d === 41.6 ? { playback_ids: [{ id: PUBLIC_PB, policy: "public" }] } : {};
      const sent = await send(
        assetReady(VID.EX, d, extra),
        VID.EX,
        muxDouble({ failDeletes: true }),
      );
      expect(sent.result).toEqual({ ok: false, error: "upstream_failed" });
      expect(sent.status).toBe("uploading");
      expect(reasonLines()).toHaveLength(0);
      expect(logs.filter((l) => l.level === "error")).toHaveLength(1);
      expectNoSecrets(VID.EX, sent.signature);
    },
  );
});

/** 같은 트랜잭션에서 첫 이벤트로 행을 끝낸 뒤 로그를 비우고 두 번째 이벤트를 보낸다 */
async function sendAfter(first: unknown, second: unknown, videoId: string) {
  const muxWebhook = await loadMuxWebhook();
  return inTx(
    db,
    async (tx: Transaction) => {
      const mux = muxDouble();
      const deps = { db: savepointDb(tx), env: ENV, fetch: mux.fetch };
      const firstBody = JSON.stringify(first);
      await muxWebhook(deps, {
        rawBody: firstBody,
        signature: signWebhook(firstBody, NOW),
        now: NOW,
      });
      logs = [];
      const callsBefore = mux.calls.length;
      const rawBody = JSON.stringify(second);
      const signature = signWebhook(rawBody, NOW);
      const result = await muxWebhook(deps, { rawBody, signature, now: NOW });
      await asService(tx);
      const status = (
        await tx.query<{ s: string }>(
          `select upload_status::text as s from public.videos where id = $1`,
          [videoId],
        )
      ).rows[0]?.s;
      return { result, status, calls: mux.calls.length - callsBefore, signature };
    },
    setupUploading,
  );
}

describe("132 1·3 HW-09 QA 경계값: 이미 끝난 행에 다시 온 실패 이벤트는 이유 줄을 남기지 않는다", () => {
  it.each<[string, unknown, unknown, string]>([
    [
      "failed 뒤 asset.errored",
      uploadEvent("video.upload.cancelled", VID.PR, "cancelled"),
      assetErrored(VID.PR, { type: "invalid_input", messages: [ERROR_MESSAGE] }),
      "failed",
    ],
    [
      "failed 뒤 길이 312.75초 asset.ready",
      assetErrored(VID.PR, undefined),
      assetReady(VID.PR, 312.75),
      "failed",
    ],
    [
      "ready 뒤 upload.errored",
      assetReady(VID.PR, 41.6),
      uploadEvent("video.upload.errored", VID.PR, "errored"),
      "ready",
    ],
  ])(
    "HW-09 %s → ok, 상태 그대로, Mux 호출 없음, 이유 줄 없음",
    async (_l, first, second, after) => {
      const sent = await sendAfter(first, second, VID.PR);
      expect(sent.result).toEqual({ ok: true });
      expect(sent.status).toBe(after);
      expect(sent.calls).toBe(0);
      expect(reasonLines()).toHaveLength(0);
      expectNoSecrets(VID.PR, sent.signature, [ERROR_MESSAGE]);
    },
  );
});
