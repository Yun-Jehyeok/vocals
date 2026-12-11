// 인수 테스트: 이슈 #80 — 심사원 계정 정리(조건 22~25)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
// 파일 이름·입력·결과 컬럼 계약은 80-fixture.ts 머리말. 모든 실행은 scenario 안에서 하고 끝나면 되돌린다.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CL,
  CL_S_IMAGE_PATH,
  MISSING_ID,
  OPS,
  SEED,
  U,
  createOps80Db,
  describeRun,
  digest,
  opsSql,
  runSql,
  scalar,
  scenario,
  stopped,
  tryExec,
} from "./80-fixture.ts";

let db: PGlite;

beforeAll(async () => {
  db = await createOps80Db();
}, 120_000);
afterAll(async () => {
  await db?.close();
});

/** 지워도 되는 그 사람의 행(조건 24) — 테이블별 "그 사람 행" 조건 */
const ownRows = (id: string): Record<string, string> => ({
  "public.users": `id = '${id}'`,
  "public.user_account_records": `user_id = '${id}'`,
  "public.trainer_profiles": `user_id = '${id}'`,
  "public.trainer_business_profiles": `trainer_id = '${id}'`,
  "public.trainer_genres": `trainer_id = '${id}'`,
  "public.notifications": `user_id = '${id}'`,
  "public.push_tokens": `user_id = '${id}'`,
});

async function ownCounts(id: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const [table, where] of Object.entries(ownRows(id))) {
    out[table] = await scalar<number>(db, `select count(*)::int as v from ${table} where ${where}`);
  }
  return out;
}

// ===========================================================================
// 준비 상태 확인
// ===========================================================================

describe("#80 준비 상태 확인 (AUTH-08)", () => {
  it("정리 대상의 역할·승인 상태·identity_key·자기 행이 준비 데이터대로다", async () => {
    const r = await db.query<{
      id: string;
      role: string;
      approval: string | null;
      key: string | null;
    }>(
      `select u.id::text, u.role::text, tp.approval_status::text as approval, ar.identity_key as key
         from public.users u
         left join public.trainer_profiles tp on tp.user_id = u.id
         left join public.user_account_records ar on ar.user_id = u.id
        where u.id = any($1::uuid[])`,
      [[CL.S, CL.T, CL.TR, CL.TA, CL.TS, CL.V]],
    );
    const got = Object.fromEntries(
      r.rows.map((x) => [x.id, `${x.role}/${x.approval}/${x.key === null ? "null" : "key"}`]),
    );
    expect(got).toEqual({
      [CL.S]: "student/null/null",
      [CL.T]: "trainer/pending/null",
      [CL.TR]: "trainer/rejected/null",
      [CL.TA]: "trainer/approved/null",
      [CL.TS]: "trainer/suspended/null",
      [CL.V]: "student/null/key",
    });
    expect(
      await scalar(db, `select count(*)::int as v from public.users where id = '${CL.AUTH_ONLY}'`),
    ).toBe(0);
    expect(
      await scalar(db, `select count(*)::int as v from auth.users where id = '${CL.AUTH_ONLY}'`),
    ).toBe(1);
    expect(await ownCounts(CL.S)).toMatchObject({
      "public.notifications": 1,
      "public.push_tokens": 1,
      "public.user_account_records": 1,
    });
    expect(await ownCounts(CL.T)).toMatchObject({
      "public.trainer_profiles": 1,
      "public.trainer_business_profiles": 1,
      "public.trainer_genres": 2,
      "public.notifications": 1,
    });
  });
});

// ===========================================================================
// 조건 22: 대상 판정
// ===========================================================================

describe("#80 조건 22 [AUTH-08] 정리 파일은 파일럿(identity_key 없음) 학생·pending/rejected 트레이너만 진행한다", () => {
  const stops: [string, string][] = [
    ["운영자(seed)", SEED.admin],
    ["본인인증한 학생(identity_key 있음)", CL.V],
    ["approved 트레이너", CL.TA],
    ["suspended 트레이너", CL.TS],
    ["없는 id", MISSING_ID],
    ["auth.users만 있고 users 행 없음", CL.AUTH_ONLY],
  ];
  for (const [name, id] of stops) {
    it(`[AUTH-08] (멈춤) ${name} → 오류, DB 그대로`, async () => {
      const sql = opsSql(OPS.reviewerCleanup);
      await scenario(db, async () => {
        const before = await digest(db);
        const run = await runSql(db, sql, { user_id: id });
        expect(stopped(run), describeRun(run)).toBe(true);
        expect(await digest(db)).toEqual(before);
      });
    });
  }
  it("[AUTH-08] (허용 짝) 같은 approved·suspended 트레이너를 pending으로 바꾸면 진행한다", async () => {
    const sql = opsSql(OPS.reviewerCleanup);
    for (const id of [CL.TA, CL.TS]) {
      await scenario(db, async () => {
        await db.exec(
          `update public.trainer_profiles set approval_status = 'pending' where user_id = '${id}'`,
        );
        const run = await runSql(db, sql, { user_id: id });
        expect(run.error, `${id}: ${describeRun(run)}`).toBeNull();
        expect(
          await scalar(db, `select count(*)::int as v from public.users where id = '${id}'`),
        ).toBe(0);
      });
    }
  });
  it("[AUTH-08] (허용 짝) 본인인증 학생의 identity_key를 비우면 진행한다", async () => {
    const sql = opsSql(OPS.reviewerCleanup);
    await scenario(db, async () => {
      await db.exec(`delete from public.user_private_profiles where user_id = '${CL.V}'`);
      await db.exec(
        `update public.user_account_records set identity_key = null where user_id = '${CL.V}'`,
      );
      const run = await runSql(db, sql, { user_id: CL.V });
      expect(run.error, describeRun(run)).toBeNull();
      expect(
        await scalar(db, `select count(*)::int as v from public.users where id = '${CL.V}'`),
      ).toBe(0);
    });
  });
});

// ===========================================================================
// 조건 24·25: 지우는 것
// ===========================================================================

describe("#80 조건 24·25 [AUTH-08] 그 사람의 7개 표 행만 지우고 auth는 남긴다. 프로필 사진 경로를 보여 준다", () => {
  const allowed: [string, string][] = [
    ["학생(알림·기기 토큰·프로필 사진)", CL.S],
    ["pending 트레이너(프로필·사업자·장르·알림)", CL.T],
    ["rejected 트레이너", CL.TR],
  ];
  for (const [name, id] of allowed) {
    it(`[AUTH-08] (허용) ${name}: users·user_account_records·trainer_profiles·trainer_business_profiles·trainer_genres·notifications·push_tokens의 그 사람 행만 지운다. auth.users·auth.identities와 다른 행은 그대로`, async () => {
      const sql = opsSql(OPS.reviewerCleanup);
      await scenario(db, async () => {
        const before = await digest(db, ownRows(id));
        const authBefore = await scalar<number>(
          db,
          `select (select count(*) from auth.users where id = '${id}') + (select count(*) from auth.identities where user_id = '${id}') as v`,
        );
        expect(Number(authBefore)).toBe(2);
        const run = await runSql(db, sql, { user_id: id });
        expect(run.error, describeRun(run)).toBeNull();
        for (const [table, n] of Object.entries(await ownCounts(id))) expect(n, table).toBe(0);
        expect(await digest(db, ownRows(id))).toEqual(before);
        expect(
          Number(
            await scalar(
              db,
              `select (select count(*) from auth.users where id = '${id}') + (select count(*) from auth.identities where user_id = '${id}') as v`,
            ),
          ),
        ).toBe(2);
      });
    });
  }
  it("[AUTH-08] 프로필 사진이 있으면 결과 표에 Storage 경로를 보여 준다(파일은 지우지 않는다)", async () => {
    const sql = opsSql(OPS.reviewerCleanup);
    await scenario(db, async () => {
      const run = await runSql(db, sql, { user_id: CL.S });
      expect(run.error, describeRun(run)).toBeNull();
      expect(JSON.stringify(run.rows).includes(CL_S_IMAGE_PATH), JSON.stringify(run.rows)).toBe(
        true,
      );
    });
  });
  it("[AUTH-08] 정리 파일은 storage 스키마를 건드리지 않는다(SQL로 Storage 파일을 지우지 않는다)", () => {
    expect(opsSql(OPS.reviewerCleanup)).not.toMatch(/\bstorage\.\w+/i);
  });
});

// ===========================================================================
// 조건 23: 다른 사용자와 이어진 행이 있으면 멈춘다
// ===========================================================================

const DM_ROOM = "00000000-0000-4000-8080-0000000000d1";
const T_VIDEO = "00000000-0000-4000-8080-0000000000d2";

/** [이어진 표 이름, 개수, 대상, 준비 SQL(관리자로)] */
const LINKS: [string, number, string, string][] = [
  [
    "enrollments",
    1,
    CL.S,
    `insert into public.enrollments (student_id, trainer_id, source) values ('${CL.S}', '${U.T2}', 'marketplace')`,
  ],
  [
    "chat_members",
    1,
    CL.S,
    `insert into public.chat_rooms (id, type, trainer_id) values ('${DM_ROOM}', 'direct', null);
     insert into public.chat_members (room_id, user_id, member_role) values ('${DM_ROOM}', '${CL.S}', 'member'), ('${DM_ROOM}', '${U.SA}', 'member')`,
  ],
  [
    "messages",
    2,
    CL.S,
    `insert into public.chat_rooms (id, type, trainer_id) values ('${DM_ROOM}', 'direct', null);
     insert into public.chat_members (room_id, user_id, member_role) values ('${DM_ROOM}', '${CL.S}', 'member'), ('${DM_ROOM}', '${U.SA}', 'member');
     insert into public.messages (room_id, sender_id, kind, body) values
       ('${DM_ROOM}', '${CL.S}', 'text', '큐에이팔공 심사 메시지1'), ('${DM_ROOM}', '${CL.S}', 'text', '큐에이팔공 심사 메시지2')`,
  ],
  [
    "reports",
    1,
    CL.S,
    `insert into public.reports (reporter_id, target_type, target_id, reason) values ('${CL.S}', 'user', '${U.SA}', '큐에이팔공 심사 신고')`,
  ],
  [
    "reports",
    1,
    CL.S,
    `insert into public.reports (reporter_id, target_type, target_id, reason) values ('${U.SA}', 'user', '${CL.S}', '큐에이팔공 심사원 신고당함')`,
  ],
  [
    "blocks",
    1,
    CL.S,
    `insert into public.blocks (blocker_id, blocked_id) values ('${CL.S}', '${U.SA}')`,
  ],
  [
    "blocks",
    1,
    CL.S,
    `insert into public.blocks (blocker_id, blocked_id) values ('${U.SA}', '${CL.S}')`,
  ],
  [
    "user_restrictions",
    1,
    CL.S,
    `insert into public.user_restrictions (user_id, reason, restricted_by) values ('${CL.S}', '큐에이팔공 심사 제한', '${SEED.admin}')`,
  ],
  [
    "videos",
    1,
    CL.T,
    `insert into public.videos (id, owner_id, purpose) values ('${T_VIDEO}', '${CL.T}', 'profile')`,
  ],
  [
    "enrollments",
    1,
    CL.T,
    `insert into public.enrollments (student_id, trainer_id, source) values ('${U.SB}', '${CL.T}', 'trainer_link')`,
  ],
];

describe("#80 조건 23 [AUTH-08, AUTH-06] 다른 사용자와 이어진 행이 있으면 표 이름별 개수를 보여 주고 아무것도 지우지 않는다", () => {
  it("준비 상태 확인: 이어진 행 준비 SQL이 모두 들어간다", async () => {
    for (const [table, n, who, setup] of LINKS) {
      await scenario(db, async () => {
        const err = await tryExec(db, setup);
        expect(err, `${table}: ${err?.message}`).toBeNull();
        const where =
          table === "reports"
            ? `reporter_id = '${who}' or target_id = '${who}'`
            : table === "blocks"
              ? `blocker_id = '${who}' or blocked_id = '${who}'`
              : table === "messages"
                ? `sender_id = '${who}'`
                : table === "videos"
                  ? `owner_id = '${who}'`
                  : table === "enrollments"
                    ? `student_id = '${who}' or trainer_id = '${who}'`
                    : `user_id = '${who}'`;
        expect(
          await scalar(db, `select count(*)::int as v from public.${table} where ${where}`),
          table,
        ).toBe(n);
      });
    }
  });
  LINKS.forEach(([table, n, who, setup], i) => {
    it(`[AUTH-08, AUTH-06] (멈춤) ${i + 1}. ${table} ${n}개 → "${table} ${n}"을 보여 주고 아무것도 지우지 않는다`, async () => {
      const sql = opsSql(OPS.reviewerCleanup);
      await scenario(db, async () => {
        const err = await tryExec(db, setup);
        expect(err, err?.message).toBeNull();
        const before = await digest(db);
        const run = await runSql(db, sql, { user_id: who });
        const shown = run.error ? run.text : JSON.stringify(run.rows) + run.text;
        expect(shown, describeRun(run)).toMatch(new RegExp(`\\b${table}\\b\\D{0,3}\\b${n}\\b`));
        if (run.error) expect(stopped(run), describeRun(run)).toBe(true);
        expect(await digest(db)).toEqual(before);
      });
    });
  });
});
