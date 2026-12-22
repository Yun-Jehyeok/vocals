// 보관 기간 뒤 삭제 배치 서버 함수의 핵심 처리
// (이슈 #172, AUTH-08, HW-14, NFR-04, docs/erd.md 2장 "보관 기간 뒤 삭제 배치"·5장 "보관 기한",
//  docs/tech-stack.md 3.2 "보관 기간 뒤 삭제 배치". 결정 D1~D6은 추천 A, D1·D6은 PM 답 대기)
//
// Deno 진입점(index.ts)과 나눈다. 이 파일은 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
//
// - 테스트 프로젝트의 pg_cron이 매일 04:00 KST에 pg_net으로 부른다(supabase/test-project/purge-expired-on.sql).
//   로그인 사용자가 부르는 함수가 아니다. JWT 대신 `Authorization: Bearer <CRON_SECRET>`을 상수 시간으로 비교한다.
// - 판정 차례: CRON_SECRET·MUX_TOKEN_ID·MUX_TOKEN_SECRET 중 하나라도 없거나 비면 not_configured(헤더와 상관없이)
//   → 헤더가 정확히 `Bearer <CRON_SECRET>`가 아니면 unauthorized. 둘 다 DB·Mux·Storage·Auth를 건드리지 않는다.
// - 같은 실행 안에서 영상 단계 → 계정 단계. "지금"은 DB 시각 now()다.
//   영상 단계(5장): purge_after ≤ now(), purged_at 없음, 그리고 (가) 올린 사람이 탈퇴(결제·환불 행이 이어진 탈퇴
//     계정은 빼고, D4 해석) 또는 (나) purge_notified_at + 30일(@vocals/shared PURGE_NOTICE_WAIT_DAYS) < now()(D3). storage_key(재생 ID)로 Mux 자산을 찾아
//     지우고(404는 이미 지워진 것) purged_at을 쓴다. storage_key가 없으면 Mux를 부르지 않고 purged_at만.
//   계정 단계(2장): withdrawn·운영자 아님·purge_after ≤ now()·purged_at 없음·올린 영상이 모두 purged_at·결제·환불 행
//     없음. 순서: Storage profile-images/<user_id>/ 폴더를 빌 때까지 → public 행(한 트랜잭션, 조건을 잠그고 다시 확인)
//     → Auth soft delete(404는 성공) → user_account_records.purged_at. 어느 단계든 실패하면 그 계정은 purged_at 없이
//     남고 다음 실행에서 처음부터 다시 한다. 다른 계정은 계속한다.
// - 결제·환불 행이 이어진 탈퇴 계정은 아무것도 지우지 않고 건너뛴다(D4, 법정 보관은 결제 이슈). 정산 테이블은 아직
//   없다. 생기면 PAYMENT_LINKED_SQL에 같은 기준으로 더한다.
// - 한 실행에서 새로 처리하는 영상·계정 수에 각각 상한(limit, 기본 DEFAULT_PURGE_LIMIT)이 있다. 남은 것은 다음 실행에서.
//   건너뛸 계정과 영상이 덜 지워진 계정은 대상 조회에서 빼므로 상한을 차지하지 않는다.
// - 여러 번·동시에 불려도 결과가 같다: 모든 쓰기는 purged_at이 없을 때만이고, 외부 삭제의 404는 성공이다.
// - 결과와 로그에는 단계별 건수와 실패 종류(단계 이름, HTTP 상태)만 남긴다. 사용자·영상 id, 닉네임, 이메일, 파일 경로,
//   재생 ID, 자산 id, 토큰, 비밀값, 오류 메시지는 남기지 않는다(NFR-04, CLAUDE.md 보안).
// - DB 함수를 새로 두지 않는다(public SECURITY DEFINER 금지). SQL은 여기서 서버 권한 연결로 보낸다.
import { PURGE_NOTICE_WAIT_DAYS } from "@vocals/shared";
import {
  MUX_API,
  MUX_TIMEOUT_MS,
  constantTimeEqual,
  isObject,
  muxBasicAuth,
} from "../_shared/mux.ts";
import type { FetchLike } from "../_shared/mux.ts";

export type { FetchLike };

export interface PurgeSql {
  query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

/** 서버 권한(RLS를 거치지 않는) Postgres 연결. transaction(fn)은 fn이 던지면 전부 되돌린다 */
export interface PurgeDb extends PurgeSql {
  transaction<T>(fn: (tx: PurgeSql) => Promise<T>): Promise<T>;
}

/** Supabase Storage(서비스 롤). 진입점이 만든다 */
export interface StorageLike {
  /** prefix(`<user_id>/`) 아래 파일의 버킷 안 경로. 한 번에 일부만 줄 수 있다 */
  list(bucket: string, prefix: string): Promise<string[]>;
  /** 없는 파일은 성공. 실패하면 던진다 */
  remove(bucket: string, paths: string[]): Promise<void>;
}

/** Supabase Auth 관리 API(서비스 롤). 진입점이 만든다 */
export interface AuthAdminLike {
  /** 실패하면 던진다. 이미 없는 사용자는 { status: 404 }를 가진 오류로 던진다 */
  deleteUser(userId: string, shouldSoftDelete: boolean): Promise<void>;
}

export interface PurgeEnv {
  /** 예약 작업이 보내는 비밀값(함수 비밀값, scheduled-pushes와 같은 값) */
  CRON_SECRET?: string | undefined;
  MUX_TOKEN_ID?: string | undefined;
  MUX_TOKEN_SECRET?: string | undefined;
}

export interface PurgeDeps {
  db: PurgeDb;
  /** 진입점은 Deno.env의 CRON_SECRET·MUX_TOKEN_ID·MUX_TOKEN_SECRET을 넣는다 */
  env: PurgeEnv;
  /** Mux API 호출에만 쓴다. 진입점은 전역 fetch, 테스트만 대역 */
  fetch: FetchLike;
  storage: StorageLike;
  auth: AuthAdminLike;
  /** 한 번 실행에 새로 처리하는 계정 수·영상 수의 상한(각각). 없으면 DEFAULT_PURGE_LIMIT */
  limit?: number;
}

export const PURGE_EXPIRED_ERROR_CODES = ["unauthorized", "not_configured"] as const;
export type PurgeExpiredErrorCode = (typeof PURGE_EXPIRED_ERROR_CODES)[number];

/** 실패 종류별 건수(단계 이름만, id 없음) */
export interface PurgeFailures {
  mux_lookup: number;
  mux_delete: number;
  video_update: number;
  storage: number;
  public_rows: number;
  auth: number;
  record_update: number;
}

export type PurgeResult =
  | {
      ok: true;
      videos: { purged: number; failed: number };
      accounts: {
        purged: number;
        /** 결제·환불 행이 이어져 건너뛴 계정(D4) */
        skipped: number;
        failed: number;
        /** 지우기 직전 DB에서 다시 보니 대상이 아니어서 그만둔 계정 */
        rechecked: number;
      };
      failures: PurgeFailures;
    }
  | { ok: false; error: PurgeExpiredErrorCode };

/**
 * 한 실행의 기본 상한(계정·영상 각각, D5). Mux 호출 하나가 MUX_TIMEOUT_MS(10초)를 넘지 않으므로 최악에도 함수 실행 시간
 * 제한 안에 들고, 파일럿 규모의 하루 대상은 한 번에 끝난다(tech-stack 3.2).
 */
export const DEFAULT_PURGE_LIMIT = 20;

/** 프로필 사진 버킷(erd 2장) */
export const PROFILE_IMAGES_BUCKET = "profile-images";

/** 삭제가 끝난 계정의 닉네임(erd 2장, 닉네임 규칙 2~12자 안) */
export const PURGED_NICKNAME = "탈퇴한 사용자";

/** 한 계정의 사진 폴더를 비울 때 list → remove를 되풀이하는 최대 횟수(목록 한도로 나눠 와도 끝나게, 무한 반복 방지) */
const MAX_STORAGE_ROUNDS = 100;

class StageError extends Error {
  constructor(readonly stage: keyof PurgeFailures) {
    super(stage);
    this.name = "StageError";
  }
}

// ---------------------------------------------------------------------------
// SQL
// ---------------------------------------------------------------------------

/**
 * D4: 그 사용자(uid 자리의 식)와 이어진 결제·환불 행이 있다.
 * 학생: 자기 payments, 자기 수강권의 refund_requests·refunds.
 * 트레이너: 자기 상품의 payments, 자기 학생 수강권의 refund_requests·refunds.
 * 정산(settlements·settlement_items)은 테이블이 생기면 같은 기준으로 더한다.
 */
const paymentLinked = (uid: string) => `(
  exists (select 1 from public.payments p where p.student_id = ${uid})
  or exists (
    select 1 from public.payments p
      join public.lesson_products lp on lp.id = p.product_id
     where lp.trainer_id = ${uid})
  or exists (
    select 1 from public.refund_requests rq
      join public.tickets t on t.id = rq.ticket_id
      join public.enrollments e on e.id = t.enrollment_id
     where e.student_id = ${uid} or e.trainer_id = ${uid})
  or exists (
    select 1 from public.refunds rf
      join public.tickets t on t.id = rf.ticket_id
      join public.enrollments e on e.id = t.enrollment_id
     where e.student_id = ${uid} or e.trainer_id = ${uid})
)`;

/** 삭제일이 지난 탈퇴 계정(운영자 아님, 아직 안 끝남) — r: user_account_records, u: users */
const DUE_ACCOUNT = `
  u.status = 'withdrawn'
  and u.role <> 'admin'
  and r.purge_after <= now()
  and r.purged_at is null`;

/** 계정 단계 대상: 올린 영상이 모두 purged_at을 가졌고 결제·환불 행이 없다 */
const ELIGIBLE_ACCOUNT = `${DUE_ACCOUNT}
  and not exists (
    select 1 from public.videos v where v.owner_id = r.user_id and v.purged_at is null)
  and not ${paymentLinked("r.user_id")}`;

const SELECT_VIDEOS_SQL = `
select v.id::text as id, v.storage_key
  from public.videos v
  join public.users o on o.id = v.owner_id
 where v.purge_after <= now()
   and v.purged_at is null
   and (
     (o.status = 'withdrawn' and not ${paymentLinked("o.id")})
     or (v.purge_notified_at is not null
         and v.purge_notified_at + make_interval(days => $2::int) < now())
   )
 order by v.purge_after, v.id
 limit $1`;

const MARK_VIDEO_SQL = `
update public.videos set purged_at = now()
 where id = $1::uuid and purged_at is null`;

const SELECT_ACCOUNTS_SQL = `
select r.user_id::text as id
  from public.user_account_records r
  join public.users u on u.id = r.user_id
 where ${ELIGIBLE_ACCOUNT}
 order by r.purge_after, r.user_id
 limit $1`;

const COUNT_SKIPPED_SQL = `
select count(*)::int as n
  from public.user_account_records r
  join public.users u on u.id = r.user_id
 where ${DUE_ACCOUNT}
   and ${paymentLinked("r.user_id")}`;

/** public 단계 첫 문장: 행을 잠그고 조건을 다시 본다(동시 실행·그사이 바뀐 상태) */
const LOCK_ACCOUNT_SQL = `
select r.user_id::text as id
  from public.user_account_records r
  join public.users u on u.id = r.user_id
 where r.user_id = $1::uuid
   and ${ELIGIBLE_ACCOUNT}
   for update of r, u`;

/** erd 2장 "지우는 public 행" (D1 추천 A). 순서는 참조 방향을 따른다 */
const DELETE_ROWS_SQL = [
  `delete from public.user_private_profiles where user_id = $1::uuid`,
  `delete from public.trainer_business_profiles where trainer_id = $1::uuid`,
  `delete from public.trainer_genres where trainer_id = $1::uuid`,
  `delete from public.trainer_profile_videos where trainer_id = $1::uuid`,
  `delete from public.push_tokens where user_id = $1::uuid`,
  `delete from public.notification_pushes np
     using public.notifications n
    where n.id = np.notification_id and n.user_id = $1::uuid`,
  `delete from public.notifications where user_id = $1::uuid`,
  `delete from public.messages where sender_id = $1::uuid`,
  `delete from public.chat_members where user_id = $1::uuid`,
  // 쓴 후기의 답글(트레이너가 단 것)과 자기가 단 답글(트레이너일 때)
  `delete from public.review_replies x
     using public.reviews rv
    where rv.id = x.review_id and (rv.student_id = $1::uuid or rv.trainer_id = $1::uuid)`,
  `delete from public.reviews where student_id = $1::uuid`,
  `delete from public.blocks where blocker_id = $1::uuid or blocked_id = $1::uuid`,
];

/** erd 2장 "남기고 비우는 행" */
const CLEAR_USER_SQL = `update public.users set nickname = $2::text, profile_image_url = null where id = $1::uuid`;
const CLEAR_ROWS_SQL = [
  // 사람이 쓴 글(이름·소개·경력·레슨 장소)을 비우고 목록에서 뺀다. user_id·link_slug·승인 상태·지역은 그대로
  `update public.trainer_profiles
      set display_name = null, bio = null, career = null, lesson_place = null, listed = false
    where user_id = $1::uuid`,
  `update public.user_account_records set identity_key = null where user_id = $1::uuid`,
];

const MARK_ACCOUNT_SQL = `
update public.user_account_records set purged_at = now()
 where user_id = $1::uuid and purged_at is null`;

// ---------------------------------------------------------------------------
// 로그 (NFR-04: 단계 이름과 HTTP 상태·오류 종류만)
// ---------------------------------------------------------------------------

function statusOf(error: unknown): number | null {
  const status =
    isObject(error) || error instanceof Error ? (error as { status?: unknown }).status : null;
  return typeof status === "number" && Number.isInteger(status) ? status : null;
}

/** fetch가 던진 오류 → timeout·network(메시지는 주소가 들어 있을 수 있어 적지 않는다) */
function fetchErrorKind(error: unknown): "timeout" | "network" {
  const name =
    isObject(error) || error instanceof Error ? (error as { name?: unknown }).name : null;
  return name === "TimeoutError" || name === "AbortError" ? "timeout" : "network";
}

function logStageFailure(stage: keyof PurgeFailures, detail: string): void {
  console.error(`[purge-expired] ${stage} failed: ${detail}`);
}

function logThrown(stage: keyof PurgeFailures, error: unknown): void {
  const status = statusOf(error);
  if (status !== null) return logStageFailure(stage, `http ${status}`);
  const code = isObject(error) ? (error as { code?: unknown }).code : undefined;
  // Postgres SQLSTATE(5자 영숫자)만 적는다
  if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code))
    return logStageFailure(stage, `sqlstate ${code}`);
  logStageFailure(stage, error instanceof TypeError ? "network" : "error");
}

// ---------------------------------------------------------------------------
// 영상 단계 (5장 "보관 기한", 완료 조건 3·4)
// ---------------------------------------------------------------------------

type MuxAuth = string;

/** 재생 ID로 자산 id를 찾는다. 자산이 이미 없으면(404) null. 실패하면 StageError("mux_lookup") */
async function findAssetId(
  fetchFn: FetchLike,
  auth: MuxAuth,
  playbackId: string,
): Promise<string | null> {
  let res: Response;
  try {
    res = await fetchFn(`${MUX_API}/video/v1/playback-ids/${encodeURIComponent(playbackId)}`, {
      method: "GET",
      headers: { Authorization: auth },
      signal: AbortSignal.timeout(MUX_TIMEOUT_MS),
    });
  } catch (error) {
    logStageFailure("mux_lookup", fetchErrorKind(error));
    throw new StageError("mux_lookup");
  }
  if (res.status === 404) {
    await res.body?.cancel();
    return null;
  }
  if (!res.ok) {
    await res.body?.cancel();
    logStageFailure("mux_lookup", `http ${res.status}`);
    throw new StageError("mux_lookup");
  }
  const payload: unknown = await res.json().catch(() => null);
  const data = isObject(payload) ? payload.data : null;
  const object = isObject(data) ? data.object : null;
  const assetId = isObject(object) && object.type === "asset" ? object.id : null;
  if (typeof assetId !== "string" || assetId === "") {
    logStageFailure("mux_lookup", `invalid response (http ${res.status})`);
    throw new StageError("mux_lookup");
  }
  return assetId;
}

/** 자산을 지운다. 이미 없으면(404) 성공. 실패하면 StageError("mux_delete") */
async function deleteAsset(fetchFn: FetchLike, auth: MuxAuth, assetId: string): Promise<void> {
  let res: Response;
  try {
    res = await fetchFn(`${MUX_API}/video/v1/assets/${encodeURIComponent(assetId)}`, {
      method: "DELETE",
      headers: { Authorization: auth },
      signal: AbortSignal.timeout(MUX_TIMEOUT_MS),
    });
  } catch (error) {
    logStageFailure("mux_delete", fetchErrorKind(error));
    throw new StageError("mux_delete");
  }
  await res.body?.cancel();
  if (res.ok || res.status === 404) return;
  logStageFailure("mux_delete", `http ${res.status}`);
  throw new StageError("mux_delete");
}

async function purgeVideos(
  deps: PurgeDeps,
  muxAuth: MuxAuth,
  limit: number,
  failures: PurgeFailures,
): Promise<{ purged: number; failed: number }> {
  const candidates = await deps.db.query<{ id: string; storage_key: string | null }>(
    SELECT_VIDEOS_SQL,
    [limit, PURGE_NOTICE_WAIT_DAYS],
  );
  let purged = 0;
  let failed = 0;
  for (const video of candidates.rows) {
    try {
      const key = video.storage_key;
      if (typeof key === "string" && key !== "") {
        const assetId = await findAssetId(deps.fetch, muxAuth, key);
        if (assetId !== null) await deleteAsset(deps.fetch, muxAuth, assetId);
      }
      try {
        await deps.db.query(MARK_VIDEO_SQL, [video.id]);
      } catch (error) {
        logThrown("video_update", error);
        throw new StageError("video_update");
      }
      purged += 1;
    } catch (error) {
      failed += 1;
      const stage = error instanceof StageError ? error.stage : "video_update";
      if (!(error instanceof StageError)) logThrown(stage, error);
      failures[stage] += 1;
    }
  }
  return { purged, failed };
}

// ---------------------------------------------------------------------------
// 계정 단계 (2장 "보관 기간 뒤 삭제 배치", 완료 조건 2·5~11)
// ---------------------------------------------------------------------------

/** profile-images/<user_id>/ 폴더를 빌 때까지 지운다(하위 폴더·지금 사진이 아닌 파일 포함) */
async function emptyProfileFolder(storage: StorageLike, userId: string): Promise<void> {
  const prefix = `${userId}/`;
  try {
    for (let round = 0; round < MAX_STORAGE_ROUNDS; round++) {
      const paths = (await storage.list(PROFILE_IMAGES_BUCKET, prefix)).filter(
        (p) => typeof p === "string" && p.startsWith(prefix),
      );
      if (paths.length === 0) return;
      await storage.remove(PROFILE_IMAGES_BUCKET, paths);
    }
  } catch (error) {
    logThrown("storage", error);
    throw new StageError("storage");
  }
  logStageFailure("storage", "not empty");
  throw new StageError("storage");
}

/** public 행을 한 트랜잭션으로 지우고 비운다. 다시 본 조건이 맞지 않으면 아무것도 바꾸지 않고 false */
async function purgePublicRows(db: PurgeDb, userId: string): Promise<boolean> {
  try {
    return await db.transaction(async (tx) => {
      const locked = await tx.query<{ id: string }>(LOCK_ACCOUNT_SQL, [userId]);
      if (locked.rows.length === 0) return false;
      for (const sql of DELETE_ROWS_SQL) await tx.query(sql, [userId]);
      await tx.query(CLEAR_USER_SQL, [userId, PURGED_NICKNAME]);
      for (const sql of CLEAR_ROWS_SQL) await tx.query(sql, [userId]);
      return true;
    });
  } catch (error) {
    logThrown("public_rows", error);
    throw new StageError("public_rows");
  }
}

/** Auth soft delete(D2). 이미 없으면(404) 성공 */
async function softDeleteAuthUser(auth: AuthAdminLike, userId: string): Promise<void> {
  try {
    await auth.deleteUser(userId, true);
  } catch (error) {
    if (statusOf(error) === 404) return;
    logThrown("auth", error);
    throw new StageError("auth");
  }
}

type AccountOutcome = "purged" | "rechecked";

async function purgeAccount(deps: PurgeDeps, userId: string): Promise<AccountOutcome> {
  await emptyProfileFolder(deps.storage, userId);
  if (!(await purgePublicRows(deps.db, userId))) return "rechecked";
  await softDeleteAuthUser(deps.auth, userId);
  try {
    await deps.db.query(MARK_ACCOUNT_SQL, [userId]);
  } catch (error) {
    logThrown("record_update", error);
    throw new StageError("record_update");
  }
  return "purged";
}

async function purgeAccounts(deps: PurgeDeps, limit: number, failures: PurgeFailures) {
  const skipped = (await deps.db.query<{ n: number }>(COUNT_SKIPPED_SQL)).rows[0]?.n ?? 0;
  const candidates = await deps.db.query<{ id: string }>(SELECT_ACCOUNTS_SQL, [limit]);
  let purged = 0;
  let failed = 0;
  let rechecked = 0;
  for (const { id } of candidates.rows) {
    try {
      if ((await purgeAccount(deps, id)) === "purged") purged += 1;
      else rechecked += 1;
    } catch (error) {
      failed += 1;
      if (error instanceof StageError) failures[error.stage] += 1;
      else {
        logThrown("public_rows", error);
        failures.public_rows += 1;
      }
    }
  }
  return { purged, skipped: Number(skipped), failed, rechecked };
}

// ---------------------------------------------------------------------------
// 진입
// ---------------------------------------------------------------------------

const present = (value: string | undefined): value is string =>
  typeof value === "string" && value.trim() !== "";

function limitOf(value: number | undefined): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1
    ? value
    : DEFAULT_PURGE_LIMIT;
}

/** 삭제일이 지난 영상의 Mux 자산과 탈퇴 계정을 지운다 (이슈 #172) */
export async function purgeExpired(
  deps: PurgeDeps,
  input: { authorization: string | null },
): Promise<PurgeResult> {
  const { CRON_SECRET: secret, MUX_TOKEN_ID: tokenId, MUX_TOKEN_SECRET: tokenSecret } = deps.env;
  if (!present(secret) || !present(tokenId) || !present(tokenSecret))
    return { ok: false, error: "not_configured" };

  const header = typeof input.authorization === "string" ? input.authorization : "";
  if (!constantTimeEqual(header, `Bearer ${secret}`)) return { ok: false, error: "unauthorized" };

  const limit = limitOf(deps.limit);
  const muxAuth = muxBasicAuth(tokenId.trim(), tokenSecret.trim());
  const failures: PurgeFailures = {
    mux_lookup: 0,
    mux_delete: 0,
    video_update: 0,
    storage: 0,
    public_rows: 0,
    auth: 0,
    record_update: 0,
  };

  const videos = await purgeVideos(deps, muxAuth, limit, failures);
  const accounts = await purgeAccounts(deps, limit, failures);

  console.log(
    `[purge-expired] done: videos purged ${videos.purged} failed ${videos.failed}, ` +
      `accounts purged ${accounts.purged} skipped ${accounts.skipped} failed ${accounts.failed} ` +
      `rechecked ${accounts.rechecked}`,
  );
  return { ok: true, videos, accounts, failures };
}
