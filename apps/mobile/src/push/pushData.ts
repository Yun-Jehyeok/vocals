// 서버가 보낸 푸시 data 읽기(#85, docs/erd.md 8장 “푸시 내용”, supabase/functions/_shared/push.ts).
// - 알림 행 푸시: { notification_id, type, payload } → C-06 줄을 누른 것과 같다(NOTI-02)
// - 채팅 푸시: { type: "chat_message", room_id } → 그 방(CHAT-08, DM-06). 알림 행이 없다
// 지금 열어 둔 채팅방(S-18·S-21·T-22 방)을 여기에 적어 두고, 그 방의 채팅 푸시는 앱을 쓰는 중에 보이지 않게 한다.
import { CHAT_PUSH_TYPE } from "@vocals/shared";

export type PushTarget =
  | { kind: "notification"; id: string; type: string; payload: unknown }
  | { kind: "chat"; roomId: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

/** 푸시 data → 갈 곳. 모르는 모양이면 null(아무것도 하지 않는다) */
export function parsePushData(data: unknown): PushTarget | null {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  if (d.type === CHAT_PUSH_TYPE)
    return isUuid(d.room_id) ? { kind: "chat", roomId: d.room_id } : null;
  if (!isUuid(d.notification_id)) return null;
  return {
    kind: "notification",
    id: d.notification_id,
    type: typeof d.type === "string" ? d.type : "",
    payload: d.payload ?? null,
  };
}

/** 지금 화면에 열려 있는 채팅방 id */
let openRoomId: string | null = null;

/** 채팅방 화면이 보일 때 부르고, 돌려받은 함수로 지운다 */
export function markChatRoomOpen(roomId: string): () => void {
  openRoomId = roomId;
  return () => {
    if (openRoomId === roomId) openRoomId = null;
  };
}

/** 이 푸시가 지금 열어 둔 채팅방의 채팅 푸시인가 */
export function isOpenChatPush(data: unknown): boolean {
  const target = parsePushData(data);
  return target?.kind === "chat" && target.roomId === openRoomId;
}
