// 영상 재생 토큰 서버 함수의 핵심 처리 (이슈 #76, 팀장 결정 2026-12-11 #76 (4), docs/erd.md 5장 "숙제 영상은 … 볼 수 있다"·
// "업로드·재생", docs/tech-stack.md 3.3 "재생(NFR-04)", HW-05, HW-12, HW-14, NFR-04, ADM-02)
//
// Deno 진입점(index.ts)과 나눈다. 이 파일은 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
//
// - 입력은 video_id뿐이다. 토큰을 주는 사람(erd 5장 열람 기준에서 운영자를 뺀 것, 팀장 결정 #76 (4)):
//   - 올린 사람(예시 영상의 트레이너, 연습 영상의 학생. 제출 전·후 모두)
//   - 예시 영상: 그 영상이 붙은 숙제의 대상 학생(보관함에서 숨긴 뒤에도, HW-05)
//   - 연습 영상: 그 영상이 붙은 제출의 숙제 트레이너(정지 트레이너 포함, ADM-02). 제출 전에는 주지 않는다.
//   운영자에게는 주지 않는다(파일럿에 운영자 로그인 없음, ADM-07 재생은 운영자 화면 이슈). 프로필 영상(TRN-07)은 범위 밖이다.
// - ready이고 storage_key가 있으며 purge_after가 지나지 않은(now < purge_after) 영상만. 없음·볼 수 없음·ready 아님·
//   purge_after 지남은 구분하지 않고 not_found(영상이 있는지 드러내지 않는다).
// - 토큰: RS256 JWT, 헤더 kid = MUX_SIGNING_KEY_ID, sub = storage_key(signed 재생 ID), aud = "v", exp = now + 1시간.
//   주소: https://stream.mux.com/<storage_key>.m3u8?token=<토큰>. Mux API는 부르지 않는다.
// - MUX_SIGNING_KEY_ID·MUX_SIGNING_PRIVATE_KEY가 없으면 not_configured. DB를 바꾸지 않는다(읽기만).
// - 로그를 남기지 않는다(CLAUDE.md 보안).
import { isObject, isUuid, requireEnv, signRs256Jwt, signingKeyPkcs8 } from "../_shared/mux.ts";
import type { MuxEnv, VideoDb } from "../_shared/mux.ts";

export type { MuxEnv, VideoDb, VideoSql } from "../_shared/mux.ts";

export const VIDEO_PLAYBACK_ERROR_CODES = [
  "unauthenticated",
  "not_found",
  "forbidden",
  "invalid_request",
  "not_configured",
] as const;
export type VideoPlaybackErrorCode = (typeof VIDEO_PLAYBACK_ERROR_CODES)[number];

export type VideoPlaybackResult =
  { ok: true; url: string; token: string } | { ok: false; error: VideoPlaybackErrorCode };

export interface VideoPlaybackInput {
  /** 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null */
  callerId: string | null;
  /** { video_id } */
  body: unknown;
  /** 지금 시각(purge_after 비교·토큰 발급 시각). 진입점은 new Date()를 넘긴다 */
  now: Date;
}

/** 재생 토큰 유효 시간(초): 1시간 (tech-stack 3.3) */
export const PLAYBACK_TOKEN_TTL_SEC = 3600;

/** 영상 재생 토큰 (이슈 #76 완료 조건 5·11~14) */
export async function videoPlayback(
  deps: { db: VideoDb; env: MuxEnv },
  input: VideoPlaybackInput,
): Promise<VideoPlaybackResult> {
  const callerId = input.callerId;
  if (!isUuid(callerId)) return { ok: false, error: "unauthenticated" };

  // NFR-04: 서명 비밀값이 없으면 토큰을 만들지 않는다
  const signing = requireEnv(deps.env, ["MUX_SIGNING_KEY_ID", "MUX_SIGNING_PRIVATE_KEY"] as const);
  if (!signing) return { ok: false, error: "not_configured" };

  const body = input.body;
  if (!isObject(body) || typeof body.video_id !== "string")
    return { ok: false, error: "invalid_request" };
  const videoId = body.video_id;
  if (!isUuid(videoId)) return { ok: false, error: "not_found" };

  const r = await deps.db.query<{ storage_key: string }>(
    `select v.storage_key
       from public.videos v
      where v.id = $1::uuid
        and v.purpose in ('example', 'practice')
        and v.upload_status = 'ready'
        and v.storage_key is not null
        and (v.purge_after is null or v.purge_after > $3::timestamptz)
        and (
          v.owner_id = $2::uuid
          or (
            v.purpose = 'example'
            and exists (
              select 1
                from public.homework_videos hv
                join public.homework_targets t on t.homework_id = hv.homework_id
               where hv.video_id = v.id
                 and t.student_id = $2::uuid
            )
          )
          or (
            v.purpose = 'practice'
            and exists (
              select 1
                from public.submissions s
                join public.homeworks h on h.id = s.homework_id
               where s.video_id = v.id
                 and h.trainer_id = $2::uuid
            )
          )
        )`,
    [videoId, callerId, input.now.toISOString()],
  );
  const storageKey = r.rows[0]?.storage_key;
  if (!storageKey) return { ok: false, error: "not_found" };

  const nowSec = Math.floor(input.now.getTime() / 1000);
  const token = await signRs256Jwt(
    signingKeyPkcs8(signing.MUX_SIGNING_PRIVATE_KEY),
    signing.MUX_SIGNING_KEY_ID,
    { sub: storageKey, aud: "v", exp: nowSec + PLAYBACK_TOKEN_TTL_SEC },
  );
  return {
    ok: true,
    url: `https://stream.mux.com/${encodeURIComponent(storageKey)}.m3u8?token=${token}`,
    token,
  };
}
