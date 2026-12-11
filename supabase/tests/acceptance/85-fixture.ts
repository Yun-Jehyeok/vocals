// 인수 테스트 #85 푸시 알림의 준비 데이터, Expo 푸시 API 대역, 서버 함수를 부르는 장치. QA가 쓴다. 개발은 고치지 않는다.
//
// 근거: 이슈 #85 완료 조건 1~15, 팀장 결정 2026-12-11 #85 (1)~(6), docs/erd.md 8장 "알림"(notification_pushes, 공통 보내기 동작,
//   기기 토큰 등록·해제), docs/tech-stack.md 3.6(함수·비밀값 표, not_configured), docs/screens.md C-06(종류별 고정 문구)
//
// 준비 데이터(createBundle85Db): seed 위에 서버(service_role)로 아래를 더한다.
//   - seed에 이미 있는 알림(8006-71~73)과 다른 준비 데이터가 만든 알림은 모두 하루 전에 만든 것으로 옮긴다(ageNotifications).
//     created_at 기본값이 DB 시각(now())이라 그대로 두면 "만든 지 10분 안"이 되어 테스트마다 보내기 대상이 섞인다.
//   - 기기 토큰(TOKEN): 학생2 ios·android 두 개, 승인 트레이너(11) 하나. seed의 학생1 토큰(dummy-push-token-8006-62)은 그대로 둔다.
//   - 받을 기기가 없는 사람: 파일럿 트레이너(13)
//
// ---------------------------------------------------------------------------
// 서버 함수 계약 (이슈 #85, 팀장 결정 2026-12-11 #85 (3)(4)(5), erd 8장, tech-stack 3.6.
// 이름·입력 키·결과 모양·오류 코드 중 문서가 정하지 않은 것은 QA가 정했다. 다르게 하려면 `[질문] 받는 역할: QA`)
// ---------------------------------------------------------------------------
// 세 함수 모두 #73·#79·#82·#84와 같은 구조다: supabase/functions/<이름>/index.ts(진입점, Deno) + core.ts(핵심 처리).
// core.ts는 Deno 전역·npm:·jsr: 가져오기 없이 Node(vitest)에서 import 된다.
//
//   interface PushSql { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> }
//   interface PushDb extends PushSql { transaction<T>(fn: (tx: PushSql) => Promise<T>): Promise<T> }  // fn이 던지면 전부 되돌린다
//   type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<Response>
//   - callerId: 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null.
//   - db: 서버 권한(RLS를 거치지 않는) Postgres 연결(#79와 같음). 테스트는 PGlite를 service_role로 넘긴다.
//   - 로그(console.*)에 토큰·사용자 id·알림 내용을 남기지 않는다(CLAUDE.md 보안).
//
// 1) register-push-token
//   export async function registerPushToken(
//     deps: { db: PushDb },
//     input: { callerId: string | null; body: unknown },
//   ): Promise<{ ok: true } | { ok: false; error: "unauthenticated" | "not_allowed" | "invalid_request" }>
//   - body: { token: string, platform: "ios" | "android" }
//   - 오류 판정 차례: unauthenticated(callerId 없음) → not_allowed(users 행 없음·active가 아님) → invalid_request
//       invalid_request: body가 객체가 아님, token이 `ExponentPushToken[…]`·`ExpoPushToken[…]`(괄호 안 1자 이상) 형식이 아님,
//                        200자 넘음, platform이 ios·android가 아님
//   - 같은 token 줄이 있으면 그 줄의 user_id를 부른 사람으로, platform을 새 값으로 바꾼다(줄은 하나). 없으면 만든다.
//
// 2) unregister-push-token
//   export async function unregisterPushToken(
//     deps: { db: PushDb },
//     input: { callerId: string | null; body: unknown },
//   ): Promise<{ ok: true } | { ok: false; error: "unauthenticated" | "invalid_request" | string }>
//   - body: { token: string }. 그 token 줄이 부른 사람의 것일 때만 지운다. 다른 사람의 줄이면 아무것도 바꾸지 않는다
//     (이때의 결과 모양은 판정하지 않는다).
//
// 3) send-pending-pushes
//   export async function sendPendingPushes(
//     deps: { db: PushDb; env: { EXPO_ACCESS_TOKEN?: string }; fetch: FetchLike },
//     input: { callerId: string | null },
//   ): Promise<{ ok: true } | { ok: false; error: "unauthenticated" | "not_allowed" | "not_configured" }>
//   - 부른 사람: 로그인했고 users 행이 있고 active. 받는 사람이 누구든(부른 사람의 알림이 아니어도) 보낼 알림을 모두 보낸다.
//   - env.EXPO_ACCESS_TOKEN이 비었거나 없으면 not_configured. Expo를 부르지 않고 notification_pushes 줄도 만들지 않는다.
//   - 결과에 알림 id·받는 사람·토큰·문구를 담지 않는다(완료 조건 9).
//   - 진입점은 env에 Deno.env의 EXPO_ACCESS_TOKEN을, fetch에 전역 fetch를 넣는다.
//
// 공통 보내기 동작(세 곳이 같은 동작: send-pending-pushes, check-attendance·set-fixed-schedule의 트랜잭션 뒤)
//   - 대상: created_at이 DB 시각 now() 기준 10분 안이고 notification_pushes 줄이 없는 notifications 행.
//     가져가며 notification_pushes(notification_id)를 만든다. 동시에 불려도 한 알림은 한 번만 보낸다.
//   - 받는 사람(notifications.user_id)이 users.status = active이면 그 사람의 push_tokens 모두로 보낸다.
//     기기가 없거나 Expo가 거절해도 줄은 남는다. 받는 사람이 active가 아니면 보내지 않는다(줄은 판정하지 않는다).
//   - Expo 요청: POST EXPO_PUSH_URL, 헤더 Authorization: `Bearer <EXPO_ACCESS_TOKEN>`, content-type application/json,
//     본문은 메시지 하나(객체) 또는 메시지 배열(JSON). 한 요청에 메시지 100개 이하.
//     메시지: { to: 토큰 | 토큰[], title: string, body: string, data } — title과 body를 합친 글에 종류별 고정 문구
//     (@vocals/shared notificationText(type), 85-shared-rules.test.ts)가 들어 있고 이름(트레이너·학생·보낸 사람·방)과 메시지 글은 없다.
//     data: 알림 행이면 { notification_id, type, payload }, 채팅이면 { type: "chat_message", room_id }.
//   - Expo 응답(이 대역): 200 { data: tickets }. tickets는 보낸 (메시지, 토큰) 쌍의 차례대로 하나씩
//     (to가 배열이면 그 토큰 차례대로 펼친다). 티켓은 { status: "ok", id } 또는
//     { status: "error", message, details: { error: "DeviceNotRegistered" | "MessageRateExceeded" | … } }.
//     DeviceNotRegistered면 그 토큰의 push_tokens 줄을 지운다. 다른 오류는 줄을 두고 다시 보내지 않는다. receipt는 보지 않는다.
//   - Expo가 던지거나(네트워크) 200이 아니면 그 알림을 다시 보내지 않는다. 원래 작업은 성공으로 둔다.
//
// check-attendance·set-fixed-schedule·send-message에 더하는 것
//   - deps에 env?: { EXPO_ACCESS_TOKEN?: string }, fetch?: FetchLike를 더한다(선택). env의 토큰이나 fetch가 없으면 푸시를 건너뛰고
//     원래 결과를 그대로 돌려준다(전역 fetch로 대신 부르지 않는다). 진입점은 Deno.env와 전역 fetch를 넣는다.
//   - 결과 모양은 #73·#82·#84 그대로다. 푸시가 실패해도(던짐·500·오류 티켓) 원래 결과는 ok: true다.
//   - check-attendance·set-fixed-schedule: 트랜잭션이 끝난 뒤 공통 보내기 동작을 부른다(그 호출이 만든 알림이 보내진다).
//   - send-message: 메시지를 저장한 뒤 그 방의 받는 사람(보낸 사람 제외, 현재 참여자, muted = false, 보낸 사람을 차단하지 않음,
//     users.status = active)의 기기로 data { type: "chat_message", room_id }를 보낸다. notifications 행은 만들지 않는다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { SUPABASE_DIR, createTestDb } from "../helpers/db.ts";
import { SEED } from "../helpers/seed-ids.ts";

export { SEED };
export { committingDb, postgresJsRunner, savepointDb } from "./79-fixture.ts";

export const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
export const EXPO_ACCESS_TOKEN = "qa85-expo-access-token";
export const ENV = { EXPO_ACCESS_TOKEN } as const;

/** Expo 푸시 토큰 모양의 가짜 값 */
export const expoToken = (tag: string) => `ExponentPushToken[qa85-${tag}]`;

/** 준비 데이터의 기기 토큰 */
export const TOKEN = {
  S2_IOS: expoToken("s2-ios"),
  S2_ANDROID: expoToken("s2-android"),
  T11: expoToken("t11"),
  /** seed의 학생1 토큰(형식은 Expo가 아니지만 줄은 있다) */
  S1_SEED: "dummy-push-token-8006-62",
} as const;

export const uuid85 = (n: number) => `00000000-0000-4000-8085-${String(n).padStart(12, "0")}`;

/** 종류별 고정 문구(docs/screens.md C-06). 앱·서버는 @vocals/shared notificationText를 쓴다 */
export const PHRASE = {
  homework_created: "새 숙제가 등록됐어요",
  feedback_added: "연습 영상에 피드백이 달렸어요",
  ticket_one_left: "수강권이 1회 남았어요",
  schedule_set: "레슨 일정이 정해졌어요",
  schedule_changed: "레슨 일정이 바뀌었어요",
  chat_message: "새 메시지가 왔어요",
} as const;

/** 지금 있는 알림을 모두 하루 전 것으로 옮긴다(서버 권한) */
export const AGE_NOTIFICATIONS_SQL = `update public.notifications set created_at = now() - interval '1 day'`;

const FIXTURE_SQL = `
${AGE_NOTIFICATIONS_SQL};
insert into public.push_tokens (user_id, token, platform) values
  ('${SEED.student2}', '${TOKEN.S2_IOS}', 'ios'),
  ('${SEED.student2}', '${TOKEN.S2_ANDROID}', 'android'),
  ('${SEED.trainerApproved}', '${TOKEN.T11}', 'ios');
`;

/** seed DB + 이번 준비 데이터(서버로 넣고 커밋한다) */
export async function createBundle85Db(): Promise<PGlite> {
  const db = await createTestDb();
  try {
    await db.transaction(async (tx) => {
      await tx.exec("set local role service_role");
      await tx.exec(FIXTURE_SQL);
    });
  } catch (error) {
    await db.close();
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`#85 준비 데이터를 서버(service_role)로 넣지 못했다: ${message}`, {
      cause: error,
    });
  }
  return db;
}

/** 다른 묶음의 준비 데이터 위에서: 지금 있는 알림을 하루 전 것으로 옮기고(커밋) 같은 db를 돌려준다 */
export async function ageNotifications(db: PGlite): Promise<PGlite> {
  await db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    await tx.exec(AGE_NOTIFICATIONS_SQL);
  });
  return db;
}

/** 서버 권한 트랜잭션에서 fn을 실행하고 항상 되돌린다 */
export async function inTx<T>(db: PGlite, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  let result: T | undefined;
  let failure: unknown;
  let failed = false;
  await db.transaction(async (tx) => {
    try {
      await tx.exec("set local role service_role");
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

/** 알림 한 줄을 만든다(서버). ago는 created_at을 now()에서 얼마 전으로 둘지(Postgres interval 글) */
export async function insertNotification(
  tx: Transaction | PGlite,
  userId: string,
  type: string,
  payload: Record<string, unknown>,
  ago = "0 seconds",
): Promise<string> {
  const r = await tx.query<{ id: string }>(
    `insert into public.notifications (user_id, type, payload, created_at)
     values ($1, $2, ($3::text)::jsonb, now() - ($4::text)::interval) returning id::text`,
    [userId, type, JSON.stringify(payload), ago],
  );
  const id = r.rows[0]?.id;
  if (!id) throw new Error("준비 작업: 알림을 만들지 못했다");
  return id;
}

/** notification_pushes에 줄이 있는 알림 id들 */
export async function pushedIds(tx: Transaction | PGlite): Promise<string[]> {
  const r = await tx.query<{ id: string }>(
    `select notification_id::text as id from public.notification_pushes order by 1`,
  );
  return r.rows.map((x) => x.id);
}

export type TokenRow = { user_id: string; token: string; platform: string };
export async function tokenRows(tx: Transaction | PGlite): Promise<TokenRow[]> {
  const r = await tx.query<TokenRow>(
    `select user_id::text, token, platform::text from public.push_tokens order by token`,
  );
  return r.rows;
}

export async function setStatus(tx: Transaction | PGlite, userId: string, status: string) {
  await tx.query(`update public.users set status = $2::public.users_status where id = $1`, [
    userId,
    status,
  ]);
}

// ---------------------------------------------------------------------------
// Expo 푸시 API 대역 (실제 네트워크 호출 금지)
// ---------------------------------------------------------------------------

export type ExpoMessage = {
  to: string | string[];
  title?: unknown;
  body?: unknown;
  data?: unknown;
  [key: string]: unknown;
};
export type ExpoCall = {
  url: string;
  method: string;
  authorization: string | null;
  contentType: string | null;
  messages: ExpoMessage[];
};
/** 보낸 (메시지, 토큰) 쌍 하나 */
export type Delivery = { token: string; title: string; body: string; data: unknown };

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<Response>;

export type ExpoDouble = {
  fetch: FetchLike;
  calls: ExpoCall[];
  /** 보낸 (메시지, 토큰) 쌍을 차례대로 */
  deliveries(): Delivery[];
  /** 그 토큰으로 간 것 */
  to(token: string): Delivery[];
};

export function expoDouble(
  options: {
    /** DeviceNotRegistered로 거절할 토큰 */
    deadTokens?: readonly string[];
    /** 다른 오류(MessageRateExceeded)로 거절할 토큰 */
    errorTokens?: readonly string[];
    /** throw: 네트워크 오류로 던짐, http500: 500 응답 */
    mode?: "ok" | "throw" | "http500";
  } = {},
): ExpoDouble {
  const calls: ExpoCall[] = [];
  let seq = 0;
  const header = (headers: unknown, name: string): string | null => {
    if (!headers) return null;
    if (headers instanceof Headers) return headers.get(name);
    for (const [k, v] of Object.entries(headers as Record<string, string>))
      if (k.toLowerCase() === name) return String(v);
    return null;
  };
  const fetch = (async (url: unknown, init?: unknown) => {
    // 동시 호출 판정: 응답 전에 다른 호출이 끼어들 틈을 준다
    await new Promise((resolve) => setTimeout(resolve, 5));
    const i = (init ?? {}) as { method?: string; headers?: unknown; body?: unknown };
    const raw = typeof i.body === "string" ? i.body : String(i.body ?? "");
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    const messages = (Array.isArray(parsed) ? parsed : parsed ? [parsed] : []) as ExpoMessage[];
    calls.push({
      url: String(url),
      method: String(i.method ?? "GET").toUpperCase(),
      authorization: header(i.headers, "authorization"),
      contentType: header(i.headers, "content-type"),
      messages,
    });
    if (options.mode === "throw") throw new TypeError("fetch failed (qa85 double)");
    if (options.mode === "http500")
      return new Response(JSON.stringify({ errors: [{ code: "INTERNAL" }] }), { status: 500 });
    const tickets = messages.flatMap((m) =>
      (Array.isArray(m.to) ? m.to : [m.to]).map((token) => {
        if (options.deadTokens?.includes(token))
          return {
            status: "error",
            message: `"${token}" is not a registered push notification recipient`,
            details: { error: "DeviceNotRegistered" },
          };
        if (options.errorTokens?.includes(token))
          return {
            status: "error",
            message: "rate exceeded",
            details: { error: "MessageRateExceeded" },
          };
        return { status: "ok", id: `qa85-ticket-${++seq}` };
      }),
    );
    return new Response(JSON.stringify({ data: tickets }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as FetchLike;
  const deliveries = () =>
    calls.flatMap((c) =>
      c.messages.flatMap((m) =>
        (Array.isArray(m.to) ? m.to : [m.to]).map((token) => ({
          token,
          title: typeof m.title === "string" ? m.title : "",
          body: typeof m.body === "string" ? m.body : "",
          data: m.data,
        })),
      ),
    );
  return { fetch, calls, deliveries, to: (token) => deliveries().filter((d) => d.token === token) };
}

/** 푸시에 들어가면 안 되는 이름들(모든 사용자 닉네임) */
export async function allNicknames(tx: Transaction | PGlite): Promise<string[]> {
  const r = await tx.query<{ nickname: string }>(`select nickname from public.users`);
  return r.rows.map((x) => x.nickname);
}

// ---------------------------------------------------------------------------
// 서버 함수 불러오기
// ---------------------------------------------------------------------------

export type Sql = { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> };
export type PushDb = Sql & { transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T> };
export type PushResult =
  { ok: true; [key: string]: unknown } | { ok: false; error: string; [key: string]: unknown };
export type RegisterPushToken = (
  deps: { db: PushDb },
  input: { callerId: string | null; body: unknown },
) => Promise<PushResult>;
export type UnregisterPushToken = RegisterPushToken;
export type SendPendingPushes = (
  deps: { db: PushDb; env: { EXPO_ACCESS_TOKEN?: string }; fetch: FetchLike },
  input: { callerId: string | null },
) => Promise<PushResult>;

export const FUNCTIONS_DIR = join(SUPABASE_DIR, "functions");

export async function loadCore<T>(name: string, exportName: string): Promise<T> {
  const path = join(FUNCTIONS_DIR, name, "core.ts");
  let mod: Record<string, unknown>;
  try {
    mod = (await import(/* @vite-ignore */ pathToFileURL(path).href)) as Record<string, unknown>;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`서버 함수 핵심 처리(${path})를 가져오지 못했다 (이슈 #85): ${message}`, {
      cause: error,
    });
  }
  const fn = mod[exportName];
  if (typeof fn !== "function")
    throw new Error(`${path}가 ${exportName} 함수를 내보내지 않는다 (이슈 #85)`);
  return fn as T;
}
export const loadRegisterPushToken = () =>
  loadCore<RegisterPushToken>("register-push-token", "registerPushToken");
export const loadUnregisterPushToken = () =>
  loadCore<UnregisterPushToken>("unregister-push-token", "unregisterPushToken");
export const loadSendPendingPushes = () =>
  loadCore<SendPendingPushes>("send-pending-pushes", "sendPendingPushes");
