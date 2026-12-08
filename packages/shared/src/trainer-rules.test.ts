import { describe, expect, it } from "vitest";
import { needsAttendanceCheck } from "./attendance";
import { defaultHomeworkDueAt, defaultHomeworkTargets, isNewSubmission } from "./homework";

describe("defaultHomeworkDueAt (HW-02, 팀장 결정 5)", () => {
  const home = { id: "h", starts_at: "2026-11-23T01:00:00Z", group_class_id: null };
  it("HW-02 수강권이 없으면(ticketId null) 1:1 다음 회차를 찾지 않는다", () => {
    expect(
      defaultHomeworkDueAt({
        session: home,
        ticketId: null,
        sessions: [
          {
            id: "n",
            starts_at: "2026-11-24T01:00:00Z",
            status: "scheduled",
            group_class_id: null,
            ticket_ids: ["t"],
          },
        ],
      }),
    ).toBeNull();
  });
  it("HW-02 그룹 숙제는 1:1 회차를 다음 회차로 보지 않는다", () => {
    expect(
      defaultHomeworkDueAt({
        session: { ...home, group_class_id: "g" },
        ticketId: null,
        sessions: [
          {
            id: "n",
            starts_at: "2026-11-24T01:00:00Z",
            status: "scheduled",
            group_class_id: null,
            ticket_ids: ["t"],
          },
        ],
      }),
    ).toBeNull();
  });
});

describe("defaultHomeworkTargets (HW-03, 팀장 결정 6)", () => {
  it("HW-03 같은 학생이 두 번 나와도 한 번만", () => {
    expect(
      defaultHomeworkTargets({
        session: { group_class_id: "g" },
        attendees: [
          { student_id: "a", attendance: "none" },
          { student_id: "a", attendance: "present" },
        ],
      }),
    ).toEqual(["a"]);
  });
});

describe("needsAttendanceCheck (ATT-03)", () => {
  it("ATT-03 결석·보강만 있으면 체크된 회차", () => {
    expect(
      needsAttendanceCheck(
        {
          session: { status: "scheduled", ends_at: "2026-11-23T01:00:00Z" },
          attendees: [{ attendance: "absent" }, { attendance: "makeup" }],
        },
        new Date("2026-11-23T03:00:00Z"),
      ),
    ).toBe(false);
  });
});

describe("isNewSubmission (HW-11)", () => {
  it("HW-11 피드백 수로만 정한다", () => {
    expect(isNewSubmission({ feedback_count: 0 })).toBe(true);
    expect(isNewSubmission({ feedback_count: 2 })).toBe(false);
  });
});
