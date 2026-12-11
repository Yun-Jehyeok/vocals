import { seoulDate, seoulInstant } from "./time.ts";

/**
 * 고정 일정 입력·수정과 파일럿 수강권 발급 규칙 (이슈 #82, 팀장 결정 2026-12-11 #82 (2)(3)(4),
 * docs/erd.md 3장 "파일럿 수강권 발급"·4장 "고정 일정 입력·수정", SCH-01, SCH-04, PLT-03, PLT-04).
 * 서버 함수(set-fixed-schedule)와 앱(T-09)이 같은 함수를 쓴다.
 * 요일·시각·날짜는 모두 Asia/Seoul이다(UTC+9 고정, time.ts).
 */

/** T-09 세 모드: 파일럿 발급(issue), 결제한 수강권의 첫 일정(first), 1:1 고정 일정 수정(change) */
export const FIXED_SCHEDULE_MODES = ["issue", "first", "change"] as const;
export type FixedScheduleMode = (typeof FIXED_SCHEDULE_MODES)[number];

/** 고정 일정의 요일·시각 한 줄. weekday 0 = 일요일 ~ 6 = 토요일, start_time "HH:MM" (erd 4장 fixed_schedule_slots) */
export interface FixedScheduleSlot {
  weekday: number;
  start_time: string;
}

/** 파일럿 수강권 횟수 범위 (PLT-03, 팀장 결정 #82 (2)) */
export const PILOT_SESSION_COUNT_MIN = 1;
export const PILOT_SESSION_COUNT_MAX = 100;
/** 파일럿 수강권 레슨 길이(분) 범위 (SCH-01, 팀장 결정 #82 (3)) */
export const PILOT_DURATION_MIN_MIN = 10;
export const PILOT_DURATION_MIN_MAX = 240;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "YYYY-MM-DD"이고 달력에 있는 날짜인가 */
export function isDateString(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = DATE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** "HH:MM"(00:00~23:59, 초 없음)인가 (SCH-01) */
export function isSlotTime(value: unknown): value is string {
  return typeof value === "string" && TIME.test(value);
}

/**
 * 파일럿 수강권 valid_until (PLT-04): 발급 시각의 Asia/Seoul 날짜에서 1년 뒤 같은 날짜. 2월 29일이면 2월 28일.
 */
export function pilotTicketValidUntil(issuedAt: string | Date): string {
  const [y, m, d] = seoulDate(issuedAt).split("-") as [string, string, string];
  const year = String(Number(y) + 1).padStart(4, "0");
  if (m === "02" && d === "29") return `${year}-02-28`;
  return `${year}-${m}-${d}`;
}

/** 날짜("YYYY-MM-DD")에 하루씩 더한다 */
function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** 날짜("YYYY-MM-DD")의 요일, 0 = 일요일 */
function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * 회차 시작 시각 만들기 (SCH-01, erd 4장 "회차 만들기").
 * effective_from부터 날짜 순으로, 슬롯 요일의 날 그 시각(Asia/Seoul) 중 now보다 뒤인 것만 이른 순으로 count개.
 * 돌려주는 값은 ISO 시각(UTC). 슬롯은 validateFixedScheduleInput을 통과한 것이어야 한다(없으면 빈 배열).
 */
export function buildSessionStarts(input: {
  effective_from: string;
  slots: readonly FixedScheduleSlot[];
  count: number;
  now: string | Date;
}): string[] {
  const { effective_from, slots, count } = input;
  const nowMs = new Date(input.now).getTime();
  const valid = slots.filter(
    (s) =>
      Number.isInteger(s.weekday) && s.weekday >= 0 && s.weekday <= 6 && isSlotTime(s.start_time),
  );
  if (valid.length === 0 || count <= 0 || !isDateString(effective_from)) return [];

  // 시작일이 오늘보다 앞이어도(검사 전 호출) 오늘부터 보면 같은 결과다
  const today = seoulDate(input.now);
  let day = effective_from < today ? today : effective_from;
  const result: string[] = [];
  while (result.length < count) {
    const weekday = weekdayOf(day);
    const times = valid
      .filter((s) => s.weekday === weekday)
      .map((s) => s.start_time)
      .sort();
    for (const time of times) {
      const at = seoulInstant(day, time);
      if (new Date(at).getTime() > nowMs) {
        result.push(at);
        if (result.length === count) break;
      }
    }
    day = addDays(day, 1);
  }
  return result;
}

/** 마지막 회차의 날짜(Asia/Seoul)가 수강권 valid_until보다 뒤인가 (PLT-04, erd 4장) */
export function sessionsExceedValidUntil(starts: readonly string[], validUntil: string): boolean {
  const last = starts.at(-1);
  return last !== undefined && seoulDate(last) > validUntil;
}

export type FixedScheduleField = "effective_from" | "slots" | "session_count" | "duration_min";

/**
 * T-09 입력 검사 (SCH-01, SCH-04, PLT-03). 틀린 칸 이름 목록을 돌려준다(T-09 "칸 아래 안내").
 * - slots: 1개 이상, 요일 0~6 정수, 시각 "HH:MM"(초 없음), 같은 요일·시각 중복 없음
 * - effective_from: 날짜이고 오늘(Asia/Seoul) 이후
 * - session_count·duration_min: issue에서만 본다. 1~100, 10~240 정수
 */
export function validateFixedScheduleInput(
  input: {
    mode: FixedScheduleMode;
    effective_from: string;
    slots: readonly FixedScheduleSlot[];
    session_count?: number;
    duration_min?: number;
  },
  now: string | Date,
): { ok: true } | { ok: false; fields: FixedScheduleField[] } {
  const fields: FixedScheduleField[] = [];

  if (!isDateString(input.effective_from) || input.effective_from < seoulDate(now))
    fields.push("effective_from");

  const slots: readonly unknown[] = Array.isArray(input.slots) ? input.slots : [];
  const seen = new Set<string>();
  const slotsOk =
    slots.length > 0 &&
    slots.every((slot) => {
      if (typeof slot !== "object" || slot === null) return false;
      const { weekday, start_time } = slot as Record<string, unknown>;
      if (typeof weekday !== "number" || !Number.isInteger(weekday) || weekday < 0 || weekday > 6)
        return false;
      if (!isSlotTime(start_time)) return false;
      const key = `${weekday} ${start_time}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  if (!slotsOk) fields.push("slots");

  if (input.mode === "issue") {
    const inRange = (v: unknown, min: number, max: number) =>
      typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
    if (!inRange(input.session_count, PILOT_SESSION_COUNT_MIN, PILOT_SESSION_COUNT_MAX))
      fields.push("session_count");
    if (!inRange(input.duration_min, PILOT_DURATION_MIN_MIN, PILOT_DURATION_MIN_MAX))
      fields.push("duration_min");
  }

  return fields.length === 0 ? { ok: true } : { ok: false, fields };
}

/**
 * 같은 요일·시각이 앞 줄에 이미 있는 줄 번호(0부터) (SCH-01, design T-09 "같은 요일·시각(뒤 줄에)").
 * 요일이나 시각이 비었거나 틀린 줄은 비교하지 않는다(그 줄은 필수 값 검사가 맡는다).
 */
export function duplicateSlotRows(
  slots: readonly { weekday: number | null; start_time: string }[],
): number[] {
  const seen = new Set<string>();
  const rows: number[] = [];
  slots.forEach((slot, index) => {
    if (slot.weekday === null || !isSlotTime(slot.start_time)) return;
    const key = `${slot.weekday} ${slot.start_time}`;
    if (seen.has(key)) rows.push(index);
    else seen.add(key);
  });
  return rows;
}

/** 두 고정 일정의 요일·시각 묶음이 같은가(줄 순서와 관계없이) (SCH-04, design T-09 수정 모드 "값이 지금과 같으면") */
export function sameSlotSet(
  a: readonly FixedScheduleSlot[],
  b: readonly FixedScheduleSlot[],
): boolean {
  const keys = (slots: readonly FixedScheduleSlot[]) =>
    slots
      .map((s) => `${s.weekday} ${s.start_time.slice(0, 5)}`)
      .sort()
      .join("|");
  return keys(a) === keys(b);
}
