// 가입 서버 함수의 핵심 처리 (이슈 #79, erd 2장, tech-stack 3.12, AUTH-02, AUTH-03·AUTH-04 파일럿 예외, AUTH-06, AUTH-07)
//
// Deno 진입점(index.ts)과 나눈다. 이 파일은 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
// 규칙(가입 역할·닉네임·사업자 정보·사진 주소)은 @vocals/shared의 함수를 쓰고 여기서 다시 만들지 않는다.
//
// - 로그인했고 users 행이 없는 사람만 부른다. 가입 마지막 단계(학생 C-05, 트레이너 T-01)에서 한 번 부른다(팀장 결정 1).
// - 쓰기(users·user_account_records, 트레이너면 trainer_profiles·trainer_business_profiles)는 db.transaction 하나 안에서 한다.
//   실패하면 전부 되돌리고 { ok: false, error }를 돌려준다. user_private_profiles는 만들지 않는다(erd 2장 파일럿 예외).
// - 같은 사람이 동시에 두 번 부르면 users 기본 키가 하나만 받는다. 나중 것은 unique_violation → already_registered.
// - 로그를 남기지 않는다(닉네임·사업자등록번호 같은 개인정보를 다루지 않게, CLAUDE.md 보안).
import {
  isOwnProfileImageUrl,
  isSignupRole,
  normalizeBusinessInfo,
  normalizeNickname,
  SIGNUP_ROLES,
} from "@vocals/shared";
import type { BusinessType, SignupRole } from "@vocals/shared";

export interface SignupSql {
  query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

/** 서버 권한(RLS를 거치지 않는) Postgres 연결. transaction(fn)은 fn이 던지면 전부 되돌린다 */
export interface SignupDb extends SignupSql {
  transaction<T>(fn: (tx: SignupSql) => Promise<T>): Promise<T>;
}

export const COMPLETE_SIGNUP_ERROR_CODES = [
  "unauthenticated",
  "already_registered",
  "invalid_role",
  "invalid_nickname",
  "invalid_business",
  "invalid_profile_image",
  "invalid_request",
] as const;
export type CompleteSignupErrorCode = (typeof COMPLETE_SIGNUP_ERROR_CODES)[number];

export type CompleteSignupResult = { ok: true } | { ok: false; error: CompleteSignupErrorCode };

export interface CompleteSignupInput {
  /** 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null */
  callerId: string | null;
  /**
   * { role, nickname, profile_image_url?, business_type?, business_registration_no? } (erd 2장 컬럼 이름)
   * 사업자 정보는 트레이너만 보낸다.
   */
  body: unknown;
}

interface SignupRequest {
  role: SignupRole;
  nickname: string;
  profileImageUrl: string | null;
  business: { business_type: BusinessType; business_registration_no: string | null } | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isPresent = (v: unknown) => v !== undefined && v !== null;

/** body 확인. 성공하면 정규화한 값, 실패하면 오류 코드 */
function parseBody(callerId: string, body: unknown): SignupRequest | CompleteSignupErrorCode {
  if (!isObject(body)) return "invalid_request";
  if (!isSignupRole(body.role)) return "invalid_role";
  const role = body.role;

  const nickname = typeof body.nickname === "string" ? normalizeNickname(body.nickname) : null;
  if (nickname === null) return "invalid_nickname";

  let business: SignupRequest["business"] = null;
  if (role === "trainer") {
    const type = body.business_type;
    const no = body.business_registration_no;
    if (typeof type !== "string" || (isPresent(no) && typeof no !== "string"))
      return "invalid_business";
    business = normalizeBusinessInfo({
      business_type: type,
      business_registration_no: (no as string | null | undefined) ?? null,
    });
    if (business === null) return "invalid_business";
  } else if (isPresent(body.business_type) || isPresent(body.business_registration_no)) {
    // AUTH-04: 사업자 정보는 트레이너만 보낸다
    return "invalid_request";
  }

  const image = body.profile_image_url;
  let profileImageUrl: string | null = null;
  if (isPresent(image)) {
    if (typeof image !== "string" || !isOwnProfileImageUrl(image, callerId))
      return "invalid_profile_image";
    profileImageUrl = image;
  }

  return { role, nickname, profileImageUrl, business };
}

class Rejected extends Error {
  constructor(readonly code: CompleteSignupErrorCode) {
    super(code);
  }
}

/** DB가 거부한 이유를 오류 코드로 바꾼다. 모르는 오류는 그대로 던진다 */
function rejectionFromDb(error: unknown): CompleteSignupErrorCode | null {
  const e = error as { code?: unknown; constraint?: unknown; constraint_name?: unknown } | null;
  const code = typeof e?.code === "string" ? e.code : null;
  const constraint = String(e?.constraint ?? e?.constraint_name ?? "");
  // 같은 사람의 동시 호출: users 기본 키(또는 user_account_records)가 하나만 받는다
  if (code === "23505") return "already_registered";
  if (code === "23514") {
    if (constraint.includes("nickname")) return "invalid_nickname";
    if (constraint.includes("profile_image_url")) return "invalid_profile_image";
    if (constraint.includes("business")) return "invalid_business";
  }
  return null;
}

async function write(tx: SignupSql, callerId: string, req: SignupRequest): Promise<void> {
  // AUTH-02, AUTH-07: 이미 users 행이 있으면(활성·탈퇴 모두) 아무것도 만들지 않는다
  const existing = await tx.query<{ n: number }>(
    `select count(*)::int as n from public.users where id = $1::uuid`,
    [callerId],
  );
  if ((existing.rows[0]?.n ?? 0) > 0) throw new Rejected("already_registered");

  await tx.query(
    `insert into public.users (id, role, nickname, profile_image_url, status)
     values ($1::uuid, $2::text::public.users_role, $3::text, $4::text, 'active')`,
    [callerId, req.role, req.nickname, req.profileImageUrl],
  );
  // AUTH-03 파일럿 예외: 연계정보(identity_key)는 비워 둔다. 탈퇴 일정도 없다
  await tx.query(`insert into public.user_account_records (user_id) values ($1::uuid)`, [callerId]);

  if (req.role === "trainer" && req.business) {
    // AUTH-04 파일럿 예외·AUTH-05: 승인 대기, 파일럿 아님, 목록 노출. link_slug는 DB 기본값, 정산 칸은 비운다
    await tx.query(
      `insert into public.trainer_profiles (user_id, approval_status, is_pilot, listed)
       values ($1::uuid, 'pending', false, true)`,
      [callerId],
    );
    await tx.query(
      `insert into public.trainer_business_profiles (trainer_id, business_type, business_registration_no)
       values ($1::uuid, $2::text::public.trainer_business_profiles_business_type, $3::text)`,
      [callerId, req.business.business_type, req.business.business_registration_no],
    );
  }
}

/** 가입 (이슈 #79 A1·A2·A4·A8). 역할은 SIGNUP_ROLES(student·trainer)만 받는다 */
export async function completeSignup(
  deps: { db: SignupDb },
  input: CompleteSignupInput,
): Promise<CompleteSignupResult> {
  const callerId = input.callerId;
  if (typeof callerId !== "string" || !UUID.test(callerId))
    return { ok: false, error: "unauthenticated" };

  const parsed = parseBody(callerId, input.body);
  if (typeof parsed === "string") return { ok: false, error: parsed };
  if (!(SIGNUP_ROLES as readonly string[]).includes(parsed.role))
    return { ok: false, error: "invalid_role" };

  try {
    await deps.db.transaction((tx) => write(tx, callerId, parsed));
    return { ok: true };
  } catch (error) {
    if (error instanceof Rejected) return { ok: false, error: error.code };
    const code = rejectionFromDb(error);
    if (code) return { ok: false, error: code };
    throw error;
  }
}
