import { describe, expect, it } from "vitest";
import {
  buildSessionStarts,
  duplicateSlotRows,
  isDateString,
  isSlotTime,
  pilotTicketValidUntil,
  sameSlotSet,
  sessionsExceedValidUntil,
  validateFixedScheduleInput,
} from "./fixed-schedule.ts";
import { seoulDate, seoulInstant } from "./time.ts";

const kst = (local: string) => new Date(`${local}+09:00`).toISOString();
const NOW = "2026-12-14T06:00:00Z"; // 2026-12-14(월) 15:00 KST

describe("seoulDate·seoulInstant (SCH-01)", () => {
  it("SCH-01 UTC로 전날이어도 서울 날짜", () => {
    expect(seoulDate("2026-12-31T15:30:00Z")).toBe("2027-01-01");
    expect(seoulDate("2026-12-31T14:59:00Z")).toBe("2026-12-31");
  });
  it("SCH-01 서울 날짜·시각 → UTC 순간", () => {
    expect(seoulInstant("2026-12-15", "08:00")).toBe("2026-12-14T23:00:00.000Z");
    expect(seoulInstant("2026-12-15")).toBe("2026-12-14T15:00:00.000Z");
  });
});

describe("isDateString·isSlotTime (SCH-01)", () => {
  it("SCH-01 달력에 있는 YYYY-MM-DD만 날짜", () => {
    expect(isDateString("2028-02-29")).toBe(true);
    expect(isDateString("2027-02-29")).toBe(false);
    expect(isDateString("2026-13-01")).toBe(false);
    expect(isDateString("12/20")).toBe(false);
    expect(isDateString(20261220)).toBe(false);
  });
  it("SCH-01 시각은 HH:MM(00:00~23:59), 초 없음", () => {
    expect(isSlotTime("00:00")).toBe(true);
    expect(isSlotTime("23:59")).toBe(true);
    expect(isSlotTime("24:00")).toBe(false);
    expect(isSlotTime("9:00")).toBe(false);
    expect(isSlotTime("19:00:00")).toBe(false);
  });
});

describe("pilotTicketValidUntil (PLT-04)", () => {
  it("PLT-04 발급일(서울)의 1년 뒤 같은 날짜", () => {
    expect(pilotTicketValidUntil(NOW)).toBe("2027-12-14");
    expect(pilotTicketValidUntil(new Date("2026-12-31T15:30:00Z"))).toBe("2028-01-01");
  });
  it("PLT-04 2월 29일 발급이면 다음 해 2월 28일", () => {
    expect(pilotTicketValidUntil(kst("2028-02-29T00:10:00"))).toBe("2029-02-28");
  });
});

describe("buildSessionStarts (SCH-01)", () => {
  it("SCH-01 오늘 지난 슬롯은 건너뛰고 이른 순으로 count개", () => {
    expect(
      buildSessionStarts({
        effective_from: "2026-12-14",
        slots: [
          { weekday: 4, start_time: "19:00" },
          { weekday: 1, start_time: "10:00" },
        ],
        count: 3,
        now: NOW,
      }),
    ).toEqual(["2026-12-17T19:00:00", "2026-12-21T10:00:00", "2026-12-24T19:00:00"].map(kst));
  });
  it("SCH-01 시작일이 오늘보다 앞이어도 지금보다 뒤인 것만", () => {
    expect(
      buildSessionStarts({
        effective_from: "2026-12-01",
        slots: [{ weekday: 1, start_time: "16:00" }],
        count: 1,
        now: NOW,
      }),
    ).toEqual([kst("2026-12-14T16:00:00")]);
  });
  it("SCH-01 슬롯이 없거나 count 0이면 빈 배열", () => {
    expect(
      buildSessionStarts({ effective_from: "2026-12-14", slots: [], count: 3, now: NOW }),
    ).toEqual([]);
    expect(
      buildSessionStarts({
        effective_from: "2026-12-14",
        slots: [{ weekday: 1, start_time: "16:00" }],
        count: 0,
        now: NOW,
      }),
    ).toEqual([]);
  });
  it("SCH-01 범위 밖 요일만 있으면 끝없이 돌지 않고 빈 배열", () => {
    expect(
      buildSessionStarts({
        effective_from: "2026-12-14",
        slots: [{ weekday: 7, start_time: "16:00" }],
        count: 2,
        now: NOW,
      }),
    ).toEqual([]);
  });
});

describe("sessionsExceedValidUntil (PLT-04)", () => {
  it("PLT-04 마지막 회차의 서울 날짜가 valid_until보다 뒤면 넘음", () => {
    expect(sessionsExceedValidUntil([kst("2027-12-14T19:00:00")], "2027-12-14")).toBe(false);
    expect(sessionsExceedValidUntil([kst("2027-12-15T00:30:00")], "2027-12-14")).toBe(true);
    expect(sessionsExceedValidUntil([], "2027-12-14")).toBe(false);
  });
});

describe("validateFixedScheduleInput (SCH-01, SCH-04, PLT-03)", () => {
  const base = {
    mode: "issue" as const,
    effective_from: "2026-12-14",
    slots: [{ weekday: 4, start_time: "19:00" }],
    session_count: 8,
    duration_min: 50,
  };
  it("PLT-03 올바른 발급 입력은 ok", () => {
    expect(validateFixedScheduleInput(base, NOW)).toEqual({ ok: true });
  });
  it("SCH-01 틀린 칸을 모두 돌려준다", () => {
    expect(
      validateFixedScheduleInput(
        { ...base, effective_from: "2026-12-13", slots: [], session_count: 0, duration_min: 9 },
        NOW,
      ),
    ).toEqual({
      ok: false,
      fields: ["effective_from", "slots", "session_count", "duration_min"],
    });
  });
  it("SCH-01 슬롯이 객체가 아니거나 요일이 정수가 아니면 slots", () => {
    expect(
      validateFixedScheduleInput(
        { ...base, slots: [null as unknown as { weekday: number; start_time: string }] },
        NOW,
      ),
    ).toEqual({ ok: false, fields: ["slots"] });
    expect(
      validateFixedScheduleInput({ ...base, slots: [{ weekday: 1.5, start_time: "19:00" }] }, NOW),
    ).toEqual({ ok: false, fields: ["slots"] });
  });
  it("SCH-04 수정(change)은 횟수·길이를 보지 않는다", () => {
    expect(
      validateFixedScheduleInput(
        { mode: "change", effective_from: "2026-12-20", slots: base.slots },
        NOW,
      ),
    ).toEqual({ ok: true });
  });
});

describe("duplicateSlotRows·sameSlotSet (SCH-01, SCH-04)", () => {
  it("SCH-01 같은 요일·시각은 뒤 줄만 중복으로 센다", () => {
    expect(
      duplicateSlotRows([
        { weekday: 1, start_time: "19:00" },
        { weekday: 4, start_time: "20:00" },
        { weekday: 1, start_time: "19:00" },
        { weekday: 1, start_time: "19:00" },
      ]),
    ).toEqual([2, 3]);
  });
  it("SCH-01 요일·시각이 비었거나 틀린 줄은 중복으로 보지 않는다", () => {
    expect(
      duplicateSlotRows([
        { weekday: null, start_time: "19:00" },
        { weekday: null, start_time: "19:00" },
        { weekday: 2, start_time: "" },
        { weekday: 2, start_time: "" },
        { weekday: 3, start_time: "9:00" },
        { weekday: 3, start_time: "9:00" },
      ]),
    ).toEqual([]);
  });
  it("SCH-01 같은 요일 다른 시각, 다른 요일 같은 시각은 중복이 아니다", () => {
    expect(
      duplicateSlotRows([
        { weekday: 1, start_time: "19:00" },
        { weekday: 1, start_time: "20:00" },
        { weekday: 2, start_time: "19:00" },
      ]),
    ).toEqual([]);
  });
  it("SCH-04 줄 순서·초 표기와 관계없이 같은 묶음이면 같다", () => {
    expect(
      sameSlotSet(
        [
          { weekday: 6, start_time: "09:30:00" },
          { weekday: 1, start_time: "19:00:00" },
        ],
        [
          { weekday: 1, start_time: "19:00" },
          { weekday: 6, start_time: "09:30" },
        ],
      ),
    ).toBe(true);
    expect(
      sameSlotSet([{ weekday: 6, start_time: "09:30" }], [{ weekday: 4, start_time: "09:30" }]),
    ).toBe(false);
    expect(sameSlotSet([{ weekday: 6, start_time: "09:30" }], [])).toBe(false);
  });
});
