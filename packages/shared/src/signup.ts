import { BUSINESS_TYPES, type BusinessType } from "./domain.ts";

/**
 * 가입으로 만들 수 있는 역할 (AUTH-02, tech-stack 3.12, 이슈 #79).
 * 운영자(admin)는 가입으로 만들지 않는다.
 */
export const SIGNUP_ROLES = ["student", "trainer"] as const;
export type SignupRole = (typeof SIGNUP_ROLES)[number];

export function isSignupRole(value: unknown): value is SignupRole {
  return typeof value === "string" && (SIGNUP_ROLES as readonly string[]).includes(value);
}

/** 닉네임 길이 (AUTH-06, 2026-12-10 팀장 결정 2). 유니코드 코드 포인트 기준 */
export const NICKNAME_MIN_LENGTH = 2;
export const NICKNAME_MAX_LENGTH = 12;

/** 유니코드 코드 포인트 수 (이모지 하나 = 1자) */
export function codePointLength(value: string): number {
  return Array.from(value).length;
}

/**
 * 닉네임 검사·정규화 (AUTH-06, 2026-12-10 팀장 결정 2).
 * 앞뒤 공백(String.prototype.trim과 같은 공백)을 지운 뒤 코드 포인트 2~12자면 지운 값을, 아니면 null을 돌려준다.
 * 중복은 보지 않는다(2026-11-22 결정). DB 검사(users_nickname_check)도 같은 규칙이다.
 */
export function normalizeNickname(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const length = codePointLength(trimmed);
  if (length < NICKNAME_MIN_LENGTH || length > NICKNAME_MAX_LENGTH) return null;
  return trimmed;
}

/** 사업자등록번호: 하이픈을 뺀 숫자 10자리 (AUTH-04, 2026-12-10 팀장 결정 3) */
const BUSINESS_REGISTRATION_NO = /^[0-9]{10}$/;

/**
 * 사업자 정보 검사 (AUTH-04, 2026-12-10 팀장 결정 3).
 * - individual: 등록번호가 없어야 한다(undefined·null·빈 문자열·공백뿐) → 번호 null
 * - sole_proprietor·corporation: 하이픈과 앞뒤 공백을 뺀 값이 숫자 10자리 → 그 10자리
 * - 그 밖은 null. 체크섬은 보지 않는다(PM이 승인할 때 확인).
 */
export function normalizeBusinessInfo(input: {
  business_type: string;
  business_registration_no?: string | null;
}): { business_type: BusinessType; business_registration_no: string | null } | null {
  const type = input.business_type;
  if (!(BUSINESS_TYPES as readonly string[]).includes(type)) return null;
  const businessType = type as BusinessType;
  const raw = input.business_registration_no;
  if (raw !== undefined && raw !== null && typeof raw !== "string") return null;
  const trimmed = (raw ?? "").trim();
  if (businessType === "individual") {
    return trimmed === "" ? { business_type: businessType, business_registration_no: null } : null;
  }
  const digits = trimmed.replace(/-/g, "");
  if (!BUSINESS_REGISTRATION_NO.test(digits)) return null;
  return { business_type: businessType, business_registration_no: digits };
}

/** T-03 입력 길이 (TRN-01, 2026-12-10 팀장 결정 6). 코드 포인트 기준 */
export const TRAINER_PROFILE_LIMITS = {
  displayNameMax: 20,
  bioMax: 1000,
  careerMax: 1000,
  lessonPlaceMax: 200,
} as const;

export type TrainerProfileField = "display_name" | "career" | "bio" | "lesson_place";

export interface TrainerProfileText {
  display_name: string;
  career: string;
  bio: string;
  lesson_place: string;
}

/**
 * T-03 글자 칸 검사·정규화 (TRN-01, 2026-12-10 팀장 결정 6, docs/design.md T-03).
 * 앞뒤 공백을 지운 값으로 센다(코드 포인트). 이름은 1~20자 필수, 경력·소개글 1,000자, 레슨 장소 200자까지.
 * 비운 경력·소개글·레슨 장소는 null로 저장한다. 오류가 있으면 칸마다 오류 종류를 돌려준다.
 */
export function normalizeTrainerProfileText(input: TrainerProfileText):
  | {
      ok: true;
      value: {
        display_name: string;
        career: string | null;
        bio: string | null;
        lesson_place: string | null;
      };
    }
  | { ok: false; errors: Partial<Record<TrainerProfileField, "required" | "too_long">> } {
  const errors: Partial<Record<TrainerProfileField, "required" | "too_long">> = {};
  const name = input.display_name.trim();
  if (name === "") errors.display_name = "required";
  else if (codePointLength(name) > TRAINER_PROFILE_LIMITS.displayNameMax)
    errors.display_name = "too_long";
  const optional = (field: Exclude<TrainerProfileField, "display_name">, max: number) => {
    const value = input[field].trim();
    if (codePointLength(value) > max) errors[field] = "too_long";
    return value === "" ? null : value;
  };
  const career = optional("career", TRAINER_PROFILE_LIMITS.careerMax);
  const bio = optional("bio", TRAINER_PROFILE_LIMITS.bioMax);
  const lessonPlace = optional("lesson_place", TRAINER_PROFILE_LIMITS.lessonPlaceMax);
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { display_name: name, career, bio, lesson_place: lessonPlace } };
}

/** 프로필 사진 버킷 (AUTH-06, 2026-12-10 팀장 결정 4). 공개 읽기 */
export const PROFILE_IMAGE_BUCKET = "profile-images";
/** 허용 형식과 크기(5MB). 앱은 긴 변 1024px JPEG로 줄여 올린다 */
export const PROFILE_IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const PROFILE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const PROFILE_IMAGE_MAX_EDGE = 1024;

/** 버킷 안 저장 위치: <user_id>/<uuid>.<확장자> (팀장 결정 4) */
export function profileImagePath(userId: string, fileId: string, extension = "jpg"): string {
  return `${userId}/${fileId}.${extension}`;
}

const PROFILE_IMAGE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const PROFILE_IMAGE_HOST = /^[a-z0-9]+\.supabase\.co$/;
const PROFILE_IMAGE_PREFIX = `/storage/v1/object/public/${PROFILE_IMAGE_BUCKET}/`;

/**
 * users.profile_image_url로 받는 주소인가 (AUTH-06, 이슈 #79 A8).
 * https://<프로젝트 ref>.supabase.co/storage/v1/object/public/profile-images/<userId>/<파일 이름>만 받는다.
 * DB 검사(users_profile_image_url_check)와 같은 규칙이다.
 */
export function isOwnProfileImageUrl(url: string, userId: string): boolean {
  if (typeof url !== "string" || typeof userId !== "string" || userId === "") return false;
  const scheme = "https://";
  if (!url.startsWith(scheme)) return false;
  const rest = url.slice(scheme.length);
  const slash = rest.indexOf("/");
  if (slash < 0) return false;
  if (!PROFILE_IMAGE_HOST.test(rest.slice(0, slash))) return false;
  const path = rest.slice(slash);
  const folder = `${PROFILE_IMAGE_PREFIX}${userId}/`;
  if (!path.startsWith(folder)) return false;
  return PROFILE_IMAGE_FILE.test(path.slice(folder.length));
}

/**
 * 내 사진 주소에서 버킷 안 저장 위치(<userId>/<파일 이름>)를 꺼낸다
 * (TRN-01, 팀장 결정 4: 사진을 바꾸면 이전 파일을 지운다). 내 폴더의 주소가 아니면 null(남의 파일·바깥 주소는 지우지 않는다).
 */
export function profileImagePathFromUrl(url: string | null, userId: string): string | null {
  if (url === null || !isOwnProfileImageUrl(url, userId)) return null;
  return url.slice(url.indexOf(PROFILE_IMAGE_PREFIX) + PROFILE_IMAGE_PREFIX.length);
}
