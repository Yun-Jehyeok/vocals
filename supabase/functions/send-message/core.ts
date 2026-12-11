// 메시지 보내기 서버 함수의 핵심 처리 (이슈 #84, 팀장 결정 2026-12-11 #84 (4)(5)(6), docs/erd.md 7장 "채팅 서버 쪽 동작",
// CHAT-03, CHAT-05, CHAT-07, CHAT-08, DM-01, DM-03, DM-04, DM-05, DM-06, ADM-04)
//
// Deno 진입점(index.ts)과 나눈다. 이 파일은 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
//
// - 입력은 방 id(room_id)와 글(body)뿐이다. 파일럿은 텍스트만 받는다(결정 (5)): kind가 text가 아니거나 image_url 키가 있으면
//   invalid_request.
// - 판정 차례: unauthenticated → invalid_request → not_member → restricted → invalid_body → forbidden_word.
//   보내는 사람은 탈퇴하지 않았고 그 방의 현재 참여자(left_at 없음)다. 이용 제한 중이면 restricted(ADM-04).
//   글은 @vocals/shared normalizeMessageBody(앞뒤 공백 제거 1~1000자), 금칙어는 containsForbiddenWord
//   (deps.forbiddenWords를 주지 않으면 FORBIDDEN_WORDS, 파일럿은 빈 목록이라 거르지 않는다).
// - 저장은 messages 한 줄(kind = text, image_url·hidden_by 없음). DB 트리거(messages_before_write·이용 제한)가 한 번 더 막는다.
// - notifications 행을 만들지 않는다(결정 (6)). 로그를 남기지 않는다(글·사용자 id를 다루지 않게, CLAUDE.md 보안).
// - 저장한 뒤 채팅 푸시를 보낸다(#85, CHAT-08, DM-06, _shared/push.ts pushChatMessage): 보낸 사람을 뺀 현재 참여자 중
//   muted가 아니고 보낸 사람을 차단하지 않았고 active인 사람의 기기로. deps.env·deps.fetch가 없으면 건너뛰고,
//   푸시가 실패해도 메시지 보내기는 성공이다.
import { containsForbiddenWord, normalizeMessageBody } from "@vocals/shared";
import { pushChatMessage } from "../_shared/push.ts";
import type { PushDeps } from "../_shared/push.ts";

export interface ChatSql {
  query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

/** 서버 권한(RLS를 거치지 않는) Postgres 연결. transaction(fn)은 fn이 던지면 전부 되돌린다 */
export interface ChatDb extends ChatSql {
  transaction<T>(fn: (tx: ChatSql) => Promise<T>): Promise<T>;
}

export const SEND_MESSAGE_ERROR_CODES = [
  "unauthenticated",
  "invalid_request",
  "not_member",
  "restricted",
  "invalid_body",
  "forbidden_word",
] as const;
export type SendMessageErrorCode = (typeof SEND_MESSAGE_ERROR_CODES)[number];

export interface SentMessage {
  id: string;
  room_id: string;
  sender_id: string;
  kind: "text";
  body: string;
  created_at: string;
}

export type SendMessageResult =
  { ok: true; message: SentMessage } | { ok: false; error: SendMessageErrorCode };

export interface SendMessageInput {
  /** 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null */
  callerId: string | null;
  /** { room_id, body } (body는 사용자가 쓴 글 그대로) */
  body: unknown;
}

export interface SendMessageDeps extends PushDeps {
  db: ChatDb;
  /** 금칙어 목록. 주지 않으면 @vocals/shared FORBIDDEN_WORDS. 진입점은 주지 않는다 */
  forbiddenWords?: readonly string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

class Rejected extends Error {
  constructor(readonly code: SendMessageErrorCode) {
    super(code);
  }
}

type StoredRow = {
  id: string;
  room_id: string;
  sender_id: string;
  body: string;
  created_at: unknown;
};

const timeText = (value: unknown): string =>
  value instanceof Date ? value.toISOString() : String(value);

async function send(
  tx: ChatSql,
  deps: SendMessageDeps,
  callerId: string,
  roomId: string,
  raw: string,
): Promise<SentMessage> {
  // CHAT-03, DM-01, AUTH-08: 탈퇴하지 않은 현재 참여자만
  const member = await tx.query<{ found: boolean }>(
    `select exists (
       select 1
         from public.chat_members m
         join public.users u on u.id = m.user_id
        where m.room_id = $1::uuid
          and m.user_id = $2::uuid
          and m.left_at is null
          and u.status = 'active'
     ) as found`,
    [roomId, callerId],
  );
  if (member.rows[0]?.found !== true) throw new Rejected("not_member");

  // ADM-04
  const restricted = await tx.query<{ found: boolean }>(
    `select exists (
       select 1 from public.user_restrictions x where x.user_id = $1::uuid and x.lifted_at is null
     ) as found`,
    [callerId],
  );
  if (restricted.rows[0]?.found === true) throw new Rejected("restricted");

  // CHAT-05, DM-04: 앞뒤 공백을 지운 1~1000자
  const text = normalizeMessageBody(raw);
  if (text === null) throw new Rejected("invalid_body");

  // CHAT-07, DM-05: 금칙어(목록이 비면 거르지 않는다)
  if (containsForbiddenWord(text, deps.forbiddenWords)) throw new Rejected("forbidden_word");

  const inserted = await tx.query<StoredRow>(
    `insert into public.messages (room_id, sender_id, kind, body)
     values ($1::uuid, $2::uuid, 'text', $3::text)
     returning id::text as id, room_id::text as room_id, sender_id::text as sender_id, body, created_at`,
    [roomId, callerId, text],
  );
  const row = inserted.rows[0];
  if (!row) throw new Error("message insert returned no row");
  return {
    id: row.id,
    room_id: row.room_id,
    sender_id: row.sender_id,
    kind: "text",
    body: row.body,
    created_at: timeText(row.created_at),
  };
}

/** 메시지 보내기 (이슈 #84 완료 조건 11·14~18) */
export async function sendMessage(
  deps: SendMessageDeps,
  input: SendMessageInput,
): Promise<SendMessageResult> {
  const callerId = input.callerId;
  if (typeof callerId !== "string" || !UUID.test(callerId))
    return { ok: false, error: "unauthenticated" };

  const body = input.body;
  if (
    !isObject(body) ||
    typeof body.room_id !== "string" ||
    !UUID.test(body.room_id) ||
    typeof body.body !== "string" ||
    ("kind" in body && body.kind !== "text") ||
    "image_url" in body
  )
    return { ok: false, error: "invalid_request" };
  const roomId = body.room_id.toLowerCase();
  const raw = body.body;
  const me = callerId.toLowerCase();

  let message: SentMessage;
  try {
    message = await deps.db.transaction((tx) => send(tx, deps, me, roomId, raw));
  } catch (error) {
    if (error instanceof Rejected) return { ok: false, error: error.code };
    throw error;
  }
  // 채팅 푸시 (CHAT-08, DM-06, #85): 저장한 뒤. 실패해도 메시지 보내기는 성공
  await pushChatMessage(deps.db, deps, { roomId: message.room_id, senderId: me });
  return { ok: true, message };
}
