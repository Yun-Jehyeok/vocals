// 인수 테스트 #178 트레이너 일정 변경·회차 취소·보강 만들기의 준비 데이터와 서버 함수를 부르는 장치. QA가 쓴다. 개발은 고치지 않는다.
//
// 근거: 이슈 #178 완료 조건 1~14, 팀장 결정 T1~T5(추천안: T1 A 서버 함수·클라이언트 시간 수정 정책 없앰, T2 시작 전·미차감·숙제 없는
//   회차만 취소, T3 보강 포함, T4 보강 가능 횟수, T5 schedule_changed 재사용), docs/erd.md 4장 "회차 시간 변경·회차 취소·보강"·8장,
//   docs/tech-stack.md 3.6 표, 결정 2026-11-19(트레이너 취소 = 사전 취소), PRD SCH-03, SCH-06, SCH-08, ATT-01, ATT-02, NOTI-02
//
// seed(학생 1·2, 트레이너 11~16, 운영자 99) 위에 이번 판정에 필요한 사람·수강권·회차를 서버(service_role)로 더한다.
// 새 테이블·컬럼·enum이 없어(이슈 데이터 변경) 개발 전에도 들어간다. seed의 알림은 하루 전 것으로 옮긴다
// (이번 호출이 만든 알림만 "만든 지 10분 안"이 되게, #85와 같다).
//
// 지금 시각(NOW) = 2026-12-22(화) 15:00 KST. 서버 함수에 now로 넘긴다(#73·#82와 같은 방법).
//
// ---------------------------------------------------------------------------
// 서버 함수 계약 (문서가 "이름은 개발이 정함"으로 남긴 것을 QA가 정했다. 다르게 하려면 `[질문] 받는 역할: QA`)
// ---------------------------------------------------------------------------
// Edge Function 하나: manage-session (폴더 supabase/functions/manage-session/). #73·#82와 같은 구조다.
//   supabase/functions/manage-session/core.ts 가 다음을 내보낸다(Deno 전역·npm:·jsr: 가져오기 없이, Node(vitest)에서 import 된다):
//
//   export async function manageSession(
//     deps: { db: SessionDb; env?: { EXPO_ACCESS_TOKEN?: string }; fetch?: FetchLike },
//     input: { callerId: string | null; body: unknown; now: Date },
//   ): Promise<{ ok: true; session_id: string } | { ok: false; error: ManageSessionErrorCode }>
//
//   interface SessionSql { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> }
//   interface SessionDb extends SessionSql {
//     transaction<T>(fn: (tx: SessionSql) => Promise<T>): Promise<T>   // fn이 던지면 전부 되돌린다
//   }
//
//   - callerId: 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null.
//   - db: 서버 권한(RLS를 거치지 않는) Postgres 연결. 테스트는 PGlite를 service_role로 넘긴다.
//   - now: 지금 시각. "시작 전"(starts_at > now)과 "새 시작 시각이 지금보다 뒤" 판정의 기준. 진입점은 new Date()를 넘긴다.
//   - env·fetch: 푸시(#85 공통 보내기 동작). 없으면 푸시를 건너뛴다. 진입점은 Deno.env의 EXPO_ACCESS_TOKEN과 전역 fetch를 넣는다.
//   - body (키 이름은 erd 컬럼 이름)
//       시간 변경(SCH-03): { action: "reschedule", session_id, starts_at }
//       회차 취소(SCH-06): { action: "cancel", session_id }
//       보강 만들기(SCH-08): { action: "makeup", ticket_id, starts_at, duration_min }
//       starts_at: ISO 8601 시각 글자(시간대 포함, 예 "2026-12-24T19:00:00+09:00" 또는 "…Z").
//       duration_min: 10~240 정수(분).
//       그 밖의 키(ends_at·status·kind·trainer_id·student_id·group_class_id·fixed_schedule_id 등)는 쓰지 않는다.
//   - 결과 { ok: true, session_id } — 시간 변경·취소는 body의 session_id, 보강은 새 회차 id.
//   - 오류 코드(진입점의 HTTP 상태는 개발이 정한다). 실패하면 아무 행도 생기거나 바뀌지 않고 알림·푸시도 없다.
//       unauthenticated       callerId 없음
//       not_trainer           users 행 없음, role이 student·admin, 탈퇴한 트레이너(탈퇴는 not_found여도 된다)
//       not_found             없는 회차·수강권, 다른 트레이너의 회차·수강권(남의 것과 없는 것은 같은 결과)
//       not_changeable        자기 회차지만 시작했다(starts_at ≤ now), canceled다, 차감된 참여 행이 있다(시간 변경·취소)
//       has_homework          숙제(homeworks)가 붙은 회차를 취소하려 함(결정 T2)
//       invalid_request       body 모양이 틀림, action이 셋이 아님, starts_at이 시각 글자가 아님, duration_min이 10~240 정수가 아님
//       starts_in_past        새 starts_at ≤ now (시간 변경·보강)
//       exceeds_valid_until   새 starts_at의 Asia/Seoul 날짜가 참여 행 수강권(보강은 그 수강권) valid_until보다 뒤
//       no_makeup_left        보강 가능 횟수(remaining_sessions − 그 수강권의 scheduled 회차 none 참여 행 수)가 0. 끝난 수강권은
//                             no_makeup_left 또는 not_found
//   - 같은 회차를 두 번 취소하면 두 번째는 { ok: true } 또는 not_changeable이고, 표·알림은 첫 번째 뒤와 같다(완료 조건 6).
//   - 알림 행(결정 T5): 성공하면 그 회차 참여 행 중 canceled_by = student가 아닌 행의 학생마다 type "schedule_changed",
//     payload { "ticket_id": 그 참여 행의 수강권 }. 트랜잭션이 끝난 뒤 공통 보내기 동작으로 푸시(#85). 푸시가 실패해도 결과는 ok.
//   - 로그(console.*)에 요청 본문·사용자 id를 남기지 않는다(CLAUDE.md 보안).
//   - 비밀값은 tech-stack 3.6 표대로 EXPO_ACCESS_TOKEN만 읽는다(73-attendance-function.test.ts D1 목록에 더했다).
//
// 공유 규칙(@vocals/shared) 계약은 178-shared-rules.test.ts 머리말에 있다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { SUPABASE_DIR, createTestDb } from "../helpers/db.ts";
import { SEED } from "../helpers/seed-ids.ts";

export { SEED };
export { committingDb, postgresJsRunner, savepointDb } from "./79-fixture.ts";

export const uuid178 = (n: number) => `00000000-0000-4000-8178-${String(n).padStart(12, "0")}`;
const u = uuid178;

/** 지금 시각: 2026-12-22(화) 15:00 KST */
export const NOW = new Date("2026-12-22T15:00:00+09:00");
export const kst = (local: string) => new Date(`${local}+09:00`).toISOString();

/** 트레이너 */
export const TR = {
  /** approved·is_pilot, 이번 판정의 주인공 */
  ME: u(1),
  /** approved, 다른 트레이너 */
  OTHER: u(2),
  /** suspended (ADM-02: 그래도 바꾼다) */
  SUSP: u(3),
  /** users.status = withdrawn, 프로필은 approved로 남음(가장 나쁜 경우, AUTH-07) */
  WD: u(4),
} as const;

/** 학생 */
export const ST = {
  /** ME의 파일럿 무료 1:1 정기권 TK.A */
  A: u(11),
  /** ME의 1:1 정기권 TK.B(유효기간 2027-01-10, 보강 가능 0) */
  B: u(12),
  /** ME의 그룹 반 학생(미체크) */
  G: u(13),
  /** ME의 그룹 반 학생(스스로 사전 취소) */
  H: u(14),
  /** OTHER의 학생 */
  O: u(15),
  /** SUSP의 학생 */
  S: u(16),
  /** WD의 학생 */
  W: u(17),
  /** ME의 끝난 수강권만 있는 학생 */
  E: u(18),
} as const;

export const NICK: Record<string, string> = {
  [TR.ME]: "취소코치",
  [TR.OTHER]: "남의코치",
  [TR.SUSP]: "정지코치",
  [TR.WD]: "탈퇴코치",
  [ST.A]: "파일럿학생",
  [ST.B]: "짧은학생",
  [ST.G]: "그룹학생",
  [ST.H]: "빠진학생",
  [ST.O]: "남의학생",
  [ST.S]: "정지반학생",
  [ST.W]: "탈퇴반학생",
  [ST.E]: "끝난학생",
};

const EN = {
  A: u(21),
  B: u(22),
  G: u(23),
  H: u(24),
  O: u(25),
  S: u(26),
  W: u(27),
  E: u(28),
} as const;

const PR = {
  ME_PRIV4: u(31),
  ME_GROUP: u(32),
  OTHER_PRIV4: u(33),
  SUSP_PRIV4: u(34),
  WD_PRIV4: u(35),
} as const;

export const GC = u(41);

/** 수강권 */
export const TK = {
  /** ST.A 파일럿 무료 1:1 정기 8회(상품 없음, 0원), active, 남은 6, 유효기간 2027-12-22. 보강 가능 1(아래) */
  A: u(51),
  /** ST.B 1:1 정기 4회, active, 남은 2, 유효기간 2027-01-10. 예정 미체크 2 → 보강 가능 0 */
  B: u(52),
  /** ST.G 그룹 정기 8회, active, 남은 8 */
  G: u(53),
  /** ST.H 그룹 정기 8회, active, 남은 8 */
  H: u(54),
  /** ST.O (OTHER) 1:1 정기 4회, active, 남은 4, 예정 미체크 1 */
  O: u(55),
  /** ST.S (SUSP) 1:1 정기 4회, active, 남은 4, 예정 미체크 1 */
  S: u(56),
  /** ST.W (WD) 1:1 정기 4회, active, 남은 4, 예정 미체크 1 */
  W: u(57),
  /** ST.E (ME) 1:1 정기 4회, ended(used_up), 남은 0 */
  E: u(58),
} as const;

const FS = { A: u(61), B: u(62), GC: u(63), O: u(64), S: u(65), W: u(66), E: u(67) } as const;

/** 회차 (모두 offline) */
export const LS = {
  /** TK.A 12/15(화) 19:00 50분, 출석(차감) */
  A_DONE: u(101),
  /** TK.A 12/20(토) 19:00 50분, none — 지난 미체크(보강 가능 횟수에 센다) */
  A_PAST: u(102),
  /** TK.A 12/22(화) 14:30 50분, none — 오늘, 시작했고 아직 끝나지 않음 */
  A_NOW: u(103),
  /** TK.A 12/24(목) 19:00 50분, none — 시간 변경·취소의 기본 대상 */
  A_NEXT: u(104),
  /** TK.A 12/26(토) 19:00 50분, none, 숙제가 붙어 있다 */
  A_HW: u(105),
  /** TK.A 12/29(화) 19:00 50분, 학생 사전 취소(canceled_by student) */
  A_STU: u(106),
  /** TK.A 12/31(목) 19:00 50분, canceled(트레이너 취소, 참여 행 pre_canceled·trainer) */
  A_CANCELED: u(107),
  /** TK.A 2027-01-02(토) 14:00 40분, 보강(makeup) none */
  A_MK: u(108),
  /** TK.A 2027-01-05(화) 19:00 50분, 차감된 참여 행(결석) — 시작 전이지만 차감됨(가장 나쁜 경우) */
  A_DEDUCTED: u(109),
  /** TK.B 12/23(수) 20:00 60분, none */
  B1: u(111),
  /** TK.B 12/30(수) 20:00 60분, none */
  B2: u(112),
  /** 그룹 반 12/27(일) 10:00 60분: 그룹학생 none, 빠진학생 사전 취소(student) */
  GR: u(121),
  /** OTHER 12/24(목) 18:00 50분, none */
  O1: u(131),
  /** SUSP 12/24(목) 17:00 50분, none */
  S1: u(141),
  /** WD 12/24(목) 16:00 50분, none */
  W1: u(151),
} as const;

/** 참여 행 */
export const SA = {
  A_DONE: u(201),
  A_PAST: u(202),
  A_NOW: u(203),
  A_NEXT: u(204),
  A_HW: u(205),
  A_STU: u(206),
  A_CANCELED: u(207),
  A_MK: u(208),
  A_DEDUCTED: u(209),
  B1: u(211),
  B2: u(212),
  GR_G: u(221),
  GR_H: u(222),
  O1: u(231),
  S1: u(241),
  W1: u(251),
} as const;

export const HW_ON_A_HW = u(301);

/** 기기 토큰(푸시 판정) */
export const TOKEN = {
  A: "ExponentPushToken[qa178-a]",
  G: "ExponentPushToken[qa178-g]",
  H: "ExponentPushToken[qa178-h]",
  B: "ExponentPushToken[qa178-b]",
} as const;

const people = `
update public.notifications set created_at = now() - interval '1 day';

insert into auth.users (id, email) values
${Object.entries(NICK)
  .map(([id], i) => `  ('${id}', 'qa178-${i}@example.test')`)
  .join(",\n")};

insert into public.users (id, role, nickname, status) values
${Object.entries(NICK)
  .map(
    ([id, nick]) =>
      `  ('${id}', '${Object.values(TR).includes(id as never) ? "trainer" : "student"}', '${nick}', '${id === TR.WD ? "withdrawn" : "active"}')`,
  )
  .join(",\n")};

insert into public.user_account_records (user_id, withdrawn_at, purge_after) values
${Object.keys(NICK)
  .map((id) =>
    id === TR.WD
      ? `  ('${id}', '2026-12-10 10:00:00+09', '2027-06-10 10:00:00+09')`
      : `  ('${id}', null, null)`,
  )
  .join(",\n")};

insert into public.trainer_profiles (user_id, display_name, link_slug, approval_status, is_pilot, listed, approved_at) values
  ('${TR.ME}', '취소 코치', 'qa178me00001', 'approved', true, true, '2026-11-01 10:00:00+09'),
  ('${TR.OTHER}', '남의 코치', 'qa178other01', 'approved', false, true, '2026-11-01 10:00:00+09'),
  ('${TR.SUSP}', '정지 코치', 'qa178susp001', 'suspended', false, true, '2026-11-01 10:00:00+09'),
  ('${TR.WD}', '탈퇴 코치', 'qa178wd00001', 'approved', false, true, '2026-11-01 10:00:00+09');

insert into public.trainer_business_profiles (trainer_id, business_type) values
  ('${TR.ME}', 'individual'), ('${TR.OTHER}', 'individual'),
  ('${TR.SUSP}', 'individual'), ('${TR.WD}', 'individual');

insert into public.push_tokens (user_id, token, platform) values
  ('${ST.A}', '${TOKEN.A}', 'ios'),
  ('${ST.G}', '${TOKEN.G}', 'android'),
  ('${ST.H}', '${TOKEN.H}', 'ios'),
  ('${ST.B}', '${TOKEN.B}', 'ios');
`;

const lessons = `
insert into public.enrollments (id, student_id, trainer_id, source, pilot_free, created_at) values
  ('${EN.A}', '${ST.A}', '${TR.ME}', 'trainer_link', true, '2026-12-01 10:00:00+09'),
  ('${EN.B}', '${ST.B}', '${TR.ME}', 'marketplace', false, '2026-12-01 10:00:00+09'),
  ('${EN.G}', '${ST.G}', '${TR.ME}', 'marketplace', false, '2026-12-01 10:00:00+09'),
  ('${EN.H}', '${ST.H}', '${TR.ME}', 'marketplace', false, '2026-12-01 10:00:00+09'),
  ('${EN.O}', '${ST.O}', '${TR.OTHER}', 'marketplace', false, '2026-12-01 10:00:00+09'),
  ('${EN.S}', '${ST.S}', '${TR.SUSP}', 'marketplace', false, '2026-12-01 10:00:00+09'),
  ('${EN.W}', '${ST.W}', '${TR.WD}', 'marketplace', false, '2026-12-01 10:00:00+09'),
  ('${EN.E}', '${ST.E}', '${TR.ME}', 'marketplace', false, '2026-10-01 10:00:00+09');

insert into public.lesson_products (id, trainer_id, lesson_type, ticket_type, session_count, price, duration_min, active) values
  ('${PR.ME_PRIV4}', '${TR.ME}', 'private', 'regular', 4, 200000, 60, true),
  ('${PR.ME_GROUP}', '${TR.ME}', 'group', 'regular', 8, 240000, 60, true),
  ('${PR.OTHER_PRIV4}', '${TR.OTHER}', 'private', 'regular', 4, 200000, 50, true),
  ('${PR.SUSP_PRIV4}', '${TR.SUSP}', 'private', 'regular', 4, 200000, 50, true),
  ('${PR.WD_PRIV4}', '${TR.WD}', 'private', 'regular', 4, 200000, 50, true);

insert into public.group_classes (id, trainer_id, name, capacity, duration_min) values
  ('${GC}', '${TR.ME}', '일요 그룹반', 4, 60);

insert into public.tickets
  (id, enrollment_id, product_id, lesson_type, ticket_type, total_sessions, remaining_sessions, price_paid, fee_rate,
   valid_until, group_class_id, status, end_reason)
values
  ('${TK.A}', '${EN.A}', null, 'private', 'regular', 8, 6, 0, null, '2027-12-22', null, 'active', null),
  ('${TK.B}', '${EN.B}', '${PR.ME_PRIV4}', 'private', 'regular', 4, 2, 200000, 0.08, '2027-01-10', null, 'active', null),
  ('${TK.G}', '${EN.G}', '${PR.ME_GROUP}', 'group', 'regular', 8, 8, 240000, 0.08, '2027-11-01', '${GC}', 'active', null),
  ('${TK.H}', '${EN.H}', '${PR.ME_GROUP}', 'group', 'regular', 8, 8, 240000, 0.08, '2027-11-01', '${GC}', 'active', null),
  ('${TK.O}', '${EN.O}', '${PR.OTHER_PRIV4}', 'private', 'regular', 4, 4, 200000, 0.08, '2027-11-01', null, 'active', null),
  ('${TK.S}', '${EN.S}', '${PR.SUSP_PRIV4}', 'private', 'regular', 4, 4, 200000, 0.08, '2027-11-01', null, 'active', null),
  ('${TK.W}', '${EN.W}', '${PR.WD_PRIV4}', 'private', 'regular', 4, 4, 200000, 0.08, '2027-11-01', null, 'active', null),
  ('${TK.E}', '${EN.E}', '${PR.ME_PRIV4}', 'private', 'regular', 4, 0, 200000, 0.08, '2027-10-01', null, 'ended', 'used_up');

insert into public.fixed_schedules (id, ticket_id, group_class_id, effective_from, effective_to) values
  ('${FS.A}', '${TK.A}', null, '2026-12-01', null),
  ('${FS.B}', '${TK.B}', null, '2026-12-01', null),
  ('${FS.GC}', null, '${GC}', '2026-12-01', null),
  ('${FS.O}', '${TK.O}', null, '2026-12-01', null),
  ('${FS.S}', '${TK.S}', null, '2026-12-01', null),
  ('${FS.W}', '${TK.W}', null, '2026-12-01', null),
  ('${FS.E}', '${TK.E}', null, '2026-10-01', null);

insert into public.fixed_schedule_slots (fixed_schedule_id, weekday, start_time) values
  ('${FS.A}', 2, '19:00'), ('${FS.A}', 4, '19:00'), ('${FS.B}', 3, '20:00'), ('${FS.GC}', 0, '10:00'),
  ('${FS.O}', 4, '18:00'), ('${FS.S}', 4, '17:00'), ('${FS.W}', 4, '16:00'), ('${FS.E}', 1, '19:00');
`;

type SessionDef = [
  id: string,
  trainer: string,
  fixed: string | null,
  group: string | null,
  kind: "regular" | "makeup",
  start: string,
  minutes: number,
  status: "scheduled" | "canceled",
];
const sessionDefs: SessionDef[] = [
  [LS.A_DONE, TR.ME, FS.A, null, "regular", "2026-12-15T19:00:00", 50, "scheduled"],
  [LS.A_PAST, TR.ME, FS.A, null, "regular", "2026-12-20T19:00:00", 50, "scheduled"],
  [LS.A_NOW, TR.ME, FS.A, null, "regular", "2026-12-22T14:30:00", 50, "scheduled"],
  [LS.A_NEXT, TR.ME, FS.A, null, "regular", "2026-12-24T19:00:00", 50, "scheduled"],
  [LS.A_HW, TR.ME, FS.A, null, "regular", "2026-12-26T19:00:00", 50, "scheduled"],
  [LS.A_STU, TR.ME, FS.A, null, "regular", "2026-12-29T19:00:00", 50, "scheduled"],
  [LS.A_CANCELED, TR.ME, FS.A, null, "regular", "2026-12-31T19:00:00", 50, "canceled"],
  [LS.A_MK, TR.ME, null, null, "makeup", "2027-01-02T14:00:00", 40, "scheduled"],
  [LS.A_DEDUCTED, TR.ME, FS.A, null, "regular", "2027-01-05T19:00:00", 50, "scheduled"],
  [LS.B1, TR.ME, FS.B, null, "regular", "2026-12-23T20:00:00", 60, "scheduled"],
  [LS.B2, TR.ME, FS.B, null, "regular", "2026-12-30T20:00:00", 60, "scheduled"],
  [LS.GR, TR.ME, FS.GC, GC, "regular", "2026-12-27T10:00:00", 60, "scheduled"],
  [LS.O1, TR.OTHER, FS.O, null, "regular", "2026-12-24T18:00:00", 50, "scheduled"],
  [LS.S1, TR.SUSP, FS.S, null, "regular", "2026-12-24T17:00:00", 50, "scheduled"],
  [LS.W1, TR.WD, FS.W, null, "regular", "2026-12-24T16:00:00", 50, "scheduled"],
];

type AttendeeDef = [
  id: string,
  session: string,
  ticket: string,
  student: string,
  attendance: "none" | "present" | "absent" | "pre_canceled",
  canceledBy: "student" | "trainer" | null,
];
const attendeeDefs: AttendeeDef[] = [
  [SA.A_DONE, LS.A_DONE, TK.A, ST.A, "present", null],
  [SA.A_PAST, LS.A_PAST, TK.A, ST.A, "none", null],
  [SA.A_NOW, LS.A_NOW, TK.A, ST.A, "none", null],
  [SA.A_NEXT, LS.A_NEXT, TK.A, ST.A, "none", null],
  [SA.A_HW, LS.A_HW, TK.A, ST.A, "none", null],
  [SA.A_STU, LS.A_STU, TK.A, ST.A, "pre_canceled", "student"],
  [SA.A_CANCELED, LS.A_CANCELED, TK.A, ST.A, "pre_canceled", "trainer"],
  [SA.A_MK, LS.A_MK, TK.A, ST.A, "none", null],
  [SA.A_DEDUCTED, LS.A_DEDUCTED, TK.A, ST.A, "absent", null],
  [SA.B1, LS.B1, TK.B, ST.B, "none", null],
  [SA.B2, LS.B2, TK.B, ST.B, "none", null],
  [SA.GR_G, LS.GR, TK.G, ST.G, "none", null],
  [SA.GR_H, LS.GR, TK.H, ST.H, "pre_canceled", "student"],
  [SA.O1, LS.O1, TK.O, ST.O, "none", null],
  [SA.S1, LS.S1, TK.S, ST.S, "none", null],
  [SA.W1, LS.W1, TK.W, ST.W, "none", null],
];

const sessions = `
insert into public.lesson_sessions (id, trainer_id, fixed_schedule_id, group_class_id, kind, mode, starts_at, ends_at, status) values
${sessionDefs
  .map(
    ([id, trainer, fixed, group, kind, start, minutes, status]) =>
      `  ('${id}', '${trainer}', ${fixed ? `'${fixed}'` : "null"}, ${group ? `'${group}'` : "null"}, '${kind}', 'offline', '${start}+09', ('${start}+09'::timestamptz + interval '${minutes} minutes'), '${status}')`,
  )
  .join(",\n")};

insert into public.session_attendees (id, session_id, ticket_id, student_id, attendance, canceled_by, deducted, session_amount, checked_at) values
${attendeeDefs
  .map(([id, session, ticket, student, attendance, by]) => {
    const deducted = attendance === "present" || attendance === "absent";
    const checked = attendance === "none" ? "null" : "'2026-12-15 20:00:00+09'";
    return `  ('${id}', '${session}', '${ticket}', '${student}', '${attendance}', ${by ? `'${by}'` : "null"}, ${deducted}, ${deducted && ticket !== TK.A ? 50000 : deducted ? 0 : "null"}, ${checked})`;
  })
  .join(",\n")};

insert into public.homeworks (id, session_id, trainer_id, description, due_at) values
  ('${HW_ON_A_HW}', '${LS.A_HW}', '${TR.ME}', '호흡 — 4초 들숨, 8초 날숨', '2026-12-29 19:00:00+09');
`;

export const FIXTURE_SQL = [people, lessons, sessions].join("\n");

/** seed DB + 이번 준비 데이터(서버로 넣고 커밋한다) */
export async function createBundle178Db(): Promise<PGlite> {
  const db = await createTestDb();
  try {
    await db.transaction(async (tx) => {
      await tx.exec("set local role service_role");
      await tx.exec(FIXTURE_SQL);
    });
  } catch (error) {
    await db.close();
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`#178 준비 데이터를 서버(service_role)로 넣지 못했다: ${message}`, {
      cause: error,
    });
  }
  return db;
}

// ---------------------------------------------------------------------------
// 서버 함수 불러오기
// ---------------------------------------------------------------------------

export const FUNCTION_DIR = join(SUPABASE_DIR, "functions", "manage-session");
export const CORE_PATH = join(FUNCTION_DIR, "core.ts");

export type ManageResult =
  | { ok: true; session_id: string; [key: string]: unknown }
  | { ok: false; error: string; [key: string]: unknown };
export type Sql = { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> };
export type SessionDb = Sql & { transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T> };
export type ManageSession = (
  deps: { db: SessionDb; env?: { EXPO_ACCESS_TOKEN?: string }; fetch?: unknown },
  input: { callerId: string | null; body: unknown; now: Date },
) => Promise<ManageResult>;

/** core.ts의 manageSession. 없으면(개발 전) 분명한 오류로 실패한다 */
export async function loadManageSession(): Promise<ManageSession> {
  let mod: Record<string, unknown>;
  try {
    const url = pathToFileURL(CORE_PATH).href;
    mod = (await import(/* @vite-ignore */ url)) as Record<string, unknown>;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `회차 관리 서버 함수 핵심 처리(supabase/functions/manage-session/core.ts)를 가져오지 못했다 (이슈 #178): ${message}`,
      { cause: error },
    );
  }
  const fn = mod.manageSession;
  if (typeof fn !== "function")
    throw new Error("core.ts가 manageSession 함수를 내보내지 않는다 (이슈 #178)");
  return fn as ManageSession;
}

/** 판정에 쓰는 표 전체(바뀌었는지 비교) */
export const ALL_TABLES = [
  "tickets",
  "fixed_schedules",
  "fixed_schedule_slots",
  "lesson_sessions",
  "session_attendees",
  "homeworks",
  "notifications",
  "notification_pushes",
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
