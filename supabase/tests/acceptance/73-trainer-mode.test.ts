// 인수 테스트: 이슈 #73 — 완료 조건 D2(트레이너 모드 더미 파일 보강, #71 파일)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #73 범위 "트레이너 모드 더미 파일 보강(#71)": 미체크 회차(시작 지남)와 남은 횟수 1·2회인 수강권을 넣고,
//   차감된 기존 더미 행은 session_amount도 sessionAmount로 채운다(#63 파일은 비워 둠).
// PM이 실기기에서 T-13으로 기록해 1회 남음(PAY-07)·횟수 소진(PAY-05)을 볼 수 있어야 하므로,
//   남은 횟수 1·2회 수강권에는 지금 기록할 수 있는(시작 지남·scheduled·none) 참여 행이 있어야 한다고 본다.
//
// 파일 찾기와 로컬 적용 순서는 71-trainer-mode.test.ts와 같다(머리말 "테스트 프로젝트 전용"·"운영 금지"·"트레이너 모드",
//   `insert into`가 있는 파일 / shim → 마이그레이션(seed 없이) → 가짜 카카오 identity 1개 → 트레이너 모드).
// 지금 시각은 DB의 now()(적용한 때)다. 파일이 now() 기준으로 회차 시각을 맞춘다(#71).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sessionAmount } from "@vocals/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUPABASE_DIR, applyAll } from "../helpers/db.ts";

const REPO_DIR = join(SUPABASE_DIR, "..");
const HEADER = ["테스트 프로젝트 전용", "운영 금지", "트레이너 모드"];

/** 가짜 PM(카카오 identity) — 실제 사람 값이 아니다 */
const PM = {
  id: "00000000-0000-4000-8073-00000000d001",
  email: "qa73-pm-kakao@example.test",
  kakaoSub: "7300000073",
} as const;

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
/** #79 D3 pending·rejected 트레이너 모드 파일은 #71 파일이 아니다 */
const D3_79 = new Set([
  "trainer-pending-mode.sql",
  "trainer-pending-mode-cleanup.sql",
  "trainer-rejected-mode.sql",
  "trainer-rejected-mode-cleanup.sql",
]);
function trainerApply(): string {
  const files = sqlFiles()
    .filter((path) => !D3_79.has(path.split("/").pop() as string))
    .map((path) => ({ path, sql: readFileSync(path, "utf8") }))
    .filter((f) => {
      const head = f.sql.split("\n").slice(0, 20).join("\n");
      return HEADER.every((h) => head.includes(h)) && /\binsert\s+into\b/i.test(f.sql);
    });
  if (files.length !== 1)
    throw new Error(
      `트레이너 모드 적용 파일이 정확히 1개여야 한다: ${files.map((f) => relative(REPO_DIR, f.path)).join(", ") || "없음"}`,
    );
  return (files[0] as { sql: string }).sql;
}

let db: PGlite;
let applyError: Error | null = null;

beforeAll(async () => {
  const sql = trainerApply();
  db = new PGlite();
  await applyAll(db, { seed: false });
  await db.query(`insert into auth.users (id, email) values ($1, $2)`, [PM.id, PM.email]);
  await db.query(
    `insert into auth.identities (user_id, provider, provider_id, identity_data) values ($1, 'kakao', $2, $3::jsonb)`,
    [PM.id, PM.kakaoSub, JSON.stringify({ sub: PM.kakaoSub, email: PM.email })],
  );
  try {
    await db.exec(sql);
  } catch (error) {
    applyError = error instanceof Error ? error : new Error(String(error));
  }
}, 120_000);
afterAll(async () => {
  await db?.close();
});

/** PM 트레이너의 수강권 */
const PM_TICKETS = `
  select t.* from public.tickets t join public.enrollments e on e.id = t.enrollment_id
   where e.trainer_id = '${PM.id}'`;
/** 지금 기록할 수 있는 참여 행(시작 지남·scheduled·none, 수강권 1회 이상 남음) */
const RECORDABLE = `
  select a.id, a.ticket_id from public.session_attendees a
    join public.lesson_sessions s on s.id = a.session_id
    join public.tickets t on t.id = a.ticket_id
   where s.trainer_id = '${PM.id}' and s.status = 'scheduled' and s.starts_at <= now()
     and a.attendance = 'none' and t.remaining_sessions >= 1`;

describe("#73 D2 트레이너 모드 더미 보강 — ATT-03, PAY-05, PAY-07, STL-02", () => {
  it("D2 트레이너 모드 파일이 로컬에서 오류 없이 적용된다", () => {
    expect(applyError?.message ?? null).toBeNull();
  });

  it("ATT-03 시작이 지난 미체크 참여 행(지금 기록할 수 있는 것)이 있다", async () => {
    const r = await db.query(RECORDABLE);
    expect(r.rows.length).toBeGreaterThan(0);
  });

  it.each([2, 1])(
    "PAY-07 PAY-05 남은 횟수 %i회인 끝나지 않은 수강권이 있고, 그 수강권에 지금 기록할 수 있는 참여 행이 있다",
    async (remaining) => {
      const r = await db.query(
        `select t.id from (${PM_TICKETS}) t
          where t.remaining_sessions = $1 and t.status <> 'ended'
            and exists (select 1 from (${RECORDABLE}) x where x.ticket_id = t.id)`,
        [remaining],
      );
      expect(r.rows.length).toBeGreaterThan(0);
    },
  );

  it("STL-02 차감된 참여 행이 있고, 수강권마다 차감 행 수 = total_sessions − remaining_sessions", async () => {
    const r = await db.query<{ id: string; total: number; remaining: number; deducted: number }>(
      `select t.id, t.total_sessions as total, t.remaining_sessions as remaining,
              (select count(*)::int from public.session_attendees a where a.ticket_id = t.id and a.deducted) as deducted
         from (${PM_TICKETS}) t order by t.id`,
    );
    expect(r.rows.reduce((s, x) => s + x.deducted, 0)).toBeGreaterThan(0);
    expect(r.rows.filter((x) => x.deducted !== x.total - x.remaining)).toEqual([]);
  });

  it("STL-02 차감된 행의 session_amount는 sessionAmount(price_paid, total_sessions, 1…n번째) 값이고, 차감되지 않은 행은 비어 있다", async () => {
    const tickets = await db.query<{ id: string; price_paid: number; total_sessions: number }>(
      `select id, price_paid, total_sessions from (${PM_TICKETS}) t order by id`,
    );
    const wrong: string[] = [];
    for (const t of tickets.rows) {
      const rows = await db.query<{ deducted: boolean; session_amount: number | null }>(
        `select a.deducted, a.session_amount from public.session_attendees a
           join public.lesson_sessions s on s.id = a.session_id
          where a.ticket_id = $1 order by coalesce(a.checked_at, s.starts_at), s.starts_at`,
        [t.id],
      );
      const deducted = rows.rows.filter((x) => x.deducted);
      const expected = deducted.map((_x, i) =>
        sessionAmount({
          pricePaid: t.price_paid,
          totalSessions: t.total_sessions,
          deductionNumber: i + 1,
        }),
      );
      const actual = deducted.map((x) => x.session_amount);
      if (JSON.stringify([...actual].sort()) !== JSON.stringify([...expected].sort()))
        wrong.push(`${t.id}: ${JSON.stringify(actual)} ≠ ${JSON.stringify(expected)}`);
      if (rows.rows.some((x) => !x.deducted && x.session_amount !== null))
        wrong.push(`${t.id}: 차감되지 않은 행에 session_amount`);
    }
    expect(wrong).toEqual([]);
  });
});
