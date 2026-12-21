import type {
  AttendanceStatus,
  LessonSessionKind,
  LessonSessionStatus,
  TicketEndReason,
  TicketStatus,
} from "./domain.ts";

/**
 * 출결 상태가 수강권 1회를 차감하는지 (PRD ATT-02).
 * 출석·결석·보강은 차감하고, 사전 취소와 미체크는 차감하지 않는다.
 */
export function isDeducted(status: AttendanceStatus): boolean {
  switch (status) {
    case "present":
    case "absent":
    case "makeup":
      return true;
    case "pre_canceled":
    case "none":
      return false;
  }
}

/**
 * 참여 행의 수강권이 출결 기록(차감)을 받을 수 있는지 (ATT-03, PAY-05, 팀장 결정 2026-12-09 끝난 수강권).
 * 끝난(ended) 수강권은 남은 횟수와 상관없이(만료·환불 포함) 받지 않는다. 대기·진행 중 수강권은 받는다.
 */
export function ticketAcceptsAttendance(ticket: { status: TicketStatus }): boolean {
  return ticket.status !== "ended";
}

/** 참여 행에 수강권 정보가 있으면 그 수강권이 기록을 받는지 본다. 없으면(모름) 막지 않는다 */
function attendeeTicketOpen(attendee: { ticket?: { status: TicketStatus } | null }): boolean {
  return !attendee.ticket || ticketAcceptsAttendance(attendee.ticket);
}

/**
 * 출결 미체크 회차 (ATT-03, design 3장 '미체크'): scheduled이고 ends_at이 지났고(같은 시각은 아직 아님)
 * attendance = none인 참여 행이 하나라도 있다. 사전 취소는 체크된 것으로 본다.
 * 참여 행에 수강권(ticket)이 있으면 끝난 수강권의 행은 기록할 수 없으므로 세지 않는다(PAY-05, ticketAcceptsAttendance).
 */
export function needsAttendanceCheck(
  input: {
    session: { status: "scheduled" | "canceled"; ends_at: string };
    attendees: readonly { attendance: string; ticket?: { status: TicketStatus } | null }[];
  },
  now: Date,
): boolean {
  const { session, attendees } = input;
  if (session.status !== "scheduled") return false;
  if (new Date(session.ends_at).getTime() >= now.getTime()) return false;
  return attendees.some((a) => a.attendance === "none" && attendeeTicketOpen(a));
}

/** 출결 미체크 알림을 보내기 시작하는 때: 레슨 종료 뒤 이 시간 (ATT-04, PM 결정 2026-12-21) */
export const ATTENDANCE_REMINDER_DELAY_MS = 60 * 60 * 1000;

/**
 * 출결 미체크 알림을 만들지 않는 오래된 회차의 경계: 레슨 종료 뒤 이 시간
 * (ATT-04, 팀장 결정 2026-12-21 #149 — 예약 작업을 처음 켰을 때 오래된 회차에 한꺼번에 보내지 않는다)
 */
export const ATTENDANCE_REMINDER_LIMIT_MS = 25 * 60 * 60 * 1000;

/**
 * 출결 미체크 알림(attendance_unchecked) 대상 회차 (ATT-04, ATT-03, 이슈 #149).
 * needsAttendanceCheck와 같은 기준(scheduled, 수강권이 ended가 아닌 미체크 행이 있다)이고
 * ends_at + 1시간 ≤ now < ends_at + 25시간. 서버 함수 scheduled-pushes가 같은 기준을 SQL로 고른다.
 */
export function needsAttendanceReminder(
  input: {
    session: { status: "scheduled" | "canceled"; ends_at: string };
    attendees: readonly { attendance: string; ticket?: { status: TicketStatus } | null }[];
  },
  now: Date,
): boolean {
  if (!needsAttendanceCheck(input, now)) return false;
  const elapsed = now.getTime() - new Date(input.session.ends_at).getTime();
  return elapsed >= ATTENDANCE_REMINDER_DELAY_MS && elapsed < ATTENDANCE_REMINDER_LIMIT_MS;
}

/**
 * T-13에서 고를 수 있는 출결 값 (ATT-01, screens T-13).
 * 일반·일회권 회차는 출석·결석, 보강 회차는 보강·결석. 사전 취소·미체크는 고르는 값이 아니다.
 */
export function selectableAttendances(kind: LessonSessionKind): AttendanceStatus[] {
  switch (kind) {
    case "regular":
    case "single":
      return ["present", "absent"];
    case "makeup":
      return ["makeup", "absent"];
  }
}

/**
 * 출결을 기록할 수 있는지 (ATT-03, 팀장 결정 2026-12-09 (1), erd 4장 "출결 체크").
 * 회차가 scheduled이고 시작(starts_at)이 지금이거나 지났고, 참여 행이 미체크(none)일 때만.
 * 참여 행에 수강권(ticket)이 있으면 끝난(ended) 수강권의 행은 남은 횟수와 상관없이 기록하지 않는다
 * (PAY-05, 팀장 결정 2026-12-09 끝난 수강권, ticketAcceptsAttendance).
 * 이미 기록한 행(사전 취소 포함)을 고치는 것(ATT-06)은 범위 밖이다.
 */
export function canRecordAttendance(
  input: {
    session: { status: LessonSessionStatus; starts_at: string | Date };
    attendee: { attendance: AttendanceStatus; ticket?: { status: TicketStatus } | null };
  },
  now: Date,
): boolean {
  const { session, attendee } = input;
  if (session.status !== "scheduled") return false;
  if (new Date(session.starts_at).getTime() > now.getTime()) return false;
  return attendee.attendance === "none" && attendeeTicketOpen(attendee);
}

export interface TicketAfterDeduction {
  remaining_sessions: number;
  status: TicketStatus;
  end_reason: TicketEndReason | null;
  /** 1회 남음 알림(ticket_one_left) 대상 (PAY-07) */
  one_left: boolean;
}

/**
 * 1회 차감한 뒤의 수강권 (PAY-05, PAY-07, erd 4장 "출결 체크").
 * 남은 횟수가 1이 되면 1회 남음 알림 대상, 0이 되면 ended·used_up. 남은 횟수가 0이면 차감할 수 없다(RangeError).
 */
export function ticketAfterDeduction(ticket: {
  remaining_sessions: number;
  status: TicketStatus;
}): TicketAfterDeduction {
  const { remaining_sessions: remaining, status } = ticket;
  if (!Number.isInteger(remaining) || remaining < 1) {
    throw new RangeError(`남은 횟수가 없는 수강권은 차감할 수 없다: ${remaining}`);
  }
  const next = remaining - 1;
  if (next === 0) {
    return { remaining_sessions: 0, status: "ended", end_reason: "used_up", one_left: false };
  }
  return { remaining_sessions: next, status, end_reason: null, one_left: next === 1 };
}

const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * 연습 영상 purge_after (HW-14, erd 5장, 팀장 결정 2026-12-09 (2)).
 * 수강권 종료 시각(endedAt)의 1년 뒤 같은 날짜·시각(Asia/Seoul 기준, 2월 29일 → 2월 28일).
 * 이미 더 이른 값(existing, 탈퇴)이 있으면 그 값을 그대로 쓴다(두 날짜 중 빠른 날).
 * 한국은 일광 절약 시간이 없어 UTC+9로 고정해 계산한다(time.ts와 같다).
 */
export function practicePurgeAfter(endedAt: string | Date, existing: string | Date | null): Date {
  const seoul = new Date(new Date(endedAt).getTime() + SEOUL_OFFSET_MS);
  const year = seoul.getUTCFullYear() + 1;
  const month = seoul.getUTCMonth();
  const day = month === 1 && seoul.getUTCDate() === 29 ? 28 : seoul.getUTCDate();
  const next = new Date(
    Date.UTC(
      year,
      month,
      day,
      seoul.getUTCHours(),
      seoul.getUTCMinutes(),
      seoul.getUTCSeconds(),
      seoul.getUTCMilliseconds(),
    ) - SEOUL_OFFSET_MS,
  );
  if (existing !== null) {
    const prior = new Date(existing);
    if (prior.getTime() < next.getTime()) return prior;
  }
  return next;
}
