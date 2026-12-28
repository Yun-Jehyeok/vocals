// 웹 앱 CORS(_shared/cors.ts) 단위 테스트 — 이슈 #192, docs/tech-stack.md 3.13, 팀장 결정 T2 (NFR-01)
// 진입점 전체의 판정은 tests/acceptance/192-cors.test.ts(QA)가 한다. 여기서는 목록 해석·출처 비교·헤더 합치기를 본다.
import { describe, expect, it, vi } from "vitest";
import {
  CORS_ALLOWED_ORIGINS_ENV,
  allowedOrigin,
  parseAllowedOrigins,
  withCors,
  withCorsHeaders,
} from "../functions/_shared/cors.ts";

const WEB = "https://vocals-web.example";
const LOCAL = "http://localhost:8081";

function req(method: string, origin: string | null): Request {
  const headers = new Headers();
  if (origin !== null) headers.set("Origin", origin);
  return new Request("https://ref.supabase.co/functions/v1/x", { method, headers });
}

describe("CORS 허용 목록 해석 (NFR-01, T2)", () => {
  it("NFR-01 비밀값 이름에 ORIGIN이 들어간다", () => {
    expect(CORS_ALLOWED_ORIGINS_ENV).toMatch(/ORIGIN/);
  });

  it("NFR-01 쉼표로 나누고 앞뒤 공백·빈 항목·`*`를 버린다", () => {
    expect(parseAllowedOrigins(` ${WEB} ,, ${LOCAL},*, `)).toEqual([WEB, LOCAL]);
    expect(parseAllowedOrigins(undefined)).toEqual([]);
    expect(parseAllowedOrigins("  ,  ")).toEqual([]);
  });

  it("NFR-01 Origin이 목록의 항목과 글자 그대로 같을 때만 그 Origin", () => {
    const list = [WEB, LOCAL];
    expect(allowedOrigin(WEB, list)).toBe(WEB);
    expect(allowedOrigin(LOCAL, list)).toBe(LOCAL);
    for (const other of [
      `${WEB}/`,
      `${WEB}:8443`,
      "http://vocals-web.example",
      `${WEB}.evil.test`,
      "http://localhost:8082",
      "null",
      "",
      null,
    ])
      expect(allowedOrigin(other, list)).toBeNull();
  });
});

describe("CORS 응답 헤더 (NFR-01)", () => {
  it("NFR-01 허용 출처면 ACAO와 Vary: Origin, 상태·본문·원래 헤더는 그대로", async () => {
    const res = withCorsHeaders(
      new Response('{"ok":false}', {
        status: 409,
        headers: { "Content-Type": "application/json", Vary: "Accept-Encoding" },
      }),
      WEB,
    );
    expect(res.status).toBe(409);
    expect(await res.text()).toBe('{"ok":false}');
    expect(res.headers.get("Content-Type")).toBe("application/json");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(WEB);
    expect(res.headers.get("Vary")).toBe("Accept-Encoding, Origin");
  });

  it("NFR-01 허용 밖이면 ACAO를 붙이지 않고(원래 있던 것도 지운다) Vary만", () => {
    const res = withCorsHeaders(
      new Response(null, { status: 401, headers: { "Access-Control-Allow-Origin": "*" } }),
      null,
    );
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(res.headers.get("Vary")).toBe("Origin");
  });

  it("NFR-01 OPTIONS는 처리 함수를 부르지 않고 204. 허용 출처면 허용 헤더·POST, 아니면 CORS 헤더 없음", async () => {
    const handler = vi.fn(async () => new Response("never"));
    const wrapped = withCors(() => `${WEB},${LOCAL}`, handler);
    const ok = await wrapped(req("OPTIONS", LOCAL));
    expect(ok.status).toBe(204);
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe(LOCAL);
    expect(ok.headers.get("Access-Control-Allow-Headers")).toBe(
      "authorization, apikey, content-type, x-client-info",
    );
    expect(ok.headers.get("Access-Control-Allow-Methods")).toContain("POST");
    const denied = await wrapped(req("OPTIONS", "https://evil.example"));
    expect(denied.status).toBe(204);
    expect(denied.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(denied.headers.get("Access-Control-Allow-Headers")).toBeNull();
    expect(handler).not.toHaveBeenCalled();
  });

  it("NFR-01 처리 함수가 예외로 끝나도 허용 출처의 CORS가 붙은 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const wrapped = withCors(
      () => WEB,
      () => {
        throw new Error("boom");
      },
    );
    const res = await wrapped(req("POST", WEB));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false, error: "internal" });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(WEB);
  });

  it("NFR-01 허용 목록은 요청마다 읽는다(비밀값을 넣은 뒤 다시 배포하지 않아도 된다)", async () => {
    const secret: { value?: string } = {};
    const wrapped = withCors(
      () => secret.value,
      async () => new Response("ok"),
    );
    expect((await wrapped(req("POST", WEB))).headers.get("Access-Control-Allow-Origin")).toBeNull();
    secret.value = WEB;
    expect((await wrapped(req("POST", WEB))).headers.get("Access-Control-Allow-Origin")).toBe(WEB);
  });
});
