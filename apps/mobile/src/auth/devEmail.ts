// C-02 테스트 전용 이메일 로그인(#124, docs/screens.md C-02, tech-stack 3.12). 개발 모드에서만 화면에 나온다.
// Supabase signInWithPassword를 한 번 부른다. 이메일은 앞뒤 공백을 지우고 비밀번호는 그대로 보낸다.
// 이메일·비밀번호·오류 원문은 로그·상태·기기 저장소에 남기지 않는다(성공하면 세션만 저장 어댑터가 암호화해 저장).
import type { SupabaseClient } from "@supabase/supabase-js";

export type EmailSignInResult = "success" | "error";

export async function signInWithDevEmail(
  client: SupabaseClient,
  email: string,
  password: string,
): Promise<EmailSignInResult> {
  try {
    const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
    return error ? "error" : "success";
  } catch {
    return "error";
  }
}
