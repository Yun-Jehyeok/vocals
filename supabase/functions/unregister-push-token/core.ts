// 기기 토큰 해제 서버 함수의 핵심 처리 (이슈 #85, docs/erd.md 8장 "기기 토큰 등록·해제", docs/tech-stack.md 3.6,
// 팀장 결정 2026-12-11 #85 (4), NOTI-01)
//
// Deno 진입점(index.ts)과 나눈다. 이 파일은 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
//
// - 앱이 로그아웃 직전에 부른다(실패해도 앱은 로그아웃한다). 판정 차례: unauthenticated → invalid_request.
// - body: { token }. 그 token 줄이 부른 사람의 것일 때만 지운다. 다른 사람의 줄이거나 없는 토큰이면 아무것도 바꾸지 않는다.
//   결과는 어느 경우든 { ok: true }다(그 토큰이 다른 사람에게 있는지 알려 주지 않는다).
// - 탈퇴한 사람도 자기 줄은 지울 수 있다(로그아웃은 막지 않는다).
// - 로그를 남기지 않는다(토큰·사용자 id를 다루므로, CLAUDE.md 보안).
export interface PushTokenSql {
  query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

/** 서버 권한(RLS를 거치지 않는) Postgres 연결 */
export interface PushTokenDb extends PushTokenSql {
  transaction<T>(fn: (tx: PushTokenSql) => Promise<T>): Promise<T>;
}

export const UNREGISTER_PUSH_TOKEN_ERROR_CODES = ["unauthenticated", "invalid_request"] as const;
export type UnregisterPushTokenErrorCode = (typeof UNREGISTER_PUSH_TOKEN_ERROR_CODES)[number];

export type UnregisterPushTokenResult =
  { ok: true } | { ok: false; error: UnregisterPushTokenErrorCode };

export interface UnregisterPushTokenInput {
  /** 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null */
  callerId: string | null;
  /** { token } */
  body: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 기기 토큰 해제 (이슈 #85 완료 조건 4) */
export async function unregisterPushToken(
  deps: { db: PushTokenDb },
  input: UnregisterPushTokenInput,
): Promise<UnregisterPushTokenResult> {
  const callerId = input.callerId;
  if (typeof callerId !== "string" || !UUID.test(callerId))
    return { ok: false, error: "unauthenticated" };

  const body = input.body;
  if (typeof body !== "object" || body === null || Array.isArray(body))
    return { ok: false, error: "invalid_request" };
  const token = (body as Record<string, unknown>).token;
  if (typeof token !== "string" || token.length === 0)
    return { ok: false, error: "invalid_request" };

  await deps.db.query(
    `delete from public.push_tokens where token = $1::text and user_id = $2::uuid`,
    [token, callerId.toLowerCase()],
  );
  return { ok: true };
}
