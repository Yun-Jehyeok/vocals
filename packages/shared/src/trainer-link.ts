import type { TrainerApprovalStatus, UserStatus } from "./domain.ts";

/**
 * 트레이너 링크 형식 (TRN-02, MKT-01, 팀장 결정 2026-12-11 (2), 이슈 #81).
 * T-05가 만들어 보여 주고 복사·공유하는 링크와 S-05가 붙여 넣은 글에서 찾는 링크가 같은 형식이다.
 * `link_slug`는 영문 소문자·숫자 덩어리를 `-`로 이은 것이다: `[a-z0-9]+(-[a-z0-9]+)*`
 * (docs/design.md "S-05 링크 붙여 넣기", docs/screens.md S-05, 팀장 결정 2026-12-15, 이슈 #137).
 * DB의 generate_link_slug는 16진수 12자라 `-`가 없지만, 테스트 데이터·링크 진입(/t/[slug])은 `-` 있는 slug를 쓴다.
 */
export const TRAINER_LINK_PREFIX = "vocals://t/";

/**
 * T-05에 보이는 트레이너 링크 (TRN-02). 웹 주소(#193 팀장 결정 T7, 예 `https://vocals.example`)가 있으면
 * `<웹 주소>/t/<link_slug>`, 없으면 `vocals://t/<link_slug>`. 웹 주소의 앞뒤 공백·끝 `/`는 지운다.
 */
export function trainerLinkUrl(linkSlug: string, webBase?: string | null): string {
  const base = normalizeWebBase(webBase);
  return base ? `${base}/t/${linkSlug}` : `${TRAINER_LINK_PREFIX}${linkSlug}`;
}

/** 웹 주소 정리(#193 T7): 앞뒤 공백과 끝 `/`를 지운다. 비면 null */
export function normalizeWebBase(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const base = value.trim().replace(/\/+$/, "");
  return base ? base : null;
}

/**
 * `vocals://t/` 뒤의 slug `[a-z0-9]+(-[a-z0-9]+)*` (TRN-02, 이슈 #137, docs/design.md "S-05 링크 붙여 넣기").
 * `-`로 시작하면 찾지 않고, 끝의 `-`(와 `--` 뒤)는 slug에 넣지 않으며, 그 밖의 글자(공백·문장부호·한글 등)에서 끝난다.
 */
const SLUG = "([a-z0-9]+(?:-[a-z0-9]+)*)";
const TRAINER_LINK_IN_TEXT = new RegExp(`vocals://t/${SLUG}`);

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * S-05 붙여 넣은 글에서 트레이너 링크 찾기 (MKT-01, TRN-02, 팀장 결정 2026-12-11 (2)).
 * 앞뒤에 다른 글이 있어도 되고, 링크가 여럿이면 처음 것의 slug를 돌려준다. 없으면 null.
 * 트레이너를 볼 수 있는지는 여기서 보지 않는다(S-01 읽기·서버 함수가 본다).
 * webBases(#193 T7): `vocals://t/<slug>`와 함께 받을 웹 주소들. `<웹 주소>/t/<slug>`도 찾는다(그 밖의 주소는 찾지 않는다).
 */
export function findTrainerLinkSlug(
  text: string,
  webBases: readonly (string | null | undefined)[] = [],
): string | null {
  if (typeof text !== "string") return null;
  const bases = webBases
    .map(normalizeWebBase)
    .filter((b): b is string => b !== null)
    .map((b) => `${escapeRegExp(b)}/t/`);
  if (bases.length === 0) return TRAINER_LINK_IN_TEXT.exec(text)?.[1] ?? null;
  const any = new RegExp(`(?:vocals://t/|${bases.join("|")})${SLUG}`);
  return any.exec(text)?.[1] ?? null;
}

/**
 * 링크로 연 S-01의 모양 (TRN-02, PLT-02, PLT-07, ADM-02, 팀장 결정 2026-12-11 (2)(3), 이슈 #81 완료 조건 13·14·22).
 * - unavailable: 없음·승인 전·거절·정지·탈퇴. 모두 같은 '볼 수 없음'(S-05에서는 같은 '링크 오류')이다
 * - pilot: approved이고 is_pilot → 레슨 상품 대신 [문의하기] [시작하기]
 * - profile: approved이고 파일럿이 아님 → 일반 S-01(상품 목록)
 */
export type LinkEntryKind = "unavailable" | "pilot" | "profile";

export function linkEntryKind(
  trainer: {
    approval_status: TrainerApprovalStatus;
    is_pilot: boolean;
    /** 트레이너의 users.status */
    user_status: UserStatus | null;
  } | null,
): LinkEntryKind {
  if (!trainer) return "unavailable";
  if (trainer.approval_status !== "approved" || trainer.user_status !== "active")
    return "unavailable";
  return trainer.is_pilot ? "pilot" : "profile";
}
