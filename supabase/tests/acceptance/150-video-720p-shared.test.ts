// 인수 테스트: 이슈 #150 숙제·예시 영상을 앱에서 720p로 줄여 올리기 — 720p 판정 공유 규칙(packages/shared). 완료 조건 1
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 팀장 결정 2026-12-21 #150 (1) "긴 변 1280·짧은 변 720을 넘지 않게 비율을 지켜 줄인다. 이미 그 안이면 줄이지 않는다",
//   docs/tech-stack.md 3.3 "앱에서 영상 줄이기", 이슈 #150 범위 "packages/shared: 720p 판정·목표 크기 순수 함수",
//   react-native-compressor `maxSize`는 긴 변(세로 영상이면 높이, 가로 영상이면 너비). PRD HW-08.
//
// 함수 이름은 문서에 없어 QA가 정했다(#81 shared-rules와 같은 방식). 다르게 하려면 `[질문] 받는 역할: QA`.
//
// 기대하는 내보내기 (@vocals/shared)
//   video720pTarget(width: number, height: number): { width: number; height: number; maxSize: number } | null
//     — 입력은 영상의 가로·세로 픽셀(expo-image-picker asset.width·height). 방향(회전)과 상관없이 긴 변·짧은 변으로 본다.
//     — 긴 변 ≤ 1280이고 짧은 변 ≤ 720이면 null(줄이지 않음 = 원본).
//     — 넘으면 배율 = min(1280 / 긴 변, 720 / 짧은 변)으로 비율을 지켜 줄인 { width, height }(입력과 같은 방향, 정수 반올림)와
//       maxSize = 줄인 긴 변(= max(width, height)). maxSize를 react-native-compressor `maxSize`로 넘긴다.
//     — 가로·세로가 양의 유한수가 아니면(0, 음수, NaN, Infinity) null(크기를 모르면 줄이지 않는다).
import * as shared from "@vocals/shared";
import { describe, expect, it } from "vitest";

type Target = { width: number; height: number; maxSize: number } | null;

const exports_ = shared as unknown as Record<string, unknown>;
function target(width: number, height: number): Target {
  const value = exports_.video720pTarget;
  if (typeof value !== "function")
    throw new Error("@vocals/shared에 함수 video720pTarget이(가) 없다 (이슈 #150 720p 판정)");
  return (value as (w: number, h: number) => Target)(width, height);
}

describe("#150 video720pTarget — 완료 조건 1의 예 (HW-08, 팀장 결정 2026-12-21 (1))", () => {
  it.each([
    [1920, 1080, { width: 1280, height: 720, maxSize: 1280 }],
    [1080, 1920, { width: 720, height: 1280, maxSize: 1280 }],
    [3840, 2160, { width: 1280, height: 720, maxSize: 1280 }],
    [1440, 1440, { width: 720, height: 720, maxSize: 720 }],
  ] as [number, number, Target][])("HW-08 %i×%i → 줄인다 %o", (w, h, want) => {
    expect(target(w, h)).toEqual(want);
  });

  it.each([
    [1280, 720],
    [720, 1280],
    [640, 480],
  ])("HW-08 %i×%i는 이미 720p 안이라 null(원본 그대로)", (w, h) => {
    expect(target(w, h)).toBeNull();
  });
});

describe("#150 video720pTarget — 경계값·비율 (HW-08)", () => {
  it.each([
    [1281, 720],
    [720, 1281],
    [1280, 721],
    [721, 1280],
    [721, 721],
  ])("HW-08 경계 바로 위 %i×%i는 줄인다(null이 아니다)", (w, h) => {
    expect(target(w, h)).not.toBeNull();
  });

  it.each([
    [720, 720],
    [1280, 1],
    [1, 720],
    [1, 1],
  ])("HW-08 경계 안 %i×%i는 null", (w, h) => {
    expect(target(w, h)).toBeNull();
  });

  it("HW-08 짧은 변이 먼저 걸리는 비율: 1600×1000 → 1152×720(긴 변 1280이 아니라 짧은 변 720 기준), maxSize 1152", () => {
    expect(target(1600, 1000)).toEqual({ width: 1152, height: 720, maxSize: 1152 });
    expect(target(1000, 1600)).toEqual({ width: 720, height: 1152, maxSize: 1152 });
  });

  it("HW-08 긴 변이 먼저 걸리는 비율: 2560×1080(21:9) → 1280×540, maxSize 1280", () => {
    expect(target(2560, 1080)).toEqual({ width: 1280, height: 540, maxSize: 1280 });
    expect(target(1080, 2560)).toEqual({ width: 540, height: 1280, maxSize: 1280 });
  });

  it.each([
    [1920, 1080],
    [1080, 1920],
    [3840, 2160],
    [1440, 1440],
    [1600, 1000],
    [2560, 1080],
    [1918, 1078],
    [4032, 3024],
    [1366, 768],
    [2208, 1242],
  ])(
    "HW-08 %i×%i: 결과는 긴 변 ≤ 1280·짧은 변 ≤ 720, 방향 그대로, 비율 오차 1px 안, 정수, maxSize = 긴 변",
    (w, h) => {
      const t = target(w, h);
      expect(t).not.toBeNull();
      const { width, height, maxSize } = t as NonNullable<Target>;
      expect(Number.isInteger(width) && Number.isInteger(height)).toBe(true);
      expect(Math.max(width, height)).toBeLessThanOrEqual(1280);
      expect(Math.min(width, height)).toBeLessThanOrEqual(720);
      expect(width >= height).toBe(w >= h);
      expect(Math.abs(width - (height * w) / h)).toBeLessThanOrEqual(1);
      expect(maxSize).toBe(Math.max(width, height));
      // 한계 중 하나에 닿는다(필요 이상 줄이지 않는다)
      expect(Math.max(width, height) === 1280 || Math.min(width, height) === 720).toBe(true);
    },
  );

  it.each([
    [0, 1080],
    [1920, 0],
    [-1920, 1080],
    [Number.NaN, 1080],
    [1920, Number.POSITIVE_INFINITY],
  ])("HW-08 크기를 모르면(%s×%s) null(줄이지 않는다)", (w, h) => {
    expect(target(w, h)).toBeNull();
  });
});
