import { describe, expect, it } from "vitest";
import {
  addCalendarDays,
  formatCalendarDate,
  formatSeoulDate,
  formatSeoulFullDate,
  formatSeoulMonthDay,
  formatSeoulDot,
  formatSeoulTime12,
  formatSeoulTime24,
  formatSeoulWeekTitle,
  isSameSeoulDay,
  seoulWeekDays,
  seoulWeekRange,
  seoulWeekStart,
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

describe("주 계산 (SCH-09, #181 T-11 주간 캘린더, 결정 T1 월요일 시작, Asia/Seoul)", () => {
  it("SCH-09 서울 월요일 0시 직후는 그 주, UTC로는 아직 일요일이어도 서울 월요일 주", () => {
    // 2026-11-23(월) 08:30 KST = 2026-11-22(일) 23:30 UTC
    expect(seoulWeekStart("2026-11-22T23:30:00Z")).toBe("2026-11-23");
    expect(seoulWeekStart("2026-11-22T15:00:00Z")).toBe("2026-11-23"); // 11/23(월) 00:00 KST
    expect(seoulWeekStart("2026-11-22T14:59:59Z")).toBe("2026-11-16"); // 11/22(일) 23:59:59 KST
  });
  it("SCH-09 일요일 23:30(KST)은 그 주의 마지막 날, 다음 월요일은 다음 주", () => {
    expect(seoulWeekStart("2026-11-29T14:30:00Z")).toBe("2026-11-23"); // 11/29(일) 23:30 KST
    expect(seoulWeekStart("2026-11-29T15:30:00Z")).toBe("2026-11-30"); // 11/30(월) 00:30 KST
    expect(seoulWeekStart(new Date("2026-11-25T10:00:00Z"))).toBe("2026-11-23");
  });
  it("SCH-09 연말 주는 해를 넘겨 월요일 12/28부터 일요일 1/3까지", () => {
    expect(seoulWeekStart("2027-01-02T01:00:00Z")).toBe("2026-12-28");
    expect(seoulWeekDays("2026-12-28")).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
  });
  it("SCH-09 주 범위는 월요일 0시(KST)부터 다음 월요일 0시(KST) 전까지", () => {
    expect(seoulWeekRange("2026-11-23")).toEqual({
      from: "2026-11-22T15:00:00.000Z",
      to: "2026-11-29T15:00:00.000Z",
    });
    expect(seoulWeekRange("2026-12-28").to).toBe("2027-01-03T15:00:00.000Z");
  });
  it("SCH-09 날짜 더하기는 달·해·윤년을 넘는다", () => {
    expect(addCalendarDays("2026-11-30", -7)).toBe("2026-11-23");
    expect(addCalendarDays("2026-12-28", 7)).toBe("2027-01-04");
    expect(addCalendarDays("2028-02-28", 1)).toBe("2028-02-29");
  });
  it("SCH-09 주 제목: 같은 달·달 넘김·해 넘김(연도 없음)", () => {
    expect(formatSeoulWeekTitle("2026-11-23")).toBe("11월 23일 – 29일");
    expect(formatSeoulWeekTitle("2026-11-30")).toBe("11월 30일 – 12월 6일");
    expect(formatSeoulWeekTitle("2026-12-28")).toBe("12월 28일 – 1월 3일");
  });
  it("SCH-09 날짜 머리는 달력 날짜의 'M월 D일 (요일)'", () => {
    expect(formatCalendarDate("2026-11-23")).toBe("11월 23일 (월)");
    expect(formatCalendarDate("2027-01-03")).toBe("1월 3일 (일)");
  });
});
