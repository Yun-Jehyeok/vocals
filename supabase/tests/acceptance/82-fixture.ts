// 인수 테스트 #82 고정 일정 입력과 파일럿 수강권 발급(T-09)의 준비 데이터와 서버 함수를 부르는 장치. QA가 쓴다. 개발은 고치지 않는다.
//
// seed(학생 1·2, 트레이너 11~16, 운영자 99) 위에 이번 판정에 필요한 사람·수강 관계·수강권·고정 일정·회차를 서버(관리자)로 더한다.
// 준비 데이터의 수강권은 모두 상품이 있다(product_id not null). 그래서 #82 마이그레이션 전에도 들어간다.
// (상품 없는 파일럿 수강권은 서버 함수가 만들거나 82-schema-shared.test.ts가 직접 넣어 본다.)
//
// 지금 시각(NOW) = 2026-12-14(월) 15:00 KST. 서버 함수에 now로 넘긴다(#73과 같은 방법).
//
// ---------------------------------------------------------------------------
// 서버 함수 계약 (이슈 #82, 팀장 결정 2026-12-11 #82 (1)~(5), docs/erd.md 3장 "파일럿 수강권 발급"·4장 "고정 일정 입력·수정".
// 이름·입력 키·오류 코드는 문서가 "개발이 정한다"고 남긴 것을 QA가 정했다. 다르게 하려면 `[질문] 받는 역할: QA`)
// ---------------------------------------------------------------------------
// Edge Function 이름: set-fixed-schedule (폴더 supabase/functions/set-fixed-schedule/). #73·#79·#81과 같은 구조다.
//   supabase/functions/set-fixed-schedule/core.ts 가 다음을 내보낸다(Deno 전역·npm:·jsr: 가져오기 없이, Node(vitest)에서 import 된다):
//
//   export async function setFixedSchedule(
//     deps: { db: ScheduleDb },
//     input: { callerId: string | null; body: unknown; now: Date },
//   ): Promise<{ ok: true; ticket_id: string } | { ok: false; error: SetFixedScheduleErrorCode }>
//
//   interface ScheduleSql { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> }
//   interface ScheduleDb extends ScheduleSql {
//     transaction<T>(fn: (tx: ScheduleSql) => Promise<T>): Promise<T>   // fn이 던지면 전부 되돌린다
//   }
//
//   - callerId: 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null.
//   - now: 지금 시각. 오늘(Asia/Seoul) 판정, "지금보다 뒤인 슬롯만", 발급일(valid_until), 수정 때 지울 회차의 기준이다.
//     진입점은 new Date()를 넘긴다.
//   - db: 서버 권한(RLS를 거치지 않는) Postgres 연결(#81과 같음). 테스트는 PGlite를 service_role로 넘긴다.
//   - body (T-09의 세 모드. 키 이름은 erd 컬럼 이름)
//       발급(파일럿):   { mode: "issue",  enrollment_id, session_count, duration_min, effective_from, slots }
//       첫 일정(결제):  { mode: "first",  ticket_id, effective_from, slots }
//       수정:           { mode: "change", ticket_id, effective_from, slots }
//       effective_from: "YYYY-MM-DD" (발급·첫 일정은 시작일, 수정은 적용일. Asia/Seoul 날짜)
//       slots: [{ weekday: 0~6 (0 = 일요일), start_time: "HH:MM" }] (Asia/Seoul)
//       그 밖의 키(price_paid·fee_rate·status·product_id·valid_until·total_sessions·remaining_sessions·duration_min(발급 외) 등)는 쓰지 않는다.
//   - 결과 { ok: true, ticket_id } — 발급이면 새 수강권 id, 첫 일정·수정이면 body의 ticket_id.
//   - 오류 코드(진입점의 HTTP 상태는 개발이 정한다). 실패하면 아무 행도 생기거나 바뀌지 않는다.
//       unauthenticated      callerId 없음
//       not_trainer          users 행 없음, role이 student·admin (탈퇴한 트레이너는 not_trainer 또는 not_found)
//       not_found            대상 없음: 없는 id, 남의 수강 관계·수강권, 조건에 맞지 않는 상태(pilot_free = false, 탈퇴한 학생,
//                            그룹·일회권·waiting_schedule이 아닌 수강권에 first, active가 아닌 수강권에 change 등).
//                            남의 것과 없는 것은 같은 결과 객체다(erd 4장 "구분하지 않는다").
//       not_pilot            발급인데 트레이너가 is_pilot = false (PLT-05). 승인 전·정지 트레이너의 발급은 not_pilot·not_found·not_trainer 중 하나
//       already_issued       발급인데 그 수강 관계에 수강권이 이미 있다(동시에 두 번 불린 나중 것 포함)
//       invalid_request      body 모양이 틀림, 입력값 오류(slots 0개·중복·weekday 범위 밖·시각에 초, effective_from이 오늘보다 앞,
//                            session_count 1~100 밖, duration_min 10~240 밖·정수 아님)
//       exceeds_valid_until  마지막 회차 날짜(Asia/Seoul)가 수강권 valid_until보다 뒤
//   - 알림 행: 발급·첫 일정 → 학생에게 type "schedule_set", 수정 → "schedule_changed". payload { "ticket_id": uuid }(erd 8장).
//   - 로그(console.*)에 요청 본문·사용자 id를 남기지 않는다(CLAUDE.md 보안).
//
// 공유 규칙(@vocals/shared) 계약은 82-schema-shared.test.ts 머리말에 있다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { SUPABASE_DIR, createTestDb } from "../helpers/db.ts";
import { SEED } from "../helpers/seed-ids.ts";

export { SEED };
export { committingDb, postgresJsRunner, savepointDb } from "./79-fixture.ts";

export const uuid82 = (n: number) => `00000000-0000-4000-8082-${String(n).padStart(12, "0")}`;
const u = uuid82;

/** 지금 시각: 2026-12-14(월) 15:00 KST */
export const NOW = new Date("2026-12-14T15:00:00+09:00");
/** NOW의 Asia/Seoul 날짜와 1년 뒤 같은 날짜 (PLT-04) */
export const TODAY = "2026-12-14";
export const TODAY_PLUS_1Y = "2027-12-14";
export const kst = (local: string) => new Date(`${local}+09:00`).toISOString();

/** 이번에 더하는 학생 */
export const ST = {
  /** 발급 대상: PILOT과 pilot_free 수강 관계(수강권 없음). UNPILOT·SUSP·PEND·WD와도 pilot_free 수강 관계(수강권 없음) */
  A: u(1),
  /** PILOT과 pilot_free 수강 관계(수강권 없음) — 두 번 부르기·동시 호출 */
  B: u(2),
  /** PILOT과 marketplace·pilot_free false 수강 관계(수강권 없음) */
  C: u(3),
  /** 탈퇴 학생: PILOT과 pilot_free 수강 관계(수강권 없음) */
  WD: u(4),
  /** PILOT2와 pilot_free 수강 관계(수강권 없음) — PILOT에게는 남의 수강 관계 */
  D: u(5),
  /** NORMAL 트레이너의 수강권들(첫 일정·수정) */
  E: u(6),
  /** SUSP·UNPILOT·WD 트레이너의 수강권, PILOT과 끝난 파일럿 수강권 */
  F: u(7),
} as const;

/** 이번에 더하는 트레이너 */
export const TR = {
  /** approved·is_pilot */
  PILOT: u(11),
  /** approved·is_pilot (다른 트레이너) */
  PILOT2: u(12),
  /** approved·is_pilot = false (파일럿 해제, PLT-05) */
  UNPILOT: u(13),
  /** suspended·is_pilot */
  SUSP: u(14),
  /** pending·is_pilot */
  PEND: u(15),
  /** users.status = withdrawn, 프로필은 approved·is_pilot로 남음(가장 나쁜 경우) */
  WD: u(16),
  /** approved·is_pilot = false 일반 트레이너(결제한 수강권) */
  NORMAL: u(17),
} as const;

/** 수강 관계 */
export const EN = {
  A_PILOT: u(21),
  B_PILOT: u(22),
  C_PILOT: u(23),
  WD_PILOT: u(24),
  D_PILOT2: u(25),
  A_UNPILOT: u(26),
  A_SUSP: u(27),
  A_PEND: u(28),
  A_WD: u(29),
  E_NORMAL: u(30),
  F_SUSP: u(31),
  F_UNPILOT: u(32),
  F_WD: u(33),
  /** ST.F–PILOT pilot_free, 끝난 수강권 하나(다시 발급은 이번 범위 밖) */
  F_PILOT: u(34),
} as const;

/** 상품 */
export const PR = {
  /** NORMAL 1:1 정기 4회 60분 */
  N_PRIV4: u(41),
  /** NORMAL 1:1 정기 9회 50분 */
  N_PRIV9: u(42),
  /** NORMAL 그룹 정기 4회 60분 */
  N_GROUP: u(43),
  /** NORMAL 1:1 일회권 60분 */
  N_SINGLE: u(44),
  /** SUSP 1:1 정기 4회 60분 */
  S_PRIV4: u(45),
  /** UNPILOT 1:1 정기 4회 50분 */
  U_PRIV4: u(46),
  /** WD 1:1 정기 4회 50분 */
  W_PRIV4: u(47),
  /** PILOT 1:1 정기 8회 50분 */
  P_PRIV8: u(48),
} as const;

/** 수강권 */
export const TK = {
  /** NORMAL 1:1 정기 4회(60분), waiting_schedule, 남은 4 — 완료 조건 11 */
  WAIT: u(51),
  WAIT_GROUP: u(52),
  WAIT_SINGLE: u(53),
  /** NORMAL 1:1 정기 9회(50분), active, 남은 7 — 수정 판정(12~14) */
  ACT: u(54),
  /** NORMAL 1:1 정기 4회, ended(used_up) */
  ENDED: u(55),
  /** NORMAL 1:1 정기 4회(60분), active, 남은 3, valid_until 2027-01-01 — 유효기간 넘음 */
  SHORT: u(56),
  /** NORMAL 1:1 정기 4회(60분), active, 고정 일정 effective_from 2026-12-21(아직 시작 전) */
  FUT: u(57),
  /** SUSP 1:1 정기 4회(60분), waiting_schedule */
  S_WAIT: u(58),
  /** SUSP 1:1 정기 4회(60분), active */
  S_ACT: u(59),
  /** UNPILOT 1:1 정기 4회(50분), active, 0원(파일럿 때 발급) */
  U_ACT: u(60),
  /** WD 1:1 정기 4회(50분), active */
  W_ACT: u(61),
  /** PILOT 파일럿 0원 8회, ended(used_up) */
  F_ENDED_PILOT: u(62),
} as const;

/** 고정 일정 */
export const FS = {
  ACT: u(70),
  FUT: u(71),
  SHORT: u(72),
  S_ACT: u(73),
  U_ACT: u(74),
  W_ACT: u(75),
} as const;

/** 회차 */
export const LS = {
  /** 12/01(화) 19:00 50분 출석(차감) */
  ACT1: u(101),
  /** 12/08(화) 19:00 50분 결석(차감) */
  ACT2: u(102),
  /** 12/14(월) 10:00 50분 none — 오늘이지만 NOW 전에 시작(트레이너가 옮긴 회차) */
  ACT3: u(103),
  /** 12/15(화) 19:00 40분 none — 트레이너가 길이를 바꾼 회차. 지울 회차 중 가장 이르다 */
  ACT4: u(104),
  /** 12/22(화) 19:00 50분 학생 사전 취소 */
  ACT5: u(105),
  /** 12/29(화) 19:00 50분 canceled(트레이너 취소, 사전 취소 trainer) */
  ACT6: u(106),
  /** 12/30(수) 14:00 50분 보강(makeup) none */
  ACT7: u(107),
  /** 2027-01-05(화) 19:00 50분 none */
  ACT8: u(108),
  /** 2027-01-12(화) 19:00 50분 none */
  ACT9: u(109),
  /** FUT: 12/21·12/28·1/04·1/11(월) 18:00 60분 none */
  FUT: [u(111), u(112), u(113), u(114)] as const,
  /** SHORT: 12/08 출석(차감), 12/15·12/22·12/29(화) 20:00 60분 none */
  SH0: u(120),
  SH: [u(121), u(122), u(123)] as const,
  /** S_ACT: 12/16·12/23(수) 18:00 60분 none */
  S: [u(131), u(132)] as const,
  /** U_ACT: 12/17·12/24(목) 18:00 50분 none */
  U: [u(141), u(142)] as const,
  /** W_ACT: 12/18·12/25(금) 18:00 50분 none */
  W: [u(151), u(152)] as const,
} as const;

/** 지울 회차(TK.ACT, 적용일 = 오늘) */
export const ACT_DELETABLE_FROM_TODAY = [LS.ACT4, LS.ACT8, LS.ACT9] as const;
/** 그대로 남아야 하는 회차(TK.ACT, 적용일 = 오늘) */
export const ACT_KEPT = [LS.ACT1, LS.ACT2, LS.ACT3, LS.ACT5, LS.ACT6, LS.ACT7] as const;

const people = `
insert into auth.users (id, email) values
  ('${ST.A}', 'qa82-a@example.test'), ('${ST.B}', 'qa82-b@example.test'), ('${ST.C}', 'qa82-c@example.test'),
  ('${ST.WD}', 'qa82-wd@example.test'), ('${ST.D}', 'qa82-d@example.test'), ('${ST.E}', 'qa82-e@example.test'),
  ('${ST.F}', 'qa82-f@example.test'),
  ('${TR.PILOT}', 'qa82-pilot@example.test'), ('${TR.PILOT2}', 'qa82-pilot2@example.test'),
  ('${TR.UNPILOT}', 'qa82-unpilot@example.test'), ('${TR.SUSP}', 'qa82-susp@example.test'),
  ('${TR.PEND}', 'qa82-pend@example.test'), ('${TR.WD}', 'qa82-wdtr@example.test'),
  ('${TR.NORMAL}', 'qa82-normal@example.test');

insert into public.users (id, role, nickname, status) values
  ('${ST.A}', 'student', '발급학생', 'active'),
  ('${ST.B}', 'student', '두번학생', 'active'),
  ('${ST.C}', 'student', '목록학생', 'active'),
  ('${ST.WD}', 'student', '탈퇴학생', 'withdrawn'),
  ('${ST.D}', 'student', '남의학생', 'active'),
  ('${ST.E}', 'student', '결제학생', 'active'),
  ('${ST.F}', 'student', '여러학생', 'active'),
  ('${TR.PILOT}', 'trainer', '파일럿코치', 'active'),
  ('${TR.PILOT2}', 'trainer', '파일럿코치둘', 'active'),
  ('${TR.UNPILOT}', 'trainer', '해제코치', 'active'),
  ('${TR.SUSP}', 'trainer', '정지코치', 'active'),
  ('${TR.PEND}', 'trainer', '대기코치', 'active'),
  ('${TR.WD}', 'trainer', '탈퇴코치', 'withdrawn'),
  ('${TR.NORMAL}', 'trainer', '일반코치', 'active');

insert into public.user_account_records (user_id, withdrawn_at, purge_after) values
  ('${ST.A}', null, null), ('${ST.B}', null, null), ('${ST.C}', null, null),
  ('${ST.WD}', '2026-12-01 10:00:00+09', '2027-06-01 10:00:00+09'),
  ('${ST.D}', null, null), ('${ST.E}', null, null), ('${ST.F}', null, null),
  ('${TR.PILOT}', null, null), ('${TR.PILOT2}', null, null), ('${TR.UNPILOT}', null, null),
  ('${TR.SUSP}', null, null), ('${TR.PEND}', null, null),
  ('${TR.WD}', '2026-12-01 10:00:00+09', '2027-06-01 10:00:00+09'),
  ('${TR.NORMAL}', null, null);

insert into public.trainer_profiles (user_id, display_name, link_slug, approval_status, is_pilot, listed, approved_at) values
  ('${TR.PILOT}', '파일럿 코치', 'qa82pilot001', 'approved', true, true, '2026-11-01 10:00:00+09'),
  ('${TR.PILOT2}', '파일럿 코치 둘', 'qa82pilot002', 'approved', true, true, '2026-11-01 10:00:00+09'),
  ('${TR.UNPILOT}', '해제된 코치', 'qa82unpilot1', 'approved', false, true, '2026-11-01 10:00:00+09'),
  ('${TR.SUSP}', '정지된 코치', 'qa82suspend1', 'suspended', true, true, '2026-11-01 10:00:00+09'),
  ('${TR.PEND}', '대기 코치', 'qa82pending1', 'pending', true, true, null),
  ('${TR.WD}', '탈퇴한 코치', 'qa82wdtrain1', 'approved', true, true, '2026-11-01 10:00:00+09'),
  ('${TR.NORMAL}', '일반 코치', 'qa82normal01', 'approved', false, true, '2026-11-01 10:00:00+09');

insert into public.trainer_business_profiles (trainer_id, business_type) values
  ('${TR.PILOT}', 'individual'), ('${TR.PILOT2}', 'individual'), ('${TR.UNPILOT}', 'individual'),
  ('${TR.SUSP}', 'individual'), ('${TR.PEND}', 'individual'), ('${TR.WD}', 'individual'),
  ('${TR.NORMAL}', 'individual');
`;

const enrollments = `
insert into public.enrollments (id, student_id, trainer_id, source, pilot_free, created_at) values
  ('${EN.A_PILOT}', '${ST.A}', '${TR.PILOT}', 'trainer_link', true, '2026-12-10 10:00:00+09'),
  ('${EN.B_PILOT}', '${ST.B}', '${TR.PILOT}', 'trainer_link', true, '2026-12-10 10:00:00+09'),
  ('${EN.C_PILOT}', '${ST.C}', '${TR.PILOT}', 'marketplace', false, '2026-12-10 10:00:00+09'),
  ('${EN.WD_PILOT}', '${ST.WD}', '${TR.PILOT}', 'trainer_link', true, '2026-11-10 10:00:00+09'),
  ('${EN.D_PILOT2}', '${ST.D}', '${TR.PILOT2}', 'trainer_link', true, '2026-12-10 10:00:00+09'),
  ('${EN.A_UNPILOT}', '${ST.A}', '${TR.UNPILOT}', 'trainer_link', true, '2026-11-20 10:00:00+09'),
  ('${EN.A_SUSP}', '${ST.A}', '${TR.SUSP}', 'trainer_link', true, '2026-11-20 10:00:00+09'),
  ('${EN.A_PEND}', '${ST.A}', '${TR.PEND}', 'trainer_link', true, '2026-11-20 10:00:00+09'),
  ('${EN.A_WD}', '${ST.A}', '${TR.WD}', 'trainer_link', true, '2026-11-20 10:00:00+09'),
  ('${EN.E_NORMAL}', '${ST.E}', '${TR.NORMAL}', 'marketplace', false, '2026-11-20 10:00:00+09'),
  ('${EN.F_SUSP}', '${ST.F}', '${TR.SUSP}', 'marketplace', false, '2026-11-20 10:00:00+09'),
  ('${EN.F_UNPILOT}', '${ST.F}', '${TR.UNPILOT}', 'trainer_link', true, '2026-11-20 10:00:00+09'),
  ('${EN.F_WD}', '${ST.F}', '${TR.WD}', 'trainer_link', true, '2026-11-20 10:00:00+09'),
  ('${EN.F_PILOT}', '${ST.F}', '${TR.PILOT}', 'trainer_link', true, '2026-10-01 10:00:00+09');

insert into public.lesson_products (id, trainer_id, lesson_type, ticket_type, session_count, price, duration_min, active) values
  ('${PR.N_PRIV4}', '${TR.NORMAL}', 'private', 'regular', 4, 200000, 60, true),
  ('${PR.N_PRIV9}', '${TR.NORMAL}', 'private', 'regular', 9, 450000, 50, true),
  ('${PR.N_GROUP}', '${TR.NORMAL}', 'group', 'regular', 4, 120000, 60, true),
  ('${PR.N_SINGLE}', '${TR.NORMAL}', 'private', 'single', 1, 60000, 60, true),
  ('${PR.S_PRIV4}', '${TR.SUSP}', 'private', 'regular', 4, 200000, 60, true),
  ('${PR.U_PRIV4}', '${TR.UNPILOT}', 'private', 'regular', 4, 200000, 50, true),
  ('${PR.W_PRIV4}', '${TR.WD}', 'private', 'regular', 4, 200000, 50, true),
  ('${PR.P_PRIV8}', '${TR.PILOT}', 'private', 'regular', 8, 320000, 50, true);
`;

// 수강권: 상품이 모두 있다(#82 마이그레이션 전에도 들어간다). 결제 행은 두지 않는다(#73과 같음, payment_id null).
const ticket = (
  id: string,
  enrollment: string,
  product: string,
  lesson: "private" | "group",
  kind: "regular" | "single",
  total: number,
  remaining: number,
  price: number,
  status: "waiting_schedule" | "active" | "ended",
  validUntil = "2027-11-20",
  feeRate: string = price > 0 ? "0.08" : "null",
) =>
  `('${id}', '${enrollment}', '${product}', '${lesson}', '${kind}', ${total}, ${remaining}, ${price}, ${feeRate}, '${validUntil}', '${status}', ${
    status === "ended" ? "'used_up'" : "null"
  })`;

const tickets = `
insert into public.tickets
  (id, enrollment_id, product_id, lesson_type, ticket_type, total_sessions, remaining_sessions, price_paid, fee_rate, valid_until, status, end_reason)
values
  ${[
    ticket(
      TK.WAIT,
      EN.E_NORMAL,
      PR.N_PRIV4,
      "private",
      "regular",
      4,
      4,
      200000,
      "waiting_schedule",
      "2027-12-01",
    ),
    ticket(
      TK.WAIT_GROUP,
      EN.E_NORMAL,
      PR.N_GROUP,
      "group",
      "regular",
      4,
      4,
      120000,
      "waiting_schedule",
    ),
    ticket(
      TK.WAIT_SINGLE,
      EN.E_NORMAL,
      PR.N_SINGLE,
      "private",
      "single",
      1,
      1,
      60000,
      "waiting_schedule",
    ),
    ticket(
      TK.ACT,
      EN.E_NORMAL,
      PR.N_PRIV9,
      "private",
      "regular",
      9,
      7,
      450000,
      "active",
      "2027-12-01",
    ),
    ticket(TK.ENDED, EN.E_NORMAL, PR.N_PRIV4, "private", "regular", 4, 0, 200000, "ended"),
    ticket(
      TK.SHORT,
      EN.E_NORMAL,
      PR.N_PRIV4,
      "private",
      "regular",
      4,
      3,
      200000,
      "active",
      "2027-01-01",
    ),
    ticket(
      TK.FUT,
      EN.E_NORMAL,
      PR.N_PRIV4,
      "private",
      "regular",
      4,
      4,
      200000,
      "active",
      "2027-12-01",
    ),
    ticket(
      TK.S_WAIT,
      EN.F_SUSP,
      PR.S_PRIV4,
      "private",
      "regular",
      4,
      4,
      200000,
      "waiting_schedule",
    ),
    ticket(TK.S_ACT, EN.F_SUSP, PR.S_PRIV4, "private", "regular", 4, 4, 200000, "active"),
    ticket(TK.U_ACT, EN.F_UNPILOT, PR.U_PRIV4, "private", "regular", 4, 4, 0, "active"),
    ticket(TK.W_ACT, EN.F_WD, PR.W_PRIV4, "private", "regular", 4, 4, 200000, "active"),
    ticket(
      TK.F_ENDED_PILOT,
      EN.F_PILOT,
      PR.P_PRIV8,
      "private",
      "regular",
      8,
      0,
      0,
      "ended",
      "2027-10-01",
    ),
  ].join(",\n  ")};
`;

const schedules = `
insert into public.fixed_schedules (id, ticket_id, effective_from, effective_to) values
  ('${FS.ACT}', '${TK.ACT}', '2026-12-01', null),
  ('${FS.FUT}', '${TK.FUT}', '2026-12-21', null),
  ('${FS.SHORT}', '${TK.SHORT}', '2026-12-01', null),
  ('${FS.S_ACT}', '${TK.S_ACT}', '2026-12-01', null),
  ('${FS.U_ACT}', '${TK.U_ACT}', '2026-12-01', null),
  ('${FS.W_ACT}', '${TK.W_ACT}', '2026-12-01', null);

insert into public.fixed_schedule_slots (fixed_schedule_id, weekday, start_time) values
  ('${FS.ACT}', 2, '19:00'),
  ('${FS.FUT}', 1, '18:00'),
  ('${FS.SHORT}', 2, '20:00'),
  ('${FS.S_ACT}', 3, '18:00'),
  ('${FS.U_ACT}', 4, '18:00'),
  ('${FS.W_ACT}', 5, '18:00');
`;

type SessionDef = {
  id: string;
  trainer: string;
  fixed: string | null;
  kind: "regular" | "makeup";
  start: string;
  minutes: number;
  status?: "scheduled" | "canceled";
};
const sessionDefs: SessionDef[] = [
  {
    id: LS.ACT1,
    trainer: TR.NORMAL,
    fixed: FS.ACT,
    kind: "regular",
    start: "2026-12-01T19:00:00",
    minutes: 50,
  },
  {
    id: LS.ACT2,
    trainer: TR.NORMAL,
    fixed: FS.ACT,
    kind: "regular",
    start: "2026-12-08T19:00:00",
    minutes: 50,
  },
  {
    id: LS.ACT3,
    trainer: TR.NORMAL,
    fixed: FS.ACT,
    kind: "regular",
    start: "2026-12-14T10:00:00",
    minutes: 50,
  },
  {
    id: LS.ACT4,
    trainer: TR.NORMAL,
    fixed: FS.ACT,
    kind: "regular",
    start: "2026-12-15T19:00:00",
    minutes: 40,
  },
  {
    id: LS.ACT5,
    trainer: TR.NORMAL,
    fixed: FS.ACT,
    kind: "regular",
    start: "2026-12-22T19:00:00",
    minutes: 50,
  },
  {
    id: LS.ACT6,
    trainer: TR.NORMAL,
    fixed: FS.ACT,
    kind: "regular",
    start: "2026-12-29T19:00:00",
    minutes: 50,
    status: "canceled",
  },
  {
    id: LS.ACT7,
    trainer: TR.NORMAL,
    fixed: null,
    kind: "makeup",
    start: "2026-12-30T14:00:00",
    minutes: 50,
  },
  {
    id: LS.ACT8,
    trainer: TR.NORMAL,
    fixed: FS.ACT,
    kind: "regular",
    start: "2027-01-05T19:00:00",
    minutes: 50,
  },
  {
    id: LS.ACT9,
    trainer: TR.NORMAL,
    fixed: FS.ACT,
    kind: "regular",
    start: "2027-01-12T19:00:00",
    minutes: 50,
  },
  ...["2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11"].map((day, i) => ({
    id: LS.FUT[i] as string,
    trainer: TR.NORMAL,
    fixed: FS.FUT,
    kind: "regular" as const,
    start: `${day}T18:00:00`,
    minutes: 60,
  })),
  {
    id: LS.SH0,
    trainer: TR.NORMAL,
    fixed: FS.SHORT,
    kind: "regular",
    start: "2026-12-08T20:00:00",
    minutes: 60,
  },
  ...["2026-12-15", "2026-12-22", "2026-12-29"].map((day, i) => ({
    id: LS.SH[i] as string,
    trainer: TR.NORMAL,
    fixed: FS.SHORT,
    kind: "regular" as const,
    start: `${day}T20:00:00`,
    minutes: 60,
  })),
  ...["2026-12-16", "2026-12-23"].map((day, i) => ({
    id: LS.S[i] as string,
    trainer: TR.SUSP,
    fixed: FS.S_ACT,
    kind: "regular" as const,
    start: `${day}T18:00:00`,
    minutes: 60,
  })),
  ...["2026-12-17", "2026-12-24"].map((day, i) => ({
    id: LS.U[i] as string,
    trainer: TR.UNPILOT,
    fixed: FS.U_ACT,
    kind: "regular" as const,
    start: `${day}T18:00:00`,
    minutes: 50,
  })),
  ...["2026-12-18", "2026-12-25"].map((day, i) => ({
    id: LS.W[i] as string,
    trainer: TR.WD,
    fixed: FS.W_ACT,
    kind: "regular" as const,
    start: `${day}T18:00:00`,
    minutes: 50,
  })),
];

type AttendeeDef = {
  session: string;
  ticket: string;
  student: string;
  attendance: "none" | "present" | "absent" | "pre_canceled";
  canceledBy?: "student" | "trainer" | undefined;
};
const att = (
  session: string,
  ticketId: string,
  student: string,
  attendance: AttendeeDef["attendance"] = "none",
  canceledBy?: AttendeeDef["canceledBy"],
): AttendeeDef => ({ session, ticket: ticketId, student, attendance, canceledBy });
const attendeeDefs: AttendeeDef[] = [
  att(LS.ACT1, TK.ACT, ST.E, "present"),
  att(LS.ACT2, TK.ACT, ST.E, "absent"),
  att(LS.ACT3, TK.ACT, ST.E),
  att(LS.ACT4, TK.ACT, ST.E),
  att(LS.ACT5, TK.ACT, ST.E, "pre_canceled", "student"),
  att(LS.ACT6, TK.ACT, ST.E, "pre_canceled", "trainer"),
  att(LS.ACT7, TK.ACT, ST.E),
  att(LS.ACT8, TK.ACT, ST.E),
  att(LS.ACT9, TK.ACT, ST.E),
  ...LS.FUT.map((s) => att(s, TK.FUT, ST.E)),
  att(LS.SH0, TK.SHORT, ST.E, "present"),
  ...LS.SH.map((s) => att(s, TK.SHORT, ST.E)),
  ...LS.S.map((s) => att(s, TK.S_ACT, ST.F)),
  ...LS.U.map((s) => att(s, TK.U_ACT, ST.F)),
  ...LS.W.map((s) => att(s, TK.W_ACT, ST.F)),
];

const sessions = `
insert into public.lesson_sessions (id, trainer_id, fixed_schedule_id, kind, mode, starts_at, ends_at, status) values
  ${sessionDefs
    .map(
      (s) =>
        `('${s.id}', '${s.trainer}', ${s.fixed ? `'${s.fixed}'` : "null"}, '${s.kind}', 'offline', '${s.start}+09', ('${s.start}+09'::timestamptz + interval '${s.minutes} minutes'), '${s.status ?? "scheduled"}')`,
    )
    .join(",\n  ")};

insert into public.session_attendees (session_id, ticket_id, student_id, attendance, canceled_by, deducted, session_amount, checked_at) values
  ${attendeeDefs
    .map((a) => {
      const deducted = a.attendance === "present" || a.attendance === "absent";
      return `('${a.session}', '${a.ticket}', '${a.student}', '${a.attendance}', ${a.canceledBy ? `'${a.canceledBy}'` : "null"}, ${deducted}, ${deducted ? 50000 : "null"}, ${deducted ? "'2026-12-10 21:00:00+09'" : "null"})`;
    })
    .join(",\n  ")};
`;

export const FIXTURE_SQL = [people, enrollments, tickets, schedules, sessions].join("\n");

/** seed DB + 이번 준비 데이터 */
export async function createBundle82Db(): Promise<PGlite> {
  const db = await createTestDb();
  try {
    await db.exec(FIXTURE_SQL);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`#82 준비 데이터 적용 실패: ${message}`, { cause: error });
  }
  return db;
}

// ---------------------------------------------------------------------------
// 서버 함수 불러오기
// ---------------------------------------------------------------------------

export const FUNCTION_DIR = join(SUPABASE_DIR, "functions", "set-fixed-schedule");
export const CORE_PATH = join(FUNCTION_DIR, "core.ts");

export type ScheduleResult =
  | { ok: true; ticket_id: string; [key: string]: unknown }
  | { ok: false; error: string; [key: string]: unknown };
export type Sql = { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> };
export type ScheduleDb = Sql & { transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T> };
export type SetFixedSchedule = (
  deps: { db: ScheduleDb },
  input: { callerId: string | null; body: unknown; now: Date },
) => Promise<ScheduleResult>;

/** core.ts의 setFixedSchedule. 없으면(개발 전) 분명한 오류로 실패한다 */
export async function loadSetFixedSchedule(): Promise<SetFixedSchedule> {
  let mod: Record<string, unknown>;
  try {
    const url = pathToFileURL(CORE_PATH).href;
    mod = (await import(/* @vite-ignore */ url)) as Record<string, unknown>;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `고정 일정 서버 함수 핵심 처리(supabase/functions/set-fixed-schedule/core.ts)를 가져오지 못했다 (이슈 #82): ${message}`,
      { cause: error },
    );
  }
  const fn = mod.setFixedSchedule;
  if (typeof fn !== "function")
    throw new Error("core.ts가 setFixedSchedule 함수를 내보내지 않는다 (이슈 #82)");
  return fn as SetFixedSchedule;
}

/** 판정에 쓰는 표 전체(바뀌었는지 비교) */
export const ALL_TABLES = [
  "users",
  "user_account_records",
  "trainer_profiles",
  "lesson_products",
  "group_classes",
  "enrollments",
  "payments",
  "tickets",
  "refund_requests",
  "refunds",
  "fixed_schedules",
  "fixed_schedule_slots",
  "lesson_sessions",
  "session_attendees",
  "homeworks",
  "chat_rooms",
  "chat_members",
  "messages",
  "notifications",
] as const;

export async function snapshot(
  tx: Transaction | PGlite,
  tables: readonly string[] = ALL_TABLES,
): Promise<Record<string, unknown>> {
  const parts = tables
    .map((t) => `'${t}', (select coalesce(json_agg(x order by x::text), '[]') from public.${t} x)`)
    .join(",\n");
  const r = await tx.query<{ s: Record<string, unknown> }>(
    `select json_build_object(${parts}) as s`,
  );
  return r.rows[0]?.s ?? {};
}
