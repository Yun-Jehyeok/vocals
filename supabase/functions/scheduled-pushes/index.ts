// 예약 푸시 Edge Function 진입점 (이슈 #149, ATT-04, NOTI-01, NOTI-02). Deno(Supabase Edge Runtime)에서만 돈다.
//
// - 테스트 프로젝트의 pg_cron이 5분마다 pg_net으로 부른다(supabase/test-project/scheduled-pushes-on.sql, docs/tech-stack.md 3.6).
//   로그인 사용자가 부르지 않으므로 Supabase 로그인 검사(JWT)를 끄고 배포한다
//   (supabase/config.toml [functions.scheduled-pushes] verify_jwt = false). Supabase Auth로 부른 사람을 찾지 않는다.
//   대신 core가 Authorization 헤더를 함수 비밀값 CRON_SECRET과 상수 시간으로 비교한다.
// - DB: Supabase가 주는 SUPABASE_DB_URL로 서버 권한 연결을 만든다(RLS를 거치지 않는다). 비밀 값은 레포에 두지 않는다.
// - 비밀값 CRON_SECRET·EXPO_ACCESS_TOKEN은 요청마다 읽어 core에 넘긴다. Expo 호출은 전역 fetch로 한다.
// - 로그에는 오류 종류(이름·SQLSTATE)만 남긴다. 헤더·비밀값·알림·회차·사용자 정보는 남기지 않는다(CLAUDE.md 보안).
//
// 응답: 200 { ok: true } / 401 { ok: false, error: "unauthorized" } / 503 { ok: false, error: "not_configured" }
//       / 500 { ok: false, error: "internal" }. 결과에 알림 id·사용자·토큰·회차 id를 담지 않는다.
import postgres from "npm:postgres@3.4.7";
import { scheduledPushes } from "./core.ts";
import type { PushDb, PushFetch, PushSql, ScheduledPushesErrorCode } from "./core.ts";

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

const STATUS: Record<ScheduledPushesErrorCode, number> = {
  unauthorized: 401,
  not_configured: 503,
};

const json = (status: number, payload: unknown) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" });
  try {
    const result = await scheduledPushes(
      {
        db,
        env: {
          CRON_SECRET: Deno.env.get("CRON_SECRET"),
          EXPO_ACCESS_TOKEN: Deno.env.get("EXPO_ACCESS_TOKEN"),
        },
        fetch: pushFetch,
      },
      { authorization: req.headers.get("Authorization") },
    );
    if (result.ok) return json(200, result);
    return json(STATUS[result.error], result);
  } catch (error) {
    // 헤더·비밀값·알림·회차 정보는 남기지 않는다
    const name = error instanceof Error ? error.name : "unknown";
    const code = (error as { code?: unknown } | null)?.code;
    console.error("scheduled-pushes failed", {
      name,
      code: typeof code === "string" ? code : null,
    });
    return json(500, { ok: false, error: "internal" });
  }
});
