// 애플 로그인 흐름(#163 AUTH-01): nonce 해시는 Apple에, 원래 값은 Supabase에, 창 닫기는 cancel.
import { createHash, randomBytes as mockRandomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import * as AppleAuthentication from "expo-apple-authentication";
import { createAppleNonce, signInWithApple } from "./apple";

jest.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  CryptoEncoding: { HEX: "hex", BASE64: "base64" },
  getRandomBytes: (n: number) => new Uint8Array(mockRandomBytes(n)),
  digestStringAsync: async (_a: string, data: string) => mockSha256(data),
}));
jest.mock("expo-apple-authentication", () => ({
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
  signInAsync: jest.fn(),
  isAvailableAsync: jest.fn(async () => false),
}));

const signInAsync = AppleAuthentication.signInAsync as jest.Mock;
function mockSha256(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}
const sha256 = mockSha256;

function clientWith(result: { error: unknown } | Error) {
  const signInWithIdToken = jest.fn(async () => {
    if (result instanceof Error) throw result;
    return { data: {}, error: result.error };
  });
  return {
    client: { auth: { signInWithIdToken } } as unknown as SupabaseClient,
    signInWithIdToken,
  };
}

beforeEach(() => signInAsync.mockReset());

describe("애플 로그인 nonce (#163 AUTH-01)", () => {
  it("AUTH-01 원래 값은 16진수 64자, 해시는 그 SHA-256(16진수 소문자)이고 부를 때마다 다르다", async () => {
    const a = await createAppleNonce();
    const b = await createAppleNonce();
    expect(a.raw).toMatch(/^[0-9a-f]{64}$/);
    expect(a.hashed).toBe(sha256(a.raw));
    expect(a.raw).not.toBe(b.raw);
  });
});

describe("signInWithApple (#163 AUTH-01)", () => {
  it("AUTH-01 범위 EMAIL만·해시 nonce로 애플 창을 열고, identityToken과 원래 nonce로 Supabase에 로그인한다", async () => {
    signInAsync.mockImplementation(async (o: { nonce: string }) => ({
      identityToken: `token-${o.nonce}`,
    }));
    const { client, signInWithIdToken } = clientWith({ error: null });
    await expect(signInWithApple(client)).resolves.toBe("success");
    const req = signInAsync.mock.calls[0][0] as { requestedScopes: number[]; nonce: string };
    expect(req.requestedScopes).toEqual([1]);
    const call = signInWithIdToken.mock.calls[0] as unknown as [
      { provider: string; token: string; nonce: string },
    ];
    expect(call[0].provider).toBe("apple");
    expect(call[0].token).toBe(`token-${req.nonce}`);
    expect(sha256(call[0].nonce)).toBe(req.nonce);
  });

  it("AUTH-01 창을 닫으면(ERR_REQUEST_CANCELED) cancel이고 Supabase를 부르지 않는다", async () => {
    signInAsync.mockRejectedValue(
      Object.assign(new Error("canceled"), { code: "ERR_REQUEST_CANCELED" }),
    );
    const { client, signInWithIdToken } = clientWith({ error: null });
    await expect(signInWithApple(client)).resolves.toBe("cancel");
    expect(signInWithIdToken).not.toHaveBeenCalled();
  });

  it.each([
    ["identityToken 없음", { identityToken: null }, { error: null }],
    ["Supabase 오류", { identityToken: "t" }, { error: { message: "x" } }],
    ["Supabase 예외", { identityToken: "t" }, new Error("x")],
  ] as const)("AUTH-01 %s → error", async (_n, credential, result) => {
    signInAsync.mockResolvedValue(credential);
    const { client } = clientWith(result);
    await expect(signInWithApple(client)).resolves.toBe("error");
  });

  it("AUTH-01 취소가 아닌 애플 오류 → error", async () => {
    signInAsync.mockRejectedValue(
      Object.assign(new Error("failed"), { code: "ERR_REQUEST_FAILED" }),
    );
    const { client } = clientWith({ error: null });
    await expect(signInWithApple(client)).resolves.toBe("error");
  });
});
