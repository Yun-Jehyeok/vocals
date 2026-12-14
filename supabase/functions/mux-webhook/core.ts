// Mux 웹훅 서버 함수의 핵심 처리 (이슈 #76, 팀장 결정 2026-12-11 #76 (2)(3), docs/erd.md 5장 "업로드·재생",
// docs/tech-stack.md 3.3 "Mux 연결 방식"(웹훅), HW-08, HW-09, NFR-04)
//
// Deno 진입점(index.ts)과 나눈다. 이 파일은 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
//
// - 서명: 헤더 mux-signature "t=<unix 초>,v1=<hex>", v1 = HMAC-SHA256(MUX_WEBHOOK_SECRET, `${t}.${rawBody}`).
//   MUX_WEBHOOK_SECRET이 없으면 not_configured, 서명이 틀리거나 |now - t| > 300초면 invalid_signature. 둘 다 아무것도 바꾸지 않는다.
// - 행은 videos.id = passthrough이고 upload_status = uploading일 때만 바꾼다. ready·failed는 다시 바뀌지 않는다.
//   - video.asset.ready: 길이(@vocals/shared allowedVideoDurationSec)가 허용되고 signed 재생 ID가 있으면
//     ready + duration_sec + storage_key(signed 재생 ID). 아니면 failed로 두고 Mux 자산을 지운다(HW-08).
//   - video.asset.errored, video.upload.errored, video.upload.cancelled(취소·시간 초과) → failed (HW-09)
// - 모르는 passthrough(uuid 모양이 아닌 것 포함)·다루지 않는 이벤트는 바꾸지 않고 { ok: true }(Mux가 다시 보내지 않게).
// - 자산 삭제는 행을 바꾸는 트랜잭션 안에서 한다. 삭제가 실패하거나(upstream_failed) MUX_TOKEN_ID·MUX_TOKEN_SECRET이
//   없으면(not_configured) 행을 되돌려 Mux가 웹훅을 다시 보낼 때 다시 처리한다.
// - 로그(CLAUDE.md 보안, NFR-04: 토큰·인증 헤더·웹훅 비밀값·서명·영상/자산/재생/업로드/사용자 id·passthrough·이메일은 남기지 않는다)
//   - 이 이벤트로 uploading → failed가 확정되면(트랜잭션이 끝난 뒤) 이유 종류 한 줄을 console.warn으로 남긴다(이슈 #132):
//     asset_errored <Mux data.errors.type, _shared/mux.ts shortMuxType 규칙, 없거나 이상하면 unknown>(errors.messages는 남기지 않는다),
//     upload_errored, upload_cancelled(취소·시간 초과), duration_out_of_range <반올림한 정수 초, 길이가 없으면 unknown>,
//     no_signed_playback_id. 길이와 재생 ID가 함께 문제면 duration_out_of_range 하나만 남긴다.
//     이미 끝난 행이거나 자산 삭제가 실패해 되돌리면 남기지 않는다(다시 보낸 웹훅에서 남긴다).
//   - 자산 삭제(Mux API)가 실패하면 원인 한 줄을 console.error로 남긴다(이슈 #126): HTTP 상태 코드와 Mux error.type,
//     또는 timeout·network.
import { allowedVideoDurationSec } from "@vocals/shared";
import {
  MUX_API,
  MUX_TIMEOUT_MS,
  constantTimeEqual,
  hmacSha256Hex,
  isObject,
  isUuid,
  logMuxFetchFailure,
  logMuxHttpFailure,
  muxBasicAuth,
  requireEnv,
  shortMuxType,
} from "../_shared/mux.ts";
import type { FetchLike, MuxEnv, VideoDb, VideoSql } from "../_shared/mux.ts";

export type { FetchLike, MuxEnv, VideoDb, VideoSql } from "../_shared/mux.ts";

export const MUX_WEBHOOK_ERROR_CODES = [
  "invalid_signature",
  "not_configured",
  "invalid_request",
  "upstream_failed",
] as const;
export type MuxWebhookErrorCode = (typeof MUX_WEBHOOK_ERROR_CODES)[number];

export type MuxWebhookResult = { ok: true } | { ok: false; error: MuxWebhookErrorCode };

export interface MuxWebhookInput {
  /** 받은 본문 그대로(서명 확인에 쓴다) */
  rawBody: string;
  /** 헤더 mux-signature 값. 없으면 null */
  signature: string | null;
  /** 지금 시각(서명 시각 비교). 진입점은 new Date()를 넘긴다 */
  now: Date;
}

/** 서명 시각 허용 범위(초): 5분 (tech-stack 3.3) */
export const WEBHOOK_TOLERANCE_SEC = 300;

class Rejected extends Error {
  constructor(readonly code: MuxWebhookErrorCode) {
    super(code);
  }
}

/** NFR-04: mux-signature 확인 */
async function verifySignature(
  secret: string,
  rawBody: string,
  header: string | null,
  now: Date,
): Promise<boolean> {
  if (typeof header !== "string") return false;
  let timestamp: string | null = null;
  const candidates: string[] = [];
  for (const part of header.split(",")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === "t") timestamp = value;
    else if (key === "v1") candidates.push(value.toLowerCase());
  }
  if (timestamp === null || !/^\d+$/.test(timestamp) || candidates.length === 0) return false;
  const t = Number(timestamp);
  if (Math.abs(now.getTime() / 1000 - t) > WEBHOOK_TOLERANCE_SEC) return false;
  const expected = await hmacSha256Hex(secret, `${timestamp}.${rawBody}`);
  let matched = false;
  for (const candidate of candidates) matched = constantTimeEqual(candidate, expected) || matched;
  return matched;
}

type Handled =
  | {
      kind: "ready";
      videoId: string;
      assetId: string | null;
      duration: unknown;
      playbackIds: unknown;
    }
  | { kind: "failed"; videoId: string; reason: string };

/** 다루는 이벤트면 대상 영상 id와 할 일. 아니면 null */
function classify(event: Record<string, unknown>): Handled | null {
  const data = isObject(event.data) ? event.data : null;
  if (!data) return null;
  const assetPassthrough = data.passthrough;
  const uploadPassthrough = isObject(data.new_asset_settings)
    ? data.new_asset_settings.passthrough
    : undefined;
  switch (event.type) {
    case "video.asset.ready":
      if (!isUuid(assetPassthrough)) return null;
      return {
        kind: "ready",
        videoId: assetPassthrough,
        assetId: typeof data.id === "string" && data.id !== "" ? data.id : null,
        duration: data.duration,
        playbackIds: data.playback_ids,
      };
    case "video.asset.errored": {
      if (!isUuid(assetPassthrough)) return null;
      // NFR-04: error type만 짧게 남긴다. errors.messages는 남기지 않는다.
      const type = shortMuxType(isObject(data.errors) ? data.errors.type : undefined);
      return { kind: "failed", videoId: assetPassthrough, reason: `asset_errored ${type}` };
    }
    case "video.upload.errored":
      return isUuid(uploadPassthrough)
        ? { kind: "failed", videoId: uploadPassthrough, reason: "upload_errored" }
        : null;
    case "video.upload.cancelled":
      return isUuid(uploadPassthrough)
        ? { kind: "failed", videoId: uploadPassthrough, reason: "upload_cancelled" }
        : null;
    default:
      return null;
  }
}

/** NFR-04: storage_key는 signed 재생 ID다(public 재생 ID는 쓰지 않는다) */
function signedPlaybackId(playbackIds: unknown): string | null {
  if (!Array.isArray(playbackIds)) return null;
  for (const p of playbackIds) {
    if (isObject(p) && p.policy === "signed" && typeof p.id === "string" && p.id !== "")
      return p.id;
  }
  return null;
}

/** 길이가 벗어난 자산을 지운다(HW-08). 이미 없으면(404) 지운 것으로 본다 */
async function deleteAsset(fetchFn: FetchLike, env: MuxEnv, assetId: string): Promise<void> {
  const auth = requireEnv(env, ["MUX_TOKEN_ID", "MUX_TOKEN_SECRET"] as const);
  if (!auth) throw new Rejected("not_configured");
  let response: Response;
  try {
    response = await fetchFn(`${MUX_API}/video/v1/assets/${encodeURIComponent(assetId)}`, {
      method: "DELETE",
      signal: AbortSignal.timeout(MUX_TIMEOUT_MS),
      headers: { Authorization: muxBasicAuth(auth.MUX_TOKEN_ID, auth.MUX_TOKEN_SECRET) },
    });
  } catch (error) {
    logMuxFetchFailure("delete_asset", error);
    throw new Rejected("upstream_failed");
  }
  if (!response.ok && response.status !== 404) {
    await logMuxHttpFailure("delete_asset", response);
    throw new Rejected("upstream_failed");
  }
}

async function markFailed(tx: VideoSql, videoId: string): Promise<boolean> {
  const r = await tx.query<{ id: string }>(
    `update public.videos set upload_status = 'failed'
      where id = $1::uuid and upload_status = 'uploading'
      returning id`,
    [videoId],
  );
  return r.rows.length > 0;
}

/** 길이를 반올림한 정수 초(로그용). 숫자가 아니면 unknown */
function roundedSec(duration: unknown): string {
  return typeof duration === "number" && Number.isFinite(duration)
    ? `${Math.round(duration)}s`
    : "unknown";
}

/**
 * 이벤트를 행에 적용한다. 이번 이벤트로 uploading → failed가 됐으면 로그에 남길 이유를 돌려준다(아니면 null).
 * 이유에는 id·passthrough·Mux 메시지를 넣지 않는다(NFR-04).
 */
async function apply(
  tx: VideoSql,
  deps: { env: MuxEnv; fetch: FetchLike },
  h: Handled,
): Promise<string | null> {
  if (h.kind === "failed") return (await markFailed(tx, h.videoId)) ? h.reason : null;
  const durationSec = typeof h.duration === "number" ? allowedVideoDurationSec(h.duration) : null;
  const playbackId = signedPlaybackId(h.playbackIds);
  if (durationSec !== null && playbackId !== null) {
    await tx.query(
      `update public.videos
          set upload_status = 'ready', duration_sec = $2::int, storage_key = $3::text
        where id = $1::uuid and upload_status = 'uploading'`,
      [h.videoId, durationSec, playbackId],
    );
    return null;
  }
  // HW-08: 길이가 벗어났거나(또는 볼 수 있는 재생 ID가 없으면) failed로 두고 자산을 지운다.
  // 이번 이벤트로 uploading → failed가 된 때만 지운다(이미 끝난 행에는 손대지 않는다).
  const changed = await markFailed(tx, h.videoId);
  if (!changed) return null;
  if (h.assetId) await deleteAsset(deps.fetch, deps.env, h.assetId);
  return durationSec === null
    ? `duration_out_of_range ${roundedSec(h.duration)}`
    : "no_signed_playback_id";
}

/** Mux 웹훅 (이슈 #76 완료 조건 6~10) */
export async function muxWebhook(
  deps: { db: VideoDb; env: MuxEnv; fetch: FetchLike },
  input: MuxWebhookInput,
): Promise<MuxWebhookResult> {
  const config = requireEnv(deps.env, ["MUX_WEBHOOK_SECRET"] as const);
  if (!config) return { ok: false, error: "not_configured" };
  if (
    typeof input.rawBody !== "string" ||
    !(await verifySignature(config.MUX_WEBHOOK_SECRET, input.rawBody, input.signature, input.now))
  )
    return { ok: false, error: "invalid_signature" };

  let event: unknown;
  try {
    event = JSON.parse(input.rawBody);
  } catch {
    return { ok: false, error: "invalid_request" };
  }
  if (!isObject(event)) return { ok: false, error: "invalid_request" };

  const handled = classify(event);
  if (!handled) return { ok: true };

  try {
    const failedReason = await deps.db.transaction((tx) => apply(tx, deps, handled));
    // 이슈 #132: 트랜잭션이 끝난 뒤(failed 확정) 이유 한 줄. 자산 삭제 실패(#126 console.error)와 섞이지 않게 warn으로 남긴다.
    if (failedReason !== null) console.warn(`[mux] webhook video failed: ${failedReason}`);
    return { ok: true };
  } catch (error) {
    if (error instanceof Rejected) return { ok: false, error: error.code };
    throw error;
  }
}
