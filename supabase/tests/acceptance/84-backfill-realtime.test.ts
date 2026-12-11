// 인수 테스트: 이슈 #84 채팅 — 기존 수강권 학생 채우기(한 번 채우기)와 완료 조건 19(Realtime 발행)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #84 "데이터 변경"(한 번 채우기, messages를 supabase_realtime 발행에 넣기)·개발 요점(발행이 있을 때만 넣기),
//   완료 조건 19, 팀장 결정 2026-12-11 #84 (1), docs/erd.md 7장 "채팅 서버 쪽 동작", PRD CHAT-01, CHAT-04, DM-01
//
// 계약
//   - 한 번 채우기(#84 마이그레이션 안): 마이그레이션 시점에 끝나지 않은(waiting_schedule·active) 수강권이 있는 트레이너마다
//     group 방(없으면)과 트레이너 admin 행(없으면), 그 수강권의 학생마다 member 참여 행(없으면)을 만든다.
//     참여 행이 이미 있는 학생(나간 행 포함)은 건드리지 않는다. 끝난 수강권만 있는 트레이너·학생은 아무것도 만들지 않는다.
//     상품 없는 파일럿 수강권(#82) 학생도 채운다.
//   - Realtime 발행: supabase_realtime 발행이 있을 때만 public.messages를 넣는다(`alter publication ... add table`).
//     발행이 없는 DB(PGlite 기본, 테스트 shim)에서도 마이그레이션이 오류 없이 끝난다.
//     채팅 참여·차단·신고 표는 발행에 넣지 않는다(다른 사람의 참여·차단 사실이 실시간으로 퍼지지 않게).
//
// 판정 방법(완료 조건 19)
//   - PGlite는 create publication을 지원한다. 새 PGlite에 shim → `create publication supabase_realtime` → 마이그레이션 전체를
//     적용하고 pg_publication_tables를 본다. 실제 Supabase(발행이 이미 있음)와 같은 순서다.
//   - 발행 없이 적용하는 경우는 다른 모든 인수 테스트(createTestDb)가 확인하고, 여기서도 한 번 본다.
//   - 실제 Postgres·테스트 프로젝트의 발행은 판정 때 QA가 조회로 확인한다(이 파일 밖).
//
// 판정 방법(한 번 채우기)
//   - 새 PGlite에 shim → #84 전 마지막 마이그레이션(20261213090000_feedback_body_check_and_notification.sql)까지 적용 →
//     #84 전 상태(채팅 참여 행 없는 수강권 학생 등)를 넣는다 → 나머지 마이그레이션을 적용하고 결과를 본다. seed는 쓰지 않는다.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUPABASE_DIR, createTestDb, migrationFiles } from "../helpers/db.ts";
import { uuid84 } from "./84-fixture.ts";

const SHIM = `${SUPABASE_DIR}/tests/supabase-shim.sql`;
const LAST_BEFORE_84 = "20261213090000_feedback_body_check_and_notification.sql";

async function applyFiles(db: PGlite, paths: string[]) {
  for (const path of paths) {
    try {
      await db.exec(readFileSync(path, "utf8"));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${basename(path)} 적용 실패: ${message}`, { cause: error });
    }
  }
}

function splitMigrations() {
  const all = migrationFiles();
  const idx = all.findIndex((p) => basename(p) === LAST_BEFORE_84);
  if (idx < 0) throw new Error(`${LAST_BEFORE_84}가 없다`);
  return { before: all.slice(0, idx + 1), after: all.slice(idx + 1) };
}

describe("완료 조건 19 [CHAT-04, DM-01] messages가 supabase_realtime 발행에 들어 있다", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await applyFiles(db, [SHIM]);
    await db.exec("create publication supabase_realtime");
    await applyFiles(db, migrationFiles());
  });
  afterAll(async () => {
    await db?.close();
  });

  const published = async () =>
    (
      await db.query<{ t: string }>(
        `select schemaname || '.' || tablename as t from pg_publication_tables where pubname = 'supabase_realtime'`,
      )
    ).rows.map((r) => r.t);

  it("CHAT-04·DM-01: 발행이 있는 DB에 마이그레이션을 적용하면 public.messages가 발행에 들어 있다", async () => {
    expect(await published()).toContain("public.messages");
  });

  it("CHAT-04: 참여·차단·신고·이용 제한 표는 발행에 넣지 않는다", async () => {
    const tables = await published();
    for (const t of [
      "public.chat_members",
      "public.blocks",
      "public.reports",
      "public.user_restrictions",
      "public.users",
    ]) {
      expect(tables, t).not.toContain(t);
    }
  });

  it("CHAT-04: 발행이 없는 DB(PGlite 기본)에도 마이그레이션과 seed가 오류 없이 적용된다", async () => {
    const plain = await createTestDb();
    try {
      const r = await plain.query<{ n: number }>(
        `select count(*)::int as n from pg_publication where pubname = 'supabase_realtime'`,
      );
      expect(r.rows[0]?.n).toBe(0);
    } finally {
      await plain.close();
    }
  });
});

// ---------------------------------------------------------------------------
// 한 번 채우기
// ---------------------------------------------------------------------------

const b = (n: number) => uuid84(500 + n);
const P = {
  N: b(1),
  N2: b(2),
  PILOT: b(3),
  ENDONLY: b(4),
  E: b(11),
  G1: b(12),
  C: b(13),
  H: b(14),
  A: b(15),
  I: b(16),
  G3: b(17),
  G4: b(18),
} as const;
const ENR = {
  E: b(21),
  G1: b(22),
  C: b(23),
  H: b(24),
  A: b(25),
  I: b(26),
  G3: b(27),
  G4: b(28),
} as const;
const PROD = { N: b(31), N2: b(32), END: b(33) } as const;
const ROOM_N2 = b(41);
const G1_LEFT_AT = "2026-11-20 21:00:00+09";

const people = (
  [
    [P.N, "trainer"],
    [P.N2, "trainer"],
    [P.PILOT, "trainer"],
    [P.ENDONLY, "trainer"],
    [P.E, "student"],
    [P.G1, "student"],
    [P.C, "student"],
    [P.H, "student"],
    [P.A, "student"],
    [P.I, "student"],
    [P.G3, "student"],
    [P.G4, "student"],
  ] as const
).map(([id, role], i) => ({ id, role, nick: `채우기${i}` }));

const BEFORE_84_SQL = `
insert into auth.users (id, email) values
  ${people.map((p) => `('${p.id}', 'qa84-bf-${p.id.slice(-3)}@example.test')`).join(",\n  ")};
insert into public.users (id, role, nickname, status) values
  ${people.map((p) => `('${p.id}', '${p.role}', '${p.nick}', 'active')`).join(",\n  ")};
insert into public.user_account_records (user_id, withdrawn_at, purge_after) values
  ${people.map((p) => `('${p.id}', null, null)`).join(",\n  ")};
insert into public.trainer_profiles (user_id, display_name, link_slug, approval_status, is_pilot, listed, approved_at) values
  ('${P.N}', '채우기 코치', 'qa84bfnorm01', 'approved', false, true, '2026-11-01 10:00:00+09'),
  ('${P.N2}', '채우기 코치 둘', 'qa84bfnorm02', 'approved', false, true, '2026-11-01 10:00:00+09'),
  ('${P.PILOT}', '채우기 파일럿', 'qa84bfpilot1', 'approved', true, true, '2026-11-01 10:00:00+09'),
  ('${P.ENDONLY}', '채우기 끝남', 'qa84bfend001', 'approved', false, true, '2026-11-01 10:00:00+09');
insert into public.trainer_business_profiles (trainer_id, business_type) values
  ('${P.N}', 'individual'), ('${P.N2}', 'individual'), ('${P.PILOT}', 'individual'), ('${P.ENDONLY}', 'individual');
insert into public.enrollments (id, student_id, trainer_id, source, pilot_free, created_at) values
  ('${ENR.E}', '${P.E}', '${P.N}', 'marketplace', false, '2026-11-01 10:00:00+09'),
  ('${ENR.G1}', '${P.G1}', '${P.N}', 'marketplace', false, '2026-11-01 10:00:00+09'),
  ('${ENR.C}', '${P.C}', '${P.N}', 'marketplace', false, '2026-11-01 10:00:00+09'),
  ('${ENR.H}', '${P.H}', '${P.N}', 'marketplace', false, '2026-06-01 10:00:00+09'),
  ('${ENR.A}', '${P.A}', '${P.PILOT}', 'trainer_link', true, '2026-12-01 10:00:00+09'),
  ('${ENR.I}', '${P.I}', '${P.ENDONLY}', 'marketplace', false, '2026-06-01 10:00:00+09'),
  ('${ENR.G3}', '${P.G3}', '${P.N2}', 'marketplace', false, '2026-11-01 10:00:00+09'),
  ('${ENR.G4}', '${P.G4}', '${P.N2}', 'marketplace', false, '2026-11-01 10:00:00+09');
insert into public.lesson_products (id, trainer_id, lesson_type, ticket_type, session_count, price, duration_min, active) values
  ('${PROD.N}', '${P.N}', 'private', 'regular', 4, 200000, 50, true),
  ('${PROD.N2}', '${P.N2}', 'private', 'regular', 4, 200000, 50, true),
  ('${PROD.END}', '${P.ENDONLY}', 'private', 'regular', 4, 200000, 50, true);
insert into public.tickets (id, enrollment_id, product_id, lesson_type, ticket_type, total_sessions, remaining_sessions,
  price_paid, fee_rate, valid_until, status, end_reason) values
  ('${b(51)}', '${ENR.E}', '${PROD.N}', 'private', 'regular', 4, 4, 200000, 0.08, '2027-11-01', 'active', null),
  ('${b(52)}', '${ENR.G1}', '${PROD.N}', 'private', 'regular', 4, 4, 200000, 0.08, '2027-11-01', 'active', null),
  ('${b(53)}', '${ENR.C}', '${PROD.N}', 'private', 'regular', 4, 4, 200000, 0.08, '2027-11-01', 'waiting_schedule', null),
  ('${b(54)}', '${ENR.H}', '${PROD.N}', 'private', 'regular', 4, 0, 200000, 0.08, '2027-11-01', 'ended', 'used_up'),
  ('${b(55)}', '${ENR.A}', null, 'private', 'regular', 8, 8, 0, null, '2027-12-14', 'active', null),
  ('${b(56)}', '${ENR.I}', '${PROD.END}', 'private', 'regular', 4, 0, 200000, 0.08, '2027-11-01', 'ended', 'used_up'),
  ('${b(57)}', '${ENR.G3}', '${PROD.N2}', 'private', 'regular', 4, 4, 200000, 0.08, '2027-11-01', 'active', null),
  ('${b(58)}', '${ENR.G4}', '${PROD.N2}', 'private', 'regular', 4, 4, 200000, 0.08, '2027-11-01', 'active', null);

-- #84 전에 손으로 만든 N 방과 G1의 나간 행(채우기가 건드리면 안 된다)
insert into public.chat_rooms (type, trainer_id) values ('group', '${P.N}');
insert into public.chat_members (room_id, user_id, member_role, joined_at)
select id, '${P.N}', 'admin', '2026-11-01 10:00:00+09' from public.chat_rooms where trainer_id = '${P.N}';
insert into public.chat_members (room_id, user_id, member_role, joined_at)
select id, '${P.G1}', 'member', '2026-11-01 10:00:00+09' from public.chat_rooms where trainer_id = '${P.N}';
update public.chat_members set left_at = '${G1_LEFT_AT}', left_reason = 'self' where user_id = '${P.G1}';

-- #84 전에 만든 N2 방: 트레이너 admin과 G3만 있고 G4는 없다
insert into public.chat_rooms (id, type, trainer_id) values ('${ROOM_N2}', 'group', '${P.N2}');
insert into public.chat_members (room_id, user_id, member_role, joined_at) values
  ('${ROOM_N2}', '${P.N2}', 'admin', '2026-11-01 10:00:00+09'),
  ('${ROOM_N2}', '${P.G3}', 'member', '2026-11-01 10:00:00+09');
`;

type Row = {
  trainer_id: string;
  user_id: string;
  member_role: string;
  joined_at: string;
  left_at: string | null;
  left_reason: string | null;
};

describe("한 번 채우기 [CHAT-01, CHAT-02, CHAT-03] 이미 끝나지 않은 수강권이 있는 학생의 방·참여 행", () => {
  let db: PGlite;
  let before: Row[];
  let after: Row[];
  let roomCount: Record<string, number>;

  const rows = async () =>
    (
      await db.query<Row>(
        `select r.trainer_id::text, m.user_id::text, m.member_role::text, m.joined_at::text, m.left_at::text, m.left_reason::text
         from public.chat_members m join public.chat_rooms r on r.id = m.room_id
         where r.type = 'group' order by r.trainer_id, m.user_id`,
      )
    ).rows;

  beforeAll(async () => {
    const { before: pre, after: post } = splitMigrations();
    db = new PGlite();
    await applyFiles(db, [SHIM, ...pre]);
    try {
      await db.exec(BEFORE_84_SQL);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`#84 전 상태를 넣지 못했다(준비 데이터 문제): ${message}`, { cause: error });
    }
    before = await rows();
    await applyFiles(db, post);
    after = await rows();
    const counts = await db.query<{ trainer_id: string; n: number }>(
      `select trainer_id::text, count(*)::int as n from public.chat_rooms where type = 'group' group by trainer_id`,
    );
    roomCount = Object.fromEntries(counts.rows.map((r) => [r.trainer_id, r.n]));
  });
  afterAll(async () => {
    await db?.close();
  });

  const find = (list: Row[], trainer: string, user: string) =>
    list.find((r) => r.trainer_id === trainer && r.user_id === user) ?? null;

  it("CHAT-01: #84 마이그레이션 뒤에 실행할 마이그레이션이 있다(#84 마이그레이션이 생겼다)", () => {
    expect(splitMigrations().after.length).toBeGreaterThan(0);
  });

  it("CHAT-02: 방이 있던 트레이너(N)의 active·waiting_schedule 학생에게 참여 행이 생기고 방은 하나 그대로다", () => {
    expect(roomCount[P.N]).toBe(1);
    expect(find(after, P.N, P.E)).toMatchObject({
      member_role: "member",
      left_at: null,
      left_reason: null,
    });
    expect(find(after, P.N, P.C)).toMatchObject({
      member_role: "member",
      left_at: null,
      left_reason: null,
    });
  });

  it("CHAT-03: 이미 참여 행이 있는 학생(나간 G1)과 트레이너 admin 행은 건드리지 않는다", () => {
    expect(find(after, P.N, P.G1)).toEqual(find(before, P.N, P.G1));
    expect(find(after, P.N, P.G1)?.left_reason).toBe("self");
    expect(find(after, P.N, P.N)).toEqual(find(before, P.N, P.N));
  });

  it("CHAT-03: 끝난 수강권만 있는 학생(H)에게는 참여 행을 만들지 않는다", () => {
    expect(find(after, P.N, P.H)).toBeNull();
  });

  it("CHAT-01·PLT-03: 방이 없던 파일럿 트레이너(상품 없는 수강권)에게 방과 admin·학생 member 행이 생긴다", () => {
    expect(roomCount[P.PILOT]).toBe(1);
    expect(find(after, P.PILOT, P.PILOT)).toMatchObject({ member_role: "admin", left_at: null });
    expect(find(after, P.PILOT, P.A)).toMatchObject({ member_role: "member", left_at: null });
  });

  it("CHAT-01: 끝난 수강권만 있는 트레이너에게는 방을 만들지 않는다", () => {
    expect(roomCount[P.ENDONLY]).toBeUndefined();
    expect(after.filter((r) => r.trainer_id === P.ENDONLY)).toEqual([]);
  });

  it("CHAT-02: 방이 있던 N2에는 빠진 학생(G4)만 더하고 있던 행(admin, G3)은 그대로 둔다", () => {
    expect(roomCount[P.N2]).toBe(1);
    expect(find(after, P.N2, P.N2)).toEqual(find(before, P.N2, P.N2));
    expect(find(after, P.N2, P.G3)).toEqual(find(before, P.N2, P.G3));
    expect(find(after, P.N2, P.G4)).toMatchObject({ member_role: "member", left_at: null });
  });

  it("CHAT-01: 채우기 결과 단체 채팅방의 행 수가 정확하다(N 4 · N2 3 · PILOT 2)", () => {
    const count = (t: string) => after.filter((r) => r.trainer_id === t).length;
    expect([count(P.N), count(P.N2), count(P.PILOT)]).toEqual([4, 3, 2]);
  });
});
