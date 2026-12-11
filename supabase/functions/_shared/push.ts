// 푸시 보내기 공통 동작 (이슈 #85, docs/erd.md 8장 "푸시 보내기", docs/tech-stack.md 3.6 "Expo 푸시 연결 방식",
// 팀장 결정 2026-12-11 #85 (3)(4)(5)(6), NOTI-01, NOTI-02, CHAT-08, DM-06)
//
// send-pending-pushes, check-attendance·set-fixed-schedule(트랜잭션이 끝난 뒤), send-message(메시지 저장 뒤)가 함께 쓴다.
// core.ts처럼 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
// 비밀값(EXPO_ACCESS_TOKEN)과 fetch는 인자로만 받는다. 진입점(index.ts)이 Deno.env와 전역 fetch를 넣는다.
// 로그를 남기지 않는다: 토큰·사용자 id·알림 내용을 다루므로(CLAUDE.md 보안) 실패는 조용히 넘긴다.
import { CHAT_PUSH_TYPE, notificationPushBody, notificationText } from "@vocals/shared";

export interface PushSql {
  query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

/** 서버 권한(RLS를 거치지 않는) Postgres 연결. transaction(fn)은 fn이 던지면 전부 되돌린다 */
export interface PushDb extends PushSql {
  transaction<T>(fn: (tx: PushSql) => Promise<T>): Promise<T>;
}

/** 진입점은 Deno.env의 EXPO_ACCESS_TOKEN 값을 넘긴다. 없거나 빈 글자면 설정되지 않은 것이다 */
export interface PushEnv {
  EXPO_ACCESS_TOKEN?: string;
}

/** 진입점은 전역 fetch를 넘긴다. 테스트만 대역을 넘긴다 */
export type PushFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<Response>;

/** 푸시를 붙이는 함수들의 deps에 더하는 것(선택). 둘 중 하나라도 없으면 푸시를 건너뛴다 */
export interface PushDeps {
  env?: PushEnv;
  fetch?: PushFetch;
}

export const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

/** Expo 푸시 API 한 요청에 담는 메시지 수의 상한 (tech-stack 3.6) */
export const EXPO_PUSH_BATCH_SIZE = 100;

/** Expo 응답을 기다리는 시간. 넘으면 그 묶음은 실패로 보고 다시 보내지 않는다 */
export const EXPO_PUSH_TIMEOUT_MS = 10_000;

/** 만든 지 이 시간 안의 알림만 보낸다 (erd 8장 "공통 보내기 동작") */
export const PUSH_WINDOW_SQL = "10 minutes";

/** 비밀값이 있으면 그 값, 없거나 비었으면 null (not_configured) */
export function expoAccessToken(env: PushEnv | undefined): string | null {
  const value = env?.EXPO_ACCESS_TOKEN;
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** 보낼 메시지 하나(기기 하나) */
interface Outgoing {
  token: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
}

interface Ticket {
  status?: unknown;
  details?: { error?: unknown } | null;
}

/**
 * 메시지마다 들어갈 글. 제목은 종류별 고정 문구, 본문은 종류별 안내 한 줄(docs/design.md “푸시 문구”).
 * 이름·메시지 글을 넣지 않는다(prd 결정 필요 9)
 */
function content(type: string): { title: string; body: string } | null {
  const title = notificationText(type);
  const body = notificationPushBody(type);
  return title === null || body === null ? null : { title, body };
}

/**
 * Expo 푸시 API로 보낸다. 100개씩 묶어 보내고, 티켓이 DeviceNotRegistered인 토큰의 push_tokens 줄을 지운다.
 * 다른 오류·네트워크 실패·200이 아닌 응답은 그 묶음을 다시 보내지 않고 넘어간다(receipt는 보지 않는다).
 */
async function deliver(
  db: PushSql,
  accessToken: string,
  fetchFn: PushFetch,
  messages: readonly Outgoing[],
): Promise<void> {
  for (let start = 0; start < messages.length; start += EXPO_PUSH_BATCH_SIZE) {
    const batch = messages.slice(start, start + EXPO_PUSH_BATCH_SIZE);
    let tickets: Ticket[];
    try {
      const res = await fetchFn(EXPO_PUSH_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(
          batch.map((m) => ({ to: m.token, title: m.title, body: m.body, data: m.data })),
        ),
        signal: AbortSignal.timeout(EXPO_PUSH_TIMEOUT_MS),
      });
      if (res.status !== 200) continue;
      const parsed = (await res.json()) as { data?: unknown } | null;
      tickets = Array.isArray(parsed?.data) ? (parsed.data as Ticket[]) : [];
    } catch {
      continue;
    }
    const dead = new Set<string>();
    batch.forEach((message, i) => {
      const ticket = tickets[i];
      if (ticket?.status === "error" && ticket.details?.error === "DeviceNotRegistered")
        dead.add(message.token);
    });
    for (const token of dead) {
      await db.query(`delete from public.push_tokens where token = $1::text`, [token]);
    }
  }
}

type ClaimedRow = { id: string; type: string; payload: unknown; token: string };

/**
 * 공통 보내기 동작 (erd 8장, NOTI-02): 만든 지 10분 안이고 notification_pushes 줄이 없는 알림을 가져가며
 * 줄을 만들고(한 트랜잭션, 고유 키 충돌은 건너뜀 = 동시에 불려도 한 번만), 받는 사람이 active이면 그 사람의 모든 기기로 보낸다.
 * 기기가 없거나 Expo가 거절해도 표시 줄은 남는다. 비밀값이 없으면 아무것도 하지 않는다(줄도 만들지 않는다).
 * 표시 줄 만들기(DB)가 실패하면 던진다. Expo 쪽 실패는 던지지 않는다.
 */
export async function dispatchPendingPushes(
  db: PushDb,
  env: PushEnv | undefined,
  fetchFn: PushFetch,
): Promise<void> {
  const accessToken = expoAccessToken(env);
  if (accessToken === null) return;

  const rows = await db.transaction(
    async (tx) =>
      (
        await tx.query<ClaimedRow>(
          `with claimed as (
             insert into public.notification_pushes (notification_id)
             select n.id
               from public.notifications n
              where n.created_at > now() - interval '${PUSH_WINDOW_SQL}'
                and not exists (
                  select 1 from public.notification_pushes p where p.notification_id = n.id
                )
             on conflict (notification_id) do nothing
             returning notification_id
           )
           select n.id::text as id, n.type, n.payload, t.token
             from claimed c
             join public.notifications n on n.id = c.notification_id
             join public.users u on u.id = n.user_id and u.status = 'active'
             join public.push_tokens t on t.user_id = n.user_id
            order by n.created_at, n.id, t.token`,
        )
      ).rows,
  );

  const messages: Outgoing[] = [];
  for (const row of rows) {
    const text = content(row.type);
    if (text === null) continue;
    messages.push({
      token: row.token,
      ...text,
      data: { notification_id: row.id, type: row.type, payload: row.payload },
    });
  }
  if (messages.length > 0) await deliver(db, accessToken, fetchFn, messages);
}

/**
 * 다른 함수가 끝난 뒤 부르는 푸시 (check-attendance·set-fixed-schedule). 비밀값이나 fetch가 없으면 건너뛰고,
 * 무엇이 실패해도 던지지 않는다(원래 작업은 성공 그대로, 팀장 결정 #85 (3)).
 */
export async function pushPendingAfterWork(db: PushDb, deps: PushDeps): Promise<void> {
  if (!deps.fetch || expoAccessToken(deps.env) === null) return;
  try {
    await dispatchPendingPushes(db, deps.env, deps.fetch);
  } catch {
    // 푸시 실패는 원래 작업을 실패로 만들지 않는다. 로그에 알림·사용자 정보를 남기지 않는다.
  }
}

/**
 * 채팅 새 메시지 푸시 (CHAT-08, DM-06, erd 7·8장): 보낸 사람을 뺀 그 방의 현재 참여자 중 muted가 아니고
 * 보낸 사람을 차단하지 않았고 active인 사람의 모든 기기로 data { type: "chat_message", room_id }를 보낸다.
 * notifications 행을 만들지 않는다. 비밀값이나 fetch가 없으면 건너뛰고, 무엇이 실패해도 던지지 않는다.
 */
export async function pushChatMessage(
  db: PushSql,
  deps: PushDeps,
  input: { roomId: string; senderId: string },
): Promise<void> {
  const accessToken = expoAccessToken(deps.env);
  if (!deps.fetch || accessToken === null) return;
  try {
    const tokens = (
      await db.query<{ token: string }>(
        `select t.token
           from public.chat_members m
           join public.users u on u.id = m.user_id and u.status = 'active'
           join public.push_tokens t on t.user_id = m.user_id
          where m.room_id = $1::uuid
            and m.left_at is null
            and m.muted = false
            and m.user_id <> $2::uuid
            and not exists (
              select 1 from public.blocks b
               where b.blocker_id = m.user_id and b.blocked_id = $2::uuid
            )
          order by t.token`,
        [input.roomId, input.senderId],
      )
    ).rows;
    const text = content(CHAT_PUSH_TYPE);
    if (tokens.length === 0 || text === null) return;
    await deliver(
      db,
      accessToken,
      deps.fetch,
      tokens.map(({ token }) => ({
        token,
        ...text,
        data: { type: CHAT_PUSH_TYPE, room_id: input.roomId },
      })),
    );
  } catch {
    // 푸시 실패는 메시지 보내기를 실패로 만들지 않는다. 로그에 방·사용자 정보를 남기지 않는다.
  }
}
