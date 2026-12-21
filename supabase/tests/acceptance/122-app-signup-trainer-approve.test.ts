// 인수 테스트: 이슈 #122 — 테스트 프로젝트에서 앱으로 가입한 트레이너 승인하기
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #122 범위·정한 것 1~6·완료 조건 18줄 (기획), supabase/ops/trainer-approve.sql(#80 승인 규칙),
//       #107 app-signup-cleanup.sql(앱으로 가입한 PM 찾기·모드 파일이면 cleanup 이름으로 멈춤), #79 모드 파일.
//
// 계약
//   supabase/test-project/app-signup-trainer-approve.sql
//   - 첫 20줄에 "테스트 프로젝트 전용"·"운영 금지". insert into·delete from이 없다. identity_data·raw_user_meta_data를
//     읽지 않고 auth.identities에서 provider = 'kakao'로 PM을 찾는다(정확히 1명, 아니면 "지금 n명"으로 멈춤).
//     README의 `set local vocals.dummy_pm_user_id` 한 줄로 파일 밖에서 PM을 고를 수 있다.
//   - 앱으로 가입한(complete-signup) pending 트레이너 PM을 approved로 바꾼다. approved_at은 DB 트리거가 넣는다.
//     link_slug·프로필 내용·listed·is_pilot(false 그대로)·사업자 정보·users 행은 바꾸지 않는다. 수강·수강권·상품을 만들지 않는다.
//   - 이미 approved면 아무것도 바꾸지 않고 오류 없이 끝난다(approved_at 그대로).
//   - 멈춤(아무것도 바뀌지 않음): display_name 비었거나 공백뿐, region_id 없음, rejected·suspended, 탈퇴(withdrawn),
//     가입 중(users 행 없음), 학생·운영자, 모드 파일 상태(오류에 그 모드의 cleanup 파일 이름), 카카오 0명·2명 이상.
//     오류 메시지에 사용자 id·닉네임·카카오 값이 없다.
//   - 되돌리기: app-signup-cleanup.sql이 승인한 PM을 가입 중(C-04)으로 되돌리고, 다시 가입·채움·적용하면 다시 approved.
// 로컬 적용 순서: shim → 마이그레이션 전체(seed 없이) → 가짜 카카오 identity → 앱 가입(complete-signup core)
//               → T-03 이름·지역 저장(앱 클라이언트, RLS) → 이 파일 (#79 D3·#107과 같다)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { Transaction } from "@electric-sql/pglite";
import * as shared from "@vocals/shared";
import { describe, expect, it } from "vitest";
import { completeSignup } from "../../functions/complete-signup/core.ts";
import { SUPABASE_DIR, anon, applyAll, queryAs } from "../helpers/db.ts";

const REPO_DIR = join(SUPABASE_DIR, "..");
const TP_DIR = join(SUPABASE_DIR, "test-project");
const OPS_DIR = join(SUPABASE_DIR, "ops");
const README = join(SUPABASE_DIR, "README.md");
const FILE = "app-signup-trainer-approve.sql";
const CLEANUP = "app-signup-cleanup.sql";
const HEADER = ["테스트 프로젝트 전용", "운영 금지"];

/** 가짜 PM(카카오 identity) — 실제 사람 값이 아니다 */
const PM = {
  id: "00000000-0000-4000-8122-00000000d001",
  email: "qa122-pm-kakao@example.test",
  name: "큐에이백이십이실명",
  phone: "01012212201",
  kakaoSub: "1220000001",
  nickname: "큐에이122트레이너",
  displayName: "큐에이122활동명",
} as const;
const OTHER_KAKAO = {
  id: "00000000-0000-4000-8122-00000000d002",
  email: "qa122-other-kakao@example.test",
  name: "큐에이백이십이다른사람",
  phone: "01012212202",
  kakaoSub: "1220000002",
  nickname: "큐에이122다른트레이너",
  displayName: "큐에이122다른활동명",
} as const;
type Kakao = typeof PM | typeof OTHER_KAKAO;
/** 카카오가 아닌 다른 사용자(학생 1명, 앱으로 가입한 pending 트레이너 1명) */
const BYSTANDER = "00000000-0000-4000-8122-00000000d009";
const OTHER_PENDING = "00000000-0000-4000-8122-00000000d008";
/** 오류 메시지에 나오면 안 되는 PM 값 */
const SECRETS = [
  PM.id,
  PM.email,
  PM.name,
  PM.phone,
  PM.kakaoSub,
  PM.nickname,
  PM.displayName,
  OTHER_KAKAO.id,
  OTHER_KAKAO.kakaoSub,
  OTHER_KAKAO.nickname,
];

// ---------------------------------------------------------------------------
// 파일
// ---------------------------------------------------------------------------

function read(name: string): string {
  const path = join(TP_DIR, name);
  if (!existsSync(path))
    throw new Error(`${relative(REPO_DIR, path)}이(가) 없다 (이슈 #122 계약 파일 이름)`);
  return readFileSync(path, "utf8");
}
const head = (sql: string) => sql.split("\n").slice(0, 20).join("\n");
const readme = () => readFileSync(README, "utf8");
/** SQL 주석을 뺀 본문(머리말 설명에 단어가 나와도 판정하지 않는다) */
const code = (sql: string) =>
  sql
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((l) => l.replace(/--.*$/, ""))
    .join("\n");
function overrideLine(userId: string): string {
  for (const m of readme().matchAll(/```\w*\n([\s\S]*?)```/g)) {
    for (const line of (m[1] ?? "").split("\n")) {
      const setLocal = line.match(/^\s*set\s+local\s+([\w.]+)\s*(=|to)\s*'[^']*'\s*;?\s*$/i);
      if (setLocal) return `set local ${setLocal[1]} = '${userId}';`;
    }
  }
  throw new Error(
    "supabase/README.md 코드 블록에 PM id를 넣는 `set local <이름> = '<값>'` 줄이 없다",
  );
}

// ---------------------------------------------------------------------------
// 로컬 DB
// ---------------------------------------------------------------------------

let regionId = 0;

async function freshDb(kakaoUsers: Kakao[] = [PM]): Promise<PGlite> {
  const db = new PGlite();
  await applyAll(db, { seed: false });
  const region = await db.query<{ id: number }>(
    `insert into public.regions (sido, sigungu) values ('큐에이시', '백이십이구') returning id`,
  );
  regionId = region.rows[0]?.id ?? 0;
  await db.exec(`
    insert into auth.users (id, email) values
      ('${BYSTANDER}', 'qa122-bystander@example.test'),
      ('${OTHER_PENDING}', 'qa122-other-pending@example.test');
    insert into public.users (id, role, nickname) values ('${BYSTANDER}', 'student', '큐에이122기존학생');
  `);
  for (const k of kakaoUsers) {
    await db.query(`insert into auth.users (id, email) values ($1, $2)`, [k.id, k.email]);
    await db.query(
      `insert into auth.identities (user_id, provider, provider_id, identity_data) values ($1, 'kakao', $2, $3::jsonb)`,
      [
        k.id,
        k.kakaoSub,
        JSON.stringify({ sub: k.kakaoSub, name: k.name, email: k.email, phone_number: k.phone }),
      ],
    );
  }
  return db;
}

type Sql = { query<R>(text: string, params?: unknown[]): Promise<{ rows: R[] }> };
async function rowsOf<R>(t: Transaction, text: string, params: unknown[]) {
  return { rows: (await t.query<R>(text, params)).rows };
}
/** 서버 함수가 쓰는 연결(service role, 커밋한다) — #107과 같다 */
function serviceDb(db: PGlite) {
  return {
    query: <R>(text: string, params: unknown[] = []) =>
      db.transaction(async (t) => {
        await t.exec("set local role service_role");
        return rowsOf<R>(t, text, params);
      }),
    transaction: <T>(fn: (tx: Sql) => Promise<T>) =>
      db.transaction(async (t) => {
        await t.exec("set local role service_role");
        return fn({
          query: <R>(text: string, params: unknown[] = []) => rowsOf<R>(t, text, params),
        });
      }),
  };
}
/** 앱(그 사용자로 로그인한 클라이언트)이 하는 쓰기. 커밋한다 */
async function asApp(db: PGlite, userId: string, fn: (t: Transaction) => Promise<void>) {
  await db.transaction(async (t) => {
    await t.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ role: "authenticated", sub: userId }),
    ]);
    await t.exec("set local role authenticated");
    await fn(t);
  });
}

/** C-04 → T-01 트레이너 가입 신청(complete-signup). 앱으로 가입한 PM 모양(#79 A4) */
async function signUpTrainer(db: PGlite, userId: string, nickname: string): Promise<void> {
  const result = await completeSignup(
    { db: serviceDb(db) },
    { callerId: userId, body: { role: "trainer", nickname, business_type: "individual" } },
  );
  expect(result, "complete-signup 트레이너 가입").toEqual({ ok: true });
}
async function signUpStudent(db: PGlite, userId: string, nickname: string): Promise<void> {
  const result = await completeSignup(
    { db: serviceDb(db) },
    { callerId: userId, body: { role: "student", nickname } },
  );
  expect(result, "complete-signup 학생 가입").toEqual({ ok: true });
}
/** T-03에서 이름·지역을 채운다(앱 클라이언트, RLS) */
async function fillProfile(
  db: PGlite,
  userId: string,
  values: { display_name?: string | null; region?: boolean } = {},
): Promise<void> {
  const displayName = "display_name" in values ? values.display_name : PM.displayName;
  await asApp(db, userId, async (t) => {
    await t.query(
      `update public.trainer_profiles set display_name = $2, region_id = $3 where user_id = $1`,
      [userId, displayName, values.region === false ? null : regionId],
    );
  });
}
/** 앱으로 가입하고 이름·지역을 채운 pending PM */
async function readyPm(db: PGlite, k: Kakao = PM): Promise<void> {
  await signUpTrainer(db, k.id, k.nickname);
  await fillProfile(db, k.id, { display_name: k.displayName });
}
/** 카카오가 아닌, 앱으로 가입하고 이름·지역을 채운 다른 pending 트레이너 */
async function otherPendingTrainer(db: PGlite): Promise<void> {
  await signUpTrainer(db, OTHER_PENDING, "큐에이122대기트레이너");
  await fillProfile(db, OTHER_PENDING, { display_name: "큐에이122대기활동명" });
}

async function applySql(db: PGlite, sql: string, pmOverride?: string): Promise<void> {
  try {
    if (pmOverride) await db.exec(`begin;\n${overrideLine(pmOverride)}\n${sql}\ncommit;`);
    else await db.exec(sql);
  } catch (error) {
    try {
      await db.exec("rollback");
    } catch {
      // 열린 트랜잭션이 없으면 그대로 둔다
    }
    throw error;
  }
}
async function errorOf(fn: () => Promise<unknown>): Promise<string | null> {
  try {
    await fn();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
async function count(db: PGlite, sql: string, params: unknown[] = []): Promise<number> {
  const r = await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params);
  return Number(r.rows[0]?.n ?? 0);
}
async function one<T>(db: PGlite, sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await db.query<T>(sql, params)).rows[0];
}

/** public 표 전부와 auth 사용자·identity의 내용 요약(행 내용까지 같은지 본다) */
async function digest(db: PGlite, except: string[] = []): Promise<Record<string, string>> {
  const tables = await db.query<{ name: string }>(
    `select c.relname as name from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1`,
  );
  const out: Record<string, string> = {};
  for (const { name } of tables.rows) {
    if (except.includes(name)) continue;
    const r = await db.query<{ h: string }>(
      `select count(*) || ':' || md5(coalesce(string_agg(t::text, '|' order by t::text), '')) as h
         from public.${name} t`,
    );
    out[name] = r.rows[0]?.h ?? "";
  }
  for (const name of ["users", "identities"]) {
    const r = await db.query<{ h: string }>(
      `select count(*) || ':' || md5(coalesce(string_agg(t::text, '|' order by t::text), '')) as h
         from auth.${name} t`,
    );
    out[`auth.${name}`] = r.rows[0]?.h ?? "";
  }
  return out;
}
async function tableCounts(db: PGlite): Promise<Record<string, number>> {
  const tables = await db.query<{ name: string }>(
    `select c.relname as name from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1`,
  );
  const out: Record<string, number> = {};
  for (const { name } of tables.rows) out[name] = await count(db, `select 1 from public.${name}`);
  out["auth.users"] = await count(db, `select 1 from auth.users`);
  out["auth.identities"] = await count(db, `select 1 from auth.identities`);
  return out;
}

type Profile = {
  approval_status: string;
  approved_at: Date | null;
  [key: string]: unknown;
};
async function profileOf(db: PGlite, id: string = PM.id): Promise<Profile | undefined> {
  const r = await one<{ j: Profile }>(
    db,
    `select to_jsonb(tp) as j from public.trainer_profiles tp where tp.user_id = $1`,
    [id],
  );
  return r?.j;
}
async function approvalOf(db: PGlite, id: string = PM.id): Promise<string | null> {
  return (await profileOf(db, id))?.approval_status ?? null;
}
async function rowJson(db: PGlite, sql: string, params: unknown[]): Promise<unknown> {
  return (await one<{ j: unknown }>(db, sql, params))?.j ?? null;
}

/** PM 행으로 공유 규칙 landingScreen(#79 B3)을 부른다. 학생 없는 트레이너(수강 관계 0개) */
async function landingOf(db: PGlite, id: string = PM.id): Promise<string> {
  const fn = (shared as unknown as Record<string, unknown>).landingScreen;
  if (typeof fn !== "function") throw new Error("@vocals/shared에 landingScreen이 없다");
  const s = await one<{ role: string; status: string; approval_status: string | null }>(
    db,
    `select u.role::text, u.status::text, tp.approval_status::text
       from public.users u left join public.trainer_profiles tp on tp.user_id = u.id
      where u.id = $1`,
    [id],
  );
  const enrollments = await count(
    db,
    `select 1 from public.enrollments where trainer_id = $1 or student_id = $1`,
    [id],
  );
  return (fn as (i: unknown) => string)({
    hasSession: true,
    user: s ? { role: s.role, status: s.status } : null,
    enrollmentCount: enrollments,
    trainerApproval: s?.approval_status ?? null,
  });
}
/** "가입 중": auth 사용자·카카오 identity는 있고 public 행은 없다(C-04) */
async function expectSigningUp(db: PGlite, id: string = PM.id): Promise<void> {
  expect(await count(db, `select 1 from auth.users where id = $1`, [id])).toBe(1);
  expect(await count(db, `select 1 from auth.identities where user_id = $1`, [id])).toBe(1);
  expect(await count(db, `select 1 from public.users where id = $1`, [id])).toBe(0);
  expect(
    await count(db, `select 1 from public.user_account_records where user_id = $1`, [id]),
  ).toBe(0);
  expect(await count(db, `select 1 from public.trainer_profiles where user_id = $1`, [id])).toBe(0);
  expect(
    await count(db, `select 1 from public.trainer_business_profiles where trainer_id = $1`, [id]),
  ).toBe(0);
  expect(await landingOf(db, id)).toBe("C-04");
}
/** 멈췄는지: 오류가 나고, 아무것도 바뀌지 않고, 오류에 PM 값이 없다 */
async function expectStops(db: PGlite, pmOverride?: string): Promise<string> {
  const sql = read(FILE); // 파일이 없으면 여기서 실패한다(없는 파일의 오류를 "멈춤"으로 세지 않는다)
  const before = await digest(db);
  const error = await errorOf(() => applySql(db, sql, pmOverride));
  expect(error, "오류로 멈춰야 한다").not.toBeNull();
  expect(await digest(db)).toEqual(before);
  for (const secret of SECRETS) expect(error ?? "", `오류에 ${secret}`).not.toContain(secret);
  return error ?? "";
}

// ===========================================================================
// 파일 계약 (정적 검사)
// ===========================================================================

describe("#122 파일 계약", () => {
  it(`AUTH-05 supabase/test-project/${FILE}이 있고 첫 20줄에 테스트 프로젝트 전용·운영 금지가 있다`, () => {
    const h = head(read(FILE));
    for (const word of HEADER) expect(h.includes(word), word).toBe(true);
  });

  it("AUTH-02 insert into·delete from이 없고, identity_data·raw_user_meta_data를 읽지 않으며 auth.identities에서 provider = 'kakao'로 PM을 찾는다", () => {
    const sql = read(FILE);
    const body = code(sql);
    expect(/\binsert\s+into\b/i.test(body), "insert into").toBe(false);
    expect(/\bdelete\s+from\b/i.test(body), "delete from").toBe(false);
    expect(/identity_data/i.test(sql), "identity_data").toBe(false);
    expect(/raw_user_meta_data/i.test(sql), "raw_user_meta_data").toBe(false);
    expect(/auth\.identities/i.test(body), "auth.identities").toBe(true);
    expect(/provider\s*=\s*'kakao'/i.test(body), "provider = 'kakao'").toBe(true);
  });

  it("ADM-01 supabase/ops/ 파일은 이 이슈에서 바뀌지 않고, 로컬 DB 준비(pnpm db:reset)·config.toml·package.json·CI가 이 파일을 부르지 않는다", () => {
    // ops: main과 갈라진 뒤 #122 커밋이 supabase/ops/를 건드리지 않았다
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", REPO_DIR, ...args], { encoding: "utf8" }).trim();
    let base: string;
    try {
      base = git("merge-base", "HEAD", "origin/main");
    } catch {
      base = git("merge-base", "HEAD", "main");
    }
    const touched = git(
      "log",
      "--format=%h %s",
      "-E",
      "--grep=(^|[^0-9])122([^0-9]|$)",
      `${base}..HEAD`,
      "--",
      "supabase/ops",
    );
    expect(touched, "#122 커밋이 supabase/ops/를 바꿨다").toBe("");
    expect(git("status", "--porcelain", "--", "supabase/ops"), "supabase/ops/ 작업 중 변경").toBe(
      "",
    );
    for (const f of readdirSync(OPS_DIR))
      expect(readFileSync(join(OPS_DIR, f), "utf8").includes(FILE), `ops/${f}`).toBe(false);

    const places = [
      join(SUPABASE_DIR, "tests", "helpers", "db.ts"),
      join(SUPABASE_DIR, "scripts", "reset-local-db.ts"),
      join(SUPABASE_DIR, "config.toml"),
      join(SUPABASE_DIR, "package.json"),
      join(REPO_DIR, "package.json"),
      ...readdirSync(join(REPO_DIR, ".github", "workflows")).map((f) =>
        join(REPO_DIR, ".github", "workflows", f),
      ),
    ].filter((p) => existsSync(p));
    for (const place of places)
      expect(readFileSync(place, "utf8").includes(FILE), relative(REPO_DIR, place)).toBe(false);
  });

  it("AUTH-02 README 테스트 프로젝트 더미 데이터에 파일 이름·쓰는 순서(트레이너 가입 → T-03 이름·지역 → 적용)가 있고, 모드 바꾸는 순서 표에서 승인한 상태의 cleanup이 app-signup-cleanup.sql이다", () => {
    const text = readme();
    const start = text.indexOf("## 테스트 프로젝트 더미 데이터");
    expect(start, "README '## 테스트 프로젝트 더미 데이터'").toBeGreaterThanOrEqual(0);
    const next = text.indexOf("\n## ", start + 1);
    const section = text.slice(start, next < 0 ? undefined : next);
    expect(section.includes(FILE), `더미 데이터 장에 ${FILE}`).toBe(true);

    // 이 파일을 다루는 소절(### …): 트레이너 가입 → T-03에서 이름·지역 → 이 파일 적용 순서
    const subsections = section.split(/\n(?=### )/);
    const own = subsections.find((s) => s.includes(FILE) && !s.startsWith("### 모드 바꾸는 순서"));
    expect(own, `${FILE}을 쓰는 법이 있는 소절`).toBeDefined();
    const s = own ?? "";
    const signup = s.search(/트레이너(로)?\s*가입|T-01/);
    const t03 = s.indexOf("T-03");
    expect(signup, "앱에서 트레이너 가입").toBeGreaterThanOrEqual(0);
    expect(t03, "T-03").toBeGreaterThan(signup);
    expect(/(이름|활동명|display_name)/.test(s), "이름").toBe(true);
    expect(/(지역|region_id)/.test(s), "지역").toBe(true);
    expect(s.lastIndexOf(FILE), "T-03 뒤에 파일 적용").toBeGreaterThan(t03);

    // 모드 바꾸는 순서 표: 승인한 상태 줄의 cleanup 칸이 app-signup-cleanup.sql
    const order = subsections.find((x) => x.startsWith("### 모드 바꾸는 순서")) ?? "";
    const rows = order
      .split("\n")
      .filter((l) => l.trim().startsWith("|"))
      .map((l) =>
        l
          .split("|")
          .slice(1, -1)
          .map((c) => c.trim()),
      );
    const approvedRow = rows.find((r) => /승인|#122/.test(r[0] ?? ""));
    expect(approvedRow, "모드 바꾸는 순서 표에 승인한 상태 줄").toBeDefined();
    expect(approvedRow?.[1] ?? "").toContain(CLEANUP);
  });
});

// ===========================================================================
// 승인 (카카오 identity 1개)
// ===========================================================================

describe("#122 승인 (카카오 identity 1개)", () => {
  it("ADM-01 AUTH-05 이름·지역을 채운 pending PM에 적용하면 오류 없이 approved, approved_at이 채워진다", async () => {
    const db = await freshDb();
    try {
      await readyPm(db);
      expect(await approvalOf(db)).toBe("pending");
      expect((await profileOf(db))?.approved_at ?? null).toBeNull();
      expect(await errorOf(() => applySql(db, read(FILE)))).toBeNull();
      const p = await profileOf(db);
      expect(p?.approval_status).toBe("approved");
      expect(p?.approved_at ?? null).not.toBeNull();
    } finally {
      await db.close();
    }
  }, 120_000);

  it("TRN-02 PLT-01 승인 뒤 link_slug·display_name·region_id·listed·is_pilot(false)·사업자 정보·users 행과 다른 사람 행은 적용 전과 같다", async () => {
    const db = await freshDb();
    try {
      await readyPm(db);
      await otherPendingTrainer(db);
      const strip = (p: Profile | undefined) => {
        if (!p) return null;
        const { approval_status: _a, approved_at: _b, ...rest } = p;
        return rest;
      };
      const before = strip(await profileOf(db));
      expect(before?.is_pilot).toBe(false);
      const others = await digest(db, ["trainer_profiles"]);
      const otherProfiles = await rowJson(
        db,
        `select coalesce(jsonb_agg(to_jsonb(tp) order by tp.user_id), '[]') as j
           from public.trainer_profiles tp where tp.user_id <> $1`,
        [PM.id],
      );

      expect(await errorOf(() => applySql(db, read(FILE)))).toBeNull();

      const after = strip(await profileOf(db));
      expect(after).toEqual(before);
      expect(after?.is_pilot).toBe(false);
      expect(after?.link_slug).toBe(before?.link_slug);
      expect(after?.display_name).toBe(PM.displayName);
      expect(after?.region_id).toBe(regionId);
      // users·user_account_records·trainer_business_profiles 등 다른 표 전부 그대로
      expect(await digest(db, ["trainer_profiles"])).toEqual(others);
      expect(
        await rowJson(
          db,
          `select coalesce(jsonb_agg(to_jsonb(tp) order by tp.user_id), '[]') as j
             from public.trainer_profiles tp where tp.user_id <> $1`,
          [PM.id],
        ),
      ).toEqual(otherProfiles);
      expect(await approvalOf(db, OTHER_PENDING)).toBe("pending");
    } finally {
      await db.close();
    }
  }, 120_000);

  // #148 QA가 옮김(PM 결정 2026-12-21, docs/erd.md 2장 `link_slug`): anon은 link_slug를 직접 읽지 못하고,
  // 링크 진입은 DB 함수 find_trainer_by_link_slug(slug)로 한다. 승인 전에는 빈 결과, 승인 뒤에는 PM 한 줄(user_id·is_pilot).
  it("AUTH-05 TRN-02 승인 뒤 PM의 로그인 뒤 갈 화면은 T-06이고, anon이 PM의 link_slug로 PM을 찾는다(find_trainer_by_link_slug, 승인 전에는 빈 결과)", async () => {
    const db = await freshDb();
    try {
      await readyPm(db);
      const slug = String((await profileOf(db))?.link_slug ?? "");
      expect(slug).not.toBe("");
      expect(await landingOf(db)).toBe("T-02");
      const q = `select user_id, is_pilot from public.find_trainer_by_link_slug($1)`;
      expect((await queryAs(db, anon, q, [slug])).rows).toHaveLength(0);

      expect(await errorOf(() => applySql(db, read(FILE)))).toBeNull();

      expect(await landingOf(db)).toBe("T-06");
      const read2 = await queryAs<{ user_id: string; is_pilot: boolean }>(db, anon, q, [slug]);
      expect(read2.rows).toEqual([{ user_id: PM.id, is_pilot: false }]);
      // 이름은 공개 컬럼으로 읽는다(link_slug 없이)
      const name = await queryAs<{ display_name: string }>(
        db,
        anon,
        `select display_name from public.trainer_profiles where user_id = $1`,
        [PM.id],
      );
      expect(name.rows[0]?.display_name).toBe(PM.displayName);
      // anon은 link_slug를 직접 읽거나 조건에 쓸 수 없다(권한 오류)
      await expect(
        queryAs(
          db,
          anon,
          `select link_slug, display_name from public.trainer_profiles where link_slug = $1`,
          [slug],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await db.close();
    }
  }, 120_000);

  it("AUTH-05 PM에게 수강 관계·수강권·상품·반 행이 생기지 않는다(학생 없는 트레이너)", async () => {
    const db = await freshDb();
    try {
      await readyPm(db);
      const before = await tableCounts(db);
      expect(await errorOf(() => applySql(db, read(FILE)))).toBeNull();
      const mine = [
        `select 1 from public.enrollments where trainer_id = $1 or student_id = $1`,
        `select 1 from public.tickets t join public.enrollments e on e.id = t.enrollment_id
          where e.trainer_id = $1 or e.student_id = $1`,
        `select 1 from public.lesson_products where trainer_id = $1`,
        `select 1 from public.group_classes where trainer_id = $1`,
      ];
      for (const sql of mine) expect(await count(db, sql, [PM.id]), sql).toBe(0);
      expect(await tableCounts(db)).toEqual(before);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("ADM-01 이미 approved인 PM에 다시 적용하면 오류 없이 끝나고 approved_at을 포함해 아무것도 바뀌지 않는다", async () => {
    const db = await freshDb();
    try {
      await readyPm(db);
      expect(await errorOf(() => applySql(db, read(FILE)))).toBeNull();
      expect(await approvalOf(db)).toBe("approved");
      const before = await digest(db);
      const approvedAt = (await profileOf(db))?.approved_at;
      expect(await errorOf(() => applySql(db, read(FILE)))).toBeNull();
      expect(await digest(db)).toEqual(before);
      expect((await profileOf(db))?.approved_at).toEqual(approvedAt);
    } finally {
      await db.close();
    }
  }, 120_000);
});

// ===========================================================================
// 멈춤 (아무것도 바뀌지 않음, 오류에 사용자 id·닉네임·카카오 값 없음)
// ===========================================================================

describe("#122 멈춤: 프로필이 비었으면", () => {
  const cases: [string, { display_name?: string | null; region?: boolean }][] = [
    ["display_name 없음", { display_name: null }],
    ["display_name 빈 문자열", { display_name: "" }],
    ["display_name 공백뿐", { display_name: "   " }],
    ["region_id 없음", { region: false }],
  ];
  for (const [label, values] of cases) {
    it(`ADM-01 AUTH-05 ${label}이면 멈추고 PM은 pending 그대로다`, async () => {
      const db = await freshDb();
      try {
        await signUpTrainer(db, PM.id, PM.nickname);
        await fillProfile(db, PM.id, values);
        await expectStops(db);
        expect(await approvalOf(db)).toBe("pending");
      } finally {
        await db.close();
      }
    }, 120_000);
  }
  it("ADM-01 AUTH-05 가입만 하고 T-03에서 아무것도 채우지 않았으면 멈춘다", async () => {
    const db = await freshDb();
    try {
      await signUpTrainer(db, PM.id, PM.nickname);
      await expectStops(db);
      expect(await approvalOf(db)).toBe("pending");
    } finally {
      await db.close();
    }
  }, 120_000);
});

describe("#122 멈춤: 승인 상태·탈퇴", () => {
  for (const status of ["rejected", "suspended"] as const) {
    it(`ADM-01 PM이 ${status}이면 멈추고 ${status} 그대로다`, async () => {
      const db = await freshDb();
      try {
        await readyPm(db);
        await db.query(
          `update public.trainer_profiles set approval_status = $2 where user_id = $1`,
          [PM.id, status],
        );
        await expectStops(db);
        expect(await approvalOf(db)).toBe(status);
      } finally {
        await db.close();
      }
    }, 120_000);
  }
  it("ADM-01 PM이 탈퇴(users.status = 'withdrawn')면 멈추고 pending 그대로다", async () => {
    const db = await freshDb();
    try {
      await readyPm(db);
      await db.query(`update public.users set status = 'withdrawn' where id = $1`, [PM.id]);
      await db.query(
        `update public.user_account_records
            set withdrawn_at = now(), purge_after = now() + interval '180 days'
          where user_id = $1`,
        [PM.id],
      );
      await expectStops(db);
      expect(await approvalOf(db)).toBe("pending");
    } finally {
      await db.close();
    }
  }, 120_000);
});

describe("#122 멈춤: 트레이너가 아닌 PM", () => {
  it("AUTH-02 PM이 가입 중(users 행 없음)이면 멈춘다", async () => {
    const db = await freshDb();
    try {
      await otherPendingTrainer(db);
      await expectStops(db);
      await expectSigningUp(db);
      expect(await approvalOf(db, OTHER_PENDING)).toBe("pending");
    } finally {
      await db.close();
    }
  }, 120_000);
  it("AUTH-02 PM이 학생이면 멈춘다", async () => {
    const db = await freshDb();
    try {
      await signUpStudent(db, PM.id, PM.nickname);
      await otherPendingTrainer(db);
      await expectStops(db);
      expect(await approvalOf(db, OTHER_PENDING)).toBe("pending");
    } finally {
      await db.close();
    }
  }, 120_000);
  it("AUTH-02 PM이 운영자면 멈춘다", async () => {
    const db = await freshDb();
    try {
      await db.query(`insert into public.users (id, role, nickname) values ($1, 'admin', $2)`, [
        PM.id,
        PM.nickname,
      ]);
      await otherPendingTrainer(db);
      await expectStops(db);
      expect(await approvalOf(db, OTHER_PENDING)).toBe("pending");
    } finally {
      await db.close();
    }
  }, 120_000);
});

describe("#122 멈춤: 모드 파일 상태면 그 모드의 cleanup 파일 이름을 알려 준다", () => {
  const MODES = [
    ["학생 모드(#63)", "dummy-data.sql", "dummy-data-cleanup.sql"],
    ["트레이너 모드(#71)", "trainer-mode.sql", "trainer-mode-cleanup.sql"],
    ["pending 트레이너 모드(#79)", "trainer-pending-mode.sql", "trainer-pending-mode-cleanup.sql"],
    [
      "rejected 트레이너 모드(#79)",
      "trainer-rejected-mode.sql",
      "trainer-rejected-mode-cleanup.sql",
    ],
  ] as const;
  for (const [label, mode, cleanup] of MODES) {
    it(`AUTH-02 PM이 ${label}면 멈추고 오류에 ${cleanup}가 나온다`, async () => {
      const db = await freshDb();
      try {
        expect(await errorOf(() => applySql(db, read(mode)))).toBeNull();
        const error = await expectStops(db);
        expect(error).toContain(cleanup);
      } finally {
        await db.close();
      }
    }, 120_000);
  }
  it("AUTH-02 pending 트레이너 모드(#79)에서 T-03으로 이름·지역을 채워도 승인하지 않고 trainer-pending-mode-cleanup.sql을 알려 준다", async () => {
    const db = await freshDb();
    try {
      expect(await errorOf(() => applySql(db, read("trainer-pending-mode.sql")))).toBeNull();
      await fillProfile(db, PM.id);
      const error = await expectStops(db);
      expect(error).toContain("trainer-pending-mode-cleanup.sql");
      expect(await approvalOf(db)).toBe("pending");
    } finally {
      await db.close();
    }
  }, 120_000);
});

describe("#122 멈춤·고르기: 카카오 사용자 수", () => {
  it("AUTH-02 카카오 사용자가 0명이고 set local 줄이 없으면 '지금 0명'으로 멈춘다", async () => {
    const db = await freshDb([]);
    try {
      await otherPendingTrainer(db);
      const error = await expectStops(db);
      expect(error).toContain("지금 0명");
      expect(await approvalOf(db, OTHER_PENDING)).toBe("pending");
    } finally {
      await db.close();
    }
  }, 120_000);

  it("AUTH-02 카카오 사용자가 2명이고 set local 줄이 없으면 '지금 2명'으로 멈춘다", async () => {
    const db = await freshDb([PM, OTHER_KAKAO]);
    try {
      await readyPm(db, PM);
      await readyPm(db, OTHER_KAKAO);
      const error = await expectStops(db);
      expect(error).toContain("지금 2명");
      expect(await approvalOf(db, PM.id)).toBe("pending");
      expect(await approvalOf(db, OTHER_KAKAO.id)).toBe("pending");
    } finally {
      await db.close();
    }
  }, 120_000);

  it("AUTH-02 ADM-01 카카오 사용자 2명일 때 README의 set local vocals.dummy_pm_user_id 한 줄로 고른 PM만 승인되고 다른 pending 트레이너는 pending 그대로다", async () => {
    expect(overrideLine(PM.id)).toBe(`set local vocals.dummy_pm_user_id = '${PM.id}';`);
    const db = await freshDb([PM, OTHER_KAKAO]);
    try {
      await readyPm(db, PM);
      await readyPm(db, OTHER_KAKAO);
      await otherPendingTrainer(db);
      expect(await errorOf(() => applySql(db, read(FILE), PM.id))).toBeNull();
      expect(await approvalOf(db, PM.id)).toBe("approved");
      expect(await approvalOf(db, OTHER_KAKAO.id)).toBe("pending");
      expect((await profileOf(db, OTHER_KAKAO.id))?.approved_at ?? null).toBeNull();
      expect(await approvalOf(db, OTHER_PENDING)).toBe("pending");
    } finally {
      await db.close();
    }
  }, 120_000);
});

// ===========================================================================
// 되돌리기
// ===========================================================================

describe("#122 되돌리기", () => {
  it(`AUTH-02 승인한 PM에 ${CLEANUP}을 적용하면 오류 없이 가입 중(auth·카카오만 있음, C-04)으로 돌아간다`, async () => {
    const db = await freshDb();
    try {
      await otherPendingTrainer(db);
      const before = await tableCounts(db);
      await readyPm(db);
      expect(await errorOf(() => applySql(db, read(FILE)))).toBeNull();
      expect(await approvalOf(db)).toBe("approved");

      expect(await errorOf(() => applySql(db, read(CLEANUP)))).toBeNull();
      await expectSigningUp(db);
      expect(await tableCounts(db)).toEqual(before);
      expect(await approvalOf(db, OTHER_PENDING)).toBe("pending");
    } finally {
      await db.close();
    }
  }, 120_000);

  it(`ADM-01 ${CLEANUP} 뒤 다시 앱으로 가입(pending)하고 이름·지역을 채운 뒤 이 파일을 적용하면 다시 approved가 된다`, async () => {
    const db = await freshDb();
    try {
      await readyPm(db);
      expect(await errorOf(() => applySql(db, read(FILE)))).toBeNull();
      expect(await errorOf(() => applySql(db, read(CLEANUP)))).toBeNull();
      await expectSigningUp(db);

      await readyPm(db);
      expect(await approvalOf(db)).toBe("pending");
      expect(await landingOf(db)).toBe("T-02");
      expect(await errorOf(() => applySql(db, read(FILE)))).toBeNull();
      const p = await profileOf(db);
      expect(p?.approval_status).toBe("approved");
      expect(p?.approved_at ?? null).not.toBeNull();
      expect(p?.is_pilot).toBe(false);
      expect(await landingOf(db)).toBe("T-06");
    } finally {
      await db.close();
    }
  }, 120_000);
});
