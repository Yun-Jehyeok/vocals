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
