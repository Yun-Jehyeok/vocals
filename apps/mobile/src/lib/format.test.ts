// 알림 받은 시각 표시(#85 NOTI-02, design.md NotificationRow)
import { monthDayOf, notificationWhen, ticketCounts, weeklySlotLabel, yearDate } from "./format";

// 2026-11-23(월) 12:00 KST
const NOW = new Date("2026-11-23T03:00:00Z");
const kst = (local: string) => new Date(`${local}+09:00`).toISOString();

describe("notificationWhen — NOTI-02", () => {
  it("NOTI-02 오늘·어제는 낱말과 시각", () => {
    expect(notificationWhen(kst("2026-11-23T07:42:00"), NOW)).toBe("오늘 오전 7:42");
    expect(notificationWhen(kst("2026-11-22T21:30:00"), NOW)).toBe("어제 오후 9:30");
  });

  it("NOTI-02 올해의 다른 날은 날짜(요일)와 시각", () => {
    expect(notificationWhen(kst("2026-11-08T20:51:00"), NOW)).toBe("11월 8일 (일) 오후 8:51");
  });

  it("NOTI-02 올해가 아니면 연도를 붙인다", () => {
    expect(notificationWhen(kst("2025-03-02T13:00:00"), NOW)).toBe("2025년 3월 2일 (일) 오후 1:00");
  });

  it("NOTI-02 Asia/Seoul 날짜로 가른다(UTC로는 어제여도 서울로 오늘)", () => {
    expect(notificationWhen("2026-11-22T15:30:00Z", NOW)).toBe("오늘 오전 12:30");
  });
});

// 학생 수강권 글(#180 S-06·S-07, design TicketRow·S-07)
describe("수강권 글 — PAY-03, SCH-01", () => {
  it("PAY-03 유효기간은 연도를 늘 붙인다", () => {
    expect(yearDate("2027-09-15")).toBe("2027년 9월 15일");
  });

  it("PAY-03 남은/총 횟수", () => {
    expect(ticketCounts({ remaining_sessions: 1, total_sessions: 8 })).toBe("남은 1회 / 총 8회");
  });

  it("SCH-01 고정 일정 요일·시각(Asia/Seoul 시각 그대로, 12시는 오후 12:00)", () => {
    expect(weeklySlotLabel({ weekday: 2, start_time: "19:00:00" })).toBe("매주 화 오후 7:00");
    expect(weeklySlotLabel({ weekday: 0, start_time: "09:30:00" })).toBe("매주 일 오전 9:30");
    expect(weeklySlotLabel({ weekday: 6, start_time: "12:00:00" })).toBe("매주 토 오후 12:00");
  });

  it("SCH-04 예정된 변경 적용일은 월·일만", () => {
    expect(monthDayOf("2026-12-01")).toBe("12월 1일");
  });
});
