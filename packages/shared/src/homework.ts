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
