// 로그인 상태(결정 2·6): 세션 확인 중 → loading(스플래시 유지), 설정 값 없음 → configMissing,
// 세션 없음 → signedOut(C-02), 세션 있음 → signedIn(로그인 뒤 갈 화면은 AccountProvider가 정한다, #63).
// 세션·토큰은 상태에 두지 않고 로그인 수단(provider)과 사용자 id만 꺼낸다(id는 DB 조회 조건에만 쓴다). 로그에도 남기지 않는다.
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { AppState } from "react-native";
import { readSupabaseConfig } from "../config";
import { unregisterBeforeSignOut } from "../push/push";
import { signInWithApple as signInWithAppleNative } from "./apple";
import type { EmailSignInResult } from "./devEmail";
import { signInWithDevEmail } from "./devEmail";
import type { SignInResult } from "./kakao";
import { signInWithKakao } from "./kakao";
import { getSupabase } from "./supabase";

export type AuthState =
  | { status: "configMissing" }
  | { status: "loading" }
  | { status: "signedOut" }
  | { status: "signedIn"; provider: string | null; userId: string };

interface AuthContextValue {
  state: AuthState;
  /** 설정 값이 없으면 null. 화면의 데이터 조회에 쓴다(#63) */
  client: SupabaseClient | null;
  signInWithKakao: () => Promise<SignInResult>;
  /** 애플 로그인(#163, iOS 전용). Apple이 준 값은 넘기기만 하고 남기지 않는다 */
  signInWithApple: () => Promise<SignInResult>;
  /** C-02 테스트 전용 이메일 로그인(#124, 개발 모드 전용). 값은 넘겨받아 쓰기만 하고 남기지 않는다 */
  signInWithEmail: (email: string, password: string) => Promise<EmailSignInResult>;
  /** 성공하면 true(상태는 signedOut으로 바뀐다) */
  signOut: () => Promise<boolean>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function stateOf(session: Session | null): AuthState {
  if (!session) return { status: "signedOut" };
  const provider = session.user.app_metadata.provider;
  return {
    status: "signedIn",
    provider: typeof provider === "string" ? provider : null,
    userId: session.user.id,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useMemo<SupabaseClient | null>(() => {
    const config = readSupabaseConfig();
    return config ? getSupabase(config) : null;
  }, []);
  const [state, setState] = useState<AuthState>(
    client ? { status: "loading" } : { status: "configMissing" },
  );

  // 저장된 세션 확인(INITIAL_SESSION)과 로그인·로그아웃을 한곳에서 받는다
  useEffect(() => {
    if (!client) return;
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      setState(stateOf(session));
    });
    return () => data.subscription.unsubscribe();
  }, [client]);

  // 토큰 자동 갱신은 앱이 앞에 있을 때만(결정 6)
  useEffect(() => {
    if (!client) return;
    if (AppState.currentState === "active") void client.auth.startAutoRefresh();
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") void client.auth.startAutoRefresh();
      else void client.auth.stopAutoRefresh();
    });
    return () => {
      subscription.remove();
      void client.auth.stopAutoRefresh();
    };
  }, [client]);

  const signIn = useCallback(async (): Promise<SignInResult> => {
    if (!client) return "error";
    return signInWithKakao(client);
  }, [client]);

  const signInWithApple = useCallback(async (): Promise<SignInResult> => {
    if (!client) return "error";
    return signInWithAppleNative(client);
  }, [client]);

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<EmailSignInResult> => {
      if (!client) return "error";
      return signInWithDevEmail(client, email, password);
    },
    [client],
  );

  const signOut = useCallback(async (): Promise<boolean> => {
    if (!client) return false;
    // 로그아웃 직전에 이 기기의 푸시 토큰을 해제한다(#85 NOTI-01). 실패해도 로그아웃한다
    await unregisterBeforeSignOut(client);
    try {
      // 이 기기의 세션만 끝낸다(다른 기기의 로그인은 그대로)
      const { error } = await client.auth.signOut({ scope: "local" });
      return !error;
    } catch {
      return false;
    }
  }, [client]);

  const value = useMemo(
    () => ({ state, client, signInWithKakao: signIn, signInWithApple, signInWithEmail, signOut }),
    [state, client, signIn, signInWithApple, signInWithEmail, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("AuthProvider 안에서 써야 합니다");
  return value;
}
