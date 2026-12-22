// 애플 토큰 취소 (이슈 #169 완료 조건 15, docs/tech-stack.md 3.12, 팀장 결정 2026-12-22 #169 T1·T2, Apple 지침 5.1.1(v))
//
// 탈퇴 때 앱이 기기 애플 확인 창으로 받은 새 authorizationCode를 delete-account가 넘긴다.
// 여기서 그 코드를 https://appleid.apple.com/auth/token 으로 교환해 refresh token을 받고, 바로 /auth/revoke로 취소한다.
// refresh token은 저장하지 않고 돌려주지도 않는다.
// - client_id: com.bbak.vocals(앱 번들 id). client_secret: Team ID·Key ID·.p8 비공개 키로 서버가 만드는 ES256 JWT.
// - 비밀값은 Edge Function 비밀값 APPLE_TEAM_ID·APPLE_KEY_ID·APPLE_PRIVATE_KEY다. 하나라도 없으면 만들지 않는다(null).
// - 던지는 오류 메시지에는 HTTP 상태와 애플 오류 코드(예: invalid_grant)만 넣는다. 코드·토큰·비밀값은 넣지 않는다.
// core.ts처럼 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다. 비밀값과 fetch는 인자로만 받는다.

export const APPLE_CLIENT_ID = "com.bbak.vocals";
export const APPLE_AUDIENCE = "https://appleid.apple.com";
export const APPLE_TOKEN_URL = "https://appleid.apple.com/auth/token";
export const APPLE_REVOKE_URL = "https://appleid.apple.com/auth/revoke";
/** client_secret 유효 시간(초). 한 번 쓰고 버리므로 짧게 둔다 */
const CLIENT_SECRET_TTL_SEC = 300;

/** 진입점은 Deno.env의 값을 넘긴다 */
export interface AppleEnv {
  APPLE_TEAM_ID?: string;
  APPLE_KEY_ID?: string;
  /** .p8 파일 내용(PEM). 줄바꿈을 "\n" 글자로 넣어도 된다 */
  APPLE_PRIVATE_KEY?: string;
}

export interface AppleConfig {
  teamId: string;
  keyId: string;
  privateKeyPem: string;
  clientId: string;
}

export type AppleFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<Response>;

export interface AppleRevoker {
  revoke(authorizationCode: string): Promise<void>;
}

/** 비밀값 셋이 모두 있으면 설정, 하나라도 없으면 null(애플 취소를 건너뛴다) */
export function appleConfigFrom(env: AppleEnv): AppleConfig | null {
  const teamId = env.APPLE_TEAM_ID?.trim() ?? "";
  const keyId = env.APPLE_KEY_ID?.trim() ?? "";
  const privateKeyPem = (env.APPLE_PRIVATE_KEY ?? "").replace(/\\n/g, "\n").trim();
  if (!teamId || !keyId || !privateKeyPem) return null;
  return { teamId, keyId, privateKeyPem, clientId: APPLE_CLIENT_ID };
}

const textEncoder = new TextEncoder();

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const base64urlJson = (value: unknown) => base64url(textEncoder.encode(JSON.stringify(value)));

function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

/** Sign in with Apple client_secret(ES256 JWT). WebCrypto ECDSA 서명은 JWS가 쓰는 r||s 꼴이다 */
export async function createAppleClientSecret(config: AppleConfig, now: Date): Promise<string> {
  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey(
      "pkcs8",
      pemToDer(config.privateKeyPem),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
  } catch {
    // 키 내용은 메시지에 넣지 않는다
    throw new Error("apple private key is invalid");
  }
  const iat = Math.floor(now.getTime() / 1000);
  const signingInput = `${base64urlJson({ alg: "ES256", kid: config.keyId })}.${base64urlJson({
    iss: config.teamId,
    iat,
    exp: iat + CLIENT_SECRET_TTL_SEC,
    aud: APPLE_AUDIENCE,
    sub: config.clientId,
  })}`;
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    textEncoder.encode(signingInput),
  );
  return `${signingInput}.${base64url(new Uint8Array(signature))}`;
}

const form = (values: Record<string, string>) => new URLSearchParams(values).toString();
const FORM_HEADERS = { "Content-Type": "application/x-www-form-urlencoded" };

/** 애플 오류 응답의 error 값(invalid_grant 등). 없으면 null */
async function appleErrorCode(res: Response): Promise<string | null> {
  try {
    const data = (await res.json()) as { error?: unknown };
    return typeof data.error === "string" && /^[a-z_]{1,40}$/.test(data.error) ? data.error : null;
  } catch {
    return null;
  }
}

/** 코드를 교환해 refresh token을 받고 바로 취소한다 */
export function createAppleRevoker(
  config: AppleConfig,
  fetchFn: AppleFetch,
  now: () => Date = () => new Date(),
): AppleRevoker {
  return {
    async revoke(authorizationCode: string) {
      const clientSecret = await createAppleClientSecret(config, now());
      const tokenRes = await fetchFn(APPLE_TOKEN_URL, {
        method: "POST",
        headers: FORM_HEADERS,
        body: form({
          client_id: config.clientId,
          client_secret: clientSecret,
          code: authorizationCode,
          grant_type: "authorization_code",
        }),
      });
      if (!tokenRes.ok) {
        const code = await appleErrorCode(tokenRes);
        throw new Error(`apple token exchange failed: ${tokenRes.status} ${code ?? "unknown"}`);
      }
      const tokens = (await tokenRes.json()) as { refresh_token?: unknown; access_token?: unknown };
      const token =
        typeof tokens.refresh_token === "string" && tokens.refresh_token
          ? { value: tokens.refresh_token, hint: "refresh_token" }
          : typeof tokens.access_token === "string" && tokens.access_token
            ? { value: tokens.access_token, hint: "access_token" }
            : null;
      if (!token) throw new Error("apple token exchange returned no token");

      const revokeRes = await fetchFn(APPLE_REVOKE_URL, {
        method: "POST",
        headers: FORM_HEADERS,
        body: form({
          client_id: config.clientId,
          client_secret: clientSecret,
          token: token.value,
          token_type_hint: token.hint,
        }),
      });
      if (!revokeRes.ok) {
        const code = await appleErrorCode(revokeRes);
        throw new Error(`apple revoke failed: ${revokeRes.status} ${code ?? "unknown"}`);
      }
    },
  };
}
