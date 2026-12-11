import { describe, expect, it } from "vitest";
import { MAX_FEEDBACK_BODY_LENGTH, normalizeFeedbackBody } from "./feedback.ts";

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
