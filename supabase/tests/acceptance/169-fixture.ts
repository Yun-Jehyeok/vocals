// 인수 테스트 #169 앱 안 탈퇴(AUTH-07·AUTH-08)의 준비 데이터와 서버 함수를 부르는 장치. QA가 쓴다. 개발은 고치지 않는다.
//
// 근거: 이슈 #169 완료 조건 5~13·15(서버 쪽), 팀장 결정 T1~T8(모두 추천 A), 문서 PR #170
//   (docs/erd.md 2장 "탈퇴 처리(#169)"·5장, docs/tech-stack.md 3.12), PRD AUTH-07, AUTH-08, HW-14, CHAT-04, TRN-02, MKT-01.
// PM 결정 대기 P1(보관 기간): 이 테스트를 쓸 때 답이 없어 추천 A(6개월 그대로 + C-08 안내)로 썼다. B(30일)로 정해지면 QA가 고친다.
// 애플 토큰 취소(완료 조건 14~16)는 #163(PR #167) 머지 뒤 더한다. 여기서는 #163 없이 판정할 수 있는 서버 쪽(비밀값이 없거나
//   취소가 실패해도 탈퇴는 끝나고, 코드·토큰을 로그에 남기지 않음)만 본다.
//
// ---------------------------------------------------------------------------
// 서버 함수 계약 (이슈 #169, erd 2장 "탈퇴 처리". 이름·입력 키·결과 모양·오류 코드 중 문서가 정하지 않은 것은 QA가 정했다.
// 다르게 하려면 `[질문] 받는 역할: QA`)
// ---------------------------------------------------------------------------
// #79·#84·#85와 같은 구조: supabase/functions/delete-account/index.ts(진입점, Deno) + core.ts(핵심 처리).
// core.ts는 Deno 전역·npm:·jsr: 가져오기 없이 Node(vitest)에서 import 된다. @vocals/shared 규칙 함수를 가져다 쓴다.
//
//   export async function deleteAccount(
//     deps: {
//       db: AccountDb;                                     // 서버 권한 Postgres 연결(79-fixture SignupDb와 같은 모양)
//       endSessions: (userId: string) => Promise<void>;    // 그 사용자의 모든 기기 로그인 세션을 끝낸다(완료 조건 11)
//       apple: { revoke: (authorizationCode: string) => Promise<void> } | null;
//                                                          // 애플 토큰 교환·취소. 진입점은 APPLE_TEAM_ID·APPLE_KEY_ID·
//                                                          //   APPLE_PRIVATE_KEY가 모두 있을 때만 만들고, 없으면 null(완료 조건 15)
//       now?: () => Date;                                  // 탈퇴 시각. 주지 않으면 지금. 테스트가 시각을 정하려고 넣는 자리다
//     },
//     input: { callerId: string | null; body: unknown },
//   ): Promise<{ ok: true } | { ok: false; error: "unauthenticated" | "invalid_request" | "not_allowed" }>
//
//   - callerId: 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null. 다른 사용자 id를 받는 인자는 없다(완료 조건 5).
//   - body: null, {} 또는 { apple_authorization_code: string }. 그 밖의 키(user_id 등)는 쓰지 않는다. 부른 본인만 탈퇴한다.
//   - 오류 코드. 판정 차례: unauthenticated → invalid_request → not_allowed. 실패하면 아무것도 바꾸지 않고
//     endSessions·apple.revoke를 부르지 않는다.
//       unauthenticated   callerId 없음
//       invalid_request   body가 객체·null이 아님, apple_authorization_code가 있는데 비지 않은 문자열이 아님
//       not_allowed       users 행 없음, role이 student·trainer가 아님(운영자), status가 active가 아님(이미 탈퇴)
//   - 성공(완료 조건 6~8, 한 트랜잭션 — 완료 조건 10):
//       users.status = withdrawn
//       user_account_records.withdrawn_at = 탈퇴 시각, purge_after = withdrawalPurgeAfter(탈퇴 시각)(@vocals/shared,
//         169-shared-rules.test.ts). 행이 없으면 만든다(identity_key null).
//       그 사용자가 owner_id인 videos 모두: purge_after = min(위 purge_after, 기존 값)
//       끝나지 않은(waiting_schedule·active) 수강권: 학생이면 자기 수강권, 트레이너면 자기(enrollments.trainer_id) 학생들의 수강권
//         → status = ended, end_reason = withdrawn(새 enum 값 tickets_end_reason.withdrawn).
//         그 수강권의 회차(session_attendees.ticket_id) 중 status = scheduled이고 starts_at > 탈퇴 시각인 것 → canceled.
//         지난 회차·이미 시작한 회차·출결·차감(remaining_sessions)은 그대로.
//         그 수강권 연습 영상(videos.ticket_id): purge_after = practicePurgeAfter(탈퇴 시각, 그 시점 값)
//           (= min(종료 + 1년, 기존 값). 학생 탈퇴면 위 "모든 영상" 규칙과 함께 결국 탈퇴 값이 된다. erd 5장 "두 날짜 중 빠른 날")
//       그 사용자의 push_tokens 행 모두 지우기
//       endSessions(callerId) 한 번(커밋 뒤)
//       body.apple_authorization_code가 있고 apple이 있으면 apple.revoke(code). 없거나(null) 던져도 결과는 { ok: true }.
//         실패는 console.*에 이유만 남긴다. 코드·토큰·사용자 id를 결과·로그에 남기지 않는다(완료 조건 15, CLAUDE.md 보안).
//   - 지우지 않는 것: auth.users, users 행, 메시지·채팅 참여 행·1:1 대화, 숙제·제출·피드백, 수강 관계(완료 조건 9).
//     단체 채팅방 참여 행은 기존 tickets 트리거대로 바뀐다(ticket_ended).
//   - 동시에 두 번 불려도 한 번만 처리된다: withdrawn_at이 한 번만 정해지고, 두 번째는 not_allowed 또는 { ok: true }(바꾸지 않음).
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { SUPABASE_DIR, createTestDb } from "../helpers/db.ts";
import { SEED } from "../helpers/seed-ids.ts";

export { SEED };
export { committingDb, postgresJsRunner, savepointDb } from "./79-fixture.ts";

export const uuid169 = (n: number) => `00000000-0000-4000-8169-${String(n).padStart(12, "0")}`;
const u = uuid169;

/** 사람 */
export const P = {
  /** approved·listed 트레이너. 학생 SA·SB를 가르친다. 트레이너 탈퇴 판정 */
  TA: u(1),
  /** approved 트레이너. 학생 SA(일정 대기 수강권)·SC를 가르친다 */
  TB: u(2),
  /** 학생. TA active 수강권(지난·진행 중·앞으로 회차), TA 끝난 수강권, TB 일정 대기 수강권. 학생 탈퇴 판정 */
  SA: u(11),
  /** 학생. TA active 수강권 */
  SB: u(12),
  /** 학생. TB active 수강권(TA 탈퇴와 무관) */
  SC: u(13),
  /** 이미 탈퇴한 학생(users.status = withdrawn) */
  WD: u(14),
  /** auth 사용자만 있고 users 행이 없다(가입 미완료, T8) */
  NOROW: u(15),
  /** approved·listed 트레이너. 상품·장르·링크가 있다. 공개 범위 판정(완료 조건 13) 때 테스트 안에서 withdrawn으로 바꾼다 */
  TV: u(16),
} as const;

export const EN = { SA_TA: u(21), SB_TA: u(22), SA_TB: u(23), SC_TB: u(24) } as const;
export const TK = {
  /** SA × TA active */
  SA_TA: u(31),
  /** SA × TA ended(used_up) — 그대로 */
  SA_TA_OLD: u(32),
  /** SA × TB waiting_schedule */
  SA_TB: u(33),
  /** SB × TA active */
  SB_TA: u(34),
  /** SC × TB active */
  SC_TB: u(35),
} as const;

/** 탈퇴 시각(deps.now): 2026-12-22(화) 15:00 KST */
export const NOW_KST = "2026-12-22T15:00:00+09:00";
export const NOW = new Date(NOW_KST);
/** 위 시각의 탈퇴 purge_after: 2027-06-22 15:00 KST */
export const PURGE_KST = "2027-06-22T15:00:00+09:00";
/** 위 시각에 끝난 수강권의 연습 영상 purge_after(종료 + 1년): 2027-12-22 15:00 KST */
export const PRACTICE_PURGE_KST = "2027-12-22T15:00:00+09:00";

export const FS = { SA_TA: u(40) } as const;
export const SS = {
  /** SA_TA 지난 회차(출석·차감) */
  SA_PAST: u(41),
  /** SA_TA 이미 시작한 회차(14:30 시작, 진행 중) — scheduled 그대로 */
  SA_STARTED: u(42),
  /** SA_TA 앞으로 회차 1분 뒤 시작 — canceled */
  SA_SOON: u(43),
  /** SA_TA 앞으로 정기 회차(고정 일정) — canceled */
  SA_NEXT: u(44),
  /** SA_TA 이미 취소된 앞으로 회차 — canceled 그대로 */
  SA_CANCELED: u(45),
  /** SB_TA 앞으로 회차 */
  SB_NEXT: u(46),
  /** SC_TB 앞으로 회차 */
  SC_NEXT: u(47),
  /** SA_TA_OLD의 지난 회차 */
  SA_OLD_PAST: u(48),
} as const;

export const VID = {
  /** SA 연습 영상(SA_TA), purge 없음 */
  SA_P1: u(51),
  /** SA 연습 영상(SA_TA), 더 이른 purge 2027-01-01 — 그대로 */
  SA_P2_EARLY: u(52),
  /** SA 연습 영상(SA_TA_OLD, 끝난 수강권), purge 2027-09-01 → 탈퇴 값 */
  SA_P_OLD: u(53),
  /** SB 연습 영상(SB_TA), purge 없음 */
  SB_P1: u(54),
  /** TA 프로필 영상 */
  TA_PROFILE: u(55),
  /** TA 예시 영상 */
  TA_EXAMPLE: u(56),
  /** SC 연습 영상(SC_TB) */
  SC_P1: u(57),
  /** TB 예시 영상 */
  TB_EXAMPLE: u(58),
} as const;
export const EARLY_PURGE = "2027-01-01T00:00:00+09:00";
export const OLD_PURGE = "2027-09-01T00:00:00+09:00";

export const HW = { TA_SA: u(61) } as const;
export const SUB = { SA: u(62) } as const;
export const FB = { TA_SA: u(63) } as const;
export const DM = { SA_SB: u(71) } as const;
export const MSG = { SA_GROUP: u(72), SA_DM: u(73), SB_DM: u(74) } as const;
export const TOKEN = {
  SA_IOS: "ExponentPushToken[qa169-sa-ios]",
  SA_ANDROID: "ExponentPushToken[qa169-sa-android]",
  SB_IOS: "ExponentPushToken[qa169-sb-ios]",
  TA_IOS: "ExponentPushToken[qa169-ta-ios]",
} as const;
export const TV_SLUG = "qa169tv00001";
export const PRODUCT = { TV: u(81) } as const;

const ticket = (
  id: string,
  enrollment: string,
  status: string,
  remaining: number,
  endReason: string | null = null,
) =>
  `('${id}', '${enrollment}', 'private', 'regular', 8, ${remaining}, 0, '2027-12-01', '${status}', ${endReason ? `'${endReason}'` : "null"})`;

/** 회차. fixed를 주면 고정 일정 정기 회차(regular), 아니면 보강 회차(makeup) */
const session = (
  id: string,
  trainer: string,
  start: string,
  status = "scheduled",
  fixed?: string,
) =>
  `('${id}', '${trainer}', ${fixed ? `'${fixed}'` : "null"}, '${fixed ? "regular" : "makeup"}', 'offline', '${start}+09', ('${start}+09'::timestamptz + interval '50 minutes'), '${status}')`;

export const FIXTURE_SQL = `
insert into auth.users (id, email) values
  ('${P.TA}', 'qa169-ta@example.test'), ('${P.TB}', 'qa169-tb@example.test'),
  ('${P.SA}', 'qa169-sa@example.test'), ('${P.SB}', 'qa169-sb@example.test'),
  ('${P.SC}', 'qa169-sc@example.test'), ('${P.WD}', 'qa169-wd@example.test'),
  ('${P.NOROW}', 'qa169-norow@example.test'), ('${P.TV}', 'qa169-tv@example.test');

insert into public.users (id, role, nickname, status) values
  ('${P.TA}', 'trainer', '큐에이티에이', 'active'),
  ('${P.TB}', 'trainer', '큐에이티비', 'active'),
  ('${P.SA}', 'student', '큐에이에스에이', 'active'),
  ('${P.SB}', 'student', '큐에이에스비', 'active'),
  ('${P.SC}', 'student', '큐에이에스씨', 'active'),
  ('${P.WD}', 'student', '큐에이탈퇴', 'withdrawn'),
  ('${P.TV}', 'trainer', '큐에이공개', 'active');

-- TA는 기록 행이 있고(갱신), SA는 없다(만든다)
insert into public.user_account_records (user_id) values ('${P.TA}');
insert into public.user_account_records (user_id, withdrawn_at, purge_after) values
  ('${P.WD}', '2026-12-01 10:00:00+09', '2027-06-01 10:00:00+09');

insert into public.trainer_profiles (user_id, display_name, approval_status, listed, approved_at) values
  ('${P.TA}', '큐에이 트레이너 A', 'approved', true, '2026-11-01 10:00:00+09'),
  ('${P.TB}', '큐에이 트레이너 B', 'approved', true, '2026-11-01 10:00:00+09');
insert into public.trainer_profiles (user_id, display_name, approval_status, listed, approved_at, link_slug) values
  ('${P.TV}', '큐에이 공개 트레이너', 'approved', true, '2026-11-01 10:00:00+09', '${TV_SLUG}');
insert into public.trainer_business_profiles (trainer_id, business_type) values
  ('${P.TA}', 'individual'), ('${P.TB}', 'individual'), ('${P.TV}', 'individual');

insert into public.trainer_genres (trainer_id, genre_id) values ('${P.TV}', 1);
insert into public.lesson_products (id, trainer_id, lesson_type, ticket_type, session_count, price, duration_min, active) values
  ('${PRODUCT.TV}', '${P.TV}', 'private', 'regular', 4, 200000, 50, true);

insert into public.enrollments (id, student_id, trainer_id, source, pilot_free, created_at) values
  ('${EN.SA_TA}', '${P.SA}', '${P.TA}', 'trainer_link', true, '2026-11-10 10:00:00+09'),
  ('${EN.SB_TA}', '${P.SB}', '${P.TA}', 'trainer_link', true, '2026-11-10 10:00:00+09'),
  ('${EN.SA_TB}', '${P.SA}', '${P.TB}', 'trainer_link', true, '2026-11-10 10:00:00+09'),
  ('${EN.SC_TB}', '${P.SC}', '${P.TB}', 'trainer_link', true, '2026-11-10 10:00:00+09');

insert into public.tickets
  (id, enrollment_id, lesson_type, ticket_type, total_sessions, remaining_sessions, price_paid, valid_until, status, end_reason)
values
  ${ticket(TK.SA_TA_OLD, EN.SA_TA, "ended", 0, "used_up")},
  ${ticket(TK.SA_TA, EN.SA_TA, "active", 7)},
  ${ticket(TK.SA_TB, EN.SA_TB, "waiting_schedule", 8)},
  ${ticket(TK.SB_TA, EN.SB_TA, "active", 8)},
  ${ticket(TK.SC_TB, EN.SC_TB, "active", 8)};

insert into public.fixed_schedules (id, ticket_id, effective_from) values ('${FS.SA_TA}', '${TK.SA_TA}', '2026-12-01');

insert into public.lesson_sessions (id, trainer_id, fixed_schedule_id, kind, mode, starts_at, ends_at, status) values
  ${session(SS.SA_OLD_PAST, P.TA, "2026-11-15 19:00:00")},
  ${session(SS.SA_PAST, P.TA, "2026-12-15 19:00:00")},
  ${session(SS.SA_STARTED, P.TA, "2026-12-22 14:30:00")},
  ${session(SS.SA_SOON, P.TA, "2026-12-22 15:01:00")},
  ${session(SS.SA_NEXT, P.TA, "2026-12-24 19:00:00", "scheduled", FS.SA_TA)},
  ${session(SS.SA_CANCELED, P.TA, "2026-12-29 19:00:00", "canceled")},
  ${session(SS.SB_NEXT, P.TA, "2026-12-26 19:00:00")},
  ${session(SS.SC_NEXT, P.TB, "2026-12-27 19:00:00")};

insert into public.session_attendees (session_id, ticket_id, student_id, attendance, deducted, session_amount, checked_at) values
  ('${SS.SA_OLD_PAST}', '${TK.SA_TA_OLD}', '${P.SA}', 'present', true, 0, '2026-11-15 20:00:00+09'),
  ('${SS.SA_PAST}', '${TK.SA_TA}', '${P.SA}', 'present', true, 0, '2026-12-15 20:00:00+09');
insert into public.session_attendees (session_id, ticket_id, student_id) values
  ('${SS.SA_STARTED}', '${TK.SA_TA}', '${P.SA}'),
  ('${SS.SA_SOON}', '${TK.SA_TA}', '${P.SA}'),
  ('${SS.SA_NEXT}', '${TK.SA_TA}', '${P.SA}'),
  ('${SS.SA_CANCELED}', '${TK.SA_TA}', '${P.SA}'),
  ('${SS.SB_NEXT}', '${TK.SB_TA}', '${P.SB}'),
  ('${SS.SC_NEXT}', '${TK.SC_TB}', '${P.SC}');

insert into public.videos (id, owner_id, purpose, storage_key, duration_sec, upload_status, ticket_id, purge_after) values
  ('${VID.SA_P1}', '${P.SA}', 'practice', 'qa169-sa-p1', 60, 'ready', '${TK.SA_TA}', null),
  ('${VID.SA_P2_EARLY}', '${P.SA}', 'practice', 'qa169-sa-p2', 60, 'ready', '${TK.SA_TA}', '${EARLY_PURGE}'),
  ('${VID.SA_P_OLD}', '${P.SA}', 'practice', 'qa169-sa-old', 60, 'ready', '${TK.SA_TA_OLD}', '${OLD_PURGE}'),
  ('${VID.SB_P1}', '${P.SB}', 'practice', 'qa169-sb-p1', 60, 'ready', '${TK.SB_TA}', null),
  ('${VID.SC_P1}', '${P.SC}', 'practice', 'qa169-sc-p1', 60, 'ready', '${TK.SC_TB}', null),
  ('${VID.TA_PROFILE}', '${P.TA}', 'profile', 'qa169-ta-profile', 60, 'ready', null, null),
  ('${VID.TA_EXAMPLE}', '${P.TA}', 'example', 'qa169-ta-example', 60, 'ready', null, null),
  ('${VID.TB_EXAMPLE}', '${P.TB}', 'example', 'qa169-tb-example', 60, 'ready', null, null);

insert into public.homeworks (id, session_id, trainer_id, description, due_at) values
  ('${HW.TA_SA}', '${SS.SA_PAST}', '${P.TA}', 'qa169 호흡 숙제', '2026-12-20 23:59:00+09');
insert into public.homework_targets (homework_id, student_id) values ('${HW.TA_SA}', '${P.SA}');
insert into public.homework_videos (homework_id, video_id) values ('${HW.TA_SA}', '${VID.TA_EXAMPLE}');
insert into public.submissions (id, homework_id, student_id, video_id, question) values
  ('${SUB.SA}', '${HW.TA_SA}', '${P.SA}', '${VID.SA_P1}', 'qa169 질문');
insert into public.feedback_comments (id, submission_id, author_id, body) values
  ('${FB.TA_SA}', '${SUB.SA}', '${P.TA}', 'qa169 피드백');

insert into public.push_tokens (user_id, token, platform) values
  ('${P.SA}', '${TOKEN.SA_IOS}', 'ios'),
  ('${P.SA}', '${TOKEN.SA_ANDROID}', 'android'),
  ('${P.SB}', '${TOKEN.SB_IOS}', 'ios'),
  ('${P.TA}', '${TOKEN.TA_IOS}', 'ios');

-- 단체 채팅방·참여 행: #84 tickets 트리거가 먼저 만든다. 없으면 만든다(on conflict do nothing)
insert into public.chat_rooms (type, trainer_id) values ('group', '${P.TA}'), ('group', '${P.TB}')
on conflict (trainer_id) do nothing;
insert into public.chat_members (room_id, user_id, member_role)
select r.id, x.user_id::uuid, x.role::public.chat_members_member_role
from public.chat_rooms r
join (values
  ('${P.TA}', '${P.TA}', 'admin'), ('${P.TA}', '${P.SA}', 'member'), ('${P.TA}', '${P.SB}', 'member'),
  ('${P.TB}', '${P.TB}', 'admin'), ('${P.TB}', '${P.SA}', 'member'), ('${P.TB}', '${P.SC}', 'member')
) as x(trainer_id, user_id, role) on r.trainer_id = x.trainer_id::uuid
on conflict do nothing;
insert into public.messages (id, room_id, sender_id, kind, body, created_at)
select '${MSG.SA_GROUP}', r.id, '${P.SA}', 'text', 'qa169 SA 단체방 메시지', '2026-12-20 10:00:00+09'
from public.chat_rooms r where r.trainer_id = '${P.TA}';
insert into public.chat_rooms (id, type, trainer_id) values ('${DM.SA_SB}', 'direct', null);
insert into public.chat_members (room_id, user_id, member_role, joined_at) values
  ('${DM.SA_SB}', '${P.SA}', 'member', '2026-12-01 10:00:00+09'),
  ('${DM.SA_SB}', '${P.SB}', 'member', '2026-12-01 10:00:00+09');
insert into public.messages (id, room_id, sender_id, kind, body, created_at) values
  ('${MSG.SA_DM}', '${DM.SA_SB}', '${P.SA}', 'text', 'qa169 SA가 SB에게', '2026-12-20 11:00:00+09'),
  ('${MSG.SB_DM}', '${DM.SA_SB}', '${P.SB}', 'text', 'qa169 SB가 SA에게', '2026-12-20 11:05:00+09');
`;

/** seed DB + 이번 준비 데이터 */
export async function createBundle169Db(): Promise<PGlite> {
  const db = await createTestDb();
  try {
    await db.exec(FIXTURE_SQL);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`#169 준비 데이터 적용 실패: ${message}`, { cause: error });
  }
  return db;
}

// ---------------------------------------------------------------------------
// 서버 함수 불러오기
// ---------------------------------------------------------------------------

export const FUNCTION_DIR = join(SUPABASE_DIR, "functions", "delete-account");
export const CORE_PATH = join(FUNCTION_DIR, "core.ts");
export const INDEX_PATH = join(FUNCTION_DIR, "index.ts");

export type DeleteResult = { ok: true } | { ok: false; error: string };
export type Sql = { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> };
export type AccountDb = Sql & { transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T> };
export type AppleDep = { revoke: (authorizationCode: string) => Promise<void> } | null;
export type DeleteDeps = {
  db: AccountDb;
  endSessions: (userId: string) => Promise<void>;
  apple: AppleDep;
  now?: () => Date;
};
export type DeleteAccount = (
  deps: DeleteDeps,
  input: { callerId: string | null; body: unknown },
) => Promise<DeleteResult>;

/** core.ts의 deleteAccount. 없으면(개발 전) 분명한 오류로 실패한다 */
export async function loadDeleteAccount(): Promise<DeleteAccount> {
  let mod: Record<string, unknown>;
  try {
    mod = (await import(/* @vite-ignore */ pathToFileURL(CORE_PATH).href)) as Record<
      string,
      unknown
    >;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `탈퇴 서버 함수 핵심 처리(supabase/functions/delete-account/core.ts)를 가져오지 못했다 (이슈 #169): ${message}`,
      { cause: error },
    );
  }
  const fn = mod.deleteAccount;
  if (typeof fn !== "function")
    throw new Error("core.ts가 deleteAccount 함수를 내보내지 않는다 (이슈 #169)");
  return fn as DeleteAccount;
}

/** 탈퇴 판정에 쓰는 표 전체 모습(바뀌었는지 비교) */
export async function snapshot(tx: Transaction | PGlite): Promise<unknown> {
  const r = await tx.query<{ s: unknown }>(`
    select json_build_object(
      'users', (select coalesce(json_agg(t order by t.id), '[]') from public.users t),
      'user_account_records', (select coalesce(json_agg(t order by t.user_id), '[]') from public.user_account_records t),
      'videos', (select coalesce(json_agg(t order by t.id), '[]') from public.videos t),
      'tickets', (select coalesce(json_agg(t order by t.id), '[]') from public.tickets t),
      'lesson_sessions', (select coalesce(json_agg(t order by t.id), '[]') from public.lesson_sessions t),
      'session_attendees', (select coalesce(json_agg(t order by t.id), '[]') from public.session_attendees t),
      'push_tokens', (select coalesce(json_agg(t order by t.id), '[]') from public.push_tokens t),
      'chat_members', (select coalesce(json_agg(t order by t.id), '[]') from public.chat_members t),
      'messages', (select coalesce(json_agg(t order by t.id), '[]') from public.messages t)
    ) as s`);
  return r.rows[0]?.s;
}
