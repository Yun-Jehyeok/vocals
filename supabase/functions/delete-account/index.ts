// 탈퇴 Edge Function 진입점 (이슈 #169). Deno(Supabase Edge Runtime)에서만 돈다.
//
// - 부른 사람: Authorization 헤더의 JWT를 Supabase Auth(/auth/v1/user)에 물어 검증하고 sub(사용자 id)를 얻는다.
// - DB: Supabase가 주는 SUPABASE_DB_URL로 서버 권한 연결을 만든다(RLS를 거치지 않는다). 비밀 값은 레포에 두지 않는다.
// - 판정과 쓰기는 core.ts의 deleteAccount가 한다(private.withdraw_account 한 트랜잭션). 여기서는 HTTP·연결·외부 호출만 다룬다.
// - 모든 기기 세션 끝내기: 부른 사람의 JWT로 Supabase Auth 전역 로그아웃(/auth/v1/logout?scope=global)을 부른다.
//   그 사용자의 refresh token이 모두 취소되어 다른 기기는 다음 갱신에서 로그인이 필요해진다(완료 조건 11).
// - 애플 토큰 취소(tech-stack 3.12): Edge Function 비밀값 APPLE_TEAM_ID·APPLE_KEY_ID·APPLE_PRIVATE_KEY가 모두 있을 때만
//   _shared/apple.ts로 https://appleid.apple.com/auth/token 교환 → https://appleid.apple.com/auth/revoke 취소(client_id
//   com.bbak.vocals). 없으면 건너뛰고 탈퇴는 진행한다(T2).
// - 로그에는 오류 종류(이름·SQLSTATE)와 이유만 남긴다. 요청 내용·사용자 정보·애플 코드·토큰은 남기지 않는다(CLAUDE.md 보안).
//
// 앱은 C-08 [탈퇴하기]에서 supabase.functions.invoke("delete-account", { body: {} })로 부른다.
// 애플로 로그인한 계정은 { apple_authorization_code }를 함께 보낸다(#163 뒤).
// 응답: 200 { ok: true } / 4xx { ok: false, error: <core.ts 오류 코드> } / 500 { ok: false, error: "internal" }
import postgres from "npm:postgres@3.4.7";
import { CORS_ALLOWED_ORIGINS_ENV, withCors } from "../_shared/cors.ts";
import { appleConfigFrom, createAppleRevoker } from "../_shared/apple.ts";
import { deleteAccount } from "./core.ts";
import type { AccountDb, AccountSql, DeleteAccountErrorCode } from "./core.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "";

// 연결 풀(트랜잭션 풀러에서도 돌게 prepared statement를 쓰지 않는다)
const sql = postgres(SUPABASE_DB_URL, { prepare: false, max: 3 });

type Sql = typeof sql;
type TxSql = Parameters<Parameters<Sql["begin"]>[0]>[0];

function adapter(run: Sql | TxSql): AccountSql {
  return {
    query: async <R>(text: string, params: unknown[] = []) => {
      const rows = await run.unsafe(text, params as never[]);
      return { rows: [...rows] as R[] };
    },
  };
}

const db: AccountDb = {
  ...adapter(sql),
  transaction: <T>(fn: (tx: AccountSql) => Promise<T>) =>
    sql.begin((tx) => fn(adapter(tx))) as Promise<T>,
};

// 비밀값이 모두 있을 때만 애플 취소를 만든다(없으면 null)
const appleConfig = appleConfigFrom({
  APPLE_TEAM_ID: Deno.env.get("APPLE_TEAM_ID"),
  APPLE_KEY_ID: Deno.env.get("APPLE_KEY_ID"),
  APPLE_PRIVATE_KEY: Deno.env.get("APPLE_PRIVATE_KEY"),
});
const apple = appleConfig ? createAppleRevoker(appleConfig, (url, init) => fetch(url, init)) : null;

const STATUS: Record<DeleteAccountErrorCode, number> = {
  unauthenticated: 401,
  invalid_request: 400,
  not_allowed: 403,
};

const json = (status: number, payload: unknown) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function bearerOf(req: Request): string {
  const header = req.headers.get("Authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

/** JWT를 Supabase Auth에 물어 검증한다. 검증되지 않으면 null */
async function callerIdFrom(token: string): Promise<string | null> {
  if (!token) return null;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY },
  });
  if (!res.ok) return null;
  const user = (await res.json()) as { id?: unknown };
  return typeof user.id === "string" ? user.id : null;
}

/** 부른 사람의 모든 기기 세션을 끝낸다(Supabase Auth 전역 로그아웃) */
function endSessionsWith(token: string) {
  return async (_userId: string) => {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/logout?scope=global`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY },
    });
    // 이미 끝난 세션(401·404)은 끝난 것으로 본다
    if (!res.ok && res.status !== 401 && res.status !== 404)
      throw new Error(`global logout failed: ${res.status}`);
  };
}

// 브라우저(웹 앱)에서도 부른다: OPTIONS·허용 출처 CORS는 _shared/cors.ts(#192)
Deno.serve(
  withCors(
    () => Deno.env.get(CORS_ALLOWED_ORIGINS_ENV),
    async (req) => {
      if (req.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" });
      try {
        const token = bearerOf(req);
        const callerId = await callerIdFrom(token);
        let payload: unknown = null;
        try {
          payload = await req.json();
        } catch {
          payload = null;
        }
        const result = await deleteAccount(
          { db, endSessions: endSessionsWith(token), apple },
          { callerId, body: payload },
        );
        if (result.ok) return json(200, result);
        return json(STATUS[result.error], result);
      } catch (error) {
        // 개인정보가 섞일 수 있는 메시지·요청 내용은 남기지 않는다
        const name = error instanceof Error ? error.name : "unknown";
        const code = (error as { code?: unknown } | null)?.code;
        console.error("delete-account failed", {
          name,
          code: typeof code === "string" ? code : null,
        });
        return json(500, { ok: false, error: "internal" });
      }
    },
  ),
);
