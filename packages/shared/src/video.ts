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

/** 앱에서 줄여 올리는 영상의 긴 변 한계(px) (HW-08, 팀장 결정 2026-12-21 #150 (1)) */
export const VIDEO_720P_LONG_SIDE = 1280;
/** 앱에서 줄여 올리는 영상의 짧은 변 한계(px) (HW-08, 팀장 결정 2026-12-21 #150 (1)) */
export const VIDEO_720P_SHORT_SIDE = 720;

/** 720p로 줄일 목표. maxSize는 줄인 긴 변(react-native-compressor `maxSize`) */
export interface Video720pTarget {
  width: number;
  height: number;
  maxSize: number;
}

/**
 * 720p 판정 (HW-08, 팀장 결정 2026-12-21 #150 (1), docs/tech-stack.md 3.3 "앱에서 영상 줄이기").
 *
 * 가로·세로 픽셀(방향 상관없이 긴 변·짧은 변)이 긴 변 1280·짧은 변 720 안이면 null(줄이지 않는다).
 * 넘으면 배율 min(1280 / 긴 변, 720 / 짧은 변)으로 비율을 지켜 줄인 { width, height }(입력과 같은 방향, 반올림)와
 * maxSize(= 줄인 긴 변)를 돌려준다. 가로·세로가 양의 유한수가 아니면 크기를 모르는 것이라 null이다.
 */
export function video720pTarget(width: number, height: number): Video720pTarget | null {
  const valid = (v: number) => typeof v === "number" && Number.isFinite(v) && v > 0;
  if (!valid(width) || !valid(height)) return null;
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  if (long <= VIDEO_720P_LONG_SIDE && short <= VIDEO_720P_SHORT_SIDE) return null;
  const scale = Math.min(VIDEO_720P_LONG_SIDE / long, VIDEO_720P_SHORT_SIDE / short);
  const longOut = Math.max(1, Math.min(VIDEO_720P_LONG_SIDE, Math.round(long * scale)));
  const shortOut = Math.max(1, Math.min(VIDEO_720P_SHORT_SIDE, Math.round(short * scale)));
  const landscape = width >= height;
  return {
    width: landscape ? longOut : shortOut,
    height: landscape ? shortOut : longOut,
    maxSize: longOut,
  };
}
