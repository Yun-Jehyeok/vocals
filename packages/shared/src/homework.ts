import type { AttendanceStatus } from "./domain.ts";

/**
 * 숙제 상태·마감 배지 (HW-11, 2026-11-22 결정, design 3장 상태 배지).
 */

/** 마감 임박 기준: 마감까지 24시간 이내(정확히 24시간 남음 포함) */
export const DUE_SOON_MS = 24 * 60 * 60 * 1000;

export type HomeworkDeadline = "due_soon" | "overdue";

export interface HomeworkState {
  /** 그 학생의 제출이 1개 이상이면 제출됨 */
  submitted: boolean;
  /** 미제출일 때만: 마감 지남(마감 시각 포함) · 마감 임박(24시간 이내) · 없음 */
  deadline: HomeworkDeadline | null;
}

/**
 * 숙제 상태 (HW-11).
 * 제출 1개 이상 → 제출됨(마감 배지 없음). 제출 없음 → 미제출이고,
 * 마감 시각이 지났거나 같으면 마감 지남, 24시간 이내(정확히 24시간 포함)면 마감 임박.
 */
export function homeworkState(
  input: { due_at: string; submission_count: number },
  now: Date,
): HomeworkState {
  if (input.submission_count > 0) return { submitted: true, deadline: null };
  const left = new Date(input.due_at).getTime() - now.getTime();
  if (left <= 0) return { submitted: false, deadline: "overdue" };
  if (left <= DUE_SOON_MS) return { submitted: false, deadline: "due_soon" };
  return { submitted: false, deadline: null };
}

function deadlineRank(dueAt: string, now: Date): number {
  const { deadline } = homeworkState({ due_at: dueAt, submission_count: 0 }, now);
  return deadline === "overdue" ? 0 : deadline === "due_soon" ? 1 : 2;
}

/**
 * 미제출 숙제 정렬 (HW-11, design S-13·S-04): 마감 지남 → 마감 임박 → 그 밖, 묶음 안은 마감 가까운(이른) 순.
 * 입력을 바꾸지 않고 새 배열을 돌려준다.
 */
export function sortPendingHomeworks<T extends { due_at: string }>(
  homeworks: readonly T[],
  now: Date,
): T[] {
  return homeworks
    .map((homework) => ({
      homework,
      rank: deadlineRank(homework.due_at, now),
      time: new Date(homework.due_at).getTime(),
    }))
    .sort((a, b) => a.rank - b.rank || a.time - b.time)
    .map((k) => k.homework);
}

/**
 * 숙제 제목 (2026-11-30 결정 4): homeworks.description의 첫 줄. 제목 컬럼은 없다.
 * 첫 줄이 비어 있으면 처음으로 글자가 있는 줄.
 */
export function homeworkTitle(description: string): string {
  const lines = description.split(/\r?\n/).map((line) => line.trim());
  return lines.find((line) => line.length > 0) ?? "";
}

/** 숙제 설명 본문: 제목으로 쓴 첫 줄을 뺀 나머지 (2026-11-30 결정 4) */
export function homeworkBody(description: string): string {
  const lines = description.split(/\r?\n/);
  const titleIndex = lines.findIndex((line) => line.trim().length > 0);
  if (titleIndex < 0) return "";
  return lines
    .slice(titleIndex + 1)
    .join("\n")
    .trim();
}

/** 마감 기본값을 찾을 때 보는 트레이너의 회차(lesson_sessions + 그 회차 참여 수강권) */
export interface SessionForDue {
  id: string;
  starts_at: string;
  status: "scheduled" | "canceled";
  group_class_id: string | null;
  /** 그 회차의 session_attendees.ticket_id */
  ticket_ids: readonly string[];
}

/**
 * 숙제 마감 기본값 (HW-02, 팀장 결정 5 2026-12-08): 그 대상의 다음 scheduled 회차 시작 시각.
 * - 1:1: 숙제 회차 이후, 같은 수강권(ticketId)이 참여하는 다음 scheduled 회차
 * - 그룹: 숙제 회차 이후, 같은 반(group_class_id)의 다음 scheduled 회차
 * 숙제 회차와 같은 시각은 "다음"이 아니다. 없으면(마지막 회차·일회권·보강) null — 트레이너가 직접 고른다.
 */
export function defaultHomeworkDueAt(input: {
  session: { id: string; starts_at: string; group_class_id: string | null };
  ticketId: string | null;
  sessions: readonly SessionForDue[];
}): string | null {
  const { session, ticketId, sessions } = input;
  const from = new Date(session.starts_at).getTime();
  let next: SessionForDue | null = null;
  for (const candidate of sessions) {
    if (candidate.id === session.id || candidate.status !== "scheduled") continue;
    const at = new Date(candidate.starts_at).getTime();
    if (at <= from) continue;
    const sameTarget =
      session.group_class_id !== null
        ? candidate.group_class_id === session.group_class_id
        : ticketId !== null && candidate.ticket_ids.includes(ticketId);
    if (!sameTarget) continue;
    if (next === null || at < new Date(next.starts_at).getTime()) next = candidate;
  }
  return next ? next.starts_at : null;
}

/**
 * 숙제 대상 기본값 (HW-03, 팀장 결정 6 2026-12-08): 1:1 회차는 그 학생 한 명,
 * 그룹 회차는 사전 취소(pre_canceled)를 뺀 참여 학생 전원(입력 순서). 트레이너가 바꿀 수 있다.
 */
export function defaultHomeworkTargets(input: {
  session: { group_class_id: string | null };
  attendees: readonly { student_id: string; attendance: AttendanceStatus }[];
}): string[] {
  const { session, attendees } = input;
  const chosen =
    session.group_class_id === null
      ? attendees
      : attendees.filter((a) => a.attendance !== "pre_canceled");
  return [...new Set(chosen.map((a) => a.student_id))];
}

/**
 * 새 숙제 제출 (HW-11, 2026-11-22 결정, T-06 '새 숙제 제출'): 피드백(feedback_comments)이 하나도 없는 제출.
 */
export function isNewSubmission(submission: { feedback_count: number }): boolean {
  return submission.feedback_count === 0;
}
