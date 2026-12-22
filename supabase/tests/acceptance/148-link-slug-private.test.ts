// 인수 테스트: 이슈 #148 트레이너 link_slug를 본인·운영자만 읽기 — 완료 조건 1~11, 15(DB·서버 함수·운영 SQL)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #148 완료 조건, docs/decisions.md 2026-12-21 `link_slug` 읽기 좁히기 세부 (1)~(6),
//   docs/erd.md 2장 "`link_slug`"(문서 PR #151), PRD TRN-02, MKT-06, MKT-07, PLT-02, AUTH-05, ADM-02
//
// 계약(이슈 #148 "만드는 것" 그대로)
//   - 새 마이그레이션 하나: trainer_profiles의 anon·authenticated 읽기 권한을 컬럼 단위로(link_slug만 뺀다).
//     읽기 컬럼: user_id, display_name, bio, career, lesson_place, region_id, approval_status, is_pilot, listed, approved_at, created_at.
//     행 정책·insert·update 권한은 그대로.
//   - public.find_trainer_by_link_slug(slug text) returns table(user_id uuid, is_pilot boolean)
//       anon·authenticated 실행. security definer, search_path = ''. 정확히 같은 slug의 트레이너가 approved이고
//       users.status = active일 때만 한 줄, 그 밖에는 빈 결과. link_slug를 돌려주지 않는다. 인자 이름은 slug(PostgREST rpc { slug }).
//   - public.my_trainer_link_slug() returns text
//       authenticated만 실행(anon은 권한 오류). 부른 사람(auth.uid())의 link_slug, 트레이너 프로필이 없으면 null. 인자 없음.
//   - 서버 함수(join-trainer-link)·운영 SQL(supabase/ops)·테스트 프로젝트 SQL은 서버 권한이라 바뀌지 않는다.
//   - qa-boundaries.test.ts: public의 SECURITY DEFINER는 위 두 함수만 허용(#148에서 QA가 고침).
//
// 개발 전에는 함수가 없고 link_slug가 읽혀서 대부분 실패한다. 정상이다. "준비 상태 확인"과 회귀(지금도 맞는 것)는 개발 전에도 통과한다.
import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  SUPABASE_DIR,
  anon,
  asUser,
  migrationFiles,
  queryAs,
  service,
  withActor,
} from "../helpers/db.ts";
import type { Actor } from "../helpers/db.ts";
import { describeRlsMatrix } from "../helpers/rls-matrix.ts";
import { ALL_TRAINER_IDS, APPROVED_TRAINER_IDS, NEW_USER_ID, SEED } from "../helpers/seed-ids.ts";
import {
  ALL_TABLES,
  SLUG,
  U81,
  createBundle81Db,
  loadJoinTrainerLink,
  savepointDb,
  snapshot,
} from "./81-fixture.ts";
import { OPS, TR, createOps80Db, describeRun, opsSql, runSql, scenario } from "./80-fixture.ts";

let db: PGlite;

beforeAll(async () => {
  db = await createBundle81Db();
}, 120_000);
afterAll(async () => {
  await db?.close();
});

/** link_slug를 뺀 읽기 컬럼(이슈 #148 "만드는 것") */
const PUBLIC_COLUMNS = [
  "user_id",
  "display_name",
  "bio",
  "career",
  "lesson_place",
  "region_id",
  "approval_status",
  "is_pilot",
  "listed",
  "approved_at",
  "created_at",
] as const;
const COLS = PUBLIC_COLUMNS.join(", ");

const student1 = asUser(SEED.student1);
/** seed: trainerSuspended(정지)와 수강 관계가 있는 학생(seed enrollments ...0024) */
const student2 = asUser(SEED.student2);
const approvedTrainer = asUser(SEED.trainerApproved);
const pendingTrainer = asUser(SEED.trainerPending);
const suspendedTrainer = asUser(SEED.trainerSuspended);
const admin = asUser(SEED.admin);

/** SQL 오류 코드(없으면 null). 항상 되돌린다 */
async function errorCode(
  actor: Actor,
  sql: string,
  params: unknown[] = [],
  setup?: (tx: Transaction) => Promise<void>,
) {
  try {
    await queryAs(db, actor, sql, params, setup ? { setup } : {});
    return null;
  } catch (e) {
    return String((e as { code?: unknown }).code ?? (e instanceof Error ? e.message : e));
  }
}

const find = (actor: Actor, slug: string | null, setup?: (tx: Transaction) => Promise<void>) =>
  queryAs<{ user_id: string; is_pilot: boolean }>(
    db,
    actor,
    `select * from public.find_trainer_by_link_slug(slug => $1)`,
    [slug],
    setup ? { setup } : {},
  ).then((r) => r.rows);

const mySlug = (actor: Actor, setup?: (tx: Transaction) => Promise<void>) =>
  queryAs<{ v: string | null }>(
    db,
    actor,
    `select public.my_trainer_link_slug() as v`,
    [],
    setup ? { setup } : {},
  ).then((r) => r.rows);

/** seed의 link_slug(서버 권한으로 읽는다) */
async function slugOf(userId: string): Promise<string> {
  const r = await db.query<{ s: string }>(
    `select link_slug as s from public.trainer_profiles where user_id = $1`,
    [userId],
  );
  return r.rows[0]?.s ?? "";
}

// ===========================================================================
// 준비 상태 확인 (개발 전에도 통과)
// ===========================================================================

describe("#148 준비 상태 확인(판정 대상 트레이너·학생이 있다)", () => {
  it("seed·#81 준비 데이터의 link_slug·상태가 판정에 쓰는 대로다", async () => {
    const r = await db.query<{
      id: string;
      slug: string;
      a: string;
      pilot: boolean;
      listed: boolean;
      st: string;
    }>(
      `select tp.user_id as id, tp.link_slug as slug, tp.approval_status::text as a, tp.is_pilot as pilot, tp.listed, u.status::text as st
         from public.trainer_profiles tp join public.users u on u.id = tp.user_id order by tp.link_slug`,
    );
    const by = Object.fromEntries(r.rows.map((x) => [x.slug, x]));
    expect(by["seed-approved"]).toMatchObject({
      id: SEED.trainerApproved,
      a: "approved",
      pilot: false,
      listed: true,
      st: "active",
    });
    expect(by["seed-unlisted"]).toMatchObject({
      id: SEED.trainerUnlisted,
      a: "approved",
      pilot: false,
      listed: false,
      st: "active",
    });
    expect(by["seed-pilot"]).toMatchObject({
      id: SEED.trainerPilot,
      a: "approved",
      pilot: true,
      st: "active",
    });
    expect(by["seed-pending"]).toMatchObject({ id: SEED.trainerPending, a: "pending" });
    expect(by["seed-rejected"]).toMatchObject({ id: SEED.trainerRejected, a: "rejected" });
    expect(by["seed-suspended"]).toMatchObject({ id: SEED.trainerSuspended, a: "suspended" });
    expect(by[SLUG.WD_TRAINER]).toMatchObject({
      id: U81.WD_TRAINER,
      a: "approved",
      pilot: true,
      st: "withdrawn",
    });
    expect(by[SLUG.MISSING]).toBeUndefined();
    const e = await db.query(
      `select 1 from public.enrollments where student_id = $1 and trainer_id = $2`,
      [SEED.student2, SEED.trainerSuspended],
    );
    expect(e.rows).toHaveLength(1);
  });
});

// ===========================================================================
// 1·2 link_slug 직접 읽기·조건 → 권한 오류
// ===========================================================================

describeRlsMatrix(
  {
    title: "#148 완료 조건 1·2·3 trainer_profiles 컬럼 단위 읽기 권한 — MKT-06, MKT-07, ADM-02",
    actors: {
      anon,
      학생: student1,
      "정지 트레이너의 학생": student2,
      "다른 트레이너": approvedTrainer,
      "pending 트레이너(본인)": pendingTrainer,
      운영자: admin,
    },
    cases: {
      "link_slug 읽기(approved 공개)": {
        select: {
          sql: `select link_slug from public.trainer_profiles where user_id = $1`,
          params: [SEED.trainerPilot],
        },
      },
      "link_slug 읽기(본인 pending)": {
        select: {
          sql: `select link_slug from public.trainer_profiles where user_id = $1`,
          params: [SEED.trainerPending],
        },
      },
      "link_slug 조건(where)": {
        select: {
          sql: `select user_id from public.trainer_profiles where link_slug = 'seed-pilot'`,
        },
      },
      "공개 컬럼(approved)": {
        select: {
          sql: `select ${COLS} from public.trainer_profiles where user_id = $1`,
          params: [SEED.trainerUnlisted],
        },
      },
      "공개 컬럼(pending)": {
        select: {
          sql: `select ${COLS} from public.trainer_profiles where user_id = $1`,
          params: [SEED.trainerPending],
        },
      },
      "공개 컬럼(suspended)": {
        select: {
          sql: `select ${COLS} from public.trainer_profiles where user_id = $1`,
          params: [SEED.trainerSuspended],
        },
      },
    },
    rows: [
      ["anon", "link_slug 읽기(approved 공개)", "deny", "-", "-", "-"],
      ["학생", "link_slug 읽기(approved 공개)", "deny", "-", "-", "-"],
      ["다른 트레이너", "link_slug 읽기(approved 공개)", "deny", "-", "-", "-"],
      ["운영자", "link_slug 읽기(approved 공개)", "deny", "-", "-", "-"],
      ["pending 트레이너(본인)", "link_slug 읽기(본인 pending)", "deny", "-", "-", "-"],
      ["anon", "link_slug 조건(where)", "deny", "-", "-", "-"],
      ["학생", "link_slug 조건(where)", "deny", "-", "-", "-"],
      ["다른 트레이너", "link_slug 조건(where)", "deny", "-", "-", "-"],
      ["운영자", "link_slug 조건(where)", "deny", "-", "-", "-"],
      ["anon", "공개 컬럼(approved)", "allow", "-", "-", "-"],
      ["학생", "공개 컬럼(approved)", "allow", "-", "-", "-"],
      ["다른 트레이너", "공개 컬럼(approved)", "allow", "-", "-", "-"],
      ["운영자", "공개 컬럼(approved)", "allow", "-", "-", "-"],
      ["anon", "공개 컬럼(pending)", "deny", "-", "-", "-"],
      ["학생", "공개 컬럼(pending)", "deny", "-", "-", "-"],
      ["다른 트레이너", "공개 컬럼(pending)", "deny", "-", "-", "-"],
      ["pending 트레이너(본인)", "공개 컬럼(pending)", "allow", "-", "-", "-"],
      ["운영자", "공개 컬럼(pending)", "allow", "-", "-", "-"],
      ["anon", "공개 컬럼(suspended)", "deny", "-", "-", "-"],
      ["학생", "공개 컬럼(suspended)", "deny", "-", "-", "-"],
      ["정지 트레이너의 학생", "공개 컬럼(suspended)", "allow", "-", "-", "-"],
      ["운영자", "공개 컬럼(suspended)", "allow", "-", "-", "-"],
    ],
  },
  { db: () => db },
);

describe("#148 완료 조건 1 anon·학생·다른 트레이너는 approved 공개 트레이너의 link_slug를 select로 읽을 수 없다(권한 오류) — MKT-06", () => {
  const readers: [string, Actor][] = [
    ["anon", anon],
    ["학생", student1],
    ["다른 트레이너", approvedTrainer],
  ];
  const targets: [string, string][] = [
    ["approved·listed", SEED.trainerApproved],
    ["approved·listed = false", SEED.trainerUnlisted],
    ["approved·파일럿", SEED.trainerPilot],
  ];
  for (const [who, actor] of readers)
    for (const [label, target] of targets) {
      if (who === "다른 트레이너" && target === SEED.trainerApproved) continue; // 본인
      it(`MKT-06 ${who} → ${label}: select link_slug는 42501`, async () => {
        expect(
          await errorCode(
            actor,
            `select link_slug from public.trainer_profiles where user_id = $1`,
            [target],
          ),
        ).toBe("42501");
      });
    }
  it.each(readers)(
    "MKT-06 %s: select *·to_jsonb(행)·행 전체 글자도 42501(link_slug가 들어가므로)",
    async (_n, actor) => {
      for (const sql of [
        `select * from public.trainer_profiles`,
        `select to_jsonb(tp) from public.trainer_profiles tp`,
        `select tp::text from public.trainer_profiles tp`,
      ])
        expect(await errorCode(actor, sql), sql).toBe("42501");
    },
  );
  it.each([
    ["본인 트레이너(approved)", approvedTrainer, SEED.trainerApproved],
    ["운영자", admin, SEED.trainerPilot],
  ] as [string, Actor, string][])(
    "MKT-06 %s도 테이블에서 link_slug를 직접 읽지 못한다(본인은 my_trainer_link_slug, 운영자는 SQL Editor·서버 권한 — erd 2장)",
    async (_n, actor, target) => {
      expect(
        await errorCode(actor, `select link_slug from public.trainer_profiles where user_id = $1`, [
          target,
        ]),
      ).toBe("42501");
    },
  );
  it("MKT-06 다른 테이블에서 trainer_profiles를 이어 읽어도 link_slug는 42501(enrollments → trainer_profiles)", async () => {
    expect(
      await errorCode(
        student1,
        `select tp.link_slug from public.enrollments e join public.trainer_profiles tp on tp.user_id = e.trainer_id where e.student_id = $1`,
        [SEED.student1],
      ),
    ).toBe("42501");
  });
  it("MKT-06 카탈로그: anon·authenticated에게 trainer_profiles 테이블 단위 SELECT와 link_slug 컬럼 SELECT가 없다", async () => {
    const r = await db.query<{ role: string; table_sel: boolean; col_sel: boolean }>(
      `select r as role,
              has_table_privilege(r, 'public.trainer_profiles', 'SELECT') as table_sel,
              has_column_privilege(r, 'public.trainer_profiles', 'link_slug', 'SELECT') as col_sel
         from unnest(array['anon', 'authenticated']) r order by r`,
    );
    // has_table_privilege(SELECT)는 컬럼 단위 권한만 있으면 false다
    expect(r.rows).toEqual([
      { role: "anon", table_sel: false, col_sel: false },
      { role: "authenticated", table_sel: false, col_sel: false },
    ]);
  });
  it("TRN-02 서버 권한(service_role)은 link_slug를 그대로 읽는다", async () => {
    const r = await queryAs<{ link_slug: string }>(
      db,
      service,
      `select link_slug from public.trainer_profiles where user_id = $1`,
      [SEED.trainerPilot],
    );
    expect(r.rows).toEqual([{ link_slug: "seed-pilot" }]);
  });
});

describe("#148 완료 조건 2 anon·로그인 사용자는 where link_slug = … 조건으로 trainer_profiles를 조회할 수 없다(권한 오류) — MKT-06", () => {
  const actors: [string, Actor][] = [
    ["anon", anon],
    ["학생", student1],
    ["다른 트레이너", approvedTrainer],
    ["pending 트레이너", pendingTrainer],
    ["운영자", admin],
  ];
  const conditions = [
    `link_slug = 'seed-pilot'`,
    `link_slug like 'seed-%'`,
    `link_slug in ('seed-pilot', 'seed-approved')`,
    `link_slug is not null`,
    `lower(link_slug) = 'seed-pilot'`,
  ];
  for (const [who, actor] of actors)
    it(`MKT-06 ${who}: where ${conditions.length}가지 모양(=, like, in, is not null, 함수) 모두 42501`, async () => {
      for (const c of conditions)
        expect(
          await errorCode(actor, `select user_id from public.trainer_profiles where ${c}`),
          c,
        ).toBe("42501");
      expect(
        await errorCode(actor, `select user_id from public.trainer_profiles order by link_slug`),
        "order by",
      ).toBe("42501");
    });
});

// ===========================================================================
// 3 link_slug를 뺀 컬럼은 지금과 같은 행 범위로 읽는다
// ===========================================================================

describe("#148 완료 조건 3 link_slug를 뺀 컬럼은 지금과 같은 행 범위(공개·본인·운영자·정지 트레이너의 수강 학생)로 읽는다 — MKT-07, ADM-02", () => {
  // #169 T7(docs/erd.md 2장 "탈퇴 처리"): 탈퇴한 트레이너(U81.WD_TRAINER, users withdrawn·프로필 approved·파일럿)는
  // 공개 판정에서 빠져 운영자 말고는 아무에게도 보이지 않는다(이슈 #169 완료 조건 13).
  const cases: [string, Actor, string[]][] = [
    ["anon", anon, [...APPROVED_TRAINER_IDS, U81.PILOT, U81.PILOT2]],
    ["학생(수강 관계: 비노출·파일럿)", student1, [...APPROVED_TRAINER_IDS, U81.PILOT, U81.PILOT2]],
    [
      "정지 트레이너의 학생",
      student2,
      [...APPROVED_TRAINER_IDS, U81.PILOT, U81.PILOT2, SEED.trainerSuspended],
    ],
    ["다른 트레이너(approved)", approvedTrainer, [...APPROVED_TRAINER_IDS, U81.PILOT, U81.PILOT2]],
    [
      "pending 트레이너(본인 포함)",
      pendingTrainer,
      [...APPROVED_TRAINER_IDS, U81.PILOT, U81.PILOT2, SEED.trainerPending],
    ],
    [
      "suspended 트레이너(본인 포함)",
      suspendedTrainer,
      [...APPROVED_TRAINER_IDS, U81.PILOT, U81.PILOT2, SEED.trainerSuspended],
    ],
    ["운영자(전부)", admin, [...ALL_TRAINER_IDS, U81.PILOT, U81.PILOT2, U81.WD_TRAINER]],
  ];
  it.each(cases)(
    "MKT-07 ADM-02 %s: 11개 컬럼으로 보이는 행과 값이 서버 권한으로 읽은 그 행과 같다",
    async (_n, actor, ids) => {
      const r = await queryAs<Record<string, unknown>>(
        db,
        actor,
        `select ${COLS} from public.trainer_profiles order by user_id`,
      );
      expect(r.rows.map((x) => x.user_id)).toEqual([...ids].sort());
      const truth = await db.query<Record<string, unknown>>(
        `select ${COLS} from public.trainer_profiles where user_id = any($1::uuid[]) order by user_id`,
        [ids],
      );
      expect(r.rows).toEqual(truth.rows);
    },
  );
  it("MKT-07 공개 컬럼 11개 각각에 anon·authenticated SELECT 권한이 있다(link_slug만 빠진다)", async () => {
    const r = await db.query<{ role: string; col: string; ok: boolean }>(
      `select r as role, c as col, has_column_privilege(r, 'public.trainer_profiles', c, 'SELECT') as ok
         from unnest(array['anon', 'authenticated']) r, unnest($1::text[]) c`,
      [[...PUBLIC_COLUMNS]],
    );
    expect(r.rows.filter((x) => !x.ok)).toEqual([]);
    // 표의 모든 컬럼 = 공개 11개 + link_slug (새 컬럼이 생기면 읽기 권한 목록에도 더한다, erd 2장)
    const cols = await db.query<{ c: string }>(
      `select column_name as c from information_schema.columns where table_schema = 'public' and table_name = 'trainer_profiles' order by 1`,
    );
    expect(cols.rows.map((x) => x.c)).toEqual([...PUBLIC_COLUMNS, "link_slug"].sort());
  });
  it("MKT-07 다른 테이블에서 이어 읽는 trainer_profiles(display_name)은 그대로 된다(학생의 수강 트레이너 이름)", async () => {
    const r = await queryAs<{ display_name: string }>(
      db,
      student1,
      `select tp.display_name from public.enrollments e join public.trainer_profiles tp on tp.user_id = e.trainer_id
        where e.student_id = $1 order by 1`,
      [SEED.student1],
    );
    expect(r.rows.length).toBeGreaterThan(0);
  });
});

// ===========================================================================
// 4~7 find_trainer_by_link_slug
// ===========================================================================

describe("#148 완료 조건 4 find_trainer_by_link_slug: approved·active 트레이너의 slug면 user_id·is_pilot 한 줄(listed = false여도) — TRN-02, MKT-07", () => {
  const callers: [string, Actor][] = [
    ["anon", anon],
    ["학생", student1],
    ["트레이너", approvedTrainer],
  ];
  const hits: [string, string, string, boolean][] = [
    ["approved·listed", "seed-approved", SEED.trainerApproved, false],
    ["approved·listed = false", "seed-unlisted", SEED.trainerUnlisted, false],
    ["approved·파일럿", "seed-pilot", SEED.trainerPilot, true],
    ["#81 파일럿", SLUG.PILOT, U81.PILOT, true],
    ["#81 파일럿·listed = false", SLUG.PILOT2, U81.PILOT2, true],
  ];
  for (const [who, actor] of callers)
    it.each(hits)(`TRN-02 ${who}: %s → [{ user_id, is_pilot }]`, async (_n, slug, id, pilot) => {
      expect(await find(actor, slug)).toEqual([{ user_id: id, is_pilot: pilot }]);
    });
  it("TRN-02 위치 인자로 불러도 같다(find_trainer_by_link_slug('seed-pilot'))", async () => {
    const r = await queryAs(
      db,
      anon,
      `select * from public.find_trainer_by_link_slug('seed-pilot')`,
    );
    expect(r.rows).toEqual([{ user_id: SEED.trainerPilot, is_pilot: true }]);
  });
  it("TRN-02 결과는 지금 상태를 따른다: 파일럿을 해제하면 is_pilot false, 승인하면 찾힌다", async () => {
    const rows = await find(anon, "seed-pilot", async (tx) => {
      await tx.query(`update public.trainer_profiles set is_pilot = false where user_id = $1`, [
        SEED.trainerPilot,
      ]);
    });
    expect(rows).toEqual([{ user_id: SEED.trainerPilot, is_pilot: false }]);
    const approved = await find(student1, "seed-pending", async (tx) => {
      await tx.query(
        `update public.trainer_profiles set approval_status = 'approved' where user_id = $1`,
        [SEED.trainerPending],
      );
    });
    expect(approved).toEqual([{ user_id: SEED.trainerPending, is_pilot: false }]);
  });
  it("TRN-02 함수 모양: public.find_trainer_by_link_slug(slug text) returns table(user_id uuid, is_pilot boolean), anon·authenticated 실행", async () => {
    const r = await db.query<{
      args: string;
      result: string;
      anon: boolean;
      auth: boolean;
      definer: boolean;
      config: string[] | null;
    }>(
      `select pg_get_function_arguments(p.oid) as args, pg_get_function_result(p.oid) as result,
              has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth,
              p.prosecdef as definer, p.proconfig as config
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'find_trainer_by_link_slug'`,
    );
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({
      args: "slug text",
      result: "TABLE(user_id uuid, is_pilot boolean)",
      anon: true,
      auth: true,
      definer: true,
    });
    expect(r.rows[0]?.config ?? []).toContain('search_path=""');
  });
});

describe("#148 완료 조건 5 find_trainer_by_link_slug: 없는 slug·pending·rejected·suspended·탈퇴·빈 글자는 모두 빈 결과(구분하지 않음) — TRN-02, AUTH-05, ADM-02", () => {
  const misses: [string, string | null][] = [
    ["없는 slug", SLUG.MISSING],
    ["pending", "seed-pending"],
    ["rejected", "seed-rejected"],
    ["suspended", "seed-suspended"],
    ["탈퇴(users withdrawn, 프로필 approved·파일럿)", SLUG.WD_TRAINER],
    ["빈 글자", ""],
    ["null", null],
  ];
  const callers: [string, Actor][] = [
    ["anon", anon],
    ["학생", student1],
    ["정지 트레이너의 학생", student2],
    ["운영자", admin],
  ];
  for (const [who, actor] of callers)
    it.each(misses)(`AUTH-05 ADM-02 ${who}: %s → [] (오류 아님)`, async (_n, slug) => {
      expect(await find(actor, slug)).toEqual([]);
    });
  it("AUTH-05 본인이 불러도 승인 전·정지면 빈 결과(본인 slug는 my_trainer_link_slug로)", async () => {
    expect(await find(pendingTrainer, "seed-pending")).toEqual([]);
    expect(await find(suspendedTrainer, "seed-suspended")).toEqual([]);
  });
  it("ADM-02 approved 트레이너가 탈퇴하면 그때부터 빈 결과", async () => {
    const rows = await find(anon, "seed-pilot", async (tx) => {
      await tx.query(`update public.users set status = 'withdrawn' where id = $1`, [
        SEED.trainerPilot,
      ]);
    });
    expect(rows).toEqual([]);
  });
  it("ADM-02 approved 트레이너가 정지되면 그때부터 빈 결과", async () => {
    const rows = await find(anon, "seed-approved", async (tx) => {
      await tx.query(
        `update public.trainer_profiles set approval_status = 'suspended' where user_id = $1`,
        [SEED.trainerApproved],
      );
    });
    expect(rows).toEqual([]);
  });
});

describe("#148 완료 조건 6 find_trainer_by_link_slug: slug 일부·대소문자 다른 값·와일드카드로 찾지 못한다(정확히 같을 때만) — TRN-02", () => {
  const variants: [string, string][] = [
    ["앞부분", "seed-pil"],
    ["뒷부분", "pilot"],
    ["대문자", "SEED-PILOT"],
    ["첫 글자만 대문자", "Seed-pilot"],
    ["%", "%"],
    ["seed-%", "seed-%"],
    ["%pilot", "%pilot"],
    ["_ 한 글자", "seed-pilo_"],
    ["앞 공백", " seed-pilot"],
    ["뒤 공백", "seed-pilot "],
    ["정규식 .*", "seed-.*"],
    ["#81 slug 대문자", SLUG.PILOT.toUpperCase()],
  ];
  it.each(variants)("TRN-02 %s(%j) → []", async (_n, slug) => {
    expect(await find(anon, slug)).toEqual([]);
    expect(await find(student1, slug)).toEqual([]);
  });
  it("TRN-02 같은 값이면 찾는다(위 판정이 함수가 없어서 빈 것이 아님을 확인)", async () => {
    expect(await find(anon, "seed-pilot")).toEqual([
      { user_id: SEED.trainerPilot, is_pilot: true },
    ]);
  });
});

describe("#148 완료 조건 7 find_trainer_by_link_slug의 결과에 link_slug 컬럼이 없다 — MKT-06", () => {
  it("MKT-06 결과 컬럼은 user_id·is_pilot 두 개뿐이다(실행 결과 필드)", async () => {
    const fields = await withActor(db, anon, async (tx) => {
      const r = await tx.query(`select * from public.find_trainer_by_link_slug('seed-pilot')`);
      return r.fields.map((f) => f.name);
    });
    expect(fields).toEqual(["user_id", "is_pilot"]);
  });
  it("MKT-06 결과 값 어디에도 slug 글자가 없다", async () => {
    const r = await queryAs(
      db,
      anon,
      `select to_jsonb(t)::text as j from public.find_trainer_by_link_slug('seed-pilot') t`,
    );
    expect(r.rows).toHaveLength(1);
    expect(JSON.stringify(r.rows)).not.toContain("seed-pilot");
  });
});

// ===========================================================================
// 8 my_trainer_link_slug
// ===========================================================================

describe("#148 완료 조건 8 my_trainer_link_slug(): 부른 트레이너 자기 link_slug, 학생·프로필 없는 사용자는 null, anon은 부를 수 없다 — TRN-02", () => {
  it.each([
    ["approved", SEED.trainerApproved, "seed-approved"],
    ["approved·파일럿", SEED.trainerPilot, "seed-pilot"],
    ["pending", SEED.trainerPending, "seed-pending"],
    ["suspended", SEED.trainerSuspended, "seed-suspended"],
    ["#81 파일럿", U81.PILOT, SLUG.PILOT],
  ])("TRN-02 %s 트레이너 → 자기 slug", async (_n, id, slug) => {
    expect(await mySlug(asUser(id))).toEqual([{ v: slug }]);
  });
  it.each([
    ["학생", SEED.student1],
    ["정지 트레이너의 학생", SEED.student2],
    ["운영자(트레이너 프로필 없음)", SEED.admin],
  ])("TRN-02 %s → null", async (_n, id) => {
    expect(await mySlug(asUser(id))).toEqual([{ v: null }]);
  });
  it("TRN-02 트레이너 프로필이 아직 없는 트레이너 사용자 → null, 프로필을 만들면 그 slug", async () => {
    const setup = async (tx: Transaction) => {
      await tx.query(`insert into auth.users (id) values ($1)`, [NEW_USER_ID]);
      await tx.query(
        `insert into public.users (id, role, nickname) values ($1, 'trainer', '새트레이너')`,
        [NEW_USER_ID],
      );
    };
    expect(await mySlug(asUser(NEW_USER_ID), setup)).toEqual([{ v: null }]);
    const both = await withActor(
      db,
      asUser(NEW_USER_ID),
      async (tx) => {
        await tx.query(
          `insert into public.trainer_profiles (user_id, display_name) values ($1, '새 트레이너')`,
          [NEW_USER_ID],
        );
        return (await tx.query<{ v: string | null }>(`select public.my_trainer_link_slug() as v`))
          .rows[0]?.v;
      },
      { setup },
    );
    expect(both).toMatch(/^[0-9a-f]{12}$/);
  });
  it("TRN-02 anon은 부를 수 없다(42501)", async () => {
    expect(await errorCode(anon, `select public.my_trainer_link_slug()`)).toBe("42501");
  });
  it("TRN-02 두 트레이너가 각각 부르면 각자 것만(남의 slug를 받는 인자가 없다)", async () => {
    expect(await mySlug(approvedTrainer)).toEqual([{ v: await slugOf(SEED.trainerApproved) }]);
    expect(await mySlug(pendingTrainer)).toEqual([{ v: await slugOf(SEED.trainerPending) }]);
    expect(
      await errorCode(approvedTrainer, `select public.my_trainer_link_slug($1)`, [
        SEED.trainerPending,
      ]),
    ).not.toBeNull();
  });
  it("TRN-02 함수 모양: public.my_trainer_link_slug() returns text, 인자 없음, authenticated만 실행", async () => {
    const r = await db.query<{
      args: string;
      result: string;
      anon: boolean;
      auth: boolean;
      pub: boolean;
      definer: boolean;
      config: string[] | null;
    }>(
      `select pg_get_function_arguments(p.oid) as args, pg_get_function_result(p.oid) as result,
              has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth,
              exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0) as pub,
              p.prosecdef as definer, p.proconfig as config
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'my_trainer_link_slug'`,
    );
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({
      args: "",
      result: "text",
      anon: false,
      auth: true,
      pub: false,
      definer: true,
    });
    expect(r.rows[0]?.config ?? []).toContain('search_path=""');
  });
});

// ===========================================================================
// 9 다른 트레이너의 link_slug를 얻는 함수·뷰가 없다
// ===========================================================================

describe("#148 완료 조건 9 본인·운영자 외의 사용자가 다른 트레이너의 link_slug를 얻는 DB 함수·뷰가 없다 — MKT-06", () => {
  it("MKT-06 anon·authenticated가 실행할 수 있는 함수 중 본문에 link_slug가 있는 것은 #148의 두 함수뿐이다(트리거 함수 제외)", async () => {
    const r = await db.query<{ sig: string }>(
      `select n.nspname || '.' || p.proname || '(' || pg_get_function_arguments(p.oid) || ')' as sig
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname not in ('pg_catalog', 'information_schema')
          and p.prorettype <> 'trigger'::regtype
          and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
          and p.prosrc ~* 'link_slug'
        order by 1`,
    );
    expect(r.rows.map((x) => x.sig)).toEqual([
      "public.find_trainer_by_link_slug(slug text)",
      "public.my_trainer_link_slug()",
    ]);
  });
  it("MKT-06 anon·authenticated가 읽을 수 있는 뷰·구체화 뷰 중 link_slug를 쓰는 것이 없다", async () => {
    const r = await db.query<{ name: string }>(
      `select n.nspname || '.' || c.relname as name
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where c.relkind in ('v', 'm') and n.nspname not in ('pg_catalog', 'information_schema')
          and (has_table_privilege('anon', c.oid, 'SELECT') or has_table_privilege('authenticated', c.oid, 'SELECT')
               or exists (select 1 from information_schema.column_privileges cp
                           where cp.table_schema = n.nspname and cp.table_name = c.relname
                             and cp.grantee in ('anon', 'authenticated') and cp.privilege_type = 'SELECT'))
          and pg_get_viewdef(c.oid) ~* 'link_slug'`,
    );
    expect(r.rows).toEqual([]);
  });
  it("MKT-06 학생·다른 트레이너가 #148 함수로 얻을 수 있는 slug 글자는 없다(find는 slug를 돌려주지 않고, my는 자기 것뿐)", async () => {
    const allSlugs = (
      await db.query<{ s: string }>(`select link_slug as s from public.trainer_profiles`)
    ).rows.map((x) => x.s);
    const got: string[] = [];
    for (const actor of [student1, student2, approvedTrainer]) {
      for (const slug of allSlugs) got.push(JSON.stringify(await find(actor, slug)));
      got.push(JSON.stringify(await mySlug(actor)));
    }
    const text = got.join("\n");
    const mine = await slugOf(SEED.trainerApproved);
    for (const s of allSlugs.filter((x) => x !== mine)) expect(text, s).not.toContain(`"${s}"`);
  });
});

// ===========================================================================
// 10 join-trainer-link 결과는 그대로
// ===========================================================================

describe("#148 완료 조건 10 join-trainer-link의 결과(파일럿 링크 합류 trainer_link·pilot_free, 없는 링크 오류)가 바뀌지 않는다 — PLT-02", () => {
  async function withJoin<T>(
    fn: (
      join: (callerId: string, body: unknown) => Promise<unknown>,
      tx: Transaction,
    ) => Promise<T>,
  ) {
    const joinTrainerLink = await loadJoinTrainerLink();
    let result: T | undefined;
    let failure: unknown;
    let failed = false;
    await db.transaction(async (tx) => {
      try {
        await tx.exec("set local role service_role");
        const joinDb = savepointDb(tx);
        result = await fn(
          (callerId, body) => joinTrainerLink({ db: joinDb }, { callerId, body }),
          tx,
        );
      } catch (e) {
        failed = true;
        failure = e;
      }
      await tx.rollback();
    });
    if (failed) throw failure;
    return result as T;
  }
  it("PLT-02 파일럿 링크: created, enrollments 한 줄(source trainer_link, pilot_free true)", async () => {
    await withJoin(async (join, tx) => {
      expect(await join(U81.STUDENT, { link_slug: SLUG.PILOT })).toEqual({
        ok: true,
        result: "created",
      });
      const r = await tx.query(
        `select source::text, pilot_free from public.enrollments where student_id = $1 and trainer_id = $2`,
        [U81.STUDENT, U81.PILOT],
      );
      expect(r.rows).toEqual([{ source: "trainer_link", pilot_free: true }]);
      expect(await join(U81.STUDENT, { link_slug: SLUG.PILOT })).toEqual({
        ok: true,
        result: "already_enrolled",
      });
    });
  });
  it.each([
    ["없는 링크", SLUG.MISSING],
    ["pending", "seed-pending"],
    ["suspended", "seed-suspended"],
    ["탈퇴 트레이너", SLUG.WD_TRAINER],
  ])("PLT-02 %s: link_unavailable, 아무 표도 바뀌지 않는다", async (_n, slug) => {
    await withJoin(async (join, tx) => {
      const before = await snapshot(tx);
      const r = (await join(U81.STUDENT, { link_slug: slug })) as { ok: boolean; error?: string };
      expect(r).toMatchObject({ ok: false, error: "link_unavailable" });
      expect(await snapshot(tx)).toEqual(before);
    });
  });
  it("PLT-02 파일럿이 아닌 approved: not_pilot(그대로)", async () => {
    await withJoin(async (join) => {
      expect(await join(U81.STUDENT, { link_slug: "seed-approved" })).toMatchObject({
        ok: false,
        error: "not_pilot",
      });
    });
  });
  it("PLT-02 판정 표 목록이 그대로다(81-fixture ALL_TABLES에 trainer_profiles 포함)", () => {
    expect(ALL_TABLES).toContain("trainer_profiles");
  });
});

// ===========================================================================
// 11 운영 SQL·테스트 프로젝트 SQL은 link_slug로 그대로 동작
// ===========================================================================

describe("#148 완료 조건 11 운영 SQL(trainers-pending·trainer-approve·pilot-on·pilot-off)과 테스트 프로젝트 SQL이 link_slug로 그대로 동작한다 — TRN-02", () => {
  let opsDb: PGlite;
  beforeAll(async () => {
    opsDb = await createOps80Db();
  }, 120_000);
  afterAll(async () => {
    await opsDb?.close();
  });
  it("TRN-02 trainers-pending.sql: 결과에 link_slug가 있다", async () => {
    await scenario(opsDb, async () => {
      const run = await runSql(opsDb, opsSql(OPS.trainersPending));
      expect(run.error, describeRun(run)).toBeNull();
      expect(run.lastFields).toContain("link_slug");
      expect(run.last.map((r) => r.link_slug)).toContain(TR.P_OK.slug);
    });
  });
  it("TRN-02 trainer-approve.sql(link_slug 입력) → approved, 결과의 link_slug가 그 값", async () => {
    await scenario(opsDb, async () => {
      const run = await runSql(opsDb, opsSql(OPS.trainerApprove), { link_slug: TR.P_OK.slug });
      expect(run.error, describeRun(run)).toBeNull();
      expect(run.last).toEqual([
        expect.objectContaining({ link_slug: TR.P_OK.slug, approval_status: "approved" }),
      ]);
    });
  });
  it("TRN-02 pilot-on.sql → pilot-off.sql(link_slug 입력): is_pilot true → false, 결과의 link_slug가 그 값", async () => {
    await scenario(opsDb, async () => {
      const on = await runSql(opsDb, opsSql(OPS.pilotOn), { link_slug: TR.A.slug });
      expect(on.error, describeRun(on)).toBeNull();
      expect(on.last).toEqual([expect.objectContaining({ link_slug: TR.A.slug, is_pilot: true })]);
      const off = await runSql(opsDb, opsSql(OPS.pilotOff), { link_slug: TR.A.slug });
      expect(off.error, describeRun(off)).toBeNull();
      expect(off.last).toEqual([
        expect.objectContaining({ link_slug: TR.A.slug, is_pilot: false }),
      ]);
    });
  });
  it("TRN-02 운영 SQL·테스트 프로젝트 SQL 파일은 클라이언트 역할(anon·authenticated)로 바꾸지 않는다(SQL Editor = postgres로 실행)", () => {
    const files = [
      ...readdirSync(join(SUPABASE_DIR, "ops"))
        .filter((f) => f.endsWith(".sql"))
        .map((f) => join(SUPABASE_DIR, "ops", f)),
      ...readdirSync(join(SUPABASE_DIR, "test-project"))
        .filter((f) => f.endsWith(".sql"))
        .map((f) => join(SUPABASE_DIR, "test-project", f)),
    ];
    const withSlug = files.filter((f) => /link_slug/.test(readFileSync(f, "utf8")));
    expect(withSlug.length).toBeGreaterThan(0);
    for (const f of withSlug)
      expect(readFileSync(f, "utf8"), basename(f)).not.toMatch(
        /set\s+(local\s+)?role\s+(anon|authenticated)/i,
      );
  });
});

// ===========================================================================
// 15 기존 마이그레이션은 그대로, 새 마이그레이션 하나
// ===========================================================================

describe("#148 완료 조건 15 기존 마이그레이션은 바뀌지 않고 새 마이그레이션 하나로 적용된다 — TRN-02", () => {
  /** main 1203523 기준 마지막 마이그레이션(#148 전) */
  const LAST_BEFORE = "20261215090000_push_notifications.sql";
  const after = () =>
    migrationFiles()
      .map((p) => basename(p))
      .filter((n) => n > LAST_BEFORE);
  it("TRN-02 #148 전 마지막 마이그레이션 뒤에 link_slug 권한·두 함수를 만드는 새 파일이 정확히 하나 있다", () => {
    const touching = after().filter((n) => {
      const sql = readFileSync(join(SUPABASE_DIR, "migrations", n), "utf8");
      return /find_trainer_by_link_slug|my_trainer_link_slug/.test(sql);
    });
    expect(touching).toHaveLength(1);
    const sql = readFileSync(join(SUPABASE_DIR, "migrations", touching[0] as string), "utf8");
    expect(sql).toMatch(/create\s+(or\s+replace\s+)?function\s+public\.find_trainer_by_link_slug/i);
    expect(sql).toMatch(/create\s+(or\s+replace\s+)?function\s+public\.my_trainer_link_slug/i);
    expect(sql).toMatch(
      /revoke\s+select\s+on\s+(table\s+)?public\.trainer_profiles\s+from\s+anon\s*,\s*authenticated/i,
    );
  });
  it("TRN-02 새 파일은 테스트 프로젝트 SQL Editor에서 그대로 실행된다(트랜잭션 제어·psql 메타 명령 없음)", () => {
    for (const n of after()) {
      const sql = readFileSync(join(SUPABASE_DIR, "migrations", n), "utf8");
      if (!/find_trainer_by_link_slug/.test(sql)) continue;
      expect(sql, n).not.toMatch(/^\s*\\/m);
    }
  });
  it("TRN-02 기존 마이그레이션 파일에는 #148 함수가 없다(기존 파일을 고치지 않음)", () => {
    const old = migrationFiles()
      .map((p) => basename(p))
      .filter((n) => n <= LAST_BEFORE);
    expect(old.length).toBeGreaterThan(0);
    for (const n of old)
      expect(readFileSync(join(SUPABASE_DIR, "migrations", n), "utf8"), n).not.toMatch(
        /find_trainer_by_link_slug|my_trainer_link_slug/,
      );
  });
});
