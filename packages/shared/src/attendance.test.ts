import { describe, expect, it } from "vitest";
import {
  canRecordAttendance,
  isDeducted,
  needsAttendanceCheck,
  needsAttendanceReminder,
  practicePurgeAfter,
  selectableAttendances,
  ticketAcceptsAttendance,
  ticketAfterDeduction,
} from "./attendance.ts";

describe("isDeducted (PRD ATT-02)", () => {
  it.each(["present", "absent", "makeup"] as const)("%s은 수강권을 차감한다", (status) => {
    expect(isDeducted(status)).toBe(true);
  });

  it.each(["pre_canceled", "none"] as const)("%s은 수강권을 차감하지 않는다", (status) => {
    expect(isDeducted(status)).toBe(false);
  });
});

describe("selectableAttendances (PRD ATT-01)", () => {
  it("일반·일회권은 출석·결석, 보강은 보강·결석", () => {
    expect(selectableAttendances("regular")).toEqual(["present", "absent"]);
    expect(selectableAttendances("single")).toEqual(["present", "absent"]);
    expect(selectableAttendances("makeup")).toEqual(["makeup", "absent"]);
  });
});

describe("canRecordAttendance (PRD ATT-03)", () => {
  const session = { status: "scheduled", starts_at: "2026-12-10T10:00:00+09:00" } as const;
  const none = { attendance: "none" } as const;

  it("시작 시각부터 미체크 행을 기록할 수 있다", () => {
    expect(
      canRecordAttendance({ session, attendee: none }, new Date("2026-12-10T10:00:00+09:00")),
    ).toBe(true);
    expect(
      canRecordAttendance({ session, attendee: none }, new Date("2026-12-10T09:59:59.999+09:00")),
    ).toBe(false);
  });

  it("취소된 회차, 이미 기록한 행은 기록할 수 없다", () => {
    const later = new Date("2026-12-11T00:00:00+09:00");
    expect(
      canRecordAttendance({ session: { ...session, status: "canceled" }, attendee: none }, later),
    ).toBe(false);
    expect(canRecordAttendance({ session, attendee: { attendance: "absent" } }, later)).toBe(false);
  });
});

describe("끝난 수강권의 참여 행 (PRD ATT-03, PAY-05)", () => {
  const session = { status: "scheduled", starts_at: "2026-12-10T10:00:00+09:00" } as const;
  const later = new Date("2026-12-11T00:00:00+09:00");

  it("ticketAcceptsAttendance: ended만 받지 않는다", () => {
    expect(ticketAcceptsAttendance({ status: "ended" })).toBe(false);
    expect(ticketAcceptsAttendance({ status: "active" })).toBe(true);
    expect(ticketAcceptsAttendance({ status: "waiting_schedule" })).toBe(true);
  });

  it("canRecordAttendance: ended 수강권의 미체크 행은 기록할 수 없고, 수강권이 없거나 active면 그대로", () => {
    const row = (ticket: { status: "active" | "ended" } | null) => ({
      attendance: "none" as const,
      ticket,
    });
    expect(canRecordAttendance({ session, attendee: row({ status: "ended" }) }, later)).toBe(false);
    expect(canRecordAttendance({ session, attendee: row({ status: "active" }) }, later)).toBe(true);
    expect(canRecordAttendance({ session, attendee: row(null) }, later)).toBe(true);
    expect(canRecordAttendance({ session, attendee: { attendance: "none" } }, later)).toBe(true);
  });

  it("needsAttendanceCheck: ended 수강권의 미체크 행만 남은 회차는 미체크가 아니다", () => {
    const ended = { status: "scheduled", ends_at: "2026-12-10T10:50:00+09:00" } as const;
    expect(
      needsAttendanceCheck(
        {
          session: ended,
          attendees: [
            { attendance: "present", ticket: { status: "active" } },
            { attendance: "none", ticket: { status: "ended" } },
          ],
        },
        later,
      ),
    ).toBe(false);
    expect(
      needsAttendanceCheck(
        {
          session: ended,
          attendees: [
            { attendance: "none", ticket: { status: "ended" } },
            { attendance: "none", ticket: { status: "active" } },
          ],
        },
        later,
      ),
    ).toBe(true);
    expect(
      needsAttendanceCheck({ session: ended, attendees: [{ attendance: "none" }] }, later),
    ).toBe(true);
  });
});

describe("ticketAfterDeduction (PRD PAY-05, PAY-07)", () => {
  it("일정 대기 수강권은 상태를 그대로 두고 1 줄인다", () => {
    expect(ticketAfterDeduction({ remaining_sessions: 5, status: "waiting_schedule" })).toEqual({
      remaining_sessions: 4,
      status: "waiting_schedule",
      end_reason: null,
      one_left: false,
    });
  });

  it("1회 남음과 소진", () => {
    expect(ticketAfterDeduction({ remaining_sessions: 2, status: "active" }).one_left).toBe(true);
    expect(ticketAfterDeduction({ remaining_sessions: 1, status: "active" })).toMatchObject({
      status: "ended",
      end_reason: "used_up",
    });
  });

  it("정수가 아니거나 0 이하이면 RangeError", () => {
    expect(() => ticketAfterDeduction({ remaining_sessions: 1.5, status: "active" })).toThrow(
      RangeError,
    );
    expect(() => ticketAfterDeduction({ remaining_sessions: -1, status: "active" })).toThrow(
      RangeError,
    );
  });
});

describe("practicePurgeAfter (PRD HW-14)", () => {
  it("초·밀리초까지 같은 시각을 1년 뒤로 옮긴다", () => {
    expect(practicePurgeAfter("2026-12-10T12:34:56.789+09:00", null).toISOString()).toBe(
      new Date("2027-12-10T12:34:56.789+09:00").toISOString(),
    );
  });

  it("기존 값과 같으면 그 값", () => {
    const same = "2027-12-10T12:00:00+09:00";
    expect(practicePurgeAfter("2026-12-10T12:00:00+09:00", same).getTime()).toBe(
      new Date(same).getTime(),
    );
  });
});

describe("needsAttendanceReminder (ATT-04, ATT-03)", () => {
  const ends = "2026-12-21T10:50:00.000Z";
  const after = (minutes: number) => new Date(Date.parse(ends) + minutes * 60_000);
  const open = {
    session: { status: "scheduled" as const, ends_at: ends },
    attendees: [{ attendance: "none", ticket: { status: "active" as const } }],
  };

  it.each<[number, boolean]>([
    [59, false],
    [60, true],
    [25 * 60 - 1, true],
    [25 * 60, false],
  ])("ATT-04 종료 %i분 뒤 → %s", (minutes, expected) => {
    expect(needsAttendanceReminder(open, after(minutes))).toBe(expected);
  });

  it("ATT-03 취소된 회차·끝난 수강권의 행만 남은 회차는 false", () => {
    expect(
      needsAttendanceReminder(
        { ...open, session: { ...open.session, status: "canceled" } },
        after(120),
      ),
    ).toBe(false);
    expect(
      needsAttendanceReminder(
        { ...open, attendees: [{ attendance: "none", ticket: { status: "ended" } }] },
        after(120),
      ),
    ).toBe(false);
  });
});
