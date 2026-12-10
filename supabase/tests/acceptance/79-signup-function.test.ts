// 인수 테스트: 이슈 #79 파일럿 가입 — 완료 조건 A1·A2·A3(가입 함수)·A4·A8(가입 함수)와 D1(함수 배포·로그)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #79 완료 조건 A·D1, 팀장 결정 2026-12-10 1~4·7, docs/erd.md 2장, docs/tech-stack.md 3.12(문서 PR #90),
//   PRD AUTH-02, AUTH-03(파일럿 예외), AUTH-04(파일럿 예외), AUTH-06, AUTH-07
//
// 계약(함수 이름·입력·오류 코드)은 79-fixture.ts 머리말에 있다. 요약:
//   import { completeSignup } from "supabase/functions/complete-signup/core.ts"
//   completeSignup({ db }, { callerId, body: { role, nickname, profile_image_url?, business_type?, business_registration_no? } })
//     → { ok: true } | { ok: false, error: "unauthenticated" | "already_registered" | "invalid_role" | "invalid_nickname"
//                                       | "invalid_business" | "invalid_profile_image" | "invalid_request" }
//
// 판정 방법
//   - 테스트마다 바깥 트랜잭션 하나를 열고(끝나면 되돌린다) 서버 함수에는 service_role 연결을 savepoint 트랜잭션으로 준다.
//     실패하면 판정 표(users·user_account_records·user_private_profiles·trainer_profiles·trainer_business_profiles·
//     trainer_genres)가 부르기 전과 같아야 한다.
//   - 성공 경로는 PGlite 그대로와 "postgres.js 직렬화 흉내"(79-fixture.ts postgresJsRunner) 두 가지로 돌린다.
//     실제 진입점 드라이버(postgres.js)의 jsonb 이중 인코딩·undefined·객체 파라미터 함정을 잡는다.
//   - "동시에 두 번"은 PGlite가 연결 하나라 실제 병렬은 만들 수 없다. 커밋하는 연결로 두 호출을 함께 보내 users 행이 하나인지 본다.
//     실제 Postgres 두 연결에서의 동작은 판정 때 Postgres 16 임시 클러스터에서 따로 확인한다.
//   - 개발 전에는 core.ts가 없어 서버 함수 테스트가 모두 실패한다. 정상이다. 준비 상태 확인은 개발 전에도 통과한다.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUPABASE_DIR, service } from "../helpers/db.ts";
import { attempt } from "../helpers/rls-matrix.ts";
import {
  FUNCTION_DIR,
  PROJECT_URL,
  SEED,
  U79,
  committingDb,
  createBundle79Db,
  loadCompleteSignup,
  photoUrl,
  postgresJsRunner,
  publicUrl,
  savepointDb,
  snapshot,
} from "./79-fixture.ts";
import type { SignupResult } from "./79-fixture.ts";

let db: PGlite;

beforeAll(async () => {
  db = await createBundle79Db();
});
afterAll(async () => {
  await db?.close();
});

type Ctx = {
  tx: Transaction;
  signup: (callerId: string | null, body: unknown) => Promise<SignupResult>;
  one: <R>(sql: string, params?: unknown[]) => Promise<R>;
  rows: <R>(sql: string, params?: unknown[]) => Promise<R[]>;
};

/** 바깥 트랜잭션 안에서 service_role로 fn. 끝나면 항상 되돌린다. driver = "postgres.js"면 직렬화를 흉내 낸다 */
async function inWorld<T>(
  fn: (ctx: Ctx) => Promise<T>,
  driver: "pglite" | "postgres.js" = "pglite",
): Promise<T> {
  const completeSignup = await loadCompleteSignup();
  let result: T | undefined;
  let failure: unknown;
  let failed = false;
  await db.transaction(async (tx) => {
    try {
      await tx.exec("set local role service_role");
      const signupDb = savepointDb(tx, driver === "postgres.js" ? postgresJsRunner(tx) : undefined);
      const ctx: Ctx = {
        tx,
        signup: (callerId, body) => completeSignup({ db: signupDb }, { callerId, body }),
        one: async <R>(sql: string, params: unknown[] = []) => {
          const r = await tx.query<R>(sql, params);
          if (r.rows.length !== 1) throw new Error(`한 행이어야 한다(${r.rows.length}행): ${sql}`);
          return r.rows[0] as R;
        },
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

type UserRow = {
  role: string;
  nickname: string;
  profile_image_url: string | null;
  status: string;
};
type RecordRow = {
  identity_key: string | null;
  withdrawn_at: Date | null;
  purge_after: Date | null;
};
type ProfileRow = {
  approval_status: string;
  is_pilot: boolean;
  listed: boolean;
  link_slug: string | null;
  approved_at: Date | null;
};
type BusinessRow = {
  business_type: string;
  business_registration_no: string | null;
  payout_seller_id: string | null;
  payout_account_masked: string | null;
};
const userOf = (ctx: Ctx, id: string) =>
  ctx.rows<UserRow>(
    `select role::text, nickname, profile_image_url, status::text from public.users where id = $1`,
    [id],
  );
const recordOf = (ctx: Ctx, id: string) =>
  ctx.rows<RecordRow>(
    `select identity_key, withdrawn_at, purge_after from public.user_account_records where user_id = $1`,
    [id],
  );
const privateCount = async (ctx: Ctx, id: string) =>
  (
    await ctx.one<{ n: number }>(
      `select count(*)::int as n from public.user_private_profiles where user_id = $1`,
      [id],
    )
  ).n;
const profileOf = (ctx: Ctx, id: string) =>
  ctx.rows<ProfileRow>(
    `select approval_status::text, is_pilot, listed, link_slug, approved_at from public.trainer_profiles where user_id = $1`,
    [id],
  );
const businessOf = (ctx: Ctx, id: string) =>
  ctx.rows<BusinessRow>(
    `select business_type::text, business_registration_no, payout_seller_id, payout_account_masked
       from public.trainer_business_profiles where trainer_id = $1`,
    [id],
  );

/** 실패해야 하는 호출: 실패 코드와 "아무것도 바뀌지 않음" */
async function expectRejected(ctx: Ctx, callerId: string | null, body: unknown, codes: string[]) {
  const before = await snapshot(ctx.tx);
  const result = await ctx.signup(callerId, body);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(codes).toContain(result.error);
  expect(await snapshot(ctx.tx)).toEqual(before);
}
async function expectOk(ctx: Ctx, callerId: string, body: unknown) {
  const result = await ctx.signup(callerId, body);
  expect(result).toMatchObject({ ok: true });
}

const student = (nickname = "노래하는고래", extra: Record<string, unknown> = {}) => ({
  role: "student",
  nickname,
  ...extra,
});
const trainer = (extra: Record<string, unknown> = {}) => ({
  role: "trainer",
  nickname: "목소리코치",
  business_type: "individual",
  ...extra,
});

// ===========================================================================
// 준비 상태 확인 (개발 전에도 통과)
// ===========================================================================

describe("#79 준비 상태 확인(서버로 보면 판정 대상 사람이 있다)", () => {
  const exists = (sql: string, params: unknown[]) =>
    attempt(db, service, "select", { sql, params });
  it.each([
    [
      "가입 중(U79.NEW·NEW2): auth 사용자만 있고 users·user_account_records 행이 없다",
      `select 1 from auth.users a where a.id = any($1::uuid[])
          and not exists (select 1 from public.users u where u.id = a.id)
          and not exists (select 1 from public.user_account_records r where r.user_id = a.id)
        having count(*) = 2`,
      [[U79.NEW, U79.NEW2]],
    ],
    [
      "탈퇴 학생(U79.WD_STUDENT): users withdrawn",
      `select 1 from public.users where id = $1 and status = 'withdrawn' and role = 'student'`,
      [U79.WD_STUDENT],
    ],
    [
      "탈퇴 트레이너(U79.WD_TRAINER): users withdrawn, 프로필 pending",
      `select 1 from public.users u join public.trainer_profiles tp on tp.user_id = u.id
        where u.id = $1 and u.status = 'withdrawn' and tp.approval_status = 'pending'`,
      [U79.WD_TRAINER],
    ],
    [
      "활성 학생(seed student1)",
      `select 1 from public.users where id = $1 and status = 'active' and role = 'student'`,
      [SEED.student1],
    ],
  ])("%s", async (_name, sql, params) => {
    expect(await exists(sql, params as unknown[])).toBe("allow");
  });
});

// ===========================================================================
// A1 학생 가입
// ===========================================================================

describe("#79 A1 학생으로 가입하면 users·user_account_records가 생긴다 — AUTH-02, AUTH-06, AUTH-03 파일럿 예외", () => {
  it.each(["pglite", "postgres.js"] as const)(
    "AUTH-02 AUTH-06 [%s] 학생: users(student, 정규화된 닉네임, active, 사진 null)와 user_account_records(identity_key·withdrawn_at·purge_after null)",
    async (driver) => {
      await inWorld(async (ctx) => {
        await expectOk(ctx, U79.NEW, student("  노래하는 고래  "));
        expect(await userOf(ctx, U79.NEW)).toEqual([
          { role: "student", nickname: "노래하는 고래", profile_image_url: null, status: "active" },
        ]);
        expect(await recordOf(ctx, U79.NEW)).toEqual([
          { identity_key: null, withdrawn_at: null, purge_after: null },
        ]);
      }, driver);
    },
  );
  it("AUTH-03 파일럿 예외: user_private_profiles는 만들지 않는다. 트레이너 행도 만들지 않는다", async () => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U79.NEW, student());
      expect(await privateCount(ctx, U79.NEW)).toBe(0);
      expect(await profileOf(ctx, U79.NEW)).toEqual([]);
      expect(await businessOf(ctx, U79.NEW)).toEqual([]);
    });
  });
  it("AUTH-02 다른 사람의 행은 바뀌지 않는다(부른 사람 것만 생긴다)", async () => {
    await inWorld(async (ctx) => {
      const before = await ctx.rows(`select id from public.users where id <> $1 order by id`, [
        U79.NEW,
      ]);
      await expectOk(ctx, U79.NEW, student());
      const after = await ctx.rows(`select id from public.users where id <> $1 order by id`, [
        U79.NEW,
      ]);
      expect(after).toEqual(before);
      expect(await userOf(ctx, U79.NEW2)).toEqual([]);
    });
  });
  it.each(["pglite", "postgres.js"] as const)(
    "AUTH-06 [%s] 본인 폴더 사진 주소를 보내면 그대로 저장한다",
    async (driver) => {
      await inWorld(async (ctx) => {
        await expectOk(ctx, U79.NEW, student("고래", { profile_image_url: photoUrl(U79.NEW) }));
        expect((await userOf(ctx, U79.NEW))[0]?.profile_image_url).toBe(photoUrl(U79.NEW));
      }, driver);
    },
  );
  it("AUTH-06 profile_image_url: null도 받는다(사진 없음)", async () => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U79.NEW, student("고래", { profile_image_url: null }));
      expect((await userOf(ctx, U79.NEW))[0]?.profile_image_url).toBeNull();
    });
  });
});

// ===========================================================================
// A2 역할·부른 사람·이미 가입·동시 호출
// ===========================================================================

describe("#79 A2 가입할 수 없는 경우는 실패하고 아무 행도 생기지 않는다 — AUTH-02, AUTH-07", () => {
  it.each([
    ["admin", "admin"],
    ["목록에 없는 값", "superuser"],
    ["빈 문자열", ""],
    ["대문자", "STUDENT"],
  ])("AUTH-02 역할이 %s이면 invalid_role", async (_name, role) => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, U79.NEW, { role, nickname: "고래고래" }, ["invalid_role"]);
      expect(await userOf(ctx, U79.NEW)).toEqual([]);
    });
  });
  it("AUTH-02 역할이 없으면 실패한다(invalid_role·invalid_request)", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, U79.NEW, { nickname: "고래고래" }, [
        "invalid_role",
        "invalid_request",
      ]);
    });
  });
  it.each([
    ["null", null],
    ["문자열", "student"],
    ["배열", [{ role: "student", nickname: "고래고래" }]],
  ])("AUTH-02 body가 %s이면 invalid_request", async (_name, body) => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, U79.NEW, body, ["invalid_request"]);
    });
  });
  it("AUTH-02 로그인하지 않은 사람(callerId null)은 unauthenticated", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, null, student(), ["unauthenticated"]);
    });
  });
  it.each([
    ["활성 학생", SEED.student1],
    ["활성 트레이너(approved)", SEED.trainerApproved],
    ["pending 트레이너", SEED.trainerPending],
    ["운영자", SEED.admin],
    ["탈퇴 학생", U79.WD_STUDENT],
    ["탈퇴 트레이너", U79.WD_TRAINER],
  ])(
    "AUTH-02 AUTH-07 이미 users 행이 있는 %s가 부르면 already_registered, 아무것도 바뀌지 않는다",
    async (_name, id) => {
      await inWorld(async (ctx) => {
        await expectRejected(ctx, id, student("새닉네임"), ["already_registered"]);
        await expectRejected(ctx, id, trainer(), ["already_registered"]);
      });
    },
  );
  it("AUTH-07 탈퇴 계정이 다시 불러도 status·탈퇴 일정이 그대로다", async () => {
    await inWorld(async (ctx) => {
      await ctx.signup(U79.WD_STUDENT, student("되살리기"));
      expect((await userOf(ctx, U79.WD_STUDENT))[0]).toMatchObject({
        status: "withdrawn",
        nickname: "탈퇴학생",
      });
      const rec = (await recordOf(ctx, U79.WD_STUDENT))[0];
      expect(rec?.withdrawn_at).not.toBeNull();
      expect(rec?.purge_after).not.toBeNull();
    });
  });
  it("AUTH-02 한 번 가입한 뒤 같은 사람이 다시 부르면 already_registered(역할을 바꿔도)", async () => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U79.NEW, student());
      await expectRejected(ctx, U79.NEW, trainer(), ["already_registered"]);
      expect((await userOf(ctx, U79.NEW))[0]?.role).toBe("student");
    });
  });
});

describe("#79 A2 같은 사람이 동시에 두 번 불러도 users 행은 하나다 — AUTH-02", () => {
  let fresh: PGlite;
  beforeAll(async () => {
    fresh = await createBundle79Db();
  });
  afterAll(async () => {
    await fresh?.close();
  });
  it("AUTH-02 학생 두 번을 함께: 하나만 성공, 다른 하나는 already_registered, users·user_account_records 행 하나", async () => {
    const completeSignup = await loadCompleteSignup();
    const signupDb = committingDb(fresh);
    const results = await Promise.all([
      completeSignup({ db: signupDb }, { callerId: U79.NEW, body: student("첫번째") }),
      completeSignup({ db: signupDb }, { callerId: U79.NEW, body: trainer() }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, error: "already_registered" }]);
    const count = async (table: string, key: string) =>
      (
        await fresh.query<{ n: number }>(
          `select count(*)::int as n from public.${table} where ${key} = $1`,
          [U79.NEW],
        )
      ).rows[0]?.n;
    expect(await count("users", "id")).toBe(1);
    expect(await count("user_account_records", "user_id")).toBe(1);
    // 먼저 성공한 쪽이 학생이면 트레이너 행이 없어야 하고, 트레이너면 두 행이 모두 있어야 한다(중간 상태 없음)
    const role = (
      await fresh.query<{ role: string }>(`select role::text from public.users where id = $1`, [
        U79.NEW,
      ])
    ).rows[0]?.role;
    expect(await count("trainer_profiles", "user_id")).toBe(role === "trainer" ? 1 : 0);
    expect(await count("trainer_business_profiles", "trainer_id")).toBe(role === "trainer" ? 1 : 0);
  });
});

// ===========================================================================
// A3 닉네임 규칙 (가입 함수)
// ===========================================================================

describe("#79 A3 닉네임 규칙(B1)을 어기면 가입 함수가 실패한다 — AUTH-06 (팀장 결정 2)", () => {
  it.each([
    ["1자", "가"],
    ["공백을 지우면 1자", "  가  "],
    ["공백뿐", "     "],
    ["빈 문자열", ""],
    ["13자", "가나다라마바사아자차카타파"],
    ["공백을 지워도 13자", " 가나다라마바사아자차카타파 "],
    ["이모지 13개(코드 포인트 13)", "😀".repeat(13)],
  ])("AUTH-06 닉네임이 %s이면 invalid_nickname", async (_name, nickname) => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, U79.NEW, student(nickname), ["invalid_nickname"]);
    });
  });
  it.each([
    ["숫자", 1234],
    ["null", null],
    ["없음", undefined],
  ])("AUTH-06 닉네임이 %s이면 실패(invalid_nickname·invalid_request)", async (_name, nickname) => {
    await inWorld(async (ctx) => {
      const body: Record<string, unknown> = { role: "student" };
      if (nickname !== undefined) body.nickname = nickname;
      await expectRejected(ctx, U79.NEW, body, ["invalid_nickname", "invalid_request"]);
    });
  });
  it.each([
    ["2자", "가나", "가나"],
    ["12자", "가나다라마바사아자차카타", "가나다라마바사아자차카타"],
    ["공백을 지워 12자", "  가나다라마바사아자차카타\t", "가나다라마바사아자차카타"],
    ["가운데 공백은 그대로", " 노래 하는 고래 ", "노래 하는 고래"],
    ["이모지 12개(UTF-16 24단위지만 12자)", "😀".repeat(12), "😀".repeat(12)],
    ["다른 사람과 같은 닉네임(중복 허용, 2026-11-22 결정)", "더미학생1", "더미학생1"],
  ])("AUTH-06 닉네임 %s → 가입되고 지운 값으로 저장", async (_name, nickname, stored) => {
    await inWorld(async (ctx) => {
      if (stored === "더미학생1") {
        // 같은 닉네임을 가진 사람이 이미 있는 상태
        await ctx.tx.query(`update public.users set nickname = '더미학생1' where id = $1`, [
          SEED.student1,
        ]);
      }
      await expectOk(ctx, U79.NEW, student(nickname));
      expect((await userOf(ctx, U79.NEW))[0]?.nickname).toBe(stored);
    });
  });
});

// ===========================================================================
// A4 트레이너 가입
// ===========================================================================

describe("#79 A4 트레이너로 부르면 네 행이 한 번에 생긴다 — AUTH-04 파일럿 예외, AUTH-05", () => {
  it.each(["pglite", "postgres.js"] as const)(
    "AUTH-04 AUTH-05 [%s] 개인(individual): users(trainer)·user_account_records·trainer_profiles(pending, is_pilot false, listed true, link_slug 있음, approved_at null)·trainer_business_profiles(번호·정산 칸 null)",
    async (driver) => {
      await inWorld(async (ctx) => {
        await expectOk(ctx, U79.NEW, trainer({ nickname: " 목소리코치 " }));
        expect(await userOf(ctx, U79.NEW)).toEqual([
          { role: "trainer", nickname: "목소리코치", profile_image_url: null, status: "active" },
        ]);
        expect(await recordOf(ctx, U79.NEW)).toEqual([
          { identity_key: null, withdrawn_at: null, purge_after: null },
        ]);
        const [profile] = await profileOf(ctx, U79.NEW);
        expect(profile).toMatchObject({
          approval_status: "pending",
          is_pilot: false,
          listed: true,
          approved_at: null,
        });
        expect(typeof profile?.link_slug).toBe("string");
        expect((profile?.link_slug ?? "").length).toBeGreaterThan(0);
        expect(await businessOf(ctx, U79.NEW)).toEqual([
          {
            business_type: "individual",
            business_registration_no: null,
            payout_seller_id: null,
            payout_account_masked: null,
          },
        ]);
        expect(await privateCount(ctx, U79.NEW)).toBe(0);
      }, driver);
    },
  );
  it.each([
    ["개인사업자, 하이픈 넣어 입력", "sole_proprietor", "123-45-67890", "1234567890"],
    ["개인사업자, 숫자만", "sole_proprietor", "1234567890", "1234567890"],
    ["법인, 하이픈 넣어 입력", "corporation", "220-81-12345", "2208112345"],
  ])(
    "AUTH-04 %s → 하이픈을 뺀 숫자 10자리로 저장(팀장 결정 3)",
    async (_name, type, input, stored) => {
      await inWorld(async (ctx) => {
        await expectOk(
          ctx,
          U79.NEW,
          trainer({ business_type: type, business_registration_no: input }),
        );
        expect(await businessOf(ctx, U79.NEW)).toEqual([
          {
            business_type: type,
            business_registration_no: stored,
            payout_seller_id: null,
            payout_account_masked: null,
          },
        ]);
      });
    },
  );
  it("AUTH-04 [postgres.js] 사업자 번호도 직렬화 뒤 같은 값으로 저장된다", async () => {
    await inWorld(async (ctx) => {
      await expectOk(
        ctx,
        U79.NEW,
        trainer({ business_type: "corporation", business_registration_no: "220-81-12345" }),
      );
      expect((await businessOf(ctx, U79.NEW))[0]?.business_registration_no).toBe("2208112345");
    }, "postgres.js");
  });
  it("AUTH-06 트레이너도 본인 폴더 사진 주소를 저장한다", async () => {
    await inWorld(async (ctx) => {
      await expectOk(ctx, U79.NEW, trainer({ profile_image_url: photoUrl(U79.NEW) }));
      expect((await userOf(ctx, U79.NEW))[0]?.profile_image_url).toBe(photoUrl(U79.NEW));
    });
  });
  it.each([
    ["사업자 유형 없음", { business_type: undefined }],
    ["사업자 유형이 목록에 없음", { business_type: "freelancer" }],
    [
      "개인인데 등록번호가 있음",
      { business_type: "individual", business_registration_no: "1234567890" },
    ],
    ["개인사업자인데 등록번호 없음", { business_type: "sole_proprietor" }],
    [
      "개인사업자인데 등록번호 null",
      { business_type: "sole_proprietor", business_registration_no: null },
    ],
    ["법인인데 빈 등록번호", { business_type: "corporation", business_registration_no: "" }],
    ["9자리", { business_type: "sole_proprietor", business_registration_no: "123-45-6789" }],
    ["11자리", { business_type: "corporation", business_registration_no: "12345678901" }],
    [
      "숫자가 아닌 글자",
      { business_type: "sole_proprietor", business_registration_no: "123-45-6789O" },
    ],
  ])("AUTH-04 %s → invalid_business, 네 행 모두 생기지 않는다", async (_name, extra) => {
    await inWorld(async (ctx) => {
      const body: Record<string, unknown> = trainer(extra);
      if (extra.business_type === undefined) delete body.business_type;
      await expectRejected(ctx, U79.NEW, body, ["invalid_business"]);
      expect(await userOf(ctx, U79.NEW)).toEqual([]);
      expect(await recordOf(ctx, U79.NEW)).toEqual([]);
      expect(await profileOf(ctx, U79.NEW)).toEqual([]);
      expect(await businessOf(ctx, U79.NEW)).toEqual([]);
    });
  });
  it.each([
    ["사업자 유형", { business_type: "individual" }],
    [
      "사업자 유형·등록번호",
      { business_type: "sole_proprietor", business_registration_no: "1234567890" },
    ],
    ["등록번호만", { business_registration_no: "1234567890" }],
  ])(
    "AUTH-04 학생이 %s을(를) 함께 보내면 실패하고 아무 행도 생기지 않는다",
    async (_name, extra) => {
      await inWorld(async (ctx) => {
        await expectRejected(ctx, U79.NEW, student("고래고래", extra), [
          "invalid_request",
          "invalid_business",
        ]);
      });
    },
  );
  it("AUTH-04 트레이너의 닉네임이 틀리면(B1) 네 행 모두 생기지 않는다", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, U79.NEW, trainer({ nickname: "가" }), ["invalid_nickname"]);
    });
  });
  it("AUTH-04 트레이너 가입은 정산 칸(payout_*)·승인 상태·파일럿·승인 시각을 body로 받아도 쓰지 않는다", async () => {
    await inWorld(async (ctx) => {
      const result = await ctx.signup(
        U79.NEW,
        trainer({
          approval_status: "approved",
          is_pilot: true,
          approved_at: "2026-12-01T00:00:00Z",
          payout_seller_id: "qa79-seller",
          payout_account_masked: "QA은행 0079",
          link_slug: "qa79-mine",
        }),
      );
      if (result.ok) {
        expect((await profileOf(ctx, U79.NEW))[0]).toMatchObject({
          approval_status: "pending",
          is_pilot: false,
          approved_at: null,
        });
        expect((await profileOf(ctx, U79.NEW))[0]?.link_slug).not.toBe("qa79-mine");
        expect((await businessOf(ctx, U79.NEW))[0]).toMatchObject({
          payout_seller_id: null,
          payout_account_masked: null,
        });
      } else {
        // 모르는 키를 거부하는 구현도 받는다. 그때는 아무 행도 없어야 한다
        expect(await userOf(ctx, U79.NEW)).toEqual([]);
      }
    });
  });
});

// ===========================================================================
// A8 사진 주소 (가입 함수)
// ===========================================================================

describe("#79 A8 가입 함수는 본인 폴더가 아닌 사진 주소를 거부한다 — AUTH-06 (팀장 결정 4)", () => {
  it.each([
    ["다른 사람 폴더", photoUrl(U79.NEW2)],
    ["다른 버킷", `${PROJECT_URL}/storage/v1/object/public/avatars/${U79.NEW}/a.jpg`],
    [
      "공개 주소가 아님(sign)",
      `${PROJECT_URL}/storage/v1/object/sign/profile-images/${U79.NEW}/a.jpg`,
    ],
    ["외부 주소", "https://example.com/me.jpg"],
    ["외부 호스트에 같은 경로", publicUrl(`${U79.NEW}/a.jpg`, "https://example.com")],
    ["http", publicUrl(`${U79.NEW}/a.jpg`, "http://qa79testref.supabase.co")],
    ["본인 폴더에서 ..로 남의 폴더", photoUrl(U79.NEW, `../${U79.NEW2}/a.jpg`)],
    ["폴더 안 파일 이름 없음", publicUrl(`${U79.NEW}/`)],
    ["빈 문자열", ""],
    ["문자열이 아님", { url: photoUrl(U79.NEW) }],
  ])("AUTH-06 %s → 실패, 아무 행도 생기지 않는다", async (_name, url) => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, U79.NEW, student("고래고래", { profile_image_url: url }), [
        "invalid_profile_image",
        "invalid_request",
      ]);
      await expectRejected(ctx, U79.NEW, trainer({ profile_image_url: url }), [
        "invalid_profile_image",
        "invalid_request",
      ]);
    });
  });
});

// ===========================================================================
// 구현이 공유 규칙을 쓴다(정적 검사) · D1 배포 절차·비밀 값·로그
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

describe("#79 A1·A4 가입 함수는 packages/shared 규칙을 가져다 쓴다 — AUTH-04, AUTH-06", () => {
  it("AUTH-06 AUTH-04 complete-signup 폴더 코드가 normalizeNickname·normalizeBusinessInfo·SIGNUP_ROLES를 쓴다", () => {
    const files = functionCode();
    expect(files.length).toBeGreaterThan(0);
    const all = files.map((p) => readFileSync(p, "utf8")).join("\n");
    expect(all).toMatch(/\bnormalizeNickname\s*\(/);
    expect(all).toMatch(/\bnormalizeBusinessInfo\s*\(/);
    expect(all).toMatch(/\bSIGNUP_ROLES\b/);
  });
  it("AUTH-02 진입점(index.ts)은 core.ts의 completeSignup을 부르고 postgres.js(prepare: false)로 연결한다(#73과 같은 드라이버)", () => {
    const index = join(FUNCTION_DIR, "index.ts");
    expect(existsSync(index)).toBe(true);
    const src = readFileSync(index, "utf8");
    expect(src).toMatch(/\bcompleteSignup\s*\(/);
    expect(src).toMatch(/from\s+["']npm:postgres@/);
    expect(src).toMatch(/prepare:\s*false/);
  });
});

describe("#79 D1 가입 함수 배포 절차·비밀 값·로그 — CLAUDE.md 보안, AUTH-04, AUTH-06", () => {
  const readme = () => readFileSync(join(SUPABASE_DIR, "README.md"), "utf8");
  function deploySection(): string {
    const lines = readme().split("\n");
    const start = lines.findIndex((l) => /^#{2,4}\s/.test(l) && /함수/.test(l) && /배포/.test(l));
    if (start < 0) throw new Error("supabase/README.md에 '함수'와 '배포'가 든 제목이 없다 (D1)");
    const level = (lines[start]?.match(/^#+/)?.[0] ?? "##").length;
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => {
      const m = l.match(/^(#+)\s/);
      return m !== null && (m[1] as string).length <= level;
    });
    return rest.slice(0, end < 0 ? undefined : end).join("\n");
  }
  it("D1 README 함수 배포 절: complete-signup이 함수 목록에 있고, PM이 CLI로 대상 ref를 적어 배포한다", () => {
    const s = deploySection();
    expect(s).toMatch(/\|\s*`complete-signup`\s*\|/);
    expect(s).toMatch(
      /supabase(@[\d.]+)?\s+functions\s+deploy\s+complete-signup\b[^\n]*--project-ref\s+lzymeasuarakudsbsvpt/,
    );
    expect(s).toMatch(/PM/);
  });
  it("D1 complete-signup 폴더에 비밀 값(JWT·secret key·연결 문자열·.env 파일)이 없다", () => {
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
  it("D1 함수가 읽는 환경 변수는 Supabase가 주는 것(SUPABASE_ 로 시작)뿐이다", () => {
    const names = functionCode().flatMap((p) =>
      [...readFileSync(p, "utf8").matchAll(/Deno\.env\.get\(\s*["'`]([^"'`]+)["'`]\s*\)/g)].map(
        (m) => m[1] as string,
      ),
    );
    expect(functionCode().length).toBeGreaterThan(0);
    expect(names.filter((n) => !n.startsWith("SUPABASE_"))).toEqual([]);
  });
  it("D1 AUTH-06 AUTH-04 함수 로그(console.*)에 닉네임·사업자등록번호·요청 본문·사진 주소를 넣지 않는다", () => {
    const files = functionCode();
    expect(files.length).toBeGreaterThan(0);
    const bad = files.flatMap((p) => {
      const src = readFileSync(p, "utf8");
      // console.xxx( … ) 호출 전체(여러 줄 포함, 괄호 짝까지)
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
        .filter((c) =>
          /nickname|business_registration_no|registration|profile_image_url|\bbody\b|닉네임|사업자/.test(
            c,
          ),
        )
        .map((c) => `${relative(REPO_DIR, p)}: ${c.replace(/\s+/g, " ")}`);
    });
    expect(bad).toEqual([]);
  });
});
