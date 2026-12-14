// 인수 테스트: 이슈 #63 — 완료 조건 D(테스트 프로젝트 전용 더미 데이터 파일)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 로컬에서 확인할 수 있는 범위만 본다: 정적 검사와 로컬 적용(shim → 마이그레이션 전체(seed 없이) →
// 카카오 identity → 더미 파일, D9). 원격(vocals-test)에 실제로 들어가는지는 판정 때 PM 확인 항목으로 남긴다.
//
// 파일 찾기 (이름은 개발이 정한다, D1)
//   (#71부터: 첫 20줄에 "트레이너 모드"가 있는 파일은 #71 트레이너 모드 파일이라 빼고 찾는다)
//   (#122부터: app-signup-trainer-approve.sql은 #122 파일이라 이름으로 빼고 찾는다)
//   (#124부터: trainer-pilot-on.sql은 #124 파일이라 이름으로 빼고 찾는다)
//   더미 파일 = supabase/ 아래 .sql 중 migrations/·seed.sql·tests/ 밖에 있고, 첫 20줄 안에
//     "테스트 프로젝트 전용"과 "운영 금지"가 있으며, `insert into`가 있는 파일. 정확히 1개여야 한다.
//   지우는 방법(D8) = 위 머리말이 있고 `insert into`가 없는 .sql 파일 하나, 또는
//     supabase/README.md의 ```sql 블록 중 첫 줄이 "더미 데이터 지우기"가 든 주석인 것. 둘 중 하나가 정확히 1개.
//   PM id를 파일 밖에서 넣는 방법(D5) = supabase/README.md 코드 블록 안의 `set local <이름> = '<값>'`
//     또는 `select set_config('<이름>', '<값>', true)` 한 줄. 테스트는 값을 바꿔 파일 맨 앞에 붙여 적용한다(이슈 예시대로).
//
// 로컬 shim에 필요한 것(개발): auth.identities(user_id, provider, provider_id, identity_data — 실제 Supabase 컬럼 이름).
// 테스트는 카카오 identity를 이 네 컬럼으로 넣는다.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUPABASE_DIR, applyAll } from "../helpers/db.ts";

const REPO_DIR = join(SUPABASE_DIR, "..");
const README = join(SUPABASE_DIR, "README.md");
const HEADER = ["테스트 프로젝트 전용", "운영 금지"];
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** 가짜 PM(카카오 identity 1개) — 실제 사람 값이 아니다 */
const PM = {
  id: "00000000-0000-4000-8063-00000000d001",
  email: "qa63-pm-kakao@example.test",
  name: "큐에이육삼실명",
  phone: "01063630063",
  kakaoSub: "6300000063",
} as const;
const OTHER_KAKAO = {
  id: "00000000-0000-4000-8063-00000000d002",
  email: "qa63-other-kakao@example.test",
  name: "큐에이육삼다른사람",
  phone: "01063630064",
  kakaoSub: "6300000064",
} as const;
/** 더미와 상관없는 기존 사용자(지우기 뒤에도 남아야 한다) */
const BYSTANDER = { id: "00000000-0000-4000-8063-00000000d009", nickname: "큐에이육삼기존사용자" };

// ---------------------------------------------------------------------------
// 파일 찾기
// ---------------------------------------------------------------------------

const SKIP = new Set(["node_modules", ".pglite", ".temp", "migrations", "tests"]);
/** 머리말("테스트 프로젝트 전용"·"운영 금지")이 같지만 #63 파일이 아닌 것(이름으로 뺀다) */
const NOT_63 = new Set([
  "app-signup-trainer-approve.sql",
  // #124 테스트 프로젝트 파일럿 지정(머리말이 같을 수 있고 insert가 없다)
  "trainer-pilot-on.sql",
]);

function sqlFilesUnderSupabase(dir = SUPABASE_DIR): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sqlFilesUnderSupabase(path));
    else if (name.endsWith(".sql") && path !== join(SUPABASE_DIR, "seed.sql")) out.push(path);
  }
  return out;
}

const hasHeader = (sql: string) => {
  const head = sql.split("\n").slice(0, 20).join("\n");
  return HEADER.every((h) => head.includes(h));
};
const hasInsert = (sql: string) => /\binsert\s+into\b/i.test(sql);

function headerFiles() {
  return (
    sqlFilesUnderSupabase()
      .map((path) => ({ path, sql: readFileSync(path, "utf8") }))
      .filter((f) => hasHeader(f.sql))
      // #71 "트레이너 모드" 더미 파일(머리말에 "트레이너 모드")은 이 이슈의 파일이 아니다(#71 D1)
      .filter((f) => !f.sql.split("\n").slice(0, 20).join("\n").includes("트레이너 모드"))
      // #122 앱 가입 트레이너 승인 파일(머리말이 같고 insert가 없다)은 이 이슈의 cleanup이 아니다(#122, 팀장 결정)
      .filter((f) => !NOT_63.has(f.path.split("/").pop() as string))
  );
}

function dummyFile(): { path: string; sql: string } {
  const files = headerFiles().filter((f) => hasInsert(f.sql));
  if (files.length !== 1) {
    throw new Error(
      `더미 파일(머리말 "${HEADER.join('", "')}" + insert)이 정확히 1개여야 한다: ${files.length}개 ${files
        .map((f) => relative(REPO_DIR, f.path))
        .join(", ")}`,
    );
  }
  return files[0] as { path: string; sql: string };
}

function readme(): string {
  return readFileSync(README, "utf8");
}

function codeBlocks(markdown: string): { lang: string; body: string }[] {
  return [...markdown.matchAll(/```(\w*)\n([\s\S]*?)```/g)].map((m) => ({
    lang: m[1] ?? "",
    body: m[2] ?? "",
  }));
}

function cleanupSql(): string {
  const files = headerFiles().filter((f) => !hasInsert(f.sql));
  const blocks = codeBlocks(readme()).filter(
    (b) => b.lang === "sql" && /^\s*--.*더미 데이터 지우기/.test(b.body.split("\n")[0] ?? ""),
  );
  const found = [...files.map((f) => f.sql), ...blocks.map((b) => b.body)];
  if (found.length !== 1) {
    throw new Error(
      `더미 데이터를 지우는 SQL(머리말 있는 insert 없는 .sql 파일, 또는 README의 "-- 더미 데이터 지우기" sql 블록)이 정확히 1개여야 한다: ${found.length}개`,
    );
  }
  return found[0] as string;
}

/** README의 PM id 지정 한 줄에서 값을 바꾼다 */
function overrideLine(userId: string): string {
  for (const block of codeBlocks(readme())) {
    for (const line of block.body.split("\n")) {
      const setLocal = line.match(/^\s*set\s+local\s+([\w.]+)\s*(=|to)\s*'[^']*'\s*;?\s*$/i);
      if (setLocal) return `set local ${setLocal[1]} = '${userId}';`;
      const setConfig = line.match(
        /^\s*select\s+set_config\(\s*'([\w.]+)'\s*,\s*'[^']*'\s*,\s*true\s*\)\s*;?\s*$/i,
      );
      if (setConfig) return `select set_config('${setConfig[1]}', '${userId}', true);`;
    }
  }
  throw new Error(
    "supabase/README.md 코드 블록에 PM id를 넣는 `set local <이름> = '<값>'` 또는 `select set_config('<이름>', '<값>', true)` 줄이 없다 (D5)",
  );
}

// ---------------------------------------------------------------------------
// 로컬 적용 (D9): shim → 마이그레이션 전체(seed 없이) → 카카오 identity → 더미 파일
// ---------------------------------------------------------------------------

type Kakao = typeof PM | typeof OTHER_KAKAO;

async function freshDb(kakaoUsers: Kakao[]): Promise<PGlite> {
  const db = new PGlite();
  await applyAll(db, { seed: false });
  await db.exec(`
    insert into auth.users (id, email) values ('${BYSTANDER.id}', 'qa63-bystander@example.test');
    insert into public.users (id, role, nickname) values ('${BYSTANDER.id}', 'student', '${BYSTANDER.nickname}');
  `);
  for (const k of kakaoUsers) {
    await db.query(`insert into auth.users (id, email) values ($1, $2)`, [k.id, k.email]);
    await db.query(
      `insert into auth.identities (user_id, provider, provider_id, identity_data)
       values ($1, 'kakao', $2, $3::jsonb)`,
      [
        k.id,
        k.kakaoSub,
        JSON.stringify({ sub: k.kakaoSub, name: k.name, email: k.email, phone_number: k.phone }),
      ],
    );
  }
  return db;
}

/** 파일을 적용한다. 실패하면 열린 트랜잭션을 닫고 오류를 던진다 */
async function applySql(db: PGlite, sql: string): Promise<void> {
  try {
    await db.exec(sql);
  } catch (error) {
    try {
      await db.exec("rollback");
    } catch {
      // 열린 트랜잭션이 없으면 그대로 둔다
    }
    throw error;
  }
}

async function one<T>(db: PGlite, sql: string, params: unknown[] = []): Promise<T> {
  const result = await db.query<T>(sql, params);
  return result.rows[0] as T;
}
async function count(db: PGlite, sql: string, params: unknown[] = []): Promise<number> {
  const row = await one<{ n: number | string }>(
    db,
    `select count(*)::int as n from (${sql}) q`,
    params,
  );
  return Number(row.n);
}

/** 더미가 넣는 것으로 보는 행 수(기존 사용자 제외) */
async function dummyFootprint(db: PGlite) {
  return {
    users: await count(db, `select 1 from public.users where id <> $1`, [BYSTANDER.id]),
    trainers: await count(db, `select 1 from public.trainer_profiles`),
    products: await count(db, `select 1 from public.lesson_products`),
    homeworks: await count(db, `select 1 from public.homeworks`),
    reviews: await count(db, `select 1 from public.reviews`),
    notifications: await count(db, `select 1 from public.notifications`),
  };
}
const EMPTY_FOOTPRINT = {
  users: 0,
  trainers: 0,
  products: 0,
  homeworks: 0,
  reviews: 0,
  notifications: 0,
};

async function errorOf(fn: () => Promise<unknown>): Promise<Error | null> {
  try {
    await fn();
    return null;
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

// 1회당 가격(정확한 값) — packages/shared 규칙과 같은 정의(MKT-02): 정기권 price ÷ session_count, 일회권 price
const CHEAPEST_SQL = `
  select tp.user_id,
         min(case when p.ticket_type = 'regular' then p.price::numeric / p.session_count else p.price::numeric end)
           filter (where p.active) as cheapest,
         (select count(*) from public.reviews r where r.trainer_id = tp.user_id and not r.hidden)::int as review_count,
         tp.region_id
    from public.trainer_profiles tp
    left join public.lesson_products p on p.trainer_id = tp.user_id
   where tp.approval_status = 'approved' and tp.listed
   group by tp.user_id, tp.region_id`;

// ===========================================================================
// D1, D10: 정적 검사
// ===========================================================================

describe("#63 D1 더미 파일은 전용 파일 하나이고 로컬 reset·CI가 원격에 적용하지 않는다", () => {
  it("머리말(테스트 프로젝트 전용, 운영 금지)과 insert가 있는 파일이 정확히 1개이고 migrations/·seed.sql이 아니다", () => {
    const file = dummyFile();
    const rel = relative(REPO_DIR, file.path);
    expect(rel.startsWith("supabase/migrations/")).toBe(false);
    expect(rel).not.toBe("supabase/seed.sql");
  });

  it("seed.sql에 더미 파일 내용이 섞이지 않는다(머리말 문구 없음)", () => {
    const seed = readFileSync(join(SUPABASE_DIR, "seed.sql"), "utf8");
    expect(seed.includes("테스트 프로젝트 전용")).toBe(false);
  });

  it("로컬 DB 준비(db.ts·reset-local-db.ts), config.toml seed 경로, package.json, CI 워크플로가 더미 파일을 부르지 않는다", () => {
    const name = relative(SUPABASE_DIR, dummyFile().path);
    const base = name.split("/").pop() as string;
    const places = [
      join(SUPABASE_DIR, "tests", "helpers", "db.ts"),
      join(SUPABASE_DIR, "scripts", "reset-local-db.ts"),
      join(SUPABASE_DIR, "config.toml"),
      join(SUPABASE_DIR, "package.json"),
      join(REPO_DIR, "package.json"),
      ...readdirSync(join(REPO_DIR, ".github", "workflows")).map((f) =>
        join(REPO_DIR, ".github", "workflows", f),
      ),
    ];
    for (const place of places) {
      expect(readFileSync(place, "utf8").includes(base), relative(REPO_DIR, place)).toBe(false);
    }
  });

  it("D6 더미 파일은 identity_data·raw_user_meta_data를 읽지 않는다(문자열이 없다)", () => {
    const { sql } = dummyFile();
    expect(/identity_data/i.test(sql)).toBe(false);
    expect(/raw_user_meta_data/i.test(sql)).toBe(false);
  });

  it("D5 더미 파일에 auth 사용자 id(uuid)로 PM을 적지 않는다: 파일의 uuid는 모두 더미가 만드는 행의 id다", async () => {
    // 적용 뒤 PM id가 파일에 없어야 하는 것은 아래 적용 테스트에서 본다(파일에 PM id가 있을 수 없다: PM id는 테스트가 정한다).
    // 여기서는 고정 uuid가 auth.identities 조회 대신 쓰이지 않는지, 즉 파일이 auth.identities를 읽는지 본다.
    const { sql } = dummyFile();
    expect(/auth\.identities/i.test(sql)).toBe(true);
    expect(/provider\s*=\s*'kakao'/i.test(sql)).toBe(true);
  });

  it("D3·D2 지역은 id 없이 넣고 (sido, sigungu) 충돌은 건너뛴다", () => {
    const { sql } = dummyFile();
    const regionInserts = [...sql.matchAll(/insert\s+into\s+public\.regions\s*\(([^)]*)\)/gi)];
    expect(regionInserts.length).toBeGreaterThan(0);
    for (const m of regionInserts) {
      const cols = (m[1] ?? "").split(",").map((c) => c.trim());
      expect(cols).not.toContain("id");
    }
    expect(/overriding\s+system\s+value/i.test(sql)).toBe(false);
    expect(/on\s+conflict\s*\(\s*sido\s*,\s*sigungu\s*\)\s*do\s+nothing/i.test(sql)).toBe(true);
  });
});

describe("#63 D10 supabase/README.md에 더미 파일 적용 절차가 있다", () => {
  it("더미 파일 경로, SQL 편집기, CLI, 마이그레이션 먼저, 대상 ref 확인, 운영 적용·seed.sql 적용 금지를 적는다", () => {
    const text = readme();
    const rel = relative(SUPABASE_DIR, dummyFile().path);
    expect(text.includes(rel) || text.includes(`supabase/${rel}`), "더미 파일 경로").toBe(true);
    expect(text, "SQL 편집기").toMatch(/SQL 편집기/);
    expect(text, "CLI 적용 명령(psql 또는 supabase db query 등)").toMatch(
      new RegExp(`(psql|supabase)[^\\n]*${rel.split("/").pop()?.replace(".", "\\.")}`),
    );
    expect(text, "대상 ref").toMatch(/lzymeasuarakudsbsvpt/);
    expect(text, "원격 seed 금지 문장은 그대로").toMatch(/seed\.sql/);
  });
  it("D5 PM id를 파일 밖에서 넣는 한 줄(set local 또는 set_config)이 README 코드 블록에 있다", () => {
    expect(overrideLine(PM.id)).toContain(PM.id);
  });
  it("D8 더미 데이터만 지우는 SQL이 파일 또는 README 블록으로 정확히 1개 있다", () => {
    expect(cleanupSql().length).toBeGreaterThan(0);
  });
});

// ===========================================================================
// D9: 로컬 적용 (카카오 identity 1개)
// ===========================================================================

describe("#63 D9 로컬 적용: shim → 마이그레이션(seed 없이) → 카카오 identity 1개 → 더미 파일", () => {
  let db: PGlite;
  let applyError: Error | null = null;

  beforeAll(async () => {
    const sql = dummyFile().sql;
    db = await freshDb([PM]);
    applyError = await errorOf(() => applySql(db, sql));
  }, 120_000);
  afterAll(async () => {
    await db?.close();
  });

  const pmHomeworks = `
    select h.id, h.due_at,
           (select count(*) from public.submissions s where s.homework_id = h.id and s.student_id = $1)::int as submission_count,
           exists (select 1 from public.homework_videos hv where hv.homework_id = h.id) as has_example
      from public.homeworks h
      join public.homework_targets t on t.homework_id = h.id and t.student_id = $1`;

  it("D9 오류 없이 적용된다", () => {
    expect(applyError?.message ?? null).toBeNull();
  });

  // ---- D2 ----
  it("D2 MKT-01 목록 트레이너(approved·listed) 6명 이상, 지역 3곳 이상", async () => {
    const rows = (await db.query<{ region_id: number | null }>(CHEAPEST_SQL)).rows;
    expect(rows.length).toBeGreaterThanOrEqual(6);
    expect(
      new Set(rows.map((r) => r.region_id).filter((r) => r !== null)).size,
    ).toBeGreaterThanOrEqual(3);
  });

  it("D2 TRN-08 장르가 겹치고 갈린다: 2명 이상이 같은 장르를 갖고, 장르 묶음이 모두 같지는 않다", async () => {
    const rows = (
      await db.query<{ user_id: string; genres: number[] | null }>(`
        select tp.user_id, array_agg(g.genre_id order by g.genre_id) filter (where g.genre_id is not null) as genres
          from public.trainer_profiles tp
          left join public.trainer_genres g on g.trainer_id = tp.user_id
         where tp.approval_status = 'approved' and tp.listed
         group by tp.user_id`)
    ).rows;
    const shared = await count(
      db,
      `select g.genre_id from public.trainer_genres g join public.trainer_profiles tp on tp.user_id = g.trainer_id
        where tp.approval_status = 'approved' and tp.listed group by g.genre_id having count(*) >= 2`,
    );
    expect(shared).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => JSON.stringify(r.genres ?? []))).size).toBeGreaterThan(1);
  });

  it("D2 MKT-02 가장 싼 1회당 가격이 네 구간(3만 미만·3만~5만·5만~7만·7만 이상)마다 1명 이상, 경계값(30,000·50,000·70,000) 1명 이상", async () => {
    const rows = (await db.query<{ cheapest: string | null }>(CHEAPEST_SQL)).rows;
    const values = rows.map((r) => (r.cheapest === null ? null : Number(r.cheapest)));
    const inBand = (lo: number, hi: number) => values.some((v) => v !== null && v >= lo && v < hi);
    expect(inBand(0, 30_000), "3만 원 미만").toBe(true);
    expect(inBand(30_000, 50_000), "3만~5만 원").toBe(true);
    expect(inBand(50_000, 70_000), "5만~7만 원").toBe(true);
    expect(inBand(70_000, Number.POSITIVE_INFINITY), "7만 원 이상").toBe(true);
    expect(
      values.some((v) => v === 30_000 || v === 50_000 || v === 70_000),
      "경계값",
    ).toBe(true);
  });

  it("D2 MKT-04 목록 트레이너의 후기 수(가리지 않은 후기)가 서로 다르고 0개가 있다", async () => {
    const rows = (await db.query<{ review_count: number }>(CHEAPEST_SQL)).rows;
    const counts = rows.map((r) => Number(r.review_count));
    expect(counts).toContain(0);
    expect(new Set(counts).size).toBe(counts.length);
  });

  it("D2 TRN-03 TRN-06 상품: 1:1·그룹, 정기권·일회권, 나누어떨어지지 않는 정기권, 판매 중지 1개 이상", async () => {
    const has = async (where: string) =>
      count(db, `select 1 from public.lesson_products where ${where}`);
    expect(await has(`lesson_type = 'private' and active`)).toBeGreaterThan(0);
    expect(await has(`lesson_type = 'group' and active`)).toBeGreaterThan(0);
    expect(await has(`ticket_type = 'regular' and active`)).toBeGreaterThan(0);
    expect(await has(`ticket_type = 'single' and active`)).toBeGreaterThan(0);
    expect(
      await has(`ticket_type = 'regular' and active and price % session_count <> 0`),
    ).toBeGreaterThan(0);
    expect(await has(`not active`)).toBeGreaterThan(0);
  });

  it("D2 MKT-07 AUTH-05 비교용 listed = false 승인 트레이너 1명, pending 1명", async () => {
    expect(
      await count(
        db,
        `select 1 from public.trainer_profiles where approval_status = 'approved' and not listed`,
      ),
    ).toBeGreaterThanOrEqual(1);
    expect(
      await count(db, `select 1 from public.trainer_profiles where approval_status = 'pending'`),
    ).toBeGreaterThanOrEqual(1);
  });

  // ---- D3 ----
  it("D3 REV-02 후기는 PM이 아닌 가짜 학생이 썼고, 그 수강권에 present 참여 행이 있다", async () => {
    expect(await count(db, `select 1 from public.reviews`)).toBeGreaterThan(0);
    expect(await count(db, `select 1 from public.reviews where student_id = $1`, [PM.id])).toBe(0);
    expect(
      await count(
        db,
        `select 1 from public.reviews r
          where not exists (select 1 from public.session_attendees a
                             where a.ticket_id = r.ticket_id and a.student_id = r.student_id and a.attendance = 'present')`,
      ),
    ).toBe(0);
  });
  it("D3 REV-03 가린 후기 1개 이상, 답글 1개 이상", async () => {
    expect(await count(db, `select 1 from public.reviews where hidden`)).toBeGreaterThanOrEqual(1);
    expect(await count(db, `select 1 from public.review_replies`)).toBeGreaterThanOrEqual(1);
  });

  // ---- D4 ----
  it("D4 AUTH-02 PM 계정은 role = student인 users 행이고 닉네임은 카카오 값이 아니다", async () => {
    const user = await one<{ role: string; nickname: string; status: string } | undefined>(
      db,
      `select role, nickname, status from public.users where id = $1`,
      [PM.id],
    );
    expect(user?.role).toBe("student");
    expect(user?.status).toBe("active");
    expect(user?.nickname).toBeTruthy();
    expect(user?.nickname).not.toContain(PM.name);
    expect(user?.nickname).not.toContain(PM.email);
  });

  it("D4 PAY-07 PM은 가짜 트레이너 2명 이상과 수강 관계가 있고 트레이너마다 active 수강권, 그중 하나는 remaining_sessions = 1", async () => {
    const trainers = (
      await db.query<{ trainer_id: string; active_tickets: number }>(
        `select e.trainer_id,
                (select count(*) from public.tickets t where t.enrollment_id = e.id and t.status = 'active')::int as active_tickets
           from public.enrollments e where e.student_id = $1`,
        [PM.id],
      )
    ).rows;
    expect(trainers.length).toBeGreaterThanOrEqual(2);
    expect(trainers.filter((t) => Number(t.active_tickets) > 0).length).toBeGreaterThanOrEqual(2);
    expect(
      await count(
        db,
        `select 1 from public.tickets t join public.enrollments e on e.id = t.enrollment_id
          where e.student_id = $1 and t.status = 'active' and t.remaining_sessions = 1`,
        [PM.id],
      ),
    ).toBeGreaterThanOrEqual(1);
  });

  it("D4 SCH-09 PM의 지난 회차와 다가오는(scheduled, 시작 전) 회차가 있다", async () => {
    const q = (cond: string) =>
      count(
        db,
        `select 1 from public.session_attendees a join public.lesson_sessions s on s.id = a.session_id
          where a.student_id = $1 and ${cond}`,
        [PM.id],
      );
    expect(await q(`s.starts_at < now()`)).toBeGreaterThan(0);
    expect(await q(`s.starts_at > now() and s.status = 'scheduled'`)).toBeGreaterThan(0);
  });

  it("D4 HW-11 PM의 숙제 4개 이상: 미제출(24시간 넘게 남음)·마감 임박·마감 지남(미제출)·제출됨", async () => {
    const rows = (await db.query<{ due_at: Date; submission_count: number }>(pmHomeworks, [PM.id]))
      .rows;
    const now = Date.now();
    const H = 3_600_000;
    const pending = rows.filter((r) => Number(r.submission_count) === 0);
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(
      pending.some((r) => new Date(r.due_at).getTime() - now > 24 * H),
      "미제출",
    ).toBe(true);
    expect(
      pending.some((r) => {
        const left = new Date(r.due_at).getTime() - now;
        return left > 0 && left <= 24 * H;
      }),
      "마감 임박",
    ).toBe(true);
    expect(
      pending.some((r) => new Date(r.due_at).getTime() <= now),
      "마감 지남",
    ).toBe(true);
    expect(
      rows.some((r) => Number(r.submission_count) > 0),
      "제출됨",
    ).toBe(true);
  });

  it("D4 HW-02 예시 영상이 있는 숙제와 없는 숙제가 모두 있다", async () => {
    const rows = (await db.query<{ has_example: boolean }>(pmHomeworks, [PM.id])).rows;
    expect(rows.some((r) => r.has_example)).toBe(true);
    expect(rows.some((r) => !r.has_example)).toBe(true);
  });

  it("D4 HW-10 NOTI-02 제출됨 숙제: PM의 연습 영상 제출, 텍스트·시점 피드백, 읽지 않은 feedback_added 알림(payload.submission_id)", async () => {
    const subs = (
      await db.query<{ id: string }>(
        `select s.id from public.submissions s join public.videos v on v.id = s.video_id
          where s.student_id = $1 and v.purpose = 'practice' and v.owner_id = $1`,
        [PM.id],
      )
    ).rows;
    expect(subs.length).toBeGreaterThan(0);
    let ok = false;
    for (const { id } of subs) {
      const text = await count(
        db,
        `select 1 from public.feedback_comments where submission_id = $1 and at_sec is null`,
        [id],
      );
      const timed = await count(
        db,
        `select 1 from public.feedback_comments where submission_id = $1 and at_sec is not null`,
        [id],
      );
      const noti = await count(
        db,
        `select 1 from public.notifications
          where user_id = $1 and type = 'feedback_added' and read_at is null and payload ->> 'submission_id' = $2`,
        [PM.id, id],
      );
      if (text > 0 && timed > 0 && noti > 0) ok = true;
    }
    expect(ok).toBe(true);
  });

  // ---- D6 ----
  it("D6 AUTH-09 PM의 user_private_profiles·user_account_records를 만들지 않는다", async () => {
    expect(
      await count(db, `select 1 from public.user_private_profiles where user_id = $1`, [PM.id]),
    ).toBe(0);
    expect(
      await count(db, `select 1 from public.user_account_records where user_id = $1`, [PM.id]),
    ).toBe(0);
  });

  it("D6 카카오 프로필 값(이름·이메일·전화·카카오 id)이 public 스키마 어디에도 복사되지 않는다", async () => {
    const tables = (
      await db.query<{ table_name: string }>(
        `select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`,
      )
    ).rows;
    for (const { table_name } of tables) {
      const rows = (await db.query(`select * from public.${table_name}`)).rows;
      const text = JSON.stringify(rows);
      for (const value of [PM.name, PM.email, PM.phone, PM.kakaoSub]) {
        expect(text.includes(value), `${table_name}에 ${value}`).toBe(false);
      }
    }
  });

  it("D6 가짜 사용자의 개인정보 행은 seed.sql처럼 명백한 가짜 값이다(실명에 '가짜' 또는 '더미')", async () => {
    const rows = (
      await db.query<{ legal_name: string }>(`select legal_name from public.user_private_profiles`)
    ).rows;
    for (const r of rows) expect(r.legal_name).toMatch(/가짜|더미/);
  });

  // ---- D7 ----
  it("D7 다시 적용해도 오류 없이 끝나고 행이 늘지 않는다", async () => {
    const sql = dummyFile().sql;
    const before = await dummyFootprint(db);
    expect(await errorOf(() => applySql(db, sql))).toBeNull();
    expect(await dummyFootprint(db)).toEqual(before);
  });

  it("D7 시간이 흐른 뒤 다시 적용하면 마감 임박·마감 지남·다가오는 레슨이 적용 시각 기준으로 다시 맞춰진다", async () => {
    const sql = dummyFile().sql;
    // 30일이 지난 것처럼 PM의 숙제 마감·회차 시각을 모두 30일 앞으로 당긴다
    await db.exec(`
      update public.homeworks h set due_at = due_at - interval '30 days'
       where exists (select 1 from public.homework_targets t where t.homework_id = h.id and t.student_id = '${PM.id}');
      update public.lesson_sessions s set starts_at = starts_at - interval '30 days', ends_at = ends_at - interval '30 days'
       where exists (select 1 from public.session_attendees a where a.session_id = s.id and a.student_id = '${PM.id}');
    `);
    const upcoming = () =>
      count(
        db,
        `select 1 from public.session_attendees a join public.lesson_sessions s on s.id = a.session_id
          where a.student_id = $1 and s.starts_at > now() and s.status = 'scheduled'`,
        [PM.id],
      );
    const dueSoon = async () => {
      const rows = (
        await db.query<{ due_at: Date; submission_count: number }>(pmHomeworks, [PM.id])
      ).rows;
      const now = Date.now();
      return rows.some((r) => {
        const left = new Date(r.due_at).getTime() - now;
        return Number(r.submission_count) === 0 && left > 0 && left <= 24 * 3_600_000;
      });
    };
    // 준비 상태: 당긴 뒤에는 마감 임박이 없다
    expect(await dueSoon()).toBe(false);
    expect(await errorOf(() => applySql(db, sql))).toBeNull();
    expect(await dueSoon()).toBe(true);
    expect(await upcoming()).toBeGreaterThan(0);
  });
});

// ===========================================================================
// D4: 닉네임은 고정 더미 값 (다른 PM id로 적용해도 같다)
// ===========================================================================

describe("#63 D4 PM 닉네임은 고정 더미 값", () => {
  it("D4 서로 다른 카카오 사용자에게 적용해도 PM users.nickname이 같다", async () => {
    const a = await freshDb([PM]);
    const b = await freshDb([OTHER_KAKAO]);
    try {
      await applySql(a, dummyFile().sql);
      await applySql(b, dummyFile().sql);
      const na = await one<{ nickname: string }>(
        a,
        `select nickname from public.users where id = $1`,
        [PM.id],
      );
      const nb = await one<{ nickname: string }>(
        b,
        `select nickname from public.users where id = $1`,
        [OTHER_KAKAO.id],
      );
      expect(na?.nickname).toBeTruthy();
      expect(nb?.nickname).toBe(na?.nickname);
    } finally {
      await a.close();
      await b.close();
    }
  }, 120_000);
});

// ===========================================================================
// D5: 카카오 identity 0개·2개면 멈춘다, 파일 밖에서 id 지정
// ===========================================================================

describe("#63 D5 카카오 identity가 정확히 1명이 아니면 아무것도 넣지 않고 멈춘다", () => {
  it.each([
    ["0명", [] as Kakao[], "0"],
    ["2명", [PM, OTHER_KAKAO] as Kakao[], "2"],
  ])(
    "AUTH-09 카카오 identity %s → 오류(개수만, id·이메일 없음), 더미 행 0",
    async (_label, users, n) => {
      const sql = dummyFile().sql;
      const db = await freshDb(users);
      try {
        const error = await errorOf(() => applySql(db, sql));
        expect(error, "오류로 멈춘다").not.toBeNull();
        const message = error?.message ?? "";
        expect(message).toContain(n);
        expect(UUID.test(message), "오류 메시지에 사용자 id가 없다").toBe(false);
        for (const u of [PM, OTHER_KAKAO]) {
          expect(message.includes(u.email)).toBe(false);
          expect(message.includes(u.name)).toBe(false);
        }
        expect(await dummyFootprint(db)).toEqual(EMPTY_FOOTPRINT);
        expect(await count(db, `select 1 from public.users where id = $1`, [BYSTANDER.id])).toBe(1);
      } finally {
        await db.close();
      }
    },
    120_000,
  );

  it("D5 2명일 때 README의 한 줄로 id를 파일 밖에서 넣으면 그 사람으로 적용된다", async () => {
    const db = await freshDb([PM, OTHER_KAKAO]);
    try {
      const sql = `${overrideLine(OTHER_KAKAO.id)}\n${dummyFile().sql}`;
      expect(await errorOf(() => applySql(db, sql))).toBeNull();
      const chosen = await one<{ role: string } | undefined>(
        db,
        `select role from public.users where id = $1`,
        [OTHER_KAKAO.id],
      );
      expect(chosen?.role).toBe("student");
      expect(await count(db, `select 1 from public.users where id = $1`, [PM.id])).toBe(0);
    } finally {
      await db.close();
    }
  }, 120_000);
});

// ===========================================================================
// D7: 한 트랜잭션 — 중간에 실패하면 아무것도 남지 않는다
// ===========================================================================

describe("#63 D7 중간에 실패하면 아무것도 남지 않는다", () => {
  it("D7 알림 insert가 실패하도록 만든 DB에 적용하면 오류가 나고 더미 행이 하나도 남지 않는다", async () => {
    const sql = dummyFile().sql;
    const db = await freshDb([PM]);
    try {
      // 테스트 DB에만 거는 실패 장치(마이그레이션이 아니다): notifications insert를 막는다
      await db.exec(`
        create function public.qa63_fail() returns trigger language plpgsql as $$
        begin raise exception 'qa63 강제 실패'; end $$;
        create trigger qa63_fail before insert on public.notifications
          for each row execute function public.qa63_fail();
      `);
      const error = await errorOf(() => applySql(db, sql));
      expect(error?.message ?? "").toContain("qa63 강제 실패");
      expect(await dummyFootprint(db)).toEqual(EMPTY_FOOTPRINT);
      expect(await count(db, `select 1 from public.regions`)).toBe(0);
    } finally {
      await db.close();
    }
  }, 120_000);
});

// ===========================================================================
// D2: 같은 이름 지역이 이미 있어도(나중의 전국 시·군·구 마이그레이션) 충돌 없이 그 행에 붙는다
// ===========================================================================

describe("#63 D2 지역이 이미 있으면 새로 만들지 않고 그 행을 쓴다", () => {
  it("TRN-08 같은 (시·도, 시·군·구) 지역이 다른 id로 있어도 적용되고 지역 행이 늘지 않는다", async () => {
    const sql = dummyFile().sql;
    const db = await freshDb([PM]);
    const probe = await freshDb([PM]);
    try {
      // 더미가 쓰는 지역 이름을 먼저 알아낸다(빈 DB에 적용해 본다)
      await applySql(probe, dummyFile().sql);
      const names = (
        await probe.query<{ sido: string; sigungu: string }>(
          `select sido, sigungu from public.regions order by 1, 2`,
        )
      ).rows;
      expect(names.length).toBeGreaterThanOrEqual(3);
      // 같은 이름을 큰 id로 미리 넣는다(전국 목록 마이그레이션 흉내)
      let id = 9001;
      for (const r of names) {
        await db.query(
          `insert into public.regions (id, sido, sigungu) overriding system value values ($1, $2, $3)`,
          [id++, r.sido, r.sigungu],
        );
      }
      expect(await errorOf(() => applySql(db, sql))).toBeNull();
      expect(await count(db, `select 1 from public.regions`)).toBe(names.length);
      expect(
        await count(
          db,
          `select 1 from public.trainer_profiles where region_id is not null and region_id < 9001`,
        ),
      ).toBe(0);
    } finally {
      await db.close();
      await probe.close();
    }
  }, 120_000);
});

// ===========================================================================
// D8: 더미 데이터만 지우기
// ===========================================================================

describe("#63 D8 더미 데이터만 지우면 PM은 '가입 이어서 하기'로 돌아간다", () => {
  it("AUTH-02 지우는 SQL을 적용하면 PM users 행·가짜 트레이너·숙제·후기·알림이 없어지고 기존 사용자는 남는다", async () => {
    const sql = dummyFile().sql;
    const cleanup = cleanupSql();
    const db = await freshDb([PM]);
    try {
      await applySql(db, sql);
      expect(await count(db, `select 1 from public.users where id = $1`, [PM.id])).toBe(1);
      expect(await errorOf(() => applySql(db, cleanup))).toBeNull();
      expect(await count(db, `select 1 from public.users where id = $1`, [PM.id])).toBe(0);
      expect(await dummyFootprint(db)).toEqual(EMPTY_FOOTPRINT);
      expect(await count(db, `select 1 from public.users where id = $1`, [BYSTANDER.id])).toBe(1);
      // PM의 auth 사용자·identity는 지우지 않는다(로그인은 그대로)
      expect(await count(db, `select 1 from auth.users where id = $1`, [PM.id])).toBe(1);
      // 지운 뒤 다시 적용할 수 있다
      expect(await errorOf(() => applySql(db, sql))).toBeNull();
    } finally {
      await db.close();
    }
  }, 120_000);

  // #83: 피드백 insert 뒤 트리거가 알림을 만든다. 적용은 더미 알림 한 줄만 남기고,
  // PM이 읽은 뒤 더미 제출에 코멘트가 더 달려 생긴 알림(id는 더미가 아님)도 지우기 SQL이 지운다. 남의 알림은 남는다.
  it("#83 NOTI-02 적용 뒤 PM 알림은 한 줄, 읽은 뒤 생긴 트리거 알림도 지우고 기존 사용자 알림은 남긴다", async () => {
    const sql = dummyFile().sql;
    const cleanup = cleanupSql();
    const db = await freshDb([PM]);
    const feedbackNotis = `select 1 from public.notifications where user_id = $1 and type = 'feedback_added'`;
    try {
      await applySql(db, sql);
      expect(await count(db, feedbackNotis, [PM.id])).toBe(1);
      // 다시 적용해도 한 줄
      await applySql(db, sql);
      expect(await count(db, feedbackNotis, [PM.id])).toBe(1);
      const sub = await one<{ submission_id: string }>(
        db,
        `select payload->>'submission_id' as submission_id from public.notifications where user_id = $1 and type = 'feedback_added'`,
        [PM.id],
      );
      await db.query(`update public.notifications set read_at = now() where user_id = $1`, [PM.id]);
      await db.query(
        `insert into public.feedback_comments (id, submission_id, author_id, body)
         select '00000000-0000-4063-a083-000000000001', s.id, h.trainer_id, '83 읽은 뒤 코멘트'
           from public.submissions s join public.homeworks h on h.id = s.homework_id where s.id = $1`,
        [sub.submission_id],
      );
      expect(await count(db, feedbackNotis, [PM.id])).toBe(2);
      await db.query(
        `insert into public.notifications (user_id, type, payload) values ($1, 'feedback_added', $2)`,
        [BYSTANDER.id, JSON.stringify({ submission_id: "00000000-0000-4000-8083-0000000000ff" })],
      );
      expect(await errorOf(() => applySql(db, cleanup))).toBeNull();
      expect(
        await count(db, `select 1 from public.notifications where user_id <> $1`, [BYSTANDER.id]),
      ).toBe(0);
      expect(
        await count(db, `select 1 from public.notifications where user_id = $1`, [BYSTANDER.id]),
      ).toBe(1);
      expect(await count(db, `select 1 from public.feedback_comments`)).toBe(0);
    } finally {
      await db.close();
    }
  }, 120_000);

  // #84: 수강권 트리거가 더미 트레이너의 단체 채팅방(id가 더미가 아님)과 PM 참여 행을 만든다. PM이 앱에서 1:1 대화를 열고
  // 메시지를 보낸 뒤에도 지우기 SQL이 오류 없이 지우고, 더미·PM과 상관없는 사람끼리의 대화는 남긴다(D8 "더미가 넣은 행만").
  it("#84 CHAT-01 DM-01 트리거가 만든 단체 채팅방·PM의 1:1 대화·메시지까지 지우고 더미와 상관없는 대화는 남긴다", async () => {
    const sql = dummyFile().sql;
    const cleanup = cleanupSql();
    const db = await freshDb([PM]);
    const OTHER = "00000000-0000-4000-8063-00000000d00a";
    const OTHER_ROOM = "00000000-0000-4000-8063-00000000d0a1";
    try {
      await applySql(db, sql);
      // 트리거가 만든 PM의 단체 채팅방(더미 트레이너, 끝나지 않은 수강권)
      const group = await one<{ room_id: string; trainer_id: string } | undefined>(
        db,
        `select r.id as room_id, r.trainer_id from public.chat_rooms r
           join public.chat_members m on m.room_id = r.id and m.user_id = $1 and m.left_at is null
          where r.type = 'group' order by r.created_at limit 1`,
        [PM.id],
      );
      expect(group).toBeDefined();
      // PM이 단체 방에 보낸 메시지, PM ↔ 더미 트레이너 1:1 대화와 메시지(앱에서 연 것: id가 더미가 아님)
      await db.query(
        `insert into public.messages (room_id, sender_id, kind, body) values ($1, $2, 'text', '84 단체 방 인사')`,
        [group?.room_id, PM.id],
      );
      const direct = await one<{ id: string }>(
        db,
        `insert into public.chat_rooms (type, trainer_id) values ('direct', null) returning id`,
      );
      await db.query(
        `insert into public.chat_members (room_id, user_id, member_role) values ($1, $2, 'member'), ($1, $3, 'member')`,
        [direct.id, PM.id, group?.trainer_id],
      );
      await db.query(
        `insert into public.messages (room_id, sender_id, kind, body) values ($1, $2, 'text', '84 문의'), ($1, $3, 'text', '84 답')`,
        [direct.id, PM.id, group?.trainer_id],
      );
      // 더미와 상관없는 두 사람의 1:1 대화
      await db.exec(`
        insert into auth.users (id, email) values ('${OTHER}', 'qa63-other84@example.test');
        insert into public.users (id, role, nickname) values ('${OTHER}', 'student', '큐에이팔사다른사람');
        insert into public.chat_rooms (id, type, trainer_id) values ('${OTHER_ROOM}', 'direct', null);
        insert into public.chat_members (room_id, user_id, member_role)
          values ('${OTHER_ROOM}', '${BYSTANDER.id}', 'member'), ('${OTHER_ROOM}', '${OTHER}', 'member');
        insert into public.messages (room_id, sender_id, kind, body) values ('${OTHER_ROOM}', '${OTHER}', 'text', '84 남의 대화');
      `);

      expect(await errorOf(() => applySql(db, cleanup))).toBeNull();
      expect(await count(db, `select 1 from public.users where id = $1`, [PM.id])).toBe(0);
      expect(await dummyFootprint(db)).toEqual({ ...EMPTY_FOOTPRINT, users: 1 });
      // 남은 채팅은 더미와 상관없는 대화 하나뿐이다
      expect(await count(db, `select 1 from public.chat_rooms`)).toBe(1);
      expect(await count(db, `select 1 from public.chat_rooms where id = $1`, [OTHER_ROOM])).toBe(
        1,
      );
      expect(await count(db, `select 1 from public.chat_members`)).toBe(2);
      expect(
        await count(db, `select 1 from public.messages where room_id = $1`, [OTHER_ROOM]),
      ).toBe(1);
      expect(await count(db, `select 1 from public.messages`)).toBe(1);
      // 다시 실행해도 오류가 없고, 다시 적용하면 트리거가 단체 채팅방을 다시 만든다
      expect(await errorOf(() => applySql(db, cleanup))).toBeNull();
      expect(await errorOf(() => applySql(db, sql))).toBeNull();
      expect(
        await count(
          db,
          `select 1 from public.chat_members m join public.chat_rooms r on r.id = m.room_id
            where r.type = 'group' and m.user_id = $1 and m.left_at is null`,
          [PM.id],
        ),
      ).toBeGreaterThan(0);
    } finally {
      await db.close();
    }
  }, 120_000);

  // #85: homework_targets insert 뒤 트리거가 PM에게 homework_created 알림을 만든다(id는 더미가 아님). 앱에서 PM이 기기 토큰을
  // 등록하고 서버가 알림을 푸시로 보낸(notification_pushes) 뒤에도 지우기 SQL이 오류 없이 지우고, 기존 사용자의 토큰·알림·표시는 남긴다.
  it("#85 NOTI-01 NOTI-02 HW-01 트리거가 만든 숙제 알림·PM 기기 토큰·푸시 표시까지 지우고 기존 사용자 것은 남긴다", async () => {
    const sql = dummyFile().sql;
    const cleanup = cleanupSql();
    const db = await freshDb([PM]);
    const hwNotis = `select 1 from public.notifications n
       join public.homework_targets t on t.homework_id = (n.payload->>'homework_id')::uuid and t.student_id = n.user_id
      where n.user_id = $1 and n.type = 'homework_created'`;
    try {
      await applySql(db, sql);
      const targets = await count(
        db,
        `select 1 from public.homework_targets where student_id = $1`,
        [PM.id],
      );
      expect(targets).toBeGreaterThan(0);
      // 대상 연결마다 하나, payload는 { homework_id }
      expect(await count(db, hwNotis, [PM.id])).toBe(targets);
      expect(
        await count(
          db,
          `select 1 from public.notifications where user_id = $1 and type = 'homework_created'`,
          [PM.id],
        ),
      ).toBe(targets);
      // 다시 적용해도 늘지 않는다
      await applySql(db, sql);
      expect(await count(db, hwNotis, [PM.id])).toBe(targets);
      // PM 기기 토큰, PM 알림의 푸시 표시(서버가 쓴 것)
      await db.query(
        `insert into public.push_tokens (user_id, token, platform) values ($1, 'ExponentPushToken[qa63-pm]', 'ios')`,
        [PM.id],
      );
      await db.query(
        `insert into public.notification_pushes (notification_id) select id from public.notifications where user_id = $1`,
        [PM.id],
      );
      // 기존 사용자의 토큰·알림·표시
      await db.query(
        `insert into public.push_tokens (user_id, token, platform) values ($1, 'ExponentPushToken[qa63-bystander]', 'android')`,
        [BYSTANDER.id],
      );
      const kept = await one<{ id: string }>(
        db,
        `insert into public.notifications (user_id, type, payload) values ($1, 'schedule_set', '{}') returning id`,
        [BYSTANDER.id],
      );
      await db.query(`insert into public.notification_pushes (notification_id) values ($1)`, [
        kept.id,
      ]);

      expect(await errorOf(() => applySql(db, cleanup))).toBeNull();
      expect(await count(db, `select 1 from public.users where id = $1`, [PM.id])).toBe(0);
      // 기존 사용자(BYSTANDER)는 dummyFootprint에서 빠진다. 이 테스트에는 다른 사람이 없어 users는 0, 남는 알림은 BYSTANDER 것 하나
      expect(await dummyFootprint(db)).toEqual({ ...EMPTY_FOOTPRINT, notifications: 1 });
      expect(await count(db, `select 1 from public.users where id = $1`, [BYSTANDER.id])).toBe(1);
      expect(await count(db, `select 1 from public.push_tokens`)).toBe(1);
      expect(
        await count(db, `select 1 from public.push_tokens where user_id = $1`, [BYSTANDER.id]),
      ).toBe(1);
      expect(await count(db, `select 1 from public.notification_pushes`)).toBe(1);
      expect(
        await count(db, `select 1 from public.notification_pushes where notification_id = $1`, [
          kept.id,
        ]),
      ).toBe(1);
      expect(await errorOf(() => applySql(db, cleanup))).toBeNull();
    } finally {
      await db.close();
    }
  }, 120_000);
});
