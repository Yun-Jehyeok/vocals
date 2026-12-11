import { describe, expect, it } from "vitest";
import { NOTIFICATION_TYPES } from "./domain.ts";
import {
  CHAT_PUSH_TYPE,
  MAX_PUSH_TOKEN_LENGTH,
  NOTIFICATION_TEXTS,
  isExpoPushToken,
  notificationDestination,
  notificationText,
} from "./notification.ts";

const ID = "00000000-0000-4000-8085-0000000000aa";

describe("notificationText (NOTI-02, CHAT-08)", () => {
  it("NOTI-02 알림 종류마다 고정 문구가 있다", () => {
    for (const type of NOTIFICATION_TYPES) expect(notificationText(type)).toBeTruthy();
  });

  it("CHAT-08 채팅 푸시 문구는 '새 메시지가 왔어요'이고 chat_message는 알림 행 종류가 아니다", () => {
    expect(notificationText(CHAT_PUSH_TYPE)).toBe("새 메시지가 왔어요");
    expect(NOTIFICATION_TYPES as readonly string[]).not.toContain(CHAT_PUSH_TYPE);
  });

  it("NOTI-02 문구 목록은 다섯 종류와 chat_message뿐이다", () => {
    expect(Object.keys(NOTIFICATION_TEXTS).sort()).toEqual(
      [...NOTIFICATION_TYPES, CHAT_PUSH_TYPE].sort(),
    );
  });

  it("NOTI-02 모르는 종류·프로토타입 이름은 null", () => {
    expect(notificationText("toString")).toBeNull();
    expect(notificationText("constructor")).toBeNull();
    expect(notificationText("homework_submitted")).toBeNull();
  });
});

describe("notificationDestination (NOTI-02, HW-01)", () => {
  it("HW-01 homework_created → S-14", () => {
    expect(notificationDestination("homework_created", { homework_id: ID })).toEqual({
      screen: "S-14",
      homework_id: ID,
    });
  });

  it("NOTI-02 다른 키가 더 있어도 필요한 키만 쓴다", () => {
    expect(notificationDestination("feedback_added", { submission_id: ID, extra: 1 })).toEqual({
      screen: "S-16",
      submission_id: ID,
    });
  });

  it("NOTI-02 배열 payload·대문자 uuid", () => {
    expect(notificationDestination("ticket_one_left", [ID])).toBeNull();
    expect(notificationDestination("schedule_set", { ticket_id: ID.toUpperCase() })).toEqual({
      screen: "S-07",
      ticket_id: ID.toUpperCase(),
    });
  });
});

describe("isExpoPushToken (NOTI-01)", () => {
  it("NOTI-01 두 가지 Expo 형식을 받는다", () => {
    expect(isExpoPushToken("ExponentPushToken[abc]")).toBe(true);
    expect(isExpoPushToken("ExpoPushToken[abc]")).toBe(true);
  });

  it("NOTI-01 빈 괄호·괄호 없음·다른 형식·문자열이 아님은 false", () => {
    for (const bad of [
      "ExponentPushToken[]",
      "ExponentPushToken",
      "ExponentPushToken[abc",
      "fcm:abc",
      "",
      " ExponentPushToken[abc]",
      "ExponentPushToken[a]b]",
      123,
      null,
    ])
      expect(isExpoPushToken(bad)).toBe(false);
  });

  it("NOTI-01 경계: 200자는 되고 201자는 안 된다", () => {
    const prefix = "ExponentPushToken[";
    const ok = `${prefix}${"a".repeat(MAX_PUSH_TOKEN_LENGTH - prefix.length - 1)}]`;
    expect(ok).toHaveLength(200);
    expect(isExpoPushToken(ok)).toBe(true);
    expect(isExpoPushToken(`${prefix}a${ok.slice(prefix.length)}`)).toBe(false);
  });
});
