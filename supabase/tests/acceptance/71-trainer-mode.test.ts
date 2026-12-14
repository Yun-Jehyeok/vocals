// 인수 테스트: 이슈 #71 — 완료 조건 D1~D7(테스트 프로젝트 "트레이너 모드" 더미 데이터, 팀장 결정 A 2026-12-08)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 로컬에서 확인할 수 있는 범위만 본다(정적 검사 + 로컬 적용). 원격 적용·실기기는 판정 때 PM 확인 항목으로 남긴다.
//
// 파일 찾기 (이름은 개발이 정한다)
//   트레이너 모드 파일 = supabase/ 아래 .sql 중 migrations/·seed.sql·tests/ 밖에 있고, 첫 20줄에
//     "테스트 프로젝트 전용"·"운영 금지"·"트레이너 모드"가 모두 있는 파일. `insert into`가 있는 것이 적용 파일,
//     없는 것이 cleanup 파일이고 각각 정확히 1개다(D1).
//   학생 모드(#63) 파일 = 같은 머리말에 "트레이너 모드"가 없는 파일(#63 인수 테스트와 같은 규칙).
//   PM id를 파일 밖에서 넣는 한 줄 = supabase/README.md 코드 블록의 `set local <이름> = '<값>'`(#63과 같은 줄, D3).
// 로컬 적용 순서(D7): shim → 마이그레이션 전체(seed 없이) → 가짜 카카오 identity → 더미 파일
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUPABASE_DIR, applyAll } from "../helpers/db.ts";

const REPO_DIR = join(SUPABASE_DIR, "..");
const README = join(SUPABASE_DIR, "README.md");
const HEADER = ["테스트 프로젝트 전용", "운영 금지"];
const TRAINER_MODE = "트레이너 모드";
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** #63 더미 행 id 접두사 */
const PREFIX_63 = "00000000-0000-4063-a";

/** 가짜 PM(카카오 identity) — 실제 사람 값이 아니다 */
const PM = {
  id: "00000000-0000-4000-8071-00000000d001",
  email: "qa71-pm-kakao@example.test",
  name: "큐에이칠일실명",
  phone: "01071710071",
  kakaoSub: "7100000071",
} as const;
const OTHER_KAKAO = {
  id: "00000000-0000-4000-8071-00000000d002",
  email: "qa71-other-kakao@example.test",
  name: "큐에이칠일다른사람",
  phone: "01071710072",
  kakaoSub: "7100000072",
} as const;
type Kakao = typeof PM | typeof OTHER_KAKAO;
const BYSTANDER = { id: "00000000-0000-4000-8071-00000000d009", nickname: "큐에이칠일기존사용자" };

// ---------------------------------------------------------------------------
// 파일 찾기
// ---------------------------------------------------------------------------

const SKIP = new Set(["node_modules", ".pglite", ".temp", "migrations", "tests"]);
function sqlFiles(dir = SUPABASE_DIR): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sqlFiles(path));
    else if (name.endsWith(".sql") && path !== join(SUPABASE_DIR, "seed.sql")) out.push(path);
  }
  return out;
}
const head = (sql: string) => sql.split("\n").slice(0, 20).join("\n");
const hasInsert = (sql: string) => /\binsert\s+into\b/i.test(sql);
type SqlFile = { path: string; sql: string };
/** #79 D3 pending·rejected 트레이너 모드 파일(머리말에 "트레이너 모드"가 있지만 이 이슈의 파일이 아니다), #122 승인 파일, #124 파일럿 지정 파일 */
const D3_79 = new Set([
  "trainer-pending-mode.sql",
  "trainer-pending-mode-cleanup.sql",
  "trainer-rejected-mode.sql",
  "trainer-rejected-mode-cleanup.sql",
  // #122 앱 가입 트레이너 승인 파일(머리말이 같고 insert가 없다, 이 이슈의 파일이 아니다)
  "app-signup-trainer-approve.sql",
  // #124 테스트 프로젝트 파일럿 지정(머리말이 같을 수 있고 insert가 없다, 이 이슈의 파일이 아니다)
  "trainer-pilot-on.sql",
]);
function headerFiles(): SqlFile[] {
  return sqlFiles()
    .filter((path) => !D3_79.has(path.split("/").pop() as string))
    .map((path) => ({ path, sql: readFileSync(path, "utf8") }))
    .filter((f) => HEADER.every((h) => head(f.sql).includes(h)));
}
function exactlyOne(files: SqlFile[], what: string): SqlFile {
  if (files.length !== 1) {
    throw new Error(
      `${what}이(가) 정확히 1개여야 한다: ${files.length}개 ${files.map((f) => relative(REPO_DIR, f.path)).join(", ")}`,
    );
  }
  return files[0] as SqlFile;
}
const trainerApply = () =>
  exactlyOne(
    headerFiles().filter((f) => head(f.sql).includes(TRAINER_MODE) && hasInsert(f.sql)),
    "트레이너 모드 적용 파일",
  );
const trainerCleanup = () =>
  exactlyOne(
    headerFiles().filter((f) => head(f.sql).includes(TRAINER_MODE) && !hasInsert(f.sql)),
    "트레이너 모드 cleanup 파일",
  );
const studentApply = () =>
  exactlyOne(
    headerFiles().filter((f) => !head(f.sql).includes(TRAINER_MODE) && hasInsert(f.sql)),
    "#63 학생 모드 더미 파일",
  );
const studentCleanup = () =>
  exactlyOne(
    headerFiles().filter((f) => !head(f.sql).includes(TRAINER_MODE) && !hasInsert(f.sql)),
    "#63 학생 모드 cleanup 파일",
  );

function readme(): string {
  return readFileSync(README, "utf8");
}
function overrideLine(userId: string): string {
  for (const m of readme().matchAll(/```\w*\n([\s\S]*?)```/g)) {
    for (const line of (m[1] ?? "").split("\n")) {
      const setLocal = line.match(/^\s*set\s+local\s+([\w.]+)\s*(=|to)\s*'[^']*'\s*;?\s*$/i);
      if (setLocal) return `set local ${setLocal[1]} = '${userId}';`;
    }
  }
  throw new Error(
    "supabase/README.md 코드 블록에 PM id를 넣는 `set local <이름> = '<값>'` 줄이 없다 (D3)",
  );
}

// ---------------------------------------------------------------------------
// 로컬 DB
// ---------------------------------------------------------------------------

async function freshDb(kakaoUsers: Kakao[]): Promise<PGlite> {
  const db = new PGlite();
  await applyAll(db, { seed: false });
  await db.exec(`
    insert into auth.users (id, email) values ('${BYSTANDER.id}', 'qa71-bystander@example.test');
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
/** 더미가 넣는 것으로 보는 행 수(기존 사용자 제외) */
async function footprint(db: PGlite) {
  const tables = [
    "trainer_profiles",
    "enrollments",
    "tickets",
    "group_classes",
    "lesson_sessions",
    "session_attendees",
    "homeworks",
    "homework_targets",
    "submissions",
    "videos",
    "user_private_profiles",
  ];
  const out: Record<string, number> = {
    users: await count(db, `select 1 from public.users where id <> $1`, [BYSTANDER.id]),
  };
  for (const t of tables) out[t] = await count(db, `select 1 from public.${t}`);
  return out;
}
async function isEmpty(db: PGlite) {
  return Object.values(await footprint(db)).every((n) => n === 0);
}

/** 지금 서울 시각(시) */
function seoulHourNow(): number {
  return Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Seoul",
      hour: "numeric",
      hourCycle: "h23",
    }).format(new Date()),
  );
}

// PM 트레이너의 회차·참여 행
const PM_SESSIONS = `
  select s.id, s.status, s.starts_at, s.ends_at, s.group_class_id,
         (s.starts_at at time zone 'Asia/Seoul')::date = (now() at time zone 'Asia/Seoul')::date as is_today,
         (s.starts_at at time zone 'Asia/Seoul')::date < (now() at time zone 'Asia/Seoul')::date as before_today,
         coalesce(array_agg(a.attendance::text) filter (where a.id is not null), '{}') as attendances
    from public.lesson_sessions s
    left join public.session_attendees a on a.session_id = s.id
   where s.trainer_id = $1
   group by s.id`;
type SessionRow = {
  id: string;
  status: string;
  starts_at: Date;
  ends_at: Date;
  group_class_id: string | null;
  is_today: boolean;
  before_today: boolean;
  attendances: string[];
};

// ===========================================================================
// D1 정적 검사
// ===========================================================================

describe("#71 D1 트레이너 모드 전용 파일 두 개", () => {
  it("D1 머리말(테스트 프로젝트 전용·운영 금지·트레이너 모드)이 있는 적용 파일과 cleanup 파일이 하나씩이고 migrations/·seed.sql이 아니다", () => {
    for (const f of [trainerApply(), trainerCleanup()]) {
      const rel = relative(REPO_DIR, f.path);
      expect(rel.startsWith("supabase/migrations/")).toBe(false);
      expect(rel).not.toBe("supabase/seed.sql");
    }
  });
  it("D1 #63 학생 모드 파일(적용·cleanup)은 그대로 하나씩 찾힌다(두 모드가 섞이지 않는다)", () => {
    expect(studentApply().path).not.toBe(trainerApply().path);
    expect(studentCleanup().path).not.toBe(trainerCleanup().path);
  });
  it("D1 트레이너 모드 파일은 #63 더미 id 접두사(00000000-0000-4063-a)를 쓰지 않는다", () => {
    expect(trainerApply().sql.includes(PREFIX_63)).toBe(false);
  });
  it("D1 로컬 DB 준비·config.toml·package.json·CI가 트레이너 모드 파일을 부르지 않는다", () => {
    const names = [trainerApply(), trainerCleanup()].map((f) => f.path.split("/").pop() as string);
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
      const text = readFileSync(place, "utf8");
      for (const name of names)
        expect(text.includes(name), `${relative(REPO_DIR, place)}에 ${name}`).toBe(false);
    }
  });
  it("D3 트레이너 모드 파일은 identity_data·raw_user_meta_data를 읽지 않고 auth.identities에서 카카오로 찾는다", () => {
    const { sql } = trainerApply();
    expect(/identity_data/i.test(sql)).toBe(false);
    expect(/raw_user_meta_data/i.test(sql)).toBe(false);
    expect(/auth\.identities/i.test(sql)).toBe(true);
    expect(/provider\s*=\s*'kakao'/i.test(sql)).toBe(true);
  });
});

describe("#71 D2 README에 모드를 바꾸는 순서가 있다", () => {
  it("AUTH-02 README가 트레이너 모드 두 파일과 #63 두 파일을 모두 이름으로 적는다(학생 → 트레이너, 트레이너 → 학생 순서)", () => {
    const text = readme();
    for (const f of [trainerApply(), trainerCleanup(), studentApply(), studentCleanup()]) {
      const name = f.path.split("/").pop() as string;
      expect(text.includes(name), name).toBe(true);
    }
  });
});

// ===========================================================================
// D7: 로컬 적용(카카오 identity 1개) — D3·D4·D5 내용 확인
// ===========================================================================

describe("#71 D7 로컬 적용: shim → 마이그레이션 → 카카오 identity 1개 → 트레이너 모드", () => {
  let db: PGlite;
  let applyError: Error | null = null;

  beforeAll(async () => {
    const sql = trainerApply().sql;
    db = await freshDb([PM]);
    applyError = await errorOf(() => applySql(db, sql));
  }, 120_000);
  afterAll(async () => {
    await db?.close();
  });

  it("D7 오류 없이 적용된다", () => {
    expect(applyError?.message ?? null).toBeNull();
  });

  // ---- D1 ----
  it("D1 넣은 행의 id가 #63 더미 접두사와 겹치지 않는다", async () => {
    const tables = (
      await db.query<{ table_name: string; column_name: string }>(
        `select table_name, column_name from information_schema.columns
          where table_schema = 'public' and column_name in ('id', 'user_id') and data_type = 'uuid'`,
      )
    ).rows;
    for (const { table_name, column_name } of tables) {
      expect(
        await count(db, `select 1 from public.${table_name} where ${column_name}::text like $1`, [
          `${PREFIX_63}%`,
        ]),
        table_name,
      ).toBe(0);
    }
  });

  // ---- D3 ----
  it("D3 AUTH-02 PM은 role = trainer users 행, 트레이너 프로필은 approved·listed = false", async () => {
    const u = await one<{ role: string; status: string; nickname: string }>(
      db,
      `select role, status, nickname from public.users where id = $1`,
      [PM.id],
    );
    expect(u?.role).toBe("trainer");
    expect(u?.status).toBe("active");
    const tp = await one<{ approval_status: string; listed: boolean; display_name: string | null }>(
      db,
      `select approval_status, listed, display_name from public.trainer_profiles where user_id = $1`,
      [PM.id],
    );
    expect(tp?.approval_status).toBe("approved");
    expect(tp?.listed).toBe(false);
    expect(tp?.display_name).toBeTruthy();
    expect(tp?.display_name).not.toContain(PM.name);
  });
  it("D3 AUTH-09 PM의 user_private_profiles·user_account_records·trainer_business_profiles를 만들지 않는다", async () => {
    for (const t of ["user_private_profiles", "user_account_records"]) {
      expect(await count(db, `select 1 from public.${t} where user_id = $1`, [PM.id]), t).toBe(0);
    }
    expect(
      await count(db, `select 1 from public.trainer_business_profiles where trainer_id = $1`, [
        PM.id,
      ]),
    ).toBe(0);
  });
  it("D3 카카오 프로필 값(이름·이메일·전화·카카오 id)이 public 스키마 어디에도 복사되지 않는다", async () => {
    const tables = (
      await db.query<{ table_name: string }>(
        `select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`,
      )
    ).rows;
    for (const { table_name } of tables) {
      const text = JSON.stringify((await db.query(`select * from public.${table_name}`)).rows);
      for (const v of [PM.name, PM.email, PM.phone, PM.kakaoSub])
        expect(text.includes(v), `${table_name}에 ${v}`).toBe(false);
    }
  });

  // ---- D4 ----
  it("D4 PM의 가짜 학생 4명 이상: 1:1 active, 그룹 반 3명, waiting_schedule 1명", async () => {
    const students = await count(
      db,
      `select distinct student_id from public.enrollments where trainer_id = $1`,
      [PM.id],
    );
    expect(students).toBeGreaterThanOrEqual(4);
    const q = (where: string) =>
      count(
        db,
        `select distinct e.student_id from public.tickets t join public.enrollments e on e.id = t.enrollment_id
          where e.trainer_id = $1 and ${where}`,
        [PM.id],
      );
    expect(
      await q(`t.lesson_type = 'private' and t.status = 'active'`),
      "1:1 active",
    ).toBeGreaterThanOrEqual(1);
    expect(await q(`t.status = 'waiting_schedule'`), "waiting_schedule").toBeGreaterThanOrEqual(1);
    const groupStudents = await one<{ n: number }>(
      db,
      `select max(cnt)::int as n from (
         select t.group_class_id, count(distinct e.student_id) as cnt
           from public.tickets t join public.enrollments e on e.id = t.enrollment_id
          where e.trainer_id = $1 and t.group_class_id is not null and t.status <> 'ended'
          group by t.group_class_id) g`,
      [PM.id],
    );
    expect(groupStudents?.n ?? 0, "그룹 반 학생 수").toBeGreaterThanOrEqual(3);
  });

  it("D4 다음 그룹 회차를 사전 취소한 학생이 1명 있다", async () => {
    expect(
      await count(
        db,
        `select 1 from public.session_attendees a join public.lesson_sessions s on s.id = a.session_id
          where s.trainer_id = $1 and s.group_class_id is not null and s.status = 'scheduled'
            and s.starts_at > now() and a.attendance = 'pre_canceled'`,
        [PM.id],
      ),
    ).toBeGreaterThanOrEqual(1);
  });

  it("D4 ATT-03 SCH-09 회차: 지난 미체크·지난 체크됨·다가오는·취소, 오늘 끝난 미체크·오늘 남은 회차(서울 시각 기준)", async () => {
    const rows = (await db.query<SessionRow>(PM_SESSIONS, [PM.id])).rows;
    const now = Date.now();
    const ended = (r: SessionRow) => new Date(r.ends_at).getTime() < now;
    const hasNone = (r: SessionRow) => r.attendances.includes("none");
    const checked = (r: SessionRow) =>
      r.attendances.length > 0 && r.attendances.every((a) => a !== "none");
    expect(
      rows.some((r) => r.status === "scheduled" && r.before_today && ended(r) && hasNone(r)),
      "지난 미체크",
    ).toBe(true);
    expect(
      rows.some((r) => r.status === "scheduled" && r.before_today && checked(r)),
      "지난 체크됨",
    ).toBe(true);
    expect(
      rows.some((r) => r.status === "scheduled" && new Date(r.starts_at).getTime() > now),
      "다가오는",
    ).toBe(true);
    expect(
      rows.some((r) => r.status === "canceled"),
      "취소",
    ).toBe(true);
    // 오늘(서울) 안에 둘 수 있는 시각일 때만 본다: 0~2시에는 '오늘 끝난 회차', 22시 이후에는 '오늘 남은 회차'를 만들 수 없다
    const hour = seoulHourNow();
    if (hour >= 3) {
      expect(
        rows.some((r) => r.status === "scheduled" && r.is_today && ended(r) && hasNone(r)),
        "오늘 끝난 미체크",
      ).toBe(true);
    }
    if (hour <= 21) {
      expect(
        rows.some(
          (r) => r.status === "scheduled" && r.is_today && new Date(r.starts_at).getTime() > now,
        ),
        "오늘 남은",
      ).toBe(true);
    }
  });

  it("D4 HW-11 숙제: 피드백 없는 제출(더미 연습 영상)이 있는 숙제와 미제출 숙제", async () => {
    expect(
      await count(
        db,
        `select 1 from public.submissions s
           join public.homeworks h on h.id = s.homework_id
           join public.videos v on v.id = s.video_id
          where h.trainer_id = $1 and v.purpose = 'practice'
            and not exists (select 1 from public.feedback_comments f where f.submission_id = s.id)`,
        [PM.id],
      ),
      "새 숙제 제출",
    ).toBeGreaterThanOrEqual(1);
    expect(
      await count(
        db,
        `select 1 from public.homework_targets t join public.homeworks h on h.id = t.homework_id
          where h.trainer_id = $1
            and not exists (select 1 from public.submissions s where s.homework_id = t.homework_id and s.student_id = t.student_id)`,
        [PM.id],
      ),
      "미제출",
    ).toBeGreaterThanOrEqual(1);
  });

  // ---- D5 ----
  it("D5 AUTH-09 가짜 학생에게 명백한 가짜 user_private_profiles(이름 '테스트·가짜·더미', 전화 010-0000-xxxx)", async () => {
    const rows = (
      await db.query<{ legal_name: string; phone: string }>(
        `select p.legal_name, p.phone from public.user_private_profiles p
          where p.user_id in (select student_id from public.enrollments where trainer_id = $1)`,
        [PM.id],
      )
    ).rows;
    expect(rows.length).toBeGreaterThanOrEqual(4);
    for (const r of rows) {
      expect(r.legal_name).toMatch(/테스트|가짜|더미/);
      expect(r.phone).toMatch(/^010-?0000-?\d{4}$/);
    }
  });

  // ---- D6 ----
  it("D6 다시 적용해도 오류 없이 끝나고 행이 늘지 않는다", async () => {
    const sql = trainerApply().sql;
    const before = await footprint(db);
    expect(await errorOf(() => applySql(db, sql))).toBeNull();
    expect(await footprint(db)).toEqual(before);
  });

  it("D4 시간이 흐른 뒤 다시 적용하면 회차 시각이 now() 기준으로 다시 맞춰진다", async () => {
    const sql = trainerApply().sql;
    await db.query(
      `update public.lesson_sessions set starts_at = starts_at - interval '30 days', ends_at = ends_at - interval '30 days'
        where trainer_id = $1`,
      [PM.id],
    );
    const upcoming = () =>
      count(
        db,
        `select 1 from public.lesson_sessions where trainer_id = $1 and status = 'scheduled' and starts_at > now()`,
        [PM.id],
      );
    expect(await upcoming()).toBe(0);
    expect(await errorOf(() => applySql(db, sql))).toBeNull();
    expect(await upcoming()).toBeGreaterThan(0);
  });
});

// ===========================================================================
// D2: 한 번에 한 역할
// ===========================================================================

describe("#71 D2 PM 계정은 한 번에 한 역할 — AUTH-02", () => {
  it("AUTH-02 #63 학생 모드가 들어간 상태에서 트레이너 모드를 적용하면 'dummy-data-cleanup.sql'을 안내하며 멈추고 아무것도 바꾸지 않는다", async () => {
    const student = studentApply().sql;
    const trainer = trainerApply().sql;
    const db = await freshDb([PM]);
    try {
      await applySql(db, student);
      const before = await footprint(db);
      const error = await errorOf(() => applySql(db, trainer));
      expect(error, "멈춘다").not.toBeNull();
      expect(error?.message ?? "").toContain("dummy-data-cleanup.sql");
      expect(UUID.test(error?.message ?? ""), "오류 메시지에 id가 없다").toBe(false);
      expect(await footprint(db)).toEqual(before);
      expect(
        (await one<{ role: string }>(db, `select role from public.users where id = $1`, [PM.id]))
          ?.role,
      ).toBe("student");
    } finally {
      await db.close();
    }
  }, 120_000);

  it("AUTH-02 트레이너 모드가 들어간 상태에서 #63 학생 모드를 적용하면 멈추고 아무것도 바꾸지 않는다", async () => {
    const student = studentApply().sql;
    const trainer = trainerApply().sql;
    const db = await freshDb([PM]);
    try {
      await applySql(db, trainer);
      const before = await footprint(db);
      expect(await errorOf(() => applySql(db, student)), "멈춘다").not.toBeNull();
      expect(await footprint(db)).toEqual(before);
      expect(
        (await one<{ role: string }>(db, `select role from public.users where id = $1`, [PM.id]))
          ?.role,
      ).toBe("trainer");
    } finally {
      await db.close();
    }
  }, 120_000);
});

// ===========================================================================
// D3: PM 찾기(#63과 같은 방법)
// ===========================================================================

describe("#71 D3 카카오 identity가 정확히 1명이 아니면 멈추고, README의 한 줄로 파일 밖에서 id를 넣는다", () => {
  it.each([
    ["0명", [] as Kakao[], "0"],
    ["2명", [PM, OTHER_KAKAO] as Kakao[], "2"],
  ])(
    "AUTH-09 카카오 identity %s → 오류(개수만), 더미 행 0",
    async (_l, users, n) => {
      const sql = trainerApply().sql;
      const db = await freshDb(users);
      try {
        const error = await errorOf(() => applySql(db, sql));
        expect(error).not.toBeNull();
        expect(error?.message ?? "").toContain(n);
        expect(UUID.test(error?.message ?? "")).toBe(false);
        for (const u of [PM, OTHER_KAKAO])
          expect((error?.message ?? "").includes(u.email)).toBe(false);
        expect(await isEmpty(db)).toBe(true);
      } finally {
        await db.close();
      }
    },
    120_000,
  );

  it("D3 2명일 때 README의 set local 한 줄로 고른 사람이 트레이너가 된다", async () => {
    const sql = `${overrideLine(OTHER_KAKAO.id)}\n${trainerApply().sql}`;
    const db = await freshDb([PM, OTHER_KAKAO]);
    try {
      expect(await errorOf(() => applySql(db, sql))).toBeNull();
      expect(
        (
          await one<{ role: string }>(db, `select role from public.users where id = $1`, [
            OTHER_KAKAO.id,
          ])
        )?.role,
      ).toBe("trainer");
      expect(await count(db, `select 1 from public.users where id = $1`, [PM.id])).toBe(0);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("D3 PM 트레이너 이름은 고정 더미 값(다른 카카오 사용자에게 적용해도 같다)", async () => {
    const sql = trainerApply().sql;
    const a = await freshDb([PM]);
    const b = await freshDb([OTHER_KAKAO]);
    try {
      await applySql(a, sql);
      await applySql(b, sql);
      const na = await one<{ display_name: string }>(
        a,
        `select display_name from public.trainer_profiles where user_id = $1`,
        [PM.id],
      );
      const nb = await one<{ display_name: string }>(
        b,
        `select display_name from public.trainer_profiles where user_id = $1`,
        [OTHER_KAKAO.id],
      );
      expect(na?.display_name).toBeTruthy();
      expect(nb?.display_name).toBe(na?.display_name);
    } finally {
      await a.close();
      await b.close();
    }
  }, 120_000);
});

// ===========================================================================
// D6: 한 트랜잭션, cleanup
// ===========================================================================

describe("#71 D6 한 트랜잭션·cleanup", () => {
  it("D6 제출 insert가 실패하도록 만든 DB에 적용하면 오류가 나고 더미 행이 하나도 남지 않는다", async () => {
    const sql = trainerApply().sql;
    const db = await freshDb([PM]);
    try {
      await db.exec(`
        create function public.qa71_fail() returns trigger language plpgsql as $$
        begin raise exception 'qa71 강제 실패'; end $$;
        create trigger qa71_fail before insert on public.submissions for each row execute function public.qa71_fail();
      `);
      const error = await errorOf(() => applySql(db, sql));
      expect(error?.message ?? "").toContain("qa71 강제 실패");
      expect(await isEmpty(db)).toBe(true);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("AUTH-02 cleanup을 적용하면 PM users 행과 트레이너 모드 행이 없어지고(→ 가입 이어서 하기) PM auth 사용자·카카오 identity와 기존 사용자는 남는다", async () => {
    const sql = trainerApply().sql;
    const cleanup = trainerCleanup().sql;
    const db = await freshDb([PM]);
    try {
      await applySql(db, sql);
      expect(await errorOf(() => applySql(db, cleanup))).toBeNull();
      expect(await count(db, `select 1 from public.users where id = $1`, [PM.id])).toBe(0);
      expect(await isEmpty(db)).toBe(true);
      expect(await count(db, `select 1 from auth.users where id = $1`, [PM.id])).toBe(1);
      expect(await count(db, `select 1 from auth.identities where user_id = $1`, [PM.id])).toBe(1);
      expect(await count(db, `select 1 from public.users where id = $1`, [BYSTANDER.id])).toBe(1);
      // cleanup은 다시 실행해도 오류가 없다
      expect(await errorOf(() => applySql(db, cleanup))).toBeNull();
    } finally {
      await db.close();
    }
  }, 120_000);

  // #83: PM(트레이너)이 T-18에서 더미 학생 제출에 코멘트를 달면 코멘트(id는 더미가 아님)와 트리거 알림이 생긴다.
  it("#83 HW-10 NOTI-02 PM이 더미 제출에 코멘트를 단 뒤에도 cleanup이 오류 없이 코멘트·알림까지 지우고 기존 사용자 알림은 남긴다", async () => {
    const sql = trainerApply().sql;
    const cleanup = trainerCleanup().sql;
    const db = await freshDb([PM]);
    try {
      await applySql(db, sql);
      const sub = await one<{ id: string; student_id: string }>(
        db,
        `select s.id, s.student_id from public.submissions s
           join public.homeworks h on h.id = s.homework_id where h.trainer_id = $1 limit 1`,
        [PM.id],
      );
      expect(sub).toBeDefined();
      await db.transaction(async (tx) => {
        await tx.query("select set_config('request.jwt.claims', $1, true)", [
          JSON.stringify({ role: "authenticated", sub: PM.id }),
        ]);
        await tx.exec("set local role authenticated");
        await tx.query(
          `insert into public.feedback_comments (submission_id, author_id, body, at_sec) values ($1, $2, $3, null)`,
          [sub?.id, PM.id, "83 PM 피드백"],
        );
      });
      expect(
        await count(
          db,
          `select 1 from public.notifications where user_id = $1 and type = 'feedback_added' and payload->>'submission_id' = $2`,
          [sub?.student_id, sub?.id],
        ),
      ).toBe(1);
      await db.query(
        `insert into public.notifications (user_id, type, payload) values ($1, 'feedback_added', $2)`,
        [BYSTANDER.id, JSON.stringify({ submission_id: "00000000-0000-4000-8083-0000000000ff" })],
      );
      expect(await errorOf(() => applySql(db, cleanup))).toBeNull();
      expect(await isEmpty(db)).toBe(true);
      expect(await count(db, `select 1 from public.feedback_comments`)).toBe(0);
      expect(
        await count(db, `select 1 from public.notifications where user_id <> $1`, [BYSTANDER.id]),
      ).toBe(0);
      expect(
        await count(db, `select 1 from public.notifications where user_id = $1`, [BYSTANDER.id]),
      ).toBe(1);
    } finally {
      await db.close();
    }
  }, 120_000);

  // #84: 수강권 트리거가 PM 트레이너의 단체 채팅방(id가 더미가 아님)과 더미 학생 참여 행을 만든다. PM이 단체 방에 쓰고
  // 더미 학생과 1:1 대화를 연 뒤에도 cleanup이 오류 없이 지우고, 더미·PM과 상관없는 사람끼리의 대화는 남긴다.
  it("#84 CHAT-01 DM-02 트리거가 만든 PM의 단체 채팅방·1:1 대화·메시지까지 지우고 더미와 상관없는 대화는 남긴다", async () => {
    const sql = trainerApply().sql;
    const cleanup = trainerCleanup().sql;
    const db = await freshDb([PM]);
    const OTHER = "00000000-0000-4000-8071-00000000d00a";
    const OTHER_ROOM = "00000000-0000-4000-8071-00000000d0a1";
    try {
      await applySql(db, sql);
      const group = await one<{ room_id: string }>(
        db,
        `select r.id as room_id from public.chat_rooms r where r.type = 'group' and r.trainer_id = $1`,
        [PM.id],
      );
      expect(group).toBeDefined();
      const student = await one<{ user_id: string }>(
        db,
        `select m.user_id from public.chat_members m
          where m.room_id = $1 and m.user_id <> $2 and m.left_at is null limit 1`,
        [group?.room_id, PM.id],
      );
      expect(student).toBeDefined();
      await db.query(
        `insert into public.messages (room_id, sender_id, kind, body) values ($1, $2, 'text', '84 공지'), ($1, $3, 'text', '84 네')`,
        [group?.room_id, PM.id, student?.user_id],
      );
      const direct = await one<{ id: string }>(
        db,
        `insert into public.chat_rooms (type, trainer_id) values ('direct', null) returning id`,
      );
      await db.query(
        `insert into public.chat_members (room_id, user_id, member_role) values ($1, $2, 'member'), ($1, $3, 'member')`,
        [direct?.id, PM.id, student?.user_id],
      );
      await db.query(
        `insert into public.messages (room_id, sender_id, kind, body) values ($1, $2, 'text', '84 1:1')`,
        [direct?.id, PM.id],
      );
      await db.exec(`
        insert into auth.users (id, email) values ('${OTHER}', 'qa71-other84@example.test');
        insert into public.users (id, role, nickname) values ('${OTHER}', 'student', '큐에이팔사다른사람');
        insert into public.chat_rooms (id, type, trainer_id) values ('${OTHER_ROOM}', 'direct', null);
        insert into public.chat_members (room_id, user_id, member_role)
          values ('${OTHER_ROOM}', '${BYSTANDER.id}', 'member'), ('${OTHER_ROOM}', '${OTHER}', 'member');
        insert into public.messages (room_id, sender_id, kind, body) values ('${OTHER_ROOM}', '${OTHER}', 'text', '84 남의 대화');
      `);

      expect(await errorOf(() => applySql(db, cleanup))).toBeNull();
      expect(await count(db, `select 1 from public.users where id = $1`, [PM.id])).toBe(0);
      expect(
        await count(db, `select 1 from public.users where id <> all ($1::uuid[])`, [
          [BYSTANDER.id, OTHER],
        ]),
      ).toBe(0);
      expect(await count(db, `select 1 from public.chat_rooms`)).toBe(1);
      expect(await count(db, `select 1 from public.chat_rooms where id = $1`, [OTHER_ROOM])).toBe(
        1,
      );
      expect(await count(db, `select 1 from public.chat_members`)).toBe(2);
      expect(await count(db, `select 1 from public.messages`)).toBe(1);
      expect(await errorOf(() => applySql(db, cleanup))).toBeNull();
    } finally {
      await db.close();
    }
  }, 120_000);

  // #85: 더미 숙제의 대상 연결 뒤 트리거가 더미 학생에게 homework_created 알림을 만든다. PM 트레이너가 앱에서 기기 토큰을 등록하고
  // 서버가 알림을 푸시로 보낸(notification_pushes) 뒤에도 cleanup이 오류 없이 지우고, 기존 사용자의 토큰·알림·표시는 남긴다.
  it("#85 NOTI-01 NOTI-02 HW-01 트리거가 만든 숙제 알림·PM 기기 토큰·푸시 표시까지 지우고 기존 사용자 것은 남긴다", async () => {
    const sql = trainerApply().sql;
    const cleanup = trainerCleanup().sql;
    const db = await freshDb([PM]);
    try {
      await applySql(db, sql);
      const targets = await count(
        db,
        `select 1 from public.homework_targets t join public.homeworks h on h.id = t.homework_id where h.trainer_id = $1`,
        [PM.id],
      );
      expect(targets).toBeGreaterThan(0);
      expect(
        await count(
          db,
          `select 1 from public.notifications n
             join public.homework_targets t on t.homework_id = (n.payload->>'homework_id')::uuid and t.student_id = n.user_id
             join public.homeworks h on h.id = t.homework_id
            where n.type = 'homework_created' and h.trainer_id = $1`,
          [PM.id],
        ),
      ).toBe(targets);
      await db.query(
        `insert into public.push_tokens (user_id, token, platform) values ($1, 'ExponentPushToken[qa71-pm]', 'ios')`,
        [PM.id],
      );
      await db.query(
        `insert into public.notification_pushes (notification_id) select id from public.notifications where user_id <> $1`,
        [BYSTANDER.id],
      );
      await db.query(
        `insert into public.push_tokens (user_id, token, platform) values ($1, 'ExponentPushToken[qa71-bystander]', 'android')`,
        [BYSTANDER.id],
      );
      const kept = await one<{ id: string }>(
        db,
        `insert into public.notifications (user_id, type, payload) values ($1, 'schedule_set', '{}') returning id`,
        [BYSTANDER.id],
      );
      await db.query(`insert into public.notification_pushes (notification_id) values ($1)`, [
        kept?.id,
      ]);

      expect(await errorOf(() => applySql(db, cleanup))).toBeNull();
      expect(await isEmpty(db)).toBe(true);
      expect(
        await count(db, `select 1 from public.notifications where user_id <> $1`, [BYSTANDER.id]),
      ).toBe(0);
      expect(await count(db, `select 1 from public.push_tokens`)).toBe(1);
      expect(
        await count(db, `select 1 from public.push_tokens where user_id = $1`, [BYSTANDER.id]),
      ).toBe(1);
      expect(await count(db, `select 1 from public.notification_pushes`)).toBe(1);
      expect(await errorOf(() => applySql(db, cleanup))).toBeNull();
    } finally {
      await db.close();
    }
  }, 120_000);
});

// ===========================================================================
// D7: 모드 바꾸기 순서
// ===========================================================================

describe("#71 D7 모드 바꾸기: 트레이너 → 학생 → 트레이너", () => {
  it("AUTH-02 트레이너 모드 → 트레이너 cleanup → #63 dummy → #63 cleanup → 트레이너 모드가 모두 오류 없이 이어진다", async () => {
    const trainer = trainerApply().sql;
    const trainerClean = trainerCleanup().sql;
    const student = studentApply().sql;
    const studentClean = studentCleanup().sql;
    const db = await freshDb([PM]);
    try {
      expect(await errorOf(() => applySql(db, trainer)), "트레이너 모드").toBeNull();
      expect(await errorOf(() => applySql(db, trainerClean)), "트레이너 cleanup").toBeNull();
      expect(await errorOf(() => applySql(db, student)), "#63 dummy").toBeNull();
      expect(
        (await one<{ role: string }>(db, `select role from public.users where id = $1`, [PM.id]))
          ?.role,
      ).toBe("student");
      expect(await errorOf(() => applySql(db, studentClean)), "#63 cleanup").toBeNull();
      expect(await errorOf(() => applySql(db, trainer)), "다시 트레이너 모드").toBeNull();
      expect(
        (await one<{ role: string }>(db, `select role from public.users where id = $1`, [PM.id]))
          ?.role,
      ).toBe("trainer");
    } finally {
      await db.close();
    }
  }, 120_000);
});
