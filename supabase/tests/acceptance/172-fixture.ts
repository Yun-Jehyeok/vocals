// 인수 테스트 #172 탈퇴 계정 보관 기간 뒤 실제 삭제 배치(AUTH-08, HW-14, NFR-04)의 준비 데이터, 외부 대역(Mux·Storage·Auth),
// 서버 함수 purge-expired를 부르는 장치. QA가 쓴다. 개발은 고치지 않는다.
//
// 근거: 이슈 #172 완료 조건 1~16, docs/erd.md 2장 "보관 기간 뒤 삭제 배치"·5장 "보관 기한"(문서 PR #173),
//   docs/tech-stack.md 3.2 "보관 기간 뒤 삭제 배치", PRD AUTH-07, AUTH-08, HW-14, NFR-04.
// 결정 D1~D6: 이 테스트를 쓸 때 답이 없어 모두 추천 A로 썼다(team.md). 그중 D1(지우는 범위)·D6(삭제 뒤 재가입)은 PM 답 대기라
//   추천안 기준이다. PM이 다르게 정하면 QA가 고친다. D2 auth soft delete, D3 같은 배치에서 예고 기록 + 30일 지난 영상만,
//   D4 결제·환불·정산 행이 이어진 계정 건너뜀, D5 매일 04:00 KST(UTC 0 19 * * *)·상한은 개발이 정함.
//
// ---------------------------------------------------------------------------
// 서버 함수 계약 (이슈 #172, erd 2장·5장, tech-stack 3.2. 이름·입력 키·결과 모양 중 문서가 정하지 않은 것은 QA가 정했다.
// 다르게 하려면 `[질문] 받는 역할: QA`)
// ---------------------------------------------------------------------------
// #149 scheduled-pushes·#169 delete-account와 같은 구조: supabase/functions/purge-expired/index.ts(진입점, Deno) + core.ts.
// core.ts는 Deno 전역·npm:·jsr: 가져오기 없이 Node(vitest)에서 import 된다.
//
//   export async function purgeExpired(
//     deps: {
//       db: PurgeDb;               // 서버 권한 Postgres 연결(79-fixture SignupDb와 같은 모양, transaction(fn)은 fn이 던지면 되돌린다)
//       env: { CRON_SECRET?: string; MUX_TOKEN_ID?: string; MUX_TOKEN_SECRET?: string };   // 진입점은 Deno.env.get 값
//       fetch: FetchLike;          // Mux API 호출에만 쓴다. 진입점은 전역 fetch
//       storage: StorageLike;      // 아래. 진입점은 서비스 롤 Supabase Storage로 만든다
//       auth: AuthAdminLike;       // 아래. 진입점은 서비스 롤 Auth 관리 API(auth.admin.deleteUser)로 만든다
//       limit?: number;            // 한 번 실행에 처리하는 계정 수·영상 수의 상한(각각). 없으면 개발이 정한 기본값(10 이상)
//     },
//     input: { authorization: string | null },   // 요청의 Authorization 헤더 값 그대로(없으면 null)
//   ): Promise<PurgeResult>
//
//   StorageLike = {
//     list(bucket: string, prefix: string): Promise<string[]>;   // prefix(폴더 `<user_id>/`) 아래 파일의 버킷 안 경로
//                                                                 //   (`<user_id>/<파일>`). 한 번에 일부만 줄 수 있다(목록 한도)
//     remove(bucket: string, paths: string[]): Promise<void>;     // 없는 파일은 성공. 실패하면 던진다
//   }
//   AuthAdminLike = {
//     deleteUser(userId: string, shouldSoftDelete: boolean): Promise<void>;
//       // 실패하면 던진다. 이미 없는 사용자는 { status: 404 }를 가진 오류로 던진다 → 함수는 성공으로 본다(완료 조건 11)
//   }
//   PurgeResult =
//     | { ok: true; videos: { purged: number; failed: number };
//         accounts: { purged: number; skipped: number; failed: number }; ...단계별 건수·실패 종류(숫자·짧은 영문 글자만) }
//     | { ok: false; error: "not_configured" | "unauthorized" }
//
//   판정 차례
//   1) CRON_SECRET·MUX_TOKEN_ID·MUX_TOKEN_SECRET 중 하나라도 없거나 빈 값 → not_configured. 헤더와 상관없이. 아무것도 부르지 않는다.
//   2) authorization이 정확히 `Bearer ${CRON_SECRET}`가 아니면 → unauthorized. 아무것도 바꾸지 않고 부르지 않는다(상수 시간 비교).
//   3) 영상 단계 → 계정 단계(같은 실행 안에서 영상부터). 결과는 ok와 건수만.
//   - "지금"은 DB now() 또는 함수 시계(어느 쪽이든 테스트가 통과하게 썼다).
//   - 영상 대상(완료 조건 3): videos.purge_after ≤ 지금, purged_at 없음, 그리고 (가) 올린 사람 users.status = withdrawn
//     또는 (나) purge_notified_at이 있고 purge_notified_at + 30일이 지났음. 단, 올린 사람이 결제·환불 행이 이어진 탈퇴 계정이면
//     (가)로는 지우지 않는다(완료 조건 10 "아무것도 지우지 않고" — 아래 해석).
//     storage_key가 있으면 GET https://api.mux.com/video/v1/playback-ids/<storage_key>(Basic MUX_TOKEN_ID:MUX_TOKEN_SECRET)로
//     자산 id(data.object.id)를 찾아 DELETE https://api.mux.com/video/v1/assets/<자산 id>. 어느 쪽이든 404면 이미 지워진 것.
//     성공(또는 404) 뒤 videos.purged_at = 지금. storage_key가 없으면 Mux를 부르지 않고 purged_at만. 다른 칸은 그대로.
//   - 계정 대상(완료 조건 2·10): users.status = withdrawn, role ≠ admin, user_account_records.purge_after ≤ 지금, purged_at 없음,
//     그 사용자가 올린 영상이 모두 purged_at을 가짐, 결제·환불·정산 행이 이어지지 않음(학생: payments.student_id, 자기 수강권의
//     refund_requests·refunds. 트레이너: 자기 상품(lesson_products.trainer_id)의 payments, 자기 학생 수강권의 refund_requests·refunds,
//     settlements·settlement_items는 테이블이 생기면 같은 기준). 이어졌으면 아무것도 지우지 않고 accounts.skipped에 센다.
//     순서: Storage `profile-images/<user_id>/` 전체(list가 빌 때까지 지움) → public 행(한 트랜잭션, 이때 위 조건을 DB에서 다시
//     확인) → auth.deleteUser(user_id, true) → user_account_records.purged_at = 지금. 어느 단계든 실패하면 그 계정은 purged_at 없이
//     남고(accounts.failed), 다른 계정은 계속한다.
//   - public 행(D1 추천 A): erd 2장 "보관 기간 뒤 삭제 배치" 목록. 172-purge-expired.test.ts 완료 조건 7이 판정한다.
//   - 로그(console.*)·결과에는 건수와 실패 종류(단계 이름, HTTP 상태)만. 사용자·영상 id, 닉네임, 이메일, 실명, 전화번호,
//     파일 경로, 재생 ID, 자산 id, 토큰, 비밀값은 남기지 않는다.
//   - public에 SECURITY DEFINER 함수를 새로 두지 않는다(qa-boundaries). DB 함수를 두면 private 스키마에, 실행은 service_role만.
//
//   index.ts: Authorization 헤더 → input.authorization, Deno.env의 CRON_SECRET·MUX_TOKEN_ID·MUX_TOKEN_SECRET → env.
//   Supabase Auth(JWT)로 부른 사람을 찾지 않는다(config.toml [functions.purge-expired] verify_jwt = false).
//   상태 표 `오류코드: 상태`: unauthorized: 401, not_configured: 503, 던지면 500 { ok: false, error: "internal" }.
//
// 해석(기획 확인 대상, 판정에 씀)
//   - 결제 행이 이어진 탈퇴 계정의 영상: 완료 조건 10 "그 계정은 아무것도 지우지 않고"에 Mux 자산도 든다고 보았다((가)로 지우지 않음).
//   - trainer_profiles "사람이 쓴 글": display_name·bio·career·lesson_place를 비운다(null)고 보았다. 지역(region_id)은 보지 않는다.
//   - 30일 경계("30일 뒤가 지난")는 문서가 같을 때를 정하지 않아 29일·31일만 본다.
//
// ---------------------------------------------------------------------------
// 준비 데이터: #169 준비 데이터(169-fixture.ts createBundle169Db) 위에 삭제 배치 상태를 만든다. 시각은 준비할 때의 DB now() 기준.
// ---------------------------------------------------------------------------
//   지울 계정(삭제일 지남): SA(탈퇴 학생), TA(탈퇴 트레이너, SA·SB를 가르침)
//   그대로인 계정: SB(active, 기록 행의 purge_after가 지났지만 active), SC(탈퇴, purge_after 미래), WD(탈퇴, purge_after 미래),
//     WN(탈퇴, 기록 행 없음), WADM(탈퇴한 운영자), WPUR(이미 끝남 purged_at), TB(active)
//   건너뛸 계정(결제·환불 행): TV(탈퇴 트레이너, 상품이 결제됨), WPAY(탈퇴 학생, 결제), WREF(탈퇴 학생, 환불 요청)
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { SUPABASE_DIR } from "../helpers/db.ts";
import { DM, EN, MSG, P, PRODUCT, SEED, TK, TOKEN, VID, createBundle169Db } from "./169-fixture.ts";

export { DM, EN, MSG, P, PRODUCT, SEED, TK, TOKEN, VID };
export { committingDb, postgresJsRunner, savepointDb } from "./79-fixture.ts";

export const uuid172 = (n: number) => `00000000-0000-4000-8172-${String(n).padStart(12, "0")}`;
const u = uuid172;

/** #172에서 더하는 사람 */
export const Q = {
  /** 탈퇴 학생, 기록 행 없음 */
  WN: u(1),
  /** 탈퇴한 운영자(role admin), 삭제일 지남 */
  WADM: u(2),
  /** 탈퇴 학생, 이미 삭제가 끝남(purged_at) */
  WPUR: u(3),
  /** 탈퇴 학생, 결제 행 있음(TV 상품) */
  WPAY: u(4),
  /** 탈퇴 학생, 환불 요청 행 있음(TB 수강권) */
  WREF: u(5),
} as const;

export const EN172 = { WPAY_TV: u(11), WREF_TB: u(12) } as const;
export const TK172 = { WPAY_TV: u(21), WREF_TB: u(22) } as const;
export const PAYMENT = { WPAY: u(31) } as const;
export const REFUND_REQ = { WREF: u(32) } as const;

export const V172 = {
  /** SA 연습 영상, 업로드 실패(storage_key 없음) */
  SA_FAILED: u(41),
  /** SB 연습 영상: 삭제일 지남 + 예고 31일 전 → 지운다(나) */
  N_OK: u(42),
  /** SB: 삭제일 지남 + 예고 29일 전 → 그대로 */
  N_RECENT: u(43),
  /** SB: 삭제일 지남, 예고 없음 → 그대로 */
  N_NONE: u(44),
  /** SB: 삭제일 미래, 예고 40일 전 → 그대로 */
  N_FUTURE: u(45),
  /** SB: 삭제일 지남 + 예고 31일 전 + 이미 purged_at → 그대로, Mux 안 부름 */
  N_DONE: u(46),
  /** SB: 업로드 중(storage_key 없음), 삭제일 지남 + 예고 31일 전 → purged_at만 */
  N_UPLOADING: u(47),
  /** WPAY 연습 영상, 삭제일 지남 → 그대로(계정 건너뜀) */
  WPAY: u(48),
} as const;

export const REVIEW = {
  /** SA가 TA에게 쓴 후기(+ TA 답글) → 후기·답글 지움 */
  SA_TA: u(51),
  /** SB가 TA에게 쓴 후기(+ TA 답글) → 후기는 남고 TA 답글은 지움 */
  SB_TA: u(52),
} as const;
export const NOTI = {
  /** SA가 받은 알림(보낸 표시 줄 있음) */
  SA_1: u(61),
  /** SA가 받은 알림 */
  SA_2: u(62),
  /** TA가 받은 알림 */
  TA_1: u(63),
  /** TB가 받은 알림(SA 제출에 관한 것) → 그대로 */
  TB_ABOUT_SA: u(64),
} as const;
export const MSG172 = { TA_GROUP: u(71) } as const;
/** SB의 지난 회차(출석) */
export const SB_PAST = u(72);
export const BLOCK = { SA_SC: u(81), SB_SA: u(82), TB_SC: u(83) } as const;
export const REPORT = { BY_SA: u(91) } as const;
export const RESTRICTION = { ON_SA: u(92) } as const;

/** 이번 준비 데이터에서 Mux 자산이 지워져야 하는 재생 ID(storage_key) */
export const KEY = {
  SA_P1: "qa169-sa-p1",
  SA_P2: "qa169-sa-p2",
  SA_OLD: "qa169-sa-old",
  TA_PROFILE: "qa169-ta-profile",
  TA_EXAMPLE: "qa169-ta-example",
  SC_P1: "qa169-sc-p1",
  N_OK: "qa172-n-ok",
} as const;

export const NICKNAME = {
  SA: "큐에이에스에이",
  TA: "큐에이티에이",
} as const;
export const PURGED_NICKNAME = "탈퇴한 사용자";
export const PRIVATE_SA = { legal_name: "큐에이실명", phone: "01017201720" } as const;
export const IDENTITY_SA = "qa172-identity-key-sa";

export const BUCKET = "profile-images";
export const PROJECT_URL = "https://qa172testref.supabase.co";
export const photoUrl = (path: string) =>
  `${PROJECT_URL}/storage/v1/object/public/${BUCKET}/${path}`;

/** 처음 Storage 파일(버킷 → 경로) */
export const INITIAL_FILES: Record<string, string[]> = {
  [BUCKET]: [
    `${P.SA}/a1720001.jpg`,
    `${P.SA}/old-a1720002.png`,
    `${P.SA}/nested/a1720003.webp`,
    `${P.TA}/t1720001.jpg`,
    `${P.SB}/b1720001.jpg`,
    `${P.SC}/c1720001.jpg`,
    `${P.TV}/v1720001.jpg`,
    `${Q.WPAY}/p1720001.jpg`,
    `${Q.WPUR}/u1720001.jpg`,
  ],
  "chat-images": [`${P.SA}/m1720001.jpg`],
};

const ticket = (id: string, enrollment: string, status: string) =>
  `('${id}', '${enrollment}', 'private', 'regular', 8, 8, 0, '2027-12-01', '${status}', null)`;

export const FIXTURE_SQL = `
insert into auth.users (id, email) values
  ('${Q.WN}', 'qa172-wn@example.test'), ('${Q.WADM}', 'qa172-wadm@example.test'),
  ('${Q.WPUR}', 'qa172-wpur@example.test'), ('${Q.WPAY}', 'qa172-wpay@example.test'),
  ('${Q.WREF}', 'qa172-wref@example.test');
insert into auth.identities (user_id, provider, provider_id, identity_data) values
  ('${P.SA}', 'kakao', 'qa172-kakao-sa', '{"sub": "qa172-kakao-sa"}'),
  ('${P.TA}', 'google', 'qa172-google-ta', '{"sub": "qa172-google-ta"}');

insert into public.users (id, role, nickname, status) values
  ('${Q.WN}', 'student', '큐에이기록없음', 'withdrawn'),
  ('${Q.WADM}', 'admin', '큐에이운영탈퇴', 'withdrawn'),
  ('${Q.WPUR}', 'student', '탈퇴한 사용자', 'withdrawn'),
  ('${Q.WPAY}', 'student', '큐에이결제', 'withdrawn'),
  ('${Q.WREF}', 'student', '큐에이환불', 'withdrawn');

-- 탈퇴 상태로(탈퇴 서버 함수가 이미 끝낸 모습. 수강권 종료 등은 이 배치와 상관없어 그대로 둔다)
update public.users set status = 'withdrawn', profile_image_url = '${photoUrl(`${P.SA}/a1720001.jpg`)}' where id = '${P.SA}';
update public.users set status = 'withdrawn', profile_image_url = '${photoUrl(`${P.TA}/t1720001.jpg`)}' where id = '${P.TA}';
update public.users set status = 'withdrawn' where id in ('${P.SC}', '${P.TV}');
update public.users set profile_image_url = '${photoUrl(`${P.SB}/b1720001.jpg`)}' where id = '${P.SB}';

update public.user_account_records
   set withdrawn_at = now() - interval '7 months', purge_after = now() - interval '1 hour'
 where user_id = '${P.TA}';
insert into public.user_account_records (user_id, identity_key, withdrawn_at, purge_after) values
  ('${P.SA}', '${IDENTITY_SA}', now() - interval '7 months', now() - interval '1 day'),
  ('${P.SB}', null, null, now() - interval '1 day'),
  ('${P.SC}', null, now() - interval '1 day', now() + interval '6 months'),
  ('${P.TV}', null, now() - interval '7 months', now() - interval '1 day'),
  ('${Q.WADM}', null, now() - interval '7 months', now() - interval '1 day'),
  ('${Q.WPUR}', null, now() - interval '8 months', now() - interval '2 months'),
  ('${Q.WPAY}', null, now() - interval '7 months', now() - interval '1 day'),
  ('${Q.WREF}', null, now() - interval '7 months', now() - interval '1 day');

insert into public.user_private_profiles (user_id, legal_name, birth_date, phone) values
  ('${P.SA}', '${PRIVATE_SA.legal_name}', '2000-01-01', '${PRIVATE_SA.phone}');

update public.trainer_profiles
   set bio = 'qa172 소개글', career = 'qa172 경력', lesson_place = 'qa172 레슨 장소'
 where user_id = '${P.TA}';
insert into public.trainer_genres (trainer_id, genre_id) values ('${P.TA}', 1), ('${P.TB}', 1);
insert into public.trainer_profile_videos (trainer_id, video_id, sort_order) values ('${P.TA}', '${VID.TA_PROFILE}', 1);

-- 결제·환불 행이 이어진 계정
insert into public.enrollments (id, student_id, trainer_id, source, pilot_free, created_at) values
  ('${EN172.WPAY_TV}', '${Q.WPAY}', '${P.TV}', 'trainer_link', false, '2026-11-10 10:00:00+09'),
  ('${EN172.WREF_TB}', '${Q.WREF}', '${P.TB}', 'trainer_link', true, '2026-11-10 10:00:00+09');
insert into public.tickets
  (id, enrollment_id, lesson_type, ticket_type, total_sessions, remaining_sessions, price_paid, valid_until, status, end_reason)
values ${ticket(TK172.WPAY_TV, EN172.WPAY_TV, "active")}, ${ticket(TK172.WREF_TB, EN172.WREF_TB, "active")};
insert into public.payments (id, student_id, product_id, amount, method, pg_transaction_id, status, paid_at) values
  ('${PAYMENT.WPAY}', '${Q.WPAY}', '${PRODUCT.TV}', 200000, 'card', 'qa172-pg-1', 'paid', '2026-11-10 10:00:00+09');
insert into public.refund_requests (id, ticket_id, reason, status) values
  ('${REFUND_REQ.WREF}', '${TK172.WREF_TB}', 'qa172 환불 요청', 'requested');

-- 영상: 지울 계정의 영상은 삭제일이 지났다(탈퇴 값)
update public.videos set purge_after = now() - interval '1 day'
 where owner_id in ('${P.SA}', '${P.TA}', '${P.SC}');
-- seed의 예고 기록 영상(2027-11-10 삭제 예정)은 시간이 지나도 이 테스트의 대상이 되지 않게 미룬다
update public.videos set purge_after = '2099-01-01 00:00:00+09', purge_notified_at = '2098-12-01 00:00:00+09'
 where id = '00000000-0000-4000-8004-000000000017';
insert into public.videos (id, owner_id, purpose, storage_key, duration_sec, upload_status, ticket_id, purge_after, purge_notified_at) values
  ('${V172.SA_FAILED}', '${P.SA}', 'practice', null, null, 'failed', '${TK.SA_TA}', now() - interval '1 day', null),
  ('${V172.N_OK}', '${P.SB}', 'practice', '${KEY.N_OK}', 60, 'ready', '${TK.SB_TA}', now() - interval '1 day', now() - interval '31 days'),
  ('${V172.N_RECENT}', '${P.SB}', 'practice', 'qa172-n-recent', 60, 'ready', '${TK.SB_TA}', now() - interval '1 day', now() - interval '29 days'),
  ('${V172.N_NONE}', '${P.SB}', 'practice', 'qa172-n-none', 60, 'ready', '${TK.SB_TA}', now() - interval '1 day', null),
  ('${V172.N_FUTURE}', '${P.SB}', 'practice', 'qa172-n-future', 60, 'ready', '${TK.SB_TA}', now() + interval '1 day', now() - interval '40 days'),
  ('${V172.N_DONE}', '${P.SB}', 'practice', 'qa172-n-done', 60, 'ready', '${TK.SB_TA}', now() - interval '1 day', now() - interval '31 days'),
  ('${V172.N_UPLOADING}', '${P.SB}', 'practice', null, null, 'uploading', '${TK.SB_TA}', now() - interval '1 day', now() - interval '31 days'),
  ('${V172.WPAY}', '${Q.WPAY}', 'practice', 'qa172-wpay', 60, 'ready', '${TK172.WPAY_TV}', now() - interval '1 day', null);

-- 후기·답글
-- SB의 지난 출석(후기를 쓸 수 있게)
insert into public.lesson_sessions (id, trainer_id, fixed_schedule_id, kind, mode, starts_at, ends_at, status) values
  ('${SB_PAST}', '${P.TA}', null, 'makeup', 'offline', '2026-12-10 19:00:00+09', '2026-12-10 19:50:00+09', 'scheduled');
insert into public.session_attendees (session_id, ticket_id, student_id, attendance, deducted, session_amount, checked_at) values
  ('${SB_PAST}', '${TK.SB_TA}', '${P.SB}', 'present', true, 0, '2026-12-10 20:00:00+09');
insert into public.reviews (id, trainer_id, student_id, ticket_id, body) values
  ('${REVIEW.SA_TA}', '${P.TA}', '${P.SA}', '${TK.SA_TA}', 'qa172 SA가 TA에게 쓴 후기'),
  ('${REVIEW.SB_TA}', '${P.TA}', '${P.SB}', '${TK.SB_TA}', 'qa172 SB가 TA에게 쓴 후기');
insert into public.review_replies (review_id, body) values
  ('${REVIEW.SA_TA}', 'qa172 SA 후기에 TA 답글'),
  ('${REVIEW.SB_TA}', 'qa172 SB 후기에 TA 답글');

-- 알림
insert into public.notifications (id, user_id, type, payload, created_at) values
  ('${NOTI.SA_1}', '${P.SA}', 'schedule_set', '{}', now() - interval '8 months'),
  ('${NOTI.SA_2}', '${P.SA}', 'homework_created', '{}', now() - interval '8 months'),
  ('${NOTI.TA_1}', '${P.TA}', 'schedule_set', '{}', now() - interval '8 months'),
  ('${NOTI.TB_ABOUT_SA}', '${P.TB}', 'schedule_set', '{}', now() - interval '8 months');
insert into public.notification_pushes (notification_id) values ('${NOTI.SA_1}'), ('${NOTI.TB_ABOUT_SA}');

-- TA의 단체방 메시지
insert into public.messages (id, room_id, sender_id, kind, body, created_at)
select '${MSG172.TA_GROUP}', r.id, '${P.TA}', 'text', 'qa172 TA 단체방 공지', '2026-12-20 09:00:00+09'
from public.chat_rooms r where r.trainer_id = '${P.TA}';

-- 차단·신고·이용 제한
insert into public.blocks (id, blocker_id, blocked_id) values
  ('${BLOCK.SA_SC}', '${P.SA}', '${P.SC}'),
  ('${BLOCK.SB_SA}', '${P.SB}', '${P.SA}'),
  ('${BLOCK.TB_SC}', '${P.TB}', '${P.SC}');
insert into public.reports (id, reporter_id, target_type, target_id, reason) values
  ('${REPORT.BY_SA}', '${P.SA}', 'user', '${P.SB}', 'qa172 신고');
insert into public.user_restrictions (id, user_id, reason, restricted_by) values
  ('${RESTRICTION.ON_SA}', '${P.SA}', 'qa172 이용 제한', '${SEED.admin}');

-- 새 컬럼(purged_at)이 있을 때만: 이미 끝난 계정·영상. 개발 전에는 컬럼이 없어 건너뛴다(그래도 테스트는 함수가 없어 실패한다)
do $qa172$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public'
               and table_name = 'user_account_records' and column_name = 'purged_at') then
    execute $u$update public.user_account_records set purged_at = now() - interval '1 month', identity_key = null
              where user_id = '${Q.WPUR}'$u$;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public'
               and table_name = 'videos' and column_name = 'purged_at') then
    execute $u$update public.videos set purged_at = now() - interval '1 day' where id = '${V172.N_DONE}'$u$;
  end if;
end
$qa172$;
`;

/** seed + #169 준비 데이터 + 이번 준비 데이터 */
export async function createBundle172Db(): Promise<PGlite> {
  const db = await createBundle169Db();
  try {
    await db.exec(FIXTURE_SQL);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`#172 준비 데이터 적용 실패: ${message}`, { cause: error });
  }
  return db;
}

/** 기본 실행에서 지워지는 계정 */
export const PURGED_ACCOUNTS = [P.SA, P.TA] as const;
/** 기본 실행에서 결제·환불 때문에 건너뛰는 계정 */
export const SKIPPED_ACCOUNTS = [P.TV, Q.WPAY, Q.WREF] as const;
/** 기본 실행에서 purged_at이 생기는 영상 */
export const PURGED_VIDEOS = [
  VID.SA_P1,
  VID.SA_P2_EARLY,
  VID.SA_P_OLD,
  V172.SA_FAILED,
  VID.TA_PROFILE,
  VID.TA_EXAMPLE,
  VID.SC_P1,
  V172.N_OK,
  V172.N_UPLOADING,
] as const;
/** 기본 실행에서 Mux 자산을 지우는 재생 ID */
export const PURGED_KEYS = Object.values(KEY);

// ---------------------------------------------------------------------------
// 외부 대역 (테스트 안에서만, tech-stack 3.2·3.3)
// ---------------------------------------------------------------------------

export const CRON_SECRET = "qa172-cron-secret-0123456789abcdef0123456789abcdef";
export const ENV = {
  CRON_SECRET,
  MUX_TOKEN_ID: "qa172-mux-token-id",
  MUX_TOKEN_SECRET: "qa172-mux-token-secret",
} as const;
export type Env = Partial<Record<keyof typeof ENV, string>>;
export const AUTH = `Bearer ${CRON_SECRET}`;
export const MUX_BASIC = `Basic ${Buffer.from(`${ENV.MUX_TOKEN_ID}:${ENV.MUX_TOKEN_SECRET}`).toString("base64")}`;
export const assetIdOf = (playbackId: string) => `qa172-asset-${playbackId}`;

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export type MuxCall = { method: string; path: string; authorization: string | null };
export type MuxMode = "http500" | "throw" | "lookup404" | "delete404";
export type MuxDouble = {
  fetch: FetchLike;
  calls: MuxCall[];
  /** 지워진 자산 id */
  deleted: string[];
  /** 재생 ID별 동작(테스트 중에 바꿀 수 있다) */
  modes: Map<string, MuxMode>;
};

/** Mux API 대역. 자산은 재생 ID마다 하나(assetIdOf)이고 지우면 그 뒤 조회·삭제는 404다 */
export function muxDouble(modes: Record<string, MuxMode> = {}): MuxDouble {
  const calls: MuxCall[] = [];
  const deleted: string[] = [];
  const modeMap = new Map(Object.entries(modes));
  const json = (status: number, payload: unknown) =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { "content-type": "application/json" },
    });
  const keyOfAsset = (assetId: string) =>
    assetId.startsWith("qa172-asset-") ? assetId.slice("qa172-asset-".length) : null;
  const fetchFn: FetchLike = async (input, init) => {
    const req = input instanceof Request ? input : null;
    const url = new URL(req ? req.url : String(input));
    const method = (init?.method ?? req?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers ?? req?.headers ?? {});
    calls.push({ method, path: url.pathname, authorization: headers.get("authorization") });
    if (url.host !== "api.mux.com") return json(404, { error: { type: "not_found" } });
    if (headers.get("authorization") !== MUX_BASIC)
      return json(401, { error: { type: "unauthorized" } });
    const lookup = url.pathname.match(/^\/video\/v1\/playback-ids\/([^/]+)$/);
    if (method === "GET" && lookup) {
      const key = decodeURIComponent(lookup[1] as string);
      const mode = modeMap.get(key);
      if (mode === "throw") throw new TypeError("network error (QA 대역)");
      if (mode === "http500") return json(500, { error: { type: "internal" } });
      if (mode === "lookup404" || deleted.includes(assetIdOf(key)))
        return json(404, { error: { type: "not_found" } });
      return json(200, {
        data: { id: key, policy: "signed", object: { type: "asset", id: assetIdOf(key) } },
      });
    }
    const del = url.pathname.match(/^\/video\/v1\/assets\/([^/]+)$/);
    if (method === "DELETE" && del) {
      const assetId = decodeURIComponent(del[1] as string);
      const key = keyOfAsset(assetId);
      const mode = key ? modeMap.get(key) : undefined;
      if (mode === "http500") return json(500, { error: { type: "internal" } });
      if (mode === "delete404" || deleted.includes(assetId) || !key)
        return json(404, { error: { type: "not_found" } });
      deleted.push(assetId);
      return new Response(null, { status: 204 });
    }
    return json(404, { error: { type: "not_found" } });
  };
  return { fetch: fetchFn, calls, deleted, modes: modeMap };
}

export type StorageLike = {
  list(bucket: string, prefix: string): Promise<string[]>;
  remove(bucket: string, paths: string[]): Promise<void>;
};
export type StorageCall = { op: "list" | "remove"; bucket: string; arg: string | string[] };
export type StorageDouble = StorageLike & {
  files: Map<string, Set<string>>;
  calls: StorageCall[];
  /** 그 사용자 폴더의 list·remove를 실패시킨다 */
  failFor: Map<string, "list" | "remove">;
  /** 첫 remove를 부르기 직전에 실행(순서·다시 확인 판정용) */
  beforeRemove?: (bucket: string, paths: string[]) => Promise<void>;
  /** list가 한 번에 돌려주는 최대 수(목록 한도 흉내) */
  pageSize: number;
};

const folderOf = (prefix: string) => `${prefix.replace(/\/+$/, "")}/`;
const ownerOfPath = (path: string) => path.split("/")[0] ?? "";

export function storageDouble(
  options: { pageSize?: number; failFor?: Record<string, "list" | "remove"> } = {},
): StorageDouble {
  const files = new Map<string, Set<string>>();
  for (const [bucket, paths] of Object.entries(INITIAL_FILES)) files.set(bucket, new Set(paths));
  const calls: StorageCall[] = [];
  const self: StorageDouble = {
    files,
    calls,
    failFor: new Map(Object.entries(options.failFor ?? {})),
    pageSize: options.pageSize ?? 1000,
    async list(bucket, prefix) {
      calls.push({ op: "list", bucket, arg: prefix });
      const folder = folderOf(prefix);
      if (self.failFor.get(ownerOfPath(folder)) === "list")
        throw Object.assign(new Error("storage list failed (QA 대역)"), { status: 500 });
      return [...(files.get(bucket) ?? [])]
        .filter((p) => p.startsWith(folder))
        .sort()
        .slice(0, self.pageSize);
    },
    async remove(bucket, paths) {
      calls.push({ op: "remove", bucket, arg: [...paths] });
      if (self.beforeRemove) await self.beforeRemove(bucket, paths);
      if (paths.some((p) => self.failFor.get(ownerOfPath(p)) === "remove"))
        throw Object.assign(new Error("storage remove failed (QA 대역)"), { status: 500 });
      const set = files.get(bucket);
      for (const p of paths) set?.delete(p);
    },
  };
  return self;
}
export const filesOf = (s: StorageDouble, bucket: string, userId: string) =>
  [...(s.files.get(bucket) ?? [])].filter((p) => p.startsWith(`${userId}/`)).sort();

export type AuthAdminLike = {
  deleteUser(userId: string, shouldSoftDelete: boolean): Promise<void>;
};
export type AuthCall = { userId: string; soft: boolean };
export type AuthDouble = AuthAdminLike & {
  calls: AuthCall[];
  /** 지워진(soft delete) 사용자 */
  deleted: Set<string>;
  failFor: Map<string, "http500" | "throw">;
  /** 부를 때 실행(그때 DB 모습 판정용) */
  onCall?: (userId: string) => Promise<void>;
};
/** Auth 관리 API 대역. 이미 지운 사용자를 다시 지우면 { status: 404 }로 던진다 */
export function authDouble(failFor: Record<string, "http500" | "throw"> = {}): AuthDouble {
  const self: AuthDouble = {
    calls: [],
    deleted: new Set(),
    failFor: new Map(Object.entries(failFor)),
    async deleteUser(userId, soft) {
      self.calls.push({ userId, soft });
      if (self.onCall) await self.onCall(userId);
      const mode = self.failFor.get(userId);
      if (mode === "throw") throw new TypeError("network error (QA 대역)");
      if (mode === "http500")
        throw Object.assign(new Error("auth admin failed (QA 대역)"), { status: 500 });
      if (self.deleted.has(userId))
        throw Object.assign(new Error("User not found (QA 대역)"), { status: 404 });
      self.deleted.add(userId);
    },
  };
  return self;
}

// ---------------------------------------------------------------------------
// 서버 함수 불러오기
// ---------------------------------------------------------------------------

export const FUNCTION_DIR = join(SUPABASE_DIR, "functions", "purge-expired");
export const CORE_PATH = join(FUNCTION_DIR, "core.ts");
export const INDEX_PATH = join(FUNCTION_DIR, "index.ts");

export type Sql = { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> };
export type PurgeDb = Sql & { transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T> };
export type PurgeOk = {
  ok: true;
  videos: { purged: number; failed: number; [k: string]: unknown };
  accounts: { purged: number; skipped: number; failed: number; [k: string]: unknown };
  [k: string]: unknown;
};
export type PurgeResult = PurgeOk | { ok: false; error: string };
export type PurgeDeps = {
  db: PurgeDb;
  env: Env;
  fetch: FetchLike;
  storage: StorageLike;
  auth: AuthAdminLike;
  limit?: number;
};
export type PurgeExpired = (
  deps: PurgeDeps,
  input: { authorization: string | null },
) => Promise<PurgeResult>;

/** core.ts의 purgeExpired. 없으면(개발 전) 분명한 오류로 실패한다 */
export async function loadPurgeExpired(): Promise<PurgeExpired> {
  let mod: Record<string, unknown>;
  try {
    mod = (await import(/* @vite-ignore */ pathToFileURL(CORE_PATH).href)) as Record<
      string,
      unknown
    >;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `삭제 배치 서버 함수 핵심 처리(supabase/functions/purge-expired/core.ts)를 가져오지 못했다 (이슈 #172): ${message}`,
      { cause: error },
    );
  }
  const fn = mod.purgeExpired;
  if (typeof fn !== "function")
    throw new Error("core.ts가 purgeExpired 함수를 내보내지 않는다 (이슈 #172)");
  return fn as PurgeExpired;
}

// ---------------------------------------------------------------------------
// 판정용 조회
// ---------------------------------------------------------------------------

type Db = Transaction | PGlite;

/** purged_at 칸을 "있음(true)/없음(false)"으로 바꾼 행 JSON(컬럼이 없어도 돈다) */
const rowJson = (alias: string) =>
  `case when to_jsonb(${alias}) ? 'purged_at'
        then jsonb_set(to_jsonb(${alias}), '{purged_at}', to_jsonb((to_jsonb(${alias})->>'purged_at') is not null))
        else to_jsonb(${alias}) end`;

const TABLES = [
  "users",
  "user_account_records",
  "user_private_profiles",
  "trainer_profiles",
  "trainer_business_profiles",
  "trainer_genres",
  "trainer_profile_videos",
  "push_tokens",
  "notifications",
  "notification_pushes",
  "messages",
  "chat_members",
  "chat_rooms",
  "reviews",
  "review_replies",
  "blocks",
  "reports",
  "user_restrictions",
  "videos",
  "enrollments",
  "tickets",
  "lesson_sessions",
  "session_attendees",
  "fixed_schedules",
  "homeworks",
  "homework_targets",
  "homework_videos",
  "submissions",
  "feedback_comments",
  "lesson_products",
  "payments",
  "refund_requests",
  "refunds",
] as const;

/** 판정에 쓰는 표 전체 모습(바뀌었는지 비교). purged_at은 있음/없음만 */
export async function snapshot(q: Db): Promise<Record<string, unknown>> {
  const parts = TABLES.map(
    (t) =>
      `'${t}', (select coalesce(jsonb_agg(${rowJson("x")} order by to_jsonb(x)::text), '[]') from public.${t} x)`,
  );
  const r = await q.query<{ s: Record<string, unknown> }>(
    `select jsonb_build_object(${parts.join(", ")}) as s`,
  );
  const auth = await q.query<{ s: unknown }>(
    `select jsonb_build_object(
       'auth_users', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from auth.users x),
       'auth_identities', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from auth.identities x)) as s`,
  );
  return { ...(r.rows[0]?.s ?? {}), ...(auth.rows[0]?.s as object) };
}

/**
 * 지울 계정(ids)과 이어진 행을 뺀 나머지 모습. 지우는 행·남기고 비우는 행을 빼고, videos는 purged_at을 뺀다.
 * 기본 실행 전후로 같아야 한다(완료 조건 7 "바꾸지 않는다", 다른 사람 기록).
 */
export async function othersSnapshot(q: Db, ids: readonly string[]): Promise<unknown> {
  const list = `array[${ids.map((i) => `'${i}'`).join(", ")}]::uuid[]`;
  const agg = (from: string) =>
    `(select coalesce(jsonb_agg(j order by j::text), '[]') from (${from}) s(j))`;
  const r = await q.query<{ s: unknown }>(`select jsonb_build_object(
    'users', ${agg(`select to_jsonb(x) from public.users x where x.id <> all(${list})`)},
    'records', ${agg(`select to_jsonb(x) - 'purged_at' from public.user_account_records x where x.user_id <> all(${list})`)},
    'private', ${agg(`select to_jsonb(x) from public.user_private_profiles x where x.user_id <> all(${list})`)},
    'trainer_profiles', ${agg(`select to_jsonb(x) from public.trainer_profiles x where x.user_id <> all(${list})`)},
    'business', ${agg(`select to_jsonb(x) from public.trainer_business_profiles x where x.trainer_id <> all(${list})`)},
    'genres', ${agg(`select to_jsonb(x) from public.trainer_genres x where x.trainer_id <> all(${list})`)},
    'profile_videos', ${agg(`select to_jsonb(x) from public.trainer_profile_videos x where x.trainer_id <> all(${list})`)},
    'push_tokens', ${agg(`select to_jsonb(x) from public.push_tokens x where x.user_id <> all(${list})`)},
    'notifications', ${agg(`select to_jsonb(x) from public.notifications x where x.user_id <> all(${list})`)},
    'notification_pushes', ${agg(`select to_jsonb(x) from public.notification_pushes x
        join public.notifications n on n.id = x.notification_id where n.user_id <> all(${list})`)},
    'messages', ${agg(`select to_jsonb(x) from public.messages x where x.sender_id <> all(${list})`)},
    'chat_members', ${agg(`select to_jsonb(x) from public.chat_members x where x.user_id <> all(${list})`)},
    'reviews', ${agg(`select to_jsonb(x) from public.reviews x where x.student_id <> all(${list})`)},
    'review_replies', ${agg(`select to_jsonb(x) from public.review_replies x join public.reviews r on r.id = x.review_id
        where r.student_id <> all(${list}) and r.trainer_id <> all(${list})`)},
    'blocks', ${agg(`select to_jsonb(x) from public.blocks x where x.blocker_id <> all(${list}) and x.blocked_id <> all(${list})`)},
    'videos', ${agg(`select to_jsonb(x) - 'purged_at' from public.videos x`)}
  ) as s`);
  const rest = await q.query<{ s: unknown }>(
    `select jsonb_build_object(${[
      "chat_rooms",
      "reports",
      "user_restrictions",
      "enrollments",
      "tickets",
      "lesson_sessions",
      "session_attendees",
      "fixed_schedules",
      "homeworks",
      "homework_targets",
      "homework_videos",
      "submissions",
      "feedback_comments",
      "lesson_products",
      "payments",
      "refund_requests",
      "refunds",
    ]
      .map(
        (t) =>
          `'${t}', (select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), '[]') from public.${t} x)`,
      )
      .join(", ")}) as s`,
  );
  return { ...(r.rows[0]?.s as object), ...(rest.rows[0]?.s as object) };
}

/** purged_at이 있는 영상 id */
export async function purgedVideoIds(q: Db): Promise<string[]> {
  const r = await q.query<{ id: string }>(
    `select x.id::text from public.videos x where (to_jsonb(x)->>'purged_at') is not null order by 1`,
  );
  return r.rows.map((x) => x.id);
}
/** purged_at이 있는 계정 id */
export async function purgedAccountIds(q: Db): Promise<string[]> {
  const r = await q.query<{ id: string }>(
    `select x.user_id::text as id from public.user_account_records x
      where (to_jsonb(x)->>'purged_at') is not null order by 1`,
  );
  return r.rows.map((x) => x.id);
}
