import { describe, expect, it } from "vitest";
import {
  feedbackAtSec,
  MAX_FEEDBACK_BODY_LENGTH,
  normalizeFeedbackBody,
  sortFeedbackComments,
} from "./feedback.ts";

describe("normalizeFeedbackBody (HW-10)", () => {
  it("HW-10 최대 길이는 1000자다", () => {
    expect(MAX_FEEDBACK_BODY_LENGTH).toBe(1000);
  });

  it("HW-10 앞뒤 공백·탭·줄바꿈을 지우고 가운데 공백은 남긴다", () => {
    expect(normalizeFeedbackBody("  좋아요  ")).toBe("좋아요");
    expect(normalizeFeedbackBody("\r\n\t첫 줄\n\n둘째  줄\t\n")).toBe("첫 줄\n\n둘째  줄");
  });

  it("HW-10 trim이 지우는 유니코드 공백(NBSP·전각 공백·BOM)도 지운다(DB 검사와 같은 묶음)", () => {
    expect(normalizeFeedbackBody(" 좋아요　")).toBe("좋아요");
    expect(normalizeFeedbackBody("﻿좋아요 ")).toBe("좋아요");
  });

  it("HW-10 빈 글·공백뿐인 글은 null", () => {
    expect(normalizeFeedbackBody("")).toBeNull();
    expect(normalizeFeedbackBody(" \t\n　")).toBeNull();
  });

  it("HW-10 경계: 1자·1000자는 되고 1001자는 null(지운 뒤 길이)", () => {
    expect(normalizeFeedbackBody("좋")).toBe("좋");
    const max = "가".repeat(MAX_FEEDBACK_BODY_LENGTH);
    expect(normalizeFeedbackBody(max)).toBe(max);
    expect(normalizeFeedbackBody(` ${max} `)).toBe(max);
    expect(normalizeFeedbackBody(`${max}가`)).toBeNull();
  });

  it("HW-10 글자 수는 코드 포인트로 센다: 이모지 1000개는 되고 1001개는 null", () => {
    const emoji = "🎤".repeat(MAX_FEEDBACK_BODY_LENGTH);
    expect(normalizeFeedbackBody(emoji)).toBe(emoji);
    expect(normalizeFeedbackBody(`${emoji}🎤`)).toBeNull();
  });

  it("HW-10 문자열이 아니면 null", () => {
    expect(normalizeFeedbackBody(undefined as unknown as string)).toBeNull();
  });
});

describe("feedbackAtSec (HW-10)", () => {
  it("HW-10 멈춘 위치의 초 내림이다(42.7 → 42, 0.4 → 0)", () => {
    expect(feedbackAtSec(42.7, 75)).toBe(42);
    expect(feedbackAtSec(0.4, 75)).toBe(0);
    expect(feedbackAtSec(30, 75)).toBe(30);
  });

  it("HW-10 영상 길이를 넘지 않고 0보다 작지 않다", () => {
    expect(feedbackAtSec(75.9, 75)).toBe(75);
    expect(feedbackAtSec(120, 75)).toBe(75);
    expect(feedbackAtSec(-1, 75)).toBe(0);
  });

  it("HW-10 길이를 모르면 위쪽은 자르지 않는다", () => {
    expect(feedbackAtSec(130.2, null)).toBe(130);
  });

  it("HW-10 위치가 숫자가 아니면 null(시점 없음)", () => {
    expect(feedbackAtSec(Number.NaN, 75)).toBeNull();
    expect(feedbackAtSec(Number.POSITIVE_INFINITY, 75)).toBeNull();
  });
});

describe("sortFeedbackComments (HW-10)", () => {
  const c = (id: string, at_sec: number | null, minute: number) => ({
    id,
    at_sec,
    created_at: `2026-11-20T01:${String(minute).padStart(2, "0")}:00Z`,
  });

  it("HW-10 시점 코멘트를 at_sec 오름차순(같으면 작성 순)으로 먼저, 그다음 텍스트 코멘트를 작성 순으로", () => {
    const rows = [
      c("c1", null, 0),
      c("c2", 30, 1),
      c("c3", 10, 2),
      c("c4", null, 3),
      c("c5", 10, 4),
    ];
    expect(sortFeedbackComments(rows).map((r) => r.id)).toEqual(["c3", "c5", "c2", "c1", "c4"]);
  });

  it("HW-10 at_sec 0은 시점 코멘트다(텍스트 코멘트보다 앞)", () => {
    const rows = [c("t", null, 0), c("z", 0, 5)];
    expect(sortFeedbackComments(rows).map((r) => r.id)).toEqual(["z", "t"]);
  });

  it("HW-10 작성 시각도 같으면 들어온 순서를 지키고, 원래 배열은 바꾸지 않는다", () => {
    const rows = [c("a", 10, 1), c("b", 10, 1), c("x", null, 2), c("y", null, 2)];
    const before = rows.map((r) => r.id);
    expect(sortFeedbackComments(rows).map((r) => r.id)).toEqual(["a", "b", "x", "y"]);
    expect(rows.map((r) => r.id)).toEqual(before);
  });
});
