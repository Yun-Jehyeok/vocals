/**
 * 회차 시간 변경·회차 취소·보강 만들기 규칙 (이슈 #178, 팀장 결정 T1~T4, docs/erd.md 4장 "회차 시간 변경·회차 취소·보강",
 * SCH-03, SCH-06, SCH-08). 서버 함수 manage-session과 앱(T-12·T-08·T-14)이 같이 쓴다.
 */
import { seoulDate } from "./time.ts";

/** 보강 회차 레슨 길이(분) 범위 (SCH-08, 완료 조건 10) */
export const MAKEUP_DURATION_MIN_MIN = 10;
export const MAKEUP_DURATION_MIN_MAX = 240;

const ms = (at: string | Date) => new Date(at).getTime();

/**
 * SCH-03, SCH-06, 결정 T2: 시간 변경·회차 취소를 할 수 있는 회차인가.
 * scheduled이고 아직 시작하지 않았고(starts_at > now) 차감된 참여 행이 없다. 숙제 유무는 보지 않는다(취소만 서버가 막는다).
 */
export function canChangeSession(
  session: { status: string; starts_at: string | Date; has_deducted: boolean },
  now: string | Date,
): boolean {
  return session.status === "scheduled" && !session.has_deducted && ms(session.starts_at) > ms(now);
}

/** SCH-03: 새 시작 시각의 끝 시각 = 새 시작 + 원래 길이(ends_at − starts_at) */
export function rescheduledEndsAt(
  session: { starts_at: string | Date; ends_at: string | Date },
  newStartsAt: string | Date,
): Date {
  return new Date(ms(newStartsAt) + (ms(session.ends_at) - ms(session.starts_at)));
}

export type SessionStartError = "starts_in_past" | "exceeds_valid_until";

/**
 * SCH-03, SCH-08: 새 시작 시각 검사. 지금 이하면 starts_in_past, 그 Asia/Seoul 날짜가 수강권 valid_until("YYYY-MM-DD")
 * 하나라도보다 뒤면 exceeds_valid_until, 아니면 null. 기기 시간대와 상관없다.
 */
export function sessionStartError(input: {
  starts_at: string | Date;
  now: string | Date;
  valid_until: readonly string[];
}): SessionStartError | null {
  if (ms(input.starts_at) <= ms(input.now)) return "starts_in_past";
  const day = seoulDate(input.starts_at);
  if (input.valid_until.some((v) => day > v)) return "exceeds_valid_until";
  return null;
}

/** SCH-08, 결정 T4: 보강 가능 횟수 = remaining_sessions − 그 수강권의 scheduled 회차 미체크 참여 행 수(0 아래로 내려가지 않음) */
export function makeupAvailable(input: {
  remaining_sessions: number;
  scheduled_unchecked: number;
}): number {
  return Math.max(0, input.remaining_sessions - input.scheduled_unchecked);
}

/** SCH-08: 보강 레슨 길이(분)가 10~240 정수인가 */
export function isMakeupDuration(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= MAKEUP_DURATION_MIN_MIN &&
    value <= MAKEUP_DURATION_MIN_MAX
  );
}
