// 인수 테스트: 이슈 #178 트레이너 일정 변경·회차 취소·보강 — 공유 규칙(packages/shared)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #178 데이터 변경("보강 가능 횟수·시각 검사·ends_at 계산은 packages/shared 규칙 함수와 테스트"), 완료 조건 1·2·3·9·10,
//   팀장 결정 T2·T4(추천안), docs/erd.md 4장 "회차 시간 변경·회차 취소·보강", PRD SCH-03, SCH-08
//
// ---------------------------------------------------------------------------
// 기대하는 내보내기 (@vocals/shared). 이름은 문서에 없어 QA가 정했다(#73·#82 shared-rules와 같은 방식).
// 서버 함수(manage-session)와 앱(T-12·T-08·T-14)이 같은 함수를 쓴다(CLAUDE.md 도메인 규칙).
// ---------------------------------------------------------------------------
//   canChangeSession(
//       session: { status: "scheduled" | "canceled"; starts_at: string | Date; has_deducted: boolean },
//       now: string | Date,
//     ): boolean
//     — 시간 변경·회차 취소를 할 수 있는 회차인가: scheduled이고 starts_at > now이고 차감된 참여 행이 없다 (SCH-03, SCH-06, 결정 T2).
//       숙제 유무는 보지 않는다(취소만 서버가 has_homework로 막는다).
//   rescheduledEndsAt(
//       session: { starts_at: string | Date; ends_at: string | Date },
//       newStartsAt: string | Date,
//     ): Date
//     — 원래 길이(ends_at − starts_at)만큼 뒤 (SCH-03, 완료 조건 2)
//   sessionStartError(input: {
//       starts_at: string | Date;
//       now: string | Date;
//       valid_until: readonly string[];   // 참여 행 수강권들의 "YYYY-MM-DD" (보강은 그 수강권 하나)
//     }): null | "starts_in_past" | "exceeds_valid_until"
//     — starts_at ≤ now면 starts_in_past, 아니면 starts_at의 Asia/Seoul 날짜가 valid_until 중 하나보다 뒤면 exceeds_valid_until,
//       아니면 null (SCH-03, SCH-08, 완료 조건 3·10). 기기 시간대와 상관없다.
//   makeupAvailable(input: { remaining_sessions: number; scheduled_unchecked: number }): number
//     — 보강 가능 횟수 = remaining_sessions − scheduled_unchecked, 0 아래로 내려가지 않는다 (SCH-08, 결정 T4, 완료 조건 9)
//   MAKEUP_DURATION_MIN_MIN = 10, MAKEUP_DURATION_MIN_MAX = 240 (보강 레슨 길이, 완료 조건 10)
import * as shared from "@vocals/shared";
import { describe, expect, it } from "vitest";

const exports_ = shared as unknown as Record<string, unknown>;
function fn<T>(name: string): T {
  const value = exports_[name];
  if (typeof value !== "function")
    throw new Error(`@vocals/shared에 함수 ${name}이(가) 없다 (이슈 #178)`);
  return value as T;
}

type SessionLike = {
  status: "scheduled" | "canceled";
  starts_at: string | Date;
  has_deducted: boolean;
};
const canChange = (s: SessionLike, now: string | Date) =>
  fn<(s: SessionLike, n: string | Date) => boolean>("canChangeSession")(s, now);
const endsAt = (s: { starts_at: string | Date; ends_at: string | Date }, at: string | Date) => {
  const value = fn<(s: unknown, a: string | Date) => unknown>("rescheduledEndsAt")(s, at);
  if (!(value instanceof Date)) throw new Error("rescheduledEndsAt는 Date를 돌려줘야 한다");
  return value.toISOString();
};
type StartInput = { starts_at: string | Date; now: string | Date; valid_until: readonly string[] };
const startError = (i: StartInput) => fn<(i: StartInput) => unknown>("sessionStartError")(i);
const available = (remaining: number, unchecked: number) =>
  fn<(i: { remaining_sessions: number; scheduled_unchecked: number }) => number>("makeupAvailable")(
    {
      remaining_sessions: remaining,
      scheduled_unchecked: unchecked,
    },
  );

const NOW = "2026-12-22T15:00:00+09:00";
const iso = (s: string) => new Date(s).toISOString();

describe("#178 canChangeSession — 시간 변경·취소 대상 회차 (SCH-03, SCH-06, 결정 T2, 완료 조건 1)", () => {
  it.each<[string, boolean, SessionLike]>([
    [
      "시작 전·scheduled·차감 없음",
      true,
      { status: "scheduled", starts_at: "2026-12-24T19:00:00+09:00", has_deducted: false },
    ],
    [
      "1분 뒤 시작",
      true,
      { status: "scheduled", starts_at: "2026-12-22T15:01:00+09:00", has_deducted: false },
    ],
    [
      "지금 시작(starts_at = now)",
      false,
      { status: "scheduled", starts_at: NOW, has_deducted: false },
    ],
    [
      "이미 시작",
      false,
      { status: "scheduled", starts_at: "2026-12-22T14:30:00+09:00", has_deducted: false },
    ],
    [
      "취소된 회차",
      false,
      { status: "canceled", starts_at: "2026-12-24T19:00:00+09:00", has_deducted: false },
    ],
    [
      "차감된 참여 행이 있음",
      false,
      { status: "scheduled", starts_at: "2026-12-24T19:00:00+09:00", has_deducted: true },
    ],
  ])("SCH-03 SCH-06: %s → %s", (_w, expected, session) => {
    expect(canChange(session, NOW)).toBe(expected);
    expect(canChange({ ...session, starts_at: new Date(session.starts_at) }, new Date(NOW))).toBe(
      expected,
    );
  });
});

describe("#178 rescheduledEndsAt — 끝 시각은 원래 길이만큼 (SCH-03, 완료 조건 2)", () => {
  it.each<[string, string, string, string, string]>([
    [
      "50분",
      "2026-12-24T19:00:00+09:00",
      "2026-12-24T19:50:00+09:00",
      "2026-12-25T20:30:00+09:00",
      "2026-12-25T21:20:00+09:00",
    ],
    [
      "40분 보강",
      "2027-01-02T14:00:00+09:00",
      "2027-01-02T14:40:00+09:00",
      "2027-01-03T11:00:00+09:00",
      "2027-01-03T11:40:00+09:00",
    ],
    [
      "자정을 넘김",
      "2026-12-24T19:00:00+09:00",
      "2026-12-24T20:00:00+09:00",
      "2027-01-10T23:30:00+09:00",
      "2027-01-11T00:30:00+09:00",
    ],
    [
      "240분",
      "2026-12-24T10:00:00+09:00",
      "2026-12-24T14:00:00+09:00",
      "2026-12-23T09:00:00Z",
      "2026-12-23T13:00:00Z",
    ],
  ])("SCH-03: %s", (_w, start, end, next, expected) => {
    expect(endsAt({ starts_at: start, ends_at: end }, next)).toBe(iso(expected));
    expect(endsAt({ starts_at: new Date(start), ends_at: new Date(end) }, new Date(next))).toBe(
      iso(expected),
    );
  });
});

describe("#178 sessionStartError — 지금 이후·유효기간 안 (SCH-03, SCH-08, 완료 조건 3·10)", () => {
  it.each<[string, string, string[], null | string]>([
    ["지금보다 뒤, 유효기간 안", "2026-12-25T20:30:00+09:00", ["2027-12-22"], null],
    ["지금과 같다", NOW, ["2027-12-22"], "starts_in_past"],
    ["지금보다 앞", "2026-12-22T14:59:00+09:00", ["2027-12-22"], "starts_in_past"],
    ["유효기간 마지막 날 23:59(서울)", "2027-01-10T23:59:00+09:00", ["2027-01-10"], null],
    [
      "유효기간 다음 날 00:00(서울)",
      "2027-01-11T00:00:00+09:00",
      ["2027-01-10"],
      "exceeds_valid_until",
    ],
    [
      "UTC로는 유효기간 날, 서울로는 다음 날",
      "2027-01-10T15:30:00Z",
      ["2027-01-10"],
      "exceeds_valid_until",
    ],
    ["UTC로는 전날, 서울로는 유효기간 날", "2027-01-09T23:30:00Z", ["2027-01-10"], null],
    [
      "수강권 둘 중 하나라도 넘으면",
      "2027-06-01T10:00:00+09:00",
      ["2027-11-01", "2027-05-31"],
      "exceeds_valid_until",
    ],
    ["수강권 둘 다 안", "2027-05-31T10:00:00+09:00", ["2027-11-01", "2027-05-31"], null],
    [
      "지난 시각이 먼저(유효기간도 넘음)",
      "2026-12-21T10:00:00+09:00",
      ["2026-12-01"],
      "starts_in_past",
    ],
  ])("SCH-03 SCH-08: %s", (_w, at, validUntil, expected) => {
    expect(startError({ starts_at: at, now: NOW, valid_until: validUntil })).toBe(expected);
    expect(
      startError({ starts_at: new Date(at), now: new Date(NOW), valid_until: validUntil }),
    ).toBe(expected);
  });

  it("SCH-03: 기기 시간대와 상관없다(TZ가 미국이어도 서울 날짜로 판정)", () => {
    const original = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      expect(
        startError({ starts_at: "2027-01-10T15:30:00Z", now: NOW, valid_until: ["2027-01-10"] }),
      ).toBe("exceeds_valid_until");
      expect(
        startError({ starts_at: "2027-01-10T14:30:00Z", now: NOW, valid_until: ["2027-01-10"] }),
      ).toBeNull();
    } finally {
      process.env.TZ = original;
    }
  });
});

describe("#178 makeupAvailable — 보강 가능 횟수 (SCH-08, 결정 T4, 완료 조건 9)", () => {
  it.each<[number, number, number]>([
    [6, 5, 1],
    [6, 6, 0],
    [2, 2, 0],
    [8, 1, 7],
    [3, 0, 3],
    [0, 0, 0],
    [1, 3, 0],
  ])("SCH-08: 남은 %i회 − 예정 미체크 %i → %i", (remaining, unchecked, expected) => {
    expect(available(remaining, unchecked)).toBe(expected);
  });

  it("SCH-08: 보강 레슨 길이 범위 10~240분 상수", () => {
    expect(exports_.MAKEUP_DURATION_MIN_MIN).toBe(10);
    expect(exports_.MAKEUP_DURATION_MIN_MAX).toBe(240);
  });
});
