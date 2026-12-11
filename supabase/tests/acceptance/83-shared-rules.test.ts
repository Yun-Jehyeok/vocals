// 인수 테스트: 이슈 #83 트레이너 피드백 — 완료 조건 4(피드백 글 규칙 함수, packages/shared)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #83 완료 조건 4, docs/decisions.md 2026-12-11 #83 (4) "피드백 body는 앞뒤 공백을 지우고 1~1000자(앱 + DB 검사,
//   packages/shared 규칙 함수)", docs/erd.md 5장 "DB 제약" feedback_comments, PRD HW-10
//
// 기대하는 내보내기 (@vocals/shared). 함수 이름은 문서에 없어 QA가 정했다(#73·#79·#81·#82 shared-rules와 같은 방식).
// 앱(T-18 [보내기])이 이 함수를 쓰고, DB 검사(83-feedback-db.test.ts 3)와 같은 경계를 쓴다.
//   MAX_FEEDBACK_BODY_LENGTH: 1000
//   normalizeFeedbackBody(raw: string): string | null
//     — 앞뒤 공백(String.prototype.trim과 같은 공백: 스페이스·탭·줄바꿈 등)을 지운 값이 1~1000자면 그 값, 아니면 null("보낼 수 없음")
//       글자 수는 유니코드 코드 포인트로 센다(DB char_length와 같다). 가운데 공백·줄바꿈은 그대로 둔다.
import * as shared from "@vocals/shared";
import { describe, expect, it } from "vitest";

const exports_ = shared as unknown as Record<string, unknown>;
function fn<T>(name: string): T {
  const value = exports_[name];
  if (typeof value !== "function")
    throw new Error(`@vocals/shared에 함수 ${name}이(가) 없다 (이슈 #83 4)`);
  return value as T;
}
const normalize = (raw: string) => fn<(r: string) => string | null>("normalizeFeedbackBody")(raw);

describe("#83 4 HW-10 피드백 글 규칙 normalizeFeedbackBody — 앞뒤 공백을 지우고 1~1000자만 보낼 수 있다", () => {
  it("HW-10 MAX_FEEDBACK_BODY_LENGTH는 1000이다", () => {
    expect(exports_.MAX_FEEDBACK_BODY_LENGTH).toBe(1000);
  });

  it("HW-10 앞뒤 공백·탭·줄바꿈을 지운 값을 돌려준다", () => {
    expect(normalize("  좋아요  ")).toBe("좋아요");
    expect(normalize("\n\t호흡을 길게\n")).toBe("호흡을 길게");
  });

  it("HW-10 가운데 공백과 줄바꿈은 그대로 둔다", () => {
    expect(normalize(" 첫 줄\n\n둘째 줄  끝 ")).toBe("첫 줄\n\n둘째 줄  끝");
  });

  it("HW-10 빈 글, 공백뿐인 글은 보낼 수 없다(null)", () => {
    expect(normalize("")).toBeNull();
    expect(normalize("   ")).toBeNull();
    expect(normalize("\n\t \n")).toBeNull();
  });

  it("HW-10 경계: 1자·1000자는 보낼 수 있고 1001자는 없다", () => {
    expect(normalize("좋")).toBe("좋");
    const thousand = "가".repeat(1000);
    expect(normalize(thousand)).toBe(thousand);
    expect(normalize(`${thousand}가`)).toBeNull();
  });

  it("HW-10 경계는 지운 뒤 길이로 본다: 앞뒤 공백을 빼면 1000자인 글은 보낼 수 있다", () => {
    const thousand = "가".repeat(1000);
    expect(normalize(`  ${thousand}\n`)).toBe(thousand);
  });

  it("HW-10 글자 수는 코드 포인트로 센다(DB char_length와 같다): 이모지 1000개는 되고 1001개는 안 된다", () => {
    const emoji = "😀".repeat(1000);
    expect(normalize(emoji)).toBe(emoji);
    expect(normalize(`${emoji}😀`)).toBeNull();
  });
});
