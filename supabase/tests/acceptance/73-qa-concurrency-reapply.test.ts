// 인수 테스트(판정 때 QA가 더함): 이슈 #73 — A5 "같은 수강권을 동시에 차감해도 차례로" 경계값, D2 트레이너 모드 다시 적용
// (QA가 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #73 범위 "같은 수강권을 동시에 차감해도 순서대로 처리한다", 완료 조건 A3·A5·A7·A8, D2,
//   supabase/README.md 트레이너 모드("다시 적용하면 행은 늘지 않는다", "비어 있던 금액만 채운다"), PRD STL-02, PAY-05, PAY-07
//
// - A5 경계값: 한 수강권(S6 6회 100,000원)의 서로 다른 회차 6개를 커밋하는 연결로 함께 부른다. PGlite는 연결 하나라
//   차례로 돌지만, 호출마다 잠근 뒤 읽은 남은 횟수로 몇 번째 차감을 정해야 금액 합이 price_paid가 되고 마지막 한 번만
//   16,670원이 된다(같은 남은 횟수를 두 번 읽으면 금액이 겹치거나 남은 횟수가 덜 줄어든다).
//   실제 Postgres 두 연결에서의 행 잠금 동작은 판정 때 임시 클러스터에서 따로 확인했다(PR #87 QA 표).
// - D2: 앱으로 기록(1회 남음·횟수 소진)한 뒤 트레이너 모드 파일을 다시 적용해도 행이 늘지 않고, 기록한 출결·수강권·알림이
//   되돌아가지 않으며, 수강권마다 차감 행 수와 금액이 맞다.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sessionAmount } from "@vocals/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUPABASE_DIR, applyAll } from "../helpers/db.ts";
import {
  LS73,
  NOW,
  TK73,
  U,
  U73,
  committingDb,
  createBundle73Db,
  loadCheckAttendance,
} from "./73-fixture.ts";

// ===========================================================================
// A5 같은 수강권의 서로 다른 회차를 함께 불러도 차례로 차감
// ===========================================================================

describe("#73 A5 같은 수강권의 다른 회차를 함께 불러도 차례로 차감한다 — STL-02, PAY-05, PAY-07", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await createBundle73Db();
  });
  afterAll(async () => {
    await db?.close();
  });

  it("STL-02 PAY-05 PAY-07 S6 6회 100,000원 회차 6개를 함께: 모두 성공, 금액 합 100,000·16,670은 한 번, ended·used_up, 1회 남음 알림 하나", async () => {
    const checkAttendance = await loadCheckAttendance();
    const attendanceDb = committingDb(db);
    const results = await Promise.all(
      LS73.SIX.map((sessionId) =>
        checkAttendance(
          { db: attendanceDb },
          {
            callerId: U.T1,
            body: {
              session_id: sessionId,
              records: [{ student_id: U73.S6, attendance: "present" }],
            },
            now: NOW,
          },
        ),
      ),
    );
    expect(results).toEqual(LS73.SIX.map(() => ({ ok: true })));

    const amounts = (
      await db.query<{ session_amount: number | null; deducted: boolean }>(
        `select session_amount, deducted from public.session_attendees where ticket_id = $1`,
        [TK73.SIX],
      )
    ).rows;
    expect(amounts.every((a) => a.deducted)).toBe(true);
    const expected = [1, 2, 3, 4, 5, 6].map((n) =>
      sessionAmount({ pricePaid: 100000, totalSessions: 6, deductionNumber: n }),
    );
    expect(amounts.map((a) => a.session_amount).sort()).toEqual([...expected].sort());
    expect(amounts.reduce((sum, a) => sum + (a.session_amount ?? 0), 0)).toBe(100000);

    const ticket = (
      await db.query<{ remaining_sessions: number; status: string; end_reason: string | null }>(
        `select remaining_sessions, status::text, end_reason::text from public.tickets where id = $1`,
        [TK73.SIX],
      )
    ).rows[0];
    expect(ticket).toEqual({ remaining_sessions: 0, status: "ended", end_reason: "used_up" });

    const oneLeft = await db.query<{ n: number }>(
      `select count(*)::int as n from public.notifications
        where type = 'ticket_one_left' and user_id = $1 and payload->>'ticket_id' = $2`,
      [U73.S6, TK73.SIX],
    );
    expect(oneLeft.rows[0]?.n).toBe(1);
  });
});

// ===========================================================================
// D2 트레이너 모드 파일을 앱 기록 뒤 다시 적용
// ===========================================================================

const REPO_DIR = join(SUPABASE_DIR, "..");
const HEADER = ["테스트 프로젝트 전용", "운영 금지", "트레이너 모드"];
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
/** 트레이너 모드 적용 파일(73-trainer-mode.test.ts와 같은 방법으로 찾는다) */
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

/** 가짜 PM(카카오 identity) — 실제 사람 값이 아니다 */
const PM = {
  id: "00000000-0000-4000-8073-00000000d002",
  email: "qa73-pm-reapply@example.test",
  kakaoSub: "7300000074",
} as const;

type TicketState = {
  id: string;
  remaining_sessions: number;
  status: string;
  end_reason: string | null;
};

async function pmState(db: PGlite) {
  const counts = (
    await db.query<{ s: unknown }>(`select json_build_object(
      'session_attendees', (select count(*)::int from public.session_attendees),
      'tickets', (select count(*)::int from public.tickets),
      'lesson_sessions', (select count(*)::int from public.lesson_sessions),
      'notifications', (select count(*)::int from public.notifications),
      -- #85: homework_targets insert 뒤 트리거가 학생마다 homework_created를 만든다. 출결이 만드는 1회 남음 알림과 나눠 센다
      'ticket_one_left', (select count(*)::int from public.notifications where type = 'ticket_one_left'),
      'homework_created', (select count(*)::int from public.notifications where type = 'homework_created'),
      'homework_targets', (select count(*)::int from public.homework_targets)) as s`)
  ).rows[0]?.s;
  const tickets = (
    await db.query<TicketState & { price_paid: number; total_sessions: number }>(
      `select t.id, t.remaining_sessions, t.status::text, t.end_reason::text, t.price_paid, t.total_sessions
         from public.tickets t join public.enrollments e on e.id = t.enrollment_id
        where e.trainer_id = $1 order by t.id`,
      [PM.id],
    )
  ).rows;
  const wrong: string[] = [];
  for (const t of tickets) {
    const rows = (
      await db.query<{ deducted: boolean; session_amount: number | null }>(
        `select deducted, session_amount from public.session_attendees where ticket_id = $1`,
        [t.id],
      )
    ).rows;
    const deducted = rows.filter((r) => r.deducted);
    if (deducted.length !== t.total_sessions - t.remaining_sessions)
      wrong.push(
        `${t.id}: 차감 행 ${deducted.length} ≠ ${t.total_sessions - t.remaining_sessions}`,
      );
    const expected = deducted
      .map((_r, i) =>
        sessionAmount({
          pricePaid: t.price_paid,
          totalSessions: t.total_sessions,
          deductionNumber: i + 1,
        }),
      )
      .sort();
    const actual = deducted.map((r) => r.session_amount).sort();
    if (JSON.stringify(actual) !== JSON.stringify(expected))
      wrong.push(`${t.id}: ${JSON.stringify(actual)} ≠ ${JSON.stringify(expected)}`);
  }
  const ticketStates: TicketState[] = tickets.map((t) => ({
    id: t.id,
    remaining_sessions: t.remaining_sessions,
    status: t.status,
    end_reason: t.end_reason,
  }));
  return { counts, tickets: ticketStates, wrong };
}

describe("#73 D2 앱으로 기록한 뒤 트레이너 모드 파일을 다시 적용해도 기록이 그대로다 — STL-02, PAY-05, PAY-07", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await applyAll(db, { seed: false });
    await db.query(`insert into auth.users (id, email) values ($1, $2)`, [PM.id, PM.email]);
    await db.query(
      `insert into auth.identities (user_id, provider, provider_id, identity_data) values ($1, 'kakao', $2, $3::jsonb)`,
      [PM.id, PM.kakaoSub, JSON.stringify({ sub: PM.kakaoSub, email: PM.email })],
    );
    await db.exec(trainerApply());
  }, 120_000);
  afterAll(async () => {
    await db?.close();
  });

  it("STL-02 PAY-05 PAY-07 남은 2회·1회 수강권의 지난 미체크 회차를 기록 → 다시 적용: 행 수·출결·수강권·알림 그대로, 차감 행 수·금액 맞음", async () => {
    // 지금 기록할 수 있는 참여 행(시작 지남·scheduled·none, 남은 1·2회 수강권)
    const recordable = (
      await db.query<{ session_id: string; student_id: string; remaining_sessions: number }>(
        `select a.session_id, a.student_id, t.remaining_sessions
           from public.session_attendees a
           join public.lesson_sessions s on s.id = a.session_id
           join public.tickets t on t.id = a.ticket_id
          where s.trainer_id = $1 and s.status = 'scheduled' and s.starts_at <= now()
            and a.attendance = 'none' and t.remaining_sessions in (1, 2)
          order by t.remaining_sessions, s.starts_at`,
        [PM.id],
      )
    ).rows;
    const one = recordable.find((r) => r.remaining_sessions === 1);
    const two = recordable.find((r) => r.remaining_sessions === 2);
    expect(one && two).toBeTruthy();

    const checkAttendance = await loadCheckAttendance();
    const attendanceDb = committingDb(db);
    for (const r of [one, two]) {
      const result = await checkAttendance(
        { db: attendanceDb },
        {
          callerId: PM.id,
          body: {
            session_id: r?.session_id,
            records: [{ student_id: r?.student_id, attendance: "present" }],
          },
          now: new Date(),
        },
      );
      expect(result).toEqual({ ok: true });
    }
    const recorded = await pmState(db);
    expect(recorded.wrong).toEqual([]);
    expect(recorded.tickets.filter((t) => t.status === "ended")).toHaveLength(1);
    // 출결 기록이 만든 1회 남음 알림은 하나(PAY-07). 숙제 알림(#85 트리거)은 숙제 대상마다 하나이고, 다시 적용해도 늘지 않는다(아래 toEqual)
    const c = recorded.counts as Record<string, number>;
    expect(c.ticket_one_left).toBe(1);
    expect(c.homework_created).toBe(c.homework_targets);
    expect(c.notifications).toBe((c.ticket_one_left ?? 0) + (c.homework_created ?? 0));

    const attendanceBefore = (
      await db.query(
        `select id, attendance::text, deducted, session_amount, checked_at from public.session_attendees order by id`,
      )
    ).rows;

    await db.exec(trainerApply());

    const reapplied = await pmState(db);
    expect(reapplied).toEqual(recorded);
    const attendanceAfter = (
      await db.query(
        `select id, attendance::text, deducted, session_amount, checked_at from public.session_attendees order by id`,
      )
    ).rows;
    expect(attendanceAfter).toEqual(attendanceBefore);
  });
});
