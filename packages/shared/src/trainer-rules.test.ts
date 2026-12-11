import { describe, expect, it } from "vitest";
import { needsAttendanceCheck } from "./attendance.ts";
import { defaultHomeworkDueAt, defaultHomeworkTargets, isNewSubmission } from "./homework.ts";
import { landingScreen } from "./landing.ts";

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

describe("landingScreen 트레이너 (AUTH-02, 팀장 결정 3)", () => {
  const trainer = { role: "trainer" as const, status: "active" as const };
  const base = { hasSession: true, user: trainer, enrollmentCount: 0 };
  it("AUTH-02 approved·suspended 트레이너는 T-06", () => {
    expect(landingScreen({ ...base, trainerApproval: "approved" })).toBe("T-06");
    expect(landingScreen({ ...base, trainerApproval: "suspended" })).toBe("T-06");
  });
  it("AUTH-05 pending은 T-02, rejected는 T-02 거절 상태(#79 B3)", () => {
    expect(landingScreen({ ...base, trainerApproval: "pending" })).toBe("T-02");
    expect(landingScreen({ ...base, trainerApproval: "rejected" })).toBe("T-02-rejected");
  });
  it("AUTH-02 프로필 없는 트레이너는 준비 중 자리 표시", () => {
    expect(landingScreen({ ...base, trainerApproval: null })).toBe("role-pending");
    expect(landingScreen(base)).toBe("role-pending");
  });
  it("AUTH-02 탈퇴한 트레이너는 승인돼 있어도 준비 중 자리 표시", () => {
    expect(
      landingScreen({
        ...base,
        user: { role: "trainer", status: "withdrawn" },
        trainerApproval: "approved",
      }),
    ).toBe("role-pending");
  });
  it("AUTH-02 학생에게 승인 상태를 넘겨도 학생 분기 그대로", () => {
    expect(
      landingScreen({
        hasSession: true,
        user: { role: "student", status: "active" },
        enrollmentCount: 1,
        trainerApproval: "approved",
      }),
    ).toBe("S-04");
  });
});
