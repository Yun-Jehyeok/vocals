// 인수 테스트: 이슈 #71 트레이너 숙제 흐름 — 완료 조건 A1~A7(DB 권한)과 C12의 DB 부분
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 새 테이블·컬럼·정책 없이 기존 정책·트리거로 통과해야 한다(이슈 #71 A 머리말). 그래서 개발 전에도 통과하는 것이 정상이다.
// 실패하면 정책을 고치지 말고 [질문]으로 올린다.
//
// 사람·회차·숙제는 #35 준비 데이터(createBundle4Db, #32 포함)를 그대로 쓴다.
//   T1 = 트레이너. 회차 LS.A2(1:1 scheduled, 학생A 참여), LS.A_CANCELED(취소), LS.R1A(그룹 R1, 학생G·학생H 참여)
//   T2 = 다른 트레이너. 회차 LS.B1(학생B 참여)
//   숙제 HW1(T1, LS.A1, 대상 학생A, 제출 SUB.A1, 피드백 FB.A1_TEXT), HW2(T1, LS.R1A, 대상 학생G·학생H), HW3(T1, LS.R1A, 대상 학생G만)
// 쓰기 판정은 attemptWrite(제약·트리거·RLS 거부 = reject)로 하고, 거부 칸마다 같은 시도의 허용 짝을 둔다(#28 이후 규칙).
// "트레이너가 만든 숙제"는 준비 작업에서 T1의 JWT로 RLS를 거쳐 만든다(서버로 넣지 않는다).
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, service } from "../helpers/db.ts";
import { attempt, attemptWrite } from "../helpers/rls-matrix.ts";
import type { OpCase } from "../helpers/rls-matrix.ts";
import { FB, HW, LS, SUB, TK, U, createBundle4Db, suspendT1, withdrawT1 } from "./35-fixture.ts";

let db: PGlite;

beforeAll(async () => {
  db = await createBundle4Db();
});
afterAll(async () => {
  await db?.close();
});

const T1 = asUser(U.T1);
const T2 = asUser(U.T2);
const SA = asUser(U.SA);
const SG = asUser(U.SG);
const SH = asUser(U.SH);

// 클라이언트는 homeworks.id를 넣을 수 없다(insert 권한은 session_id·trainer_id·description·due_at만, 마이그레이션 #35).
// 준비 작업에서 만든 숙제 id는 같은 트랜잭션의 설정값 qa71.new_hw에 두고, 시도 SQL은 NEW_HW 식으로 읽는다.
const NEW_HW_SQL = "current_setting('qa71.new_hw')::uuid";

const sel = (sql: string, params: unknown[], setup?: OpCase["setup"]): OpCase =>
  setup ? { sql, params, setup } : { sql, params };

const insertHomework = (sessionId: string, trainerId: string, setup?: OpCase["setup"]): OpCase =>
  sel(
    `insert into public.homeworks (session_id, trainer_id, description, due_at)
     values ($1, $2, '#71 숙제\n설명', '2026-12-10 19:00:00+09')`,
    [sessionId, trainerId],
    setup,
  );
const insertTarget = (homeworkId: string, studentId: string, setup?: OpCase["setup"]): OpCase =>
  sel(
    `insert into public.homework_targets (homework_id, student_id) values ($1, $2)`,
    [homeworkId, studentId],
    setup,
  );
/** 준비 작업이 만든 숙제(qa71.new_hw)에 대상 연결 */
const insertTargetOnNew = (studentId: string, setup: OpCase["setup"]): OpCase =>
  sel(
    `insert into public.homework_targets (homework_id, student_id) values (${NEW_HW_SQL}, $1)`,
    [studentId],
    setup,
  );

/** T1이 자기 JWT로(RLS를 거쳐) R1A 회차에 숙제를 만들고 학생G만 대상으로 연결한 상태 */
async function asT1(tx: Transaction, sql: string, params: unknown[] = []) {
  await tx.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ role: "authenticated", sub: U.T1 }),
  ]);
  await tx.exec("set local role authenticated");
  const result = await tx.query<{ id?: string }>(sql, params);
  await tx.exec("reset role");
  return result.rows[0]?.id;
}
/** T1이 RLS로 숙제를 만들고(돌려받은 id를 qa71.new_hw에 둔다) */
async function t1CreatesHomework(tx: Transaction, sessionId: string, description: string) {
  const id = await asT1(
    tx,
    `insert into public.homeworks (session_id, trainer_id, description, due_at)
     values ($1, $2, $3, '2026-12-12 10:00:00+09') returning id`,
    [sessionId, U.T1, description],
  );
  if (!id) throw new Error("준비 작업: T1이 숙제를 만들지 못했다");
  await tx.query("select set_config('qa71.new_hw', $1, true)", [id]);
}
const t1MadeHomeworkForSG: OpCase["setup"] = async (tx) => {
  await t1CreatesHomework(tx, LS.R1A, "#71 T1이 만든 그룹 숙제\n학생G만");
  await asT1(
    tx,
    `insert into public.homework_targets (homework_id, student_id) values (${NEW_HW_SQL}, $1)`,
    [U.SG],
  );
};

// ===========================================================================
// 준비 상태 확인
// ===========================================================================

describe("#71 준비 상태 확인(서버로 보면 판정 대상 행이 있다)", () => {
  const exists = (sql: string, params: unknown[], setup?: OpCase["setup"]) =>
    attempt(db, service, "select", sel(sql, params, setup));
  it.each([
    [
      "LS.A2 T1 scheduled",
      `select 1 from public.lesson_sessions where id = $1 and trainer_id = $2 and status = 'scheduled'`,
      [LS.A2, U.T1],
    ],
    [
      "LS.A_CANCELED canceled",
      `select 1 from public.lesson_sessions where id = $1 and status = 'canceled'`,
      [LS.A_CANCELED],
    ],
    [
      "LS.R1A 학생H 참여",
      `select 1 from public.session_attendees where session_id = $1 and student_id = $2`,
      [LS.R1A, U.SH],
    ],
    [
      "LS.B1 T2",
      `select 1 from public.lesson_sessions where id = $1 and trainer_id = $2`,
      [LS.B1, U.T2],
    ],
    [
      "HW3 대상 학생G만",
      `select 1 from public.homework_targets where homework_id = $1 group by homework_id having count(*) = 1`,
      [HW.HW3],
    ],
  ])("%s", async (_n, sql, params) => {
    expect(await exists(sql, params as unknown[])).toBe("allow");
  });
  it("학생A는 R1A 참여 행이 없다(A3 대상 거부 근거)", async () => {
    expect(
      await exists(
        `select 1 from public.session_attendees where session_id = $1 and student_id = $2`,
        [LS.R1A, U.SA],
      ),
    ).toBe("deny");
  });
  it("t1MadeHomeworkForSG 준비 작업이 T1의 RLS로 숙제·대상을 만든다", async () => {
    expect(
      await exists(
        `select 1 from public.homework_targets where homework_id = ${NEW_HW_SQL} and student_id = $1`,
        [U.SG],
        t1MadeHomeworkForSG,
      ),
    ).toBe("allow");
  });
});

// ===========================================================================
// A1 읽기
// ===========================================================================

describe("#71 A1 트레이너는 자기 회차·참여 행·학생 수강권·숙제·제출·피드백을 읽고 다른 트레이너는 못 읽는다 — SCH-09, HW-11, HW-12, NFR-04", () => {
  const cases: [string, OpCase][] = [
    ["lesson_sessions", sel(`select 1 from public.lesson_sessions where id = $1`, [LS.A2])],
    [
      "session_attendees",
      sel(`select 1 from public.session_attendees where session_id = $1 and student_id = $2`, [
        LS.A2,
        U.SA,
      ]),
    ],
    ["tickets", sel(`select 1 from public.tickets where id = $1`, [TK.A])],
    [
      "enrollments",
      sel(`select 1 from public.enrollments where student_id = $1 and trainer_id = $2`, [
        U.SA,
        U.T1,
      ]),
    ],
    ["homeworks", sel(`select 1 from public.homeworks where id = $1`, [HW.HW1])],
    [
      "homework_targets",
      sel(`select 1 from public.homework_targets where homework_id = $1`, [HW.HW2]),
    ],
    ["submissions", sel(`select 1 from public.submissions where id = $1`, [SUB.A1])],
    [
      "feedback_comments",
      sel(`select 1 from public.feedback_comments where id = $1`, [FB.A1_TEXT]),
    ],
  ];
  it.each(cases)("SCH-09 HW-11 T1 × %s → 허용, T2 × 같은 행 → 차단", async (_t, opCase) => {
    expect(await attempt(db, T1, "select", opCase)).toBe("allow");
    expect(await attempt(db, T2, "select", opCase)).toBe("deny");
  });
  it("NFR-04 T1은 다른 트레이너(T2)의 회차·참여 행을 읽지 못한다", async () => {
    expect(
      await attempt(
        db,
        T1,
        "select",
        sel(`select 1 from public.lesson_sessions where id = $1`, [LS.B1]),
      ),
    ).toBe("deny");
    expect(
      await attempt(
        db,
        T1,
        "select",
        sel(`select 1 from public.session_attendees where session_id = $1`, [LS.B1]),
      ),
    ).toBe("deny");
  });
});

// ===========================================================================
// A2·A3 숙제 만들기
// ===========================================================================

describe("#71 A2 트레이너는 자기 scheduled 회차에 숙제를 만들고 참여 학생을 대상으로 연결한다 — HW-01, HW-03", () => {
  it("HW-01 T1 × 자기 scheduled 회차(LS.A2)에 숙제 insert → 허용", async () => {
    expect(await attemptWrite(db, T1, insertHomework(LS.A2, U.T1))).toBe("allow");
  });
  it("HW-03 T1 × 자기 숙제(HW3)에 그 회차 참여 학생(학생H) 대상 insert → 허용", async () => {
    expect(await attemptWrite(db, T1, insertTarget(HW.HW3, U.SH))).toBe("allow");
  });
  it("HW-01 HW-03 T1 × 새 숙제 → 그 숙제에 참여 학생 대상 연결(두 번 쓰기, 결정 7) → 둘 다 허용", async () => {
    const setup: OpCase["setup"] = (tx) => t1CreatesHomework(tx, LS.R1A, "#71 두 번 쓰기");
    expect(await attemptWrite(db, T1, insertTargetOnNew(U.SG, setup))).toBe("allow");
  });
});

describe("#71 A3 다른 트레이너 회차·숙제, 취소 회차, 참여 행 없는 학생은 실패 — HW-01, HW-03 (erd 5장 DB 제약)", () => {
  it("HW-01 T2 × T1 회차(LS.A2)에 자기 이름으로 숙제 → 거부 (짝: T1 허용)", async () => {
    expect(await attemptWrite(db, T2, insertHomework(LS.A2, U.T2))).toBe("reject");
    expect(await attemptWrite(db, T1, insertHomework(LS.A2, U.T1))).toBe("allow");
  });
  it("HW-01 T2 × T1 이름으로 숙제 → 거부", async () => {
    expect(await attemptWrite(db, T2, insertHomework(LS.A2, U.T1))).toBe("reject");
  });
  it("HW-03 T2 × T1 숙제(HW3)에 대상 연결 → 거부 (짝: T1 허용)", async () => {
    expect(await attemptWrite(db, T2, insertTarget(HW.HW3, U.SH))).toBe("reject");
    expect(await attemptWrite(db, T1, insertTarget(HW.HW3, U.SH))).toBe("allow");
  });
  it("HW-01 T1 × 자기 canceled 회차(LS.A_CANCELED)에 숙제 → 거부 (짝: scheduled 회차 허용)", async () => {
    expect(await attemptWrite(db, T1, insertHomework(LS.A_CANCELED, U.T1))).toBe("reject");
    expect(await attemptWrite(db, T1, insertHomework(LS.A2, U.T1))).toBe("allow");
  });
  it("HW-03 T1 × 그 회차 참여 행이 없는 학생(R1A의 학생A)을 대상으로 → 거부 (짝: 참여 학생H 허용)", async () => {
    expect(await attemptWrite(db, T1, insertTarget(HW.HW3, U.SA))).toBe("reject");
    expect(await attemptWrite(db, T1, insertTarget(HW.HW3, U.SH))).toBe("allow");
  });
});

// ===========================================================================
// A4 학생·탈퇴·정지
// ===========================================================================

describe("#71 A4 학생·탈퇴 트레이너는 숙제·대상을 만들지 못하고 정지 트레이너는 만든다 — HW-01, AUTH-07, ADM-02", () => {
  it("HW-01 학생A × 숙제 insert(자기 이름·T1 이름) → 거부", async () => {
    expect(await attemptWrite(db, SA, insertHomework(LS.A2, U.SA))).toBe("reject");
    expect(await attemptWrite(db, SA, insertHomework(LS.A2, U.T1))).toBe("reject");
  });
  it("HW-03 학생H × 대상 연결 insert → 거부", async () => {
    expect(await attemptWrite(db, SH, insertTarget(HW.HW3, U.SH))).toBe("reject");
  });
  it("AUTH-07 탈퇴한 T1 × 숙제·대상 insert → 거부 (짝: 탈퇴 전 허용)", async () => {
    expect(await attemptWrite(db, T1, insertHomework(LS.A2, U.T1, withdrawT1))).toBe("reject");
    expect(await attemptWrite(db, T1, insertTarget(HW.HW3, U.SH, withdrawT1))).toBe("reject");
    expect(await attemptWrite(db, T1, insertHomework(LS.A2, U.T1))).toBe("allow");
  });
  it("ADM-02 정지된 T1 × 숙제·대상 insert → 허용", async () => {
    expect(await attemptWrite(db, T1, insertHomework(LS.A2, U.T1, suspendT1))).toBe("allow");
    expect(await attemptWrite(db, T1, insertTarget(HW.HW3, U.SH, suspendT1))).toBe("allow");
  });
});

// ===========================================================================
// A5 참여 행 쓰기 금지
// ===========================================================================

describe("#71 A5 트레이너는 session_attendees에 쓰지 못한다(서버만 씀) — ATT-03", () => {
  it("ATT-03 T1 × 자기 회차 참여 행 insert → 거부 (짝: 서버 허용)", async () => {
    const insert = sel(
      `insert into public.session_attendees (session_id, ticket_id, student_id) values ($1, $2, $3)`,
      [LS.A3, TK.A, U.SA],
    );
    expect(await attemptWrite(db, T1, insert)).toBe("reject");
    expect(await attemptWrite(db, service, insert)).toBe("allow");
  });
  it("ATT-03 T1 × 자기 회차 참여 행 출결 update → 거부 (짝: 서버 허용)", async () => {
    const update = sel(
      `update public.session_attendees set attendance = 'present', checked_at = now()
        where session_id = $1 and student_id = $2`,
      [LS.A2, U.SA],
    );
    expect(await attemptWrite(db, T1, update)).toBe("reject");
    expect(await attemptWrite(db, service, update)).toBe("allow");
  });
});

// ===========================================================================
// A6 (C12 DB 부분) 트레이너가 만든 숙제는 대상 학생에게만
// ===========================================================================

describe("#71 A6 C12 트레이너가 만든 숙제는 대상 학생에게만 보인다 — HW-12", () => {
  const readHomework = sel(
    `select 1 from public.homeworks where id = ${NEW_HW_SQL}`,
    [],
    t1MadeHomeworkForSG,
  );
  const readOwnTarget = (student: string) =>
    sel(
      `select 1 from public.homework_targets where homework_id = ${NEW_HW_SQL} and student_id = $1`,
      [student],
      t1MadeHomeworkForSG,
    );
  it("HW-12 대상 학생G × 그 숙제·자기 대상 줄 → 허용", async () => {
    expect(await attempt(db, SG, "select", readHomework)).toBe("allow");
    expect(await attempt(db, SG, "select", readOwnTarget(U.SG))).toBe("allow");
  });
  it("HW-12 같은 회차의 대상이 아닌 학생H × 그 숙제 → 차단", async () => {
    expect(await attempt(db, SH, "select", readHomework)).toBe("deny");
    expect(await attempt(db, SH, "select", readOwnTarget(U.SG))).toBe("deny");
  });
  it("HW-12 다른 트레이너 T2 × 그 숙제·대상 줄 → 차단", async () => {
    expect(await attempt(db, T2, "select", readHomework)).toBe("deny");
    expect(await attempt(db, T2, "select", readOwnTarget(U.SG))).toBe("deny");
  });
  it("HW-12 C12 대상 학생G가 학생 화면처럼 조회하면 설명·마감·트레이너가 함께 온다", async () => {
    const rows = await attempt(
      db,
      SG,
      "select",
      sel(
        `select h.description, h.due_at, tp.display_name
           from public.homework_targets t
           join public.homeworks h on h.id = t.homework_id
           join public.trainer_profiles tp on tp.user_id = h.trainer_id
          where t.student_id = $1 and h.id = ${NEW_HW_SQL}`,
        [U.SG],
        t1MadeHomeworkForSG,
      ),
    );
    expect(rows).toBe("allow");
  });
});

// ===========================================================================
// A7 고치기·지우기
// ===========================================================================

describe("#71 A7 트레이너는 자기 숙제의 description·due_at만 고치고 숙제·대상은 지우지 못한다 — HW-02", () => {
  it("HW-02 T1 × HW1 description·due_at update → 허용", async () => {
    expect(
      await attemptWrite(
        db,
        T1,
        sel(
          `update public.homeworks set description = '#71 고침', due_at = '2026-12-20 19:00:00+09' where id = $1`,
          [HW.HW1],
        ),
      ),
    ).toBe("allow");
  });
  it("HW-02 T1 × HW1 session_id update → 거부", async () => {
    expect(
      await attemptWrite(
        db,
        T1,
        sel(`update public.homeworks set session_id = $2 where id = $1`, [HW.HW1, LS.A2]),
      ),
    ).toBe("reject");
  });
  it("HW-02 T1 × HW1 trainer_id update → 거부", async () => {
    expect(
      await attemptWrite(
        db,
        T1,
        sel(`update public.homeworks set trainer_id = $2 where id = $1`, [HW.HW1, U.T2]),
      ),
    ).toBe("reject");
  });
  it("HW-02 T1 × 숙제 delete, 대상 연결 delete → 거부", async () => {
    expect(
      await attemptWrite(db, T1, sel(`delete from public.homeworks where id = $1`, [HW.HW3])),
    ).toBe("reject");
    expect(
      await attemptWrite(
        db,
        T1,
        sel(`delete from public.homework_targets where homework_id = $1`, [HW.HW3]),
      ),
    ).toBe("reject");
  });
  it("HW-02 T2 × T1 숙제 description update → 거부", async () => {
    expect(
      await attemptWrite(
        db,
        T2,
        sel(`update public.homeworks set description = '#71 남의 숙제' where id = $1`, [HW.HW1]),
      ),
    ).toBe("reject");
  });
});
