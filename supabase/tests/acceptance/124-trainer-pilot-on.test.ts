// 인수 테스트: 이슈 #124 — 카카오 계정 하나로 두 사람 테스트: 테스트 프로젝트 파일럿 지정(DB)과 README
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #124 정한 것 7~10·완료 조건 "DB"·"README" 11줄(기획), docs PR #125(docs/decisions.md 2026-12-14 #124),
//       supabase/ops/pilot-on.sql(#80 파일럿 지정 규칙·결과 칸), #122 app-signup-trainer-approve.sql(PM 찾기·모드 파일 멈춤),
//       #107 app-signup-cleanup.sql, #71 trainer-mode*.sql, #81 join-trainer-link core.
//
// 계약
//   supabase/test-project/trainer-pilot-on.sql
//   - PM 찾기는 모드 파일과 같다: auth.identities에서 provider = 'kakao'인 사용자 정확히 1명(아니면 "지금 n명"으로 멈춤),
//     또는 README의 `set local vocals.dummy_pm_user_id = '<id>';` 한 줄. 이메일 사용자(provider = 'email')는 세지 않는다.
//   - PM이 approved 트레이너면(#122로 승인한 앱 가입 PM, trainer-mode.sql PM 둘 다) trainer_profiles.is_pilot false → true만.
//     다른 컬럼·다른 트레이너·수강 관계·수강권·상품은 그대로. 이미 파일럿이면 오류 없이 아무것도 바꾸지 않는다.
//   - 결과: PM의 link_slug, approval_status, is_pilot 한 줄(ops/pilot-on.sql과 같은 칸). 파일의 마지막 결과 집합으로 본다.
//   - 멈춤(아무것도 바뀌지 않음): 카카오 0명·2명(set local 없음), set local id의 auth 사용자 없음, 가입 중, 학생(학생 모드면
//     dummy-data-cleanup.sql), 운영자, 탈퇴, 앱 가입 pending(app-signup-trainer-approve.sql), pending·rejected 트레이너 모드
//     (그 cleanup 파일), suspended. 오류 메시지에는 개수·상태·파일 이름만(사용자 id·닉네임·이메일·카카오 값 없음).
//   - 파일에 uuid·이메일 주소가 없고 auth.users의 email·raw_user_meta_data, auth.identities의 identity_data를 읽지 않는다.
// 로컬 적용 순서: shim → 마이그레이션 전체(seed 없이) → 가짜 카카오 PM·이메일 학생 → 앱 가입(complete-signup core)
//               → T-03 이름·지역(앱 클라이언트, RLS) → #122 승인 → 이 파일 (#122와 같다)
//
// 판정 메모: 완료 조건 "적용 전에는 … link_unavailable"은 #81 join-trainer-link 계약(approved인데 is_pilot = false면
//   not_pilot, PAY-04·81-join-function.test.ts)과 맞지 않는다. 이 이슈는 서버 함수를 바꾸지 않으므로 "합류가 거절되고
//   수강 관계가 생기지 않는다(not_pilot)"로 쓴다. 기획에 질문으로 올렸다.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { Results, Transaction } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { completeSignup } from "../../functions/complete-signup/core.ts";
import { joinTrainerLink } from "../../functions/join-trainer-link/core.ts";
import { SUPABASE_DIR, applyAll } from "../helpers/db.ts";

const REPO_DIR = join(SUPABASE_DIR, "..");
const TP_DIR = join(SUPABASE_DIR, "test-project");
const OPS_DIR = join(SUPABASE_DIR, "ops");
const README = join(SUPABASE_DIR, "README.md");
const FILE = "trainer-pilot-on.sql";
const APPROVE = "app-signup-trainer-approve.sql";
const APP_CLEANUP = "app-signup-cleanup.sql";
const TRAINER_MODE = "trainer-mode.sql";
const TRAINER_MODE_CLEANUP = "trainer-mode-cleanup.sql";
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** 가짜 PM(카카오 identity) — 실제 사람 값이 아니다 */
const PM = {
  id: "00000000-0000-4000-8124-00000000d001",
  email: "qa124-pm-kakao@example.test",
  name: "큐에이백이십사실명",
  phone: "01012412401",
  kakaoSub: "1240000001",
  nickname: "큐에이124트레이너",
  displayName: "큐에이124활동명",
} as const;
const OTHER_KAKAO = {
  id: "00000000-0000-4000-8124-00000000d002",
  email: "qa124-other-kakao@example.test",
  name: "큐에이백이십사다른사람",
  phone: "01012412402",
  kakaoSub: "1240000002",
  nickname: "큐에이124다른트레이너",
  displayName: "큐에이124다른활동명",
} as const;
type Kakao = typeof PM | typeof OTHER_KAKAO;
/** 대시보드 Add user로 만든 더미 학생(이메일 identity) — 가짜 값 */
const EMAIL_STUDENT = {
  id: "00000000-0000-4000-8124-00000000e001",
  email: "qa124-dummy-student@example.test",
  nickname: "큐에이124이메일학생",
} as const;
/** 카카오가 아닌 다른 승인 트레이너(파일럿, 이메일 학생이 따로 합류해 둔다) */
const OTHER_TRAINER = {
  id: "00000000-0000-4000-8124-00000000d008",
  email: "qa124-other-trainer@example.test",
  nickname: "큐에이124옆트레이너",
  displayName: "큐에이124옆활동명",
} as const;
/** 오류 메시지에 나오면 안 되는 값 */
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
  EMAIL_STUDENT.id,
  EMAIL_STUDENT.email,
  EMAIL_STUDENT.nickname,
];

// ---------------------------------------------------------------------------
// 파일
// ---------------------------------------------------------------------------

function read(name: string): string {
  const path = join(TP_DIR, name);
  if (!existsSync(path))
    throw new Error(`${relative(REPO_DIR, path)}이(가) 없다 (이슈 #124 계약 파일 이름)`);
  return readFileSync(path, "utf8");
}
const readme = () => readFileSync(README, "utf8");
/** SQL 주석을 뺀 본문 */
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

async function addKakao(db: PGlite, k: Kakao) {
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
/** 대시보드 Add user(Auto Confirm)로 만든 이메일 사용자: auth 사용자 + provider = 'email' identity */
async function addEmailUser(db: PGlite) {
  await db.query(`insert into auth.users (id, email) values ($1, $2)`, [
    EMAIL_STUDENT.id,
    EMAIL_STUDENT.email,
  ]);
  await db.query(
    `insert into auth.identities (user_id, provider, provider_id, identity_data) values ($1, 'email', $2, $3::jsonb)`,
    [
      EMAIL_STUDENT.id,
      EMAIL_STUDENT.id,
      JSON.stringify({ sub: EMAIL_STUDENT.id, email: EMAIL_STUDENT.email, email_verified: true }),
    ],
  );
}

/**
 * 카카오 사용자(기본 PM 1명) + 이메일 사용자 1명(가입 중) + 카카오가 아닌 auth 사용자(다른 트레이너용).
 * emailUser: false면 이메일 사용자를 만들지 않는다.
 */
async function freshDb(
  kakaoUsers: Kakao[] = [PM],
  options: { emailUser?: boolean } = {},
): Promise<PGlite> {
  const db = new PGlite();
  await applyAll(db, { seed: false });
  const region = await db.query<{ id: number }>(
    `insert into public.regions (sido, sigungu) values ('큐에이시', '백이십사구') returning id`,
  );
  regionId = region.rows[0]?.id ?? 0;
  await db.query(`insert into auth.users (id, email) values ($1, $2)`, [
    OTHER_TRAINER.id,
    OTHER_TRAINER.email,
  ]);
  for (const k of kakaoUsers) await addKakao(db, k);
  if (options.emailUser ?? true) await addEmailUser(db);
  return db;
}

type Sql = { query<R>(text: string, params?: unknown[]): Promise<{ rows: R[] }> };
async function rowsOf<R>(t: Transaction, text: string, params: unknown[]) {
  return { rows: (await t.query<R>(text, params)).rows };
}
/** 서버 함수가 쓰는 연결(service role, 커밋한다) — #107·#122와 같다 */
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
async function asApp(db: PGlite, userId: string, fn: (t: Transaction) => Promise<void>) {
  await db.transaction(async (t) => {
    await t.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ role: "authenticated", sub: userId }),
    ]);
    await t.exec("set local role authenticated");
    await fn(t);
  });
}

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
async function fillProfile(db: PGlite, userId: string, displayName: string): Promise<void> {
  await asApp(db, userId, async (t) => {
    await t.query(
      `update public.trainer_profiles set display_name = $2, region_id = $3 where user_id = $1`,
      [userId, displayName, regionId],
    );
  });
}
/** 이메일 학생: C-02 테스트 로그인 → C-04 학생 → C-05 닉네임(complete-signup) */
async function emailStudentSignsUp(db: PGlite): Promise<void> {
  await signUpStudent(db, EMAIL_STUDENT.id, EMAIL_STUDENT.nickname);
}
async function joinLink(db: PGlite, userId: string, slug: string) {
  return joinTrainerLink({ db: serviceDb(db) }, { callerId: userId, body: { link_slug: slug } });
}

async function applySql(db: PGlite, sql: string, pmOverride?: string): Promise<Results[]> {
  try {
    if (pmOverride) return await db.exec(`begin;\n${overrideLine(pmOverride)}\n${sql}\ncommit;`);
    return await db.exec(sql);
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
async function applyOk(db: PGlite, name: string, pmOverride?: string): Promise<Results[]> {
  const sql = read(name); // 파일이 없으면 여기서 실패한다
  let results: Results[] = [];
  const error = await errorOf(async () => {
    results = await applySql(db, sql, pmOverride);
  });
  expect(error, `${name} 적용 오류`).toBeNull();
  return results;
}
async function count(db: PGlite, sql: string, params: unknown[] = []): Promise<number> {
  const r = await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params);
  return Number(r.rows[0]?.n ?? 0);
}
async function one<T>(db: PGlite, sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await db.query<T>(sql, params)).rows[0];
}
async function rowJson(db: PGlite, sql: string, params: unknown[] = []): Promise<unknown> {
  return (await one<{ j: unknown }>(db, sql, params))?.j ?? null;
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

type Profile = { is_pilot: boolean; link_slug: string; approval_status: string } & Record<
  string,
  unknown
>;
async function profileOf(db: PGlite, id: string = PM.id): Promise<Profile | undefined> {
  const r = await one<{ j: Profile }>(
    db,
    `select to_jsonb(tp) as j from public.trainer_profiles tp where tp.user_id = $1`,
    [id],
  );
  return r?.j;
}
async function pilotOf(db: PGlite, id: string = PM.id): Promise<boolean | null> {
  return (await profileOf(db, id))?.is_pilot ?? null;
}
const userRow = (db: PGlite, id: string) =>
  rowJson(db, `select to_jsonb(u) as j from public.users u where u.id = $1`, [id]);
/** 이메일 학생의 수강 관계 중 PM과의 것을 뺀 것 */
const emailStudentOtherEnrollments = (db: PGlite) =>
  rowJson(
    db,
    `select coalesce(jsonb_agg(to_jsonb(e) order by e.id), '[]') as j from public.enrollments e
      where e.student_id = $1 and e.trainer_id <> $2`,
    [EMAIL_STUDENT.id, PM.id],
  );
/** 다른 트레이너들의 trainer_profiles 행 */
const otherProfiles = (db: PGlite) =>
  rowJson(
    db,
    `select coalesce(jsonb_agg(to_jsonb(tp) order by tp.user_id), '[]') as j
       from public.trainer_profiles tp where tp.user_id <> $1`,
    [PM.id],
  );
const tableCount = (db: PGlite, table: string) => count(db, `select 1 from public.${table}`);

/** 마지막 결과 집합(칸이 있는 것) */
function lastResult(results: Results[]): Results | undefined {
  return [...results].reverse().find((r) => (r.fields?.length ?? 0) > 0);
}

// ---------------------------------------------------------------------------
// PM 모양 만들기
// ---------------------------------------------------------------------------

/** #122 앱 가입 PM: 트레이너 가입 → T-03 이름·지역 → app-signup-trainer-approve.sql (approved, is_pilot = false) */
async function appSignupPm(db: PGlite, k: Kakao = PM, pmOverride?: string): Promise<void> {
  await signUpTrainer(db, k.id, k.nickname);
  await fillProfile(db, k.id, k.displayName);
  await applyOk(db, APPROVE, pmOverride);
  const p = await profileOf(db, k.id);
  expect(p?.approval_status, "준비: #122로 승인").toBe("approved");
  expect(p?.is_pilot, "준비: is_pilot false").toBe(false);
}
/** trainer-mode.sql PM(dummy71-trainer, approved, is_pilot = false) */
async function trainerModePm(db: PGlite): Promise<void> {
  await applyOk(db, TRAINER_MODE);
  const p = await profileOf(db);
  expect(p?.link_slug, "준비: 트레이너 모드").toBe("dummy71-trainer");
  expect(p?.approval_status).toBe("approved");
  expect(p?.is_pilot, "준비: is_pilot false").toBe(false);
}
/** 카카오가 아닌 다른 승인 파일럿 트레이너. 이메일 학생이 합류해 둔다(합류 전 가입이 필요하면 먼저 한다) */
async function otherPilotTrainer(db: PGlite): Promise<string> {
  await signUpTrainer(db, OTHER_TRAINER.id, OTHER_TRAINER.nickname);
  await fillProfile(db, OTHER_TRAINER.id, OTHER_TRAINER.displayName);
  await db.query(
    `update public.trainer_profiles set approval_status = 'approved', is_pilot = true where user_id = $1`,
    [OTHER_TRAINER.id],
  );
  return String((await profileOf(db, OTHER_TRAINER.id))?.link_slug ?? "");
}

const PM_KINDS = [
  ["앱 가입 PM(#122 승인)", (db: PGlite) => appSignupPm(db)],
  ["트레이너 모드 PM(trainer-mode.sql)", (db: PGlite) => trainerModePm(db)],
] as const;

/** 멈췄는지: 오류가 나고, 아무것도 바뀌지 않고, 오류에 사용자 값·id가 없다 */
async function expectStops(db: PGlite, pmOverride?: string): Promise<string> {
  const sql = read(FILE); // 파일이 없으면 여기서 실패한다(없는 파일의 오류를 "멈춤"으로 세지 않는다)
  const before = await digest(db);
  const error = await errorOf(() => applySql(db, sql, pmOverride));
  expect(error, "오류로 멈춰야 한다").not.toBeNull();
  expect(await digest(db)).toEqual(before);
  for (const secret of SECRETS) expect(error ?? "", `오류에 ${secret}`).not.toContain(secret);
  expect(error ?? "", "오류에 uuid").not.toMatch(UUID_RE);
  return error ?? "";
}

// ===========================================================================
// 파일럿 지정
// ===========================================================================

describe("#124 PLT-01 trainer-pilot-on.sql: 승인된 PM의 is_pilot만 켠다", () => {
  for (const [label, prepare] of PM_KINDS) {
    it(`PLT-01 ${label}에 적용하면 PM의 is_pilot만 true, 프로필 다른 칸·users·사업자 정보·다른 트레이너·수강 관계·수강권·상품은 그대로다`, async () => {
      const db = await freshDb();
      try {
        await emailStudentSignsUp(db);
        const otherSlug = await otherPilotTrainer(db);
        expect((await joinLink(db, EMAIL_STUDENT.id, otherSlug)).ok, "준비: 옆 트레이너 합류").toBe(
          true,
        );
        await prepare(db);
        const strip = (p: Profile | undefined) => {
          if (!p) return null;
          const { is_pilot: _p, ...rest } = p;
          return rest;
        };
        const before = strip(await profileOf(db));
        const others = await otherProfiles(db);
        const rest = await digest(db, ["trainer_profiles"]);
        const counts = {
          enrollments: await tableCount(db, "enrollments"),
          tickets: await tableCount(db, "tickets"),
          lesson_products: await tableCount(db, "lesson_products"),
        };

        await applyOk(db, FILE);

        expect(await pilotOf(db)).toBe(true);
        const after = strip(await profileOf(db));
        // approval_status·approved_at·link_slug·listed·display_name·region_id 등 PM 프로필 다른 칸 그대로
        expect(after).toEqual(before);
        // 다른 트레이너(옆 파일럿 트레이너 포함)의 is_pilot·프로필 그대로
        expect(await otherProfiles(db)).toEqual(others);
        // users·user_account_records·trainer_business_profiles·enrollments·tickets·products 등 다른 표 전부 그대로
        expect(await digest(db, ["trainer_profiles"])).toEqual(rest);
        expect({
          enrollments: await tableCount(db, "enrollments"),
          tickets: await tableCount(db, "tickets"),
          lesson_products: await tableCount(db, "lesson_products"),
        }).toEqual(counts);
      } finally {
        await db.close();
      }
    }, 120_000);

    it(`PLT-01 ${label}: 결과는 PM의 link_slug·approval_status·is_pilot 한 줄이다(ops/pilot-on.sql과 같은 칸)`, async () => {
      const db = await freshDb();
      try {
        await prepare(db);
        const slug = (await profileOf(db))?.link_slug;
        const result = lastResult(await applyOk(db, FILE));
        expect(result, "결과 집합").toBeDefined();
        expect((result?.fields ?? []).map((f) => f.name).sort()).toEqual([
          "approval_status",
          "is_pilot",
          "link_slug",
        ]);
        expect(result?.rows).toEqual([
          { link_slug: slug, approval_status: "approved", is_pilot: true },
        ]);
      } finally {
        await db.close();
      }
    }, 120_000);
  }

  it("PLT-01 trainer-mode.sql PM: 가짜 학생의 수강 관계·수강권·회차·숙제가 그대로다", async () => {
    const db = await freshDb();
    try {
      await trainerModePm(db);
      const fakes = `select 1 from public.enrollments where trainer_id = $1`;
      const enrollBefore = await count(db, fakes, [PM.id]);
      expect(enrollBefore, "준비: 트레이너 모드 가짜 학생 수강 관계").toBeGreaterThan(0);
      const rest = await digest(db, ["trainer_profiles"]);
      await applyOk(db, FILE);
      expect(await pilotOf(db)).toBe(true);
      expect(await count(db, fakes, [PM.id])).toBe(enrollBefore);
      expect(await digest(db, ["trainer_profiles"])).toEqual(rest);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("PLT-01 이미 is_pilot = true인 PM에 다시 적용하면 오류 없이 끝나고 아무 행도 바뀌지 않는다", async () => {
    const db = await freshDb();
    try {
      await appSignupPm(db);
      await applyOk(db, FILE);
      expect(await pilotOf(db)).toBe(true);
      const before = await digest(db);
      await applyOk(db, FILE);
      expect(await digest(db)).toEqual(before);
      expect(await pilotOf(db)).toBe(true);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("PLT-01 트레이너 모드 PM도 다시 적용하면 오류 없이 아무것도 바뀌지 않는다", async () => {
    const db = await freshDb();
    try {
      await trainerModePm(db);
      await applyOk(db, FILE);
      const before = await digest(db);
      await applyOk(db, FILE);
      expect(await digest(db)).toEqual(before);
    } finally {
      await db.close();
    }
  }, 120_000);
});

// ===========================================================================
// 멈춤
// ===========================================================================

describe("#124 PLT-01 멈춤: 오류로 끝나고 어떤 행도 바뀌지 않는다(오류에 개수·상태·파일 이름만)", () => {
  it("PLT-01 카카오 사용자 0명(이메일 사용자만 있음)이면 '지금 0명'으로 멈춘다", async () => {
    const db = await freshDb([]);
    try {
      await emailStudentSignsUp(db);
      const error = await expectStops(db);
      expect(error).toContain("지금 0명");
    } finally {
      await db.close();
    }
  }, 120_000);

  it("PLT-01 카카오 사용자 2명이고 set local 줄이 없으면 '지금 2명'으로 멈추고 두 사람 다 is_pilot false 그대로다", async () => {
    const db = await freshDb([PM, OTHER_KAKAO]);
    try {
      await appSignupPm(db, PM, PM.id);
      await appSignupPm(db, OTHER_KAKAO, OTHER_KAKAO.id);
      const error = await expectStops(db);
      expect(error).toContain("지금 2명");
      expect(await pilotOf(db, PM.id)).toBe(false);
      expect(await pilotOf(db, OTHER_KAKAO.id)).toBe(false);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("PLT-01 set local로 넣은 id의 auth 사용자가 없으면 멈춘다", async () => {
    const db = await freshDb();
    try {
      await appSignupPm(db);
      await expectStops(db, "00000000-0000-4000-8124-00000000dead");
      expect(await pilotOf(db)).toBe(false);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("PLT-01 PM이 가입 중(users 행 없음)이면 멈춘다", async () => {
    const db = await freshDb();
    try {
      await emailStudentSignsUp(db);
      await otherPilotTrainer(db);
      await expectStops(db);
      expect(await count(db, `select 1 from public.users where id = $1`, [PM.id])).toBe(0);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("PLT-01 PM이 앱으로 가입한 학생이면 멈춘다", async () => {
    const db = await freshDb();
    try {
      await signUpStudent(db, PM.id, PM.nickname);
      await expectStops(db);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("PLT-01 PM이 학생 모드(dummy-data.sql)면 멈추고 오류에 dummy-data-cleanup.sql이 나온다", async () => {
    const db = await freshDb();
    try {
      await applyOk(db, "dummy-data.sql");
      const error = await expectStops(db);
      expect(error).toContain("dummy-data-cleanup.sql");
    } finally {
      await db.close();
    }
  }, 120_000);

  it("PLT-01 PM이 운영자면 멈춘다", async () => {
    const db = await freshDb();
    try {
      await db.query(`insert into public.users (id, role, nickname) values ($1, 'admin', $2)`, [
        PM.id,
        PM.nickname,
      ]);
      await expectStops(db);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("PLT-01 PM이 탈퇴한 트레이너(approved, users.status = 'withdrawn')면 멈추고 is_pilot false 그대로다", async () => {
    const db = await freshDb();
    try {
      await appSignupPm(db);
      await db.query(`update public.users set status = 'withdrawn' where id = $1`, [PM.id]);
      await db.query(
        `update public.user_account_records
            set withdrawn_at = now(), purge_after = now() + interval '180 days'
          where user_id = $1`,
        [PM.id],
      );
      await expectStops(db);
      expect(await pilotOf(db)).toBe(false);
    } finally {
      await db.close();
    }
  }, 120_000);

  it(`PLT-01 PM이 앱 가입 pending(이름·지역 채움, 승인 전)이면 멈추고 오류에 ${APPROVE}이 나온다`, async () => {
    const db = await freshDb();
    try {
      await signUpTrainer(db, PM.id, PM.nickname);
      await fillProfile(db, PM.id, PM.displayName);
      const error = await expectStops(db);
      expect(error).toContain(APPROVE);
      expect((await profileOf(db))?.approval_status).toBe("pending");
      expect(await pilotOf(db)).toBe(false);
    } finally {
      await db.close();
    }
  }, 120_000);

  for (const [mode, cleanup] of [
    ["trainer-pending-mode.sql", "trainer-pending-mode-cleanup.sql"],
    ["trainer-rejected-mode.sql", "trainer-rejected-mode-cleanup.sql"],
  ] as const) {
    it(`PLT-01 PM이 ${mode} 상태면 멈추고 오류에 ${cleanup}가 나온다`, async () => {
      const db = await freshDb();
      try {
        await applyOk(db, mode);
        const error = await expectStops(db);
        expect(error).toContain(cleanup);
      } finally {
        await db.close();
      }
    }, 120_000);
  }

  it("PLT-01 PM이 suspended면 멈추고 suspended·is_pilot false 그대로다", async () => {
    const db = await freshDb();
    try {
      await appSignupPm(db);
      await db.query(
        `update public.trainer_profiles set approval_status = 'suspended' where user_id = $1`,
        [PM.id],
      );
      await expectStops(db);
      expect((await profileOf(db))?.approval_status).toBe("suspended");
      expect(await pilotOf(db)).toBe(false);
    } finally {
      await db.close();
    }
  }, 120_000);
});

// ===========================================================================
// set local로 고르기
// ===========================================================================

describe("#124 AUTH-02 카카오 사용자 2명일 때 set local 한 줄", () => {
  it("AUTH-02 README의 set local vocals.dummy_pm_user_id = '<PM id>'; 줄을 앞에 붙이면 그 PM만 파일럿이 되고 다른 카카오 트레이너는 그대로다", async () => {
    expect(overrideLine(PM.id)).toBe(`set local vocals.dummy_pm_user_id = '${PM.id}';`);
    const db = await freshDb([PM, OTHER_KAKAO]);
    try {
      await appSignupPm(db, PM, PM.id);
      await appSignupPm(db, OTHER_KAKAO, OTHER_KAKAO.id);
      const other = await profileOf(db, OTHER_KAKAO.id);
      await applyOk(db, FILE, PM.id);
      expect(await pilotOf(db, PM.id)).toBe(true);
      expect(await profileOf(db, OTHER_KAKAO.id)).toEqual(other);
    } finally {
      await db.close();
    }
  }, 120_000);
});

// ===========================================================================
// 이메일 학생의 링크 합류
// ===========================================================================

describe("#124 PLT-02 이메일 학생이 PM 링크로 합류: 적용 전 거절, 적용 뒤 파일럿 수강 관계 하나", () => {
  for (const [label, prepare] of PM_KINDS) {
    it(`PLT-02 ${label}: 적용 전 join-trainer-link는 거절(not_pilot, 수강 관계 없음), 적용 뒤 trainer_link·pilot_free = true 수강 관계 하나`, async () => {
      const db = await freshDb();
      try {
        await prepare(db);
        await emailStudentSignsUp(db);
        const slug = String((await profileOf(db))?.link_slug ?? "");
        const between = `select 1 from public.enrollments where student_id = $1 and trainer_id = $2`;

        // 완료 조건은 link_unavailable이지만 #81 계약상 approved·is_pilot = false는 not_pilot이다(머리말 판정 메모)
        expect(await joinLink(db, EMAIL_STUDENT.id, slug)).toEqual({
          ok: false,
          error: "not_pilot",
        });
        expect(await count(db, between, [EMAIL_STUDENT.id, PM.id])).toBe(0);

        await applyOk(db, FILE);

        expect(await joinLink(db, EMAIL_STUDENT.id, slug)).toEqual({ ok: true, result: "created" });
        const rows = await db.query<{ source: string; pilot_free: boolean }>(
          `select source::text as source, pilot_free from public.enrollments where student_id = $1 and trainer_id = $2`,
          [EMAIL_STUDENT.id, PM.id],
        );
        expect(rows.rows).toEqual([{ source: "trainer_link", pilot_free: true }]);
        expect(
          await count(
            db,
            `select 1 from public.tickets t join public.enrollments e on e.id = t.enrollment_id
            where e.student_id = $1 and e.trainer_id = $2`,
            [EMAIL_STUDENT.id, PM.id],
          ),
        ).toBe(0);
      } finally {
        await db.close();
      }
    }, 120_000);
  }
});

// ===========================================================================
// 카카오 1명 + 이메일 1명: 테스트 파일들이 카카오 PM만 본다
// ===========================================================================

describe("#124 AUTH-02 카카오 PM 1명 + 이메일 사용자 1명이 있어도 테스트 파일은 '지금 n명' 오류 없이 카카오 PM을 대상으로 한다", () => {
  /** 이메일 학생: 가입 + 옆 파일럿 트레이너와 합류(PM과 상관없는 수강 관계) */
  async function emailStudentWithOtherEnrollment(db: PGlite) {
    await emailStudentSignsUp(db);
    const slug = await otherPilotTrainer(db);
    expect((await joinLink(db, EMAIL_STUDENT.id, slug)).ok, "준비: 옆 트레이너 합류").toBe(true);
  }
  async function snapshot(db: PGlite) {
    return {
      user: await userRow(db, EMAIL_STUDENT.id),
      enrollments: await emailStudentOtherEnrollments(db),
      identity: await rowJson(
        db,
        `select coalesce(jsonb_agg(to_jsonb(i) order by i.id), '[]') as j from auth.identities i where i.user_id = $1`,
        [EMAIL_STUDENT.id],
      ),
    };
  }

  it(`AUTH-02 ${FILE}: 카카오 PM이 파일럿이 되고 이메일 사용자의 users·수강 관계는 그대로다`, async () => {
    const db = await freshDb();
    try {
      await emailStudentWithOtherEnrollment(db);
      await appSignupPm(db);
      const before = await snapshot(db);
      await applyOk(db, FILE);
      expect(await pilotOf(db)).toBe(true);
      expect(await snapshot(db)).toEqual(before);
    } finally {
      await db.close();
    }
  }, 120_000);

  it(`AUTH-02 ${APPROVE}: 카카오 PM이 승인되고 이메일 사용자의 행은 그대로다`, async () => {
    const db = await freshDb();
    try {
      await emailStudentWithOtherEnrollment(db);
      await signUpTrainer(db, PM.id, PM.nickname);
      await fillProfile(db, PM.id, PM.displayName);
      const before = await snapshot(db);
      await applyOk(db, APPROVE);
      expect((await profileOf(db))?.approval_status).toBe("approved");
      expect(await snapshot(db)).toEqual(before);
    } finally {
      await db.close();
    }
  }, 120_000);

  it(`AUTH-02 ${APP_CLEANUP}: 카카오 PM(파일럿, 이메일 학생 합류)이 가입 중으로 돌아가고 이메일 사용자의 users·PM 밖 수강 관계는 그대로다`, async () => {
    const db = await freshDb();
    try {
      await emailStudentWithOtherEnrollment(db);
      await appSignupPm(db);
      await applyOk(db, FILE);
      const slug = String((await profileOf(db))?.link_slug ?? "");
      expect((await joinLink(db, EMAIL_STUDENT.id, slug)).ok).toBe(true);
      const before = await snapshot(db);
      await applyOk(db, APP_CLEANUP);
      expect(await count(db, `select 1 from public.users where id = $1`, [PM.id])).toBe(0);
      expect(await snapshot(db)).toEqual(before);
    } finally {
      await db.close();
    }
  }, 120_000);

  for (const [mode, check] of [
    [TRAINER_MODE, "trainer"],
    ["dummy-data.sql", "student"],
  ] as const) {
    it(`AUTH-02 ${mode}: 카카오 PM에 모드가 들어가고 이메일 사용자의 행은 그대로다`, async () => {
      const db = await freshDb();
      try {
        await emailStudentWithOtherEnrollment(db);
        const before = await snapshot(db);
        await applyOk(db, mode);
        const role = await one<{ role: string }>(
          db,
          `select role::text from public.users where id = $1`,
          [PM.id],
        );
        expect(role?.role).toBe(check);
        expect(await snapshot(db)).toEqual(before);
      } finally {
        await db.close();
      }
    }, 120_000);
  }
});

// ===========================================================================
// 되돌리기
// ===========================================================================

describe("#124 되돌리기", () => {
  for (const [label, prepare, cleanup] of [
    [PM_KINDS[0][0], PM_KINDS[0][1], APP_CLEANUP],
    [PM_KINDS[1][0], PM_KINDS[1][1], TRAINER_MODE_CLEANUP],
  ] as const) {
    it(`PLT-01 ${label}: 파일럿 지정 + 이메일 학생 합류 뒤 ${cleanup}이면 오류 없이 PM 트레이너 프로필과 그 학생과의 수강 관계가 지워지고 이메일 학생 users 행은 남는다`, async () => {
      const db = await freshDb();
      try {
        await prepare(db);
        await emailStudentSignsUp(db);
        await applyOk(db, FILE);
        const slug = String((await profileOf(db))?.link_slug ?? "");
        expect(await joinLink(db, EMAIL_STUDENT.id, slug)).toEqual({ ok: true, result: "created" });
        const studentRow = await userRow(db, EMAIL_STUDENT.id);

        await applyOk(db, cleanup);

        expect(
          await count(db, `select 1 from public.trainer_profiles where user_id = $1`, [PM.id]),
        ).toBe(0);
        expect(
          await count(
            db,
            `select 1 from public.enrollments where student_id = $1 and trainer_id = $2`,
            [EMAIL_STUDENT.id, PM.id],
          ),
        ).toBe(0);
        expect(await userRow(db, EMAIL_STUDENT.id)).toEqual(studentRow);
      } finally {
        await db.close();
      }
    }, 120_000);
  }

  it(`AUTH-02 학생 되돌리기: set local vocals.dummy_pm_user_id = '<이메일 학생 id>'; + ${APP_CLEANUP}이면 이메일 학생은 가입 중(users 없음, auth·이메일 identity 남음)이고 카카오 PM의 users·trainer_profiles(is_pilot = true)는 그대로다`, async () => {
    const db = await freshDb();
    try {
      await appSignupPm(db);
      await applyOk(db, FILE);
      await emailStudentSignsUp(db);
      const slug = String((await profileOf(db))?.link_slug ?? "");
      expect((await joinLink(db, EMAIL_STUDENT.id, slug)).ok).toBe(true);
      const pmUser = await userRow(db, PM.id);
      const pmProfile = await profileOf(db);
      expect(pmProfile?.is_pilot).toBe(true);

      await applyOk(db, APP_CLEANUP, EMAIL_STUDENT.id);

      expect(await count(db, `select 1 from public.users where id = $1`, [EMAIL_STUDENT.id])).toBe(
        0,
      );
      expect(await count(db, `select 1 from auth.users where id = $1`, [EMAIL_STUDENT.id])).toBe(1);
      expect(
        await count(db, `select 1 from auth.identities where user_id = $1 and provider = 'email'`, [
          EMAIL_STUDENT.id,
        ]),
      ).toBe(1);
      expect(await userRow(db, PM.id)).toEqual(pmUser);
      expect(await profileOf(db)).toEqual(pmProfile);
    } finally {
      await db.close();
    }
  }, 120_000);
});

// ===========================================================================
// 정적 검사
// ===========================================================================

describe("#124 PLT-01 파일 정적 검사", () => {
  it(`PLT-01 ${FILE}에 uuid 리터럴·@ 이메일 주소가 없고 auth.users의 email·raw_user_meta_data, auth.identities의 identity_data를 읽지 않는다`, () => {
    const sql = read(FILE);
    expect(sql, "uuid 리터럴").not.toMatch(UUID_RE);
    expect(sql, "이메일 주소").not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    const body = code(sql);
    expect(/raw_user_meta_data/i.test(body), "raw_user_meta_data").toBe(false);
    expect(/identity_data/i.test(body), "identity_data").toBe(false);
    expect(/\bemail\b/i.test(body), "email 컬럼").toBe(false);
    // PM 찾기는 provider = 'kakao'(이메일 사용자를 세지 않는다, 정한 것 7)
    expect(/auth\.identities/i.test(body), "auth.identities").toBe(true);
    expect(/provider\s*=\s*'kakao'/i.test(body), "provider = 'kakao'").toBe(true);
    // is_pilot만 바꾼다: insert·delete 없음
    expect(/\binsert\s+into\b/i.test(body), "insert into").toBe(false);
    expect(/\bdelete\s+from\b/i.test(body), "delete from").toBe(false);
  });

  it("PLT-01 supabase/ops/ 파일은 이 이슈에서 바뀌지 않고, 로컬 DB 준비·config·package.json·CI가 이 파일을 부르지 않는다", () => {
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
      "--grep=(^|[^0-9])124([^0-9]|$)",
      `${base}..HEAD`,
      "--",
      "supabase/ops",
    );
    expect(touched, "#124 커밋이 supabase/ops/를 바꿨다").toBe("");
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
});

// ===========================================================================
// README
// ===========================================================================

describe("#124 PLT-01 supabase/README.md '두 사람 테스트'", () => {
  function dummySection(): string {
    const text = readme();
    const start = text.indexOf("## 테스트 프로젝트 더미 데이터");
    expect(start, "README '## 테스트 프로젝트 더미 데이터'").toBeGreaterThanOrEqual(0);
    const next = text.indexOf("\n## ", start + 1);
    return text.slice(start, next < 0 ? undefined : next);
  }

  it("PLT-01 '테스트 프로젝트 더미 데이터'에 '두 사람 테스트' 절이 있고 EXPO_PUBLIC_DEV_EMAIL_LOGIN·Auto Confirm·trainer-pilot-on.sql·app-signup-trainer-approve.sql·app-signup-cleanup.sql·vocals.dummy_pm_user_id가 나온다", () => {
    const subsections = dummySection().split(/\n(?=### )/);
    const own = subsections.find((s) => /^### [^\n]*두 사람 테스트/.test(s));
    expect(own, "### …두 사람 테스트… 절").toBeDefined();
    const s = own ?? "";
    for (const word of [
      "EXPO_PUBLIC_DEV_EMAIL_LOGIN",
      "Auto Confirm",
      FILE,
      APPROVE,
      APP_CLEANUP,
      "vocals.dummy_pm_user_id",
    ])
      expect(s.includes(word), word).toBe(true);
  });

  it("PLT-01 README에 비밀번호 예시 값이 없다(두 사람 테스트 절에 password=…·비밀번호: <값> 모양 없음)", () => {
    const s =
      dummySection()
        .split(/\n(?=### )/)
        .find((x) => /^### [^\n]*두 사람 테스트/.test(x)) ?? "";
    expect(s).not.toMatch(/password\s*[:=]\s*['"]?[^\s'"<>]{4,}/i);
    expect(s).not.toMatch(/비밀번호\s*[:=]\s*['"`]?[^\s'"`<>(]{4,}/);
  });

  it("PLT-01 더미 데이터 장 맨 위 파일 목록과 '모드 바꾸는 순서' 표에 trainer-pilot-on.sql(#124)이 있다", () => {
    const section = dummySection();
    const subsections = section.split(/\n(?=### )/);
    const top = subsections[0] ?? "";
    const listLines = top.split("\n").filter((l) => l.trim().startsWith("- "));
    expect(
      listLines.some((l) => l.includes(FILE)),
      "맨 위 목록에 trainer-pilot-on.sql",
    ).toBe(true);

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
    // 이슈 정한 것 10: "앱에서 가입해 승인·파일럿 지정함(#124)" 줄, cleanup app-signup-cleanup.sql
    const row = rows.find((r) => /#124/.test(r[0] ?? ""));
    expect(row, "모드 바꾸는 순서 표에 #124 줄").toBeDefined();
    expect(row?.[0] ?? "", "#124 줄: 파일럿").toMatch(/파일럿/);
    expect(row?.[1] ?? "", "#124 줄의 cleanup").toContain(APP_CLEANUP);
  });
});
