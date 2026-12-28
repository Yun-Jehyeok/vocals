// Supabase 클라이언트(docs/tech-stack.md 3.12, 결정 6). 공개 URL·publishable key만 쓴다(비밀 키 금지, 3.11).
// 이 이슈(#56)는 Supabase Auth만 쓴다. DB 테이블은 읽거나 쓰지 않는다.
//
// 세션 저장소(#192, tech-stack 3.13, PM 결정 P4 A):
// - 네이티브: 지금 방식 그대로(암호문은 AsyncStorage, 키는 기기 보안 저장소, encryptedStorage).
// - 웹: storage를 넘기지 않아 supabase-js 기본인 브라우저 localStorage를 쓴다(새로고침·탭 다시 열기에도 로그인 유지).
//   웹은 암호화 키도 같은 브라우저에 둘 수밖에 없어 암호화 이득이 없고, expo-secure-store는 웹을 지원하지 않는다.
//   PKCE 확인 값(code verifier)도 같은 저장소에 있어 카카오로 갔다 돌아온 새 페이지에서 교환할 수 있다.
// - detectSessionInUrl은 끈다. 웹 콜백 화면(app/auth/callback.tsx)이 코드를 한 번만 교환한다(이중 교환 방지).
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@supabase/supabase-js";
import { Platform } from "react-native";
import type { SupabaseConfig } from "../config";
import { encryptedStorage } from "./encryptedStorage";

let client: SupabaseClient | null = null;

/** 앱에서 하나만 만든다 */
export function getSupabase(config: SupabaseConfig): SupabaseClient {
  client ??= createClient(config.url, config.publishableKey, {
    auth: {
      // 웹은 undefined → supabase-js 기본(localStorage)
      storage: Platform.OS === "web" ? undefined : encryptedStorage,
      persistSession: true,
      // 갱신 타이머는 앱이 앞에 있을 때만 돈다(AuthProvider가 AppState로 시작·멈춤)
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: "pkce",
    },
  });
  return client;
}
