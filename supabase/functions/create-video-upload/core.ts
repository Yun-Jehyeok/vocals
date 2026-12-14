// 영상 업로드 만들기 서버 함수의 핵심 처리 (이슈 #76, 팀장 결정 2026-12-11 #76 (1)(2)(5), docs/erd.md 5장 "업로드·재생",
// docs/tech-stack.md 3.3 "Mux 연결 방식", HW-04, HW-06, HW-12, HW-14, NFR-03, NFR-04, ADM-02, AUTH-07)
//
// Deno 진입점(index.ts)과 나눈다. 이 파일은 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
//
// - 입력은 purpose와(연습 영상이면) homework_id뿐이다. owner_id·ticket_id·upload_status 등은 보내도 쓰지 않는다.
// - 예시 영상(example): users.role = trainer, status = active, 트레이너 프로필 approved·suspended(정지 트레이너도 기존
//   학생에게 숙제를 낸다, ADM-02). ticket_id 없음.
// - 연습 영상(practice): users.role = student, status = active이고 그 숙제의 대상(homework_targets)인 학생.
//   ticket_id는 그 숙제 회차에서 그 학생 참여 행(session_attendees)의 수강권이다. 마감·수강권 상태는 보지 않는다(erd 5장).
//   숙제가 없거나 대상이 아니면 모두 같은 결과(not_found)로 끝내 숙제가 있는지 드러내지 않는다(HW-12).
// - profile(TRN-07)은 #76 범위가 아니라 만들지 않는다(invalid_request).
// - 한 트랜잭션에서 videos 행(uploading)을 만든 뒤 Mux direct upload를 만든다. Mux가 실패하면 행을 되돌린다(upstream_failed).
//   Mux 업로드 설정: 재생 정책 signed만, passthrough = videos.id(웹훅이 행을 찾는다), 화질 basic,
//   max_resolution_tier 1080p(Mux 허용 값 중 가장 낮은 값, 이슈 #129), 요청 최상위 cors_origin "*"(Mux 필수).
// - MUX_TOKEN_ID·MUX_TOKEN_SECRET이 없으면 not_configured이고 행을 만들지 않는다. 대역(mock)을 두지 않는다(NFR-04).
// - 로그는 Mux 호출이 실패했을 때 원인 한 줄만 console.error로 남긴다(이슈 #126): HTTP 상태 코드와 Mux error.type,
//   또는 timeout·network. 토큰·Authorization 헤더·업로드 주소·사용자 id·숙제 id·이메일은 남기지 않는다(CLAUDE.md 보안, NFR-04).
//   성공하면 아무것도 남기지 않는다.
import {
  MUX_API,
  MUX_TIMEOUT_MS,
  isObject,
  isUuid,
  logMuxFetchFailure,
  logMuxHttpFailure,
  logMuxInvalidResponse,
  muxBasicAuth,
  requireEnv,
} from "../_shared/mux.ts";
import type { FetchLike, MuxEnv, VideoDb, VideoSql } from "../_shared/mux.ts";

export type { FetchLike, MuxEnv, VideoDb, VideoSql } from "../_shared/mux.ts";

export const CREATE_VIDEO_UPLOAD_ERROR_CODES = [
  "unauthenticated",
  "forbidden",
  "not_found",
  "invalid_request",
  "not_configured",
  "upstream_failed",
] as const;
export type CreateVideoUploadErrorCode = (typeof CREATE_VIDEO_UPLOAD_ERROR_CODES)[number];

export type CreateVideoUploadResult =
  | { ok: true; video_id: string; upload_url: string }
  | { ok: false; error: CreateVideoUploadErrorCode };

export interface CreateVideoUploadInput {
  /** 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null */
  callerId: string | null;
  /** { purpose: "example" } | { purpose: "practice", homework_id } */
  body: unknown;
}

type Request_ = { purpose: "example" } | { purpose: "practice"; homeworkId: string };

class Rejected extends Error {
  constructor(readonly code: CreateVideoUploadErrorCode) {
    super(code);
  }
}

function parseBody(body: unknown): Request_ | null {
  if (!isObject(body)) return null;
  if (body.purpose === "example") return { purpose: "example" };
  if (body.purpose === "practice" && typeof body.homework_id === "string")
    return { purpose: "practice", homeworkId: body.homework_id };
  return null;
}

/** HW-04, ADM-02, AUTH-07: 탈퇴하지 않은 approved·suspended 트레이너 */
async function assertExampleUploader(tx: VideoSql, callerId: string): Promise<void> {
  const r = await tx.query<{ role: string; status: string; approval_status: string | null }>(
    `select u.role::text as role, u.status::text as status, tp.approval_status::text as approval_status
       from public.users u
       left join public.trainer_profiles tp on tp.user_id = u.id
      where u.id = $1::uuid`,
    [callerId],
  );
  const me = r.rows[0];
  if (
    !me ||
    me.role !== "trainer" ||
    me.status !== "active" ||
    (me.approval_status !== "approved" && me.approval_status !== "suspended")
  )
    throw new Rejected("forbidden");
}

/** HW-06, HW-12, HW-14: 탈퇴하지 않은 학생이 그 숙제의 대상이면 그 숙제 회차 참여 행의 수강권 */
async function practiceTicketId(
  tx: VideoSql,
  callerId: string,
  homeworkId: string,
): Promise<string> {
  const caller = await tx.query<{ role: string; status: string }>(
    `select role::text as role, status::text as status from public.users where id = $1::uuid`,
    [callerId],
  );
  const me = caller.rows[0];
  if (!me || me.role !== "student" || me.status !== "active") throw new Rejected("forbidden");
  if (!isUuid(homeworkId)) throw new Rejected("not_found");

  const r = await tx.query<{ ticket_id: string }>(
    `select a.ticket_id
       from public.homeworks h
       join public.homework_targets t on t.homework_id = h.id and t.student_id = $2::uuid
       join public.session_attendees a on a.session_id = h.session_id and a.student_id = $2::uuid
      where h.id = $1::uuid`,
    [homeworkId, callerId],
  );
  const ticketId = r.rows[0]?.ticket_id;
  if (!ticketId) throw new Rejected("not_found");
  return ticketId;
}

/** Mux direct upload를 만들고 업로드 주소를 돌려준다. 실패하면 던진다(행을 되돌린다) */
async function createMuxUpload(
  fetchFn: FetchLike,
  auth: { MUX_TOKEN_ID: string; MUX_TOKEN_SECRET: string },
  videoId: string,
): Promise<string> {
  let response: Response;
  try {
    response = await fetchFn(`${MUX_API}/video/v1/uploads`, {
      method: "POST",
      signal: AbortSignal.timeout(MUX_TIMEOUT_MS),
      headers: {
        Authorization: muxBasicAuth(auth.MUX_TOKEN_ID, auth.MUX_TOKEN_SECRET),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        cors_origin: "*",
        new_asset_settings: {
          playback_policies: ["signed"],
          passthrough: videoId,
          video_quality: "basic",
          max_resolution_tier: "1080p",
        },
      }),
    });
  } catch (error) {
    logMuxFetchFailure("create_upload", error);
    throw new Rejected("upstream_failed");
  }
  if (!response.ok) {
    await logMuxHttpFailure("create_upload", response);
    throw new Rejected("upstream_failed");
  }
  const payload = (await response.json().catch(() => null)) as { data?: { url?: unknown } } | null;
  const url = payload?.data?.url;
  if (typeof url !== "string" || !url.startsWith("https://")) {
    logMuxInvalidResponse("create_upload", response.status);
    throw new Rejected("upstream_failed");
  }
  return url;
}

/** 영상 업로드 만들기 (이슈 #76 완료 조건 1~5) */
export async function createVideoUpload(
  deps: { db: VideoDb; env: MuxEnv; fetch: FetchLike },
  input: CreateVideoUploadInput,
): Promise<CreateVideoUploadResult> {
  const callerId = input.callerId;
  if (!isUuid(callerId)) return { ok: false, error: "unauthenticated" };

  const request = parseBody(input.body);
  if (!request) return { ok: false, error: "invalid_request" };

  // NFR-04: 비밀값이 없으면 아무것도 만들지 않는다
  const auth = requireEnv(deps.env, ["MUX_TOKEN_ID", "MUX_TOKEN_SECRET"] as const);
  if (!auth) return { ok: false, error: "not_configured" };

  try {
    return await deps.db.transaction(async (tx) => {
      let ticketId: string | null = null;
      if (request.purpose === "example") await assertExampleUploader(tx, callerId);
      else ticketId = await practiceTicketId(tx, callerId, request.homeworkId);

      const videoId = crypto.randomUUID();
      await tx.query(
        `insert into public.videos (id, owner_id, purpose, upload_status, ticket_id)
         values ($1::uuid, $2::uuid, $3::public.videos_purpose, 'uploading', $4::uuid)`,
        [videoId, callerId, request.purpose, ticketId],
      );
      const uploadUrl = await createMuxUpload(deps.fetch, auth, videoId);
      return { ok: true as const, video_id: videoId, upload_url: uploadUrl };
    });
  } catch (error) {
    if (error instanceof Rejected) return { ok: false, error: error.code };
    throw error;
  }
}
