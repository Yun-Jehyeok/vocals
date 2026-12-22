import { describe, expect, it } from "vitest";
import {
  formatSeoulDate,
  formatSeoulFullDate,
  formatSeoulMonthDay,
  formatSeoulDot,
  formatSeoulTime12,
  formatSeoulTime24,
  isSameSeoulDay,
} from "./time.ts";

describe("Asia/Seoul 시각 표시 (SCH-09, HW-11, 2026-11-21 결정 #32)", () => {
  it("SCH-09 UTC 시각을 KST 날짜·요일·오전/오후로 보인다", () => {
    expect(formatSeoulDate("2026-11-24T10:00:00Z")).toBe("11월 24일 (화)");
    expect(formatSeoulTime12("2026-11-24T10:00:00Z")).toBe("오후 7:00");
    expect(formatSeoulTime12("2026-11-24T15:05:00Z")).toBe("오전 12:05");
    expect(formatSeoulTime12("2026-11-24T03:30:00Z")).toBe("오후 12:30");
  });
  it("HW-11 마감은 24시간 표기, 날짜가 KST로 넘어간다", () => {
    expect(formatSeoulDate("2026-11-25T14:59:00Z")).toBe("11월 25일 (수)");
    expect(formatSeoulTime24("2026-11-25T14:59:00Z")).toBe("23:59");
    expect(formatSeoulDate("2026-11-25T15:00:00Z")).toBe("11월 26일 (목)");
  });
  it("REV-03 후기 작성일은 점 표기", () => {
    expect(formatSeoulDot("2026-11-18T01:00:00Z")).toBe("2026.11.18");
  });
  it("HW-11 같은 KST 날짜 판정", () => {
    expect(isSameSeoulDay("2026-11-23T03:00:00Z", "2026-11-23T14:59:00Z")).toBe(true);
    expect(isSameSeoulDay("2026-11-23T03:00:00Z", "2026-11-23T15:00:00Z")).toBe(false);
  });
});

describe("formatSeoulMonthDay (AUTH-05, #79 T-02)", () => {
  it("AUTH-05 Asia/Seoul 날짜로 'M월 D일'", () => {
    expect(formatSeoulMonthDay("2026-12-09T15:30:00Z")).toBe("12월 10일");
  });
});

describe("formatSeoulFullDate (AUTH-08, #169 C-08)", () => {
  it("AUTH-08 Asia/Seoul 날짜로 'YYYY년 M월 D일 (요일)'", () => {
    expect(formatSeoulFullDate("2027-05-23T03:00:00Z")).toBe("2027년 5월 23일 (일)");
    // UTC로는 전날인 새벽
    expect(formatSeoulFullDate("2027-05-19T15:30:00Z")).toBe("2027년 5월 20일 (목)");
  });
});
