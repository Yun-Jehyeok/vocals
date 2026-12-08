import type { UserRole, UserStatus } from "./domain";

/**
 * 로그인 뒤 갈 화면 (AUTH-02, docs/screens.md 1장, 2026-11-30 결정 1).
 * - C-02: 세션 없음
 * - signup-pending: 세션은 있지만 users 행 없음("가입 이어서 하기", #56)
 * - S-05: 학생이고 수강 관계(enrollments) 0개
 * - S-04: 학생이고 수강 관계 1개 이상
 * - role-pending: 트레이너·운영자·탈퇴(withdrawn) 계정("이 역할 화면은 준비 중" 자리 표시)
 */
export type LandingScreen = "C-02" | "signup-pending" | "S-04" | "S-05" | "role-pending";

export function landingScreen(input: {
  hasSession: boolean;
  user: { role: UserRole; status: UserStatus } | null;
  enrollmentCount: number;
}): LandingScreen {
  if (!input.hasSession) return "C-02";
  if (!input.user) return "signup-pending";
  if (input.user.status !== "active" || input.user.role !== "student") return "role-pending";
  return input.enrollmentCount > 0 ? "S-04" : "S-05";
}
