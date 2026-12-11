// 푸시 data 읽기와 열어 둔 채팅방(#85 NOTI-02, CHAT-08, DM-06)
import { isOpenChatPush, markChatRoomOpen, parsePushData } from "./pushData";

const ROOM = "00000000-0000-4085-8085-000000000801";
const OTHER_ROOM = "00000000-0000-4085-8085-000000000802";
const NOTI = "00000000-0000-4085-8085-000000000701";

describe("parsePushData — NOTI-02, CHAT-08", () => {
  it("NOTI-02 알림 행 푸시는 { notification_id, type, payload }", () => {
    expect(
      parsePushData({
        notification_id: NOTI,
        type: "homework_created",
        payload: { homework_id: NOTI },
      }),
    ).toEqual({
      kind: "notification",
      id: NOTI,
      type: "homework_created",
      payload: { homework_id: NOTI },
    });
  });

  it("NOTI-02 모르는 type도 알림 행이면 알림으로 읽는다(열 때 '볼 수 없는 알림')", () => {
    expect(parsePushData({ notification_id: NOTI, type: "homework_submitted" })).toEqual({
      kind: "notification",
      id: NOTI,
      type: "homework_submitted",
      payload: null,
    });
  });

  it("CHAT-08 채팅 푸시는 그 방", () => {
    expect(parsePushData({ type: "chat_message", room_id: ROOM })).toEqual({
      kind: "chat",
      roomId: ROOM,
    });
  });

  it("NOTI-02 모양이 다르면 null(아무 데도 가지 않는다)", () => {
    expect(parsePushData(null)).toBeNull();
    expect(parsePushData("x")).toBeNull();
    expect(parsePushData([])).toBeNull();
    expect(parsePushData({ type: "chat_message", room_id: "../x" })).toBeNull();
    expect(parsePushData({ type: "homework_created", payload: {} })).toBeNull();
  });
});

describe("isOpenChatPush — CHAT-08, DM-06", () => {
  it("CHAT-08 열어 둔 방의 채팅 푸시만 true, 방을 닫으면 false", () => {
    const close = markChatRoomOpen(ROOM);
    expect(isOpenChatPush({ type: "chat_message", room_id: ROOM })).toBe(true);
    expect(isOpenChatPush({ type: "chat_message", room_id: OTHER_ROOM })).toBe(false);
    expect(isOpenChatPush({ notification_id: NOTI, type: "feedback_added" })).toBe(false);
    close();
    expect(isOpenChatPush({ type: "chat_message", room_id: ROOM })).toBe(false);
  });

  it("DM-06 다른 방이 열리면 앞 방의 닫기는 새 방을 지우지 않는다", () => {
    const closeFirst = markChatRoomOpen(ROOM);
    const closeSecond = markChatRoomOpen(OTHER_ROOM);
    closeFirst();
    expect(isOpenChatPush({ type: "chat_message", room_id: OTHER_ROOM })).toBe(true);
    closeSecond();
    expect(isOpenChatPush({ type: "chat_message", room_id: OTHER_ROOM })).toBe(false);
  });
});
