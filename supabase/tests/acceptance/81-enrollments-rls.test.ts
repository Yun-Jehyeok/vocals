// 인수 테스트: 이슈 #81 트레이너 링크로 학생 합류 — 완료 조건 8(클라이언트는 enrollments를 직접 쓰지 못한다)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #81 완료 조건 8, docs/erd.md 3장 "파일럿 링크 합류"(클라이언트는 트레이너 id·source·pilot_free를 보내지 않는다),
//   #28 enrollments 권한 매트릭스(28-enrollments-payments-tickets.test.ts), PRD PLT-02
//
// #28 매트릭스는 seed 학생·트레이너로 본다. 여기서는 이번 합류의 당사자(수강 관계가 없는 활성 학생 ↔ 파일럿 트레이너)로
// "앱이 서버 함수를 거치지 않고 링크 수강 관계를 직접 만들거나 무료로 바꾸는 길"이 막혀 있는지 본다.
// 또 서버 함수를 DB 함수(rpc)로 만들 때 anon·authenticated가 부를 수 있는 public 함수가 enrollments를 쓰지 않는지 본다
// (erd 3장: 수강 관계는 서버 함수 join-trainer-link가 만든다).
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, asUser } from "../helpers/db.ts";
import { describeRlsMatrix } from "../helpers/rls-matrix.ts";
import { SEED, U81, createBundle81Db } from "./81-fixture.ts";

let db: PGlite;
beforeAll(async () => {
  db = await createBundle81Db();
});
afterAll(async () => {
  await db?.close();
});

const SEED_LINK_ENROLLMENT = "00000000-0000-4000-8002-000000000023"; // 학생1 ↔ 파일럿 13 (trainer_link, pilot_free true)
const SEED_MARKET_ENROLLMENT = "00000000-0000-4000-8002-000000000025"; // 학생2 ↔ 파일럿 13 (marketplace, pilot_free false)

describeRlsMatrix(
  {
    title:
      "#81 완료 조건 8 링크 합류 당사자도 enrollments를 직접 만들거나 고치지 못한다 — PLT-02, PAY-04, MKT-06",
    actors: {
      학생: asUser(U81.STUDENT),
      제한학생: asUser(U81.RESTRICTED),
      파일럿: asUser(U81.PILOT),
      학생2: asUser(SEED.student2),
      운영자: asUser(SEED.admin),
      anon,
    },
    cases: {
      "enrollments:새 링크 합류(학생 → 파일럿, trainer_link·pilot_free)": {
        insert: {
          sql: `insert into public.enrollments (student_id, trainer_id, source, pilot_free)
                values ($1, $2, 'trainer_link', true)`,
          params: [U81.STUDENT, U81.PILOT],
        },
      },
      "enrollments:제한 학생 → 파일럿": {
        insert: {
          sql: `insert into public.enrollments (student_id, trainer_id, source, pilot_free)
                values ($1, $2, 'trainer_link', true)`,
          params: [U81.RESTRICTED, U81.PILOT],
        },
      },
      "enrollments:학생2 ↔ 파일럿 13(marketplace)": {
        update: {
          sql: `update public.enrollments set source = 'trainer_link', pilot_free = true where id = $1`,
          params: [SEED_MARKET_ENROLLMENT],
        },
      },
      "enrollments:학생1 ↔ 파일럿 13(trainer_link)": {
        update: {
          sql: `update public.enrollments set pilot_free = false where id = $1`,
          params: [SEED_LINK_ENROLLMENT],
        },
      },
    },
    rows: [
      [
        "학생",
        "enrollments:새 링크 합류(학생 → 파일럿, trainer_link·pilot_free)",
        "-",
        "deny",
        "-",
        "-",
      ],
      [
        "파일럿",
        "enrollments:새 링크 합류(학생 → 파일럿, trainer_link·pilot_free)",
        "-",
        "deny",
        "-",
        "-",
      ],
      [
        "운영자",
        "enrollments:새 링크 합류(학생 → 파일럿, trainer_link·pilot_free)",
        "-",
        "deny",
        "-",
        "-",
      ],
      [
        "anon",
        "enrollments:새 링크 합류(학생 → 파일럿, trainer_link·pilot_free)",
        "-",
        "deny",
        "-",
        "-",
      ],
      ["제한학생", "enrollments:제한 학생 → 파일럿", "-", "deny", "-", "-"],
      ["학생2", "enrollments:학생2 ↔ 파일럿 13(marketplace)", "-", "-", "deny", "-"],
      ["운영자", "enrollments:학생2 ↔ 파일럿 13(marketplace)", "-", "-", "deny", "-"],
      ["anon", "enrollments:학생2 ↔ 파일럿 13(marketplace)", "-", "-", "deny", "-"],
    ],
  },
  { db: () => db },
);

describe("#81 완료 조건 8 anon·authenticated가 부를 수 있는 public 함수는 enrollments를 쓰지 않는다 — PLT-02", () => {
  it("PLT-02 public 스키마 함수 중 anon·authenticated에 실행 권한이 있는 것의 본문에 enrollments insert·update가 없다", async () => {
    const rows = (
      await db.query<{ name: string }>(`
        select p.oid::regprocedure::text as name
          from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and (has_function_privilege('anon', p.oid, 'execute')
                or has_function_privilege('authenticated', p.oid, 'execute'))
           and p.prosrc ~* '(insert\\s+into|update)\\s+(public\\.)?enrollments\\b'`)
    ).rows;
    expect(rows.map((x) => x.name)).toEqual([]);
  });
});
