import { describe, expect, it } from "vitest";
import {
  MAKEUP_DURATION_MIN_MAX,
  MAKEUP_DURATION_MIN_MIN,
  canChangeSession,
  isMakeupDuration,
  makeupAvailable,
  rescheduledEndsAt,
  sessionStartError,
} from "./session-change.ts";

const NOW = "2026-12-22T06:00:00Z"; // 2026-12-22(화) 15:00 KST

describe("canChangeSession (SCH-03, SCH-06, #178)", () => {
  it("SCH-03 시작 전·scheduled·차감 없음만 바꾼다", () => {
    const base = { status: "scheduled", starts_at: "2026-12-24T10:00:00Z", has_deducted: false };
    expect(canChangeSession(base, NOW)).toBe(true);
    expect(canChangeSession({ ...base, starts_at: NOW }, NOW)).toBe(false);
    expect(canChangeSession({ ...base, status: "canceled" }, NOW)).toBe(false);
    expect(canChangeSession({ ...base, has_deducted: true }, NOW)).toBe(false);
  });
});

describe("rescheduledEndsAt (SCH-03, #178)", () => {
  it("SCH-03 원래 길이만큼 뒤", () => {
    const s = { starts_at: "2026-12-24T10:00:00Z", ends_at: "2026-12-24T10:50:00Z" };
    expect(rescheduledEndsAt(s, "2026-12-25T11:30:00Z").toISOString()).toBe(
      "2026-12-25T12:20:00.000Z",
    );
  });
});

describe("sessionStartError (SCH-03, SCH-08, #178)", () => {
  it("SCH-03 지금 이하면 starts_in_past가 먼저", () => {
    expect(sessionStartError({ starts_at: NOW, now: NOW, valid_until: ["2026-01-01"] })).toBe(
      "starts_in_past",
    );
  });
  it("SCH-08 서울 날짜로 유효기간을 본다", () => {
    expect(
      sessionStartError({
        starts_at: "2027-01-10T14:59:00Z",
        now: NOW,
        valid_until: ["2027-01-10"],
      }),
    ).toBeNull();
    expect(
      sessionStartError({
        starts_at: "2027-01-10T15:00:00Z",
        now: NOW,
        valid_until: ["2027-01-10"],
      }),
    ).toBe("exceeds_valid_until");
    expect(
      sessionStartError({ starts_at: "2027-01-10T00:00:00Z", now: NOW, valid_until: [] }),
    ).toBe(null);
  });
});

describe("makeupAvailable·isMakeupDuration (SCH-08, 결정 T4, #178)", () => {
  it("SCH-08 남은 횟수 − 예정 미체크, 0 아래 없음", () => {
    expect(makeupAvailable({ remaining_sessions: 6, scheduled_unchecked: 5 })).toBe(1);
    expect(makeupAvailable({ remaining_sessions: 1, scheduled_unchecked: 3 })).toBe(0);
  });
  it("SCH-08 레슨 길이 10~240 정수", () => {
    expect(MAKEUP_DURATION_MIN_MIN).toBe(10);
    expect(MAKEUP_DURATION_MIN_MAX).toBe(240);
    expect(isMakeupDuration(10)).toBe(true);
    expect(isMakeupDuration(240)).toBe(true);
    expect(isMakeupDuration(9)).toBe(false);
    expect(isMakeupDuration(241)).toBe(false);
    expect(isMakeupDuration(50.5)).toBe(false);
    expect(isMakeupDuration("50")).toBe(false);
  });
});
