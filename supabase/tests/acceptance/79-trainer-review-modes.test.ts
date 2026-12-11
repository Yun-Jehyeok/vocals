// 인수 테스트: 이슈 #79 — 완료 조건 D3(테스트 프로젝트 더미: 가입 중·pending 트레이너·rejected 트레이너)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #79 D3, 팀장 답(2026-12-10, D3 → A):
//   PM 카카오 계정 모드 2개를 더한다 — pending 트레이너 모드, rejected 트레이너 모드. 파일마다 적용·cleanup을 두고
//   #63 학생 모드·#71 트레이너 모드와 "한 번에 한 역할" 규칙을 맞춘다(다른 모드일 때 적용하면 멈춤).
//   "가입 중" 상태(auth 사용자만 있음)는 기존 cleanup 뒤 상태로 본다. 파일 이름·위치는 QA가 계약으로 정한다.
//
// 계약 (파일 이름·위치는 supabase/test-project/ 관례, #71 trainer-mode*.sql과 같은 꼴)
//   supabase/test-project/trainer-pending-mode.sql          pending 트레이너 모드 넣기
//   supabase/test-project/trainer-pending-mode-cleanup.sql  pending 트레이너 모드 지우기
//   supabase/test-project/trainer-rejected-mode.sql         rejected 트레이너 모드 넣기
//   supabase/test-project/trainer-rejected-mode-cleanup.sql rejected 트레이너 모드 지우기
//   - 네 파일 모두 첫 20줄에 "테스트 프로젝트 전용"·"운영 금지"가 있고, pending 두 파일은 "pending 트레이너 모드",
//     rejected 두 파일은 "rejected 트레이너 모드"가 있다(#63·#71 머리말과 같은 방식).
//   - 넣는 파일 = complete-signup이 트레이너 가입 때 만드는 것과 같은 모양(이슈 #79 A4):
//     users(trainer, active) + user_account_records(identity_key null) + trainer_profiles(is_pilot = false, listed = true,
//     approved_at null, link_slug 있음) + trainer_business_profiles(payout_* null). 상태만 pending / rejected로 다르다.
//     PM 개인정보 행(user_private_profiles)·가짜 학생·상품·수강은 넣지 않는다.
//   - PM 찾기는 #71과 같다: auth.identities에서 카카오 사용자가 정확히 1명이면 그 사람, 아니면 멈춘다.
//     README의 `set local` 한 줄(#63·#71과 같은 줄)로 파일 밖에서 넣을 수 있다. 카카오 프로필 값은 읽지 않는다.
//   - 한 번에 한 역할: PM에게 다른 모드의 users 행이 있으면 어느 넣는 파일이든 아무것도 바꾸지 않고 멈춘다
//     (#63 dummy-data.sql·#71 trainer-mode.sql도 pending·rejected 모드일 때 멈춘다). 같은 모드를 다시 넣으면 오류 없이 행이 늘지 않는다.
//   - 지우는 파일은 PM의 그 모드 행만 지운다(앱으로 가입한 다른 pending·rejected 트레이너는 남는다). PM auth 사용자·카카오 로그인은 남아
//     "가입 중"(users 행 없음 → C-04)으로 돌아간다. 다시 실행해도 오류가 없다.
//   - 각 파일은 한 번에 적용된다(중간에 실패하면 아무것도 남지 않는다). 로컬 준비·CI는 이 파일들을 부르지 않는다.
// 로컬 적용 순서: shim → 마이그레이션 전체(seed 없이) → 가짜 카카오 identity → 더미 파일 (#71 D7과 같다)
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import * as shared from "@vocals/shared";
import { describe, expect, it } from "vitest";
import { SUPABASE_DIR, anon, applyAll, asUser, queryAs } from "../helpers/db.ts";

const REPO_DIR = join(SUPABASE_DIR, "..");
const TP_DIR = join(SUPABASE_DIR, "test-project");
const README = join(SUPABASE_DIR, "README.md");
const HEADER = ["테스트 프로젝트 전용", "운영 금지"];

type Mode = "pending" | "rejected";
const MODES: Mode[] = ["pending", "rejected"];
const FILES = {
  pending: {
    apply: "trainer-pending-mode.sql",
    cleanup: "trainer-pending-mode-cleanup.sql",
    marker: "pending 트레이너 모드",
  },
  rejected: {
    apply: "trainer-rejected-mode.sql",
    cleanup: "trainer-rejected-mode-cleanup.sql",
    marker: "rejected 트레이너 모드",
  },
} as const;
/** 기존 모드 파일(#63 학생 모드, #71 트레이너 모드) */
const OLD = {
  student: "dummy-data.sql",
  studentCleanup: "dummy-data-cleanup.sql",
  trainer: "trainer-mode.sql",
  trainerCleanup: "trainer-mode-cleanup.sql",
} as const;

/** 가짜 PM(카카오 identity) — 실제 사람 값이 아니다 */
const PM = {
  id: "00000000-0000-4000-8079-00000000d001",
  email: "qa79-pm-kakao@example.test",
  name: "큐에이칠구실명",
  phone: "01079790079",
  kakaoSub: "7900000079",
} as const;
/** 앱으로 가입한 다른 카카오 트레이너(지우는 파일이 건드리면 안 된다) */
const OTHER_KAKAO = {
  id: "00000000-0000-4000-8079-00000000d002",
  email: "qa79-other-kakao@example.test",
  name: "큐에이칠구다른사람",
  phone: "01079790080",
  kakaoSub: "7900000080",
} as const;
type Kakao = typeof PM | typeof OTHER_KAKAO;
const BYSTANDER = { id: "00000000-0000-4000-8079-00000000d009", nickname: "큐에이칠구기존사용자" };

// ---------------------------------------------------------------------------
// 파일
// ---------------------------------------------------------------------------

function read(name: string): string {
  const path = join(TP_DIR, name);
  if (!existsSync(path))
    throw new Error(`${relative(REPO_DIR, path)}이(가) 없다 (이슈 #79 D3 계약 파일 이름)`);
  return readFileSync(path, "utf8");
}
const head = (sql: string) => sql.split("\n").slice(0, 20).join("\n");
const readme = () => readFileSync(README, "utf8");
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

async function freshDb(kakaoUsers: Kakao[]): Promise<PGlite> {
  const db = new PGlite();
  await applyAll(db, { seed: false });
  await db.exec(`
    insert into auth.users (id, email) values ('${BYSTANDER.id}', 'qa79-bystander@example.test');
    insert into public.users (id, role, nickname) values ('${BYSTANDER.id}', 'student', '${BYSTANDER.nickname}');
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
/** 앱으로 가입한 트레이너(complete-signup이 만드는 모양) */
async function signedUpTrainer(db: PGlite, k: Kakao, status: Mode): Promise<void> {
  await db.exec(`
    insert into public.users (id, role, nickname) values ('${k.id}', 'trainer', '큐에이칠구앱가입');
    insert into public.user_account_records (user_id) values ('${k.id}');
    insert into public.trainer_profiles (user_id, approval_status) values ('${k.id}', '${status}');
    insert into public.trainer_business_profiles (trainer_id, business_type) values ('${k.id}', 'individual');
  `);
}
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
/** README의 `set local` 한 줄을 앞에 붙여 한 트랜잭션으로 적용(README psql 방식과 같다) */
async function applyWithOverride(db: PGlite, sql: string, userId: string): Promise<void> {
  await applySql(db, `begin;\n${overrideLine(userId)}\n${sql}\ncommit;`);
}
async function errorOf(fn: () => Promise<unknown>): Promise<Error | null> {
  try {
    await fn();
    return null;
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}
async function count(db: PGlite, sql: string, params: unknown[] = []): Promise<number> {
  const r = await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params);
  return Number(r.rows[0]?.n ?? 0);
}
async function one<T>(db: PGlite, sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await db.query<T>(sql, params)).rows[0];
}

const FOOTPRINT_TABLES = [
  "users",
  "user_account_records",
  "user_private_profiles",
  "trainer_profiles",
  "trainer_business_profiles",
  "trainer_genres",
  "lesson_products",
  "enrollments",
  "tickets",
  "group_classes",
  "lesson_sessions",
  "session_attendees",
  "homeworks",
  "submissions",
  "videos",
] as const;
/** 테이블별 행 수(기존 사용자 제외) */
async function footprint(db: PGlite): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of FOOTPRINT_TABLES) {
    out[t] =
      t === "users"
        ? await count(db, `select 1 from public.users where id <> $1`, [BYSTANDER.id])
        : await count(db, `select 1 from public.${t}`);
  }
  out["auth.users"] = await count(db, `select 1 from auth.users`);
  return out;
}

type PmState = {
  role: string;
  status: string;
  approval_status: string | null;
} | null;
async function pmState(db: PGlite, id: string = PM.id): Promise<PmState> {
  const r = await one<{ role: string; status: string; approval_status: string | null }>(
    db,
    `select u.role::text, u.status::text, tp.approval_status::text
       from public.users u left join public.trainer_profiles tp on tp.user_id = u.id
      where u.id = $1`,
    [id],
  );
  return r ?? null;
}
/** PM 행으로 공유 규칙 landingScreen(이슈 #79 B3)을 부른다 */
async function landingOf(db: PGlite, id: string = PM.id): Promise<string> {
  const fn = (shared as unknown as Record<string, unknown>).landingScreen;
  if (typeof fn !== "function") throw new Error("@vocals/shared에 landingScreen이 없다");
  const s = await pmState(db, id);
  return (fn as (i: unknown) => string)({
    hasSession: true,
    user: s ? { role: s.role, status: s.status } : null,
    enrollmentCount: 0,
    trainerApproval: s?.approval_status ?? null,
  });
}
/** "가입 중": auth 사용자·카카오 identity는 있고 public 행은 없다 */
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

// ===========================================================================
// 정적 검사
// ===========================================================================

describe("#79 D3 pending·rejected 트레이너 모드 파일 (계약)", () => {
  for (const mode of MODES) {
    const f = FILES[mode];
    it(`D3 ${f.apply}·${f.cleanup}가 supabase/test-project/에 있고 첫 20줄에 테스트 프로젝트 전용·운영 금지·${f.marker}가 있다`, () => {
      for (const name of [f.apply, f.cleanup]) {
        const h = head(read(name));
        for (const word of [...HEADER, f.marker])
          expect(h.includes(word), `${name}: ${word}`).toBe(true);
      }
    });
    it(`D3 ${f.apply}는 insert into가 있고 ${f.cleanup}는 없다`, () => {
      expect(/\binsert\s+into\b/i.test(read(f.apply))).toBe(true);
      expect(/\binsert\s+into\b/i.test(read(f.cleanup))).toBe(false);
    });
    it(`D3 AUTH-02 ${f.apply}는 identity_data·raw_user_meta_data를 읽지 않고 auth.identities에서 카카오로 찾는다`, () => {
      const sql = read(f.apply);
      expect(/identity_data/i.test(sql)).toBe(false);
      expect(/raw_user_meta_data/i.test(sql)).toBe(false);
      expect(/auth\.identities/i.test(sql)).toBe(true);
      expect(/provider\s*=\s*'kakao'/i.test(sql)).toBe(true);
    });
  }

  it("D3 README가 네 파일을 이름으로 적고, 모드를 바꾸는 순서에 기존 두 모드 파일과 함께 나온다", () => {
    const text = readme();
    for (const mode of MODES) {
      expect(text.includes(FILES[mode].apply), FILES[mode].apply).toBe(true);
      expect(text.includes(FILES[mode].cleanup), FILES[mode].cleanup).toBe(true);
    }
    for (const name of Object.values(OLD)) expect(text.includes(name), name).toBe(true);
  });

  it("D3 로컬 DB 준비·config.toml·package.json·CI가 네 파일을 부르지 않는다", () => {
    const names = MODES.flatMap((m) => [FILES[m].apply, FILES[m].cleanup]);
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
    for (const place of places) {
      const text = readFileSync(place, "utf8");
      for (const name of names)
        expect(text.includes(name), `${relative(REPO_DIR, place)}에 ${name}`).toBe(false);
    }
  });
});

// ===========================================================================
// 넣기: 카카오 identity 1개
// ===========================================================================

for (const mode of MODES) {
  const f = FILES[mode];

  describe(`#79 D3 ${f.marker} 넣기 (카카오 identity 1개)`, () => {
    it(`D3 AUTH-04 AUTH-05 오류 없이 적용되고 PM이 트레이너 가입 직후 모양(${mode})이 된다`, async () => {
      const db = await freshDb([PM]);
      try {
        expect((await errorOf(() => applySql(db, read(f.apply))))?.message ?? null).toBeNull();
        const u = await one<{ role: string; status: string; nickname: string }>(
          db,
          `select role::text, status::text, nickname from public.users where id = $1`,
          [PM.id],
        );
        expect(u?.role).toBe("trainer");
        expect(u?.status).toBe("active");
        expect(u?.nickname).toBeTruthy();
        const rec = await one<{ identity_key: string | null; withdrawn_at: Date | null }>(
          db,
          `select identity_key, withdrawn_at from public.user_account_records where user_id = $1`,
          [PM.id],
        );
        expect(rec, "user_account_records 행").toBeDefined();
        expect(rec?.identity_key).toBeNull();
        expect(rec?.withdrawn_at).toBeNull();
        const tp = await one<{
          approval_status: string;
          is_pilot: boolean;
          listed: boolean;
          approved_at: Date | null;
          link_slug: string;
        }>(
          db,
          `select approval_status::text, is_pilot, listed, approved_at, link_slug
             from public.trainer_profiles where user_id = $1`,
          [PM.id],
        );
        expect(tp?.approval_status).toBe(mode);
        expect(tp?.is_pilot).toBe(false);
        expect(tp?.listed).toBe(true);
        expect(tp?.approved_at).toBeNull();
        expect(tp?.link_slug).toBeTruthy();
        const bp = await one<{
          business_type: string;
          business_registration_no: string | null;
          payout_seller_id: string | null;
          payout_account_masked: string | null;
        }>(
          db,
          `select business_type::text, business_registration_no, payout_seller_id, payout_account_masked
             from public.trainer_business_profiles where trainer_id = $1`,
          [PM.id],
        );
        expect(bp, "trainer_business_profiles 행").toBeDefined();
        expect(bp?.payout_seller_id).toBeNull();
        expect(bp?.payout_account_masked).toBeNull();
        if (bp?.business_type === "individual") expect(bp.business_registration_no).toBeNull();
        else expect(bp?.business_registration_no ?? "").toMatch(/^\d{10}$/);
      } finally {
        await db.close();
      }
    }, 120_000);

    it(`D3 AUTH-03 PM 개인정보 행·카카오 프로필 값과 가짜 학생·상품·수강 행은 넣지 않는다`, async () => {
      const db = await freshDb([PM]);
      try {
        await applySql(db, read(f.apply));
        const fp = await footprint(db);
        expect(fp).toEqual({
          ...Object.fromEntries(FOOTPRINT_TABLES.map((t) => [t, 0])),
          users: 1,
          user_account_records: 1,
          trainer_profiles: 1,
          trainer_business_profiles: 1,
          "auth.users": 2,
        });
        const dump = JSON.stringify([
          (await db.query(`select * from public.users`)).rows,
          (await db.query(`select * from public.trainer_profiles`)).rows,
          (await db.query(`select * from public.trainer_business_profiles`)).rows,
        ]);
        for (const value of [PM.name, PM.phone, PM.email, PM.kakaoSub])
          expect(dump.includes(value), value).toBe(false);
      } finally {
        await db.close();
      }
    }, 120_000);

    it(`D3 AUTH-05 B3 로그인 뒤 갈 화면은 ${mode === "pending" ? "T-02" : "T-02-rejected"}이고, 프로필은 anon·다른 사용자에게 보이지 않는다`, async () => {
      const db = await freshDb([PM]);
      try {
        await applySql(db, read(f.apply));
        expect(await landingOf(db)).toBe(mode === "pending" ? "T-02" : "T-02-rejected");
        const sql = `select 1 from public.trainer_profiles where user_id = $1`;
        expect((await queryAs(db, anon, sql, [PM.id])).rows).toHaveLength(0);
        expect((await queryAs(db, asUser(BYSTANDER.id), sql, [PM.id])).rows).toHaveLength(0);
        expect((await queryAs(db, asUser(PM.id), sql, [PM.id])).rows).toHaveLength(1);
      } finally {
        await db.close();
      }
    }, 120_000);

    it(`D3 같은 모드를 다시 넣어도 오류가 없고 행이 늘지 않는다`, async () => {
      const db = await freshDb([PM]);
      try {
        await applySql(db, read(f.apply));
        const before = await footprint(db);
        expect((await errorOf(() => applySql(db, read(f.apply))))?.message ?? null).toBeNull();
        expect(await footprint(db)).toEqual(before);
        expect((await pmState(db))?.approval_status).toBe(mode);
      } finally {
        await db.close();
      }
    }, 120_000);

    it(`D3 trainer_business_profiles insert가 실패하도록 만든 DB에 적용하면 오류가 나고 아무 행도 남지 않는다`, async () => {
      const db = await freshDb([PM]);
      try {
        const before = await footprint(db);
        await db.exec(`
          create function public.qa79_fail() returns trigger language plpgsql as $$
          begin raise exception 'qa79 강제 실패'; end $$;
          create trigger qa79_fail before insert on public.trainer_business_profiles
            for each row execute function public.qa79_fail();
        `);
        const error = await errorOf(() => applySql(db, read(f.apply)));
        expect(error?.message ?? "").toContain("qa79 강제 실패");
        expect(await footprint(db)).toEqual(before);
      } finally {
        await db.close();
      }
    }, 120_000);
  });

  // =========================================================================
  // PM 찾기: 카카오 identity 2개
  // =========================================================================

  describe(`#79 D3 ${f.marker} PM 찾기 (카카오 identity 2개)`, () => {
    it(`D3 AUTH-02 카카오 사용자가 2명이고 set local 줄이 없으면 아무것도 넣지 않고 멈춘다`, async () => {
      const sql = read(f.apply);
      const db = await freshDb([PM, OTHER_KAKAO]);
      try {
        const before = await footprint(db);
        expect(await errorOf(() => applySql(db, sql))).not.toBeNull();
        expect(await footprint(db)).toEqual(before);
      } finally {
        await db.close();
      }
    }, 120_000);

    it(`D3 AUTH-02 README의 set local 한 줄로 고른 사람에게만 넣는다`, async () => {
      const db = await freshDb([PM, OTHER_KAKAO]);
      try {
        expect(
          (await errorOf(() => applyWithOverride(db, read(f.apply), PM.id)))?.message ?? null,
        ).toBeNull();
        expect((await pmState(db))?.approval_status).toBe(mode);
        expect(await pmState(db, OTHER_KAKAO.id)).toBeNull();
      } finally {
        await db.close();
      }
    }, 120_000);
  });

  // =========================================================================
  // 지우기
  // =========================================================================

  describe(`#79 D3 ${f.marker} 지우기 → 가입 중`, () => {
    it(`D3 AUTH-02 cleanup 뒤 PM은 가입 중(auth·카카오만 있음, C-04)이고 기존 사용자는 남으며 다시 실행해도 오류가 없다`, async () => {
      const db = await freshDb([PM]);
      try {
        await applySql(db, read(f.apply));
        expect((await errorOf(() => applySql(db, read(f.cleanup))))?.message ?? null).toBeNull();
        await expectSigningUp(db);
        expect(await count(db, `select 1 from public.users where id = $1`, [BYSTANDER.id])).toBe(1);
        expect((await errorOf(() => applySql(db, read(f.cleanup))))?.message ?? null).toBeNull();
      } finally {
        await db.close();
      }
    }, 120_000);

    it(`D3 TRN-01 PM이 T-03에서 프로필·장르·사진을 고친 뒤에도 cleanup이 오류 없이 지운다`, async () => {
      const db = await freshDb([PM]);
      try {
        await applySql(db, read(f.apply));
        await db.exec(`
          insert into public.genres (name) values ('큐에이칠구장르') on conflict (name) do nothing;
          update public.trainer_profiles set bio = 'qa79 소개', display_name = 'qa79 표시 이름'
           where user_id = '${PM.id}';
          insert into public.trainer_genres (trainer_id, genre_id)
            select '${PM.id}', id from public.genres where name = '큐에이칠구장르';
          update public.users set profile_image_url = 'https://qa79testref.supabase.co/storage/v1/object/public/profile-images/${PM.id}/a.jpg'
           where id = '${PM.id}';
        `);
        expect((await errorOf(() => applySql(db, read(f.cleanup))))?.message ?? null).toBeNull();
        await expectSigningUp(db);
        expect(
          await count(db, `select 1 from public.trainer_genres where trainer_id = $1`, [PM.id]),
        ).toBe(0);
      } finally {
        await db.close();
      }
    }, 120_000);

    it(`D3 cleanup은 앱으로 가입한 다른 카카오 ${mode} 트레이너의 행을 지우지 않는다`, async () => {
      const db = await freshDb([PM, OTHER_KAKAO]);
      try {
        await signedUpTrainer(db, OTHER_KAKAO, mode);
        await applyWithOverride(db, read(f.apply), PM.id);
        expect((await errorOf(() => applySql(db, read(f.cleanup))))?.message ?? null).toBeNull();
        await expectSigningUp(db);
        expect((await pmState(db, OTHER_KAKAO.id))?.approval_status).toBe(mode);
        expect(
          await count(db, `select 1 from public.user_account_records where user_id = $1`, [
            OTHER_KAKAO.id,
          ]),
        ).toBe(1);
        expect(
          await count(db, `select 1 from public.trainer_business_profiles where trainer_id = $1`, [
            OTHER_KAKAO.id,
          ]),
        ).toBe(1);
      } finally {
        await db.close();
      }
    }, 120_000);

    it(`D3 PM이 넣지 않은 상태(가입 중)에서 cleanup을 실행해도 오류 없이 아무것도 지우지 않는다`, async () => {
      const db = await freshDb([PM, OTHER_KAKAO]);
      try {
        await signedUpTrainer(db, OTHER_KAKAO, mode);
        const before = await footprint(db);
        expect((await errorOf(() => applySql(db, read(f.cleanup))))?.message ?? null).toBeNull();
        expect(await footprint(db)).toEqual(before);
      } finally {
        await db.close();
      }
    }, 120_000);
  });
}

// ===========================================================================
// 가입 중 = 기존 cleanup 뒤 상태
// ===========================================================================

describe("#79 D3 가입 중 계정 = 기존 모드 cleanup 뒤 상태", () => {
  it("D3 AUTH-02 #63 학생 모드 cleanup 뒤 PM은 가입 중(C-04)이다", async () => {
    const db = await freshDb([PM]);
    try {
      expect((await errorOf(() => applySql(db, read(OLD.student))))?.message ?? null).toBeNull();
      expect(
        (await errorOf(() => applySql(db, read(OLD.studentCleanup))))?.message ?? null,
      ).toBeNull();
      await expectSigningUp(db);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("D3 AUTH-02 #71 트레이너 모드 cleanup 뒤 PM은 가입 중(C-04)이다", async () => {
    const db = await freshDb([PM]);
    try {
      expect((await errorOf(() => applySql(db, read(OLD.trainer))))?.message ?? null).toBeNull();
      expect(
        (await errorOf(() => applySql(db, read(OLD.trainerCleanup))))?.message ?? null,
      ).toBeNull();
      await expectSigningUp(db);
    } finally {
      await db.close();
    }
  }, 120_000);
});

// ===========================================================================
// 한 번에 한 역할
// ===========================================================================

type AnyMode = "student" | "trainer" | Mode;
const APPLY: Record<AnyMode, string> = {
  student: OLD.student,
  trainer: OLD.trainer,
  pending: FILES.pending.apply,
  rejected: FILES.rejected.apply,
};
const PAIRS: [AnyMode, AnyMode][] = [];
for (const current of ["student", "trainer", "pending", "rejected"] as AnyMode[])
  for (const next of ["student", "trainer", "pending", "rejected"] as AnyMode[])
    if (current !== next && (MODES.includes(current as Mode) || MODES.includes(next as Mode)))
      PAIRS.push([current, next]);

describe("#79 D3 한 번에 한 역할: 다른 모드일 때 넣으면 멈춘다", () => {
  for (const [current, next] of PAIRS) {
    it(`D3 AUTH-02 PM이 ${current} 모드일 때 ${APPLY[next]}를 적용하면 오류로 멈추고 아무것도 바뀌지 않는다`, async () => {
      const currentSql = read(APPLY[current]);
      const nextSql = read(APPLY[next]);
      const db = await freshDb([PM]);
      try {
        expect((await errorOf(() => applySql(db, currentSql)))?.message ?? null).toBeNull();
        const before = await footprint(db);
        const state = await pmState(db);
        expect(await errorOf(() => applySql(db, nextSql))).not.toBeNull();
        expect(await footprint(db)).toEqual(before);
        expect(await pmState(db)).toEqual(state);
      } finally {
        await db.close();
      }
    }, 120_000);
  }

  it("D3 AUTH-02 pending → cleanup → rejected → cleanup → 트레이너(#71) → cleanup → 학생(#63) → cleanup → pending이 모두 오류 없이 이어진다", async () => {
    const db = await freshDb([PM]);
    try {
      const steps: [string, string, string | null][] = [
        [FILES.pending.apply, "T-02", "pending"],
        [FILES.pending.cleanup, "C-04", null],
        [FILES.rejected.apply, "T-02-rejected", "rejected"],
        [FILES.rejected.cleanup, "C-04", null],
        [OLD.trainer, "T-06", "approved"],
        [OLD.trainerCleanup, "C-04", null],
        [OLD.student, "S-04|S-05", null],
        [OLD.studentCleanup, "C-04", null],
        [FILES.pending.apply, "T-02", "pending"],
      ];
      for (const [name, landing, approval] of steps) {
        expect((await errorOf(() => applySql(db, read(name))))?.message ?? null, name).toBeNull();
        expect(landing.split("|"), name).toContain(await landingOf(db));
        expect((await pmState(db))?.approval_status ?? null, name).toBe(approval);
      }
    } finally {
      await db.close();
    }
  }, 240_000);
});
