// 영상 재생 토큰 Edge Function 진입점 (이슈 #76). Deno(Supabase Edge Runtime)에서만 돈다.
//
// - 부른 사람: Authorization 헤더의 JWT를 Supabase Auth(/auth/v1/user)에 물어 검증하고 sub(사용자 id)를 얻는다.
// - DB: Supabase가 주는 SUPABASE_DB_URL로 서버 권한 연결을 만든다(RLS를 거치지 않는다). 읽기만 한다.
// - Mux 서명 비밀값(MUX_SIGNING_KEY_ID, MUX_SIGNING_PRIVATE_KEY)은 함수 비밀값에서 읽는다. 없으면 core가 not_configured.
// - 판정과 토큰 서명은 core.ts의 videoPlayback이 한다. 여기서는 HTTP와 연결만 다룬다.
// - 로그에는 오류 종류(이름·SQLSTATE)만 남긴다. 요청 내용·사용자 정보·토큰은 남기지 않는다(CLAUDE.md 보안).
//
// 앱은 supabase.functions.invoke("video-playback", { body: { video_id } })로 부르고, 받은 url을 expo-video로 재생한다.
// 응답: 200 { ok: true, url, token } / 4xx·503 { ok: false, error: <core.ts 오류 코드> } / 500 { ok: false, error: "internal" }
import postgres from "npm:postgres@3.4.7";
import { CORS_ALLOWED_ORIGINS_ENV, withCors } from "../_shared/cors.ts";
import { videoPlayback } from "./core.ts";
import type { MuxEnv, VideoDb, VideoPlaybackErrorCode, VideoSql } from "./core.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "";

// 연결 풀(트랜잭션 풀러에서도 돌게 prepared statement를 쓰지 않는다)
const sql = postgres(SUPABASE_DB_URL, { prepare: false, max: 3 });

type Sql = typeof sql;
type TxSql = Parameters<Parameters<Sql["begin"]>[0]>[0];

function adapter(run: Sql | TxSql): VideoSql {
  return {
    query: async <R>(text: string, params: unknown[] = []) => {
      const rows = await run.unsafe(text, params as never[]);
      return { rows: [...rows] as R[] };
    },
  };
}

const db: VideoDb = {
  ...adapter(sql),
  transaction: <T>(fn: (tx: VideoSql) => Promise<T>) =>
    sql.begin((tx) => fn(adapter(tx))) as Promise<T>,
};

const STATUS: Record<VideoPlaybackErrorCode, number> = {
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  invalid_request: 400,
  not_configured: 503,
};

const json = (status: number, payload: unknown) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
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

/** 요청마다 읽는다(비밀값을 배포 뒤에 넣어도 다시 배포하지 않게) */
const muxEnv = (): MuxEnv => ({
  MUX_SIGNING_KEY_ID: Deno.env.get("MUX_SIGNING_KEY_ID"),
  MUX_SIGNING_PRIVATE_KEY: Deno.env.get("MUX_SIGNING_PRIVATE_KEY"),
});

// 브라우저(웹 앱)에서도 부른다: OPTIONS·허용 출처 CORS는 _shared/cors.ts(#192)
Deno.serve(
  withCors(
    () => Deno.env.get(CORS_ALLOWED_ORIGINS_ENV),
    async (req) => {
      if (req.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" });
      try {
        const callerId = await callerIdFrom(req);
        let payload: unknown = null;
        try {
          payload = await req.json();
        } catch {
          payload = null;
        }
        const result = await videoPlayback(
          { db, env: muxEnv() },
          { callerId, body: payload, now: new Date() },
        );
        if (result.ok) return json(200, result);
        return json(STATUS[result.error], result);
      } catch (error) {
        // 개인정보·비밀값이 섞일 수 있는 메시지·요청 내용은 남기지 않는다
        const name = error instanceof Error ? error.name : "unknown";
        const code = (error as { code?: unknown } | null)?.code;
        console.error("video-playback failed", {
          name,
          code: typeof code === "string" ? code : null,
        });
        return json(500, { ok: false, error: "internal" });
      }
    },
  ),
);
