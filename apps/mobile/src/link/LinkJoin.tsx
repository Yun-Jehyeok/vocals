// 트레이너 링크 합류(#81, 팀장 결정 2026-12-11 (4), docs/design.md 5장 "#81 합류 흐름 전환").
// 로그인 전에 S-01 [시작하기]를 누르면 그 링크(link_slug)를 앱 메모리에만 둔다(저장하지 않는다).
// C-02 로그인 → (가입 전이면 C-05) 뒤 S-01이 이 값을 보고 다시 누르지 않아도 합류한다.
// 합류에 성공하면 S-03이 보여 줄 트레이너(이름·사진)도 메모리에 둔다(S-03은 주소로 직접 열리지 않는다).
import type { Href, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { createContext, useContext, useMemo, useState } from "react";

export interface JoinedTrainer {
  name: string;
  imageUrl: string | null;
}

interface LinkJoinValue {
  /** 로그인·가입 뒤 이어서 합류할 링크의 link_slug */
  pending: string | null;
  setPending: (slug: string | null) => void;
  /** 방금 합류한 트레이너(S-03) */
  joined: JoinedTrainer | null;
  setJoined: (trainer: JoinedTrainer | null) => void;
}

const LinkJoinContext = createContext<LinkJoinValue | null>(null);

export function LinkJoinProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<string | null>(null);
  const [joined, setJoined] = useState<JoinedTrainer | null>(null);
  const value = useMemo(() => ({ pending, setPending, joined, setJoined }), [pending, joined]);
  return <LinkJoinContext.Provider value={value}>{children}</LinkJoinContext.Provider>;
}

export function useLinkJoin(): LinkJoinValue {
  const value = useContext(LinkJoinContext);
  if (!value) throw new Error("LinkJoinProvider 안에서 써야 합니다");
  return value;
}

/** 링크 진입 S-01 주소 */
export function linkEntryPath(slug: string): string {
  return `/t/${slug}`;
}

/** 링크 진입 C-05 주소(#79 계약: C-04 없이 학생, 마치면 returnTo) */
export function linkSignupPath(slug: string): string {
  return `/signup-profile?entry=link&returnTo=${encodeURIComponent(linkEntryPath(slug))}`;
}

/** S-03 파일럿 시작 완료 주소 */
export const PILOT_STARTED_PATH = "/pilot-started";

/**
 * 스택을 그 화면 하나로 바꿔 넣는다(design 5장: S-03은 스택 reset, [홈으로]는 학생 탭으로 reset,
 * C-01 학생 계정 전용은 역할 첫 화면으로 replace). 뒤로 가기로 S-01·C-02·C-05에 돌아가지 않는다.
 */
export function resetTo(router: ReturnType<typeof useRouter>, href: Href) {
  if (router.canDismiss()) router.dismissAll();
  router.replace(href);
}
