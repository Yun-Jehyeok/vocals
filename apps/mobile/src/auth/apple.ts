// 애플 로그인(#163 AUTH-01, docs/tech-stack.md 3.12 "애플 로그인", 팀장 결정 T1·T2):
// 기기 기본 애플 로그인 창(expo-apple-authentication) → Supabase signInWithIdToken. 웹 OAuth는 쓰지 않는다.
// nonce: 무작위 원래 값을 만들고 SHA-256(expo-crypto, 16진수 소문자)을 Apple에, 원래 값을 Supabase에 넘긴다.
// 범위는 EMAIL만(이름은 요청하지 않는다). Apple이 준 이름·이메일·토큰·nonce는 저장·로그·상태에 남기지 않는다.
import type { SupabaseClient } from "@supabase/supabase-js";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { toHex } from "./bytes";
import type { SignInResult } from "./kakao";

/** 원래 nonce 바이트 수(16진수 64자) */
const NONCE_BYTES = 32;

/** 무작위 원래 nonce와 그 SHA-256(16진수 소문자). 누를 때마다 새로 만든다 */
export async function createAppleNonce(): Promise<{ raw: string; hashed: string }> {
  const raw = toHex(Crypto.getRandomBytes(NONCE_BYTES));
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, raw, {
    encoding: Crypto.CryptoEncoding.HEX,
  });
  return { raw, hashed };
}

function isCanceled(e: unknown): boolean {
  return (
    typeof e === "object" && e !== null && (e as { code?: unknown }).code === "ERR_REQUEST_CANCELED"
  );
}

/** success: 세션 저장됨 · cancel: 사용자가 애플 창을 닫음(오류 아님) · error: 그 밖의 실패 */
export async function signInWithApple(client: SupabaseClient): Promise<SignInResult> {
  try {
    const nonce = await createAppleNonce();
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: nonce.hashed,
    });
    // 이름·이메일·user는 읽지 않는다(가입 정보는 C-04·C-05에서 받는다)
    const token = credential.identityToken;
    if (!token) return "error";
    const { error } = await client.auth.signInWithIdToken({
      provider: "apple",
      token,
      nonce: nonce.raw,
    });
    return error ? "error" : "success";
  } catch (e) {
    return isCanceled(e) ? "cancel" : "error";
  }
}

/** iOS에서 기기가 애플 로그인을 지원하면 true. Android·웹은 묻지 않고 false(#163 완료 조건 1) */
export function useAppleSignInAvailable(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    let alive = true;
    AppleAuthentication.isAvailableAsync().then(
      (ok) => {
        if (alive) setAvailable(ok);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);
  return available;
}
