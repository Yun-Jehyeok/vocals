// 인수 테스트: 이슈 #71 트레이너 숙제 흐름 — 완료 조건 B1~B4(공유 규칙 함수, packages/shared)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 아래 "기대하는 내보내기"가 이 테스트가 부르는 계약이다(#63 63-shared-rules와 같은 방식). 입력 필드 이름은 docs/erd.md 컬럼 이름.
//
// 기대하는 내보내기 (@vocals/shared)
//   defaultHomeworkDueAt(input: {
//     session: { id: string; starts_at: string; group_class_id: string | null };   // 숙제를 내는 회차
//     ticketId: string | null;                                                       // 1:1이면 그 학생의 수강권, 그룹이면 null
//     sessions: { id: string; starts_at: string; status: "scheduled" | "canceled";
//                 group_class_id: string | null; ticket_ids: string[] }[];           // 트레이너의 회차와 각 회차 참여 수강권
//   }): string | null
//     — 숙제 회차 이후, 1:1은 같은 수강권(ticket_ids에 ticketId)·그룹은 같은 반의 다음 scheduled 회차 starts_at. 없으면 null
//       (HW-02, 팀장 결정 5 2026-12-08)
//   defaultHomeworkTargets(input: { session: { group_class_id: string | null };
//     attendees: { student_id: string; attendance: "none"|"present"|"absent"|"pre_canceled"|"makeup" }[] }): string[]
//     — 1:1은 그 학생 한 명, 그룹은 pre_canceled를 뺀 참여 학생 전원(입력 순서) (HW-03, 팀장 결정 6)
//   needsAttendanceCheck(input: { session: { status: "scheduled" | "canceled"; ends_at: string };
//     attendees: { attendance: string }[] }, now: Date): boolean
//     — scheduled이고 ends_at이 지났고 attendance = none인 참여 행이 하나라도 있으면 true (ATT-03, design 3장 '미체크')
//   isNewSubmission(submission: { feedback_count: number }): boolean
//     — 피드백(feedback_comments)이 하나도 없는 제출 (2026-11-22 결정, T-06 '새 숙제 제출')
import * as shared from "@vocals/shared";
import { describe, expect, it } from "vitest";

type Session = {
  id: string;
  starts_at: string;
  status: "scheduled" | "canceled";
  group_class_id: string | null;
  ticket_ids: string[];
};
type Attendance = "none" | "present" | "absent" | "pre_canceled" | "makeup";

const exports_ = shared as unknown as Record<string, unknown>;
function fn<T>(name: string): T {
  const value = exports_[name];
  if (typeof value !== "function")
    throw new Error(`@vocals/shared에 함수 ${name}이(가) 없다 (이슈 #71 B)`);
  return value as T;
}

const dueAt = (input: {
  session: { id: string; starts_at: string; group_class_id: string | null };
  ticketId: string | null;
  sessions: Session[];
}) => fn<(i: typeof input) => string | null>("defaultHomeworkDueAt")(input);
const targets = (input: {
  session: { group_class_id: string | null };
  attendees: { student_id: string; attendance: Attendance }[];
}) => fn<(i: typeof input) => string[]>("defaultHomeworkTargets")(input);
const needsCheck = (
  input: {
    session: { status: "scheduled" | "canceled"; ends_at: string };
    attendees: { attendance: string }[];
  },
  now: Date,
) => fn<(i: typeof input, n: Date) => boolean>("needsAttendanceCheck")(input, now);
const isNew = (s: { feedback_count: number }) =>
  fn<(s: { feedback_count: number }) => boolean>("isNewSubmission")(s);

const same = (a: string | null, b: string | null) =>
  a === null || b === null ? a === b : new Date(a).getTime() === new Date(b).getTime();

// ===========================================================================
// B1 마감 기본값
// ===========================================================================

describe("#71 B1 숙제 마감 기본값 = 그 대상의 다음 scheduled 회차 시작 — HW-02 (팀장 결정 5)", () => {
  const TK = "tk-1";
  const OTHER_TK = "tk-2";
  const GC = "gc-1";
  const s = (id: string, startsAt: string, extra: Partial<Session> = {}): Session => ({
    id,
    starts_at: startsAt,
    status: "scheduled",
    group_class_id: null,
    ticket_ids: [TK],
    ...extra,
  });
  const HOME = s("now", "2026-11-23T10:00:00+09:00");

  it("HW-02 1:1: 같은 수강권의 다음 scheduled 회차(가장 가까운 것)", () => {
    const sessions = [
      HOME,
      s("later", "2026-11-30T10:00:00+09:00"),
      s("next", "2026-11-26T19:00:00+09:00"),
      s("past", "2026-11-20T10:00:00+09:00"),
    ];
    expect(
      same(dueAt({ session: HOME, ticketId: TK, sessions }), "2026-11-26T19:00:00+09:00"),
    ).toBe(true);
  });
  it("HW-02 1:1: 취소된 회차와 다른 수강권 회차는 건너뛴다", () => {
    const sessions = [
      HOME,
      s("canceled", "2026-11-24T10:00:00+09:00", { status: "canceled" }),
      s("other-ticket", "2026-11-25T10:00:00+09:00", { ticket_ids: [OTHER_TK] }),
      s("next", "2026-11-27T10:00:00+09:00"),
    ];
    expect(
      same(dueAt({ session: HOME, ticketId: TK, sessions }), "2026-11-27T10:00:00+09:00"),
    ).toBe(true);
  });
  it("HW-02 그룹: 같은 반의 다음 scheduled 회차(수강권과 상관없이)", () => {
    const g = (id: string, at: string, extra: Partial<Session> = {}) =>
      s(id, at, { group_class_id: GC, ticket_ids: ["g1", "g2"], ...extra });
    const home = g("home", "2026-11-21T19:00:00+09:00");
    const sessions = [
      home,
      s("one-on-one", "2026-11-22T10:00:00+09:00"),
      g("other-class", "2026-11-23T19:00:00+09:00", { group_class_id: "gc-2" }),
      g("next", "2026-11-28T19:00:00+09:00"),
    ];
    expect(
      same(dueAt({ session: home, ticketId: null, sessions }), "2026-11-28T19:00:00+09:00"),
    ).toBe(true);
  });
  it("HW-02 다음 회차가 없으면(마지막 회차·일회권·보강) 값 없음", () => {
    const sessions = [
      HOME,
      s("past", "2026-11-20T10:00:00+09:00"),
      s("canceled", "2026-11-30T10:00:00+09:00", { status: "canceled" }),
    ];
    expect(dueAt({ session: HOME, ticketId: TK, sessions })).toBeNull();
    expect(dueAt({ session: HOME, ticketId: TK, sessions: [HOME] })).toBeNull();
  });
  it("HW-02 숙제 회차와 같은 시각의 회차는 '다음'이 아니다", () => {
    const sessions = [
      HOME,
      s("same-time", "2026-11-23T10:00:00+09:00"),
      s("next", "2026-11-24T10:00:00+09:00"),
    ];
    expect(
      same(dueAt({ session: HOME, ticketId: TK, sessions }), "2026-11-24T10:00:00+09:00"),
    ).toBe(true);
  });
});

// ===========================================================================
// B2 대상 기본값
// ===========================================================================

describe("#71 B2 숙제 대상 기본값 — HW-03 (팀장 결정 6)", () => {
  it("HW-03 1:1 회차는 그 학생 한 명", () => {
    expect(
      targets({
        session: { group_class_id: null },
        attendees: [{ student_id: "a", attendance: "none" }],
      }),
    ).toEqual(["a"]);
  });
  it("HW-03 그룹 회차는 사전 취소를 뺀 참여 학생 전원(입력 순서)", () => {
    expect(
      targets({
        session: { group_class_id: "gc" },
        attendees: [
          { student_id: "g1", attendance: "none" },
          { student_id: "g2", attendance: "pre_canceled" },
          { student_id: "g3", attendance: "present" },
          { student_id: "g4", attendance: "absent" },
          { student_id: "g5", attendance: "makeup" },
        ],
      }),
    ).toEqual(["g1", "g3", "g4", "g5"]);
  });
  it("HW-03 그룹 회차 참여 학생이 모두 사전 취소면 빈 목록", () => {
    expect(
      targets({
        session: { group_class_id: "gc" },
        attendees: [{ student_id: "g1", attendance: "pre_canceled" }],
      }),
    ).toEqual([]);
  });
});

// ===========================================================================
// B3 출결 미체크
// ===========================================================================

describe("#71 B3 출결 미체크 = scheduled, ends_at 지남, attendance = none 참여 행 있음 — ATT-03", () => {
  const NOW = new Date("2026-11-23T03:00:00Z"); // 12:00 KST
  const before = "2026-11-23T02:00:00Z";
  const after = "2026-11-23T04:00:00Z";
  it("ATT-03 끝났고 none이 하나라도 있으면 미체크", () => {
    expect(
      needsCheck(
        {
          session: { status: "scheduled", ends_at: before },
          attendees: [{ attendance: "present" }, { attendance: "none" }],
        },
        NOW,
      ),
    ).toBe(true);
  });
  it("ATT-03 모두 체크됐으면 아님(사전 취소 포함)", () => {
    expect(
      needsCheck(
        {
          session: { status: "scheduled", ends_at: before },
          attendees: [{ attendance: "present" }, { attendance: "pre_canceled" }],
        },
        NOW,
      ),
    ).toBe(false);
  });
  it("ATT-03 아직 안 끝났으면 아님", () => {
    expect(
      needsCheck(
        { session: { status: "scheduled", ends_at: after }, attendees: [{ attendance: "none" }] },
        NOW,
      ),
    ).toBe(false);
  });
  it("ATT-03 ends_at과 지금이 같으면 아직 아님(지났을 때부터)", () => {
    expect(
      needsCheck(
        {
          session: { status: "scheduled", ends_at: NOW.toISOString() },
          attendees: [{ attendance: "none" }],
        },
        NOW,
      ),
    ).toBe(false);
  });
  it("ATT-03 취소된 회차는 아님", () => {
    expect(
      needsCheck(
        { session: { status: "canceled", ends_at: before }, attendees: [{ attendance: "none" }] },
        NOW,
      ),
    ).toBe(false);
  });
  it("ATT-03 참여 행이 없으면 아님", () => {
    expect(
      needsCheck({ session: { status: "scheduled", ends_at: before }, attendees: [] }, NOW),
    ).toBe(false);
  });
});

// ===========================================================================
// B4 새 숙제 제출
// ===========================================================================

describe("#71 B4 새 숙제 제출 = 피드백이 없는 제출 — HW-11 (2026-11-22 결정)", () => {
  it("HW-11 피드백 0개면 새 제출", () => {
    expect(isNew({ feedback_count: 0 })).toBe(true);
  });
  it("HW-11 피드백이 있으면 새 제출이 아님", () => {
    expect(isNew({ feedback_count: 1 })).toBe(false);
    expect(isNew({ feedback_count: 3 })).toBe(false);
  });
});
