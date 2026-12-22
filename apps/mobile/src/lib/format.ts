// 화면 표시 형식. 시각은 packages/shared의 Asia/Seoul 함수를 쓴다(2026-11-21 결정 #32).
import {
  displayWon,
  formatSeoulDate,
  formatSeoulTime12,
  formatSeoulTime24,
  isSameSeoulDay,
  seoulParts,
} from "@vocals/shared";

/** 240000 → "240,000" (원 미만은 버림, 2026-11-30 결정 6) */
export function won(value: number): string {
  return String(displayWon(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** 초 → "1:12" */
export function duration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** 숙제 마감 "오늘 23:59까지" · "11월 25일 (수) 23:59까지" */
export function dueLabel(dueAt: string, now: Date): string {
  const day = isSameSeoulDay(dueAt, now) ? "오늘" : formatSeoulDate(dueAt);
  return `${day} ${formatSeoulTime24(dueAt)}까지`;
}

/** "2시간 전" · "어제" · "11월 20일 (금)" */
export function relativeTime(at: string, now: Date): string {
  const diff = now.getTime() - new Date(at).getTime();
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "방금";
  if (minutes < 60) return `${minutes}분 전`;
  if (isSameSeoulDay(at, now)) return `${Math.floor(minutes / 60)}시간 전`;
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  if (isSameSeoulDay(at, yesterday)) return "어제";
  return formatSeoulDate(at);
}

/** 시·도 이름을 짧게: "서울특별시" → "서울", "경기도" → "경기" (design S-20 "경기 성남시") */
export function shortSido(sido: string): string {
  const fixed: Record<string, string> = {
    서울특별시: "서울",
    부산광역시: "부산",
    대구광역시: "대구",
    인천광역시: "인천",
    광주광역시: "광주",
    대전광역시: "대전",
    울산광역시: "울산",
    세종특별자치시: "세종",
    경기도: "경기",
    강원특별자치도: "강원",
    강원도: "강원",
    충청북도: "충북",
    충청남도: "충남",
    전북특별자치도: "전북",
    전라북도: "전북",
    전라남도: "전남",
    경상북도: "경북",
    경상남도: "경남",
    제주특별자치도: "제주",
  };
  return fixed[sido] ?? sido;
}

/** "경기 성남시" */
export function regionLabel(region: { sido: string; sigungu: string } | null | undefined): string {
  return region ? `${shortSido(region.sido)} ${region.sigungu}` : "";
}

/** 사진 자리 글자: 트레이너 이름은 뒤 두 글자(“한소리” → “소리”), 닉네임은 앞 두 글자 */
export function initials(name: string, from: "end" | "start"): string {
  const chars = [...name.trim()];
  if (chars.length <= 2) return chars.join("");
  return from === "end" ? chars.slice(-2).join("") : chars.slice(0, 2).join("");
}

/** 1:1·그룹 */
export function lessonTypeLabel(lessonType: string): string {
  return lessonType === "group" ? "그룹" : "1:1";
}

/** "1:1 정기권 8회" · "1:1 일회권" (수강권 이름) */
export function ticketName(ticket: {
  lesson_type: string;
  ticket_type: string;
  total_sessions: number;
}): string {
  const kind = ticket.ticket_type === "single" ? "일회권" : `정기권 ${ticket.total_sessions}회`;
  return `${lessonTypeLabel(ticket.lesson_type)} ${kind}`;
}

/** "오후 7:00 – 8:00" · "오전 11:30 – 오후 12:20" (레슨 시간, design T-11·T-12) */
export function timeRange(startsAt: string, endsAt: string): string {
  const start = formatSeoulTime12(startsAt);
  const end = formatSeoulTime12(endsAt);
  const half = (s: string) => s.slice(0, 2);
  return `${start} – ${half(start) === half(end) ? end.slice(3) : end}`;
}

/** 두 시각 사이 분 */
export function minutesBetween(startsAt: string, endsAt: string): number {
  return Math.round((new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 60_000);
}

/** "오늘" · "어제" · "내일" · "11월 25일 (수)" */
export function dayLabel(at: string, now: Date): string {
  const day = 24 * 60 * 60 * 1000;
  if (isSameSeoulDay(at, now)) return "오늘";
  if (isSameSeoulDay(at, new Date(now.getTime() - day))) return "어제";
  if (isSameSeoulDay(at, new Date(now.getTime() + day))) return "내일";
  return formatSeoulDate(at);
}

/** "오늘 오후 7:00" · "11월 21일 (토) 오후 7:00" (design T-12 일시, T-15 회차 줄: 오늘·내일만 낱말로) */
export function sessionWhen(at: string, now: Date): string {
  const day = dayLabel(at, now);
  return `${day === "어제" ? formatSeoulDate(at) : day} ${formatSeoulTime12(at)}`;
}

/**
 * 알림 받은 시각(design.md NotificationRow, #85): “오늘 오후 7:42” · “어제 오후 9:30” · “12월 8일 (화) 오후 8:51”,
 * 올해가 아니면 “2025년 3월 2일 (일) 오후 1:00”(Asia/Seoul)
 */
export function notificationWhen(at: string, now: Date): string {
  const time = formatSeoulTime12(at);
  if (isSameSeoulDay(at, now)) return `오늘 ${time}`;
  if (isSameSeoulDay(at, new Date(now.getTime() - 24 * 60 * 60 * 1000))) return `어제 ${time}`;
  const date = formatSeoulDate(at);
  const year = seoulParts(at).year;
  return year === seoulParts(now).year ? `${date} ${time}` : `${year}년 ${date} ${time}`;
}

/**
 * 학생 일정 날짜 “11월 26일 (목)”, 올해가 아니면 “2025년 11월 26일 (수)” (design #179 시각 글).
 * 오늘도 “오늘”로 바꾸지 않는다(design SessionRow).
 */
export function scheduleDate(at: string, now: Date): string {
  const date = formatSeoulDate(at);
  const year = seoulParts(at).year;
  return year === seoulParts(now).year ? date : `${year}년 ${date}`;
}

/** “오후 7:00 – 오후 7:50”: 시작·끝 모두 오전/오후를 붙인다(design #179 시각 글, S-10·S-11) */
export function fullTimeRange(startsAt: string, endsAt: string): string {
  return `${formatSeoulTime12(startsAt)} – ${formatSeoulTime12(endsAt)}`;
}

const WEEKDAY_SHORT = ["일", "월", "화", "수", "목", "금", "토"] as const;

/** 날짜 글("YYYY-MM-DD", Asia/Seoul 날짜) → “2027년 9월 15일” (수강권 유효기간, 연도 항상, design #180) */
export function yearDate(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

/** 날짜 글("YYYY-MM-DD") → “12월 1일” (고정 일정 적용일, design S-07) */
export function monthDayOf(day: string): string {
  const [, m, d] = day.split("-").map(Number);
  return `${m}월 ${d}일`;
}

/** 고정 일정 요일·시각 한 줄 “매주 화 오후 7:00”(start_time은 Asia/Seoul 시각 "HH:MM:SS", design S-07) */
export function weeklySlotLabel(slot: { weekday: number; start_time: string }): string {
  const [hh, mm] = slot.start_time.split(":").map(Number) as [number, number];
  const half = hh < 12 ? "오전" : "오후";
  const hour = hh % 12 === 0 ? 12 : hh % 12;
  return `매주 ${WEEKDAY_SHORT[slot.weekday] ?? ""} ${half} ${hour}:${String(mm).padStart(2, "0")}`;
}

/** “남은 1회 / 총 8회” (S-06 줄·S-07 같은 글, design TicketRow) */
export function ticketCounts(ticket: {
  remaining_sessions: number;
  total_sessions: number;
}): string {
  return `남은 ${ticket.remaining_sessions}회 / 총 ${ticket.total_sessions}회`;
}
