// 보관 기간 뒤 삭제 배치 Edge Function 진입점 (이슈 #172, AUTH-08, HW-14, NFR-04). Deno(Supabase Edge Runtime)에서만 돈다.
//
// - 테스트 프로젝트의 pg_cron이 매일 04:00 KST(UTC 0 19 * * *)에 pg_net으로 부른다
//   (supabase/test-project/purge-expired-on.sql, docs/tech-stack.md 3.2). 로그인 사용자가 부르지 않으므로 Supabase 로그인
//   검사(JWT)를 끄고 배포한다(supabase/config.toml [functions.purge-expired] verify_jwt = false). Supabase Auth로 부른 사람을
//   찾지 않는다. 대신 core가 Authorization 헤더를 함수 비밀값 CRON_SECRET과 상수 시간으로 비교한다.
// - DB: Supabase가 주는 SUPABASE_DB_URL로 서버 권한 연결을 만든다(RLS를 거치지 않는다).
// - Storage·Auth 관리 API: 함수 기본 환경의 SUPABASE_URL과 서비스 롤 키로 REST를 부른다(키는 앱에 두지 않는다).
//   Storage는 profile-images 버킷만 쓴다. Auth는 관리 API soft delete(should_soft_delete: true, 결정 D2).
// - 비밀값 CRON_SECRET·MUX_TOKEN_ID·MUX_TOKEN_SECRET은 요청마다 읽어 core에 넘긴다. Mux 호출은 전역 fetch로 한다.
// - 로그에는 단계 이름·HTTP 상태·오류 종류만 남긴다. 헤더·비밀값·사용자·영상·파일 정보는 남기지 않는다(CLAUDE.md 보안).
//
// 응답: 200 { ok: true, videos, accounts, failures }(건수만) / 401 { ok: false, error: "unauthorized" }
//       / 503 { ok: false, error: "not_configured" } / 500 { ok: false, error: "internal" }
import postgres from "npm:postgres@3.4.7";
import { purgeExpired } from "./core.ts";
import type {
  AuthAdminLike,
  PurgeDb,
  PurgeExpiredErrorCode,
  PurgeSql,
  StorageLike,
} from "./core.ts";

const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const SUPABASE_DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "";

/** Storage·Auth REST 한 번의 응답을 기다리는 시간 */
const SUPABASE_TIMEOUT_MS = 15_000;
/** Storage 목록 한 번에 받는 수(API 한도 안) */
const STORAGE_PAGE = 100;

// 연결 풀(트랜잭션 풀러에서도 돌게 prepared statement를 쓰지 않는다)
const sql = postgres(SUPABASE_DB_URL, { prepare: false, max: 3 });

type Sql = typeof sql;
type TxSql = Parameters<Parameters<Sql["begin"]>[0]>[0];

function adapter(run: Sql | TxSql): PurgeSql {
  return {
    query: async <R>(text: string, params: unknown[] = []) => {
      const rows = await run.unsafe(text, params as never[]);
      return { rows: [...rows] as R[] };
    },
  };
}

const db: PurgeDb = {
  ...adapter(sql),
  transaction: <T>(fn: (tx: PurgeSql) => Promise<T>) =>
    sql.begin((tx) => fn(adapter(tx))) as Promise<T>,
};

const serviceHeaders = () => ({
  Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
  apikey: SERVICE_ROLE_KEY,
  "Content-Type": "application/json",
});

/** 상태 코드만 가진 오류(core는 status만 본다. 응답 본문·주소는 담지 않는다) */
function httpError(status: number): Error {
  return Object.assign(new Error(`http ${status}`), { status });
}

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

/**
 * Storage(서비스 롤). 목록 API는 한 단계만 보여 주므로(폴더는 id가 null) 하위 폴더까지 따라가 파일 경로를 모은다.
 * 한 번에 STORAGE_PAGE개까지만 돌려주고, core가 지운 뒤 빌 때까지 다시 부른다.
 */
const storage: StorageLike = {
  async list(bucket, prefix) {
    const files: string[] = [];
    const folders = [prefix.endsWith("/") ? prefix : `${prefix}/`];
    while (folders.length > 0 && files.length < STORAGE_PAGE) {
      const folder = folders.shift() as string;
      const res = await fetch(
        `${SUPABASE_URL}/storage/v1/object/list/${encodeURIComponent(bucket)}`,
        {
          method: "POST",
          headers: serviceHeaders(),
          body: JSON.stringify({
            prefix: folder,
            limit: STORAGE_PAGE,
            offset: 0,
            sortBy: { column: "name", order: "asc" },
          }),
          signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
        },
      );
      if (!res.ok) {
        await res.body?.cancel();
        throw httpError(res.status);
      }
      const entries = (await res.json()) as { name?: unknown; id?: unknown }[];
      for (const entry of Array.isArray(entries) ? entries : []) {
        if (typeof entry.name !== "string" || entry.name === "") continue;
        if (entry.id === null || entry.id === undefined) folders.push(`${folder}${entry.name}/`);
        else files.push(`${folder}${entry.name}`);
      }
    }
    return files.slice(0, STORAGE_PAGE);
  },
  async remove(bucket, paths) {
    if (paths.length === 0) return;
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${encodeURIComponent(bucket)}`, {
      method: "DELETE",
      headers: serviceHeaders(),
      body: JSON.stringify({ prefixes: paths }),
      signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
    });
    await res.body?.cancel();
    // 없는 파일은 응답 목록에서 빠질 뿐 성공이다
    if (!res.ok) throw httpError(res.status);
  },
};

/** Auth 관리 API soft delete(결정 D2): 신원·세션을 지우고 auth.users 행은 남긴다(users.id FK) */
const auth: AuthAdminLike = {
  async deleteUser(userId, shouldSoftDelete) {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${encodePath(userId)}`, {
      method: "DELETE",
      headers: serviceHeaders(),
      body: JSON.stringify({ should_soft_delete: shouldSoftDelete }),
      signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
    });
    await res.body?.cancel();
    if (!res.ok) throw httpError(res.status);
  },
};

const STATUS: Record<PurgeExpiredErrorCode, number> = {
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
    const result = await purgeExpired(
      {
        db,
        env: {
          CRON_SECRET: Deno.env.get("CRON_SECRET"),
          MUX_TOKEN_ID: Deno.env.get("MUX_TOKEN_ID"),
          MUX_TOKEN_SECRET: Deno.env.get("MUX_TOKEN_SECRET"),
        },
        fetch: (input, init) => fetch(input, init),
        storage,
        auth,
      },
      { authorization: req.headers.get("Authorization") },
    );
    if (result.ok) return json(200, result);
    return json(STATUS[result.error], result);
  } catch (error) {
    // 헤더·비밀값·사용자·영상 정보는 남기지 않는다
    const name = error instanceof Error ? error.name : "unknown";
    const code = (error as { code?: unknown } | null)?.code;
    console.error("purge-expired failed", {
      name,
      code: typeof code === "string" ? code : null,
    });
    return json(500, { ok: false, error: "internal" });
  }
});
