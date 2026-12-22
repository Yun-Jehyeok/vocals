import type { AttendanceStatus, CanceledBy, LessonSessionStatus } from "./domain.ts";

/**
 * 학생 일정(S-10·S-11, #179)에서 회차가 끝났는지 (SCH-09, 팀장 결정 T3).
 * ends_at이 지금이거나 지났으면 끝난 회차(지난 레슨)다. 끝난 시각이 지금과 같은 회차도 지난 레슨이다.
 * 진행 중(시작했지만 끝나지 않음) 회차는 다가오는 레슨에 남는다.
 * 트레이너 쪽 '미체크'(needsAttendanceCheck)는 같은 시각을 아직 아님으로 보지만, 학생 일정은 T3 기준을 따른다.
 */
export function isStudentSessionEnded(session: { ends_at: string | Date }, now: Date): boolean {
  return new Date(session.ends_at).getTime() <= now.getTime();
}

/** 학생 일정 상태 배지 (design 3장 '학생 일정 (#179)') */
export type StudentSessionStatus =
  "canceled" | "present" | "absent" | "makeup" | "pre_canceled" | "unchecked";

/**
 * 학생 일정 한 줄(내 참여 행)의 상태 배지 하나 (SCH-09, ATT-05, 결정 T3, #178 계약).
 * 우선순위: 회차 canceled → "canceled"(취소됨, 참여 행이 pre_canceled여도 사전 취소가 아님)
 * → 내 출결 present·absent·makeup·pre_canceled(학생 사전 취소)
 * → 끝난 none은 "unchecked"(출결 전) → 끝나지 않은 none(시작 전·진행 중)은 배지 없음(null).
 */
export function studentSessionStatus(
  input: {
    session: { status: LessonSessionStatus; ends_at: string | Date };
    attendee: { attendance: AttendanceStatus; canceled_by?: CanceledBy | null };
  },
  now: Date,
): StudentSessionStatus | null {
  const { session, attendee } = input;
  if (session.status === "canceled") return "canceled";
  switch (attendee.attendance) {
    case "present":
    case "absent":
    case "makeup":
    case "pre_canceled":
      return attendee.attendance;
    case "none":
      return isStudentSessionEnded(session, now) ? "unchecked" : null;
  }
}

/** S-10 지난 레슨을 한 번에 불러오는 개수 (SCH-09, 팀장 결정 T2) */
export const PAST_SESSIONS_PAGE_SIZE = 30;
