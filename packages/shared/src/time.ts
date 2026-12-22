/**
 * 시각 표시는 기기 시간대와 상관없이 Asia/Seoul로 한다(2026-11-21 결정 #32).
 * 한국은 일광 절약 시간이 없어 UTC+9로 고정해 계산한다(Intl 시간대 데이터가 없는 기기에서도 같다).
 */

const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

export interface SeoulParts {
  year: number;
  /** 1~12 */
  month: number;
  day: number;
  /** 0 = 일요일 */
  weekday: number;
  hour: number;
  minute: number;
}

/** ISO 시각 → Asia/Seoul 달력·시각 */
export function seoulParts(at: string | Date): SeoulParts {
  const shifted = new Date(new Date(at).getTime() + SEOUL_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** "11월 25일 (수)" */
export function formatSeoulDate(at: string | Date): string {
  const p = seoulParts(at);
  return `${p.month}월 ${p.day}일 (${WEEKDAYS[p.weekday]})`;
}

/** "12월 10일" (요일 없이, T-02 가입 신청일 #79) */
export function formatSeoulMonthDay(at: string | Date): string {
  const p = seoulParts(at);
  return `${p.month}월 ${p.day}일`;
}

/** "2027년 5월 23일 (일)" (탈퇴 삭제 예정일, #169 C-08·탈퇴한 계정 화면) */
export function formatSeoulFullDate(at: string | Date): string {
  const p = seoulParts(at);
  return `${p.year}년 ${p.month}월 ${p.day}일 (${WEEKDAYS[p.weekday]})`;
}

/** "23:59" (24시간 표기, 숙제 마감) */
export function formatSeoulTime24(at: string | Date): string {
  const p = seoulParts(at);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** "오후 7:00" (레슨 시작·제출 시각) */
export function formatSeoulTime12(at: string | Date): string {
  const p = seoulParts(at);
  const half = p.hour < 12 ? "오전" : "오후";
  const hour = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${half} ${hour}:${pad2(p.minute)}`;
}

/** "2026.11.18" (후기 작성일) */
export function formatSeoulDot(at: string | Date): string {
  const p = seoulParts(at);
  return `${p.year}.${pad2(p.month)}.${pad2(p.day)}`;
}

/** 같은 Asia/Seoul 날짜인지 */
export function isSameSeoulDay(a: string | Date, b: string | Date): boolean {
  const x = seoulParts(a);
  const y = seoulParts(b);
  return x.year === y.year && x.month === y.month && x.day === y.day;
}

/** "2026-12-14" — 그 시각의 Asia/Seoul 날짜 (SCH-01, PLT-04 날짜 비교에 쓴다) */
export function seoulDate(at: string | Date): string {
  const p = seoulParts(at);
  return `${String(p.year).padStart(4, "0")}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** Asia/Seoul 날짜("YYYY-MM-DD")와 시각("HH:MM")의 순간(ISO, UTC). 형식은 호출하는 쪽이 검사한다 */
export function seoulInstant(date: string, time = "00:00"): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [hh, mm] = time.split(":").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - SEOUL_OFFSET_MS).toISOString();
}

// ---------------------------------------------------------------------------
// 주 계산(SCH-09, #181 T-11 주간 캘린더). 주는 Asia/Seoul 월요일 0시부터 다음 월요일 0시 전까지(팀장 결정 T1).
// 날짜는 "YYYY-MM-DD"(Asia/Seoul 달력 날짜)로 주고받는다.
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;

function parseDate(date: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

function dateString(utcMidnight: number): string {
  const x = new Date(utcMidnight);
  return `${String(x.getUTCFullYear()).padStart(4, "0")}-${pad2(x.getUTCMonth() + 1)}-${pad2(x.getUTCDate())}`;
}

/** 달력 날짜에 n일을 더한다(SCH-09). "2026-12-28" + 6 → "2027-01-03" */
export function addCalendarDays(date: string, days: number): string {
  return dateString(parseDate(date) + days * DAY_MS);
}

/** 그 시각이 든 Asia/Seoul 주의 월요일 날짜(SCH-09, 결정 T1 월요일 시작) */
export function seoulWeekStart(at: string | Date): string {
  const p = seoulParts(at);
  const sinceMonday = (p.weekday + 6) % 7;
  return addCalendarDays(seoulDate(at), -sinceMonday);
}

/** 월요일부터 일요일까지 날짜 7개(SCH-09) */
export function seoulWeekDays(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addCalendarDays(weekStart, i));
}

/** 주의 순간 범위 [from, to): 월요일 0시(KST)부터 다음 월요일 0시(KST) 전까지, ISO(UTC)(SCH-09) */
export function seoulWeekRange(weekStart: string): { from: string; to: string } {
  return { from: seoulInstant(weekStart), to: seoulInstant(addCalendarDays(weekStart, 7)) };
}

/**
 * 주 제목(SCH-09, design WeekNav): "11월 23일 – 29일", 달이 바뀌면 "11월 30일 – 12월 6일",
 * 해가 바뀌어도 연도 없이 "12월 28일 – 1월 3일"
 */
export function formatSeoulWeekTitle(weekStart: string): string {
  const [, m1, d1] = weekStart.split("-").map(Number) as [number, number, number];
  const [, m2, d2] = addCalendarDays(weekStart, 6).split("-").map(Number) as [
    number,
    number,
    number,
  ];
  return `${m1}월 ${d1}일 – ${m1 === m2 ? "" : `${m2}월 `}${d2}일`;
}

/** 날짜 머리 "11월 25일 (수)"(SCH-09, 달력 날짜 기준) */
export function formatCalendarDate(date: string): string {
  const [, m, d] = date.split("-").map(Number) as [number, number, number];
  return `${m}월 ${d}일 (${WEEKDAYS[new Date(parseDate(date)).getUTCDay()]})`;
}
