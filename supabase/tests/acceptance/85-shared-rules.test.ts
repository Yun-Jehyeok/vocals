// 인수 테스트: 이슈 #85 푸시 알림 — 공유 규칙(packages/shared): 알림 종류 목록, 고정 문구, 알림 → 이동할 화면
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 팀장 결정 2026-12-11 #85 (1)(6)(7), docs/erd.md 8장 "정한 type과 payload"(파일럿 type은 다섯 개뿐, 값 목록은 packages/shared),
//   docs/screens.md C-06(종류별 고정 문구, 줄을 누르면 이동), PRD NOTI-02, HW-01
//
// 기대하는 내보내기(@vocals/shared). 이름은 문서에 없어 QA가 정했다. 앱(C-06·푸시 누름)과 서버 함수(푸시 제목·본문)가 같은 것을 쓴다.
//   NOTIFICATION_TYPES: 정확히 ["homework_created", "feedback_added", "ticket_one_left", "schedule_set", "schedule_changed",
//     "attendance_unchecked"](순서 무관). #149(decisions 2026-12-21, erd 8장 "파일럿의 type은 위 여섯 개뿐")에서 QA가 여섯 개로 옮겼다.
//     attendance_unchecked의 문구·갈 곳은 149-shared-rules.test.ts가 본다.
//   NotificationPayloads.homework_created: { homework_id: string }
//   CHAT_PUSH_TYPE: "chat_message"  — 채팅 푸시 data.type. NOTIFICATION_TYPES에 들지 않는다
//   notificationText(type: string): string | null
//     — 종류별 고정 문구(C-06). 다섯 종류와 chat_message에 문구, 그 밖의 값은 null
//   notificationDestination(type: string, payload: unknown):
//       { screen: "S-14"; homework_id: string } | { screen: "S-16"; submission_id: string } | { screen: "S-07"; ticket_id: string } | null
//     — 알림 행을 눌렀을 때 갈 곳. homework_created → S-14, feedback_added → S-16, ticket_one_left·schedule_set·schedule_changed → S-07
//       (앱은 S-07이 생기기 전까지 S-04로 보낸다). 모르는 type, payload가 객체가 아니거나 필요한 키가 uuid 문자열이 아니면 null.
import * as shared from "@vocals/shared";
import { describe, expect, it } from "vitest";

const exports_ = shared as unknown as Record<string, unknown>;
function fn<T>(name: string): T {
  const value = exports_[name];
  if (typeof value !== "function")
    throw new Error(`@vocals/shared에 함수 ${name}이(가) 없다 (이슈 #85)`);
  return value as T;
}
const text = (type: string) => fn<(t: string) => string | null>("notificationText")(type);
const dest = (type: string, payload: unknown) =>
  fn<(t: string, p: unknown) => unknown>("notificationDestination")(type, payload);

const ID = "00000000-0000-4000-8085-000000000777";

describe("#85 알림 종류 목록 — NOTI-02, HW-01", () => {
  it("NOTIFICATION_TYPES는 파일럿 여섯 종류뿐(homework_created, #149 attendance_unchecked가 더해짐)", () => {
    expect([...(exports_.NOTIFICATION_TYPES as readonly string[])].sort()).toEqual([
      "attendance_unchecked",
      "feedback_added",
      "homework_created",
      "schedule_changed",
      "schedule_set",
      "ticket_one_left",
    ]);
  });
  it("CHAT_PUSH_TYPE은 chat_message이고 알림 행 종류가 아니다", () => {
    expect(exports_.CHAT_PUSH_TYPE).toBe("chat_message");
    expect(exports_.NOTIFICATION_TYPES as readonly string[]).not.toContain("chat_message");
  });
});

describe("#85 종류별 고정 문구(C-06) — NOTI-02", () => {
  it.each([
    ["homework_created", "새 숙제가 등록됐어요"],
    ["feedback_added", "연습 영상에 피드백이 달렸어요"],
    ["ticket_one_left", "수강권이 1회 남았어요"],
    ["schedule_set", "레슨 일정이 정해졌어요"],
    ["schedule_changed", "레슨 일정이 바뀌었어요"],
    ["chat_message", "새 메시지가 왔어요"],
  ])("%s → %s", (type, phrase) => {
    expect(text(type)).toBe(phrase);
  });
  it.each(["homework_submitted", "", "unknown", "HOMEWORK_CREATED"])(
    "모르는 종류 %j → null",
    (t) => {
      expect(text(t)).toBeNull();
    },
  );
});

describe("#85 알림을 눌렀을 때 갈 곳(C-06) — NOTI-02", () => {
  it.each<[string, unknown, unknown]>([
    ["homework_created", { homework_id: ID }, { screen: "S-14", homework_id: ID }],
    ["feedback_added", { submission_id: ID }, { screen: "S-16", submission_id: ID }],
    ["ticket_one_left", { ticket_id: ID }, { screen: "S-07", ticket_id: ID }],
    ["schedule_set", { ticket_id: ID }, { screen: "S-07", ticket_id: ID }],
    ["schedule_changed", { ticket_id: ID }, { screen: "S-07", ticket_id: ID }],
  ])("%s %j → %j", (type, payload, expected) => {
    expect(dest(type, payload)).toEqual(expected);
  });

  it.each<[string, string, unknown]>([
    ["모르는 종류", "homework_submitted", { screen: "T-17" }],
    ["옛 payload 모양(screen만)", "homework_created", { screen: "S-14" }],
    ["필요한 키 없음", "feedback_added", { homework_id: ID }],
    ["uuid가 아님", "homework_created", { homework_id: "abc" }],
    ["문자열이 아님", "schedule_set", { ticket_id: 123 }],
    ["payload가 객체가 아님", "ticket_one_left", "ticket"],
    ["payload null", "homework_created", null],
    ["채팅 종류(알림 행이 아님)", "chat_message", { room_id: ID }],
  ])("%s → null", (_n, type, payload) => {
    expect(dest(type, payload)).toBeNull();
  });
});
