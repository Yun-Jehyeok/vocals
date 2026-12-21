// 인수 테스트 보강: 이슈 #148 트레이너 link_slug를 본인·운영자만 읽기 — QA 판정 때 더한 경계·권한
// (QA가 판정하며 더했다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #148 완료 조건 3·5·8·9·15, docs/decisions.md 2026-12-21 `link_slug` 읽기 좁히기,
//   docs/erd.md 2장 "`link_slug`", PRD TRN-02, MKT-06, MKT-07, AUTH-05, ADM-02
//
// 148-link-slug-private.test.ts가 보지 않던 것
//   - 완료 조건 3 "지금과 같은 행 범위": #148 마이그레이션을 뺀 DB(= 지금)와 넣은 DB에서 역할별로 보이는 행이 같다.
//   - 컬럼 권한 아래에서도 T-03 저장(update)·운영자 승인 update가 된다. update의 where에 link_slug를 쓰면 권한 오류(행 수로 존재를 알 수 없다).
//   - 클라이언트는 link_slug를 insert·update할 수 없다(unique 위반 오류로 slug 존재를 알 수 없다).
//   - 새 마이그레이션을 두 번 적용해도 오류가 없고 권한·함수 정의가 같다(SQL Editor 적용 뒤 db push가 다시 올리는 경우).
//   - anon·authenticated가 실행할 수 있는 함수 중 trainer_profiles 행 전체를 돌려주는 것이 없다.
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  SUPABASE_DIR,
  anon,
  asUser,
  createTestDb,
  migrationFiles,
  queryAs,
} from "../helpers/db.ts";
import type { Actor } from "../helpers/db.ts";
import { SEED } from "../helpers/seed-ids.ts";
import { FIXTURE_SQL, U81 } from "./81-fixture.ts";

const MIGRATION = "20261221090000_trainer_link_slug_private.sql";
const MIGRATION_PATH = join(SUPABASE_DIR, "migrations", MIGRATION);

/** 시각(created_at·approved_at)은 DB마다 now()가 달라서 빼고 비교한다 */
const COMPARE_COLS =
  "user_id, display_name, bio, career, lesson_place, region_id, approval_status, is_pilot, listed, (approved_at is null) as no_approved_at";

async function buildDb(options: { with148: boolean }): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(readFileSync(join(SUPABASE_DIR, "tests", "supabase-shim.sql"), "utf8"));
  for (const path of migrationFiles()) {
    if (!options.with148 && basename(path) === MIGRATION) continue;
    await db.exec(readFileSync(path, "utf8"));
  }
  await db.exec(readFileSync(join(SUPABASE_DIR, "seed.sql"), "utf8"));
  await db.exec(FIXTURE_SQL);
  return db;
}

let before: PGlite;
let after: PGlite;

beforeAll(async () => {
  [before, after] = await Promise.all([buildDb({ with148: false }), buildDb({ with148: true })]);
}, 180_000);
afterAll(async () => {
  await before?.close();
  await after?.close();
});

const actors: [string, Actor][] = [
  ["anon", anon],
  ["학생 1(비노출·파일럿 수강)", asUser(SEED.student1)],
  ["정지 트레이너의 수강 학생(학생 2)", asUser(SEED.student2)],
  ["approved 트레이너", asUser(SEED.trainerApproved)],
  ["pending 트레이너", asUser(SEED.trainerPending)],
  ["rejected 트레이너", asUser(SEED.trainerRejected)],
  ["suspended 트레이너", asUser(SEED.trainerSuspended)],
  ["탈퇴 트레이너(#81 준비)", asUser(U81.WD_TRAINER)],
  ["운영자", asUser(SEED.admin)],
];

async function code(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    return String((e as { code?: unknown }).code ?? e);
  }
}

describe("#148 판정 보강 완료 조건 3 행 범위는 #148 전과 같다(#148 마이그레이션 유무로 비교) — MKT-07, ADM-02", () => {
  it.each(actors)(
    "MKT-07 ADM-02 %s: trainer_profiles에서 보이는 행·값(link_slug 뺀 컬럼)이 #148 전과 같다",
    async (_n, actor) => {
      const sql = `select ${COMPARE_COLS} from public.trainer_profiles order by user_id`;
      const was = await queryAs(before, actor, sql);
      const now = await queryAs(after, actor, sql);
      expect(was.rows.length).toBeGreaterThan(0);
      expect(now.rows).toEqual(was.rows);
    },
  );
  it.each(actors)(
    "ADM-02 %s: 수강 관계에서 이어 읽는 트레이너(enrollments → trainer_profiles)도 #148 전과 같다",
    async (_n, actor) => {
      const sql = `select e.id, tp.user_id, tp.display_name, tp.approval_status
                     from public.enrollments e join public.trainer_profiles tp on tp.user_id = e.trainer_id
                    order by e.id`;
      // anon은 enrollments 권한이 없다: 그때는 오류 코드가 같아야 한다
      const outcome = (db: PGlite) =>
        queryAs(db, actor, sql).then(
          (r) => ({ rows: r.rows }),
          (e: unknown) => ({ error: String((e as { code?: unknown }).code) }),
        );
      expect(await outcome(after)).toEqual(await outcome(before));
    },
  );
  it("ADM-02 정지 트레이너의 수강 학생은 #148 뒤에도 그 정지 트레이너 행을 본다", async () => {
    const r = await queryAs<{ user_id: string }>(
      after,
      asUser(SEED.student2),
      `select user_id from public.trainer_profiles where user_id = $1`,
      [SEED.trainerSuspended],
    );
    expect(r.rows).toEqual([{ user_id: SEED.trainerSuspended }]);
  });
});

describe("#148 판정 보강 컬럼 권한 아래에서도 T-03 저장·운영자 update가 된다 — TRN-02, MKT-06", () => {
  const me = asUser(SEED.trainerApproved);
  it("TRN-02 트레이너 본인 T-03 저장(프로필 칸 update, where user_id, returning 없음): 한 행이 바뀐다", async () => {
    const r = await queryAs(
      after,
      me,
      `update public.trainer_profiles
          set display_name = 'QA 이름', bio = 'QA 소개', career = 'QA 경력', lesson_place = 'QA 장소', listed = false
        where user_id = $1`,
      [SEED.trainerApproved],
    );
    expect(r.affectedRows).toBe(1);
  });
  it("TRN-02 트레이너 본인 update 뒤 공개 컬럼 returning은 된다(바뀐 값이 돌아온다)", async () => {
    const r = await queryAs<{ display_name: string; listed: boolean }>(
      after,
      me,
      `update public.trainer_profiles set display_name = 'QA 이름', listed = false
        where user_id = $1 returning display_name, listed`,
      [SEED.trainerApproved],
    );
    expect(r.rows).toEqual([{ display_name: "QA 이름", listed: false }]);
  });
  it("MKT-06 update returning link_slug·returning *는 권한 오류(42501)", async () => {
    for (const ret of ["link_slug", "*"])
      expect(
        await code(
          queryAs(
            after,
            me,
            `update public.trainer_profiles set bio = 'x' where user_id = $1 returning ${ret}`,
            [SEED.trainerApproved],
          ),
        ),
        ret,
      ).toBe("42501");
  });
  it("MKT-06 운영자·트레이너 모두 update의 where·set 식에 link_slug를 쓰면 권한 오류(행 수로 slug를 알아낼 수 없다)", async () => {
    const sqls = [
      `update public.trainer_profiles set bio = bio where link_slug = 'seed-pilot'`,
      `update public.trainer_profiles set bio = bio where link_slug like 'seed%'`,
      `update public.trainer_profiles set bio = link_slug where user_id = '${SEED.trainerApproved}'`,
      `delete from public.trainer_profiles where link_slug = 'seed-pilot'`,
    ];
    for (const actor of [me, asUser(SEED.admin)])
      for (const sql of sqls) expect(await code(queryAs(after, actor, sql)), sql).toBe("42501");
  });
  it("ADM-02 운영자 승인 update(approval_status, where user_id)는 #148 뒤에도 된다", async () => {
    const r = await queryAs(
      after,
      asUser(SEED.admin),
      `update public.trainer_profiles set approval_status = 'approved' where user_id = $1`,
      [SEED.trainerPending],
    );
    expect(r.affectedRows).toBe(1);
  });
  it("MKT-06 anon·authenticated에게 link_slug INSERT·UPDATE 권한이 없다(unique 위반으로 slug 존재를 알 수 없다)", async () => {
    const r = await after.query<{ role: string; priv: string; ok: boolean }>(
      `select r as role, p as priv, has_column_privilege(r, 'public.trainer_profiles', 'link_slug', p) as ok
         from unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) p`,
    );
    expect(r.rows.filter((x) => x.ok)).toEqual([]);
  });
  it("MKT-06 트레이너가 프로필을 만들 때 link_slug를 넣으면 권한 오류(42501), 남의 slug로도 같다", async () => {
    const id = "00000000-0000-4000-8000-0000000148a1";
    const setup = async (tx: { query: (s: string, p?: unknown[]) => Promise<unknown> }) => {
      await tx.query(`insert into auth.users (id) values ($1) on conflict do nothing`, [id]);
      await tx.query(
        `insert into public.users (id, role, nickname) values ($1, 'trainer', 'QA148') on conflict do nothing`,
        [id],
      );
    };
    for (const slug of ["seed-pilot", "qa-not-exists"])
      expect(
        await code(
          queryAs(
            after,
            asUser(id),
            `insert into public.trainer_profiles (user_id, display_name, link_slug) values ($1, 'x', $2)`,
            [id, slug],
            { setup },
          ),
        ),
        slug,
      ).toBe("42501");
  });
});

describe("#148 판정 보강 완료 조건 15 새 마이그레이션을 두 번 적용해도 같다(create or replace·revoke·grant) — TRN-02", () => {
  const catalog = async (db: PGlite) => {
    const cols = await db.query(
      `select grantee, column_name, privilege_type from information_schema.column_privileges
        where table_schema = 'public' and table_name = 'trainer_profiles' and grantee in ('anon', 'authenticated', 'public')
        order by 1, 2, 3`,
    );
    const tables = await db.query(
      `select grantee, privilege_type from information_schema.table_privileges
        where table_schema = 'public' and table_name = 'trainer_profiles' and grantee in ('anon', 'authenticated', 'public')
        order by 1, 2`,
    );
    const fns = await db.query(
      `select p.proname, pg_get_function_identity_arguments(p.oid) as args, p.prosecdef, p.provolatile,
              p.proconfig, p.prosrc, pg_get_function_result(p.oid) as result,
              has_function_privilege('anon', p.oid, 'EXECUTE') as anon_x,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_x,
              has_function_privilege('service_role', p.oid, 'EXECUTE') as service_x
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname in ('find_trainer_by_link_slug', 'my_trainer_link_slug')
        order by 1`,
    );
    const policies = await db.query(
      `select policyname, cmd, roles::text, qual, with_check from pg_policies
        where schemaname = 'public' and tablename = 'trainer_profiles' order by 1`,
    );
    return { cols: cols.rows, tables: tables.rows, fns: fns.rows, policies: policies.rows };
  };
  it("TRN-02 같은 파일을 한 번 더 실행해도 오류가 없고, 권한·함수 정의·정책·결과가 그대로다", async () => {
    const db = await createTestDb();
    try {
      const once = await catalog(db);
      expect(once.fns).toHaveLength(2);
      await expect(db.exec(readFileSync(MIGRATION_PATH, "utf8"))).resolves.toBeDefined();
      const twice = await catalog(db);
      expect(twice).toEqual(once);
      const r = await queryAs(
        db,
        anon,
        `select * from public.find_trainer_by_link_slug('seed-pilot')`,
      );
      expect(r.rows).toEqual([{ user_id: SEED.trainerPilot, is_pilot: true }]);
      expect(await code(queryAs(db, anon, `select link_slug from public.trainer_profiles`))).toBe(
        "42501",
      );
      expect(await code(queryAs(db, anon, `select public.my_trainer_link_slug()`))).toBe("42501");
    } finally {
      await db.close();
    }
  }, 120_000);
});

describe("#148 판정 보강 완료 조건 8·9 함수 권한·반환 모양 — TRN-02, MKT-06", () => {
  it("TRN-02 my_trainer_link_slug: PUBLIC·anon에 실행 권한이 없다(카탈로그 proacl)", async () => {
    const r = await after.query<{ acl: string | null }>(
      `select proacl::text as acl from pg_proc where oid = 'public.my_trainer_link_slug()'::regprocedure`,
    );
    const acl = r.rows[0]?.acl ?? "";
    expect(acl).not.toBe("");
    // PUBLIC 항목은 "=X/..."로 시작하고, anon 항목은 "anon=X/..."
    expect(acl).not.toMatch(/(^|[{,])=X/);
    expect(acl).not.toMatch(/(^|[{,])anon=/);
    expect(acl).toMatch(/authenticated=X/);
  });
  it("MKT-06 anon·authenticated가 실행할 수 있는 함수 중 trainer_profiles 행(rowtype)을 돌려주는 것이 없다", async () => {
    const r = await after.query<{ sig: string }>(
      `select n.nspname || '.' || p.proname as sig
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname not in ('pg_catalog', 'information_schema')
          and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
          and (p.prorettype = 'public.trainer_profiles'::regtype
               or 'public.trainer_profiles'::regtype = any(coalesce(p.proallargtypes, p.proargtypes::oid[])))`,
    );
    expect(r.rows).toEqual([]);
  });
  it("AUTH-05 ADM-02 find_trainer_by_link_slug: 없는 slug와 승인 전·거절·정지·탈퇴 slug의 응답(행·오류)이 같다", async () => {
    const slugs = ["qa-no-such-slug", "seed-pending", "seed-rejected", "seed-suspended"];
    for (const actor of [anon, asUser(SEED.student1), asUser(SEED.trainerApproved)]) {
      const outs: string[] = [];
      for (const s of slugs) {
        try {
          const r = await queryAs(
            after,
            actor,
            `select * from public.find_trainer_by_link_slug($1)`,
            [s],
          );
          outs.push(JSON.stringify({ rows: r.rows }));
        } catch (e) {
          outs.push(JSON.stringify({ error: String((e as { code?: unknown }).code) }));
        }
      }
      expect(new Set(outs)).toEqual(new Set([JSON.stringify({ rows: [] })]));
    }
  });
  it("TRN-02 my_trainer_link_slug: 탈퇴 트레이너·운영자가 불러도 자기 것만(운영자는 트레이너 프로필이 없어 null)", async () => {
    const admin = await queryAs<{ v: string | null }>(
      after,
      asUser(SEED.admin),
      `select public.my_trainer_link_slug() as v`,
    );
    expect(admin.rows).toEqual([{ v: null }]);
    const wd = await queryAs<{ v: string | null }>(
      after,
      asUser(U81.WD_TRAINER),
      `select public.my_trainer_link_slug() as v`,
    );
    const truth = await after.query<{ v: string }>(
      `select link_slug as v from public.trainer_profiles where user_id = $1`,
      [U81.WD_TRAINER],
    );
    expect(wd.rows).toEqual(truth.rows);
  });
});
