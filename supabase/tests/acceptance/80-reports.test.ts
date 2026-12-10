// 인수 테스트: 이슈 #80 — 처리자 운영자(조건 3), 신고 조회·처리(16~19), 이용 제한 풀기(20·21)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
// 파일 이름·입력·결과 컬럼 계약은 80-fixture.ts 머리말. 모든 실행은 scenario 안에서 하고 끝나면 되돌린다.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  M,
  MISSING_ID,
  OPS,
  REPORTER,
  RP,
  RP41,
  RS45,
  RV,
  SEED,
  TK,
  U,
  U45,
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
import { ROOM } from "./80-fixture.ts";

let db: PGlite;

beforeAll(async () => {
  db = await createOps80Db();
}, 120_000);
afterAll(async () => {
  await db?.close();
});

const reportRow = (id: string) => ({ "public.reports": `id = '${id}'` });
const reportStatus = (id: string) =>
  scalar<string>(
    db,
    `select status::text || '/' || coalesce(handled_by::text, '-') as v from public.reports where id = '${id}'`,
  );

// ===========================================================================
// 준비 상태 확인
// ===========================================================================

describe("#80 준비 상태 확인 (ADM-04)", () => {
  it("열린 신고·대상 상태가 준비 데이터대로다", async () => {
    const r = await db.query<{ id: string; status: string }>(
      `select id::text, status::text from public.reports where id = any($1::uuid[])`,
      [[...Object.values(RP), RP41.DM2_MSG, RP41.R1_MSG, RP41.USER_H, RP41.RV1]],
    );
    const got = Object.fromEntries(r.rows.map((x) => [x.id, x.status]));
    for (const id of [...Object.values(RP), RP41.DM2_MSG, RP41.R1_MSG, RP41.USER_H])
      expect(got[id], id).toBe("open");
    expect(got[RP41.RV1]).toBe("resolved");
    expect(
      await scalar(
        db,
        `select count(*)::int as v from public.messages where id = '${RP.MSG_GONE}'`,
      ),
    ).toBe(0);
    expect(
      await scalar(
        db,
        `select (hidden_by is not null) as v from public.messages where id = '${M.R1_HIDDEN}'`,
      ),
    ).toBe(true);
    expect(await scalar(db, `select hidden as v from public.reviews where id = '${RV.RV2}'`)).toBe(
      true,
    );
    expect(await scalar(db, `select hidden as v from public.reviews where id = '${RV.RV1}'`)).toBe(
      false,
    );
    expect(
      await scalar(
        db,
        `select (hidden_by is null) as v from public.messages where id = '${M.R1_G}'`,
      ),
    ).toBe(true);
    // 제한 중: 학생G(RS.G). 제한 중 아님: 학생H(풀린 줄만), 학생A, 학생B
    const restricted = await db.query<{ user_id: string }>(
      `select user_id::text from public.user_restrictions where lifted_at is null`,
    );
    const ids = restricted.rows.map((x) => x.user_id);
    expect(ids).toContain(U.SG);
    for (const id of [U.SH, U.SA, U.SB]) expect(ids).not.toContain(id);
    expect(
      await scalar(
        db,
        `select count(*)::int as v from public.users where role = 'admin' and status = 'active'`,
      ),
    ).toBe(1);
  });
  it("학생B는 지금 방2에 메시지를 보낼 수 있고, 출석 기록이 있으면 T2 후기를 쓸 수 있다(조건 21 허용 상태)", async () => {
    await scenario(db, async () => {
      expect(await sendMessageAsServer("준비 확인")).toBeNull();
      expect(await writeReviewAsServer()).toBeNull();
    });
  });
});

// 서버(service_role)가 학생B 메시지를 방2에 넣는다
const NEW_MSG = "00000000-0000-4000-8080-0000000000e1";
const NEW_REVIEW = "00000000-0000-4000-8080-0000000000e2";
async function sendMessageAsServer(body: string) {
  return tryExec(
    db,
    `set local role service_role;
     insert into public.messages (id, room_id, sender_id, kind, body) values ('${NEW_MSG}', '${ROOM.R2}', '${U.SB}', 'text', '${body}');
     reset role;`,
  ).finally(async () => {
    await db.exec("reset role");
  });
}
// 학생B의 T2 회차(TK.B)를 출석으로 바꾸고 후기를 쓴다(#45 reviewForSBOnT2와 같다)
async function writeReviewAsServer() {
  return tryExec(
    db,
    `set local role service_role;
     update public.session_attendees set attendance = 'present', deducted = true, session_amount = 40000,
            checked_at = '2026-12-04 21:00:00+09' where ticket_id = '${TK.B}';
     insert into public.reviews (id, trainer_id, student_id, ticket_id, body)
     values ('${NEW_REVIEW}', '${U.T2}', '${U.SB}', '${TK.B}', '큐에이팔공 학생B 후기');
     reset role;`,
  ).finally(async () => {
    await db.exec("reset role");
  });
}

// ===========================================================================
// 조건 3: 처리자 운영자
// ===========================================================================

describe("#80 조건 3 [ADM-04] 처리자 = 탈퇴하지 않은 role admin 정확히 1명", () => {
  const files: [string, string, Record<string, string>][] = [
    ["신고 처리(none)", OPS.reportResolve, { report_id: RP41.USER_H, action: "none" }],
    ["신고 처리(hide)", OPS.reportResolve, { report_id: RP41.R1_MSG, action: "hide" }],
    [
      "신고 처리(restrict)",
      OPS.reportResolve,
      { report_id: RP.MSG_B, action: "restrict", reason: "큐에이팔공 제한 사유" },
    ],
    ["제한 풀기", OPS.restrictionLift, { user_id: U.SG }],
  ];
  for (const [name, file, input] of files) {
    it(`[ADM-04] (멈춤) ${name}: 활성 운영자 0명이면 "지금 0명" 오류, DB 그대로`, async () => {
      const sql = opsSql(file as typeof OPS.reportResolve);
      await scenario(db, async () => {
        await db.exec(`update public.users set status = 'withdrawn' where id = '${SEED.admin}'`);
        const before = await digest(db);
        const run = await runSql(db, sql, input);
        expect(stopped(run), describeRun(run)).toBe(true);
        expect(run.error?.message).toMatch(/지금 0명/);
        expect(await digest(db)).toEqual(before);
      });
    });
    it(`[ADM-04] (멈춤) ${name}: 활성 운영자 2명이면 "지금 2명" 오류, DB 그대로`, async () => {
      const sql = opsSql(file as typeof OPS.reportResolve);
      await scenario(db, async () => {
        await db.exec(`update public.users set status = 'active' where id = '${U45.ADMIN2}'`);
        const before = await digest(db);
        const run = await runSql(db, sql, input);
        expect(stopped(run), describeRun(run)).toBe(true);
        expect(run.error?.message).toMatch(/지금 2명/);
        expect(await digest(db)).toEqual(before);
      });
    });
    it(`[ADM-04] (허용 짝) ${name}: 탈퇴한 운영자가 있어도 활성 1명이면 진행하고 처리자는 그 1명이다`, async () => {
      const sql = opsSql(file as typeof OPS.reportResolve);
      await scenario(db, async () => {
        // 운영자2(탈퇴)를 남겨 둔 채 seed 운영자를 탈퇴시키고 운영자2를 활성으로: 활성은 운영자2 1명
        await db.exec(`update public.users set status = 'withdrawn' where id = '${SEED.admin}'`);
        await db.exec(`update public.users set status = 'active' where id = '${U45.ADMIN2}'`);
        const run = await runSql(db, sql, input);
        expect(run.error, describeRun(run)).toBeNull();
        const handlers = await db.query<{ v: string }>(
          `select handled_by::text as v from public.reports where handled_by is not null and id = '${input.report_id ?? MISSING_ID}'
           union all select hidden_by::text from public.messages where id = '${M.R1_G}' and hidden_by is not null
           union all select restricted_by::text from public.user_restrictions where user_id = '${U.SB}' and lifted_at is null
           union all select lifted_by::text from public.user_restrictions where id = '${RS45.G}' and lifted_by is not null`,
        );
        expect(handlers.rows.length).toBeGreaterThan(0);
        for (const h of handlers.rows) expect(h.v).toBe(U45.ADMIN2);
      });
    });
  }
});

// ===========================================================================
// 조건 16: 열린 신고 조회
// ===========================================================================

describe("#80 조건 16 [ADM-04, ADM-07] 열린 신고 조회 파일", () => {
  type Row = Record<string, unknown>;
  let rows: Row[] = [];
  let text = "";
  let unchanged = false;
  beforeAll(async () => {
    const sql = opsSql(OPS.reportsOpen);
    await scenario(db, async () => {
      const before = await digest(db);
      const run = await runSql(db, sql);
      if (run.error) throw new Error(describeRun(run));
      rows = run.last;
      text = run.text;
      unchanged = JSON.stringify(await digest(db)) === JSON.stringify(before);
    });
  });
  const byId = (id: string) => rows.find((r) => r.report_id === id);

  it("[ADM-04] open 신고만 오래된 순으로, 계약한 컬럼으로 보여 주고 DB를 바꾸지 않는다", async () => {
    const open = await db.query<{ id: string }>(
      `select id::text from public.reports where status = 'open'`,
    );
    expect(rows.map((r) => r.report_id).sort()).toEqual(open.rows.map((r) => r.id).sort());
    expect(byId(RP41.RV1)).toBeUndefined();
    const times = rows.map((r) => new Date(r.reported_at as string).getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(Object.keys(rows[0] ?? {})).toEqual(
      expect.arrayContaining([
        "report_id",
        "reporter_id",
        "target_type",
        "target_id",
        "reason",
        "reported_at",
        "room_type",
        "message_kind",
        "body",
        "has_image",
        "hidden",
        "owner_id",
        "owner_nickname",
        "owner_role",
        "owner_restricted",
        "target_missing",
      ]),
    );
    expect(unchanged).toBe(true);
  });
  it("[ADM-04, ADM-07] 메시지 신고: 방 종류·kind·body·사진 있는지·가려졌는지, 보낸 사람 id·닉네임·제한 중인지", async () => {
    const group = await db.query<{ body: string; nickname: string }>(
      `select m.body, u.nickname from public.messages m join public.users u on u.id = m.sender_id where m.id = '${M.R1_G}'`,
    );
    expect(byId(RP41.R1_MSG)).toMatchObject({
      target_type: "message",
      target_id: M.R1_G,
      room_type: "group",
      message_kind: "text",
      body: group.rows[0]?.body,
      has_image: false,
      hidden: false,
      owner_id: U.SG,
      owner_nickname: group.rows[0]?.nickname,
      owner_restricted: true,
      target_missing: false,
    });
    expect(byId(RP41.DM2_MSG)).toMatchObject({
      room_type: "direct",
      owner_id: U.SG,
      owner_restricted: true,
    });
    expect(byId(RP.IMG)).toMatchObject({
      message_kind: "image",
      has_image: true,
      owner_id: U.T1,
      owner_restricted: false,
    });
    expect(byId(RP.MSG_HIDDEN)).toMatchObject({ hidden: true, owner_id: U.SA });
  });
  it("[ADM-04] 후기 신고: body·hidden, 쓴 학생 id·닉네임 / 사용자 신고: 그 사용자 닉네임·역할", async () => {
    const rv1 = await scalar<string>(
      db,
      `select body as v from public.reviews where id = '${RV.RV1}'`,
    );
    const saNick = await scalar<string>(
      db,
      `select nickname as v from public.users where id = '${U.SA}'`,
    );
    expect(byId(RP.REVIEW)).toMatchObject({
      target_type: "review",
      body: rv1,
      hidden: false,
      owner_id: U.SA,
      owner_nickname: saNick,
    });
    expect(byId(RP.REVIEW_HIDDEN)).toMatchObject({ hidden: true });
    const shNick = await scalar<string>(
      db,
      `select nickname as v from public.users where id = '${U.SH}'`,
    );
    expect(byId(RP41.USER_H)).toMatchObject({
      target_type: "user",
      owner_id: U.SH,
      owner_nickname: shNick,
      owner_role: "student",
      owner_restricted: false,
      target_missing: false,
    });
    expect(byId(RP.USER_ADMIN)).toMatchObject({ owner_id: SEED.admin, owner_role: "admin" });
  });
  it("[ADM-04] 대상이 없어진 신고는 target_missing = true", () => {
    expect(byId(RP.MSG_GONE)).toMatchObject({ target_missing: true });
  });
  it("[ADM-07] 신고자는 id만: 신고자 닉네임이 출력에 없다", () => {
    expect(byId(RP.REVIEW)).toMatchObject({ reporter_id: REPORTER.id });
    expect(text.includes(REPORTER.nickname)).toBe(false);
  });
  it("[ADM-07] 신고된 메시지 밖의 대화 내용(같은 방·다른 방 메시지 본문)이 출력에 없다", async () => {
    const r = await db.query<{ body: string }>(
      `select m.body from public.messages m
        where m.body is not null
          and m.id not in (select target_id from public.reports where status = 'open' and target_type = 'message')`,
    );
    const reported = rows.map((x) => String(x.body ?? ""));
    const leaked = r.rows
      .map((x) => x.body)
      .filter((b) => !reported.some((rb) => rb.includes(b)))
      .filter((b) => text.includes(b));
    expect(r.rows.length).toBeGreaterThan(3);
    expect(leaked).toEqual([]);
  });
});

// ===========================================================================
// 조건 17·19: 처리
// ===========================================================================

describe("#80 조건 17·19 [ADM-04, CHAT-07, DM-05, REV-05] 신고 처리 파일: 조치 하나 + resolved, 그 신고·그 대상만 바꾼다", () => {
  it("[ADM-04] none: 신고만 resolved·handled_by 운영자, 다른 행 그대로, 결과로 report_id·status·action·changed_id(null)", async () => {
    const sql = opsSql(OPS.reportResolve);
    await scenario(db, async () => {
      const before = await digest(db, reportRow(RP41.USER_H));
      const run = await runSql(db, sql, { report_id: RP41.USER_H, action: "none" });
      expect(run.error, describeRun(run)).toBeNull();
      expect(await reportStatus(RP41.USER_H)).toBe(`resolved/${SEED.admin}`);
      expect(await digest(db, reportRow(RP41.USER_H))).toEqual(before);
      expect(run.lastFields).toEqual(
        expect.arrayContaining(["report_id", "status", "action", "changed_id"]),
      );
      expect(run.last).toHaveLength(1);
      expect(run.last[0]).toMatchObject({
        report_id: RP41.USER_H,
        status: "resolved",
        action: "none",
        changed_id: null,
      });
    });
  });
  it("[CHAT-07, ADM-04] hide(단체 채팅방 메시지): hidden_by = 운영자. 같은 대상의 다른 열린 신고·다른 메시지·신고자는 그대로", async () => {
    const sql = opsSql(OPS.reportResolve);
    await scenario(db, async () => {
      const ex = { ...reportRow(RP41.R1_MSG), "public.messages": `id = '${M.R1_G}'` };
      const before = await digest(db, ex);
      const run = await runSql(db, sql, { report_id: RP41.R1_MSG, action: "hide" });
      expect(run.error, describeRun(run)).toBeNull();
      expect(
        await scalar(db, `select hidden_by::text as v from public.messages where id = '${M.R1_G}'`),
      ).toBe(SEED.admin);
      expect(await reportStatus(RP41.R1_MSG)).toBe(`resolved/${SEED.admin}`);
      expect(await reportStatus(RP.DUP_R1_G)).toBe("open/-");
      expect(await digest(db, ex)).toEqual(before);
      expect(run.last[0]).toMatchObject({
        report_id: RP41.R1_MSG,
        status: "resolved",
        action: "hide",
        changed_id: M.R1_G,
      });
    });
  });
  it("[DM-05, ADM-04] hide(1:1 대화 메시지): hidden_by = 운영자", async () => {
    const sql = opsSql(OPS.reportResolve);
    await scenario(db, async () => {
      const ex = { ...reportRow(RP41.DM2_MSG), "public.messages": `id = '${M.DM2_G}'` };
      const before = await digest(db, ex);
      const run = await runSql(db, sql, { report_id: RP41.DM2_MSG, action: "hide" });
      expect(run.error, describeRun(run)).toBeNull();
      expect(
        await scalar(
          db,
          `select hidden_by::text as v from public.messages where id = '${M.DM2_G}'`,
        ),
      ).toBe(SEED.admin);
      expect(await digest(db, ex)).toEqual(before);
    });
  });
  it("[REV-05, ADM-04] hide(후기): hidden = true, 후기의 다른 내용·다른 후기는 그대로", async () => {
    const sql = opsSql(OPS.reportResolve);
    await scenario(db, async () => {
      const ex = { ...reportRow(RP.REVIEW), "public.reviews": `id = '${RV.RV1}'` };
      const before = await digest(db, ex);
      const bodyBefore = await scalar(
        db,
        `select body || student_id || trainer_id || ticket_id as v from public.reviews where id = '${RV.RV1}'`,
      );
      const run = await runSql(db, sql, { report_id: RP.REVIEW, action: "hide" });
      expect(run.error, describeRun(run)).toBeNull();
      expect(
        await scalar(db, `select hidden as v from public.reviews where id = '${RV.RV1}'`),
      ).toBe(true);
      expect(
        await scalar(
          db,
          `select body || student_id || trainer_id || ticket_id as v from public.reviews where id = '${RV.RV1}'`,
        ),
      ).toBe(bodyBefore);
      expect(await reportStatus(RP.REVIEW)).toBe(`resolved/${SEED.admin}`);
      expect(await digest(db, ex)).toEqual(before);
      expect(run.last[0]).toMatchObject({ action: "hide", changed_id: RV.RV1 });
    });
  });
  const restrictCases: [string, string, string][] = [
    ["메시지 신고 → 보낸 사람(학생B)", RP.MSG_B, U.SB],
    ["후기 신고 → 쓴 학생(학생A)", RP.REVIEW, U.SA],
    ["사용자 신고 → 그 사용자(학생H, 지난 제한 줄 있음)", RP41.USER_H, U.SH],
  ];
  for (const [name, report, user] of restrictCases) {
    it(`[ADM-04] restrict(${name}): user_restrictions 새 줄(restricted_by = 운영자, 사유 = 입력), 대상 행·다른 제한 줄은 그대로`, async () => {
      const sql = opsSql(OPS.reportResolve);
      await scenario(db, async () => {
        const ex = {
          ...reportRow(report),
          "public.user_restrictions": `user_id = '${user}' and lifted_at is null`,
        };
        const before = await digest(db, ex);
        const run = await runSql(db, sql, {
          report_id: report,
          action: "restrict",
          reason: "큐에이팔공 제한 사유",
        });
        expect(run.error, describeRun(run)).toBeNull();
        const lines = await db.query<{
          reason: string;
          restricted_by: string;
          lifted_by: string | null;
        }>(
          `select reason, restricted_by::text, lifted_by::text from public.user_restrictions where user_id = '${user}' and lifted_at is null`,
        );
        expect(lines.rows).toEqual([
          { reason: "큐에이팔공 제한 사유", restricted_by: SEED.admin, lifted_by: null },
        ]);
        expect(await reportStatus(report)).toBe(`resolved/${SEED.admin}`);
        expect(await digest(db, ex)).toEqual(before);
        expect(run.last[0]).toMatchObject({
          report_id: report,
          status: "resolved",
          action: "restrict",
          changed_id: user,
        });
      });
    });
  }
  it("[ADM-04] (허용 짝) none은 대상이 없어도 처리된다", async () => {
    const sql = opsSql(OPS.reportResolve);
    await scenario(db, async () => {
      const run = await runSql(db, sql, { report_id: RP.MSG_GONE, action: "none" });
      expect(run.error, describeRun(run)).toBeNull();
      expect(await reportStatus(RP.MSG_GONE)).toBe(`resolved/${SEED.admin}`);
    });
  });
});

// ===========================================================================
// 조건 18: 처리 멈춤
// ===========================================================================

describe("#80 조건 18 [ADM-04] 신고 처리 멈춤: 아무것도 바꾸지 않는다", () => {
  const cases: [string, Record<string, string>][] = [
    ["없는 신고 id", { report_id: MISSING_ID, action: "none" }],
    ["이미 처리된 신고", { report_id: RP41.RV1, action: "none" }],
    ["대상 없음 + hide", { report_id: RP.MSG_GONE, action: "hide" }],
    [
      "대상 없음 + restrict",
      { report_id: RP.MSG_GONE, action: "restrict", reason: "큐에이팔공 사유" },
    ],
    ["hide인데 이미 가린 메시지", { report_id: RP.MSG_HIDDEN, action: "hide" }],
    ["hide인데 이미 가린 후기", { report_id: RP.REVIEW_HIDDEN, action: "hide" }],
    ["hide인데 대상이 사용자", { report_id: RP41.USER_H, action: "hide" }],
    [
      "restrict인데 이미 제한 중(학생G)",
      { report_id: RP41.DM2_MSG, action: "restrict", reason: "큐에이팔공 사유" },
    ],
    [
      "restrict인데 대상이 운영자",
      { report_id: RP.USER_ADMIN, action: "restrict", reason: "큐에이팔공 사유" },
    ],
    ["restrict인데 사유 ''", { report_id: RP.MSG_B, action: "restrict", reason: "" }],
    ["restrict인데 사유 공백", { report_id: RP.MSG_B, action: "restrict", reason: "   " }],
    ["restrict인데 사유 없음", { report_id: RP.MSG_B, action: "restrict" }],
    ["없는 조치", { report_id: RP.MSG_B, action: "delete" }],
  ];
  for (const [name, input] of cases) {
    it(`[ADM-04] (멈춤) ${name} → 오류, DB 그대로`, async () => {
      const sql = opsSql(OPS.reportResolve);
      await scenario(db, async () => {
        const before = await digest(db);
        const run = await runSql(db, sql, input);
        expect(stopped(run), describeRun(run)).toBe(true);
        expect(await digest(db)).toEqual(before);
      });
    });
  }
  it("[ADM-04] (허용 짝) 같은 신고들에 none은 처리된다(이미 가림·사용자 대상·제한 중·운영자 대상)", async () => {
    const sql = opsSql(OPS.reportResolve);
    for (const report of [RP.MSG_HIDDEN, RP.REVIEW_HIDDEN, RP41.DM2_MSG, RP.USER_ADMIN]) {
      await scenario(db, async () => {
        const run = await runSql(db, sql, { report_id: report, action: "none" });
        expect(run.error, `${report}: ${describeRun(run)}`).toBeNull();
        expect(await reportStatus(report)).toBe(`resolved/${SEED.admin}`);
      });
    }
  });
});

// ===========================================================================
// 조건 20·21: 이용 제한 풀기
// ===========================================================================

describe("#80 조건 20 [ADM-04] 제한 풀기 파일: 풀리지 않은 줄이 정확히 1개일 때만", () => {
  it("[ADM-04] (허용) 학생G의 제한 줄에 lifted_at·lifted_by(운영자)를 채우고 결과로 user_id·created_at·lifted_at을 보여 준다. 지난 줄은 그대로", async () => {
    const sql = opsSql(OPS.restrictionLift);
    await scenario(db, async () => {
      const ex = { "public.user_restrictions": `id = '${RS45.G}'` };
      const before = await digest(db, ex);
      const run = await runSql(db, sql, { user_id: U.SG });
      expect(run.error, describeRun(run)).toBeNull();
      const row = await db.query<{
        lifted_at: Date | null;
        lifted_by: string | null;
        created_at: Date;
        now: Date;
      }>(
        `select lifted_at, lifted_by::text, created_at, now() as now from public.user_restrictions where id = '${RS45.G}'`,
      );
      const r = row.rows[0] as {
        lifted_at: Date | null;
        lifted_by: string | null;
        created_at: Date;
        now: Date;
      };
      expect(r.lifted_by).toBe(SEED.admin);
      expect(r.lifted_at?.toISOString()).toBe(r.now.toISOString());
      expect(await digest(db, ex)).toEqual(before);
      expect(run.lastFields).toEqual(
        expect.arrayContaining(["user_id", "created_at", "lifted_at"]),
      );
      expect(run.last).toHaveLength(1);
      expect(run.last[0]).toMatchObject({ user_id: U.SG });
      expect(new Date(run.last[0]?.created_at as string).toISOString()).toBe(
        r.created_at.toISOString(),
      );
      expect(new Date(run.last[0]?.lifted_at as string).toISOString()).toBe(r.now.toISOString());
    });
  });
  const cases: [string, string][] = [
    ["풀린 줄만 있음(학생H)", U.SH],
    ["제한 줄 없음(학생A)", U.SA],
    ["없는 user id", MISSING_ID],
  ];
  for (const [name, user] of cases) {
    it(`[ADM-04] (멈춤) ${name} → 오류, DB 그대로`, async () => {
      const sql = opsSql(OPS.restrictionLift);
      await scenario(db, async () => {
        const before = await digest(db);
        const run = await runSql(db, sql, { user_id: user });
        expect(stopped(run), describeRun(run)).toBe(true);
        expect(await digest(db)).toEqual(before);
      });
    });
  }
});

describe("#80 조건 21 [ADM-04] restrict 뒤 그 사용자의 메시지·후기 insert는 실패하고, 풀기 뒤에는 성공한다", () => {
  it("[ADM-04] 학생B: 제한(신고 처리) → 메시지·후기 실패 → 풀기 → 메시지·후기 성공", async () => {
    const resolve = opsSql(OPS.reportResolve);
    const lift = opsSql(OPS.restrictionLift);
    await scenario(db, async () => {
      const r1 = await runSql(db, resolve, {
        report_id: RP.MSG_B,
        action: "restrict",
        reason: "큐에이팔공 제한 사유",
      });
      expect(r1.error, describeRun(r1)).toBeNull();
      expect((await sendMessageAsServer("제한 중"))?.message ?? "").toMatch(/이용 제한/);
      expect((await writeReviewAsServer())?.message ?? "").toMatch(/이용 제한/);

      const r2 = await runSql(db, lift, { user_id: U.SB });
      expect(r2.error, describeRun(r2)).toBeNull();
      expect(await sendMessageAsServer("풀린 뒤")).toBeNull();
      expect(await writeReviewAsServer()).toBeNull();
    });
  });
});
