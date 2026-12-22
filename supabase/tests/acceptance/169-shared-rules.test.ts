// 인수 테스트: 이슈 #169 앱 안 탈퇴 — 공유 규칙(packages/shared): 탈퇴 삭제 예정일, 수강권 종료 이유 withdrawn
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #169 완료 조건 6("계산은 packages/shared 규칙 함수(8월 31일 → 2월 28/29일 경계 포함 테스트)")·데이터 변경(enum withdrawn),
//   docs/erd.md 2장 "탈퇴 처리(#169)": purge_after = 탈퇴 시각의 6개월 뒤 같은 날짜·시각(Asia/Seoul, 그 달에 없는 날짜면 그 달 마지막 날),
//   CLAUDE.md "enum 값은 packages/shared/src/domain.ts", PRD AUTH-08.
// PM 결정 대기 P1(보관 기간): 답이 없어 추천 A(6개월 그대로)로 썼다. B(30일)로 정해지면 QA가 고친다.
//
// 기대하는 내보내기(@vocals/shared). 이름은 문서에 없어 QA가 정했다. 서버 함수 delete-account와 앱 C-08(삭제 예정일 안내)이 같은 것을 쓴다.
//   withdrawalPurgeAfter(withdrawnAt: string | Date): Date
//     — 탈퇴 시각의 Asia/Seoul 달력에서 6개월 뒤 같은 날·같은 시각(밀리초까지). 그 달에 그 날이 없으면 그 달 마지막 날.
//   TICKET_END_REASONS: "withdrawn"이 더해진다(used_up, expired, refunded, withdrawn).
import * as shared from "@vocals/shared";
import { describe, expect, it } from "vitest";

const exports_ = shared as unknown as Record<string, unknown>;
function purge(at: string | Date): Date {
  const fn = exports_.withdrawalPurgeAfter;
  if (typeof fn !== "function")
    throw new Error("@vocals/shared에 함수 withdrawalPurgeAfter가 없다 (이슈 #169 완료 조건 6)");
  const value = (fn as (a: string | Date) => unknown)(at);
  if (!(value instanceof Date)) throw new Error("withdrawalPurgeAfter는 Date를 돌려줘야 한다");
  return value;
}
const ms = (kst: string) => new Date(kst).getTime();

const CASES: [string, string, string][] = [
  ["평일", "2026-12-22T15:00:00+09:00", "2027-06-22T15:00:00+09:00"],
  ["8월 31일 → 2월 28일(평년)", "2026-08-31T10:00:00+09:00", "2027-02-28T10:00:00+09:00"],
  ["8월 31일 → 2월 29일(윤년)", "2027-08-31T10:00:00+09:00", "2028-02-29T10:00:00+09:00"],
  [
    "8월 29일 → 2월 28일(평년, 29일 없음)",
    "2026-08-29T09:00:00+09:00",
    "2027-02-28T09:00:00+09:00",
  ],
  ["8월 28일 → 2월 28일(그대로)", "2026-08-28T09:00:00+09:00", "2027-02-28T09:00:00+09:00"],
  ["3월 31일 → 9월 30일", "2026-03-31T18:00:00+09:00", "2026-09-30T18:00:00+09:00"],
  [
    "12월 31일 → 6월 30일, 밀리초까지",
    "2026-12-31T23:59:59.500+09:00",
    "2027-06-30T23:59:59.500+09:00",
  ],
  ["2월 29일 → 8월 29일", "2028-02-29T12:00:00+09:00", "2028-08-29T12:00:00+09:00"],
  ["10월 31일 → 다음 해 4월 30일", "2026-10-31T08:00:00+09:00", "2027-04-30T08:00:00+09:00"],
];

describe("#169 완료 조건 6 탈퇴 삭제 예정일 withdrawalPurgeAfter — AUTH-08", () => {
  for (const [name, at, expected] of CASES) {
    it(`AUTH-08: ${name} (${at} → ${expected})`, () => {
      expect(purge(at).getTime()).toBe(ms(expected));
    });
  }

  it("AUTH-08: 날짜는 UTC가 아니라 Asia/Seoul 달력으로 센다 — 8월 31일 00:30 KST(UTC로는 8월 30일)는 2월 28일 00:30 KST", () => {
    // UTC로 세면 8월 30일 → 2월 28일 15:30 UTC = 3월 1일 00:30 KST가 되어 틀린다
    expect(purge("2026-08-30T15:30:00Z").getTime()).toBe(ms("2027-02-28T00:30:00+09:00"));
  });

  it("AUTH-08: 1월 31일 23:30 KST(UTC로는 1월 31일 14:30) → 7월 31일 23:30 KST", () => {
    expect(purge("2027-01-31T14:30:00Z").getTime()).toBe(ms("2027-07-31T23:30:00+09:00"));
  });

  it("AUTH-08: 문자열과 Date를 같게 받는다", () => {
    const at = "2026-08-31T10:00:00+09:00";
    expect(purge(new Date(at)).getTime()).toBe(purge(at).getTime());
  });

  it("AUTH-08: 넣은 Date를 바꾸지 않는다", () => {
    const at = new Date("2026-08-31T10:00:00+09:00");
    const before = at.getTime();
    purge(at);
    expect(at.getTime()).toBe(before);
  });
});

describe("#169 데이터 변경 수강권 종료 이유 withdrawn — AUTH-07", () => {
  it("AUTH-07: TICKET_END_REASONS에 withdrawn이 있다(used_up, expired, refunded, withdrawn)", () => {
    expect([...(exports_.TICKET_END_REASONS as readonly string[])].sort()).toEqual(
      ["expired", "refunded", "used_up", "withdrawn"].sort(),
    );
  });
});
