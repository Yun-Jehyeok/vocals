// 웹 카카오 로그인 돌아오기(#192, tech-stack 3.13, AUTH-01).
// - 돌아올 주소: `${location.origin}/auth/callback`(Supabase Auth Redirect URLs에 이 주소가 있어야 한다).
// - 콜백 화면이 주소의 ?code를 세션으로 한 번만 바꾼다. 같은 페이지에서 화면이 다시 그려져도 다시 교환하지 않는다
//   (같은 코드를 두 번 교환하면 두 번째는 실패한다). ?error…로 돌아오면 교환하지 않는다(오류 내용은 화면에 보이지 않는다).
// 앱 tsconfig에 DOM 타입이 없어 브라우저 전역은 필요한 모양만 적어 읽는다. 네이티브에서는 부르지 않는다.
import type { SupabaseClient } from "@supabase/supabase-js";
import { AUTH_CALLBACK_PATH } from "../config";
import { parseAuthCallback } from "./callback";

type BrowserLocation = { href: string; origin: string };

function browserLocation(): BrowserLocation | null {
  const loc = (globalThis as { location?: Partial<BrowserLocation> }).location;
  return loc && typeof loc.href === "string" && typeof loc.origin === "string"
    ? (loc as BrowserLocation)
    : null;
}

/** 웹에서 로그인 뒤 돌아올 주소. 브라우저가 아니면 null */
export function webAuthRedirectUri(): string | null {
  const loc = browserLocation();
  return loc ? `${loc.origin}/${AUTH_CALLBACK_PATH}` : null;
}

/** 지금 브라우저 주소(콜백 화면이 code·error를 읽는다). 브라우저가 아니면 null */
export function currentWebUrl(): string | null {
  return browserLocation()?.href ?? null;
}

/** 이 페이지에서 이미 시작한 교환(코드별). 같은 코드는 한 번만 교환한다 */
const exchanges = new Map<string, Promise<boolean>>();

/**
 * 콜백 주소를 세션으로 바꾼다. 성공하면 true.
 * 오류로 돌아왔거나 코드가 없으면 교환하지 않고 false. 같은 코드는 처음 결과를 다시 돌려준다.
 */
export function exchangeWebCallback(client: SupabaseClient, url: string): Promise<boolean> {
  const callback = parseAuthCallback(url);
  if (callback.kind !== "code") return Promise.resolve(false);
  const started = exchanges.get(callback.code);
  if (started) return started;
  const next = client.auth
    .exchangeCodeForSession(callback.code)
    .then(({ error }) => !error)
    .catch(() => false);
  exchanges.set(callback.code, next);
  return next;
}
