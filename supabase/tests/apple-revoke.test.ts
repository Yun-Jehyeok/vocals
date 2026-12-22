// 애플 토큰 취소(_shared/apple.ts) 단위 테스트 — 이슈 #169 완료 조건 15, docs/tech-stack.md 3.12 (AUTH-07)
import { describe, expect, it } from "vitest";
import {
  APPLE_CLIENT_ID,
  APPLE_REVOKE_URL,
  APPLE_TOKEN_URL,
  appleConfigFrom,
  createAppleClientSecret,
  createAppleRevoker,
} from "../functions/_shared/apple.ts";
import type { AppleConfig } from "../functions/_shared/apple.ts";

const CODE = "test-apple-authorization-code";
const REFRESH = "test-apple-refresh-token";
const NOW = new Date("2026-12-22T06:00:00Z");

async function keyPair() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const b64 = Buffer.from(der).toString("base64");
  const pem = `-----BEGIN PRIVATE KEY-----\n${b64.match(/.{1,64}/g)?.join("\n")}\n-----END PRIVATE KEY-----`;
  return { pem, publicKey: pair.publicKey };
}

const fromB64url = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

type Call = { url: string; body: URLSearchParams };
function fakeFetch(responses: Response[]) {
  const calls: Call[] = [];
  const fn = async (url: string, init: { body: string }) => {
    calls.push({ url, body: new URLSearchParams(init.body) });
    const res = responses.shift();
    if (!res) throw new Error("no response");
    return res;
  };
  return { fn, calls };
}
const jsonRes = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function config(): Promise<{ config: AppleConfig; publicKey: CryptoKey }> {
  const { pem, publicKey } = await keyPair();
  return {
    config: {
      teamId: "TEAM123456",
      keyId: "KEY1234567",
      privateKeyPem: pem,
      clientId: APPLE_CLIENT_ID,
    },
    publicKey,
  };
}

describe("appleConfigFrom (AUTH-07, #169 T2)", () => {
  it("AUTH-07: 비밀값이 하나라도 없으면 null(취소를 건너뛴다)", () => {
    expect(appleConfigFrom({})).toBeNull();
    expect(appleConfigFrom({ APPLE_TEAM_ID: "T", APPLE_KEY_ID: "K" })).toBeNull();
    expect(
      appleConfigFrom({ APPLE_TEAM_ID: "T", APPLE_KEY_ID: " ", APPLE_PRIVATE_KEY: "P" }),
    ).toBeNull();
  });

  it("AUTH-07: 셋이 모두 있으면 client_id com.bbak.vocals, \\n 글자는 줄바꿈으로 바꾼다", () => {
    const c = appleConfigFrom({
      APPLE_TEAM_ID: "T",
      APPLE_KEY_ID: "K",
      APPLE_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nAAAA\\n-----END PRIVATE KEY-----",
    });
    expect(c).toEqual({
      teamId: "T",
      keyId: "K",
      privateKeyPem: "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----",
      clientId: "com.bbak.vocals",
    });
  });
});

describe("createAppleClientSecret (AUTH-07, tech-stack 3.12)", () => {
  it("AUTH-07: ES256 JWT(kid·iss·aud·sub·짧은 exp)이고 공개 키로 검증된다", async () => {
    const { config: c, publicKey } = await config();
    const jwt = await createAppleClientSecret(c, NOW);
    const [h, p, s] = jwt.split(".") as [string, string, string];
    expect(JSON.parse(fromB64url(h).toString())).toEqual({ alg: "ES256", kid: "KEY1234567" });
    const iat = Math.floor(NOW.getTime() / 1000);
    expect(JSON.parse(fromB64url(p).toString())).toEqual({
      iss: "TEAM123456",
      iat,
      exp: iat + 300,
      aud: "https://appleid.apple.com",
      sub: "com.bbak.vocals",
    });
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      publicKey,
      fromB64url(s),
      new TextEncoder().encode(`${h}.${p}`),
    );
    expect(ok).toBe(true);
  });

  it("AUTH-07: 키가 틀리면 키 내용 없이 실패한다", async () => {
    const bad = {
      teamId: "T",
      keyId: "K",
      privateKeyPem: "not-a-key-secret",
      clientId: APPLE_CLIENT_ID,
    };
    await expect(createAppleClientSecret(bad, NOW)).rejects.toThrow("apple private key is invalid");
    await expect(createAppleClientSecret(bad, NOW)).rejects.not.toThrow(/not-a-key-secret/);
  });
});

describe("createAppleRevoker (AUTH-07, #169 완료 조건 15)", () => {
  it("AUTH-07: 코드를 교환한 refresh token을 바로 취소한다", async () => {
    const { config: c } = await config();
    const f = fakeFetch([
      jsonRes(200, { access_token: "a", refresh_token: REFRESH, id_token: "i" }),
      new Response(null, { status: 200 }),
    ]);
    await createAppleRevoker(c, f.fn, () => NOW).revoke(CODE);
    expect(f.calls.map((x) => x.url)).toEqual([APPLE_TOKEN_URL, APPLE_REVOKE_URL]);
    const [token, revoke] = f.calls as [Call, Call];
    expect(token.body.get("client_id")).toBe(APPLE_CLIENT_ID);
    expect(token.body.get("code")).toBe(CODE);
    expect(token.body.get("grant_type")).toBe("authorization_code");
    expect(token.body.get("client_secret")?.split(".")).toHaveLength(3);
    expect(revoke.body.get("token")).toBe(REFRESH);
    expect(revoke.body.get("token_type_hint")).toBe("refresh_token");
    expect(revoke.body.get("client_id")).toBe(APPLE_CLIENT_ID);
  });

  it("AUTH-07: 교환이 실패하면 상태와 애플 오류 코드만 담아 던지고 취소를 부르지 않는다", async () => {
    const { config: c } = await config();
    const f = fakeFetch([jsonRes(400, { error: "invalid_grant" })]);
    const err = await createAppleRevoker(c, f.fn, () => NOW)
      .revoke(CODE)
      .catch((e: unknown) => e as Error);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe("apple token exchange failed: 400 invalid_grant");
    expect((err as Error).message).not.toContain(CODE);
    expect(f.calls).toHaveLength(1);
  });

  it("AUTH-07: 취소가 실패하면 토큰 없이 던진다", async () => {
    const { config: c } = await config();
    const f = fakeFetch([
      jsonRes(200, { refresh_token: REFRESH }),
      jsonRes(400, { error: "invalid_client" }),
    ]);
    const err = await createAppleRevoker(c, f.fn, () => NOW)
      .revoke(CODE)
      .catch((e: unknown) => e as Error);
    expect((err as Error).message).toBe("apple revoke failed: 400 invalid_client");
    expect((err as Error).message).not.toContain(REFRESH);
  });
});
