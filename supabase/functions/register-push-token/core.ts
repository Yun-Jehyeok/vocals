// 기기 토큰 등록 서버 함수의 핵심 처리 (이슈 #85, docs/erd.md 8장 "기기 토큰 등록·해제", docs/tech-stack.md 3.6,
// 팀장 결정 2026-12-11 #85 (4), NOTI-01)
//
// Deno 진입점(index.ts)과 나눈다. 이 파일은 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
//
// - 부른 사람: 로그인했고 users 행이 있고 active. 판정 차례: unauthenticated → not_allowed → invalid_request.
// - body: { token, platform }. token은 Expo 푸시 토큰 형식(@vocals/shared isExpoPushToken, 200자 이하),
//   platform은 ios·android(PUSH_TOKEN_PLATFORMS).
// - 같은 token 줄이 있으면 그 줄을 부른 사람의 것으로 옮기고 platform을 고친다(한 기기에서 다른 계정으로 로그인 =
//   이전 사용자의 줄 정리). 없으면 만든다. 한 사용자가 기기를 여러 개 쓸 수 있다.
// - 로그를 남기지 않는다(토큰·사용자 id를 다루므로, CLAUDE.md 보안).
import { PUSH_TOKEN_PLATFORMS, isExpoPushToken } from "@vocals/shared";
import type { PushTokenPlatform } from "@vocals/shared";

export interface PushTokenSql {
  query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

/** 서버 권한(RLS를 거치지 않는) Postgres 연결. transaction(fn)은 fn이 던지면 전부 되돌린다 */
export interface PushTokenDb extends PushTokenSql {
  transaction<T>(fn: (tx: PushTokenSql) => Promise<T>): Promise<T>;
}

export const REGISTER_PUSH_TOKEN_ERROR_CODES = [
  "unauthenticated",
  "not_allowed",
  "invalid_request",
] as const;
export type RegisterPushTokenErrorCode = (typeof REGISTER_PUSH_TOKEN_ERROR_CODES)[number];

export type RegisterPushTokenResult =
  { ok: true } | { ok: false; error: RegisterPushTokenErrorCode };

export interface RegisterPushTokenInput {
  /** 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null */
  callerId: string | null;
  /** { token, platform } */
  body: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class Rejected extends Error {
  constructor(readonly code: RegisterPushTokenErrorCode) {
    super(code);
  }
}

function parseBody(body: unknown): { token: string; platform: PushTokenPlatform } | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const { token, platform } = body as Record<string, unknown>;
  if (!isExpoPushToken(token)) return null;
  if (
    typeof platform !== "string" ||
    !(PUSH_TOKEN_PLATFORMS as readonly string[]).includes(platform)
  )
    return null;
  return { token, platform: platform as PushTokenPlatform };
}

/** 기기 토큰 등록 (이슈 #85 완료 조건 1~3) */
export async function registerPushToken(
  deps: { db: PushTokenDb },
  input: RegisterPushTokenInput,
): Promise<RegisterPushTokenResult> {
  const callerId = input.callerId;
  if (typeof callerId !== "string" || !UUID.test(callerId))
    return { ok: false, error: "unauthenticated" };
  const me = callerId.toLowerCase();

  try {
    await deps.db.transaction(async (tx) => {
      // 탈퇴와 겹치지 않게 사용자 행을 잡고 본다
      const user = await tx.query<{ status: string }>(
        `select status::text as status from public.users where id = $1::uuid for share`,
        [me],
      );
      if (user.rows[0]?.status !== "active") throw new Rejected("not_allowed");

      const parsed = parseBody(input.body);
      if (!parsed) throw new Rejected("invalid_request");

      await tx.query(
        `insert into public.push_tokens (user_id, token, platform)
         values ($1::uuid, $2::text, $3::text::public.push_tokens_platform)
         on conflict (token) do update
           set user_id = excluded.user_id, platform = excluded.platform`,
        [me, parsed.token, parsed.platform],
      );
    });
    return { ok: true };
  } catch (error) {
    if (error instanceof Rejected) return { ok: false, error: error.code };
    throw error;
  }
}
