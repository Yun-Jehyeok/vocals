// Mux 웹훅 Edge Function 진입점 (이슈 #76). Deno(Supabase Edge Runtime)에서만 돈다.
//
// - Mux가 부르므로 Supabase 로그인 검사(JWT)를 끄고 배포한다(supabase/config.toml [functions.mux-webhook] verify_jwt = false,
//   docs/tech-stack.md 3.3). 대신 core가 mux-signature 헤더를 MUX_WEBHOOK_SECRET으로 확인한다.
// - DB: Supabase가 주는 SUPABASE_DB_URL로 서버 권한 연결을 만든다(RLS를 거치지 않는다).
// - 비밀값(MUX_WEBHOOK_SECRET, 자산 삭제용 MUX_TOKEN_ID·MUX_TOKEN_SECRET)은 함수 비밀값에서 읽는다.
// - 판정·쓰기·자산 삭제는 core.ts의 muxWebhook이 한다. 여기서는 HTTP와 연결만 다룬다.
// - 로그에는 오류 종류(이름·SQLSTATE)만 남긴다. 본문·서명은 남기지 않는다(CLAUDE.md 보안).
//
// 웹훅 주소: https://<프로젝트 ref>.supabase.co/functions/v1/mux-webhook (Mux 대시보드 Settings → Webhooks에 PM이 넣는다)
// 응답: 200 { ok: true } / 401 서명 거절 / 503 비밀값 없음 / 502 Mux 자산 삭제 실패 / 400 본문 오류 / 500 internal.
// 2xx가 아니면 Mux가 다시 보낸다. 행을 바꾸지 않은 채로 끝나므로 다시 받아도 안전하다.
import postgres from "npm:postgres@3.4.7";
import { muxWebhook } from "./core.ts";
import type { MuxEnv, MuxWebhookErrorCode, VideoDb, VideoSql } from "./core.ts";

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

const STATUS: Record<MuxWebhookErrorCode, number> = {
  invalid_signature: 401,
  not_configured: 503,
  invalid_request: 400,
  upstream_failed: 502,
};

const json = (status: number, payload: unknown) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });

/** 요청마다 읽는다(비밀값을 배포 뒤에 넣어도 다시 배포하지 않게) */
const muxEnv = (): MuxEnv => ({
  MUX_WEBHOOK_SECRET: Deno.env.get("MUX_WEBHOOK_SECRET"),
  MUX_TOKEN_ID: Deno.env.get("MUX_TOKEN_ID"),
  MUX_TOKEN_SECRET: Deno.env.get("MUX_TOKEN_SECRET"),
});

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" });
  try {
    const rawBody = await req.text();
    const result = await muxWebhook(
      { db, env: muxEnv(), fetch: globalThis.fetch },
      { rawBody, signature: req.headers.get("mux-signature"), now: new Date() },
    );
    if (result.ok) return json(200, result);
    return json(STATUS[result.error], result);
  } catch (error) {
    // 본문·서명이 섞일 수 있는 메시지는 남기지 않는다
    const name = error instanceof Error ? error.name : "unknown";
    const code = (error as { code?: unknown } | null)?.code;
    console.error("mux-webhook failed", {
      name,
      code: typeof code === "string" ? code : null,
    });
    return json(500, { ok: false, error: "internal" });
  }
});
