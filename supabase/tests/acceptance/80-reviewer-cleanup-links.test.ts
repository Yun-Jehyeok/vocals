// 인수 테스트: 이슈 #80 — 심사원 계정 정리 조건 23 보강(QA 판정 단계에서 더함)
// (QA가 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
// 80-reviewer-cleanup.test.ts의 조건 23은 수강 관계·채팅 참여·메시지·신고·차단·이용 제한·영상만 확인했다.
// 조건 23에 적힌 나머지(수강권·결제·환불·회차 참여·숙제·제출·피드백·후기·답글)도 이어진 행이 있으면
// 아무것도 지우지 않고 멈추는지, 그리고 "<표 이름> <개수>"를 보여 주는지 본다.
// 수강권(tickets)·환불(refunds)·답글(review_replies)·피드백(feedback_comments, 트레이너만 쓴다)은 심사원을 직접 가리키는 컬럼이 없어
// 그 행을 있게 하는 부모 행(수강 관계·결제·후기·제출)의 표 이름이 나오면 된다(그 행 없이 만들 수 없다).
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CL,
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

const id = (tail: string) => `00000000-0000-4000-8080-0000000000${tail}`;
const E_S = id("e1"); // 심사원 학생 CL.S ↔ T2 수강 관계
const PAY_S = id("e2"); // CL.S 결제
const TK_S = id("e3"); // CL.S 수강권
const SES_T2 = id("e4"); // T2 회차(일회)
const HW_T2 = id("e5"); // T2 숙제
const VID_S = id("e6"); // CL.S 연습 영상
const SUB_S = id("e7"); // CL.S 제출
const RV_S = id("e8"); // CL.S 후기
const SES_CT = id("e9"); // 심사원 트레이너 CL.T 회차
const E_CT = id("ea"); // 학생B ↔ CL.T 수강 관계
const TK_CT = id("eb"); // 학생B의 CL.T 수강권
const RV_CT = id("ec"); // 학생B가 CL.T에 쓴 후기
const PROD_CT = id("ed"); // CL.T 상품(일회권)
const PROD_T2 = id("ee"); // T2 상품(일회권, 이 파일에서만)
const SES_CT2 = id("ef"); // CL.T 회차(학생B 출석, 후기용)

/** T2 일회권 상품(일회 회차에는 일회권만 넣는다) */
const T2_PRODUCT_SQL = `insert into public.lesson_products (id, trainer_id, lesson_type, ticket_type, session_count, price, duration_min)
    values ('${PROD_T2}', '${U.T2}', 'private', 'single', 1, 50000, 60);`;
const T2_PRODUCT = `'${PROD_T2}'`;

/** 학생 CL.S: T2와 수강 관계·결제·수강권 */
const S_TICKET = `${T2_PRODUCT_SQL}
  insert into public.enrollments (id, student_id, trainer_id, source) values ('${E_S}', '${CL.S}', '${U.T2}', 'marketplace');
  insert into public.payments (id, student_id, product_id, amount, method, pg_transaction_id, paid_at)
    select '${PAY_S}', '${CL.S}', id, price, 'card', 'qa80-pg-tx-s', now() from public.lesson_products where id = ${T2_PRODUCT};
  insert into public.tickets (id, enrollment_id, product_id, payment_id, lesson_type, ticket_type, total_sessions, remaining_sessions, price_paid, valid_until)
    select '${TK_S}', '${E_S}', id, '${PAY_S}', 'private', 'single', session_count, session_count, price, current_date + 60
      from public.lesson_products where id = ${T2_PRODUCT};`;

/** T2의 일회 회차 + CL.S 참여 */
const S_ATTEND = `${S_TICKET}
  insert into public.lesson_sessions (id, trainer_id, kind, starts_at, ends_at) values
    ('${SES_T2}', '${U.T2}', 'single', now() + interval '3 day', now() + interval '3 day 1 hour');
  insert into public.session_attendees (session_id, ticket_id, student_id, attendance) values ('${SES_T2}', '${TK_S}', '${CL.S}', 'present');`;

/** T2의 숙제를 CL.S에게 */
const S_HOMEWORK = `${S_ATTEND}
  insert into public.homeworks (id, session_id, trainer_id, description, due_at) values
    ('${HW_T2}', '${SES_T2}', '${U.T2}', '큐에이팔공 심사 숙제', now() + interval '7 day');
  insert into public.homework_targets (homework_id, student_id) values ('${HW_T2}', '${CL.S}');`;

/** CL.S의 제출 */
const S_SUBMIT = `${S_HOMEWORK}
  insert into public.videos (id, owner_id, purpose, ticket_id, upload_status, duration_sec, storage_key) values ('${VID_S}', '${CL.S}', 'practice', '${TK_S}', 'ready', 30, 'qa80-cl-s-practice');
  insert into public.submissions (id, homework_id, student_id, video_id) values ('${SUB_S}', '${HW_T2}', '${CL.S}', '${VID_S}');`;

/** CL.T: 학생B의 수강 관계·수강권·후기·답글 */
const CT_REVIEW = `
  insert into public.lesson_products (id, trainer_id, lesson_type, ticket_type, session_count, price, duration_min)
    values ('${PROD_CT}', '${CL.T}', 'private', 'single', 1, 50000, 60);
  insert into public.enrollments (id, student_id, trainer_id, source) values ('${E_CT}', '${U.SB}', '${CL.T}', 'trainer_link');
  insert into public.tickets (id, enrollment_id, product_id, lesson_type, ticket_type, total_sessions, remaining_sessions, price_paid, valid_until)
    values ('${TK_CT}', '${E_CT}', '${PROD_CT}', 'private', 'single', 1, 1, 0, current_date + 60);
  insert into public.lesson_sessions (id, trainer_id, kind, starts_at, ends_at) values
    ('${SES_CT2}', '${CL.T}', 'single', now() + interval '3 day', now() + interval '3 day 1 hour');
  insert into public.session_attendees (session_id, ticket_id, student_id, attendance) values ('${SES_CT2}', '${TK_CT}', '${U.SB}', 'present');
  insert into public.reviews (id, trainer_id, student_id, ticket_id, body) values ('${RV_CT}', '${CL.T}', '${U.SB}', '${TK_CT}', '큐에이팔공 심사 트레이너 후기');`;

/** [이름, 대상, 준비 SQL, 결과에 나와야 하는 "<표> <개수>", 준비 확인용 (표, 조건, 개수)] */
type Case = {
  name: string;
  who: string;
  setup: string;
  shown: [string, number][];
  exists: [string, string, number];
};

const CASES: Case[] = [
  {
    name: "결제(payments)",
    who: CL.S,
    setup: `${T2_PRODUCT_SQL}
      insert into public.payments (student_id, product_id, amount, method, pg_transaction_id, paid_at)
      select '${CL.S}', id, price, 'card', 'qa80-pg-tx-only', now() from public.lesson_products where id = ${T2_PRODUCT};`,
    shown: [["payments", 1]],
    exists: ["payments", `student_id = '${CL.S}'`, 1],
  },
  {
    name: "수강권(tickets) — 부모 수강 관계·결제",
    who: CL.S,
    setup: S_TICKET,
    shown: [
      ["enrollments", 1],
      ["payments", 1],
    ],
    exists: ["tickets", `id = '${TK_S}'`, 1],
  },
  {
    name: "환불(refunds) — 부모 결제",
    who: CL.S,
    setup: `${S_TICKET}
      insert into public.refunds (ticket_id, payment_id, sessions_canceled, amount, processed_by)
        values ('${TK_S}', '${PAY_S}', 1, 10000, '${SEED.admin}');`,
    shown: [["payments", 1]],
    exists: ["refunds", `payment_id = '${PAY_S}'`, 1],
  },
  {
    name: "회차 참여(session_attendees)",
    who: CL.S,
    setup: S_ATTEND,
    shown: [["session_attendees", 1]],
    exists: ["session_attendees", `student_id = '${CL.S}'`, 1],
  },
  {
    name: "숙제 대상(homework_targets)",
    who: CL.S,
    setup: S_HOMEWORK,
    shown: [["homework_targets", 1]],
    exists: ["homework_targets", `student_id = '${CL.S}'`, 1],
  },
  {
    name: "제출(submissions)",
    who: CL.S,
    setup: S_SUBMIT,
    shown: [
      ["submissions", 1],
      ["videos", 1],
    ],
    exists: ["submissions", `student_id = '${CL.S}'`, 1],
  },
  {
    name: "피드백(feedback_comments) — 심사원 제출에 T2가 단 피드백(부모 제출)",
    who: CL.S,
    setup: `${S_SUBMIT}
      insert into public.feedback_comments (submission_id, author_id, body) values ('${SUB_S}', '${U.T2}', '큐에이팔공 심사 피드백');`,
    shown: [["submissions", 1]],
    exists: ["feedback_comments", `submission_id = '${SUB_S}'`, 1],
  },
  {
    name: "후기(reviews) — 심사원 학생이 쓴 후기",
    who: CL.S,
    setup: `${S_ATTEND}
      insert into public.reviews (id, trainer_id, student_id, ticket_id, body) values ('${RV_S}', '${U.T2}', '${CL.S}', '${TK_S}', '큐에이팔공 심사 후기');`,
    shown: [["reviews", 1]],
    exists: ["reviews", `student_id = '${CL.S}'`, 1],
  },
  {
    name: "숙제(homeworks) — 심사원 트레이너가 낸 숙제",
    who: CL.T,
    setup: `
      insert into public.lesson_sessions (id, trainer_id, kind, starts_at, ends_at) values
        ('${SES_CT}', '${CL.T}', 'single', now() + interval '3 day', now() + interval '3 day 1 hour');
      insert into public.homeworks (session_id, trainer_id, description, due_at) values
        ('${SES_CT}', '${CL.T}', '큐에이팔공 심사 트레이너 숙제', now() + interval '7 day');`,
    shown: [
      ["homeworks", 1],
      ["lesson_sessions", 1],
    ],
    exists: ["homeworks", `trainer_id = '${CL.T}'`, 1],
  },
  {
    name: "답글(review_replies) — 심사원 트레이너가 받은 후기에 단 답글",
    who: CL.T,
    setup: `${CT_REVIEW}
      insert into public.review_replies (review_id, body) values ('${RV_CT}', '큐에이팔공 심사 답글');`,
    shown: [
      ["reviews", 1],
      ["enrollments", 1],
    ],
    exists: ["review_replies", `review_id = '${RV_CT}'`, 1],
  },
];

describe("#80 조건 23 보강 [AUTH-08, AUTH-06] 수강권·결제·환불·회차 참여·숙제·제출·피드백·후기·답글이 있으면 지우지 않는다", () => {
  it("준비 상태 확인: 준비 SQL이 모두 들어가고 판정할 행이 생긴다", async () => {
    for (const c of CASES) {
      await scenario(db, async () => {
        const err = await tryExec(db, c.setup);
        expect(err, `${c.name}: ${err?.message}`).toBeNull();
        const [table, where, n] = c.exists;
        expect(
          await scalar(db, `select count(*)::int as v from public.${table} where ${where}`),
          c.name,
        ).toBe(n);
      });
    }
  });

  CASES.forEach((c) => {
    it(`[AUTH-08, AUTH-06] (멈춤) ${c.name} → ${c.shown.map(([t, n]) => `"${t} ${n}"`).join("·")}을 보여 주고 아무것도 지우지 않는다`, async () => {
      const sql = opsSql(OPS.reviewerCleanup);
      await scenario(db, async () => {
        const err = await tryExec(db, c.setup);
        expect(err, err?.message).toBeNull();
        const before = await digest(db);
        const run = await runSql(db, sql, { user_id: c.who });
        expect(run.error, describeRun(run)).not.toBeNull();
        expect(stopped(run), describeRun(run)).toBe(true);
        for (const [table, n] of c.shown) {
          expect(run.text, describeRun(run)).toMatch(
            new RegExp(`\\b${table}\\b\\D{0,3}\\b${n}\\b`),
          );
        }
        expect(await digest(db)).toEqual(before);
      });
    });
  });
});
