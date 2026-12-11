import { describe, expect, it } from "vitest";
import {
  canOpenDirectChat,
  containsForbiddenWord,
  FORBIDDEN_WORDS,
  MAX_MESSAGE_BODY_LENGTH,
  normalizeMessageBody,
} from "./chat.ts";
import type { DirectChatRelation } from "./chat.ts";

describe("normalizeMessageBody (CHAT-05, DM-04)", () => {
  it("CHAT-05 최대 길이는 1000자다", () => {
    expect(MAX_MESSAGE_BODY_LENGTH).toBe(1000);
  });

  it("CHAT-05 앞뒤 공백을 지우고 가운데는 남긴다", () => {
    expect(normalizeMessageBody("  안녕  ")).toBe("안녕");
    expect(normalizeMessageBody("\r\n첫 줄\n\n둘째  줄\t")).toBe("첫 줄\n\n둘째  줄");
    expect(normalizeMessageBody(" 안녕　")).toBe("안녕");
  });

  it("DM-04 빈 글·공백뿐인 글은 null", () => {
    expect(normalizeMessageBody("")).toBeNull();
    expect(normalizeMessageBody(" \t\n　")).toBeNull();
  });

  it("CHAT-05 경계: 1000자(코드 포인트)는 되고 1001자는 null", () => {
    expect(normalizeMessageBody("가".repeat(1000))).toBe("가".repeat(1000));
    expect(normalizeMessageBody("가".repeat(1001))).toBeNull();
    expect(normalizeMessageBody("😀".repeat(1000))).toBe("😀".repeat(1000));
    expect(normalizeMessageBody("😀".repeat(1001))).toBeNull();
  });

  it("CHAT-05 문자열이 아니면 null", () => {
    expect(normalizeMessageBody(12 as unknown as string)).toBeNull();
  });
});

describe("containsForbiddenWord (CHAT-07, DM-05)", () => {
  it("CHAT-07 파일럿 금칙어 목록은 비어 있고, 빈 목록이면 거르지 않는다", () => {
    expect(FORBIDDEN_WORDS).toEqual([]);
    expect(containsForbiddenWord("아무 글")).toBe(false);
    expect(containsForbiddenWord("아무 글", [])).toBe(false);
  });

  it("DM-05 목록의 단어가 들어 있으면 true, 없으면 false", () => {
    expect(containsForbiddenWord("직거래 하실래요", ["직거래"])).toBe(true);
    expect(containsForbiddenWord("평범한 인사", ["직거래"])).toBe(false);
  });

  it("CHAT-07 빈 문자열 단어는 무시한다", () => {
    expect(containsForbiddenWord("아무 글", [""])).toBe(false);
  });
});

describe("canOpenDirectChat (DM-01, DM-02, DM-03, AUTH-09)", () => {
  const base: DirectChatRelation = {
    openerRole: "student",
    targetRole: "trainer",
    targetApprovalStatus: "approved",
    hasEnrollment: false,
    hasOpenTicket: false,
    sharesGroupRoom: false,
  };

  it("DM-01 학생 → approved 트레이너는 열린다, suspended는 수강 관계가 있을 때만", () => {
    expect(canOpenDirectChat(base)).toBe(true);
    expect(canOpenDirectChat({ ...base, targetApprovalStatus: "suspended" })).toBe(false);
    expect(
      canOpenDirectChat({ ...base, targetApprovalStatus: "suspended", hasEnrollment: true }),
    ).toBe(true);
    expect(
      canOpenDirectChat({ ...base, targetApprovalStatus: "pending", hasEnrollment: true }),
    ).toBe(false);
  });

  it("DM-02 트레이너 → 학생은 끝나지 않은 수강권이 있을 때만", () => {
    const t = {
      ...base,
      openerRole: "trainer",
      targetRole: "student",
      targetApprovalStatus: null,
    } as const;
    expect(canOpenDirectChat({ ...t, hasOpenTicket: true })).toBe(true);
    expect(canOpenDirectChat({ ...t, hasEnrollment: true, sharesGroupRoom: true })).toBe(false);
  });

  it("DM-03 학생 ↔ 학생은 같은 단체 채팅방 현재 참여자일 때만", () => {
    const s = { ...base, targetRole: "student", targetApprovalStatus: null } as const;
    expect(canOpenDirectChat({ ...s, sharesGroupRoom: true })).toBe(true);
    expect(canOpenDirectChat(s)).toBe(false);
  });

  it("DM-01 트레이너끼리·운영자는 열지 않는다", () => {
    const all = { hasEnrollment: true, hasOpenTicket: true, sharesGroupRoom: true };
    expect(canOpenDirectChat({ ...base, ...all, openerRole: "trainer" })).toBe(false);
    expect(canOpenDirectChat({ ...base, ...all, openerRole: "admin" })).toBe(false);
    expect(
      canOpenDirectChat({ ...base, ...all, targetRole: "admin", targetApprovalStatus: null }),
    ).toBe(false);
  });
});
