// 인수 테스트: 이슈 #80 — 공통(조건 1·2·4·5·6), 절차 문서(조건 26~30), 파일 위치
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
// 파일 이름·입력·결과 컬럼 계약은 80-fixture.ts 머리말.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUPABASE_DIR } from "../helpers/db.ts";
import {
  CL,
  INPUTS,
  OPS,
  type OpsFile,
  READ_FILES,
  RP,
  RP41,
  TR,
  U,
  WRITE_FILES,
  createOps80Db,
  describeRun,
  digest,
  inputLines,
  opsDoc,
  opsSql,
  piiValues,
  runSql,
  scenario,
  stopped,
} from "./80-fixture.ts";
import { SEED } from "./80-fixture.ts";

const REPO_DIR = join(SUPABASE_DIR, "..");
const ALL_FILES: OpsFile[] = Object.values(OPS);

/** 파일마다 성공하는 입력(준비 데이터 기준) */
const OK_INPUT: Record<OpsFile, Record<string, string>> = {
  "admin-account.sql": {},
  "trainers-pending.sql": {},
  "trainer-approve.sql": { link_slug: TR.P_OK.slug },
  "pilot-on.sql": { link_slug: TR.A.slug },
  "pilot-off.sql": { link_slug: TR.A_PILOT.slug },
  "reports-open.sql": {},
  "report-resolve.sql": { report_id: RP.MSG_B, action: "restrict", reason: "큐에이팔공 제한 사유" },
  "restriction-lift.sql": { user_id: U.SG },
  "reviewer-cleanup.sql": { user_id: CL.S },
};
/** admin-account는 활성 운영자가 없어야 성공한다 */
const PREPARE: Partial<Record<OpsFile, string>> = {
  "admin-account.sql": `update public.users set status = 'withdrawn' where id = '${SEED.admin}'`,
};

/** 입력 형식이 틀린 경우(조건 1) */
const BAD_INPUT: [OpsFile, string, Record<string, string>][] = [
  ["trainer-approve.sql", "link_slug ''", { link_slug: "" }],
  ["pilot-on.sql", "link_slug ''", { link_slug: "" }],
  ["pilot-off.sql", "link_slug ''", { link_slug: "" }],
  ["report-resolve.sql", "report_id가 uuid가 아님", { report_id: "not-a-uuid", action: "none" }],
  ["report-resolve.sql", "action ''", { report_id: RP41.USER_H, action: "" }],
  ["report-resolve.sql", "action 없음", { report_id: RP41.USER_H }],
  ["report-resolve.sql", "report_id 없음", { action: "none" }],
  ["restriction-lift.sql", "user_id가 uuid가 아님", { user_id: "abc" }],
  ["restriction-lift.sql", "user_id ''", { user_id: "" }],
  ["reviewer-cleanup.sql", "user_id가 uuid가 아님", { user_id: "abc" }],
  ["reviewer-cleanup.sql", "user_id ''", { user_id: "" }],
];

// ===========================================================================
// 파일 위치·형식 (정적 검사)
// ===========================================================================

describe("#80 파일 위치 [ADM-01, ADM-03, ADM-04] supabase/ops/에 정해진 파일이 있고 로컬 reset·CI가 부르지 않는다", () => {
  for (const file of ALL_FILES) {
    it(`[ADM-01, ADM-03, ADM-04] supabase/ops/${file}이 있다`, () => {
      expect(opsSql(file).length).toBeGreaterThan(0);
    });
  }
  it("[ADM-01] 로컬 DB 준비(db.ts·reset-local-db.ts), config.toml, package.json, CI 워크플로가 ops 파일을 부르지 않는다", () => {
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
      for (const file of ALL_FILES) expect(text.includes(file), `${place}: ${file}`).toBe(false);
      expect(text.includes("supabase/ops"), place).toBe(false);
    }
  });
  it("[ADM-01] ops 파일 머리말(첫 20줄)에 '테스트 프로젝트 전용'이 없다(#63·#71 더미 파일 찾기와 겹치지 않게)", () => {
    for (const file of ALL_FILES) {
      const head = opsSql(file).split("\n").slice(0, 20).join("\n");
      expect(head.includes("테스트 프로젝트 전용"), file).toBe(false);
    }
  });
});

describe("#80 조건 1·2 [ADM-01, ADM-03, ADM-04] 쓰기 파일의 형식: 입력은 set local, DO 블록 하나, pg_temp만", () => {
  for (const file of WRITE_FILES) {
    it(`[ADM-01, ADM-03, ADM-04] ${file}: DO 블록이 정확히 1개, begin·commit·rollback 줄 없음, public·private에 함수·표를 만들지 않는다`, () => {
      const sql = opsSql(file);
      const code = sql.replace(/--[^\n]*/g, "");
      expect(code.match(/^\s*do\s+(\$\w*\$|')/gim)?.length ?? 0).toBe(1);
      expect(code).not.toMatch(/^\s*(begin|commit|rollback|start\s+transaction)\s*;/gim);
      expect(code).not.toMatch(
        /create\s+(or\s+replace\s+)?(function|procedure|table|view|schema|trigger|type)\s+(?!pg_temp\.)/i,
      );
    });
  }
  for (const file of WRITE_FILES) {
    for (const name of INPUTS[file]) {
      it(`[ADM-01, ADM-03, ADM-04] ${file}: 입력 vocals.${name}을 current_setting으로 읽는다`, () => {
        expect(opsSql(file)).toMatch(new RegExp(`current_setting\\(\\s*'vocals\\.${name}'`));
      });
    }
  }
  it("[ADM-01, ADM-03, ADM-04] 조회 파일은 DB를 바꾸는 문장(insert·update·delete·DO)이 없다", () => {
    for (const file of READ_FILES) {
      const code = opsSql(file).replace(/--[^\n]*/g, "");
      expect(code, file).not.toMatch(
        /\b(insert\s+into|update\s+\w+(\.\w+)?\s+set|delete\s+from|truncate)\b/i,
      );
      expect(code, file).not.toMatch(/^\s*do\s+/im);
    }
  });
});

// ===========================================================================
// 실행 판정
// ===========================================================================

describe("#80 공통 실행 판정", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await createOps80Db();
  }, 120_000);
  afterAll(async () => {
    await db?.close();
  });

  describe("#80 조건 1 [ADM-01, ADM-03, ADM-04] 입력이 없거나 형식이 틀리면 아무 행도 바꾸지 않고 오류로 멈춘다", () => {
    for (const file of WRITE_FILES.filter((f) => INPUTS[f].length > 0)) {
      it(`[ADM-01, ADM-03, ADM-04] (멈춤) ${file}: 입력 줄 없이 실행 → 오류, DB 그대로`, async () => {
        const sql = opsSql(file);
        await scenario(db, async () => {
          const before = await digest(db);
          const run = await runSql(db, sql);
          expect(stopped(run), describeRun(run)).toBe(true);
          expect(await digest(db)).toEqual(before);
        });
      });
    }
    for (const [file, name, input] of BAD_INPUT) {
      it(`[ADM-01, ADM-03, ADM-04] (멈춤) ${file}: ${name} → 오류, DB 그대로`, async () => {
        const sql = opsSql(file);
        await scenario(db, async () => {
          const before = await digest(db);
          const run = await runSql(db, sql, input);
          expect(stopped(run), describeRun(run)).toBe(true);
          expect(await digest(db)).toEqual(before);
        });
      });
    }
  });

  describe("#80 조건 2·6 [ADM-01, ADM-03, ADM-04] 성공 실행: public·private에 함수·표가 늘지 않고, 끝에 바뀐 행을 결과 표로 보여 준다", () => {
    for (const file of WRITE_FILES) {
      it(`[ADM-01, ADM-03, ADM-04] (허용) ${file}`, async () => {
        const sql = opsSql(file);
        await scenario(db, async () => {
          if (PREPARE[file]) await db.exec(PREPARE[file] as string);
          const objects = `select (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private'))
                               || '/' || (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'private'))
                               || '/' || (select count(*) from pg_namespace where nspname not like 'pg_temp%' and nspname not like 'pg_toast_temp%') as v`;
          const before = (await db.query<{ v: string }>(objects)).rows[0]?.v;
          const run = await runSql(db, sql, OK_INPUT[file]);
          expect(run.error, describeRun(run)).toBeNull();
          expect((await db.query<{ v: string }>(objects)).rows[0]?.v).toBe(before);
          expect(run.last.length, "결과 표").toBeGreaterThan(0);
        });
      });
    }
  });

  describe("#80 조건 5 [ADM-01, ADM-03, ADM-04] 같은 입력으로 두 번 실행하면 두 번째는 아무것도 바꾸지 않고 오류로 멈춘다", () => {
    for (const file of WRITE_FILES) {
      it(`[ADM-01, ADM-03, ADM-04] (멈춤) ${file} 두 번째 실행`, async () => {
        const sql = opsSql(file);
        await scenario(db, async () => {
          if (PREPARE[file]) await db.exec(PREPARE[file] as string);
          const first = await runSql(db, sql, OK_INPUT[file]);
          expect(first.error, describeRun(first)).toBeNull();
          const after1 = await digest(db);
          const second = await runSql(db, sql, OK_INPUT[file]);
          expect(stopped(second), describeRun(second)).toBe(true);
          expect(await digest(db)).toEqual(after1);
        });
      });
    }
  });

  describe("#80 조건 4 [AUTH-06] 어느 파일의 결과 표·notice·오류 메시지에도 개인정보 값이 나오지 않는다", () => {
    const runs: [string, OpsFile, Record<string, string>, (string | undefined)?][] = [
      ...ALL_FILES.map((f): [string, OpsFile, Record<string, string>, (string | undefined)?] => [
        "성공",
        f,
        OK_INPUT[f],
        PREPARE[f],
      ]),
      ...BAD_INPUT.map(
        ([f, name, input]): [string, OpsFile, Record<string, string>, (string | undefined)?] => [
          name,
          f,
          input,
        ],
      ),
      ["멈춤: 운영자 이미 있음", OPS.adminAccount, {}],
      ["멈춤: display_name 없음", OPS.trainerApprove, { link_slug: TR.P_NONAME.slug }],
      ["멈춤: 이미 승인", OPS.trainerApprove, { link_slug: TR.A.slug }],
      ["멈춤: pending 지정", OPS.pilotOn, { link_slug: TR.P_OK.slug }],
      ["멈춤: 파일럿 아님", OPS.pilotOff, { link_slug: TR.A.slug }],
      [
        "멈춤: 이미 제한 중",
        OPS.reportResolve,
        { report_id: RP41.DM2_MSG, action: "restrict", reason: "큐에이팔공 사유" },
      ],
      ["성공: hide", OPS.reportResolve, { report_id: RP41.R1_MSG, action: "hide" }],
      ["멈춤: 제한 중 아님", OPS.restrictionLift, { user_id: U.SA }],
      ["멈춤: 본인인증 계정", OPS.reviewerCleanup, { user_id: CL.V }],
      ["성공: 트레이너 정리", OPS.reviewerCleanup, { user_id: CL.T }],
      ["멈춤: approved 트레이너 정리", OPS.reviewerCleanup, { user_id: CL.TA }],
      [
        "멈춤: 이어진 행",
        OPS.reviewerCleanup,
        { user_id: CL.S },
        `insert into public.blocks (blocker_id, blocked_id) values ('${CL.S}', '${U.SA}')`,
      ],
    ];
    let pii: string[] = [];
    beforeAll(async () => {
      pii = await piiValues(db);
    });
    it("준비 상태 확인: 개인정보 값 목록에 seed·준비 데이터 값이 들어 있다", () => {
      expect(pii).toEqual(
        expect.arrayContaining([
          "가짜학생일",
          "01000000001",
          "dummy-identity-key-student-1",
          "student1@example.test",
        ]),
      );
      expect(pii).toEqual(
        expect.arrayContaining([
          "000-80-00801",
          "qa80-seller-801",
          "큐에이팔공실명10",
          "qa80-identity-key-10",
        ]),
      );
    });
    runs.forEach(([name, file, input, prepare]) => {
      it(`[AUTH-06] ${file} — ${name}`, async () => {
        const sql = opsSql(file);
        await scenario(db, async () => {
          if (prepare) await db.exec(prepare);
          const run = await runSql(db, sql, input);
          const leaked = pii.filter((v) => run.text.includes(v));
          expect(leaked, describeRun(run)).toEqual([]);
        });
      });
    });
  });
});

describe("#80 조건 2 [ADM-01, ADM-03, ADM-04] SQL 편집기처럼 한 번에 실행할 때 뒤에서 실패하면 아무 행도 남지 않는다", () => {
  // 명시적 begin 없이(SQL 편집기·psql --single-transaction처럼 한 번에 보낸 여러 문장) 파일 뒤에 실패하는 문장을 붙인다.
  // 파일이 중간에 commit하면 앞의 변경이 남는다.
  let db: PGlite;
  beforeAll(async () => {
    db = await createOps80Db();
  }, 120_000);
  afterAll(async () => {
    await db?.close();
  });
  for (const file of WRITE_FILES) {
    it(`[ADM-01, ADM-03, ADM-04] ${file} + 뒤에서 실패 → DB 그대로`, async () => {
      const sql = opsSql(file);
      const before = await digest(db);
      let failed = false;
      try {
        await db.exec(
          (PREPARE[file] ? `${PREPARE[file]};\n` : "") +
            inputLines(OK_INPUT[file]) +
            sql +
            "\nselect 1 / 0;",
        );
      } catch {
        failed = true;
      }
      if (db.isInTransaction()) await db.exec("rollback");
      expect(failed).toBe(true);
      expect(await digest(db)).toEqual(before);
    });
  }
});

// ===========================================================================
// 절차 문서 (조건 26~30)
// ===========================================================================

describe("#80 조건 26~30 절차 문서 (supabase/ops/README.md 또는 supabase/README.md의 '파일럿 운영' 절)", () => {
  it("[ADM-01, ADM-03, ADM-04] 조건 26: 파일마다 이름·입력이 있고, 순서(조회 → 쓰기 → 결과 확인), SQL 편집기·psql --single-transaction 실행 방법이 있다", () => {
    const doc = opsDoc();
    for (const file of ALL_FILES) expect(doc.includes(file), file).toBe(true);
    for (const name of new Set(Object.values(INPUTS).flat()))
      expect(doc.includes(`vocals.${name}`), name).toBe(true);
    expect(doc).toMatch(/set local vocals\./);
    expect(doc).toMatch(/SQL 편집기/);
    expect(doc).toMatch(/psql[^\n]*--single-transaction|--single-transaction[^\n]*psql/);
    expect(doc).toMatch(/ON_ERROR_STOP=1/);
    expect(doc).toMatch(/조회/);
    expect(doc).toMatch(/결과/);
  });
  it("[ADM-01] 조건 27: 운영 프로젝트 ref 칸과 테스트 프로젝트 vocals-test(ref lzymeasuarakudsbsvpt)를 나란히 적고, 운영 ref가 비어 있으면 운영에 적용하지 않는다고 적는다", () => {
    const doc = opsDoc();
    expect(doc).toMatch(/운영 프로젝트 ref/);
    expect(doc).toMatch(/vocals-test/);
    expect(doc).toMatch(/lzymeasuarakudsbsvpt/);
    expect(doc).toMatch(/비어 있으면[^\n]*적용하지 않는다/);
  });
  it("[ADM-04] 조건 28: 되돌리기 표에 파일럿 지정 ↔ 해제, 이용 제한 ↔ 풀기가 있고, 승인·가리기·신고 처리·계정 정리는 되돌리는 파일이 없다고 적는다", () => {
    const doc = opsDoc();
    const tableLines = doc.split("\n").filter((l) => l.trim().startsWith("|"));
    expect(tableLines.some((l) => l.includes(OPS.pilotOn) && l.includes(OPS.pilotOff))).toBe(true);
    expect(
      tableLines.some((l) => l.includes(OPS.reportResolve) && l.includes(OPS.restrictionLift)),
    ).toBe(true);
    expect(doc).toMatch(/되돌리는 파일이 없/);
    for (const word of ["승인", "가리기", "신고 처리", "계정 정리"])
      expect(doc.includes(word), word).toBe(true);
  });
  it("[AUTH-06] 조건 29: 입력에 실명·전화번호·이메일을 쓰지 않기, 결과 화면 캡처 금지, 실패하면 다시 시도·파일 수정 없이 오류 메시지를 팀장에게, 테이블 편집기 금지", () => {
    const doc = opsDoc();
    for (const word of [
      "실명",
      "전화번호",
      "이메일",
      "캡처",
      "팀장",
      "테이블 편집기",
      "오류 메시지",
    ]) {
      expect(doc.includes(word), word).toBe(true);
    }
  });
  it("[ADM-04] 조건 30: 운영자 계정·신고 처리·계정 정리 파일도 운영 ref가 정해진 뒤 PM이 운영 DB에 적용한다(PM 승인 2026-12-10)", () => {
    const doc = opsDoc();
    expect(doc).toMatch(/2026-12-10/);
    expect(doc).toMatch(/PM/);
    const lines = doc.split("\n").filter((l) => l.includes("2026-12-10"));
    const joined = lines.join("\n");
    for (const word of ["운영자 계정", "신고 처리", "계정 정리"])
      expect(joined.includes(word), word).toBe(true);
  });
});
