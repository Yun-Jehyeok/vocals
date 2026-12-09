// 인수 테스트: 이슈 #73 트레이너 출결 체크 — 완료 조건 B1~B4(공유 규칙 함수, packages/shared)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 아래 "기대하는 내보내기"가 이 테스트가 부르는 계약이다(#63·#71 shared-rules와 같은 방식). 입력 필드 이름은 docs/erd.md 컬럼 이름.
// 함수 이름은 문서에 없어 QA가 정했다([질문]으로 확인을 받는다). 서버 함수(check-attendance)와 앱(T-13)이 같은 함수를 쓴다.
//
// 기대하는 내보내기 (@vocals/shared)
//   selectableAttendances(kind: "regular" | "single" | "makeup"): AttendanceStatus[]
//     — T-13에서 고를 수 있는 값. 일반·일회권 present·absent, 보강 makeup·absent (ATT-01, screens T-13)
//   canRecordAttendance(input: { session: { status: "scheduled" | "canceled"; starts_at: string };
//                                attendee: { attendance: AttendanceStatus } }, now: Date): boolean
//     — scheduled이고 starts_at ≤ now이고 참여 행이 none일 때만 true (ATT-03, 결정 2026-12-09 (1))
//   ticketAfterDeduction(ticket: { remaining_sessions: number; status: TicketStatus }):
//       { remaining_sessions: number; status: TicketStatus; end_reason: TicketEndReason | null; one_left: boolean }
//     — 1회 차감 뒤 수강권. 0이면 ended·used_up, 1이면 one_left(1회 남음 알림 대상), 남은 횟수 0에서 부르면 RangeError (PAY-05, PAY-07)
//   practicePurgeAfter(endedAt: string | Date, existing: string | Date | null): string | Date
//     — 연습 영상 purge_after. endedAt의 1년 뒤 같은 날짜·시각(Asia/Seoul), 2월 29일 → 2월 28일, existing이 더 이르면 existing (HW-14)
//   NOTIFICATION_TYPES에 "ticket_one_left" (PAY-07, erd 8장)
//   sessionAmount·isDeducted는 바꾸지 않는다(이슈 #73 데이터 변경). 아래 회귀 확인을 둔다.
import * as shared from "@vocals/shared";
import { describe, expect, it } from "vitest";

type Kind = "regular" | "single" | "makeup";
type Attendance = "none" | "present" | "absent" | "pre_canceled" | "makeup";
type TicketStatus = "waiting_schedule" | "active" | "ended";

const exports_ = shared as unknown as Record<string, unknown>;
function fn<T>(name: string): T {
  const value = exports_[name];
  if (typeof value !== "function")
    throw new Error(`@vocals/shared에 함수 ${name}이(가) 없다 (이슈 #73 B)`);
  return value as T;
}

const selectable = (kind: Kind) => fn<(k: Kind) => string[]>("selectableAttendances")(kind);
const canRecord = (
  input: {
    session: { status: "scheduled" | "canceled"; starts_at: string };
    attendee: { attendance: Attendance };
  },
  now: Date,
) => fn<(i: typeof input, n: Date) => boolean>("canRecordAttendance")(input, now);
type After = {
  remaining_sessions: number;
  status: TicketStatus;
  end_reason: string | null;
  one_left: boolean;
};
const afterDeduction = (t: { remaining_sessions: number; status: TicketStatus }) =>
  fn<(t: { remaining_sessions: number; status: TicketStatus }) => After>("ticketAfterDeduction")(t);
const purgeAfter = (endedAt: string | Date, existing: string | Date | null) =>
  fn<(e: string | Date, x: string | Date | null) => string | Date>("practicePurgeAfter")(
    endedAt,
    existing,
  );

const sorted = (xs: readonly string[]) => [...xs].sort();
const ms = (x: string | Date) => new Date(x).getTime();

// ===========================================================================
// B1 고를 수 있는 출결 상태
// ===========================================================================

describe("#73 B1 고를 수 있는 출결 상태 — ATT-01 (screens T-13)", () => {
  it.each([
    ["regular", ["present", "absent"]],
    ["single", ["present", "absent"]],
    ["makeup", ["makeup", "absent"]],
  ] as const)("ATT-01 %s 회차 → %j", (kind, expected) => {
    expect(sorted(selectable(kind))).toEqual(sorted(expected));
  });
  it("ATT-01 사전 취소·미체크는 어떤 회차에서도 고를 수 없다", () => {
    for (const kind of ["regular", "single", "makeup"] as const) {
      const values = selectable(kind);
      expect(values).not.toContain("pre_canceled");
      expect(values).not.toContain("none");
    }
  });
  it("ATT-02 고를 수 있는 값은 모두 차감(isDeducted)이다(보강 회차의 결석도 차감, screens T-13)", () => {
    for (const kind of ["regular", "single", "makeup"] as const)
      expect(selectable(kind).every((v) => shared.isDeducted(v as Attendance))).toBe(true);
  });
});

// ===========================================================================
// B2 기록 가능 판정
// ===========================================================================

describe("#73 B2 기록 가능 = scheduled, starts_at ≤ 지금, 참여 행 none — ATT-03 (결정 2026-12-09 (1))", () => {
  const STARTS = "2026-12-10T10:00:00+09:00";
  const at = (iso: string) => new Date(iso);
  const input = (status: "scheduled" | "canceled", attendance: Attendance, startsAt = STARTS) => ({
    session: { status, starts_at: startsAt },
    attendee: { attendance },
  });

  it("ATT-03 시작 뒤(수업 중·끝난 뒤) none이면 기록할 수 있다", () => {
    expect(canRecord(input("scheduled", "none"), at("2026-12-10T10:20:00+09:00"))).toBe(true);
    expect(canRecord(input("scheduled", "none"), at("2026-12-11T09:00:00+09:00"))).toBe(true);
  });
  it("ATT-03 starts_at과 지금이 같으면 기록할 수 있다, 1ms 전이면 없다", () => {
    expect(canRecord(input("scheduled", "none"), at(STARTS))).toBe(true);
    expect(canRecord(input("scheduled", "none"), new Date(ms(STARTS) - 1))).toBe(false);
  });
  it("ATT-03 시작 전 회차는 기록할 수 없다", () => {
    expect(canRecord(input("scheduled", "none"), at("2026-12-10T09:00:00+09:00"))).toBe(false);
  });
  it("ATT-03 canceled 회차는 기록할 수 없다(시작이 지났어도)", () => {
    expect(canRecord(input("canceled", "none"), at("2026-12-11T09:00:00+09:00"))).toBe(false);
  });
  it.each(["present", "absent", "makeup", "pre_canceled"] as const)(
    "ATT-06 이미 %s인 참여 행은 기록할 수 없다(출결 수정은 범위 밖)",
    (attendance) => {
      expect(canRecord(input("scheduled", attendance), at("2026-12-11T09:00:00+09:00"))).toBe(
        false,
      );
    },
  );
  it("ATT-03 시간대가 다른 표기여도 같은 시각으로 비교한다(UTC 표기 starts_at)", () => {
    const utc = "2026-12-10T01:00:00Z"; // = 10:00 KST
    expect(canRecord(input("scheduled", "none", utc), at("2026-12-10T10:00:00+09:00"))).toBe(true);
    expect(canRecord(input("scheduled", "none", utc), at("2026-12-10T09:59:59+09:00"))).toBe(false);
  });
});

// ===========================================================================
// B3 차감 뒤 수강권
// ===========================================================================

describe("#73 B3 차감 뒤 수강권: 1 감소, 1이면 1회 남음 알림 대상, 0이면 ended·used_up — PAY-05, PAY-07", () => {
  it("PAY-05 3 → 2: active 그대로, 알림 대상 아님", () => {
    expect(afterDeduction({ remaining_sessions: 3, status: "active" })).toEqual({
      remaining_sessions: 2,
      status: "active",
      end_reason: null,
      one_left: false,
    });
  });
  it("PAY-07 2 → 1: 1회 남음 알림 대상", () => {
    expect(afterDeduction({ remaining_sessions: 2, status: "active" })).toEqual({
      remaining_sessions: 1,
      status: "active",
      end_reason: null,
      one_left: true,
    });
  });
  it("PAY-05 1 → 0: ended·used_up, 알림 대상 아님", () => {
    expect(afterDeduction({ remaining_sessions: 1, status: "active" })).toEqual({
      remaining_sessions: 0,
      status: "ended",
      end_reason: "used_up",
      one_left: false,
    });
  });
  it("PAY-05 남은 횟수 0에서는 차감할 수 없다(RangeError)", () => {
    expect(() => afterDeduction({ remaining_sessions: 0, status: "ended" })).toThrow(RangeError);
  });
  it("PAY-07 NOTIFICATION_TYPES에 ticket_one_left가 있다(erd 8장), feedback_added도 그대로", () => {
    expect(shared.NOTIFICATION_TYPES).toContain("ticket_one_left");
    expect(shared.NOTIFICATION_TYPES).toContain("feedback_added");
  });
});

// ===========================================================================
// B4 purge_after 계산
// ===========================================================================

describe("#73 B4 연습 영상 purge_after = 종료 시각의 1년 뒤 같은 날짜·시각(Asia/Seoul) — HW-14 (erd 5장)", () => {
  it.each([
    ["평범한 날", "2026-12-10T12:00:00+09:00", "2027-12-10T12:00:00+09:00"],
    ["2월 29일 → 다음 해 2월 28일", "2028-02-29T10:00:00+09:00", "2029-02-28T10:00:00+09:00"],
    // UTC로는 2월 28일 16:00이지만 서울로는 2월 29일 01:00 → 서울 기준 2029-02-28 01:00
    ["서울 날짜 기준(UTC로는 전날)", "2028-02-28T16:00:00Z", "2029-02-28T01:00:00+09:00"],
    // UTC로는 12월 31일이지만 서울로는 1월 1일 00:30
    ["서울 새해 첫 시각", "2026-12-31T15:30:00Z", "2028-01-01T00:30:00+09:00"],
    ["2월 28일은 그대로 2월 28일", "2027-02-28T09:00:00+09:00", "2028-02-28T09:00:00+09:00"],
  ])("HW-14 %s", (_n, endedAt, expected) => {
    expect(ms(purgeAfter(endedAt, null))).toBe(ms(expected));
  });
  it("HW-14 Date로 넘겨도 같다", () => {
    expect(ms(purgeAfter(new Date("2026-12-10T12:00:00+09:00"), null))).toBe(
      ms("2027-12-10T12:00:00+09:00"),
    );
  });
  it("HW-14 기존 값(탈퇴)이 더 이르면 기존 값", () => {
    const existing = "2027-03-01T00:00:00+09:00";
    expect(ms(purgeAfter("2026-12-10T12:00:00+09:00", existing))).toBe(ms(existing));
  });
  it("HW-14 기존 값이 더 늦으면 새 값(두 날짜 중 빠른 날)", () => {
    expect(ms(purgeAfter("2026-12-10T12:00:00+09:00", "2029-01-01T00:00:00+09:00"))).toBe(
      ms("2027-12-10T12:00:00+09:00"),
    );
  });
});

// ===========================================================================
// 바꾸지 않는 것 (회귀)
// ===========================================================================

describe("#73 sessionAmount·isDeducted는 바꾸지 않는다 — STL-02, ATT-02", () => {
  it("STL-02 6회 100,000원: 1~5번째 16,666, 6번째 16,670", () => {
    const amounts = [1, 2, 3, 4, 5, 6].map((n) =>
      shared.sessionAmount({ pricePaid: 100000, totalSessions: 6, deductionNumber: n }),
    );
    expect(amounts).toEqual([16666, 16666, 16666, 16666, 16666, 16670]);
  });
  it("ATT-02 출석·결석·보강만 차감", () => {
    expect(
      (["none", "present", "absent", "pre_canceled", "makeup"] as const).map(shared.isDeducted),
    ).toEqual([false, true, true, false, true]);
  });
});
