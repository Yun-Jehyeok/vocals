import { describe, expect, it } from "vitest";
import {
  PURGE_NOTICE_WAIT_DAYS,
  WITHDRAWAL_RETENTION_MONTHS,
  withdrawalPurgeAfter,
} from "./withdrawal.ts";

const kst = (at: string) => new Date(at).toISOString();

describe("withdrawalPurgeAfter (PRD AUTH-08, 이슈 #169)", () => {
  it("AUTH-08: 보관 기간은 6개월이다(#169 P1 추천 A)", () => {
    expect(WITHDRAWAL_RETENTION_MONTHS).toBe(6);
  });

  it("AUTH-08: 6개월 뒤 같은 날·같은 시각(Asia/Seoul)", () => {
    expect(withdrawalPurgeAfter("2026-12-22T15:00:00+09:00").toISOString()).toBe(
      kst("2027-06-22T15:00:00+09:00"),
    );
  });

  it("AUTH-08: 그 달에 없는 날은 그 달 마지막 날(평년·윤년 2월)", () => {
    expect(withdrawalPurgeAfter("2026-08-31T10:00:00+09:00").toISOString()).toBe(
      kst("2027-02-28T10:00:00+09:00"),
    );
    expect(withdrawalPurgeAfter("2027-08-31T10:00:00+09:00").toISOString()).toBe(
      kst("2028-02-29T10:00:00+09:00"),
    );
    expect(withdrawalPurgeAfter("2026-03-31T18:00:00+09:00").toISOString()).toBe(
      kst("2026-09-30T18:00:00+09:00"),
    );
  });

  it("AUTH-08: 날짜는 Asia/Seoul 달력으로 센다(UTC로는 전날인 새벽)", () => {
    expect(withdrawalPurgeAfter("2026-08-30T15:30:00Z").toISOString()).toBe(
      kst("2027-02-28T00:30:00+09:00"),
    );
  });

  it("AUTH-08: 해를 넘기고 밀리초를 지킨다", () => {
    expect(withdrawalPurgeAfter("2026-12-31T23:59:59.500+09:00").toISOString()).toBe(
      kst("2027-06-30T23:59:59.500+09:00"),
    );
  });

  it("AUTH-08: 넣은 Date를 바꾸지 않는다", () => {
    const at = new Date("2026-08-31T10:00:00+09:00");
    const before = at.getTime();
    withdrawalPurgeAfter(at);
    expect(at.getTime()).toBe(before);
  });
});

describe("PURGE_NOTICE_WAIT_DAYS (PRD HW-14, 이슈 #172)", () => {
  it("HW-14: 삭제 예고 뒤 30일이 지나야 삭제 배치가 영상을 지운다(#172 D3 추천 A)", () => {
    expect(PURGE_NOTICE_WAIT_DAYS).toBe(30);
  });
});
