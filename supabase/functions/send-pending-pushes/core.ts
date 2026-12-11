// 보내지 않은 알림 푸시 보내기 서버 함수의 핵심 처리 (이슈 #85, docs/erd.md 8장 "푸시 보내기", docs/tech-stack.md 3.6,
// 팀장 결정 2026-12-11 #85 (3)(5)(6), NOTI-01, NOTI-02)
//
// Deno 진입점(index.ts)과 나눈다. 이 파일은 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
//
// - 숙제 등록(대상 연결)·피드백 쓰기에 성공한 앱이 부른다(트리거가 만든 알림 행을 보낸다). 인자는 없다.
// - 부른 사람: 로그인했고 users 행이 있고 active. 판정 차례: unauthenticated → not_allowed → not_configured.
//   받는 사람이 누구든(부른 사람의 알림이 아니어도) 보낼 알림을 모두 보낸다(_shared/push.ts dispatchPendingPushes).
// - EXPO_ACCESS_TOKEN이 없으면 not_configured: Expo를 부르지 않고 notification_pushes 줄도 만들지 않는다.
// - 결과는 { ok: true }뿐이다. 알림 id·받는 사람·토큰·문구를 담지 않는다(완료 조건 9).
// - Expo 쪽 실패(네트워크·500·오류 티켓)는 ok로 둔다(표시 줄이 남아 다시 보내지 않는다). 로그를 남기지 않는다.
import { dispatchPendingPushes, expoAccessToken } from "../_shared/push.ts";
import type { PushDb, PushEnv, PushFetch, PushSql } from "../_shared/push.ts";

export type { PushDb, PushEnv, PushFetch, PushSql };

export const SEND_PENDING_PUSHES_ERROR_CODES = [
  "unauthenticated",
  "not_allowed",
  "not_configured",
] as const;
export type SendPendingPushesErrorCode = (typeof SEND_PENDING_PUSHES_ERROR_CODES)[number];

export type SendPendingPushesResult =
  { ok: true } | { ok: false; error: SendPendingPushesErrorCode };

export interface SendPendingPushesDeps {
  db: PushDb;
  /** 진입점은 Deno.env의 EXPO_ACCESS_TOKEN을 넣는다 */
  env: PushEnv;
  /** 진입점은 전역 fetch를 넣는다. 테스트만 대역을 넣는다 */
  fetch: PushFetch;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 보내지 않은 최근 10분의 알림 행을 푸시로 보낸다 (이슈 #85 완료 조건 7~9·11·12) */
export async function sendPendingPushes(
  deps: SendPendingPushesDeps,
  input: { callerId: string | null },
): Promise<SendPendingPushesResult> {
  const callerId = input.callerId;
  if (typeof callerId !== "string" || !UUID.test(callerId))
    return { ok: false, error: "unauthenticated" };

  const user = await deps.db.query<{ status: string }>(
    `select status::text as status from public.users where id = $1::uuid`,
    [callerId.toLowerCase()],
  );
  if (user.rows[0]?.status !== "active") return { ok: false, error: "not_allowed" };

  if (expoAccessToken(deps.env) === null) return { ok: false, error: "not_configured" };

  await dispatchPendingPushes(deps.db, deps.env, deps.fetch);
  return { ok: true };
}
