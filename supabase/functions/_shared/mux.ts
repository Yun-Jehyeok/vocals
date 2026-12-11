// Mux 서버 함수 셋(create-video-upload, video-playback, mux-webhook)이 함께 쓰는 것 (이슈 #76, docs/tech-stack.md 3.3
// "Mux 연결 방식", 팀장 결정 2026-12-11 #76).
//
// core.ts처럼 Deno 전역·npm:·jsr: 가져오기를 쓰지 않는다. 암호 처리는 Deno와 Node 22에 모두 있는 WebCrypto(globalThis.crypto)만 쓴다.
// 비밀값은 인자로만 받고 로그에 남기지 않는다.

export interface VideoSql {
  query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

/** 서버 권한(RLS를 거치지 않는) Postgres 연결. transaction(fn)은 fn이 던지면 전부 되돌린다 */
export interface VideoDb extends VideoSql {
  transaction<T>(fn: (tx: VideoSql) => Promise<T>): Promise<T>;
}

export const MUX_ENV_NAMES = [
  "MUX_TOKEN_ID",
  "MUX_TOKEN_SECRET",
  "MUX_SIGNING_KEY_ID",
  "MUX_SIGNING_PRIVATE_KEY",
  "MUX_WEBHOOK_SECRET",
] as const;
export type MuxEnvName = (typeof MUX_ENV_NAMES)[number];

/** 진입점은 Deno.env.get 값을 넘긴다. 없거나 빈 글자면 설정되지 않은 것이다 */
export type MuxEnv = Partial<Record<MuxEnvName, string | undefined>>;

/** 진입점은 globalThis.fetch를 넘긴다. 테스트만 대역을 넘긴다 */
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export const MUX_API = "https://api.mux.com";

/** Mux API 한 번의 응답을 기다리는 시간. 넘으면 upstream_failed로 끝내고 DB 트랜잭션을 오래 잡지 않는다 */
export const MUX_TIMEOUT_MS = 10_000;

/** 모든 이름의 값이 있으면 그 값들, 하나라도 없거나 비었으면 null */
export function requireEnv<N extends MuxEnvName>(
  env: MuxEnv,
  names: readonly N[],
): Record<N, string> | null {
  const out = {} as Record<N, string>;
  for (const name of names) {
    const value = env[name];
    if (typeof value !== "string" || value.trim() === "") return null;
    out[name] = value.trim();
  }
  return out;
}

/** Mux API Basic 인증 헤더 값 (MUX_TOKEN_ID:MUX_TOKEN_SECRET) */
export function muxBasicAuth(tokenId: string, tokenSecret: string): string {
  return `Basic ${base64FromBytes(new TextEncoder().encode(`${tokenId}:${tokenSecret}`))}`;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
export const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

// ---------------------------------------------------------------------------
// base64·DER
// ---------------------------------------------------------------------------

export function base64FromBytes(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function base64UrlFromBytes(bytes: Uint8Array): string {
  return base64FromBytes(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function bytesFromBase64(text: string): Uint8Array {
  const binary = atob(text.replace(/\s+/g, ""));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function derLength(length: number): number[] {
  if (length < 0x80) return [length];
  const bytes: number[] = [];
  for (let n = length; n > 0; n >>= 8) bytes.unshift(n & 0xff);
  return [0x80 | bytes.length, ...bytes];
}

function der(tag: number, content: Uint8Array): Uint8Array {
  const head = [tag, ...derLength(content.length)];
  const out = new Uint8Array(head.length + content.length);
  out.set(head, 0);
  out.set(content, head.length);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** PKCS#1 RSAPrivateKey(DER)를 PKCS#8 PrivateKeyInfo(DER)로 감싼다. WebCrypto importKey는 PKCS#8만 받는다 */
function pkcs8FromPkcs1(pkcs1: Uint8Array): Uint8Array {
  const version = new Uint8Array([0x02, 0x01, 0x00]);
  // SEQUENCE { OID 1.2.840.113549.1.1.1 rsaEncryption, NULL }
  const algorithm = new Uint8Array([
    0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
  ]);
  return der(0x30, concat(version, algorithm, der(0x04, pkcs1)));
}

/**
 * MUX_SIGNING_PRIVATE_KEY → PKCS#8 DER.
 * Mux가 주는 값은 PEM을 base64로 한 번 더 감싼 글자다. PEM 그대로 넣었어도 받는다.
 * PKCS#1(BEGIN RSA PRIVATE KEY)과 PKCS#8(BEGIN PRIVATE KEY) 모두 받는다.
 */
export function signingKeyPkcs8(value: string): Uint8Array {
  const trimmed = value.trim();
  const pem = trimmed.includes("-----BEGIN")
    ? trimmed
    : new TextDecoder().decode(bytesFromBase64(trimmed));
  const match = pem.match(/-----BEGIN ((?:RSA )?PRIVATE KEY)-----([\s\S]+?)-----END \1-----/);
  if (!match) throw new Error("MUX_SIGNING_PRIVATE_KEY is not a PEM private key");
  const body = bytesFromBase64(match[2] as string);
  return match[1] === "RSA PRIVATE KEY" ? pkcs8FromPkcs1(body) : body;
}

// ---------------------------------------------------------------------------
// 서명
// ---------------------------------------------------------------------------

/** RS256 JWT (헤더 kid 포함) */
export async function signRs256Jwt(
  pkcs8: Uint8Array,
  kid: string,
  claims: Record<string, unknown>,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8 as BufferSource,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const enc = new TextEncoder();
  const head = base64UrlFromBytes(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT", kid })));
  const body = base64UrlFromBytes(enc.encode(JSON.stringify(claims)));
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    enc.encode(`${head}.${body}`),
  );
  return `${head}.${body}.${base64UrlFromBytes(new Uint8Array(signature))}`;
}

/** HMAC-SHA256(secret, message)의 16진수 */
export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
  return Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** 길이와 관계없이 끝까지 비교한다(시간으로 값이 드러나지 않게) */
export function constantTimeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
