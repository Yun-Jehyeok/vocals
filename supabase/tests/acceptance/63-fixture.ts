// 인수 테스트 #63 첫 흐름 화면 — 읽기 권한(완료 조건 A)의 준비 데이터와 준비 작업. QA가 쓴다. 개발은 고치지 않는다.
//
// 이번 이슈는 새 테이블·컬럼·정책이 없다(이슈 #63 "데이터 변경"). 기존 정책으로 통과해야 하므로
// 사람·수강권·숙제·후기·알림은 앞 묶음 준비 데이터(#32 → #35 → #41, createBundle6Db)를 그대로 쓰고,
// 판정에 더 필요한 행만 seed와 겹치지 않는 id(…-8063-…)로 서버(service_role)가 넣는다.
//
// 역할 (#32·#35·#41과 같은 사람)
//   T1 = 공개 트레이너(approved, listed). 정지 T = suspendT1로 T1을 정지한 상태(ADM-02)
//   학생A = T1의 학생(TK.A active, HW1 대상, 제출 SUB.A1, 피드백 FB.A1_TEXT, 알림 N.SA_UNREAD, 후기 RV1 작성)
//   학생B = T1과 수강 관계 없음(T2의 학생), 학생G·학생H = T1 그룹 반 학생(HW2·HW3 대상)
//   TP = 이 파일이 만드는 pending 트레이너, TR = 이 파일이 만드는 rejected 트레이너(장르·판매 중 상품 있음)
// 후기: RV1 = 가리지 않은 후기(학생A, 답글 있음), RV2 = 가린 후기(학생C, 답글 있음)
import type { PGlite } from "@electric-sql/pglite";
import { N, RV, TK, U, createBundle6Db, suspendT1 } from "./41-fixture.ts";
import type { Setup } from "./41-fixture.ts";
import { FB, HW, LS, SUB, V } from "./35-fixture.ts";

export { FB, HW, LS, N, RV, SUB, TK, U, V, suspendT1 };
export type { Setup };

const uuid = (suffix: string) => `00000000-0000-4000-8063-0000000000${suffix}`;

/** 이 파일이 만드는 사용자 */
export const U63 = {
  /** pending 트레이너 (AUTH-05) */
  TP: uuid("01"),
  /** rejected 트레이너 */
  TR: uuid("02"),
} as const;

/** lesson_products */
export const P63 = {
  /** T1 판매 중지 상품 (TRN-03, 2026-11-21 결정) */
  T1_INACTIVE: uuid("11"),
  /** TP 판매 중 상품 */
  TP_ACTIVE: uuid("12"),
  /** TR 판매 중 상품 */
  TR_ACTIVE: uuid("13"),
} as const;

/** 장르 id (마이그레이션의 genres 목록, TRN-08) */
export const GENRE = { T1: 1, TP: 2, TR: 3 } as const;

export const FIXTURE_SQL = `
insert into auth.users (id, email) values
  ('${U63.TP}', 'b63.tp@example.test'),
  ('${U63.TR}', 'b63.tr@example.test');

insert into public.users (id, role, nickname) values
  ('${U63.TP}', 'trainer', '묶음63대기트레이너'),
  ('${U63.TR}', 'trainer', '묶음63거절트레이너');

insert into public.trainer_profiles (user_id, display_name, approval_status, is_pilot, listed) values
  ('${U63.TP}', '묶음63 대기', 'pending', false, true),
  ('${U63.TR}', '묶음63 거절', 'rejected', false, true);

insert into public.trainer_genres (trainer_id, genre_id) values
  ('${U.T1}', ${GENRE.T1}),
  ('${U63.TP}', ${GENRE.TP}),
  ('${U63.TR}', ${GENRE.TR});

insert into public.lesson_products
  (id, trainer_id, lesson_type, ticket_type, session_count, price, duration_min, active) values
  ('${P63.T1_INACTIVE}', '${U.T1}', 'private', 'regular', 8, 400000, 50, false),
  ('${P63.TP_ACTIVE}', '${U63.TP}', 'private', 'single', 1, 60000, 50, true),
  ('${P63.TR_ACTIVE}', '${U63.TR}', 'private', 'single', 1, 60000, 50, true);

insert into public.user_account_records (user_id, identity_key) values
  ('${U.SA}', 'b63-identity-key-sa');

insert into public.trainer_business_profiles (trainer_id, business_type) values
  ('${U.T1}', 'individual');
`;

/**
 * #41 준비 데이터(#32·#35 포함)가 들어간 테스트 DB에 #63 준비 데이터를 서버(service_role)로 넣는다(커밋).
 */
export async function createFirstFlowDb(): Promise<PGlite> {
  const db = await createBundle6Db();
  try {
    await db.transaction(async (tx) => {
      await tx.exec("set local role service_role");
      await tx.exec(FIXTURE_SQL);
    });
  } catch (error) {
    await db.close();
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`#63 준비 데이터를 서버(service_role)로 넣지 못했다: ${message}`, {
      cause: error,
    });
  }
  return db;
}
