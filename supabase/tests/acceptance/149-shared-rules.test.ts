// 인수 테스트: 이슈 #149 출결 미체크 알림 — 공유 규칙(packages/shared): 알림 종류, 고정 문구, 눌렀을 때 갈 곳, 대상 판정
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #149 "만드는 것"(packages/shared), docs/decisions.md 2026-12-21 #149 (1)(4), docs/erd.md 8장 `attendance_unchecked`,
//   docs/screens.md C-06(고정 문구, `attendance_unchecked` → T-12), PRD ATT-04, ATT-03, NOTI-02
//
// 기대하는 내보내기(@vocals/shared). #85의 이름을 그대로 쓰고, 새 판정 함수 이름은 문서에 없어 QA가 정했다.
//   NOTIFICATION_TYPES: #85의 다섯 개 + "attendance_unchecked"(85-shared-rules.test.ts가 여섯 개 전체를 본다)
//   notificationText("attendance_unchecked") === "출결 체크가 남았어요"
//   notificationPushBody("attendance_unchecked") === "눌러서 끝난 레슨의 출결을 체크해 주세요."
//   notificationDestination("attendance_unchecked", { session_id }) → { screen: "T-12", session_id }
//     payload가 객체가 아니거나 session_id가 uuid 문자열이 아니면 null(앱은 "볼 수 없는 알림이에요").
//   needsAttendanceReminder(input, now): boolean — 입력 모양은 needsAttendanceCheck와 같다
//     ({ session: { status, ends_at }, attendees: { attendance, ticket?: { status } | null }[] }).
//     needsAttendanceCheck와 같은 기준(scheduled, attendance = none이고 수강권이 ended가 아닌 행이 있다) +
//     ends_at + 1시간 ≤ now < ends_at + 25시간.
import * as shared from "@vocals/shared";
import { describe, expect, it } from "vitest";

const exports_ = shared as unknown as Record<string, unknown>;
function fn<T>(name: string): T {
  const value = exports_[name];
  if (typeof value !== "function")
    throw new Error(`@vocals/shared에 함수 ${name}이(가) 없다 (이슈 #149)`);
  return value as T;
}
const text = (type: string) => fn<(t: string) => string | null>("notificationText")(type);
const pushBody = (type: string) => fn<(t: string) => string | null>("notificationPushBody")(type);
const dest = (type: string, payload: unknown) =>
  fn<(t: string, p: unknown) => unknown>("notificationDestination")(type, payload);

type Attendee = { attendance: string; ticket?: { status: string } | null };
type Input = { session: { status: string; ends_at: string }; attendees: Attendee[] };
const reminder = (input: Input, now: Date) =>
  fn<(i: Input, n: Date) => boolean>("needsAttendanceReminder")(input, now);
const check = (input: Input, now: Date) =>
  fn<(i: Input, n: Date) => boolean>("needsAttendanceCheck")(input, now);

const ID = "00000000-0000-4000-8149-000000000777";
const ENDS = "2026-12-21T10:50:00.000Z";
const at = (minutesAfterEnd: number) => new Date(Date.parse(ENDS) + minutesAfterEnd * 60_000);
const input = (attendees: Attendee[], status = "scheduled"): Input => ({
  session: { status, ends_at: ENDS },
  attendees,
});
const ACTIVE = { status: "active" };
const ENDED = { status: "ended" };

describe("#149 알림 종류와 고정 문구 — ATT-04, NOTI-02", () => {
  it("ATT-04 NOTIFICATION_TYPES에 attendance_unchecked가 있다", () => {
    expect(exports_.NOTIFICATION_TYPES as readonly string[]).toContain("attendance_unchecked");
  });
  it("NOTI-02 제목(C-06 줄과 같음) '출결 체크가 남았어요'", () => {
    expect(text("attendance_unchecked")).toBe("출결 체크가 남았어요");
  });
  it("NOTI-02 푸시 본문 '눌러서 끝난 레슨의 출결을 체크해 주세요.'", () => {
    expect(pushBody("attendance_unchecked")).toBe("눌러서 끝난 레슨의 출결을 체크해 주세요.");
  });
  it.each(["ATTENDANCE_UNCHECKED", "attendance_checked", "attendance"])(
    "NOTI-02 비슷한 모르는 종류 %j → 문구 없음",
    (t) => {
      expect(text(t)).toBeNull();
      expect(pushBody(t)).toBeNull();
    },
  );
});

describe("#149 attendance_unchecked를 누르면 T-12 — ATT-04, NOTI-02", () => {
  it("ATT-04 { session_id } → { screen: 'T-12', session_id }", () => {
    expect(dest("attendance_unchecked", { session_id: ID })).toEqual({
      screen: "T-12",
      session_id: ID,
    });
  });
  it.each<[string, unknown]>([
    ["session_id 없음", {}],
    ["다른 키(ticket_id)", { ticket_id: ID }],
    ["uuid가 아님", { session_id: "abc" }],
    ["문자열이 아님", { session_id: 7 }],
    ["payload null", null],
    ["payload가 배열", [ID]],
    ["payload가 문자열", ID],
  ])("NOTI-02 %s → null", (_n, payload) => {
    expect(dest("attendance_unchecked", payload)).toBeNull();
  });
  it("NOTI-02 다른 종류의 payload에 session_id가 있어도 T-12로 가지 않는다", () => {
    expect(dest("schedule_set", { session_id: ID })).toBeNull();
  });
});

describe("#149 대상 판정 needsAttendanceReminder — ATT-04, ATT-03", () => {
  const unchecked = [{ attendance: "none", ticket: ACTIVE }];

  it.each<[string, number, boolean]>([
    ["종료 59분 뒤", 59, false],
    ["종료 정확히 1시간 뒤", 60, true],
    ["종료 2시간 뒤", 120, true],
    ["종료 24시간 59분 뒤", 24 * 60 + 59, true],
    ["종료 정확히 25시간 뒤", 25 * 60, false],
    ["종료 3일 뒤", 3 * 24 * 60, false],
    ["종료 전(30분 전)", -30, false],
  ])("ATT-04 미체크 행, %s → %s", (_n, minutes, expected) => {
    expect(reminder(input(unchecked), at(minutes))).toBe(expected);
  });

  it.each<[string, Input]>([
    ["취소된 회차", input(unchecked, "canceled")],
    ["모두 출석", input([{ attendance: "present", ticket: ACTIVE }])],
    ["사전 취소만", input([{ attendance: "pre_canceled", ticket: ACTIVE }])],
    [
      "결석·보강",
      input([
        { attendance: "absent", ticket: ACTIVE },
        { attendance: "makeup", ticket: ACTIVE },
      ]),
    ],
    ["미체크 행이 끝난 수강권", input([{ attendance: "none", ticket: ENDED }])],
    ["참여 행 없음", input([])],
  ])("ATT-03 %s → false(종료 2시간 뒤)", (_n, i) => {
    expect(reminder(i, at(120))).toBe(false);
  });

  it("ATT-04 그룹: 한 명은 출석, 한 명은 미체크 → true", () => {
    expect(
      reminder(
        input([
          { attendance: "present", ticket: ACTIVE },
          { attendance: "none", ticket: ACTIVE },
        ]),
        at(120),
      ),
    ).toBe(true);
  });

  it("ATT-04 needsAttendanceCheck와 같은 기준: 창 안에서는 두 함수가 같은 값", () => {
    const cases: Input[] = [
      input(unchecked),
      input(unchecked, "canceled"),
      input([{ attendance: "none", ticket: ENDED }]),
      input([{ attendance: "none", ticket: null }]),
      input([{ attendance: "pre_canceled", ticket: ACTIVE }]),
      input([
        { attendance: "present", ticket: ACTIVE },
        { attendance: "none", ticket: ENDED },
      ]),
    ];
    for (const c of cases) expect(reminder(c, at(180))).toBe(check(c, at(180)));
  });
});
