import { describe, expect, it } from "vitest";
import { homeworkBody, homeworkState, homeworkTitle, sortPendingHomeworks } from "./homework.ts";
import { landingScreen } from "./landing.ts";

const NOW = new Date("2026-11-23T03:00:00Z");
const H = 3_600_000;
const at = (hours: number) => new Date(NOW.getTime() + hours * H).toISOString();

describe("homeworkState (HW-11)", () => {
  it("HW-11 제출됨에는 마감 배지가 없다", () => {
    expect(homeworkState({ due_at: at(-1), submission_count: 2 }, NOW)).toEqual({
      submitted: true,
      deadline: null,
    });
  });
  it("HW-11 24시간 경계와 마감 시각 경계", () => {
    expect(homeworkState({ due_at: at(24), submission_count: 0 }, NOW).deadline).toBe("due_soon");
    expect(homeworkState({ due_at: at(25), submission_count: 0 }, NOW).deadline).toBeNull();
    expect(homeworkState({ due_at: at(0), submission_count: 0 }, NOW).deadline).toBe("overdue");
  });
  it("HW-11 미제출 정렬: 마감 지남 → 마감 임박 → 나머지", () => {
    const order = sortPendingHomeworks(
      [
        { id: "later", due_at: at(48) },
        { id: "over", due_at: at(-2) },
        { id: "soon", due_at: at(3) },
      ],
      NOW,
    ).map((h) => h.id);
    expect(order).toEqual(["over", "soon", "later"]);
  });
});

describe("숙제 제목 (HW-11, 2026-11-30 결정 4)", () => {
  it("HW-11 설명 첫 줄이 제목, 나머지가 본문", () => {
    expect(homeworkTitle("\n  호흡 연습\n하루 10분\n둘째 줄")).toBe("호흡 연습");
    expect(homeworkBody("\n  호흡 연습\n하루 10분\n둘째 줄")).toBe("하루 10분\n둘째 줄");
    expect(homeworkBody("제목만")).toBe("");
  });
});

describe("landingScreen (AUTH-02)", () => {
  it("AUTH-02 운영자 탈퇴 계정은 준비 중 자리 표시", () => {
    expect(
      landingScreen({
        hasSession: true,
        user: { role: "admin", status: "withdrawn" },
        enrollmentCount: 0,
      }),
    ).toBe("role-pending");
  });
});
