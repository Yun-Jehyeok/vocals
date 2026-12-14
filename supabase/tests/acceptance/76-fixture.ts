// 인수 테스트 #76 영상 업로드·재생(Mux)의 준비 데이터, 서버 함수를 부르는 장치, Mux 대역. QA가 쓴다. 개발은 고치지 않는다.
//
// 사람·수강권·회차·숙제·영상은 #35 준비 데이터(35-fixture.ts createBundle4Db, 그 아래 #32)를 그대로 쓴다.
//   T1 = 트레이너(approved), T2 = 다른 트레이너(approved), 운영자 = seed admin
//   학생A(SA) = T1 1:1 정기권 TK.A(+ 일회권 TK.AS), 학생G(SG)·학생H(SH) = T1 그룹반 R1(TK.G·TK.H),
//   학생B(SB) = T2의 학생, 학생C(SC) = T1과의 수강권 끝남
//   HW1 = LS.A1(학생A 1:1, 참여 수강권 TK.A)에 학생A, HW2 = R1 회차에 학생G·학생H, HW3 = 같은 회차에 학생G만
//   영상: EX1(HW1)·EX2(HW2)·EX3(HW3)·EX_HIDDEN(숨김, HW2)·EX_FREE(어디에도 안 붙음)·EX_UPLOADING·EX_T2,
//         PA1(학생A, 제출 SUB.A1=HW1)·PA2(학생A, 제출 전)·PA_UPLOADING·PA_FAILED, PG1(학생G, 제출 SUB.G=HW2)·PG2(제출 전),
//         PH1(학생H, 제출 SUB.H)·PC1(학생C, 제출, purge_after 2026-06-01 — 지났다)·PB(학생B)
//   ready 영상의 storage_key는 `b4-<영상 id>`다.
// 그 위에 이번에 더하는 것: 승인 대기 트레이너(TP)·거절 트레이너(TR)(프로필만, 수강 관계 없음).
//
// ---------------------------------------------------------------------------
// 서버 함수 계약 (이슈 #76, 팀장 결정 2026-12-11 #76 (1)~(5), docs/erd.md 5장 "업로드·재생", docs/tech-stack.md 3.3
// "Mux 연결 방식". 함수 이름은 문서에 있다. 내보내기 이름·입력 키·결과·오류 코드는 문서가 정하지 않아 QA가 정했다.
// 다르게 하려면 `[질문] 받는 역할: QA`)
// ---------------------------------------------------------------------------
// #73·#79·#81·#82와 같은 구조: supabase/functions/<이름>/index.ts(Deno 진입점, HTTP·연결·Deno.env·지금 시각만)와
// core.ts(Deno 전역·npm:·jsr: 가져오기 없이 Node(vitest)에서 import 된다). 세 core.ts가 다음을 내보낸다.
//
//   interface VideoSql { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> }
//   interface VideoDb extends VideoSql { transaction<T>(fn: (tx: VideoSql) => Promise<T>): Promise<T> }  // fn이 던지면 전부 되돌린다
//   type MuxEnv = Partial<Record<"MUX_TOKEN_ID" | "MUX_TOKEN_SECRET" | "MUX_SIGNING_KEY_ID" | "MUX_SIGNING_PRIVATE_KEY"
//                               | "MUX_WEBHOOK_SECRET", string | undefined>>        // 진입점은 Deno.env.get 값을 넘긴다
//   type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>  // 진입점은 globalThis.fetch
//   db: 서버 권한(RLS를 거치지 않는) Postgres 연결. 테스트는 PGlite를 service_role로 넘긴다.
//
//   1) supabase/functions/create-video-upload/core.ts
//      export async function createVideoUpload(
//        deps: { db: VideoDb; env: MuxEnv; fetch: FetchLike },
//        input: { callerId: string | null; body: unknown },
//      ): Promise<{ ok: true; video_id: string; upload_url: string } | { ok: false; error: string }>
//      body: { purpose: "example" } | { purpose: "practice"; homework_id: uuid }. 다른 키(owner_id·ticket_id·upload_status 등)는 쓰지 않는다.
//      - Mux 호출: POST https://api.mux.com/video/v1/uploads, Basic 인증(MUX_TOKEN_ID:MUX_TOKEN_SECRET), JSON 본문
//        { new_asset_settings: { playback_policies: ["signed"] (또는 옛 이름 playback_policy), passthrough: <videos.id>,
//          video_quality: "basic", max_resolution_tier: "1080p" }, cors_origin: "*" } (이슈 #129). 응답 data.url이 upload_url이다.
//      - 오류 코드: unauthenticated(callerId 없음), forbidden(역할·상태가 안 됨), not_found(숙제가 없거나 대상이 아님),
//        invalid_request(body 모양), not_configured(MUX_TOKEN_ID·MUX_TOKEN_SECRET 없음), upstream_failed(Mux 오류).
//        거절 판정은 이 목록 안의 코드면 된다(forbidden·not_found 중 무엇을 쓰는지는 개발이 고른다).
//
//   2) supabase/functions/video-playback/core.ts
//      export async function videoPlayback(
//        deps: { db: VideoDb; env: MuxEnv },
//        input: { callerId: string | null; body: unknown; now: Date },
//      ): Promise<{ ok: true; url: string; token: string } | { ok: false; error: string }>
//      body: { video_id: uuid }. now = 지금 시각(purge_after 비교·토큰 발급 시각). 진입점은 new Date()를 넘긴다.
//      - 토큰: RS256 JWT. 헤더 kid = MUX_SIGNING_KEY_ID, 클레임 sub = storage_key, aud = "v", exp ≤ 발급 + 3600초.
//        MUX_SIGNING_PRIVATE_KEY는 Mux가 주는 그대로 "base64로 감싼 PEM(-----BEGIN RSA PRIVATE KEY-----, PKCS#1)"이다.
//        (WebCrypto importKey는 PKCS#8만 받으니 바꿔야 한다.) Mux API는 부르지 않는다.
//      - url = `https://stream.mux.com/<storage_key>.m3u8?token=<token>`
//      - 오류 코드: unauthenticated, not_found(없음·볼 수 없음·ready 아님·purge_after 지남 — 구분하지 않는다), forbidden,
//        invalid_request, not_configured(MUX_SIGNING_KEY_ID·MUX_SIGNING_PRIVATE_KEY 없음).
//
//   3) supabase/functions/mux-webhook/core.ts
//      export async function muxWebhook(
//        deps: { db: VideoDb; env: MuxEnv; fetch: FetchLike },
//        input: { rawBody: string; signature: string | null; now: Date },
//      ): Promise<{ ok: true } | { ok: false; error: string }>
//      - signature = 헤더 mux-signature 값 "t=<unix 초>,v1=<hex>", v1 = HMAC-SHA256(MUX_WEBHOOK_SECRET, `${t}.${rawBody}`).
//        서명이 틀리거나 |now - t| > 300초, MUX_WEBHOOK_SECRET 없음 → { ok: false } (코드 invalid_signature·not_configured), 아무것도 바꾸지 않음.
//      - 다루는 이벤트(본문 { type, data, … }):
//          video.asset.ready    data { id: <자산 id>, passthrough, duration: <초, 소수>, playback_ids: [{ id, policy }] }
//                               → 길이 허용(@vocals/shared allowedVideoDurationSec)이면 ready + duration_sec + storage_key(signed 재생 ID)
//                               → 아니면 failed + DELETE https://api.mux.com/video/v1/assets/<자산 id> (Basic 인증)
//          video.asset.errored  data { id, passthrough, … } → failed
//          video.upload.errored·video.upload.cancelled  data { id: <업로드 id>, status, new_asset_settings: { passthrough } } → failed
//            (시간 초과는 QA가 video.upload.cancelled + status "timed_out"으로 본다)
//        행은 upload_status = 'uploading'일 때만 바꾼다. 모르는 passthrough(uuid 모양이 아닌 것 포함)·다루지 않는 이벤트는 { ok: true }.
//
// 공유 규칙(@vocals/shared) 계약은 76-schema-shared.test.ts 머리말에 있다.
import { createHmac, generateKeyPairSync } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { SUPABASE_DIR } from "../helpers/db.ts";
import { HW, SUB, V, createBundle4Db } from "./35-fixture.ts";
import { LS, TK, U } from "./32-fixture.ts";

export { HW, LS, SUB, TK, U, V };
export { postgresJsRunner, savepointDb } from "./79-fixture.ts";

export const uuid76 = (n: number) => `00000000-0000-4000-8076-${String(n).padStart(12, "0")}`;

/** 이번에 더하는 트레이너 */
export const TR76 = {
  /** pending (승인 대기) */
  PENDING: uuid76(1),
  /** rejected (승인 거절) */
  REJECTED: uuid76(2),
} as const;

/** 준비 데이터의 ready 영상 storage_key (35-fixture.ts video()) */
export const storageKeyOf = (videoId: string) => `b4-${videoId}`;

const FIXTURE_SQL = `
insert into auth.users (id, email) values
  ('${TR76.PENDING}', 'qa76-pending@example.test'),
  ('${TR76.REJECTED}', 'qa76-rejected@example.test');
insert into public.users (id, role, nickname) values
  ('${TR76.PENDING}', 'trainer', '대기코치76'),
  ('${TR76.REJECTED}', 'trainer', '거절코치76');
insert into public.trainer_profiles (user_id, display_name, approval_status, is_pilot, listed) values
  ('${TR76.PENDING}', '대기 코치 76', 'pending', false, true),
  ('${TR76.REJECTED}', '거절 코치 76', 'rejected', false, true);
`;

/** #35 준비 데이터 + 이번 준비 데이터 */
export async function createBundle76Db(): Promise<PGlite> {
  const db = await createBundle4Db();
  try {
    await db.exec(FIXTURE_SQL);
  } catch (error) {
    await db.close();
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`#76 준비 데이터 적용 실패: ${message}`, { cause: error });
  }
  return db;
}

// ---------------------------------------------------------------------------
// 준비 작업 (바깥 트랜잭션 안, 관리자 권한으로)
// ---------------------------------------------------------------------------

export type Setup = (tx: Transaction) => Promise<void>;
const asAdmin = async (tx: Transaction, sql: string, params: unknown[]) => {
  await tx.exec("reset role");
  await tx.query(sql, params);
  await tx.exec("set local role service_role");
};
export const suspend =
  (trainerId: string): Setup =>
  (tx) =>
    asAdmin(
      tx,
      `update public.trainer_profiles set approval_status = 'suspended' where user_id = $1`,
      [trainerId],
    );
export const withdraw =
  (userId: string): Setup =>
  (tx) =>
    asAdmin(tx, `update public.users set status = 'withdrawn' where id = $1`, [userId]);
/** 영상 행을 그 상태로 바꾼다(관리자) */
export const setVideo =
  (videoId: string, values: Record<string, unknown>): Setup =>
  (tx) => {
    const keys = Object.keys(values);
    const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(", ");
    return asAdmin(tx, `update public.videos set ${sets} where id = $1`, [
      videoId,
      ...keys.map((k) => values[k]),
    ]);
  };
/** uploading 영상 행 하나를 만든다(관리자). 웹훅 판정용 */
export const insertUploading =
  (videoId: string, owner: string, purpose: "example" | "practice", ticket: string | null): Setup =>
  (tx) =>
    asAdmin(
      tx,
      `insert into public.videos (id, owner_id, purpose, upload_status, ticket_id) values ($1, $2, $3, 'uploading', $4)`,
      [videoId, owner, purpose, ticket],
    );

// ---------------------------------------------------------------------------
// 비밀값(테스트 전용, 실제 값이 아니다)
// ---------------------------------------------------------------------------

const keys = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
});
/** 토큰 검증용 공개 키(PEM) */
export const SIGNING_PUBLIC_KEY_PEM = keys.publicKey;

export const ENV = {
  MUX_TOKEN_ID: "qa76-token-id",
  MUX_TOKEN_SECRET: "qa76-token-secret",
  MUX_SIGNING_KEY_ID: "qa76SigningKeyId0001",
  /** Mux가 주는 모양: PKCS#1 PEM을 base64로 한 번 더 감싼 글자 */
  MUX_SIGNING_PRIVATE_KEY: Buffer.from(keys.privateKey, "utf8").toString("base64"),
  MUX_WEBHOOK_SECRET: "qa76-webhook-secret",
} as const;
export type Env = Partial<Record<keyof typeof ENV, string | undefined>>;
export const envWithout = (...names: (keyof typeof ENV)[]): Env => {
  const env: Env = { ...ENV };
  for (const n of names) delete env[n];
  return env;
};

/** 웹훅 서명 헤더 값 */
export function signWebhook(rawBody: string, at: Date, secret: string = ENV.MUX_WEBHOOK_SECRET) {
  const t = Math.floor(at.getTime() / 1000);
  const v1 = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  return `t=${t},v1=${v1}`;
}

// ---------------------------------------------------------------------------
// Mux API 대역 (fetch). 테스트 안에서만 쓴다(tech-stack 3.3).
// ---------------------------------------------------------------------------

export type MuxCall = {
  method: string;
  url: string;
  path: string;
  authorization: string | null;
  body: unknown;
};
export type MuxDouble = {
  fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  calls: MuxCall[];
  /** 업로드 만들기 응답의 url */
  uploadUrls: string[];
};

/**
 * options는 부를 때마다 읽는다(테스트 중에 바꿀 수 있다).
 * failUploads: 업로드 만들기 500. failUploadsWith: 업로드 만들기 응답을 바꾼다(네트워크 오류는 throw).
 * failDeletes: 자산 삭제 500.
 */
export function muxDouble(
  options: {
    failUploads?: boolean;
    failUploadsWith?: "throw" | "no_url" | "http_url";
    failDeletes?: boolean;
  } = {},
): MuxDouble {
  const calls: MuxCall[] = [];
  const uploadUrls: string[] = [];
  let seq = 0;
  const fetchFn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const req = input instanceof Request ? input : null;
    const url = req ? req.url : String(input);
    const method = (init?.method ?? req?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers ?? req?.headers ?? {});
    let rawBody: string | null = null;
    if (init?.body !== undefined && init.body !== null) rawBody = String(init.body);
    else if (req) rawBody = await req.text();
    let body: unknown = null;
    if (rawBody) {
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = rawBody;
      }
    }
    const parsed = new URL(url);
    calls.push({
      method,
      url,
      path: parsed.pathname,
      authorization: headers.get("authorization"),
      body,
    });
    const json = (status: number, payload: unknown) =>
      new Response(JSON.stringify(payload), {
        status,
        headers: { "content-type": "application/json" },
      });
    if (parsed.host !== "api.mux.com") return json(404, { error: { messages: ["not mux"] } });
    if (method === "POST" && parsed.pathname === "/video/v1/uploads") {
      if (options.failUploads) return json(500, { error: { type: "internal" } });
      if (options.failUploadsWith === "throw") throw new TypeError("network error (QA 대역)");
      if (options.failUploadsWith === "no_url")
        return json(201, { data: { id: "qa76up-nourl", status: "waiting" } });
      if (options.failUploadsWith === "http_url")
        return json(201, {
          data: { id: "qa76up-http", url: "http://storage.googleapis.com/x", status: "waiting" },
        });
      seq += 1;
      const uploadUrl = `https://storage.googleapis.com/qa76-mux-uploads/upload-${seq}?upload_id=qa76up${seq}`;
      uploadUrls.push(uploadUrl);
      const settings = (body as { new_asset_settings?: unknown } | null)?.new_asset_settings ?? {};
      return json(201, {
        data: {
          id: `qa76up${seq}`,
          url: uploadUrl,
          status: "waiting",
          timeout: 3600,
          new_asset_settings: settings,
          cors_origin: "*",
        },
      });
    }
    if (method === "DELETE" && /^\/video\/v1\/assets\/[^/]+$/.test(parsed.pathname)) {
      if (options.failDeletes) return json(500, { error: { type: "internal" } });
      return new Response(null, { status: 204 });
    }
    const playback = parsed.pathname.match(/^\/video\/v1\/playback-ids\/([^/]+)$/);
    if (method === "GET" && playback) {
      return json(200, {
        data: {
          id: playback[1],
          policy: "signed",
          object: { type: "asset", id: assetIdOf(playback[1] as string) },
        },
      });
    }
    return json(404, { error: { messages: ["QA 대역: 다루지 않는 Mux 요청"] } });
  };
  return { fetch: fetchFn, calls, uploadUrls };
}

/** 웹훅 이벤트의 재생 ID ↔ 자산 ID (대역의 playback-ids 응답과 같다) */
export const assetIdOf = (playbackId: string) => `asset-for-${playbackId}`;

// ---------------------------------------------------------------------------
// 서버 함수 불러오기
// ---------------------------------------------------------------------------

export type Sql = { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> };
export type VideoDb = Sql & { transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T> };
export type Failure = { ok: false; error: string; [key: string]: unknown };
export type UploadResult =
  { ok: true; video_id: string; upload_url: string; [key: string]: unknown } | Failure;
export type PlaybackResult =
  { ok: true; url: string; token: string; [key: string]: unknown } | Failure;
export type WebhookResult = { ok: true; [key: string]: unknown } | Failure;

export type CreateVideoUpload = (
  deps: { db: VideoDb; env: Env; fetch: MuxDouble["fetch"] },
  input: { callerId: string | null; body: unknown },
) => Promise<UploadResult>;
export type VideoPlayback = (
  deps: { db: VideoDb; env: Env },
  input: { callerId: string | null; body: unknown; now: Date },
) => Promise<PlaybackResult>;
export type MuxWebhook = (
  deps: { db: VideoDb; env: Env; fetch: MuxDouble["fetch"] },
  input: { rawBody: string; signature: string | null; now: Date },
) => Promise<WebhookResult>;

async function loadCore<T>(folder: string, exportName: string): Promise<T> {
  const path = join(SUPABASE_DIR, "functions", folder, "core.ts");
  let mod: Record<string, unknown>;
  try {
    mod = (await import(/* @vite-ignore */ pathToFileURL(path).href)) as Record<string, unknown>;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `서버 함수 핵심 처리(supabase/functions/${folder}/core.ts)를 가져오지 못했다 (이슈 #76): ${message}`,
      { cause: error },
    );
  }
  const fn = mod[exportName];
  if (typeof fn !== "function")
    throw new Error(`${folder}/core.ts가 ${exportName} 함수를 내보내지 않는다 (이슈 #76)`);
  return fn as T;
}
export const loadCreateVideoUpload = () =>
  loadCore<CreateVideoUpload>("create-video-upload", "createVideoUpload");
export const loadVideoPlayback = () => loadCore<VideoPlayback>("video-playback", "videoPlayback");
export const loadMuxWebhook = () => loadCore<MuxWebhook>("mux-webhook", "muxWebhook");

/** 판정에 쓰는 표(바뀌었는지 비교) */
export const ALL_TABLES = [
  "users",
  "trainer_profiles",
  "tickets",
  "homeworks",
  "homework_targets",
  "homework_videos",
  "videos",
  "submissions",
  "feedback_comments",
  "notifications",
] as const;

export async function snapshot(tx: Transaction | PGlite): Promise<Record<string, unknown>> {
  const parts = ALL_TABLES.map(
    (t) => `'${t}', (select coalesce(json_agg(x order by x::text), '[]') from public.${t} x)`,
  ).join(",\n");
  const r = await tx.query<{ s: Record<string, unknown> }>(
    `select json_build_object(${parts}) as s`,
  );
  return r.rows[0]?.s ?? {};
}

/** 바깥 트랜잭션 안에서 fn. 끝나면 항상 되돌린다. 준비 작업은 setup으로 */
export async function inTx<T>(
  db: PGlite,
  fn: (tx: Transaction) => Promise<T>,
  setup?: Setup,
): Promise<T> {
  let result: T | undefined;
  let failure: unknown;
  let failed = false;
  await db.transaction(async (tx) => {
    try {
      await tx.exec("set local role service_role");
      if (setup) await setup(tx);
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

/** 서버 함수가 역할·클레임을 바꿨어도 판정은 서버 권한으로 읽는다 */
export async function asService(tx: Transaction): Promise<void> {
  await tx.exec("reset role");
  await tx.query("select set_config('request.jwt.claims', '', true)");
  await tx.exec("set local role service_role");
}
