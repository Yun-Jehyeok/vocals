// 브라우저(웹 앱)에서 부르는 서버 함수의 CORS (이슈 #192, tech-stack 3.13, NFR-01, 팀장 결정 T2).
//
// - 허용 출처는 Edge Function 비밀값 CORS_ALLOWED_ORIGINS 하나에서 읽는다. 쉼표로 나눈 출처 목록이고 항목 앞뒤 공백은 지운다.
//   예: `https://<웹 주소>,http://localhost:8081`(로컬 웹 개발 서버는 테스트 프로젝트에만).
// - 요청 Origin이 목록의 한 항목과 글자 그대로 같을 때만 그 Origin을 Access-Control-Allow-Origin으로 돌려준다.
//   비슷한 주소·다른 포트·"null"·Origin 없음은 열지 않는다. `*`는 목록에 있어도 쓰지 않는다(누구에게나 열지 않는다).
//   비밀값이 없거나 비면 아무 출처에도 열지 않는다(앱은 브라우저가 아니라 CORS와 관계없이 그대로 동작한다).
// - 응답이 출처마다 달라지므로 Vary: Origin을 붙인다(캐시가 섞이지 않게).
// - 사전 요청(OPTIONS)은 처리 함수에 넘기지 않고 여기서 204로 끝낸다. DB·Auth를 부르지 않는다.
// - 성공·4xx·5xx 모든 응답에 같은 헤더를 붙인다. 처리 함수가 예외로 끝나도 CORS가 붙은 500을 돌려준다.
// 서버끼리 부르는 함수(mux-webhook·scheduled-pushes·purge-expired·send-pending-pushes)에는 쓰지 않는다.
// 비밀값은 요청마다 읽는다(대시보드 Secrets에 넣으면 다시 배포하지 않아도 된다).

/** 허용 출처 목록 비밀값 이름(supabase/README.md "웹 앱 CORS (#192)") */
export const CORS_ALLOWED_ORIGINS_ENV = "CORS_ALLOWED_ORIGINS";

/** supabase-js functions.invoke가 보내는 헤더 */
const ALLOW_HEADERS = "authorization, apikey, content-type, x-client-info";
const ALLOW_METHODS = "POST, OPTIONS";
/** 사전 요청 결과를 브라우저가 기억하는 시간(초) */
const MAX_AGE = "86400";

/** 비밀값을 출처 목록으로. 빈 항목과 `*`는 버린다 */
export function parseAllowedOrigins(value: string | undefined | null): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "*");
}

/** 요청 Origin이 목록에 글자 그대로 있으면 그 Origin, 아니면 null */
export function allowedOrigin(origin: string | null, allowList: readonly string[]): string | null {
  if (!origin) return null;
  return allowList.includes(origin) ? origin : null;
}

function appendVary(headers: Headers) {
  const current = headers.get("Vary");
  if (!current) {
    headers.set("Vary", "Origin");
    return;
  }
  const parts = current.split(",").map((s) => s.trim().toLowerCase());
  if (!parts.includes("origin") && !parts.includes("*")) headers.set("Vary", `${current}, Origin`);
}

/** 응답에 CORS 헤더를 붙인 새 응답(허용 밖이면 Vary만) */
export function withCorsHeaders(res: Response, origin: string | null): Response {
  const headers = new Headers(res.headers);
  appendVary(headers);
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
  } else {
    headers.delete("Access-Control-Allow-Origin");
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function preflight(origin: string | null): Response {
  const headers = new Headers({ Vary: "Origin" });
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", ALLOW_HEADERS);
    headers.set("Access-Control-Allow-Methods", ALLOW_METHODS);
    headers.set("Access-Control-Max-Age", MAX_AGE);
  }
  return new Response(null, { status: 204, headers });
}

type Handler = (req: Request) => Response | Promise<Response>;

/**
 * 사용자가 부르는 함수의 처리 함수를 CORS로 감싼다.
 * readAllowList: 허용 목록 비밀값 읽기(진입점에서 `() => Deno.env.get(CORS_ALLOWED_ORIGINS_ENV)`)
 */
export function withCors(readAllowList: () => string | undefined, handler: Handler): Handler {
  return async (req) => {
    const origin = allowedOrigin(req.headers.get("Origin"), parseAllowedOrigins(readAllowList()));
    if (req.method === "OPTIONS") return preflight(origin);
    let res: Response;
    try {
      res = await handler(req);
    } catch (error) {
      // 처리 함수는 스스로 500을 만들지만, 놓친 예외도 CORS가 붙은 500으로 끝낸다(내용은 남기지 않는다)
      const name = error instanceof Error ? error.name : "unknown";
      console.error("cors handler failed", { name });
      res = new Response(JSON.stringify({ ok: false, error: "internal" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
    return withCorsHeaders(res, origin);
  };
}
