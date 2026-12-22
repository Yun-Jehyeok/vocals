// T-12 일정 변경 시트·T-14 보강 만들기의 날짜·시각 칸 글자와 오류 문구(#178, design 3장 PickerField·5장 #178).
// 날짜는 "YYYY-MM-DD", 시각은 "HH:MM"(24시간), 모두 Asia/Seoul. 보내는 값은 seoulInstant로 만든 ISO 시각이다.
import { formatSeoulDate, formatSeoulTime12, seoulInstant, seoulParts } from "@vocals/shared";

/** "2026-11-23" → “11월 23일 (월)”, 올해가 아니면 “2027년 1월 5일 (화)” (#82 T-09와 같다) */
export function pickerDateLabel(date: string, today: string): string {
  const at = seoulInstant(date);
  const year = seoulParts(at).year;
  return year === Number(today.slice(0, 4))
    ? formatSeoulDate(at)
    : `${year}년 ${formatSeoulDate(at)}`;
}

/** "19:00" → “오후 7:00” */
export function pickerTimeLabel(time: string): string {
  return formatSeoulTime12(seoulInstant("2000-01-01", time));
}

/** "2027-10-05" → “2027년 10월 5일” */
export function fullDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

/** 오류 문구 속 날짜: 올해면 “12월 10일”, 아니면 “2027년 10월 5일” */
export function shortOrFullDay(date: string, today: string): string {
  if (date.slice(0, 4) === today.slice(0, 4)) {
    const [, m, d] = date.split("-").map(Number);
    return `${m}월 ${d}일`;
  }
  return fullDay(date);
}

/** 여러 수강권 중 가장 이른 유효기간(그룹은 참여 학생 수강권 중 가장 이른 날, design 3장 PickerField #178) */
export function earliestValidUntil(validUntil: readonly string[]): string | null {
  return [...validUntil].sort()[0] ?? null;
}

/** 유효기간을 넘은 날짜 칸 오류(design 5장 #178) */
export function exceedsMessage(validUntil: string, today: string): string {
  const day = shortOrFullDay(validUntil, today);
  return `수강권 유효기간(${day})이 지난 날짜예요. ${day}까지 골라 주세요.`;
}

/** 칸에 넣은 날짜·시각 → 시작 순간(ISO). 칸이 비면 null */
export function startsAtOf(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  return seoulInstant(date, time);
}
