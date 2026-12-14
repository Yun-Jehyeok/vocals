// 인수 테스트: 이슈 #126(버그, 원래 이슈 #76) Mux 호출이 실패하면 서버 함수가 원인 한 줄을 로그로 남긴다
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #126 범위·완료 조건 1~4, PRD NFR-04(비밀값·개인정보를 남기지 않는다), HW-08, 이슈 #76 계약(76-fixture.ts 머리말)
//
// 대상 함수: Mux API를 부르는 core 둘
//   - create-video-upload (POST https://api.mux.com/video/v1/uploads)
//   - mux-webhook (길이가 벗어난 자산 DELETE https://api.mux.com/video/v1/assets/<id>, HW-08)
//   video-playback은 토큰을 직접 서명하고 Mux API를 부르지 않아 대상이 아니다(76-fixture.ts 계약 2).
//
// 판정 방법(#76과 같다): 테스트마다 바깥 트랜잭션을 열고 되돌린다. Mux는 가짜 fetch로 대신한다.
//   실패 종류: 401·403·400(Mux 오류 JSON { error: { type, messages } }), 500, 시간 초과(AbortSignal.timeout이 던지는
//   DOMException "TimeoutError"), 네트워크 오류(TypeError "fetch failed").
//   console.log·info·warn·error·debug를 감시한다. 판정:
//   - console.error가 정확히 한 번, 그 줄(인자를 공백으로 이은 글자)에 줄바꿈이 없다.
//   - HTTP 실패면 상태 코드와 Mux error.type이 그 줄에 있다. 시간 초과는 "timeout", 네트워크 오류는 "network"가 있다
//     (이슈 범위 "Mux HTTP 상태 코드(또는 timeout·network)"). 다른 종류의 이름과 섞이지 않는다.
//   - 어떤 console 출력에도 토큰(MUX_TOKEN_ID·MUX_TOKEN_SECRET·Basic 값)·"Authorization"·"Basic"·웹훅 비밀값·
//     업로드 주소·사용자 id·숙제 id·이메일이 없다.
//   - 결과는 그대로다: create-video-upload는 { ok: false, error: "upstream_failed" }이고 표가 부르기 전과 같다(행 되돌림).
//     mux-webhook은 { ok: false, error: "upstream_failed" }이고 행은 uploading 그대로다(#76 7 QA 판정 추가와 같다).
// 지금 코드는 로그를 남기지 않아(core.ts 머리말 "로그를 남기지 않는다") 로그 판정 테스트가 실패한다. 응답·되돌림 판정은 통과한다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ENV,
  HW,
  TK,
  U,
  asService,
  assetIdOf,
  createBundle76Db,
  inTx,
  insertUploading,
  loadCreateVideoUpload,
  loadMuxWebhook,
  muxDouble,
  savepointDb,
  signWebhook,
  snapshot,
  uuid76,
} from "./76-fixture.ts";
import type { MuxDouble, Setup } from "./76-fixture.ts";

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
// console 감시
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
const errorLines = () => logs.filter((l) => l.level === "error").map((l) => l.line);

// ---------------------------------------------------------------------------
// 실패하는 Mux 대역: 정한 요청만 실패시키고 나머지는 #76 대역(muxDouble)에 맡긴다
// ---------------------------------------------------------------------------

type Failure =
  | { kind: "http"; status: number; type: string; messages: string[] }
  | { kind: "timeout" }
  | { kind: "network" };

const FAILURES: [string, Failure][] = [
  [
    "401 unauthorized",
    { kind: "http", status: 401, type: "unauthorized", messages: ["Unauthorized request"] },
  ],
  [
    "403 forbidden",
    {
      kind: "http",
      status: 403,
      type: "forbidden",
      messages: ["This environment does not have access to this feature"],
    },
  ],
  [
    "400 invalid_parameters",
    {
      kind: "http",
      status: 400,
      type: "invalid_parameters",
      messages: ["max_resolution_tier is not supported on this plan"],
    },
  ],
  ["500 internal", { kind: "http", status: 500, type: "internal", messages: ["Internal error"] }],
  ["시간 초과", { kind: "timeout" }],
  ["네트워크 오류", { kind: "network" }],
];

function failingMux(
  failure: Failure,
  target: (method: string, path: string) => boolean,
): MuxDouble & { failed: number } {
  const base = muxDouble();
  const double = {
    calls: base.calls,
    uploadUrls: base.uploadUrls,
    failed: 0,
    fetch: async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = input instanceof Request ? input.url : String(input);
      const method = (
        init?.method ?? (input instanceof Request ? input.method : "GET")
      ).toUpperCase();
      const path = new URL(url).pathname;
      if (!target(method, path)) return base.fetch(input, init);
      double.failed += 1;
      base.calls.push({
        method,
        url,
        path,
        authorization: new Headers(init?.headers ?? {}).get("authorization"),
        body: null,
      });
      if (failure.kind === "timeout") throw new DOMException("Signal timed out.", "TimeoutError");
      if (failure.kind === "network") throw new TypeError("fetch failed");
      return new Response(
        JSON.stringify({ error: { type: failure.type, messages: failure.messages } }),
        { status: failure.status, headers: { "content-type": "application/json" } },
      );
    },
  };
  return double;
}

/** 어떤 console 출력에도 있으면 안 되는 글자 */
function forbiddenTexts(extra: string[] = []): string[] {
  const basic = Buffer.from(`${ENV.MUX_TOKEN_ID}:${ENV.MUX_TOKEN_SECRET}`).toString("base64");
  return [
    ENV.MUX_TOKEN_ID,
    ENV.MUX_TOKEN_SECRET,
    basic,
    ENV.MUX_WEBHOOK_SECRET,
    "Authorization",
    "authorization",
    "Basic",
    "storage.googleapis.com",
    "upload_id=",
    U.T1,
    U.SA,
    HW.HW1,
    ...emails,
    ...extra,
  ];
}

/** 원인 한 줄 판정 */
function expectCauseLine(failure: Failure, extraForbidden: string[] = []) {
  const lines = errorLines();
  expect(lines, "console.error 한 번").toHaveLength(1);
  const line = lines[0] as string;
  expect(line).not.toMatch(/[\r\n]/);
  if (failure.kind === "http") {
    expect(line).toContain(String(failure.status));
    expect(line).toContain(failure.type);
  } else if (failure.kind === "timeout") {
    expect(line).toMatch(/timeout/i);
    expect(line).not.toMatch(/network/i);
  } else {
    expect(line).toMatch(/network/i);
    expect(line).not.toMatch(/timeout/i);
  }
  expectNoSecrets(extraForbidden);
}

function expectNoSecrets(extraForbidden: string[] = []) {
  for (const { level, line } of logs)
    for (const text of forbiddenTexts(extraForbidden))
      expect(line.includes(text), `console.${level}에 "${text}"가 있다: ${line}`).toBe(false);
}

// ===========================================================================
// create-video-upload
// ===========================================================================

const EXAMPLE = { purpose: "example" };
const PRACTICE = { purpose: "practice", homework_id: HW.HW1 };
const isUploadCreate = (method: string, path: string) =>
  method === "POST" && path === "/video/v1/uploads";

async function callUpload(
  failure: Failure,
  callerId: string,
  body: unknown,
): Promise<{ result: unknown; same: boolean; failed: number }> {
  const createVideoUpload = await loadCreateVideoUpload();
  return inTx(db, async (tx: Transaction) => {
    const mux = failingMux(failure, isUploadCreate);
    const before = await snapshot(tx);
    const result = await createVideoUpload(
      { db: savepointDb(tx), env: ENV, fetch: mux.fetch },
      { callerId, body },
    );
    await asService(tx);
    const same = JSON.stringify(await snapshot(tx)) === JSON.stringify(before);
    return { result, same, failed: mux.failed };
  });
}

describe("#126 1·2 NFR-04 HW-08 create-video-upload: Mux 실패의 응답·되돌림은 그대로다(#76과 같다)", () => {
  it.each(FAILURES)(
    "NFR-04 %s → 예시(T1)·연습(학생A·HW1) 모두 502 upstream_failed, 표 그대로",
    async (_label, failure) => {
      for (const [caller, body] of [
        [U.T1, EXAMPLE],
        [U.SA, PRACTICE],
      ] as const) {
        const { result, same, failed } = await callUpload(failure, caller, body);
        expect(failed).toBe(1);
        expect(result).toEqual({ ok: false, error: "upstream_failed" });
        expect(same).toBe(true);
      }
    },
  );
});

describe("#126 1·2·3 NFR-04 HW-08 create-video-upload: Mux 실패 원인을 비밀값 없이 로그 한 줄로 남긴다", () => {
  it.each(FAILURES)(
    "NFR-04 %s → console.error 한 줄(상태 코드·error.type 또는 timeout·network), 토큰·Authorization·Basic·주소·id·이메일 없음 (예시, T1)",
    async (_label, failure) => {
      await callUpload(failure, U.T1, EXAMPLE);
      expectCauseLine(failure);
    },
  );

  it.each(FAILURES)(
    "NFR-04 %s → 연습 영상(학생A·HW1)도 같은 한 줄, 학생 id·숙제 id·수강권 id 없음",
    async (_label, failure) => {
      await callUpload(failure, U.SA, PRACTICE);
      expectCauseLine(failure, [TK.A]);
    },
  );
});

describe("#126 3 NFR-04 create-video-upload: 성공하면 업로드 주소·토큰을 로그에 남기지 않는다", () => {
  it("NFR-04 성공(T1 예시) → console 출력에 비밀값·업로드 주소·id 없음, console.error 없음", async () => {
    const createVideoUpload = await loadCreateVideoUpload();
    await inTx(db, async (tx) => {
      const mux = muxDouble();
      const result = await createVideoUpload(
        { db: savepointDb(tx), env: ENV, fetch: mux.fetch },
        { callerId: U.T1, body: EXAMPLE },
      );
      expect(result).toMatchObject({ ok: true });
      expect(errorLines()).toEqual([]);
      expectNoSecrets(mux.uploadUrls);
    });
  });
});

// ===========================================================================
// mux-webhook (길이가 벗어난 자산 삭제, HW-08)
// ===========================================================================

const NOW = new Date("2026-12-14T15:00:00+09:00");
const VID_EX = uuid76(126);
const PLAYBACK_ID = "qa126pbsigned";
const ASSET_ID = assetIdOf(PLAYBACK_ID);
const setupUploading: Setup = (tx) => insertUploading(VID_EX, U.T1, "example", null)(tx);
/** video.asset.ready, 길이 312.75초 — 허용 길이를 벗어나 failed + 자산 삭제(#76 7과 같은 값) */
const tooLongReady = {
  type: "video.asset.ready",
  id: "qa126-event-1",
  created_at: NOW.toISOString(),
  object: { type: "asset", id: ASSET_ID },
  data: {
    id: ASSET_ID,
    status: "ready",
    duration: 312.75,
    passthrough: VID_EX,
    upload_id: "qa126up",
    playback_ids: [{ id: PLAYBACK_ID, policy: "signed" }],
  },
};
const isAssetDelete = (method: string, path: string) =>
  method === "DELETE" && path.startsWith("/video/v1/assets/");

async function sendTooLong(failure: Failure) {
  const muxWebhook = await loadMuxWebhook();
  return inTx(
    db,
    async (tx: Transaction) => {
      const mux = failingMux(failure, isAssetDelete);
      const rawBody = JSON.stringify(tooLongReady);
      const result = await muxWebhook(
        { db: savepointDb(tx), env: ENV, fetch: mux.fetch },
        { rawBody, signature: signWebhook(rawBody, NOW), now: NOW },
      );
      await asService(tx);
      const status = (
        await tx.query<{ s: string }>(
          `select upload_status::text as s from public.videos where id = $1`,
          [VID_EX],
        )
      ).rows[0]?.s;
      return { result, status, failed: mux.failed };
    },
    setupUploading,
  );
}

describe("#126 1·2 NFR-04 HW-08 mux-webhook: 자산 삭제 실패의 응답·되돌림은 그대로다(#76 7과 같다)", () => {
  it.each(FAILURES)(
    "HW-08 %s → upstream_failed, 행은 uploading 그대로",
    async (_label, failure) => {
      const { result, status, failed } = await sendTooLong(failure);
      expect(failed).toBe(1);
      expect(result).toEqual({ ok: false, error: "upstream_failed" });
      expect(status).toBe("uploading");
    },
  );
});

describe("#126 1·2·3 NFR-04 HW-08 mux-webhook: 자산 삭제 실패 원인을 비밀값 없이 로그 한 줄로 남긴다", () => {
  it.each(FAILURES)(
    "NFR-04 %s → console.error 한 줄(상태 코드·error.type 또는 timeout·network), 토큰·Authorization·Basic·웹훅 비밀값·사용자 id·이메일 없음",
    async (_label, failure) => {
      await sendTooLong(failure);
      expectCauseLine(failure);
    },
  );
});
