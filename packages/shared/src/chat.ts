import { codePointLength } from "./signup.ts";

/** 채팅 메시지 글의 최대 길이(유니코드 코드 포인트) (CHAT-05, DM-04, 팀장 결정 2026-12-11 #84 (4)) */
export const MAX_MESSAGE_BODY_LENGTH = 1000;

/**
 * 채팅 메시지 글 검사·정규화 (CHAT-05, DM-04, 팀장 결정 2026-12-11 #84 (4)).
 *
 * 앞뒤 공백(String.prototype.trim과 같은 공백)을 지운 값이 코드 포인트 1~1000자(`MAX_MESSAGE_BODY_LENGTH`)면
 * 그 값을, 아니면 null("보낼 수 없음")을 돌려준다. 가운데 공백·줄바꿈은 그대로 둔다.
 * 앱(S-18·S-21 [보내기])과 서버 함수 send-message가 같은 함수를 쓴다.
 */
export function normalizeMessageBody(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const length = codePointLength(trimmed);
  if (length < 1 || length > MAX_MESSAGE_BODY_LENGTH) return null;
  return trimmed;
}

/**
 * 금칙어 목록 (CHAT-07, DM-05, PM 결정 2026-12-11 #84 (2)).
 * 파일럿은 빈 목록이다(필터 자리만 둔다). 내용은 출시 전에 정한다.
 */
export const FORBIDDEN_WORDS: readonly string[] = Object.freeze([]);

/**
 * 금칙어가 든 글인가 (CHAT-07, DM-05).
 *
 * `words`(기본 `FORBIDDEN_WORDS`) 가운데 하나라도 글 안에 그대로 들어 있으면 true. 빈 목록이면 항상 false.
 * 빈 문자열 단어는 무시한다. 대소문자·띄어쓰기 변형 처리는 파일럿 범위 밖이다.
 */
export function containsForbiddenWord(
  body: string,
  words: readonly string[] = FORBIDDEN_WORDS,
): boolean {
  if (typeof body !== "string") return false;
  return words.some((word) => typeof word === "string" && word.length > 0 && body.includes(word));
}

export type ChatUserRole = "student" | "trainer" | "admin";
export type ChatTrainerApprovalStatus = "pending" | "approved" | "rejected" | "suspended";

/** 새 1:1 대화를 "사이" 기준으로 열 수 있는지 판정하는 데 필요한 값 */
export interface DirectChatRelation {
  openerRole: ChatUserRole;
  targetRole: ChatUserRole;
  /** 상대가 트레이너일 때만 값(trainer_profiles.approval_status) */
  targetApprovalStatus: ChatTrainerApprovalStatus | null;
  /** 두 사람 사이 수강 관계(enrollments)가 있다 */
  hasEnrollment: boolean;
  /** 학생에게 이 트레이너의 끝나지 않은(waiting_schedule·active) 수강권이 있다(AUTH-09) */
  hasOpenTicket: boolean;
  /** 두 사람이 같은 단체 채팅방의 현재 참여자다 */
  sharesGroupRoom: boolean;
}

/**
 * 새 1:1 대화를 열 수 있는 사이인가 (DM-01, DM-02, DM-03, AUTH-09, 팀장 결정 2026-12-11 #84 (3)(4)).
 *
 * - 학생 → 트레이너: 트레이너가 approved, 또는 suspended이면서 수강 관계가 있다(DM-01).
 * - 트레이너 → 학생: 그 학생에게 이 트레이너의 끝나지 않은 수강권이 있다(DM-02, AUTH-09).
 * - 학생 ↔ 학생: 같은 단체 채팅방의 현재 참여자다(DM-03).
 * - 트레이너끼리·운영자(어느 쪽이든): 열 수 없다.
 * 차단·탈퇴·자기 자신·이용 제한은 서버(open-direct-chat)가 따로 본다.
 */
export function canOpenDirectChat(input: DirectChatRelation): boolean {
  const { openerRole, targetRole } = input;
  if (openerRole === "student" && targetRole === "trainer") {
    if (input.targetApprovalStatus === "approved") return true;
    return input.targetApprovalStatus === "suspended" && input.hasEnrollment === true;
  }
  if (openerRole === "trainer" && targetRole === "student") return input.hasOpenTicket === true;
  if (openerRole === "student" && targetRole === "student") return input.sharesGroupRoom === true;
  return false;
}
