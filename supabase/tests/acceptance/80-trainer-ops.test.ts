// 인수 테스트: 이슈 #80 — 운영자 계정(조건 7·8), 트레이너 승인(9~12), 파일럿 지정·해제(13~15)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
// 파일 이름·입력·결과 컬럼 계약은 80-fixture.ts 머리말. 모든 실행은 scenario 안에서 하고 끝나면 되돌린다.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MISSING_SLUG,
  OPS,
  SEED,
  TR,
  U,
  U45,
  createOps80Db,
  describeRun,
  digest,
  opsSql,
  rowJson,
  runSql,
  scalar,
  scenario,
  stopped,
  asRole,
} from "./80-fixture.ts";

let db: PGlite;

beforeAll(async () => {
  db = await createOps80Db();
}, 120_000);
afterAll(async () => {
  await db?.close();
});

const activeAdmins = `select count(*)::int as v from public.users where role = 'admin' and status = 'active'`;
const profile = (slug: string) =>
  `select tp.link_slug, tp.display_name, tp.bio, tp.career, tp.lesson_place, tp.region_id, tp.listed, tp.is_pilot,
          tp.approval_status, tp.approved_at, tp.created_at, b.business_type, b.business_registration_no,
          b.payout_seller_id, b.payout_account_masked
     from public.trainer_profiles tp left join public.trainer_business_profiles b on b.trainer_id = tp.user_id
    where tp.link_slug = '${slug}'`;
const tpExclude = (slug: string) => ({ "public.trainer_profiles": `link_slug = '${slug}'` });

// ===========================================================================
// 준비 상태 확인 (개발 전에도 통과해야 한다)
// ===========================================================================

describe("#80 준비 상태 확인 (ADM-01, ADM-03, PLT-01)", () => {
  it("탈퇴하지 않은 운영자는 seed 운영자 1명, 운영자2는 탈퇴 상태다", async () => {
    expect(await scalar(db, activeAdmins)).toBe(1);
    expect(
      await scalar(db, `select status::text as v from public.users where id = '${SEED.admin}'`),
    ).toBe("active");
    expect(
      await scalar(db, `select status::text as v from public.users where id = '${U45.ADMIN2}'`),
    ).toBe("withdrawn");
  });
  it("판정용 트레이너의 상태가 준비 데이터대로다", async () => {
    const r = await db.query<{
      link_slug: string;
      approval_status: string;
      is_pilot: boolean;
      status: string;
    }>(
      `select tp.link_slug, tp.approval_status::text, tp.is_pilot, u.status::text
         from public.trainer_profiles tp join public.users u on u.id = tp.user_id
        where tp.link_slug like 'qa80-%' order by 1`,
    );
    const got = Object.fromEntries(
      r.rows.map((x) => [x.link_slug, `${x.approval_status}/${x.is_pilot}/${x.status}`]),
    );
    expect(got).toMatchObject({
      [TR.P_OK.slug]: "pending/false/active",
      [TR.P_NONAME.slug]: "pending/false/active",
      [TR.P_EMPTYNAME.slug]: "pending/false/active",
      [TR.P_NOREGION.slug]: "pending/false/active",
      [TR.P_WITHDRAWN.slug]: "pending/false/withdrawn",
      [TR.A.slug]: "approved/false/active",
      [TR.A_PILOT.slug]: "approved/true/active",
      [TR.R.slug]: "rejected/false/active",
      [TR.S.slug]: "suspended/false/active",
      [TR.S_PILOT.slug]: "suspended/true/active",
      [TR.A_WITHDRAWN.slug]: "approved/false/withdrawn",
    });
    expect(
      await scalar(
        db,
        `select count(*)::int as v from public.trainer_profiles where link_slug = '${MISSING_SLUG}'`,
      ),
    ).toBe(0);
  });
  it("T1은 파일럿이고 수강권과 파일럿 무료 수강 관계가 있다(PLT-05 판정용)", async () => {
    expect(
      await scalar(
        db,
        `select is_pilot as v from public.trainer_profiles where user_id = '${U.T1}'`,
      ),
    ).toBe(true);
    expect(
      await scalar(
        db,
        `select count(*)::int as v from public.tickets t join public.enrollments e on e.id = t.enrollment_id where e.trainer_id = '${U.T1}'`,
      ),
    ).toBeGreaterThan(0);
    expect(
      await scalar(
        db,
        `select count(*)::int as v from public.enrollments where trainer_id = '${U.T1}' and pilot_free`,
      ),
    ).toBe(1);
  });
});

// ===========================================================================
// 운영자 계정 (조건 7·8)
// ===========================================================================

describe("#80 조건 7 [ADM-04] 운영자 계정 파일: 로그인할 수 없는 운영자 1명을 만든다", () => {
  it("[ADM-04] (허용) 활성 운영자가 없으면 auth.users에 id·고정 이메일만, users에 role admin·고정 닉네임을 넣고 결과로 id·role·nickname을 보여 준다", async () => {
    const sql = opsSql(OPS.adminAccount);
    await scenario(db, async () => {
      await db.exec(`update public.users set status = 'withdrawn' where id = '${SEED.admin}'`);
      const before = await db.query<{ id: string }>(`select id from auth.users`);
      const run = await runSql(db, sql);
      expect(run.error, describeRun(run)).toBeNull();

      const created = await db.query<{ id: string; email: string | null }>(
        `select id, email from auth.users where id <> all($1::uuid[])`,
        [before.rows.map((r) => r.id)],
      );
      expect(created.rows).toHaveLength(1);
      const admin = created.rows[0] as { id: string; email: string | null };
      // 고정 이메일: 파일에 그대로 적혀 있고, 실제로 받을 수 없는 도메인이다
      expect(admin.email).toBeTruthy();
      expect(sql.includes(admin.email as string), "이메일은 파일에 적힌 고정값").toBe(true);
      expect(admin.email).toMatch(/@([\w-]+\.)*(invalid|test|example)$|@example\.(com|net|org)$/);
      // 로그인 수단 없음
      expect(
        await scalar(
          db,
          `select count(*)::int as v from auth.identities where user_id = '${admin.id}'`,
        ),
      ).toBe(0);

      const user = await db.query<{ role: string; nickname: string; status: string }>(
        `select role::text, nickname, status::text from public.users where id = '${admin.id}'`,
      );
      expect(user.rows).toHaveLength(1);
      const u = user.rows[0] as { role: string; nickname: string; status: string };
      expect(u.role).toBe("admin");
      expect(u.status).toBe("active");
      expect(sql.includes(u.nickname), "닉네임은 파일에 적힌 고정값").toBe(true);
      // 개인정보 행을 만들지 않는다
      expect(
        await scalar(
          db,
          `select count(*)::int as v from public.user_private_profiles where user_id = '${admin.id}'`,
        ),
      ).toBe(0);

      expect(run.lastFields).toEqual(expect.arrayContaining(["id", "role", "nickname"]));
      expect(run.last).toHaveLength(1);
      expect(run.last[0]).toMatchObject({ id: admin.id, role: "admin", nickname: u.nickname });
    });
  });

  it("[ADM-04] (허용) 만든 운영자로 신고 처리가 된다(handled_by = 새 운영자)", async () => {
    const adminSql = opsSql(OPS.adminAccount);
    const resolveSql = opsSql(OPS.reportResolve);
    await scenario(db, async () => {
      await db.exec(`update public.users set status = 'withdrawn' where id = '${SEED.admin}'`);
      const made = await runSql(db, adminSql);
      expect(made.error, describeRun(made)).toBeNull();
      const newAdmin = made.last[0]?.id as string;
      const run = await runSql(db, resolveSql, {
        report_id: "00000000-0000-4000-8041-000000000074",
        action: "none",
      });
      expect(run.error, describeRun(run)).toBeNull();
      expect(
        await scalar(
          db,
          `select handled_by::text as v from public.reports where id = '00000000-0000-4000-8041-000000000074'`,
        ),
      ).toBe(newAdmin);
    });
  });
});

describe("#80 조건 8 [ADM-04] 탈퇴하지 않은 운영자가 이미 있으면 운영자 계정 파일은 아무것도 만들지 않는다", () => {
  it("[ADM-04] (멈춤) 활성 운영자 1명(seed)이 있으면 오류로 멈추고 DB가 그대로다", async () => {
    const sql = opsSql(OPS.adminAccount);
    await scenario(db, async () => {
      const before = await digest(db);
      const run = await runSql(db, sql);
      expect(stopped(run), describeRun(run)).toBe(true);
      expect(await digest(db)).toEqual(before);
    });
  });
  it("[ADM-04] (허용 짝) 탈퇴한 운영자만 있으면(#45 탈퇴 운영자·운영자2) 만든다", async () => {
    const sql = opsSql(OPS.adminAccount);
    await scenario(db, async () => {
      await db.exec(`update public.users set status = 'withdrawn' where id = '${SEED.admin}'`);
      expect(
        await scalar(db, `select count(*)::int as v from public.users where role = 'admin'`),
      ).toBeGreaterThanOrEqual(3);
      const run = await runSql(db, sql);
      expect(run.error, describeRun(run)).toBeNull();
      expect(await scalar(db, activeAdmins)).toBe(1);
    });
  });
});

// ===========================================================================
// 트레이너 승인 (조건 9~12)
// ===========================================================================

describe("#80 조건 9 [ADM-01] 승인 대기 조회 파일", () => {
  it("[ADM-01] 탈퇴하지 않은 pending 트레이너만 신청 시각 순으로 link_slug·닉네임·display_name·business_type·사업자등록번호 유무·신청 시각을 보여 준다", async () => {
    const sql = opsSql(OPS.trainersPending);
    await scenario(db, async () => {
      const before = await digest(db);
      const run = await runSql(db, sql);
      expect(run.error, describeRun(run)).toBeNull();
      expect(run.lastFields).toEqual(
        expect.arrayContaining([
          "link_slug",
          "nickname",
          "display_name",
          "business_type",
          "has_business_registration_no",
          "applied_at",
        ]),
      );
      const expected = await db.query<{ link_slug: string }>(
        `select tp.link_slug from public.trainer_profiles tp join public.users u on u.id = tp.user_id
          where tp.approval_status = 'pending' and u.status = 'active' order by tp.created_at, tp.link_slug`,
      );
      const slugs = run.last.map((r) => r.link_slug);
      expect([...slugs].sort()).toEqual(expected.rows.map((r) => r.link_slug).sort());
      expect(slugs).not.toContain(TR.P_WITHDRAWN.slug);
      expect(slugs).not.toContain(TR.A.slug);
      expect(slugs).not.toContain(TR.R.slug);
      // 신청 시각 순
      const times = run.last.map((r) => new Date(r.applied_at as string | Date).getTime());
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(slugs.indexOf(TR.P_OK2.slug)).toBeLessThan(slugs.indexOf(TR.P_OK.slug));

      const ok = run.last.find((r) => r.link_slug === TR.P_OK.slug);
      expect(ok).toMatchObject({
        nickname: "큐에이팔공대기닉",
        display_name: "큐에이팔공 대기 트레이너",
        business_type: "sole_proprietor",
        has_business_registration_no: true,
      });
      expect(new Date(ok?.applied_at as string).toISOString()).toBe(
        new Date("2026-12-02T01:00:00Z").toISOString(),
      );
      const early = run.last.find((r) => r.link_slug === TR.P_OK2.slug);
      expect(early).toMatchObject({
        business_type: "individual",
        has_business_registration_no: false,
      });
      // 번호 값은 보이지 않는다
      expect(run.text.includes("000-80-00801")).toBe(false);
      expect(await digest(db)).toEqual(before);
    });
  });
});

describe("#80 조건 10 [ADM-01] 승인 파일: link_slug로 1명, 탈퇴하지 않은 pending만 approved로", () => {
  it("[ADM-01] (허용) pending 트레이너를 approved로 바꾸고 approved_at은 트리거 값, 결과로 link_slug·approval_status·approved_at·is_pilot을 보여 준다. 다른 행은 그대로다", async () => {
    const sql = opsSql(OPS.trainerApprove);
    await scenario(db, async () => {
      const before = await digest(db, tpExclude(TR.P_OK.slug));
      const run = await runSql(db, sql, { link_slug: TR.P_OK.slug });
      expect(run.error, describeRun(run)).toBeNull();
      const row = await db.query<{
        approval_status: string;
        approved_at: Date;
        is_pilot: boolean;
        now: Date;
      }>(
        `select approval_status::text, approved_at, is_pilot, now() as now from public.trainer_profiles where link_slug = '${TR.P_OK.slug}'`,
      );
      const r = row.rows[0] as {
        approval_status: string;
        approved_at: Date;
        is_pilot: boolean;
        now: Date;
      };
      expect(r.approval_status).toBe("approved");
      // 트리거가 넣는 값은 트랜잭션 시각(now())이다
      expect(r.approved_at?.toISOString()).toBe(r.now.toISOString());
      expect(r.is_pilot).toBe(false);
      expect(await digest(db, tpExclude(TR.P_OK.slug))).toEqual(before);

      expect(run.lastFields).toEqual(
        expect.arrayContaining(["link_slug", "approval_status", "approved_at", "is_pilot"]),
      );
      expect(run.last).toHaveLength(1);
      expect(run.last[0]).toMatchObject({
        link_slug: TR.P_OK.slug,
        approval_status: "approved",
        is_pilot: false,
      });
      expect(new Date(run.last[0]?.approved_at as string).toISOString()).toBe(
        r.approved_at.toISOString(),
      );
    });
  });
  it("[ADM-01] 승인 파일은 approved_at을 직접 쓰지 않는다(DB 트리거 값)", () => {
    const sql = opsSql(OPS.trainerApprove);
    expect(sql).not.toMatch(
      /approved_at\s*(:=|=)\s*(now|current_timestamp|clock_timestamp|statement_timestamp|transaction_timestamp|localtimestamp|'\d)/i,
    );
  });
});

describe("#80 조건 11 [ADM-01, AUTH-05] 승인 멈춤: 없는 링크·pending 아님·탈퇴·display_name/region_id 비어 있음", () => {
  const cases: [string, string][] = [
    ["없는 link_slug", MISSING_SLUG],
    ["approved", TR.A.slug],
    ["rejected", TR.R.slug],
    ["suspended", TR.S.slug],
    ["탈퇴한 pending", TR.P_WITHDRAWN.slug],
    ["display_name null", TR.P_NONAME.slug],
    ["display_name ''", TR.P_EMPTYNAME.slug],
    ["region_id null", TR.P_NOREGION.slug],
  ];
  for (const [name, slug] of cases) {
    it(`[ADM-01, AUTH-05] (멈춤) ${name} → 오류, DB 그대로`, async () => {
      const sql = opsSql(OPS.trainerApprove);
      await scenario(db, async () => {
        const before = await digest(db);
        const run = await runSql(db, sql, { link_slug: slug });
        expect(stopped(run), describeRun(run)).toBe(true);
        expect(await digest(db)).toEqual(before);
      });
    });
  }
  it("[ADM-01] (허용 짝) display_name·region_id를 채운 같은 pending 트레이너는 승인된다", async () => {
    const sql = opsSql(OPS.trainerApprove);
    await scenario(db, async () => {
      await db.exec(
        `update public.trainer_profiles set display_name = '큐에이팔공 채움', region_id = 1
          where link_slug in ('${TR.P_NONAME.slug}', '${TR.P_EMPTYNAME.slug}', '${TR.P_NOREGION.slug}')`,
      );
      for (const slug of [TR.P_NONAME.slug, TR.P_EMPTYNAME.slug, TR.P_NOREGION.slug]) {
        const run = await runSql(db, sql, { link_slug: slug });
        expect(run.error, `${slug}: ${describeRun(run)}`).toBeNull();
        expect(
          await scalar(
            db,
            `select approval_status::text as v from public.trainer_profiles where link_slug = '${slug}'`,
          ),
        ).toBe("approved");
      }
    });
  });
});

describe("#80 조건 12 [TRN-02, AUTH-05] 승인은 링크·프로필·노출·파일럿·사업자 정보를 바꾸지 않고, 승인 뒤에야 anon이 링크로 읽는다", () => {
  it("[TRN-02] link_slug·display_name·bio·career·lesson_place·region_id·listed·is_pilot·사업자 정보가 그대로다", async () => {
    const sql = opsSql(OPS.trainerApprove);
    await scenario(db, async () => {
      const strip = (j: string) => {
        const rows = JSON.parse(j) as { j: Record<string, unknown> }[];
        return rows.map(({ j: { approval_status: _a, approved_at: _b, ...rest } }) => rest);
      };
      const before = strip(await rowJson(db, profile(TR.P_OK.slug)));
      const run = await runSql(db, sql, { link_slug: TR.P_OK.slug });
      expect(run.error, describeRun(run)).toBeNull();
      expect(strip(await rowJson(db, profile(TR.P_OK.slug)))).toEqual(before);
    });
  });
  // #148 QA가 옮김(PM 결정 2026-12-21, docs/erd.md 2장 `link_slug`): anon은 link_slug를 직접 읽거나 조건에 쓰지 못한다.
  // 링크로 프로필을 여는 것은 DB 함수 find_trainer_by_link_slug(slug)다. 승인 전에는 빈 결과, 승인 뒤에는 그 트레이너 한 줄.
  it("[AUTH-05] 승인 전에는 anon이 그 link_slug로 프로필을 찾지 못하고(find_trainer_by_link_slug 빈 결과), 승인 뒤에는 찾는다", async () => {
    const sql = opsSql(OPS.trainerApprove);
    await scenario(db, async () => {
      const q = `select user_id, is_pilot from public.find_trainer_by_link_slug('${TR.P_OK.slug}')`;
      const beforeRead = await asRole(db, "anon", q);
      expect(beforeRead.error).toBeNull();
      expect(beforeRead.rows).toHaveLength(0);
      const run = await runSql(db, sql, { link_slug: TR.P_OK.slug });
      expect(run.error, describeRun(run)).toBeNull();
      const afterRead = await asRole(db, "anon", q);
      expect(afterRead.error).toBeNull();
      expect(afterRead.rows).toEqual([{ user_id: TR.P_OK.id, is_pilot: false }]);
      // 승인 뒤에도 anon은 link_slug를 직접 읽거나 조건에 쓸 수 없다(권한 오류)
      const direct = await asRole(
        db,
        "anon",
        `select user_id from public.trainer_profiles where link_slug = '${TR.P_OK.slug}'`,
      );
      expect(direct.error?.code).toBe("42501");
    });
  });
});

// ===========================================================================
// 파일럿 지정·해제 (조건 13~15)
// ===========================================================================

describe("#80 조건 13 [PLT-01, ADM-03] 파일럿 지정 파일: 탈퇴하지 않은 approved이고 is_pilot = false일 때만", () => {
  it("[PLT-01, ADM-03] (허용) approved 트레이너를 is_pilot = true로, 결과로 link_slug·approval_status·is_pilot을 보여 준다", async () => {
    const sql = opsSql(OPS.pilotOn);
    await scenario(db, async () => {
      const before = await digest(db, tpExclude(TR.A.slug));
      const run = await runSql(db, sql, { link_slug: TR.A.slug });
      expect(run.error, describeRun(run)).toBeNull();
      expect(
        await scalar(
          db,
          `select is_pilot as v from public.trainer_profiles where link_slug = '${TR.A.slug}'`,
        ),
      ).toBe(true);
      expect(await digest(db, tpExclude(TR.A.slug))).toEqual(before);
      expect(run.lastFields).toEqual(
        expect.arrayContaining(["link_slug", "approval_status", "is_pilot"]),
      );
      expect(run.last).toHaveLength(1);
      expect(run.last[0]).toMatchObject({
        link_slug: TR.A.slug,
        approval_status: "approved",
        is_pilot: true,
      });
    });
  });
  const cases: [string, string][] = [
    ["없는 link_slug", MISSING_SLUG],
    ["이미 파일럿", TR.A_PILOT.slug],
    ["pending", TR.P_OK.slug],
    ["rejected", TR.R.slug],
    ["suspended", TR.S.slug],
    ["탈퇴한 approved", TR.A_WITHDRAWN.slug],
  ];
  for (const [name, slug] of cases) {
    it(`[PLT-01, ADM-03] (멈춤) ${name} → 오류, DB 그대로`, async () => {
      const sql = opsSql(OPS.pilotOn);
      await scenario(db, async () => {
        const before = await digest(db);
        const run = await runSql(db, sql, { link_slug: slug });
        expect(stopped(run), describeRun(run)).toBe(true);
        expect(await digest(db)).toEqual(before);
      });
    });
  }
});

describe("#80 조건 14 [PLT-01, PLT-05] 파일럿 해제 파일: is_pilot = true일 때만 false로, 수강권·수강 관계는 그대로", () => {
  it("[PLT-01] (허용) approved 파일럿을 해제하고 결과로 link_slug·approval_status·is_pilot을 보여 준다", async () => {
    const sql = opsSql(OPS.pilotOff);
    await scenario(db, async () => {
      const before = await digest(db, tpExclude(TR.A_PILOT.slug));
      const run = await runSql(db, sql, { link_slug: TR.A_PILOT.slug });
      expect(run.error, describeRun(run)).toBeNull();
      expect(
        await scalar(
          db,
          `select is_pilot as v from public.trainer_profiles where link_slug = '${TR.A_PILOT.slug}'`,
        ),
      ).toBe(false);
      expect(await digest(db, tpExclude(TR.A_PILOT.slug))).toEqual(before);
      expect(run.lastFields).toEqual(
        expect.arrayContaining(["link_slug", "approval_status", "is_pilot"]),
      );
      expect(run.last).toHaveLength(1);
      expect(run.last[0]).toMatchObject({
        link_slug: TR.A_PILOT.slug,
        approval_status: "approved",
        is_pilot: false,
      });
    });
  });
  it("[PLT-01] (허용) 승인 상태와 관계없이 해제한다: suspended 파일럿", async () => {
    const sql = opsSql(OPS.pilotOff);
    await scenario(db, async () => {
      const run = await runSql(db, sql, { link_slug: TR.S_PILOT.slug });
      expect(run.error, describeRun(run)).toBeNull();
      expect(
        await scalar(
          db,
          `select is_pilot as v from public.trainer_profiles where link_slug = '${TR.S_PILOT.slug}'`,
        ),
      ).toBe(false);
    });
  });
  it("[PLT-05] 수강권·수강 관계가 있는 파일럿(T1)을 해제해도 tickets·enrollments.pilot_free와 T1 행의 다른 컬럼이 그대로다", async () => {
    const sql = opsSql(OPS.pilotOff);
    await scenario(db, async () => {
      const slug = await scalar<string>(
        db,
        `select link_slug as v from public.trainer_profiles where user_id = '${U.T1}'`,
      );
      const t1Row = `select user_id, display_name, bio, career, lesson_place, region_id, link_slug, approval_status, listed, approved_at, created_at
                       from public.trainer_profiles where user_id = '${U.T1}'`;
      const rowBefore = await rowJson(db, t1Row);
      const before = await digest(db, { "public.trainer_profiles": `user_id = '${U.T1}'` });
      const run = await runSql(db, sql, { link_slug: slug });
      expect(run.error, describeRun(run)).toBeNull();
      expect(
        await scalar(
          db,
          `select is_pilot as v from public.trainer_profiles where user_id = '${U.T1}'`,
        ),
      ).toBe(false);
      expect(await rowJson(db, t1Row)).toBe(rowBefore);
      const after = await digest(db, { "public.trainer_profiles": `user_id = '${U.T1}'` });
      expect(after["public.tickets"]).toBe(before["public.tickets"]);
      expect(after["public.enrollments"]).toBe(before["public.enrollments"]);
      expect(after).toEqual(before);
    });
  });
  const cases: [string, string][] = [
    ["없는 link_slug", MISSING_SLUG],
    ["파일럿 아님(approved)", TR.A.slug],
    ["파일럿 아님(suspended)", TR.S.slug],
  ];
  for (const [name, slug] of cases) {
    it(`[PLT-01] (멈춤) ${name} → 오류, DB 그대로`, async () => {
      const sql = opsSql(OPS.pilotOff);
      await scenario(db, async () => {
        const before = await digest(db);
        const run = await runSql(db, sql, { link_slug: slug });
        expect(stopped(run), describeRun(run)).toBe(true);
        expect(await digest(db)).toEqual(before);
      });
    });
  }
});

describe("#80 조건 15 [PLT-01] 지정·해제는 다른 트레이너의 행을 바꾸지 않는다", () => {
  it("[PLT-01] 지정 뒤 해제해도 대상 밖 trainer_profiles 행이 모두 그대로다", async () => {
    const on = opsSql(OPS.pilotOn);
    const off = opsSql(OPS.pilotOff);
    await scenario(db, async () => {
      const others = `select * from public.trainer_profiles where link_slug <> '${TR.A.slug}' order by user_id`;
      const before = await rowJson(db, others);
      const r1 = await runSql(db, on, { link_slug: TR.A.slug });
      expect(r1.error, describeRun(r1)).toBeNull();
      expect(await rowJson(db, others)).toBe(before);
      const r2 = await runSql(db, off, { link_slug: TR.A.slug });
      expect(r2.error, describeRun(r2)).toBeNull();
      expect(await rowJson(db, others)).toBe(before);
      expect(
        await scalar(
          db,
          `select is_pilot as v from public.trainer_profiles where link_slug = '${TR.A.slug}'`,
        ),
      ).toBe(false);
    });
  });
});
