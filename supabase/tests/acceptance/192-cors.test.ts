// 인수 테스트: 이슈 #192 웹 앱 1 — 브라우저에서 서버 함수 호출(CORS)
//   완료 조건 6(OPTIONS·허용 출처·헤더) · 7(POST 응답 성공·4xx·5xx의 CORS 헤더) · 8(웹 가입이 complete-signup으로 끝난다, 서버 쪽)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #192 조사·완료 조건, 팀장 결정 T2(함수 비밀값의 허용 목록만, 테스트 프로젝트는 http://localhost:8081 포함, `*` 금지),
//   docs/tech-stack.md 3.13(문서 PR #196 초안) "서버 함수 호출 — OPTIONS 응답 + 허용 출처", PRD NFR-01, AUTH-01
// 계약(허용 목록 비밀값의 모양, Vary, 대상·제외 함수)은 192-fixture.ts 머리말에 있다.
//
// 판정 방법: 진입점(index.ts)을 그대로 불러 처리 함수에 Request를 넣는다(192-fixture.ts loadFunction).
//   - 5xx: 로그인한 사람(Auth 대역 200)으로 부르고 DB 대역이 연결 오류를 낸다.
//   - 성공(200): complete-signup을 PGlite(#79 준비 데이터) 위에서 가입 중 사용자로 부른다.
//   - 개발 전에는 OPTIONS에 405·CORS 헤더 없음이라 허용 출처 테스트가 실패한다. 정상이다.
//     "허용 밖에는 ACAO 없음"·"서버끼리 함수"는 개발 전에도 통과한다(회귀 방지).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { U79, createBundle79Db } from "./79-fixture.ts";
import {
  ALLOWED,
  CALLER_ID,
  DENIED,
  INVOKE_HEADERS,
  LOCAL_ORIGIN,
  SERVER_FUNCTIONS,
  USER_FUNCTIONS,
  VALID_TOKEN,
  WEB_ORIGIN,
  listOf,
  loadFunction,
  post,
  preflight,
  readme,
  setDb,
} from "./192-fixture.ts";

vi.mock("npm:postgres@3.4.7", async () => (await import("./192-fixture.ts")).fakePostgres());

const LIST = `${WEB_ORIGIN}, ${LOCAL_ORIGIN}`;
const realFetch = globalThis.fetch;
const g = globalThis as unknown as Record<string, unknown>;

afterEach(() => {
  setDb(null);
  globalThis.fetch = realFetch;
  delete g.Deno;
  vi.restoreAllMocks();
});

function expectAllowed(res: Response, origin: string) {
  expect(res.headers.get("Access-Control-Allow-Origin")).toBe(origin);
  expect(listOf(res.headers.get("Vary"))).toContain("origin");
}
function expectNoAcao(res: Response) {
  expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
}
/** 처리 함수가 예외로 끝나면 Deno는 CORS 없는 500을 준다 → 실패로 본다 */
async function call(handler: (r: Request) => Response | Promise<Response>, req: Request) {
  const res = await handler(req);
  expect(res).toBeInstanceOf(Response);
  return res;
}

describe.each(USER_FUNCTIONS)("#192 %s — 브라우저 호출 CORS (NFR-01, T2)", (name) => {
  it.each(ALLOWED)(
    `NFR-01 ${name}: 허용 출처 %s의 OPTIONS → 2xx, 그 출처 ACAO, Vary Origin, 허용 헤더 4개·POST. DB·Auth를 부르지 않는다`,
    async (origin) => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const fn = await loadFunction(name, LIST);
      const before = fn.queries();
      const res = await call(fn.handler, preflight(name, origin));
      expect(res.status).toBeGreaterThanOrEqual(200);
      expect(res.status).toBeLessThan(300);
      expectAllowed(res, origin);
      const allowHeaders = listOf(res.headers.get("Access-Control-Allow-Headers"));
      for (const h of INVOKE_HEADERS) expect(allowHeaders).toContain(h);
      expect(listOf(res.headers.get("Access-Control-Allow-Methods"))).toContain("post");
      expect(fn.fetched).toEqual([]);
      expect(fn.queries()).toBe(before);
    },
  );

  it(`NFR-01 ${name}: 허용 목록 밖 출처·Origin 없음의 OPTIONS에는 ACAO가 없다(\`*\`도 없다)`, async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fn = await loadFunction(name, LIST);
    for (const origin of [...DENIED, null]) {
      const res = await call(fn.handler, preflight(name, origin));
      expectNoAcao(res);
    }
  });

  it(`NFR-01 ${name}: POST 4xx(로그인 안 함)에도 허용 출처의 ACAO·Vary가 붙는다`, async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fn = await loadFunction(name, LIST);
    for (const origin of ALLOWED) {
      const res = await call(fn.handler, post(name, origin, { token: null }));
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
      expectAllowed(res, origin);
    }
  });

  it(`NFR-01 ${name}: POST 오류 응답(로그인함, DB 오류·입력 오류)에도 허용 출처의 ACAO·Vary가 붙는다`, async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fn = await loadFunction(name, LIST);
    const res = await call(fn.handler, post(name, WEB_ORIGIN, { token: VALID_TOKEN, body: {} }));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expectAllowed(res, WEB_ORIGIN);
  });

  it(`NFR-01 ${name}: POST에서 허용 목록 밖 출처에는 ACAO가 없다`, async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fn = await loadFunction(name, LIST);
    for (const origin of DENIED) {
      const res = await call(fn.handler, post(name, origin, { token: null }));
      expectNoAcao(res);
    }
  });

  it(`NFR-01 ${name}: 허용 목록 비밀값이 없거나 비면 어떤 출처에도 ACAO가 없다(\`*\`로 열지 않는다)`, async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const value of [undefined, "", "  ,  "]) {
      const fn = await loadFunction(name, value);
      for (const origin of ALLOWED) {
        expectNoAcao(await call(fn.handler, preflight(name, origin)));
        expectNoAcao(await call(fn.handler, post(name, origin, { token: null })));
      }
    }
  });

  it(`NFR-01 ${name}: 허용 목록에 \`*\`가 있어도 \`*\`를 보내지 않고 목록 밖 출처를 열지 않는다(T2)`, async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fn = await loadFunction(name, `*, ${WEB_ORIGIN}`);
    for (const origin of DENIED) {
      const res = await call(fn.handler, preflight(name, origin));
      expectNoAcao(res);
    }
    const ok = await call(fn.handler, preflight(name, WEB_ORIGIN));
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe(WEB_ORIGIN);
  });
});

describe("#192 CORS 5xx — 진입점의 내부 오류 응답에도 CORS (NFR-01)", () => {
  it("NFR-01 complete-signup: 로그인한 사람의 올바른 가입 요청이 DB 오류로 500이어도 허용 출처의 ACAO·Vary가 붙는다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fn = await loadFunction("complete-signup", LIST);
    const res = await call(
      fn.handler,
      post("complete-signup", WEB_ORIGIN, {
        token: VALID_TOKEN,
        body: { role: "student", nickname: "웹학생" },
      }),
    );
    expect(res.status).toBeGreaterThanOrEqual(500);
    expectAllowed(res, WEB_ORIGIN);
  });
});

describe("#192 웹 가입 — complete-signup 성공 응답의 CORS (AUTH-01, 완료 조건 8 서버 쪽)", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await createBundle79Db();
  });
  afterAll(async () => {
    await db?.close();
  });

  it("AUTH-01 웹 출처에서 가입 중 사용자가 complete-signup을 부르면 200 { ok: true }, 허용 출처 ACAO, users 행이 생긴다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fn = await loadFunction("complete-signup", LIST);
    // 대역 Auth는 CALLER_ID를 돌려준다. #79 준비 데이터의 가입 중 사용자(auth만 있음)를 그 id로 쓴다.
    expect(CALLER_ID).not.toBe(U79.NEW);
    await db.exec(`
      insert into auth.users (id, email) values ('${CALLER_ID}', 'qa192@example.test')
      on conflict (id) do nothing;`);
    setDb(db);
    const res = await call(
      fn.handler,
      post("complete-signup", WEB_ORIGIN, {
        token: VALID_TOKEN,
        body: { role: "student", nickname: "웹학생" },
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expectAllowed(res, WEB_ORIGIN);
    const rows = await db.query<{ role: string; nickname: string }>(
      "select role, nickname from public.users where id = $1",
      [CALLER_ID],
    );
    expect(rows.rows).toEqual([{ role: "student", nickname: "웹학생" }]);
  });
});

describe("#192 서버끼리 부르는 함수 — CORS를 붙이지 않는다 (NFR-01, T2)", () => {
  it.each(SERVER_FUNCTIONS)("NFR-01 %s: 허용 출처의 OPTIONS·POST에도 ACAO가 없다", async (name) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fn = await loadFunction(name, LIST);
    expectNoAcao(await call(fn.handler, preflight(name, WEB_ORIGIN)));
    expectNoAcao(await call(fn.handler, post(name, WEB_ORIGIN, { token: null })));
  });
});

describe("#192 허용 목록 비밀값 이름 — supabase/README.md에 적는다 (NFR-01, 이슈 데이터 변경)", () => {
  it("NFR-01 사용자가 부르는 함수가 읽는 허용 출처 비밀값(이름에 ORIGIN)이 하나이고, 그 이름이 supabase/README.md에 있다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const names = new Set<string>();
    for (const name of USER_FUNCTIONS) {
      const fn = await loadFunction(name, LIST);
      await call(fn.handler, preflight(name, WEB_ORIGIN));
      for (const key of fn.envAsked) if (/origin/i.test(key)) names.add(key);
    }
    expect([...names]).toHaveLength(1);
    const [key] = [...names];
    expect(readme()).toContain(key);
  });
});
