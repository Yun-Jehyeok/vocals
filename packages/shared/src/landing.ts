import type { TrainerApprovalStatus, UserRole, UserStatus } from "./domain.ts";

/**
 * 로그인 뒤 갈 화면 (AUTH-02, docs/screens.md 1장, 2026-11-30 결정 1, 2026-12-08 결정 3).
 * - C-02: 세션 없음
 * - signup-pending: 세션은 있지만 users 행 없음("가입 이어서 하기", #56)
 * - S-05: 학생이고 수강 관계(enrollments) 0개
 * - S-04: 학생이고 수강 관계 1개 이상
 * - T-06: 트레이너이고 승인 상태가 approved·suspended(2026-12-08 결정 3)
 * - role-pending: 승인 전·거절된(또는 프로필이 없는) 트레이너, 운영자, 탈퇴(withdrawn) 계정
 *   ("이 역할 화면은 준비 중" 자리 표시)
 */
export type LandingScreen = "C-02" | "signup-pending" | "S-04" | "S-05" | "T-06" | "role-pending";

/** 트레이너 탭(T-06)을 여는 승인 상태 (AUTH-02, 2026-12-08 결정 3) */
const TRAINER_TAB_APPROVALS: readonly TrainerApprovalStatus[] = ["approved", "suspended"];

export function landingScreen(input: {
  hasSession: boolean;
  user: { role: UserRole; status: UserStatus } | null;
  enrollmentCount: number;
  /** 트레이너면 내 trainer_profiles.approval_status (프로필이 없으면 null) */
  trainerApproval?: TrainerApprovalStatus | null;
}): LandingScreen {
  if (!input.hasSession) return "C-02";
  if (!input.user) return "signup-pending";
  if (input.user.status !== "active") return "role-pending";
  if (input.user.role === "trainer") {
    const approval = input.trainerApproval ?? null;
    return approval && TRAINER_TAB_APPROVALS.includes(approval) ? "T-06" : "role-pending";
  }
  if (input.user.role !== "student") return "role-pending";
  return input.enrollmentCount > 0 ? "S-04" : "S-05";
}
