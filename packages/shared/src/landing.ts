import type { TrainerApprovalStatus, UserRole, UserStatus } from "./domain.ts";

/**
 * 로그인 뒤 갈 화면 (AUTH-02, AUTH-05, docs/screens.md 1장, 2026-11-30 결정 1, 2026-12-08 결정 3,
 * 2026-12-10 팀장 결정 1·5, 이슈 #79 B3).
 * - C-02: 세션 없음
 * - C-04: 세션은 있지만 users 행 없음(가입 중, 직접 설치). 가입 중에 앱을 끄면 C-04부터 다시 한다
 * - C-05: users 행 없음 + 링크 진입(학생으로 고정한 C-05)
 * - S-05: 학생이고 수강 관계(enrollments) 0개
 * - S-04: 학생이고 수강 관계 1개 이상
 * - T-02: 트레이너이고 승인 대기(pending)
 * - T-02-rejected: 트레이너이고 거절(rejected) — T-02 거절 상태
 * - T-06: 트레이너이고 승인 상태가 approved·suspended(2026-12-08 결정 3)
 * - role-pending: 프로필이 없는 트레이너, 운영자, 탈퇴(withdrawn) 계정("이 역할 화면은 준비 중" 자리 표시)
 */
export type LandingScreen =
  "C-02" | "C-04" | "C-05" | "S-04" | "S-05" | "T-02" | "T-02-rejected" | "T-06" | "role-pending";

/** 트레이너 탭(T-06)을 여는 승인 상태 (AUTH-02, 2026-12-08 결정 3) */
const TRAINER_TAB_APPROVALS: readonly TrainerApprovalStatus[] = ["approved", "suspended"];

export function landingScreen(input: {
  hasSession: boolean;
  user: { role: UserRole; status: UserStatus } | null;
  enrollmentCount: number;
  /** 트레이너면 내 trainer_profiles.approval_status (프로필이 없으면 null) */
  trainerApproval?: TrainerApprovalStatus | null;
  /** 링크로 들어왔는지(#81). users 행이 없을 때만 쓴다 */
  linkEntry?: boolean;
}): LandingScreen {
  if (!input.hasSession) return "C-02";
  if (!input.user) return input.linkEntry ? "C-05" : "C-04";
  if (input.user.status !== "active") return "role-pending";
  if (input.user.role === "trainer") {
    const approval = input.trainerApproval ?? null;
    if (approval === "pending") return "T-02";
    if (approval === "rejected") return "T-02-rejected";
    return approval && TRAINER_TAB_APPROVALS.includes(approval) ? "T-06" : "role-pending";
  }
  if (input.user.role !== "student") return "role-pending";
  return input.enrollmentCount > 0 ? "S-04" : "S-05";
}
