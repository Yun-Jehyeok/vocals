import type { NotificationType } from "./domain.ts";

/**
 * 채팅 새 메시지 푸시의 `data.type` (CHAT-08, DM-06, erd 8장 "푸시 내용", 팀장 결정 2026-12-11 #85).
 * 채팅은 `notifications` 행을 만들지 않으므로 이 값은 `NOTIFICATION_TYPES`에 들지 않는다.
 */
export const CHAT_PUSH_TYPE = "chat_message" as const;
export type ChatPushType = typeof CHAT_PUSH_TYPE;

/**
 * 종류별 고정 문구 (NOTI-02, CHAT-08, docs/screens.md C-06, docs/prd.md 결정 필요 9, 팀장 결정 2026-12-11 #85 (6)).
 * C-06 줄과 푸시 제목에 같은 문구를 쓴다. 이름(트레이너·학생·보낸 사람·방)과 메시지 글은 넣지 않는다.
 */
export const NOTIFICATION_TEXTS: Readonly<Record<NotificationType | ChatPushType, string>> =
  Object.freeze({
    homework_created: "새 숙제가 등록됐어요",
    feedback_added: "연습 영상에 피드백이 달렸어요",
    ticket_one_left: "수강권이 1회 남았어요",
    schedule_set: "레슨 일정이 정해졌어요",
    schedule_changed: "레슨 일정이 바뀌었어요",
    attendance_unchecked: "출결 체크가 남았어요",
    chat_message: "새 메시지가 왔어요",
  });

/**
 * 알림 종류의 고정 문구 (NOTI-02, CHAT-08, ATT-04, C-06). 여섯 알림 종류와 `chat_message`에만 문구가 있고,
 * 그 밖의 값(옛 종류·빈 값·대소문자가 다른 값)은 null.
 */
export function notificationText(type: string): string | null {
  if (typeof type !== "string") return null;
  return Object.prototype.hasOwnProperty.call(NOTIFICATION_TEXTS, type)
    ? NOTIFICATION_TEXTS[type as keyof typeof NOTIFICATION_TEXTS]
    : null;
}

/**
 * C-06 줄에서 모르는 종류(옛 종류 등)에 쓰는 문구 (NOTI-02, docs/design.md NotificationRow, 팀장 결정 2026-12-11 #85).
 * 푸시는 모르는 종류를 보내지 않는다.
 */
export const UNKNOWN_NOTIFICATION_TEXT = "새 알림이 왔어요";

/**
 * 종류별 푸시 본문 한 줄 (NOTI-02, CHAT-08, DM-06, docs/design.md 4장 “푸시 문구”, 팀장 결정 2026-12-11 #85).
 * 제목은 `notificationText`, 본문은 이 안내 한 줄. 이름·닉네임·방 이름·메시지 글은 넣지 않는다.
 */
export const NOTIFICATION_PUSH_BODIES: Readonly<Record<NotificationType | ChatPushType, string>> =
  Object.freeze({
    homework_created: "눌러서 숙제를 확인해 보세요.",
    feedback_added: "눌러서 피드백을 확인해 보세요.",
    ticket_one_left: "눌러서 남은 레슨을 확인해 보세요.",
    schedule_set: "눌러서 다가오는 레슨을 확인해 보세요.",
    schedule_changed: "눌러서 바뀐 일정을 확인해 보세요.",
    attendance_unchecked: "눌러서 끝난 레슨의 출결을 체크해 주세요.",
    chat_message: "눌러서 채팅방에서 확인해 보세요.",
  });

/** 푸시 본문 (NOTI-02, CHAT-08). `notificationText`와 같은 종류에만 있고 그 밖의 값은 null */
export function notificationPushBody(type: string): string | null {
  if (typeof type !== "string") return null;
  return Object.prototype.hasOwnProperty.call(NOTIFICATION_PUSH_BODIES, type)
    ? NOTIFICATION_PUSH_BODIES[type as keyof typeof NOTIFICATION_PUSH_BODIES]
    : null;
}

/**
 * 알림 행을 눌렀을 때 갈 곳 (C-06). S-07이 생기기 전까지 앱은 S-07을 S-04로 보낸다.
 * T-12는 트레이너의 회차 상세(attendance_unchecked, ATT-04)
 */
export type NotificationDestination =
  | { screen: "S-14"; homework_id: string }
  | { screen: "S-16"; submission_id: string }
  | { screen: "S-07"; ticket_id: string }
  | { screen: "T-12"; session_id: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uuidKey(payload: unknown, key: string): string | null {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return null;
  const value = (payload as Record<string, unknown>)[key];
  return typeof value === "string" && UUID.test(value) ? value : null;
}

/**
 * 알림 행을 눌렀을 때 갈 곳 (NOTI-02, docs/screens.md C-06, erd 8장 "정한 type과 payload", 팀장 결정 2026-12-11 #85 (7)).
 *
 * - `homework_created` `{ homework_id }` → S-14 숙제 상세
 * - `feedback_added` `{ submission_id }` → S-16 피드백 보기
 * - `ticket_one_left`·`schedule_set`·`schedule_changed` `{ ticket_id }` → S-07 수강권 상세
 * - `attendance_unchecked` `{ session_id }` → T-12 회차 상세(트레이너, ATT-04, #149)
 * 모르는 종류(`chat_message` 포함, 알림 행이 아니다), payload가 객체가 아니거나 필요한 키가 uuid 문자열이 아니면 null
 * (앱은 이동하지 않고 "볼 수 없는 알림이에요"를 보인다).
 */
export function notificationDestination(
  type: string,
  payload: unknown,
): NotificationDestination | null {
  switch (type) {
    case "homework_created": {
      const id = uuidKey(payload, "homework_id");
      return id === null ? null : { screen: "S-14", homework_id: id };
    }
    case "feedback_added": {
      const id = uuidKey(payload, "submission_id");
      return id === null ? null : { screen: "S-16", submission_id: id };
    }
    case "ticket_one_left":
    case "schedule_set":
    case "schedule_changed": {
      const id = uuidKey(payload, "ticket_id");
      return id === null ? null : { screen: "S-07", ticket_id: id };
    }
    case "attendance_unchecked": {
      const id = uuidKey(payload, "session_id");
      return id === null ? null : { screen: "T-12", session_id: id };
    }
    default:
      return null;
  }
}

/** Expo 푸시 토큰의 최대 길이 (NOTI-01, erd 8장 "기기 토큰 등록·해제") */
export const MAX_PUSH_TOKEN_LENGTH = 200;

const EXPO_PUSH_TOKEN = /^(?:ExponentPushToken|ExpoPushToken)\[[^[\]]+\]$/;

/**
 * Expo 푸시 토큰 형식인가 (NOTI-01, erd 8장, 팀장 결정 2026-12-11 #85 (4)).
 * `ExponentPushToken[…]` 또는 `ExpoPushToken[…]`(괄호 안 1자 이상, 괄호 없음)이고 200자 이하.
 * 서버 함수 register-push-token이 쓴다.
 */
export function isExpoPushToken(token: unknown): token is string {
  return (
    typeof token === "string" &&
    token.length <= MAX_PUSH_TOKEN_LENGTH &&
    EXPO_PUSH_TOKEN.test(token)
  );
}
