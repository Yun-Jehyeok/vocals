import { describe, expect, it } from "vitest";
import { MAX_VIDEO_DURATION_SEC } from "./domain.ts";
import {
  MIN_VIDEO_DURATION_SEC,
  VIDEO_720P_LONG_SIDE,
  VIDEO_720P_SHORT_SIDE,
  allowedVideoDurationSec,
  video720pTarget,
} from "./video.ts";

describe("allowedVideoDurationSec (HW-08)", () => {
  it("HW-08 반올림한 길이가 1~300초면 그 정수", () => {
    expect(allowedVideoDurationSec(0.5)).toBe(1);
    expect(allowedVideoDurationSec(1)).toBe(1);
    expect(allowedVideoDurationSec(41.6)).toBe(42);
    expect(allowedVideoDurationSec(120.2)).toBe(120);
    expect(allowedVideoDurationSec(299.5)).toBe(300);
    expect(allowedVideoDurationSec(300)).toBe(300);
    expect(allowedVideoDurationSec(300.49)).toBe(300);
  });

  it("HW-08 반올림해서 1초 미만이거나 300초를 넘으면 허용 안 됨(null)", () => {
    expect(allowedVideoDurationSec(0)).toBeNull();
    expect(allowedVideoDurationSec(0.4)).toBeNull();
    expect(allowedVideoDurationSec(0.49)).toBeNull();
    expect(allowedVideoDurationSec(300.5)).toBeNull();
    expect(allowedVideoDurationSec(301)).toBeNull();
  });

  it("HW-08 음수·NaN·무한대는 허용 안 됨(null)", () => {
    expect(allowedVideoDurationSec(-0.4)).toBeNull();
    expect(allowedVideoDurationSec(-1)).toBeNull();
    expect(allowedVideoDurationSec(Number.NaN)).toBeNull();
    expect(allowedVideoDurationSec(Number.POSITIVE_INFINITY)).toBeNull();
    expect(allowedVideoDurationSec(Number.NEGATIVE_INFINITY)).toBeNull();
  });

  it("HW-08 경계는 상수와 같다", () => {
    expect(allowedVideoDurationSec(MIN_VIDEO_DURATION_SEC)).toBe(MIN_VIDEO_DURATION_SEC);
    expect(allowedVideoDurationSec(MAX_VIDEO_DURATION_SEC)).toBe(MAX_VIDEO_DURATION_SEC);
  });
});

describe("video720pTarget (HW-08)", () => {
  it("HW-08 720p보다 크면 비율을 지켜 긴 변 1280·짧은 변 720 안으로 줄인다", () => {
    expect(video720pTarget(1920, 1080)).toEqual({ width: 1280, height: 720, maxSize: 1280 });
    expect(video720pTarget(1080, 1920)).toEqual({ width: 720, height: 1280, maxSize: 1280 });
    expect(video720pTarget(3840, 2160)).toEqual({ width: 1280, height: 720, maxSize: 1280 });
    expect(video720pTarget(1440, 1440)).toEqual({ width: 720, height: 720, maxSize: 720 });
  });

  it("HW-08 짧은 변이 먼저 걸리면 짧은 변 720 기준, 긴 변이 먼저 걸리면 긴 변 1280 기준", () => {
    expect(video720pTarget(1600, 1000)).toEqual({ width: 1152, height: 720, maxSize: 1152 });
    expect(video720pTarget(2560, 1080)).toEqual({ width: 1280, height: 540, maxSize: 1280 });
    expect(video720pTarget(4032, 3024)).toEqual({ width: 960, height: 720, maxSize: 960 });
  });

  it("HW-08 이미 720p 안이면 null(원본 그대로)", () => {
    expect(video720pTarget(VIDEO_720P_LONG_SIDE, VIDEO_720P_SHORT_SIDE)).toBeNull();
    expect(video720pTarget(VIDEO_720P_SHORT_SIDE, VIDEO_720P_LONG_SIDE)).toBeNull();
    expect(video720pTarget(640, 480)).toBeNull();
    expect(video720pTarget(720, 720)).toBeNull();
    expect(video720pTarget(1281, 720)).not.toBeNull();
    expect(video720pTarget(721, 721)).toEqual({ width: 720, height: 720, maxSize: 720 });
  });

  it("HW-08 크기를 모르면(0·음수·NaN·무한대) null", () => {
    expect(video720pTarget(0, 1080)).toBeNull();
    expect(video720pTarget(1920, -1)).toBeNull();
    expect(video720pTarget(Number.NaN, 1080)).toBeNull();
    expect(video720pTarget(1920, Number.POSITIVE_INFINITY)).toBeNull();
  });
});
