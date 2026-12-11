// 알림 받은 시각 표시(#85 NOTI-02, design.md NotificationRow)
import { notificationWhen } from "./format";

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
