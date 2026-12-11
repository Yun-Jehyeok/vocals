// 보내지 않은 알림 푸시 보내기 Edge Function 진입점 (이슈 #85). Deno(Supabase Edge Runtime)에서만 돈다.
//
// - 부른 사람: Authorization 헤더의 JWT를 Supabase Auth(/auth/v1/user)에 물어 검증하고 sub(사용자 id)를 얻는다.
// - DB: Supabase가 주는 SUPABASE_DB_URL로 서버 권한 연결을 만든다(RLS를 거치지 않는다). 비밀 값은 레포에 두지 않는다.
// - 비밀값 EXPO_ACCESS_TOKEN(docs/tech-stack.md 3.6)은 요청마다 읽어 core에 넘긴다. 없으면 not_configured(503).
//   Expo 호출은 전역 fetch로 한다(대역을 두지 않는다).
// - 판정과 보내기는 core.ts의 sendPendingPushes가 한다.
// - 로그에는 오류 종류(이름·SQLSTATE)만 남긴다. 알림 내용·기기 토큰·사용자 정보는 남기지 않는다(CLAUDE.md 보안).
//
// 앱은 숙제 등록(대상 연결)·피드백 쓰기에 성공한 뒤 supabase.functions.invoke("send-pending-pushes")로 부른다(인자 없음).
// 응답: 200 { ok: true } / 4xx·503 { ok: false, error: <core.ts 오류 코드> } / 500 { ok: false, error: "internal" }
import postgres from "npm:postgres@3.4.7";
import { sendPendingPushes } from "./core.ts";
import type { PushDb, PushFetch, PushSql, SendPendingPushesErrorCode } from "./core.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "";

// 연결 풀(트랜잭션 풀러에서도 돌게 prepared statement를 쓰지 않는다)
const sql = postgres(SUPABASE_DB_URL, { prepare: false, max: 3 });

type Sql = typeof sql;
type TxSql = Parameters<Parameters<Sql["begin"]>[0]>[0];

function adapter(run: Sql | TxSql): PushSql {
  return {
    query: async <R>(text: string, params: unknown[] = []) => {
      const rows = await run.unsafe(text, params as never[]);
      return { rows: [...rows] as R[] };
    },
  };
}

const db: PushDb = {
  ...adapter(sql),
  transaction: <T>(fn: (tx: PushSql) => Promise<T>) =>
    sql.begin((tx) => fn(adapter(tx))) as Promise<T>,
};

const pushFetch: PushFetch = (url, init) => fetch(url, init);

const STATUS: Record<SendPendingPushesErrorCode, number> = {
  unauthenticated: 401,
  not_allowed: 403,
  not_configured: 503,
};

const json = (status: number, payload: unknown) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });

/** JWT를 Supabase Auth에 물어 검증한다. 검증되지 않으면 null */
async function callerIdFrom(req: Request): Promise<string | null> {
  const header = req.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  if (!token) return null;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY },
  });
  if (!res.ok) return null;
  const user = (await res.json()) as { id?: unknown };
  return typeof user.id === "string" ? user.id : null;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" });
  try {
    const callerId = await callerIdFrom(req);
    const result = await sendPendingPushes(
      { db, env: { EXPO_ACCESS_TOKEN: Deno.env.get("EXPO_ACCESS_TOKEN") }, fetch: pushFetch },
      { callerId },
    );
    if (result.ok) return json(200, result);
    return json(STATUS[result.error], result);
  } catch (error) {
    // 알림 내용·기기 토큰은 남기지 않는다
    const name = error instanceof Error ? error.name : "unknown";
    const code = (error as { code?: unknown } | null)?.code;
    console.error("send-pending-pushes failed", {
      name,
      code: typeof code === "string" ? code : null,
    });
    return json(500, { ok: false, error: "internal" });
  }
});
