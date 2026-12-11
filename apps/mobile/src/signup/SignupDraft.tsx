// 가입 중 입력값(#79, docs/design.md 5장 "#79 가입 흐름"): C-04에서 고른 역할, C-05의 닉네임·사진을 앱 메모리에만 둔다.
// 저장하지 않으므로 앱을 끄면 C-04부터 다시 한다(팀장 결정 2026-12-10 (1)). 로그인한 사용자가 바뀌면 비운다.
import type { SignupRole } from "@vocals/shared";
import type { ReactNode } from "react";
import { createContext, useContext, useMemo, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import type { UploadedPhoto } from "./api";

export interface SignupDraft {
  role: SignupRole | null;
  nickname: string;
  photo: UploadedPhoto | null;
}

const EMPTY: SignupDraft = { role: null, nickname: "", photo: null };

interface SignupDraftValue {
  draft: SignupDraft;
  update: (patch: Partial<SignupDraft>) => void;
}

const SignupDraftContext = createContext<SignupDraftValue | null>(null);

export function SignupDraftProvider({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  const userId = state.status === "signedIn" ? state.userId : null;
  const [stored, setStored] = useState<{ userId: string | null; draft: SignupDraft }>({
    userId,
    draft: EMPTY,
  });
  // 다른 사용자(로그아웃 포함)면 이전 입력값을 쓰지 않는다
  const draft = stored.userId === userId ? stored.draft : EMPTY;
  const value = useMemo<SignupDraftValue>(
    () => ({
      draft,
      update: (patch) =>
        setStored((prev) => ({
          userId,
          draft: { ...(prev.userId === userId ? prev.draft : EMPTY), ...patch },
        })),
    }),
    [draft, userId],
  );
  return <SignupDraftContext.Provider value={value}>{children}</SignupDraftContext.Provider>;
}

export function useSignupDraft(): SignupDraftValue {
  const value = useContext(SignupDraftContext);
  if (!value) throw new Error("SignupDraftProvider 안에서 써야 합니다");
  return value;
}

/**
 * 링크 진입(#81)이 끝난 뒤 돌아갈 주소. 앱 안 경로(“/”로 시작, “//”·“\”·scheme 없음)만 받는다.
 * 그 밖이면 null(첫 화면 분기로 간다).
 */
export function safeReturnTo(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  if (/[\\\s]/.test(value) || value.includes("://")) return null;
  return value;
}
