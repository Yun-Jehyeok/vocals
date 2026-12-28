// 인수 테스트 #192 웹 앱 1 — 서버 함수 CORS 판정 장치. QA가 쓴다. 개발은 고치지 않는다.
//
// 서버 함수 진입점(supabase/functions/<이름>/index.ts, Deno 전용)을 Node(vitest)에서 그대로 불러 Deno.serve에 넘긴
// 처리 함수를 붙잡는다. 진입점이 밖과 만나는 경계만 바꾼다(제품 코드의 mock이 아니다).
//   - Deno 전역: env.get(이름) → 아래 env 표, serve(handler) → handler를 붙잡는다.
//   - npm:postgres@3.4.7 → 테스트 파일의 vi.mock이 이 파일의 fakePostgres로 바꾼다.
//     DB를 주지 않으면(globalThis[DB_KEY] 없음) 모든 쿼리가 오류(5xx 경로). PGlite를 주면 그 위에서 실행(성공 경로).
//   - fetch(전역): Supabase Auth /auth/v1/user만 답한다. Bearer VALID_TOKEN이면 200 { id }, 아니면 401. 그 밖은 503.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(문서에 없는 구체 사항). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// 허용 출처(팀장 결정 T2: 함수 비밀값의 허용 목록만, `*` 금지)
//   - Edge Function 비밀값 하나에서 읽는다. 이름은 개발이 정하되 "ORIGIN"이 들어간다(예: CORS_ALLOWED_ORIGINS).
//     값은 쉼표로 나눈 출처 목록(`https://<웹 주소>,http://localhost:8081`). 항목 앞뒤 공백은 지운다.
//     테스트는 이름에 ORIGIN(대소문자 무시)이 든 env를 물으면 목록을 준다. 그 이름은 supabase/README.md에 적는다.
//   - 요청 Origin이 목록의 한 항목과 글자 그대로 같을 때만 Access-Control-Allow-Origin: <그 Origin>(되돌려 주기).
//     접두·접미가 같은 다른 주소, 포트가 다른 주소, "null", Origin 없음에는 ACAO를 붙이지 않는다.
//   - 비밀값이 없거나 비었으면 어떤 출처에도 ACAO를 붙이지 않는다. 목록에 `*`가 있어도 `*`를 보내지 않는다.
//   - ACAO를 붙일 때 Vary에 Origin을 넣는다(출처마다 응답이 달라 캐시가 섞이지 않게).
// OPTIONS(사전 요청)
//   - 허용 출처면 2xx, Access-Control-Allow-Headers에 authorization, apikey, content-type, x-client-info
//     (supabase-js functions.invoke가 보내는 헤더, 대소문자 무시)가 있고, Access-Control-Allow-Methods에 POST가 있다.
//   - DB·Auth를 부르지 않는다(사전 요청에는 Authorization이 없다).
// POST 응답: 성공(200)·4xx·5xx 모두 허용 출처면 같은 ACAO·Vary를 붙인다. 허용 밖이면 ACAO 없음.
// 대상: 사용자가 부르는 함수 USER_FUNCTIONS(이슈 #192 완료 조건 목록). 서버끼리 부르는 SERVER_FUNCTIONS에는 CORS를 붙이지 않는다
//   (이슈 #192 조사 "CORS가 필요 없다", T2 좁혀 두기).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { SUPABASE_DIR } from "../helpers/db.ts";

export const FUNCTIONS_DIR = join(SUPABASE_DIR, "functions");

/** 이슈 #192 완료 조건의 사용자가 부르는 함수 */
export const USER_FUNCTIONS = [
  "complete-signup",
  "create-video-upload",
  "video-playback",
  "join-trainer-link",
  "open-direct-chat",
  "send-message",
  "manage-session",
  "set-fixed-schedule",
  "check-attendance",
  "delete-account",
  "register-push-token",
  "unregister-push-token",
] as const;

/** 서버끼리 부르는 함수(이슈 #192 조사) */
export const SERVER_FUNCTIONS = [
  "mux-webhook",
  "scheduled-pushes",
  "purge-expired",
  "send-pending-pushes",
] as const;

export const WEB_ORIGIN = "https://vocals-web.qa192.example";
export const LOCAL_ORIGIN = "http://localhost:8081";
export const ALLOWED = [WEB_ORIGIN, LOCAL_ORIGIN] as const;
/** 허용 목록 밖(비슷한 모양 포함) */
export const DENIED = [
  "https://evil.qa192.example",
  "https://vocals-web.qa192.example.evil.test",
  "http://vocals-web.qa192.example",
  "https://vocals-web.qa192.example:8443",
  "http://localhost:8082",
  "http://localhost",
  "null",
] as const;

export const SUPABASE_URL = "https://qa192testref.supabase.co";
export const VALID_TOKEN = "qa192-valid-access-token";
export const CALLER_ID = "00000000-0000-4000-8192-000000000001";

/** supabase-js functions.invoke가 보내는 헤더(이슈 #192 완료 조건) */
export const INVOKE_HEADERS = ["authorization", "apikey", "content-type", "x-client-info"];

export const DB_KEY = "__qa192_db__";

export type Handler = (req: Request) => Response | Promise<Response>;
export type Loaded = {
  handler: Handler;
  /** Deno.env.get으로 물은 이름 */
  envAsked: string[];
  /** fetch로 부른 주소 */
  fetched: string[];
  /** DB 쿼리 수 */
  queries: () => number;
};

let loadSeq = 0;
let queryCount = 0;

/** allowList: 허용 목록 비밀값의 값(undefined면 비밀값 없음) */
export async function loadFunction(name: string, allowList: string | undefined): Promise<Loaded> {
  const envAsked: string[] = [];
  const fetched: string[] = [];
  const env: Record<string, string> = {
    SUPABASE_URL,
    SUPABASE_ANON_KEY: "sb_publishable_qa192",
    SUPABASE_DB_URL: "postgres://qa192:qa192@127.0.0.1:1/qa192",
    SUPABASE_SERVICE_ROLE_KEY: "qa192-service-role-not-real",
  };
  let handler: Handler | null = null;
  const g = globalThis as unknown as Record<string, unknown>;
  g.Deno = {
    env: {
      get: (key: string) => {
        envAsked.push(key);
        if (/origin/i.test(key)) return allowList;
        return env[key];
      },
      toObject: () => ({ ...env }),
    },
    serve: (a: unknown, b?: unknown) => {
      const h = typeof a === "function" ? a : b;
      handler = h as Handler;
      return { finished: Promise.resolve(), shutdown: async () => undefined };
    },
  };
  g.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    fetched.push(url);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : {}));
    if (url === `${SUPABASE_URL}/auth/v1/user`) {
      if (headers.get("Authorization") === `Bearer ${VALID_TOKEN}`)
        return new Response(JSON.stringify({ id: CALLER_ID, aud: "authenticated" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      return new Response(JSON.stringify({ msg: "invalid JWT" }), { status: 401 });
    }
    return new Response("QA 대역: 밖으로 나가는 호출", { status: 503 });
  };
  const url = `${pathToFileURL(join(FUNCTIONS_DIR, name, "index.ts")).href}?qa192=${++loadSeq}`;
  try {
    await import(/* @vite-ignore */ url);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${name}/index.ts를 불러오지 못했다(이슈 #192): ${message}`, { cause: error });
  }
  if (!handler) throw new Error(`${name}/index.ts가 Deno.serve에 처리 함수를 넘기지 않았다`);
  return { handler, envAsked, fetched, queries: () => queryCount };
}

// ---------------------------------------------------------------------------
// npm:postgres@3.4.7 대역 (진입점이 쓰는 sql.unsafe·sql.begin만)
// ---------------------------------------------------------------------------
type Runner = (text: string, params: unknown[]) => Promise<unknown[]>;

function dbOff(): never {
  const error = new Error("QA 대역: DB에 닿을 수 없다") as Error & { code: string };
  error.code = "08006";
  throw error;
}

function sqlOn(run: Runner) {
  const sql = ((..._args: unknown[]) => dbOff()) as unknown as Record<string, unknown>;
  sql.unsafe = (text: string, params: unknown[] = []) => run(text, params);
  return sql;
}

function current(): PGlite | null {
  return ((globalThis as unknown as Record<string, unknown>)[DB_KEY] as PGlite | undefined) ?? null;
}

export function fakePostgres() {
  return {
    default: (..._args: unknown[]) => {
      const top = sqlOn(async (text, params) => {
        queryCount += 1;
        const db = current();
        if (!db) dbOff();
        return (await db.query(text, params)).rows;
      });
      top.begin = async (fn: (tx: unknown) => Promise<unknown>) => {
        queryCount += 1;
        const db = current();
        if (!db) dbOff();
        return db.transaction(async (tx: Transaction) =>
          fn(
            sqlOn(async (text, params) => {
              queryCount += 1;
              return (await tx.query(text, params)).rows;
            }),
          ),
        );
      };
      top.end = async () => undefined;
      return top;
    },
  };
}

export function setDb(db: PGlite | null) {
  (globalThis as unknown as Record<string, unknown>)[DB_KEY] = db ?? undefined;
}

// ---------------------------------------------------------------------------
// 요청·헤더
// ---------------------------------------------------------------------------
export function preflight(name: string, origin: string | null): Request {
  const headers = new Headers({
    "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "authorization, x-client-info, apikey, content-type",
  });
  if (origin !== null) headers.set("Origin", origin);
  return new Request(`${SUPABASE_URL}/functions/v1/${name}`, { method: "OPTIONS", headers });
}

export function post(
  name: string,
  origin: string | null,
  opts: { token?: string | null; body?: unknown } = {},
): Request {
  const headers = new Headers({
    "Content-Type": "application/json",
    apikey: "sb_publishable_qa192",
    "x-client-info": "supabase-js-web/2.119.2",
  });
  if (opts.token) headers.set("Authorization", `Bearer ${opts.token}`);
  if (origin !== null) headers.set("Origin", origin);
  return new Request(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: "POST",
    headers,
    body: JSON.stringify(opts.body ?? {}),
  });
}

/** 쉼표 목록 헤더를 소문자 낱말 집합으로 */
export function listOf(header: string | null): Set<string> {
  return new Set(
    (header ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function readme(): string {
  return readFileSync(join(SUPABASE_DIR, "README.md"), "utf8");
}
