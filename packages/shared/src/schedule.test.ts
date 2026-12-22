import { describe, expect, it } from "vitest";
import { isStudentSessionEnded, studentSessionStatus } from "./schedule.ts";

const ends = "2026-11-23T12:00:00+09:00";
const now = new Date(ends);
const before = new Date("2026-11-23T11:59:59.999+09:00");

describe("isStudentSessionEnded (SCH-09, 결정 T3)", () => {
  it("끝난 시각이 지금과 같으면 끝난 회차(지난 레슨)다", () => {
    expect(isStudentSessionEnded({ ends_at: ends }, now)).toBe(true);
  });

  it("끝나기 전(진행 중 포함)은 끝나지 않은 회차(다가오는 레슨)다", () => {
    expect(isStudentSessionEnded({ ends_at: ends }, before)).toBe(false);
  });
});

describe("studentSessionStatus (SCH-09, ATT-05, 결정 T3)", () => {
  const scheduled = { status: "scheduled", ends_at: ends } as const;

  it("트레이너가 취소한 회차(canceled + pre_canceled·trainer)는 취소됨이고 사전 취소가 아니다 (#178)", () => {
    expect(
      studentSessionStatus(
        {
          session: { status: "canceled", ends_at: ends },
          attendee: { attendance: "pre_canceled", canceled_by: "trainer" },
        },
        before,
      ),
    ).toBe("canceled");
  });

  it("취소된 회차는 내 출결이 무엇이든 취소됨이 먼저다", () => {
    expect(
      studentSessionStatus(
        { session: { status: "canceled", ends_at: ends }, attendee: { attendance: "none" } },
        now,
      ),
    ).toBe("canceled");
  });

  it.each(["present", "absent", "makeup"] as const)("ATT-05 내 출결 %s는 그대로 보인다", (a) => {
    expect(studentSessionStatus({ session: scheduled, attendee: { attendance: a } }, now)).toBe(a);
  });

  it("SCH-05 학생 사전 취소(scheduled 회차 + pre_canceled·student)는 사전 취소", () => {
    expect(
      studentSessionStatus(
        { session: scheduled, attendee: { attendance: "pre_canceled", canceled_by: "student" } },
        before,
      ),
    ).toBe("pre_canceled");
  });

  it("결정 T3 끝났는데 미체크(none)면 출결 전, 끝난 시각 = 지금도 출결 전", () => {
    expect(
      studentSessionStatus({ session: scheduled, attendee: { attendance: "none" } }, now),
    ).toBe("unchecked");
  });

  it("결정 T3 끝나지 않은 none(시작 전·진행 중)은 배지가 없다", () => {
    expect(
      studentSessionStatus({ session: scheduled, attendee: { attendance: "none" } }, before),
    ).toBeNull();
  });
});
