// 앱 설정 값(docs/tech-stack.md 3.12). 공개 값(Supabase 두 개 + 문의처 이메일 #79 + EAS 프로젝트 ID #85 + 테스트 전용 로그인 켜기 #124
// + 이용약관·개인정보 처리방침 주소 #182)만 읽는다. 없으면 대체 값 없이 null(CLAUDE.md: mock 금지).
// Expo는 `process.env.EXPO_PUBLIC_…`를 점 표기로 직접 쓴 곳만 빌드 때 값으로 바꾸므로 구조 분해하지 않는다.

import { normalizeWebBase } from "@vocals/shared";

export interface SupabaseConfig {
  url: string;
  publishableKey: string;
}

/** 두 값이 모두 있으면 설정, 하나라도 없거나 빈 문자열이면 null */
export function readSupabaseConfig(): SupabaseConfig | null {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !publishableKey) return null;
  return { url, publishableKey };
}

/** 문의처 이메일(T-02 거절, 팀장 결정 2026-12-10 (5)). 없으면 null(화면에 메일 버튼을 그리지 않는다) */
export function readSupportEmail(): string | null {
  const email = process.env.EXPO_PUBLIC_SUPPORT_EMAIL?.trim();
  return email ? email : null;
}

/**
 * 이용약관 주소(#182 NFR-02, PM P1 A). C-07 줄·C-02 약관 낱말이 이 주소를 연다. 없거나 공백만이면 null(C-07에 줄 없음,
 * C-02는 "준비 중" 안내). 읽을 때마다 env를 본다(구조 분해하지 않는다).
 */
export function readTermsUrl(): string | null {
  const url = process.env.EXPO_PUBLIC_TERMS_URL?.trim();
  return url ? url : null;
}

/** 개인정보 처리방침 주소(#182 NFR-02, PM P1 A). readTermsUrl과 같다 */
export function readPrivacyUrl(): string | null {
  const url = process.env.EXPO_PUBLIC_PRIVACY_URL?.trim();
  return url ? url : null;
}

/**
 * EAS 프로젝트 ID(푸시 토큰 받기, #85 NOTI-01, tech-stack 3.6·3.12). 공개 값이다. 없으면 null(토큰을 받지 않는다).
 * 읽을 때마다 env를 본다(구조 분해하지 않는다).
 */
export function readEasProjectId(): string | null {
  const id = process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim();
  return id ? id : null;
}

/**
 * C-02 테스트 전용 이메일 로그인(#124, AUTH-01은 그대로). 개발 모드(__DEV__)이고 값이 앞뒤 공백을 지우고 정확히
 * "true"일 때만 켠다. 출시·미리보기 빌드는 __DEV__ = false라 값이 있어도 꺼진다. 이메일·비밀번호는 설정 값으로 두지 않는다.
 */
export function readDevEmailLogin(): boolean {
  if (!__DEV__) return false;
  return process.env.EXPO_PUBLIC_DEV_EMAIL_LOGIN?.trim() === "true";
}

/** 앱 scheme과 로그인 뒤 돌아오는 경로(결정 5: vocals://auth/callback) */
export const APP_SCHEME = "vocals";
export const AUTH_CALLBACK_PATH = "auth/callback";

/**
 * 웹 주소(#193 팀장 결정 T7, TRN-02, 예 `https://vocals.example`). T-05 트레이너 링크 `<웹 주소>/t/<link_slug>`와 S-05 붙여 넣기에
 * 쓴다. 앞뒤 공백·끝 `/`는 지운다. 없으면 null(값은 PM이 #195 뒤 넣는다). 읽을 때마다 env를 본다(구조 분해하지 않는다).
 */
export function readWebUrl(): string | null {
  return normalizeWebBase(process.env.EXPO_PUBLIC_WEB_URL);
}
