import { codePointLength } from "./signup.ts";

/** 피드백 코멘트 글의 최대 길이(유니코드 코드 포인트) (HW-10, 팀장 결정 2026-12-11 #83 (4)) */
export const MAX_FEEDBACK_BODY_LENGTH = 1000;

/**
 * 피드백 코멘트 글 검사·정규화 (HW-10, 팀장 결정 2026-12-11 #83 (4)).
 *
 * 앞뒤 공백(String.prototype.trim과 같은 공백: 스페이스·탭·줄바꿈 등)을 지운 값이
 * 코드 포인트 1~1000자(`MAX_FEEDBACK_BODY_LENGTH`)면 그 값을, 아니면 null("보낼 수 없음")을 돌려준다.
 * 가운데 공백·줄바꿈은 그대로 둔다. DB 검사(feedback_comments_body_length_check)도 같은 규칙이다.
 * 앱(T-18 [보내기])은 이 값을 `feedback_comments.body`로 보낸다.
 */
export function normalizeFeedbackBody(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const length = codePointLength(trimmed);
  if (length < 1 || length > MAX_FEEDBACK_BODY_LENGTH) return null;
  return trimmed;
}

/**
 * 시점 코멘트의 시점(초) (HW-10, 팀장 결정 2026-12-11 #83 (4)).
 *
 * 멈춘 재생 위치(초, 소수)의 초 내림. 0보다 작으면 0, 영상 길이(`videos.duration_sec`)를 넘으면 영상 길이.
 * 길이를 모르면(null) 위쪽은 자르지 않는다. 위치가 숫자가 아니면(NaN·무한) null(시점 없음).
 * DB 검사(at_sec은 0 이상 영상 길이 이하)와 같은 범위다.
 */
export function feedbackAtSec(positionSec: number, durationSec: number | null): number | null {
  if (typeof positionSec !== "number" || !Number.isFinite(positionSec)) return null;
  let sec = Math.max(0, Math.floor(positionSec));
  if (typeof durationSec === "number" && Number.isFinite(durationSec) && durationSec >= 0) {
    sec = Math.min(sec, Math.floor(durationSec));
  }
  return sec;
}

/** 코멘트 순서에 필요한 값 */
export interface FeedbackOrderable {
  at_sec: number | null;
  created_at: string;
}

/**
 * 피드백 코멘트 목록 순서 (HW-10, 팀장 결정 2026-12-11 #83 (6)).
 *
 * 시점 코멘트(`at_sec` 있음)를 `at_sec` 오름차순(같으면 작성 순)으로 먼저, 그다음 텍스트 코멘트(`at_sec` 없음)를 작성 순으로.
 * 작성 순은 `created_at` 오름차순이고, 그것도 같으면 들어온 순서를 지킨다. 원래 배열은 바꾸지 않는다.
 */
export function sortFeedbackComments<T extends FeedbackOrderable>(comments: readonly T[]): T[] {
  const time = (c: T) => new Date(c.created_at).getTime();
  return comments
    .map((c, index) => ({ c, index }))
    .sort((a, b) => {
      const at = a.c.at_sec;
      const bt = b.c.at_sec;
      if (at !== null && bt === null) return -1;
      if (at === null && bt !== null) return 1;
      if (at !== null && bt !== null && at !== bt) return at - bt;
      const byTime = time(a.c) - time(b.c);
      if (byTime !== 0 && Number.isFinite(byTime)) return byTime;
      return a.index - b.index;
    })
    .map(({ c }) => c);
}
