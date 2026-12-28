// 카카오 로그인(결정 5·8, docs/tech-stack.md 3.12·3.13):
// - 네이티브: signInWithOAuth(PKCE, 브라우저 자동 이동 끔) → 기기 웹 인증 세션 → 돌아올 주소(redirect.ts)로 돌아와
//   코드를 세션으로 바꾼다.
// - 웹(#192): 같은 창에서 카카오로 간다(supabase-js가 location.assign). 팝업(window.open)·웹 인증 세션은 쓰지 않는다
//   (아이폰 사파리는 비동기 뒤 연 팝업을 막을 수 있다). 돌아오면 app/auth/callback.tsx가 코드를 교환한다(webAuth.ts).
import type { SupabaseClient } from "@supabase/supabase-js";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";
import { parseAuthCallback } from "./callback";
import { authRedirectUri } from "./redirect";
import { webAuthRedirectUri } from "./webAuth";

/**
 * success: 세션 저장됨(웹은 카카오로 이동을 시작함) · cancel: 사용자가 창을 닫음(오류 아님, 결정 8) · error: 그 밖의 실패
 */
export type SignInResult = "success" | "cancel" | "error";

async function signInOnWeb(client: SupabaseClient): Promise<SignInResult> {
  const redirectTo = webAuthRedirectUri();
  if (!redirectTo) return "error";
  // skipBrowserRedirect를 끄면 supabase-js가 PKCE 확인 값을 저장한 뒤 같은 창을 카카오 인가 주소로 옮긴다
  const { error } = await client.auth.signInWithOAuth({
    provider: "kakao",
    options: { redirectTo },
  });
  return error ? "error" : "success";
}

export async function signInWithKakao(client: SupabaseClient): Promise<SignInResult> {
  try {
    if (Platform.OS === "web") return await signInOnWeb(client);
    // Expo Go면 exp://<개발 서버>/--/auth/callback, 아니면 vocals://auth/callback (이슈 #67)
    const redirectTo = authRedirectUri();
    const { data, error } = await client.auth.signInWithOAuth({
      provider: "kakao",
      options: { redirectTo, skipBrowserRedirect: true },
    });
    if (error || !data.url) return "error";

    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type === "cancel" || result.type === "dismiss") return "cancel";
    if (result.type !== "success") return "error";

    const callback = parseAuthCallback(result.url);
    if (callback.kind !== "code") return "error";
    const exchanged = await client.auth.exchangeCodeForSession(callback.code);
    return exchanged.error ? "error" : "success";
  } catch {
    return "error";
  }
}
