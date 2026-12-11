import { MAX_VIDEO_DURATION_SEC } from "./domain.ts";

/** 허용하는 가장 짧은 영상 길이(초). 반올림해서 1초 미만인 영상은 받지 않는다 (HW-08) */
export const MIN_VIDEO_DURATION_SEC = 1;

/**
 * 영상 길이 규칙 (HW-08, 팀장 결정 2026-12-11 #76 (3)).
 *
 * Mux가 알려 주는 길이(초, 소수)를 반올림(.5는 올림)해 1~300초(`MAX_VIDEO_DURATION_SEC`)이면 그 정수를,
 * 아니면 null("허용 안 됨")을 돌려준다. 숫자가 아니거나 유한하지 않거나 음수여도 null이다.
 * 웹훅(mux-webhook)은 이 값을 `videos.duration_sec`에 넣고, 앱(S-15·T-15 갤러리)은 업로드 전에 같은 함수로 거른다.
 */
export function allowedVideoDurationSec(rawSeconds: number): number | null {
  if (typeof rawSeconds !== "number" || !Number.isFinite(rawSeconds) || rawSeconds < 0) return null;
  const rounded = Math.round(rawSeconds);
  if (rounded < MIN_VIDEO_DURATION_SEC || rounded > MAX_VIDEO_DURATION_SEC) return null;
  return rounded;
}
