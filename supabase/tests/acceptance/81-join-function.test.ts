// 인수 테스트: 이슈 #81 트레이너 링크로 학생 합류 — 완료 조건 1~7(서버 함수 join-trainer-link)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #81 완료 조건 1~7, 팀장 결정 2026-12-11 (3), docs/erd.md 3장 "파일럿 링크 합류"(문서 PR #93),
//   PRD PLT-02, PLT-03, PAY-04, MKT-06, TRN-02, AUTH-02, AUTH-05, ADM-02, ADM-04(PM 결정 2026-11-22)
//
// 계약(함수 이름·입력·결과·오류 코드)은 81-fixture.ts 머리말에 있다. 요약:
//   import { joinTrainerLink } from "supabase/functions/join-trainer-link/core.ts"
//   joinTrainerLink({ db }, { callerId, body: { link_slug } })
//     → { ok: true, result: "created" | "already_enrolled" }
//     | { ok: false, error: "unauthenticated" | "not_student" | "link_unavailable" | "not_pilot" | "invalid_request" }
//
// 판정 방법(#79 가입 함수와 같다)
//   - 테스트마다 바깥 트랜잭션 하나를 열고(끝나면 되돌린다) 서버 함수에는 service_role 연결을 savepoint 트랜잭션으로 준다.
//   - 실패하면 모든 판정 표(81-fixture.ts ALL_TABLES)가 부르기 전과 같아야 한다.
//     성공하면 enrollments에 한 줄만 늘고 나머지 표는 그대로다(수강권·결제·채팅 행 없음, PLT-03).
//   - 성공 경로는 PGlite 그대로와 "postgres.js 직렬화 흉내"(79-fixture.ts postgresJsRunner) 두 가지로 돌린다.
//   - "동시에 두 번"은 PGlite가 연결 하나라 실제 병렬은 만들 수 없다. 커밋하는 연결로 두 호출을 함께 보내 행이 하나인지,
//     두 호출 모두 실패가 아닌지 본다. 실제 Postgres 두 연결에서의 동작은 판정 때 Postgres 임시 클러스터에서 따로 확인한다.
//   - 개발 전에는 core.ts가 없어 서버 함수 테스트가 모두 실패한다. 정상이다. 준비 상태 확인은 개발 전에도 통과한다.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUPABASE_DIR, service } from "../helpers/db.ts";
import { attempt } from "../helpers/rls-matrix.ts";
import {
  ALL_TABLES,
  FUNCTION_DIR,
  SEED,
  SLUG,
  U81,
  committingDb,
  createBundle81Db,
  loadJoinTrainerLink,
  postgresJsRunner,
  savepointDb,
  snapshot,
} from "./81-fixture.ts";
import type { JoinResult } from "./81-fixture.ts";

let db: PGlite;

beforeAll(async () => {
  db = await createBundle81Db();
});
afterAll(async () => {
  await db?.close();
});

type Ctx = {
  tx: Transaction;
  join: (callerId: string | null, body: unknown) => Promise<JoinResult>;
  rows: <R>(sql: string, params?: unknown[]) => Promise<R[]>;
};

/** 바깥 트랜잭션 안에서 service_role로 fn. 끝나면 항상 되돌린다. driver = "postgres.js"면 직렬화를 흉내 낸다 */
async function inWorld<T>(
  fn: (ctx: Ctx) => Promise<T>,
  driver: "pglite" | "postgres.js" = "pglite",
): Promise<T> {
  const joinTrainerLink = await loadJoinTrainerLink();
  let result: T | undefined;
  let failure: unknown;
  let failed = false;
  await db.transaction(async (tx) => {
    try {
      await tx.exec("set local role service_role");
      const joinDb = savepointDb(tx, driver === "postgres.js" ? postgresJsRunner(tx) : undefined);
      const ctx: Ctx = {
        tx,
        join: (callerId, body) => joinTrainerLink({ db: joinDb }, { callerId, body }),
        rows: async <R>(sql: string, params: unknown[] = []) =>
          (await tx.query<R>(sql, params)).rows,
      };
      result = await fn(ctx);
    } catch (error) {
      failed = true;
      failure = error;
    }
    await tx.rollback();
  });
  if (failed) throw failure;
  return result as T;
}

type EnrollmentRow = { source: string; pilot_free: boolean };
const enrollmentsOf = (ctx: Ctx, studentId: string, trainerId: string) =>
  ctx.rows<EnrollmentRow>(
    `select source::text, pilot_free from public.enrollments where student_id = $1 and trainer_id = $2`,
    [studentId, trainerId],
  );
const others = ALL_TABLES.filter((t) => t !== "enrollments");

/** 실패해야 하는 호출: 실패 코드와 "아무것도 바뀌지 않음" */
async function expectRejected(
  ctx: Ctx,
  callerId: string | null,
  body: unknown,
  codes: string[],
): Promise<JoinResult> {
  const before = await snapshot(ctx.tx);
  const result = await ctx.join(callerId, body);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(codes).toContain(result.error);
  expect(await snapshot(ctx.tx)).toEqual(before);
  return result;
}

const link = (slug: string) => ({ link_slug: slug });

// ===========================================================================
// 준비 상태 확인 (개발 전에도 통과)
// ===========================================================================

describe("#81 준비 상태 확인(서버로 보면 판정 대상 사람이 있다)", () => {
  const exists = (sql: string, params: unknown[]) =>
    attempt(db, service, "select", { sql, params });
  it.each([
    [
      "파일럿 트레이너(U81.PILOT): approved·is_pilot, 수강 관계 없음",
      `select 1 from public.trainer_profiles tp where tp.user_id = $1 and tp.link_slug = $2
          and tp.approval_status = 'approved' and tp.is_pilot
          and not exists (select 1 from public.enrollments e where e.trainer_id = tp.user_id)`,
      [U81.PILOT, SLUG.PILOT],
    ],
    [
      "탈퇴 트레이너(U81.WD_TRAINER): users withdrawn, 프로필은 approved·is_pilot",
      `select 1 from public.users u join public.trainer_profiles tp on tp.user_id = u.id
        where u.id = $1 and u.status = 'withdrawn' and tp.approval_status = 'approved' and tp.is_pilot`,
      [U81.WD_TRAINER],
    ],
    [
      "이용 제한 학생(U81.RESTRICTED): 풀리지 않은 제한 줄이 있다",
      `select 1 from public.user_restrictions where user_id = $1 and lifted_at is null`,
      [U81.RESTRICTED],
    ],
    [
      "가입 전(U81.NO_ROW): auth 사용자만 있고 users 행이 없다",
      `select 1 from auth.users a where a.id = $1
          and not exists (select 1 from public.users u where u.id = a.id)`,
      [U81.NO_ROW],
    ],
    [
      "seed: 학생2 ↔ 파일럿 트레이너 13은 marketplace·pilot_free false",
      `select 1 from public.enrollments where student_id = $1 and trainer_id = $2
          and source = 'marketplace' and not pilot_free`,
      [SEED.student2, SEED.trainerPilot],
    ],
    [
      "seed: 학생1 ↔ 파일럿 트레이너 13은 trainer_link·pilot_free true",
      `select 1 from public.enrollments where student_id = $1 and trainer_id = $2
          and source = 'trainer_link' and pilot_free`,
      [SEED.student1, SEED.trainerPilot],
    ],
    [
      "seed: 승인 트레이너 11은 is_pilot false",
      `select 1 from public.trainer_profiles where user_id = $1 and link_slug = $2
          and approval_status = 'approved' and not is_pilot`,
      [SEED.trainerApproved, SLUG.APPROVED_NOT_PILOT],
    ],
    [
      "seed: 대기·거절·정지 트레이너의 link_slug",
      `select 1 from public.trainer_profiles
        where (link_slug, approval_status::text) in (($1, 'pending'), ($2, 'rejected'), ($3, 'suspended'))
        having count(*) = 3`,
      [SLUG.PENDING, SLUG.REJECTED, SLUG.SUSPENDED],
    ],
    [
      "없는 link_slug(SLUG.MISSING)는 어느 트레이너에게도 없다",
      `select 1 where not exists (select 1 from public.trainer_profiles where link_slug = $1)`,
      [SLUG.MISSING],
    ],
  ])("%s", async (_name, sql, params) => {
    expect(await exists(sql, params as unknown[])).toBe("allow");
  });
});

// ===========================================================================
// 1·2 파일럿 트레이너의 링크로 활성 학생이 합류
// ===========================================================================

describe("#81 완료 조건 1·2 파일럿 링크로 수강 관계 한 줄(trainer_link, pilot_free), 수강권 없음 — PLT-02, PLT-03, PAY-04, MKT-06", () => {
  it.each(["pglite", "postgres.js"] as const)(
    "PLT-02 PAY-04 MKT-06 [%s] 활성 학생 → result created, enrollments 한 줄(source trainer_link, pilot_free true)",
    async (driver) => {
      await inWorld(async (ctx) => {
        const result = await ctx.join(U81.STUDENT, link(SLUG.PILOT));
        expect(result).toEqual({ ok: true, result: "created" });
        expect(await enrollmentsOf(ctx, U81.STUDENT, U81.PILOT)).toEqual([
          { source: "trainer_link", pilot_free: true },
        ]);
      }, driver);
    },
  );
  it("PLT-03 수강권(tickets)·결제·고정 일정·회차·채팅·알림 행은 생기지 않고, enrollments만 한 줄 는다", async () => {
    await inWorld(async (ctx) => {
      const before = await snapshot(ctx.tx, others);
      const enrollBefore = (
        await ctx.rows<{ n: number }>(`select count(*)::int as n from public.enrollments`)
      )[0]?.n;
      await ctx.join(U81.STUDENT, link(SLUG.PILOT));
      expect(await snapshot(ctx.tx, others)).toEqual(before);
      const enrollAfter = (
        await ctx.rows<{ n: number }>(`select count(*)::int as n from public.enrollments`)
      )[0]?.n;
      expect(enrollAfter).toBe((enrollBefore ?? 0) + 1);
      const tickets = await ctx.rows(
        `select 1 from public.tickets t join public.enrollments e on e.id = t.enrollment_id
          where e.student_id = $1`,
        [U81.STUDENT],
      );
      expect(tickets).toEqual([]);
    });
  });
  it("PLT-02 PAY-04 body에 트레이너 id·source·pilot_free를 함께 보내도 쓰지 않는다(link_slug의 트레이너, trainer_link·pilot_free true)", async () => {
    await inWorld(async (ctx) => {
      const result = await ctx.join(U81.STUDENT, {
        link_slug: SLUG.PILOT,
        trainer_id: U81.PILOT2,
        student_id: SEED.student2,
        source: "marketplace",
        pilot_free: false,
      });
      // 모르는 키를 거부해도 된다(invalid_request). 받아들이면 link_slug의 트레이너로, 정해진 값으로만 만든다
      if (result.ok) {
        expect(result).toEqual({ ok: true, result: "created" });
        expect(await enrollmentsOf(ctx, U81.STUDENT, U81.PILOT)).toEqual([
          { source: "trainer_link", pilot_free: true },
        ]);
        expect(await enrollmentsOf(ctx, U81.STUDENT, U81.PILOT2)).toEqual([]);
        expect(await enrollmentsOf(ctx, SEED.student2, U81.PILOT)).toEqual([]);
      } else {
        expect(result.error).toBe("invalid_request");
        expect(await enrollmentsOf(ctx, U81.STUDENT, U81.PILOT)).toEqual([]);
      }
    });
  });
  it("PLT-02 다른 학생·다른 트레이너의 수강 관계는 바뀌지 않는다(부른 학생 ↔ link_slug 트레이너 한 줄만)", async () => {
    await inWorld(async (ctx) => {
      const before = await ctx.rows(`select * from public.enrollments order by id`);
      await ctx.join(U81.STUDENT, link(SLUG.PILOT));
      const after = await ctx.rows<{ student_id: string; trainer_id: string }>(
        `select * from public.enrollments order by id`,
      );
      expect(
        after.filter((r) => !(r.student_id === U81.STUDENT && r.trainer_id === U81.PILOT)),
      ).toEqual(before);
    });
  });
});

// ===========================================================================
// 3 이미 있는 수강 관계 · 동시 호출
// ===========================================================================

describe("#81 완료 조건 3 수강 관계가 이미 있으면 만들지도 바꾸지도 않고 '이미 있음' — PAY-04", () => {
  it.each(["pglite", "postgres.js"] as const)(
    "PAY-04 [%s] marketplace로 이미 있는 학생2 ↔ 파일럿 13: result already_enrolled, source marketplace·pilot_free false 그대로",
    async (driver) => {
      await inWorld(async (ctx) => {
        const before = await snapshot(ctx.tx);
        const result = await ctx.join(SEED.student2, link(SLUG.SEED_PILOT));
        expect(result).toEqual({ ok: true, result: "already_enrolled" });
        expect(await enrollmentsOf(ctx, SEED.student2, SEED.trainerPilot)).toEqual([
          { source: "marketplace", pilot_free: false },
        ]);
        expect(await snapshot(ctx.tx)).toEqual(before);
      }, driver);
    },
  );
  it("PAY-04 trainer_link로 이미 있는 학생1 ↔ 파일럿 13: already_enrolled, 아무것도 바뀌지 않는다", async () => {
    await inWorld(async (ctx) => {
      const before = await snapshot(ctx.tx);
      const result = await ctx.join(SEED.student1, link(SLUG.SEED_PILOT));
      expect(result).toEqual({ ok: true, result: "already_enrolled" });
      expect(await snapshot(ctx.tx)).toEqual(before);
    });
  });
  it("PAY-04 같은 학생이 두 번 차례로 부르면 첫 번째 created, 두 번째 already_enrolled, 행은 하나", async () => {
    await inWorld(async (ctx) => {
      expect(await ctx.join(U81.STUDENT, link(SLUG.PILOT))).toEqual({
        ok: true,
        result: "created",
      });
      const before = await snapshot(ctx.tx);
      expect(await ctx.join(U81.STUDENT, link(SLUG.PILOT))).toEqual({
        ok: true,
        result: "already_enrolled",
      });
      expect(await snapshot(ctx.tx)).toEqual(before);
      expect(await enrollmentsOf(ctx, U81.STUDENT, U81.PILOT)).toHaveLength(1);
    });
  });
});

describe("#81 완료 조건 3 같은 학생이 동시에 두 번 불러도 한 줄만 생기고 둘 다 실패하지 않는다 — PAY-04", () => {
  let fresh: PGlite;
  beforeAll(async () => {
    fresh = await createBundle81Db();
  });
  afterAll(async () => {
    await fresh?.close();
  });
  it("PAY-04 두 호출을 함께: 둘 다 ok, created는 하나뿐이고 나머지는 already_enrolled, 행 하나(trainer_link·pilot_free)", async () => {
    const joinTrainerLink = await loadJoinTrainerLink();
    const joinDb = committingDb(fresh);
    const results = await Promise.all([
      joinTrainerLink({ db: joinDb }, { callerId: U81.STUDENT, body: link(SLUG.PILOT2) }),
      joinTrainerLink({ db: joinDb }, { callerId: U81.STUDENT, body: link(SLUG.PILOT2) }),
    ]);
    expect(results.every((r) => r.ok)).toBe(true);
    const kinds = results.map((r) => (r.ok ? r.result : "error")).sort();
    expect(kinds).toEqual(["already_enrolled", "created"]);
    const rows = (
      await fresh.query<EnrollmentRow>(
        `select source::text, pilot_free from public.enrollments where student_id = $1 and trainer_id = $2`,
        [U81.STUDENT, U81.PILOT2],
      )
    ).rows;
    expect(rows).toEqual([{ source: "trainer_link", pilot_free: true }]);
  });
});

// ===========================================================================
// 4 파일럿이 아닌 트레이너
// ===========================================================================

describe("#81 완료 조건 4 is_pilot = false 트레이너의 링크로는 수강 관계를 만들지 않는다 — PLT-02, PAY-04", () => {
  it("PAY-04 승인 트레이너 11(is_pilot false): 실패(not_pilot), 아무 행도 생기지 않는다", async () => {
    await inWorld(async (ctx) => {
      // not_pilot이 계약이다. 파일럿이 아닌 것을 '볼 수 없음'과 같게 다뤄도(link_unavailable) 완료 조건 4는 지켜진다
      await expectRejected(ctx, U81.STUDENT, link(SLUG.APPROVED_NOT_PILOT), [
        "not_pilot",
        "link_unavailable",
      ]);
      expect(await enrollmentsOf(ctx, U81.STUDENT, SEED.trainerApproved)).toEqual([]);
    });
  });
});

// ===========================================================================
// 5 볼 수 없는 트레이너: 모두 같은 오류
// ===========================================================================

describe("#81 완료 조건 5 볼 수 없는 트레이너의 링크는 모두 같은 오류, 아무 행도 생기지 않는다 — TRN-02, AUTH-05, ADM-02", () => {
  const CASES = [
    ["없는 link_slug", SLUG.MISSING],
    ["승인 전(pending)", SLUG.PENDING],
    ["거절(rejected)", SLUG.REJECTED],
    ["정지(suspended)", SLUG.SUSPENDED],
    ["탈퇴한 트레이너(프로필은 approved·is_pilot)", SLUG.WD_TRAINER],
  ] as const;
  it.each(CASES)(
    "TRN-02 ADM-02 %s → link_unavailable, 아무것도 바뀌지 않는다",
    async (_n, slug) => {
      await inWorld(async (ctx) => {
        await expectRejected(ctx, U81.STUDENT, link(slug), ["link_unavailable"]);
      });
    },
  );
  it("TRN-02 다섯 경우의 결과 객체가 모두 같다(코드·메시지가 같아 트레이너가 있는지 드러나지 않는다)", async () => {
    await inWorld(async (ctx) => {
      const results: JoinResult[] = [];
      for (const [, slug] of CASES) results.push(await ctx.join(U81.STUDENT, link(slug)));
      expect(results[0]?.ok).toBe(false);
      for (const r of results) expect(r).toEqual(results[0]);
    });
  });
  it("TRN-02 빈 link_slug도 만들지 않는다(link_unavailable 또는 invalid_request)", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, U81.STUDENT, link(""), ["link_unavailable", "invalid_request"]);
    });
  });
});

// ===========================================================================
// 6 부르는 사람
// ===========================================================================

describe("#81 완료 조건 6 활성 학생이 아니면 만들지 않는다 — AUTH-02", () => {
  it("AUTH-02 로그인하지 않음(callerId null) → unauthenticated", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, null, link(SLUG.PILOT), ["unauthenticated"]);
    });
  });
  it.each([
    ["users 행 없음(가입 전)", U81.NO_ROW],
    ["트레이너(승인)", SEED.trainerApproved],
    ["트레이너(파일럿 본인)", U81.PILOT],
    ["운영자", SEED.admin],
    ["탈퇴 학생(status withdrawn)", U81.WD_STUDENT],
  ])("AUTH-02 %s → not_student, 아무것도 바뀌지 않는다", async (_n, callerId) => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, callerId, link(SLUG.PILOT), ["not_student"]);
    });
  });
  it.each([
    ["객체가 아님(null)", null],
    ["객체가 아님(문자열)", SLUG.PILOT],
    ["배열", [SLUG.PILOT]],
    ["link_slug 없음", {}],
    ["link_slug가 숫자", { link_slug: 12345 }],
    ["link_slug가 객체", { link_slug: { slug: SLUG.PILOT } }],
  ])(
    "AUTH-02 body %s → invalid_request(또는 link_unavailable), 아무것도 바뀌지 않는다",
    async (_n, body) => {
      await inWorld(async (ctx) => {
        await expectRejected(ctx, U81.STUDENT, body, ["invalid_request", "link_unavailable"]);
      });
    },
  );
});

describe('#81 완료 조건 5·6 판정 보강: 탈퇴는 users.status로 판정한다(erd 2장 "탈퇴한 사용자(users.status = withdrawn)") — AUTH-02, TRN-02', () => {
  // 준비 데이터의 탈퇴 사용자는 status와 withdrawn_at이 함께 있어 어느 쪽으로 판정하는지 가려지지 않는다. 한쪽만 바꿔 본다.
  const setStatus = (ctx: Ctx, id: string, status: "active" | "withdrawn") =>
    ctx.rows(`update public.users set status = $2::public.users_status where id = $1`, [
      id,
      status,
    ]);
  const setWithdrawnAt = (ctx: Ctx, id: string, at: string | null) =>
    ctx.rows(
      `update public.user_account_records set withdrawn_at = $2::timestamptz, purge_after = null where user_id = $1`,
      [id, at],
    );
  it("AUTH-02 학생 status = withdrawn, withdrawn_at 없음 → not_student, 아무것도 바뀌지 않는다", async () => {
    await inWorld(async (ctx) => {
      await setStatus(ctx, U81.STUDENT, "withdrawn");
      await setWithdrawnAt(ctx, U81.STUDENT, null);
      await expectRejected(ctx, U81.STUDENT, link(SLUG.PILOT), ["not_student"]);
    });
  });
  it("TRN-02 트레이너 status = withdrawn, withdrawn_at 없음 → link_unavailable(볼 수 없는 트레이너와 같은 결과)", async () => {
    await inWorld(async (ctx) => {
      await setStatus(ctx, U81.PILOT, "withdrawn");
      await setWithdrawnAt(ctx, U81.PILOT, null);
      const r = await expectRejected(ctx, U81.STUDENT, link(SLUG.PILOT), ["link_unavailable"]);
      const missing = await ctx.join(U81.STUDENT, link(SLUG.MISSING));
      expect(r).toEqual(missing);
    });
  });
  it("PLT-02 withdrawn_at만 있고 status = active인 학생·트레이너는 탈퇴로 보지 않는다 → created", async () => {
    await inWorld(async (ctx) => {
      await setWithdrawnAt(ctx, U81.STUDENT, "2026-12-01 10:00:00+09");
      await setWithdrawnAt(ctx, U81.PILOT, "2026-12-01 10:00:00+09");
      expect(await ctx.join(U81.STUDENT, link(SLUG.PILOT))).toEqual({
        ok: true,
        result: "created",
      });
      expect(await enrollmentsOf(ctx, U81.STUDENT, U81.PILOT)).toEqual([
        { source: "trainer_link", pilot_free: true },
      ]);
    });
  });
});

// ===========================================================================
// 7 이용 제한 중인 학생
// ===========================================================================

describe("#81 완료 조건 7 이용 제한 중인 학생도 합류한다 — ADM-04 (PM 결정 2026-11-22)", () => {
  it.each(["pglite", "postgres.js"] as const)(
    "ADM-04 [%s] 풀리지 않은 제한이 있는 학생 → created, trainer_link·pilot_free true, 제한 줄은 그대로",
    async (driver) => {
      await inWorld(async (ctx) => {
        const restrictionsBefore = await snapshot(ctx.tx, ["user_restrictions"]);
        expect(await ctx.join(U81.RESTRICTED, link(SLUG.PILOT))).toEqual({
          ok: true,
          result: "created",
        });
        expect(await enrollmentsOf(ctx, U81.RESTRICTED, U81.PILOT)).toEqual([
          { source: "trainer_link", pilot_free: true },
        ]);
        expect(await snapshot(ctx.tx, ["user_restrictions"])).toEqual(restrictionsBefore);
      }, driver);
    },
  );
  it("ADM-04 seed 학생1(풀리지 않은 제한)도 막지 않는다: 파일럿 U81.PILOT에 created", async () => {
    await inWorld(async (ctx) => {
      expect(await ctx.join(SEED.student1, link(SLUG.PILOT))).toEqual({
        ok: true,
        result: "created",
      });
    });
  });
});

// ===========================================================================
// 진입점·비밀 값·로그 (CLAUDE.md 보안, #79 D1과 같은 검사)
// ===========================================================================

const REPO_DIR = join(SUPABASE_DIR, "..");
function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}
const functionCode = () => walk(FUNCTION_DIR).filter((p) => /\.(ts|js|mjs|tsx)$/.test(p));

describe("#81 join-trainer-link 진입점·비밀 값·로그 — PLT-02, AUTH-02 (CLAUDE.md 보안)", () => {
  it("AUTH-02 진입점(index.ts)은 core.ts의 joinTrainerLink를 부르고 postgres.js(prepare: false)로 연결한다(#79와 같은 드라이버)", () => {
    const index = join(FUNCTION_DIR, "index.ts");
    expect(existsSync(index)).toBe(true);
    const src = readFileSync(index, "utf8");
    expect(src).toMatch(/\bjoinTrainerLink\s*\(/);
    expect(src).toMatch(/from\s+["']npm:postgres@/);
    expect(src).toMatch(/prepare:\s*false/);
  });
  it("PLT-02 join-trainer-link 폴더에 비밀 값(JWT·secret key·연결 문자열·.env 파일)이 없다", () => {
    const files = walk(FUNCTION_DIR);
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((p) => /(^|\/)\.env/.test(p)).map((p) => relative(REPO_DIR, p))).toEqual(
      [],
    );
    const leaks = files.filter((p) =>
      /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}|sb_secret_[A-Za-z0-9_-]{8,}|postgres(ql)?:\/\/[^\s'"`]*:[^\s'"`@]+@/.test(
        readFileSync(p, "utf8"),
      ),
    );
    expect(leaks.map((p) => relative(REPO_DIR, p))).toEqual([]);
  });
  it("PLT-02 함수가 읽는 환경 변수는 Supabase가 주는 것(SUPABASE_ 로 시작)뿐이다", () => {
    expect(functionCode().length).toBeGreaterThan(0);
    const names = functionCode().flatMap((p) =>
      [...readFileSync(p, "utf8").matchAll(/Deno\.env\.get\(\s*["'`]([^"'`]+)["'`]\s*\)/g)].map(
        (m) => m[1] as string,
      ),
    );
    expect(names.filter((n) => !n.startsWith("SUPABASE_"))).toEqual([]);
  });
  it("PLT-02 함수 로그(console.*)에 link_slug·요청 본문·사용자 id를 넣지 않는다", () => {
    const files = functionCode();
    expect(files.length).toBeGreaterThan(0);
    const bad = files.flatMap((p) => {
      const src = readFileSync(p, "utf8");
      const calls: string[] = [];
      for (const m of src.matchAll(/console\.\w+\(/g)) {
        let depth = 0;
        let i = (m.index ?? 0) + m[0].length - 1;
        const start = m.index ?? 0;
        for (; i < src.length; i++) {
          if (src[i] === "(") depth++;
          else if (src[i] === ")" && --depth === 0) break;
        }
        calls.push(src.slice(start, i + 1));
      }
      return calls
        .filter((c) => /slug|\bbody\b|payload|callerId|student_id|trainer_id/.test(c))
        .map((c) => `${relative(REPO_DIR, p)}: ${c.replace(/\s+/g, " ")}`);
    });
    expect(bad).toEqual([]);
  });
});
