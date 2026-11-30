// 인수 테스트: 이슈 #63 첫 흐름 화면 — 완료 조건 A(읽기 권한)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 새 테이블·컬럼·정책 없이 기존 정책으로 통과해야 한다(이슈 #63). 그래서 개발 전에도 통과하는 것이 정상이다.
// 실패하면 정책을 고치지 말고 [질문]으로 올린다(이슈 #63 A 머리말).
// 준비 데이터와 역할은 63-fixture.ts. 판정은 RLS 매트릭스(select만): 1행 이상 보이면 허용, 0행·권한 오류면 차단.
// 매트릭스 title은 요구사항 추적이 세지 않으므로 대표 칸을 맨 아래에서 ID를 넣은 이름으로 한 번 더 둔다.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, asUser, service } from "../helpers/db.ts";
import { attempt, describeRlsMatrix } from "../helpers/rls-matrix.ts";
import type { OpCase } from "../helpers/rls-matrix.ts";
import type { Setup } from "./63-fixture.ts";
import {
  FB,
  GENRE,
  HW,
  LS,
  N,
  P63,
  RV,
  SUB,
  TK,
  U,
  U63,
  V,
  createFirstFlowDb,
  suspendT1,
} from "./63-fixture.ts";

let db: PGlite;

beforeAll(async () => {
  db = await createFirstFlowDb();
});

afterAll(async () => {
  await db?.close();
});

const getDb = () => db;

const ACTORS = {
  anon,
  학생A: asUser(U.SA),
  학생B: asUser(U.SB),
};

const sel = (sql: string, params: unknown[], setup?: Setup): OpCase =>
  setup ? { sql, params, setup } : { sql, params };

const profile = (id: string, setup?: Setup) =>
  sel(`select 1 from public.trainer_profiles where user_id = $1`, [id], setup);
const genres = (id: string, setup?: Setup) =>
  sel(`select 1 from public.trainer_genres where trainer_id = $1`, [id], setup);
const product = (id: string, setup?: Setup) =>
  sel(`select 1 from public.lesson_products where id = $1`, [id], setup);
const productsOf = (trainerId: string, setup?: Setup) =>
  sel(`select 1 from public.lesson_products where trainer_id = $1 and active`, [trainerId], setup);

// ===========================================================================
// 준비 상태 확인 — 차단 칸이 준비 데이터가 없어서 통과하지 않게 서버로 행이 있는지 본다
// ===========================================================================

describe("#63 준비 상태 확인(서버로 보면 판정 대상 행이 있다)", () => {
  const exists = async (sql: string, params: unknown[], setup?: Setup) =>
    attempt(getDb(), service, "select", sel(sql, params, setup));

  it.each([
    [
      "T1 프로필",
      `select 1 from public.trainer_profiles where user_id = $1 and approval_status = 'approved'`,
      [U.T1],
    ],
    [
      "T1 장르",
      `select 1 from public.trainer_genres where trainer_id = $1 and genre_id = $2`,
      [U.T1, GENRE.T1],
    ],
    [
      "T1 판매 중지 상품",
      `select 1 from public.lesson_products where id = $1 and not active`,
      [P63.T1_INACTIVE],
    ],
    [
      "TP pending",
      `select 1 from public.trainer_profiles where user_id = $1 and approval_status = 'pending'`,
      [U63.TP],
    ],
    [
      "TR rejected",
      `select 1 from public.trainer_profiles where user_id = $1 and approval_status = 'rejected'`,
      [U63.TR],
    ],
    [
      "TP 장르·상품",
      `select 1 from public.lesson_products p join public.trainer_genres g using (trainer_id) where p.id = $1`,
      [P63.TP_ACTIVE],
    ],
    [
      "TR 장르·상품",
      `select 1 from public.lesson_products p join public.trainer_genres g using (trainer_id) where p.id = $1`,
      [P63.TR_ACTIVE],
    ],
    ["RV1 가리지 않음", `select 1 from public.reviews where id = $1 and not hidden`, [RV.RV1]],
    ["RV2 가림", `select 1 from public.reviews where id = $1 and hidden`, [RV.RV2]],
    ["RV1 답글", `select 1 from public.review_replies where review_id = $1`, [RV.RV1]],
    [
      "T1 프로필 영상 PR1",
      `select 1 from public.trainer_profile_videos where trainer_id = $1 and video_id = $2`,
      [U.T1, V.PR1],
    ],
    ["학생A 개인정보", `select 1 from public.user_private_profiles where user_id = $1`, [U.SA]],
    ["학생A 계정 기록", `select 1 from public.user_account_records where user_id = $1`, [U.SA]],
    [
      "T1 사업자 정보",
      `select 1 from public.trainer_business_profiles where trainer_id = $1`,
      [U.T1],
    ],
    [
      "HW2(학생A 대상 아님)",
      `select 1 from public.homework_targets where homework_id = $1 and student_id <> $2`,
      [HW.HW2, U.SA],
    ],
    ["학생G 제출", `select 1 from public.submissions where id = $1`, [SUB.G]],
    ["학생H 제출 피드백", `select 1 from public.feedback_comments where id = $1`, [FB.H_TEXT]],
    [
      "학생B 회차 LS.B1",
      `select 1 from public.session_attendees where session_id = $1 and student_id = $2`,
      [LS.B1, U.SB],
    ],
    ["T1 알림", `select 1 from public.notifications where id = $1`, [N.T1_UNREAD]],
  ])("%s", async (_name, sql, params) => {
    expect(await exists(sql, params as unknown[])).toBe("allow");
  });

  it("suspendT1을 걸면 T1이 suspended다", async () => {
    expect(
      await exists(
        `select 1 from public.trainer_profiles where user_id = $1 and approval_status = 'suspended'`,
        [U.T1],
        suspendT1,
      ),
    ).toBe("allow");
  });

  it("학생A는 T1과 수강 관계가 있고 학생B는 없다", async () => {
    expect(
      await exists(`select 1 from public.enrollments where student_id = $1 and trainer_id = $2`, [
        U.SA,
        U.T1,
      ]),
    ).toBe("allow");
    expect(
      await exists(`select 1 from public.enrollments where student_id = $1 and trainer_id = $2`, [
        U.SB,
        U.T1,
      ]),
    ).toBe("deny");
  });
});

// ===========================================================================
// A1~A3: 공개 트레이너·장르·상품·지역·장르 목록 (anon)
// ===========================================================================

describeRlsMatrix(
  {
    title:
      "#63 A1~A3 anon의 트레이너 찾기·프로필 읽기 — MKT-01, TRN-01, TRN-03, TRN-08, AUTH-05, ADM-02",
    actors: ACTORS,
    cases: {
      "trainer_profiles:공개 T1": { select: profile(U.T1) },
      "trainer_genres:공개 T1": { select: genres(U.T1) },
      "lesson_products:T1 판매 중": { select: productsOf(U.T1) },
      "regions:1": { select: sel(`select 1 from public.regions limit 1`, []) },
      "genres:목록": { select: sel(`select 1 from public.genres where id = $1`, [GENRE.T1]) },
      "trainer_profiles:pending": { select: profile(U63.TP) },
      "trainer_genres:pending": { select: genres(U63.TP) },
      "lesson_products:pending": { select: product(P63.TP_ACTIVE) },
      "trainer_profiles:rejected": { select: profile(U63.TR) },
      "trainer_genres:rejected": { select: genres(U63.TR) },
      "lesson_products:rejected": { select: product(P63.TR_ACTIVE) },
      "trainer_profiles:정지 T": { select: profile(U.T1, suspendT1) },
      "trainer_genres:정지 T": { select: genres(U.T1, suspendT1) },
      "lesson_products:정지 T": { select: productsOf(U.T1, suspendT1) },
      "lesson_products:판매 중지": { select: product(P63.T1_INACTIVE) },
    },
    rows: [
      ["anon", "trainer_profiles:공개 T1", "allow", "-", "-", "-"],
      ["anon", "trainer_genres:공개 T1", "allow", "-", "-", "-"],
      ["anon", "lesson_products:T1 판매 중", "allow", "-", "-", "-"],
      ["anon", "regions:1", "allow", "-", "-", "-"],
      ["anon", "genres:목록", "allow", "-", "-", "-"],
      ["anon", "trainer_profiles:pending", "deny", "-", "-", "-"],
      ["anon", "trainer_genres:pending", "deny", "-", "-", "-"],
      ["anon", "lesson_products:pending", "deny", "-", "-", "-"],
      ["anon", "trainer_profiles:rejected", "deny", "-", "-", "-"],
      ["anon", "trainer_genres:rejected", "deny", "-", "-", "-"],
      ["anon", "lesson_products:rejected", "deny", "-", "-", "-"],
      ["anon", "trainer_profiles:정지 T", "deny", "-", "-", "-"],
      ["anon", "trainer_genres:정지 T", "deny", "-", "-", "-"],
      ["anon", "lesson_products:정지 T", "deny", "-", "-", "-"],
      ["anon", "lesson_products:판매 중지", "deny", "-", "-", "-"],
    ],
  },
  { db: getDb },
);

// ===========================================================================
// A4: 후기·답글·작성자 닉네임·프로필 영상 (anon)
// ===========================================================================

describeRlsMatrix(
  {
    title: "#63 A4 anon의 후기·프로필 영상 읽기 — TRN-07, TRN-09, REV-03",
    actors: ACTORS,
    cases: {
      "reviews:가리지 않음": {
        select: sel(`select 1 from public.reviews where id = $1`, [RV.RV1]),
      },
      "reviews:가림": { select: sel(`select 1 from public.reviews where id = $1`, [RV.RV2]) },
      "review_replies:가리지 않은 후기": {
        select: sel(`select 1 from public.review_replies where review_id = $1`, [RV.RV1]),
      },
      "users:후기 작성자 닉네임": {
        select: sel(`select nickname from public.users where id = $1`, [U.SA]),
      },
      "trainer_profile_videos:T1": {
        select: sel(
          `select 1 from public.trainer_profile_videos where trainer_id = $1 and video_id = $2`,
          [U.T1, V.PR1],
        ),
      },
      "videos:T1 프로필에 붙은 영상": {
        select: sel(`select 1 from public.videos where id = $1`, [V.PR1]),
      },
    },
    rows: [
      ["anon", "reviews:가리지 않음", "allow", "-", "-", "-"],
      ["anon", "reviews:가림", "deny", "-", "-", "-"],
      ["anon", "review_replies:가리지 않은 후기", "allow", "-", "-", "-"],
      ["anon", "users:후기 작성자 닉네임", "allow", "-", "-", "-"],
      ["anon", "trainer_profile_videos:T1", "allow", "-", "-", "-"],
      ["anon", "videos:T1 프로필에 붙은 영상", "allow", "-", "-", "-"],
      // 가린 후기는 다른 학생에게도 보이지 않는다
      ["학생B", "reviews:가림", "deny", "-", "-", "-"],
    ],
  },
  { db: getDb },
);

// ===========================================================================
// A5: 개인정보 (anon·다른 학생)
// ===========================================================================

describeRlsMatrix(
  {
    title: "#63 A5 개인정보는 anon·다른 학생이 읽지 못한다 — AUTH-09",
    actors: ACTORS,
    cases: {
      "user_private_profiles:학생A": {
        select: sel(`select 1 from public.user_private_profiles where user_id = $1`, [U.SA]),
      },
      "user_account_records:학생A": {
        select: sel(`select 1 from public.user_account_records where user_id = $1`, [U.SA]),
      },
      "trainer_business_profiles:T1": {
        select: sel(`select 1 from public.trainer_business_profiles where trainer_id = $1`, [U.T1]),
      },
    },
    rows: [
      ["anon", "user_private_profiles:학생A", "deny", "-", "-", "-"],
      ["anon", "user_account_records:학생A", "deny", "-", "-", "-"],
      ["anon", "trainer_business_profiles:T1", "deny", "-", "-", "-"],
      ["학생B", "user_private_profiles:학생A", "deny", "-", "-", "-"],
      ["학생B", "user_account_records:학생A", "deny", "-", "-", "-"],
      ["학생B", "trainer_business_profiles:T1", "deny", "-", "-", "-"],
      // 허용 짝: 본인은 자기 개인정보를 본다(행이 있어서 차단 칸이 통과한 것이 아님을 보인다)
      ["학생A", "user_private_profiles:학생A", "allow", "-", "-", "-"],
    ],
  },
  { db: getDb },
);

// ===========================================================================
// A6: 숙제·예시 영상·제출·피드백 (학생A)
// ===========================================================================

describeRlsMatrix(
  {
    title: "#63 A6 학생의 숙제 읽기 — HW-12, NFR-04",
    actors: ACTORS,
    cases: {
      "homeworks:내가 대상": {
        select: sel(`select 1 from public.homeworks where id = $1`, [HW.HW1]),
      },
      "homeworks:대상 아님": {
        select: sel(`select 1 from public.homeworks where id = $1`, [HW.HW2]),
      },
      "homework_targets:내 줄": {
        select: sel(
          `select 1 from public.homework_targets where homework_id = $1 and student_id = $2`,
          [HW.HW1, U.SA],
        ),
      },
      "homework_targets:남의 줄": {
        select: sel(
          `select 1 from public.homework_targets where homework_id = $1 and student_id = $2`,
          [HW.HW2, U.SG],
        ),
      },
      "homework_videos:내 숙제": {
        select: sel(`select 1 from public.homework_videos where homework_id = $1`, [HW.HW1]),
      },
      "homework_videos:남의 숙제": {
        select: sel(`select 1 from public.homework_videos where homework_id = $1`, [HW.HW2]),
      },
      "videos:내 숙제 예시": { select: sel(`select 1 from public.videos where id = $1`, [V.EX1]) },
      "videos:남의 숙제 예시": {
        select: sel(`select 1 from public.videos where id = $1`, [V.EX2]),
      },
      "submissions:내 제출": {
        select: sel(`select 1 from public.submissions where id = $1`, [SUB.A1]),
      },
      "submissions:다른 학생 제출": {
        select: sel(`select 1 from public.submissions where id = $1`, [SUB.G]),
      },
      "feedback_comments:내 제출": {
        select: sel(`select 1 from public.feedback_comments where id = $1`, [FB.A1_TEXT]),
      },
      "feedback_comments:다른 학생 제출": {
        select: sel(`select 1 from public.feedback_comments where id = $1`, [FB.H_TEXT]),
      },
    },
    rows: [
      ["학생A", "homeworks:내가 대상", "allow", "-", "-", "-"],
      ["학생A", "homeworks:대상 아님", "deny", "-", "-", "-"],
      ["학생A", "homework_targets:내 줄", "allow", "-", "-", "-"],
      ["학생A", "homework_targets:남의 줄", "deny", "-", "-", "-"],
      ["학생A", "homework_videos:내 숙제", "allow", "-", "-", "-"],
      ["학생A", "homework_videos:남의 숙제", "deny", "-", "-", "-"],
      ["학생A", "videos:내 숙제 예시", "allow", "-", "-", "-"],
      ["학생A", "videos:남의 숙제 예시", "deny", "-", "-", "-"],
      ["학생A", "submissions:내 제출", "allow", "-", "-", "-"],
      ["학생A", "submissions:다른 학생 제출", "deny", "-", "-", "-"],
      ["학생A", "feedback_comments:내 제출", "allow", "-", "-", "-"],
      ["학생A", "feedback_comments:다른 학생 제출", "deny", "-", "-", "-"],
    ],
  },
  { db: getDb },
);

// ===========================================================================
// A7: 회차·참여 행·수강권·수강 관계·알림 (학생A)
// ===========================================================================

describeRlsMatrix(
  {
    title: "#63 A7 학생의 일정·수강권·알림 읽기 — SCH-09, PAY-07, NOTI-02",
    actors: ACTORS,
    cases: {
      "lesson_sessions:내 참여": {
        select: sel(`select 1 from public.lesson_sessions where id = $1`, [LS.A2]),
      },
      "lesson_sessions:남의 그룹 회차": {
        select: sel(`select 1 from public.lesson_sessions where id = $1`, [LS.R1A]),
      },
      "lesson_sessions:다른 트레이너 회차": {
        select: sel(`select 1 from public.lesson_sessions where id = $1`, [LS.B1]),
      },
      "session_attendees:내 줄": {
        select: sel(
          `select 1 from public.session_attendees where session_id = $1 and student_id = $2`,
          [LS.A2, U.SA],
        ),
      },
      "session_attendees:남의 줄": {
        select: sel(
          `select 1 from public.session_attendees where session_id = $1 and student_id = $2`,
          [LS.R1A, U.SG],
        ),
      },
      "tickets:내 수강권": { select: sel(`select 1 from public.tickets where id = $1`, [TK.A]) },
      "tickets:남의 수강권": { select: sel(`select 1 from public.tickets where id = $1`, [TK.B]) },
      "enrollments:내 수강 관계": {
        select: sel(`select 1 from public.enrollments where student_id = $1 and trainer_id = $2`, [
          U.SA,
          U.T1,
        ]),
      },
      "enrollments:남의 수강 관계": {
        select: sel(`select 1 from public.enrollments where student_id = $1`, [U.SB]),
      },
      "notifications:내 알림": {
        select: sel(`select 1 from public.notifications where id = $1`, [N.SA_UNREAD]),
      },
      "notifications:남의 알림": {
        select: sel(`select 1 from public.notifications where id = $1`, [N.T1_UNREAD]),
      },
    },
    rows: [
      ["학생A", "lesson_sessions:내 참여", "allow", "-", "-", "-"],
      ["학생A", "lesson_sessions:남의 그룹 회차", "deny", "-", "-", "-"],
      ["학생A", "lesson_sessions:다른 트레이너 회차", "deny", "-", "-", "-"],
      ["학생A", "session_attendees:내 줄", "allow", "-", "-", "-"],
      ["학생A", "session_attendees:남의 줄", "deny", "-", "-", "-"],
      ["학생A", "tickets:내 수강권", "allow", "-", "-", "-"],
      ["학생A", "tickets:남의 수강권", "deny", "-", "-", "-"],
      ["학생A", "enrollments:내 수강 관계", "allow", "-", "-", "-"],
      ["학생A", "enrollments:남의 수강 관계", "deny", "-", "-", "-"],
      ["학생A", "notifications:내 알림", "allow", "-", "-", "-"],
      ["학생A", "notifications:남의 알림", "deny", "-", "-", "-"],
    ],
  },
  { db: getDb },
);

// ===========================================================================
// A8: 정지된 트레이너 프로필 (수강 관계 있는 학생만)
// ===========================================================================

describeRlsMatrix(
  {
    title: "#63 A8 정지된 트레이너 프로필은 수강 관계 있는 학생만 — ADM-02",
    actors: ACTORS,
    cases: {
      "trainer_profiles:정지 T": { select: profile(U.T1, suspendT1) },
    },
    rows: [
      ["학생A", "trainer_profiles:정지 T", "allow", "-", "-", "-"],
      ["학생B", "trainer_profiles:정지 T", "deny", "-", "-", "-"],
    ],
  },
  { db: getDb },
);

// ===========================================================================
// 요구사항 ID를 넣은 대표 칸 (요구사항 추적 센서는 describe/it 이름만 읽는다)
// ===========================================================================

describe("#63 A 대표 칸 — 요구사항 추적", () => {
  const check = async (actor: keyof typeof ACTORS, opCase: OpCase) =>
    attempt(getDb(), ACTORS[actor], "select", opCase);

  it("MKT-01 TRN-01 anon은 공개 트레이너 프로필을 읽는다", async () => {
    expect(await check("anon", profile(U.T1))).toBe("allow");
  });
  it("TRN-08 anon은 공개 트레이너의 장르를 읽는다", async () => {
    expect(await check("anon", genres(U.T1))).toBe("allow");
  });
  it("TRN-03 anon은 판매 중 상품을 읽고 판매 중지 상품은 읽지 못한다", async () => {
    expect(await check("anon", productsOf(U.T1))).toBe("allow");
    expect(await check("anon", product(P63.T1_INACTIVE))).toBe("deny");
  });
  it("AUTH-05 anon은 pending 트레이너의 프로필·상품을 읽지 못한다", async () => {
    expect(await check("anon", profile(U63.TP))).toBe("deny");
    expect(await check("anon", product(P63.TP_ACTIVE))).toBe("deny");
  });
  it("TRN-09 REV-03 anon은 가리지 않은 후기와 답글을 읽고 가린 후기는 읽지 못한다", async () => {
    expect(await check("anon", sel(`select 1 from public.reviews where id = $1`, [RV.RV1]))).toBe(
      "allow",
    );
    expect(
      await check(
        "anon",
        sel(`select 1 from public.review_replies where review_id = $1`, [RV.RV1]),
      ),
    ).toBe("allow");
    expect(await check("anon", sel(`select 1 from public.reviews where id = $1`, [RV.RV2]))).toBe(
      "deny",
    );
  });
  it("TRN-07 anon은 프로필에 붙은 영상 행을 읽는다", async () => {
    expect(await check("anon", sel(`select 1 from public.videos where id = $1`, [V.PR1]))).toBe(
      "allow",
    );
  });
  it("AUTH-09 다른 학생은 학생A의 개인정보를 읽지 못한다", async () => {
    expect(
      await check(
        "학생B",
        sel(`select 1 from public.user_private_profiles where user_id = $1`, [U.SA]),
      ),
    ).toBe("deny");
  });
  it("HW-12 NFR-04 학생은 대상이 아닌 숙제와 다른 학생의 제출을 읽지 못한다", async () => {
    expect(
      await check("학생A", sel(`select 1 from public.homeworks where id = $1`, [HW.HW2])),
    ).toBe("deny");
    expect(
      await check("학생A", sel(`select 1 from public.submissions where id = $1`, [SUB.G])),
    ).toBe("deny");
  });
  it("SCH-09 학생은 자기 참여 회차만 읽는다", async () => {
    expect(
      await check("학생A", sel(`select 1 from public.lesson_sessions where id = $1`, [LS.A2])),
    ).toBe("allow");
    expect(
      await check("학생A", sel(`select 1 from public.lesson_sessions where id = $1`, [LS.B1])),
    ).toBe("deny");
  });
  it("PAY-07 학생은 자기 수강권(남은 횟수)을 읽는다", async () => {
    expect(
      await check(
        "학생A",
        sel(`select remaining_sessions from public.tickets where id = $1`, [TK.A]),
      ),
    ).toBe("allow");
  });
  it("NOTI-02 학생은 자기 알림만 읽는다", async () => {
    expect(
      await check("학생A", sel(`select 1 from public.notifications where id = $1`, [N.SA_UNREAD])),
    ).toBe("allow");
    expect(
      await check("학생A", sel(`select 1 from public.notifications where id = $1`, [N.T1_UNREAD])),
    ).toBe("deny");
  });
  it("ADM-02 정지된 트레이너 프로필은 수강 관계 있는 학생만 읽는다", async () => {
    expect(await check("학생A", profile(U.T1, suspendT1))).toBe("allow");
    expect(await check("학생B", profile(U.T1, suspendT1))).toBe("deny");
    expect(await check("anon", profile(U.T1, suspendT1))).toBe("deny");
  });
});
