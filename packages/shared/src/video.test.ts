import { describe, expect, it } from "vitest";
import { MAX_VIDEO_DURATION_SEC } from "./domain.ts";
import { MIN_VIDEO_DURATION_SEC, allowedVideoDurationSec } from "./video.ts";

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
