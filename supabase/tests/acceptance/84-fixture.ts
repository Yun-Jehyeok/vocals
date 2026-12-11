// 인수 테스트 #84 채팅(단체 채팅방·1:1 대화)의 준비 데이터와 서버 함수를 부르는 장치. QA가 쓴다. 개발은 고치지 않는다.
//
// seed(학생 1·2, 트레이너 11~16, 운영자 99) 위에 이번 판정에 필요한 사람·수강 관계·수강권·채팅방을 서버(service_role)로 더한다.
// 단체 채팅방·참여 행의 "바탕"은 #84 전에도 들어가게 "없으면 만든다"로 넣는다(on conflict do nothing).
//   #84 뒤에는 tickets 트리거가 먼저 만들어 두므로 이 줄들은 아무 일도 하지 않는다. 그 뒤 참여 시각·나간 상태를 정한다.
// 완료 조건 1~7(트리거)은 테스트 안에서 수강권을 새로 만들거나 바꿔 보고, 바탕을 쓰지 않는 트레이너(PILOT·N3·EMPTY·ENDONLY)로 판정한다.
//
// ---------------------------------------------------------------------------
// 서버 함수 계약 (이슈 #84, 팀장 결정 2026-12-11 #84 (4)(6)(8), docs/erd.md 7장 "채팅 서버 쪽 동작".
// 이름·입력 키·결과 모양·오류 코드 중 문서가 정하지 않은 것은 QA가 정했다. 다르게 하려면 `[질문] 받는 역할: QA`)
// ---------------------------------------------------------------------------
// 두 함수 모두 #73·#79·#81·#82와 같은 구조다: supabase/functions/<이름>/index.ts(진입점, Deno) + core.ts(핵심 처리).
// core.ts는 Deno 전역·npm:·jsr: 가져오기 없이 Node(vitest)에서 import 된다. @vocals/shared 규칙 함수를 가져다 쓴다(같은 규칙을 다시 만들지 않는다).
//
//   interface ChatSql { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> }
//   interface ChatDb extends ChatSql {
//     transaction<T>(fn: (tx: ChatSql) => Promise<T>): Promise<T>   // fn이 던지면 전부 되돌린다
//   }
//   - callerId: 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null.
//   - db: 서버 권한(RLS를 거치지 않는) Postgres 연결. 진입점은 SUPABASE_DB_URL과 postgres.js(prepare: false)로 만든다(#79와 같음).
//     테스트는 PGlite를 service_role로 넘긴다.
//   - 실패하면 아무 행도 생기거나 바뀌지 않는다. 두 함수 모두 notifications 행을 만들지 않는다(완료 조건 18, 결정 (6)).
//   - 로그(console.*)에 요청 본문·메시지 글·사용자 id를 남기지 않는다(CLAUDE.md 보안).
//
// 1) open-direct-chat (폴더 supabase/functions/open-direct-chat/)
//   export async function openDirectChat(
//     deps: { db: ChatDb },
//     input: { callerId: string | null; body: unknown },
//   ): Promise<{ ok: true; room_id: string } | { ok: false; error: OpenDirectChatErrorCode }>
//
//   - body: { user_id: uuid } (상대 사용자 id). 그 밖의 키는 쓰지 않는다.
//   - 두 사람의 1:1 대화(type = direct, 두 사람 모두 참여 행)가 이미 있으면 새로 만들지 않고 그 방 id를 돌려준다.
//     이때 사이·차단·이용 제한을 다시 보지 않는다(이미 들어간 방 읽기, erd 7장).
//   - 없으면 아래를 모두 만족할 때만 방(direct, trainer_id null)과 두 참여 행(member, muted false, left_at null)을 한 트랜잭션으로 만든다.
//     동시에 두 번 불려도 방은 하나이고 두 호출 모두 그 방 id를 돌려준다.
//       여는 사람: users.status = active, role이 student·trainer, 이용 제한 중이 아님(제한 중이면 restricted)
//       상대: 자기 자신이 아님, 있음, users.status = active
//       차단: 어느 쪽도 상대를 차단하지 않았다
//       사이(@vocals/shared canOpenDirectChat, 84-shared-rules.test.ts):
//         학생 → 트레이너: 트레이너가 approved, 또는 suspended이면서 둘 사이 수강 관계(enrollments)가 있다
//         트레이너 → 학생: 그 학생에게 이 트레이너의 끝나지 않은(waiting_schedule·active) 수강권이 있다(AUTH-09)
//         학생 ↔ 학생: 두 사람이 같은 단체 채팅방의 현재 참여자(left_at null)다
//         트레이너끼리·운영자(여는 쪽이든 상대든)는 열지 않는다
//   - 오류 코드(진입점의 HTTP 상태는 개발이 정한다)
//       unauthenticated   callerId 없음
//       invalid_request   body 모양이 틀림(객체가 아님, user_id가 uuid 문자열이 아님·없음)
//       restricted        여는 사람이 이용 제한 중이고 새 대화를 만들어야 할 때(ADM-04)
//       not_allowed       그 밖의 모든 "열 수 없음": 상대가 없음·탈퇴·자기 자신, 차단(어느 쪽이든), 사이 아님, 트레이너끼리·운영자.
//                         모두 같은 결과 객체다(차단 여부를 드러내지 않는다, 결정 (4)). 여는 사람이 탈퇴했거나 users 행이 없으면
//                         not_allowed 또는 unauthenticated.
//
// 2) send-message (폴더 supabase/functions/send-message/)
//   export async function sendMessage(
//     deps: { db: ChatDb; forbiddenWords?: readonly string[] },
//     input: { callerId: string | null; body: unknown },
//   ): Promise<
//     | { ok: true; message: { id: string; room_id: string; sender_id: string; kind: "text"; body: string; created_at: string } }
//     | { ok: false; error: SendMessageErrorCode }
//   >
//
//   - body: { room_id: uuid, body: string } (body는 사용자가 쓴 글 그대로. 서버가 normalizeMessageBody로 앞뒤 공백을 지운다)
//   - 저장: messages 한 줄 { room_id, sender_id: callerId, kind: 'text', body: 지운 값, image_url: null, hidden_by: null }.
//     결과의 message는 저장한 행(created_at은 ISO 문자열 또는 DB가 준 시각 문자열).
//   - deps.forbiddenWords: 금칙어 목록. 주지 않으면 @vocals/shared의 FORBIDDEN_WORDS(파일럿: 빈 배열)를 쓴다. 진입점은 주지 않는다.
//     (테스트가 "목록에 단어가 있으면 거른다"를 보려고 넣는 자리다, 완료 조건 17)
//   - 사진(kind = image, image_url)은 받지 않는다(결정 (5)).
//   - 오류 코드. 판정 차례: unauthenticated → invalid_request → not_member → restricted → invalid_body → forbidden_word
//       unauthenticated   callerId 없음
//       invalid_request   body 모양이 틀림(객체가 아님, room_id가 uuid 문자열이 아님, body가 문자열이 아님),
//                         kind가 'text'가 아닌 값으로 오거나 image_url 키가 있음(사진 보내기)
//       not_member        보내는 사람이 그 방의 현재 참여자가 아님(나감·참여자 아님·없는 방), 탈퇴했거나 users 행이 없음
//       restricted        보내는 사람이 이용 제한 중(ADM-04)
//       invalid_body      앞뒤 공백을 지운 글이 1~1000자가 아님
//       forbidden_word    금칙어가 든 글(containsForbiddenWord)
//
// 공유 규칙(@vocals/shared) 계약은 84-shared-rules.test.ts 머리말에 있다.
// 단체 채팅방 트리거·한 번 채우기·Realtime 발행 계약은 84-group-chat-trigger.test.ts·84-backfill-realtime.test.ts 머리말에 있다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { SUPABASE_DIR, createTestDb } from "../helpers/db.ts";
import { SEED } from "../helpers/seed-ids.ts";

export { SEED };
export { committingDb, postgresJsRunner, savepointDb } from "./79-fixture.ts";

export const uuid84 = (n: number) => `00000000-0000-4000-8084-${String(n).padStart(12, "0")}`;
const u = uuid84;

/** 이번에 더하는 학생 */
export const ST = {
  /** PILOT과 pilot_free 수강 관계(수강권 없음) — 첫 발급(완료 조건 1) */
  A: u(1),
  /** PILOT과 pilot_free 수강 관계(수강권 없음) — 두 번째 학생 발급 */
  B: u(2),
  /** N과 수강 관계(수강권 없음) — 상품 있는 일정 대기 수강권으로 들어가기(완료 조건 3) */
  C: u(3),
  /** N3과 수강 관계(수강권 없음) — 방이 없는 트레이너의 첫 일정 대기 수강권(완료 조건 3) */
  C3: u(4),
  /** N의 active 수강권 둘(E1·E2), 현재 참여 — ticket_ended 판정(완료 조건 5) */
  E: u(5),
  /** N의 active 수강권(F), 단체 채팅방을 스스로 나감(self) — 다시 들어오기(완료 조건 6), G1과 1:1 대화 있음(완료 조건 11) */
  F: u(6),
  /** N의 active 수강권(K), 내보내짐(kicked) — 자동으로 다시 들어오지 않음(완료 조건 7) */
  K: u(7),
  /** N의 active 수강권, 현재 참여 */
  G1: u(8),
  /** N의 active 수강권, 현재 참여. 풀린 이용 제한 기록이 있다(제한 중 아님) */
  G2: u(9),
  /** N과 수강 관계, 수강권은 ended 하나뿐(참여 행 없음) — "수강권이 모두 끝난 학생"(완료 조건 10) */
  H: u(10),
  /** N의 active 수강권, 현재 참여, 이용 제한 중(완료 조건 13·16), G1과 1:1 대화 있음 */
  R: u(14),
  /** N의 active 수강권, 현재 참여 행이 남은 채 탈퇴(users.status = withdrawn) */
  WD: u(15),
  /** N2의 active 수강권, N2 단체 채팅방 현재 참여 */
  G3: u(16),
  /** N과 아무 관계 없음 — 문의(완료 조건 8), 수강 관계 없는 suspended 트레이너(완료 조건 9) */
  X: u(25),
  /** SUSP와 수강 관계(수강권 없음) — 수강 관계 있는 suspended 트레이너(완료 조건 9) */
  S: u(24),
  /** N과 1:1 대화(문의) 있음, 수강 관계 없음 — "자기에게 문의한 학생"(완료 조건 10) */
  Q: u(29),
  /** N을 차단함(완료 조건 12) */
  Y: u(30),
  /** N에게 차단당함(완료 조건 12) */
  Z: u(31),
  /** ENDONLY와 수강 관계, 수강권은 ended 하나 */
  I: u(22),
} as const;

/** 이번에 더하는 트레이너 */
export const TR = {
  /** approved·is_pilot, 상품 없음 — 파일럿 발급(완료 조건 1) */
  PILOT: u(11),
  /** approved, 상품 있음, 단체 채팅방 있음(바탕) */
  N: u(12),
  /** approved, 상품 있음, 단체 채팅방 있음(바탕, 학생 G3) */
  N2: u(13),
  /** approved, 상품 있음, 수강권 없음(방 없음) */
  N3: u(18),
  /** approved, 수강 관계·수강권 없음 — 방 없음(완료 조건 2) */
  EMPTY: u(20),
  /** approved, 끝난 수강권만 — 방 없음(완료 조건 2) */
  ENDONLY: u(21),
  /** suspended (학생 S와 수강 관계) */
  SUSP: u(23),
  PEND: u(26),
  REJ: u(27),
  /** users.status = withdrawn, 프로필은 approved로 남음 */
  WD: u(28),
} as const;

/** 수강 관계 */
export const EN = {
  A_P: u(41),
  B_P: u(42),
  C_N: u(43),
  C3_N3: u(44),
  E_N: u(45),
  F_N: u(46),
  K_N: u(47),
  G1_N: u(48),
  G2_N: u(49),
  H_N: u(50),
  R_N: u(51),
  WD_N: u(52),
  G3_N2: u(53),
  S_SUSP: u(54),
  I_END: u(55),
} as const;

/** 상품 */
export const PR = {
  N: u(61),
  N2: u(62),
  N3: u(63),
  END: u(64),
} as const;

/** 수강권(바탕) */
export const TK = {
  E1: u(71),
  E2: u(72),
  F: u(73),
  K: u(74),
  G1: u(75),
  G2: u(76),
  H_ENDED: u(77),
  R: u(78),
  WD: u(79),
  G3: u(80),
  I_ENDED: u(81),
} as const;

/** 1:1 대화(바탕) */
export const DM = {
  /** Q ↔ N (문의) */
  Q_N: u(91),
  /** G1 ↔ F (같은 단체 채팅방에 있을 때 만든 대화. F는 그 뒤 단체 채팅방을 나갔다) */
  G1_F: u(92),
  /** R ↔ G1 (R은 그 뒤 이용 제한됨) */
  R_G1: u(93),
} as const;

/** 메시지(바탕) */
export const MSG = {
  /** N 단체 채팅방, G1, 11-05 — F가 나가기 전 */
  N_OLD_G1: u(101),
  /** N 단체 채팅방, F, 11-06 — F가 나가기 전 F 자신의 메시지 */
  N_OLD_F: u(102),
  /** Q ↔ N 문의 */
  DM_Q: u(103),
  /** G1 ↔ F */
  DM_G1F: u(104),
} as const;

/** 바탕 시각 */
export const AT = {
  JOINED: "2026-11-01 10:00:00+09",
  F_LEFT: "2026-11-20 21:00:00+09",
  K_LEFT: "2026-11-21 18:00:00+09",
  DM: "2026-11-10 09:00:00+09",
} as const;

const nickname: Record<string, string> = {
  [ST.A]: "파일럿학생가",
  [ST.B]: "파일럿학생나",
  [ST.C]: "대기학생",
  [ST.C3]: "새방학생",
  [ST.E]: "두장학생",
  [ST.F]: "나간학생",
  [ST.K]: "내보낸학생",
  [ST.G1]: "참여학생하나",
  [ST.G2]: "참여학생둘",
  [ST.H]: "끝난학생",
  [ST.R]: "제한학생",
  [ST.WD]: "탈퇴학생",
  [ST.G3]: "다른방학생",
  [ST.X]: "문의할학생",
  [ST.S]: "정지쪽학생",
  [ST.Q]: "문의한학생",
  [ST.Y]: "차단한학생",
  [ST.Z]: "차단된학생",
  [ST.I]: "끝난쪽학생",
  [TR.PILOT]: "파일럿코치",
  [TR.N]: "일반코치",
  [TR.N2]: "다른코치",
  [TR.N3]: "새방코치",
  [TR.EMPTY]: "빈코치",
  [TR.ENDONLY]: "끝난코치",
  [TR.SUSP]: "정지코치",
  [TR.PEND]: "대기코치",
  [TR.REJ]: "거절코치",
  [TR.WD]: "탈퇴코치",
};
const WITHDRAWN = new Set<string>([ST.WD, TR.WD]);
const isTrainer = (id: string) => (Object.values(TR) as string[]).includes(id);
const ALL_PEOPLE = [...Object.values(ST), ...Object.values(TR)] as string[];

const people = `
insert into auth.users (id, email) values
  ${ALL_PEOPLE.map((id) => `('${id}', 'qa84-${id.slice(-3)}@example.test')`).join(",\n  ")};

insert into public.users (id, role, nickname, status) values
  ${ALL_PEOPLE.map(
    (id) =>
      `('${id}', '${isTrainer(id) ? "trainer" : "student"}', '${nickname[id]}', '${WITHDRAWN.has(id) ? "withdrawn" : "active"}')`,
  ).join(",\n  ")};

insert into public.user_account_records (user_id, withdrawn_at, purge_after) values
  ${ALL_PEOPLE.map((id) =>
    WITHDRAWN.has(id)
      ? `('${id}', '2026-12-01 10:00:00+09', '2027-06-01 10:00:00+09')`
      : `('${id}', null, null)`,
  ).join(",\n  ")};

insert into public.trainer_profiles (user_id, display_name, link_slug, approval_status, is_pilot, listed, approved_at) values
  ('${TR.PILOT}', '파일럿 코치', 'qa84pilot001', 'approved', true, true, '2026-11-01 10:00:00+09'),
  ('${TR.N}', '일반 코치', 'qa84normal01', 'approved', false, true, '2026-11-01 10:00:00+09'),
  ('${TR.N2}', '다른 코치', 'qa84normal02', 'approved', false, true, '2026-11-01 10:00:00+09'),
  ('${TR.N3}', '새방 코치', 'qa84normal03', 'approved', false, true, '2026-11-01 10:00:00+09'),
  ('${TR.EMPTY}', '빈 코치', 'qa84empty001', 'approved', false, true, '2026-11-01 10:00:00+09'),
  ('${TR.ENDONLY}', '끝난 코치', 'qa84endonly1', 'approved', false, true, '2026-11-01 10:00:00+09'),
  ('${TR.SUSP}', '정지 코치', 'qa84suspend1', 'suspended', false, true, '2026-11-01 10:00:00+09'),
  ('${TR.PEND}', '대기 코치', 'qa84pending1', 'pending', false, true, null),
  ('${TR.REJ}', '거절 코치', 'qa84reject01', 'rejected', false, true, null),
  ('${TR.WD}', '탈퇴 코치', 'qa84wdtrain1', 'approved', false, true, '2026-11-01 10:00:00+09');

insert into public.trainer_business_profiles (trainer_id, business_type) values
  ${Object.values(TR)
    .map((id) => `('${id}', 'individual')`)
    .join(",\n  ")};
`;

const lessons = `
insert into public.enrollments (id, student_id, trainer_id, source, pilot_free, created_at) values
  ('${EN.A_P}', '${ST.A}', '${TR.PILOT}', 'trainer_link', true, '2026-12-01 10:00:00+09'),
  ('${EN.B_P}', '${ST.B}', '${TR.PILOT}', 'trainer_link', true, '2026-12-01 10:00:00+09'),
  ('${EN.C_N}', '${ST.C}', '${TR.N}', 'marketplace', false, '2026-11-01 10:00:00+09'),
  ('${EN.C3_N3}', '${ST.C3}', '${TR.N3}', 'marketplace', false, '2026-11-01 10:00:00+09'),
  ('${EN.E_N}', '${ST.E}', '${TR.N}', 'marketplace', false, '2026-11-01 10:00:00+09'),
  ('${EN.F_N}', '${ST.F}', '${TR.N}', 'marketplace', false, '2026-11-01 10:00:00+09'),
  ('${EN.K_N}', '${ST.K}', '${TR.N}', 'marketplace', false, '2026-11-01 10:00:00+09'),
  ('${EN.G1_N}', '${ST.G1}', '${TR.N}', 'marketplace', false, '2026-11-01 10:00:00+09'),
  ('${EN.G2_N}', '${ST.G2}', '${TR.N}', 'marketplace', false, '2026-11-01 10:00:00+09'),
  ('${EN.H_N}', '${ST.H}', '${TR.N}', 'marketplace', false, '2026-06-01 10:00:00+09'),
  ('${EN.R_N}', '${ST.R}', '${TR.N}', 'marketplace', false, '2026-11-01 10:00:00+09'),
  ('${EN.WD_N}', '${ST.WD}', '${TR.N}', 'marketplace', false, '2026-11-01 10:00:00+09'),
  ('${EN.G3_N2}', '${ST.G3}', '${TR.N2}', 'marketplace', false, '2026-11-01 10:00:00+09'),
  ('${EN.S_SUSP}', '${ST.S}', '${TR.SUSP}', 'marketplace', false, '2026-10-01 10:00:00+09'),
  ('${EN.I_END}', '${ST.I}', '${TR.ENDONLY}', 'marketplace', false, '2026-06-01 10:00:00+09');

insert into public.lesson_products (id, trainer_id, lesson_type, ticket_type, session_count, price, duration_min, active) values
  ('${PR.N}', '${TR.N}', 'private', 'regular', 4, 200000, 50, true),
  ('${PR.N2}', '${TR.N2}', 'private', 'regular', 4, 200000, 50, true),
  ('${PR.N3}', '${TR.N3}', 'private', 'regular', 4, 200000, 50, true),
  ('${PR.END}', '${TR.ENDONLY}', 'private', 'regular', 4, 200000, 50, true);
`;

/** 상품 있는 1:1 정기 4회 수강권 한 줄(결제 행 없음, #73·#82 준비 데이터와 같은 방법) */
export function productTicketValues(
  id: string,
  enrollment: string,
  product: string,
  status: "waiting_schedule" | "active" | "ended",
): string {
  const remaining = status === "ended" ? 0 : 4;
  const endReason = status === "ended" ? "'used_up'" : "null";
  return `('${id}', '${enrollment}', '${product}', 'private', 'regular', 4, ${remaining}, 200000, 0.08, '2027-11-01', '${status}', ${endReason})`;
}
export const TICKET_COLUMNS =
  "(id, enrollment_id, product_id, lesson_type, ticket_type, total_sessions, remaining_sessions, price_paid, fee_rate, valid_until, status, end_reason)";

const tickets = `
insert into public.tickets ${TICKET_COLUMNS} values
  ${[
    productTicketValues(TK.E1, EN.E_N, PR.N, "active"),
    productTicketValues(TK.E2, EN.E_N, PR.N, "active"),
    productTicketValues(TK.F, EN.F_N, PR.N, "active"),
    productTicketValues(TK.K, EN.K_N, PR.N, "active"),
    productTicketValues(TK.G1, EN.G1_N, PR.N, "active"),
    productTicketValues(TK.G2, EN.G2_N, PR.N, "active"),
    productTicketValues(TK.H_ENDED, EN.H_N, PR.N, "ended"),
    productTicketValues(TK.R, EN.R_N, PR.N, "active"),
    productTicketValues(TK.WD, EN.WD_N, PR.N, "active"),
    productTicketValues(TK.G3, EN.G3_N2, PR.N2, "active"),
    productTicketValues(TK.I_ENDED, EN.I_END, PR.END, "ended"),
  ].join(",\n  ")};
`;

/** N·N2 단체 채팅방 바탕: 없으면 만들고(#84 전), 있으면 그대로(#84 뒤 트리거가 만듦) */
const groupRooms = `
insert into public.chat_rooms (type, trainer_id) values ('group', '${TR.N}'), ('group', '${TR.N2}')
on conflict (trainer_id) do nothing;

insert into public.chat_members (room_id, user_id, member_role)
select r.id, x.user_id::uuid, x.role::public.chat_members_member_role
from public.chat_rooms r
join (values
  ('${TR.N}', '${TR.N}', 'admin'),
  ('${TR.N}', '${ST.E}', 'member'),
  ('${TR.N}', '${ST.F}', 'member'),
  ('${TR.N}', '${ST.K}', 'member'),
  ('${TR.N}', '${ST.G1}', 'member'),
  ('${TR.N}', '${ST.G2}', 'member'),
  ('${TR.N}', '${ST.R}', 'member'),
  ('${TR.N}', '${ST.WD}', 'member'),
  ('${TR.N2}', '${TR.N2}', 'admin'),
  ('${TR.N2}', '${ST.G3}', 'member')
) as x(trainer_id, user_id, role) on r.trainer_id = x.trainer_id::uuid
on conflict (room_id, user_id) do nothing;

update public.chat_members m set joined_at = '${AT.JOINED}'
from public.chat_rooms r
where r.id = m.room_id and r.trainer_id in ('${TR.N}', '${TR.N2}');

insert into public.messages (id, room_id, sender_id, kind, body, created_at)
select '${MSG.N_OLD_G1}', r.id, '${ST.G1}', 'text', 'qa84 F가 나가기 전 메시지', '2026-11-05 10:00:00+09'
from public.chat_rooms r where r.trainer_id = '${TR.N}';
insert into public.messages (id, room_id, sender_id, kind, body, created_at)
select '${MSG.N_OLD_F}', r.id, '${ST.F}', 'text', 'qa84 F가 나가기 전에 쓴 메시지', '2026-11-06 10:00:00+09'
from public.chat_rooms r where r.trainer_id = '${TR.N}';

update public.chat_members m set left_at = '${AT.F_LEFT}', left_reason = 'self'
from public.chat_rooms r
where r.id = m.room_id and r.trainer_id = '${TR.N}' and m.user_id = '${ST.F}';
update public.chat_members m set left_at = '${AT.K_LEFT}', left_reason = 'kicked'
from public.chat_rooms r
where r.id = m.room_id and r.trainer_id = '${TR.N}' and m.user_id = '${ST.K}';
`;

const directRooms = `
insert into public.chat_rooms (id, type, trainer_id) values
  ('${DM.Q_N}', 'direct', null), ('${DM.G1_F}', 'direct', null), ('${DM.R_G1}', 'direct', null);

insert into public.chat_members (room_id, user_id, member_role, joined_at) values
  ('${DM.Q_N}', '${ST.Q}', 'member', '${AT.DM}'),
  ('${DM.Q_N}', '${TR.N}', 'member', '${AT.DM}'),
  ('${DM.G1_F}', '${ST.G1}', 'member', '${AT.DM}'),
  ('${DM.G1_F}', '${ST.F}', 'member', '${AT.DM}'),
  ('${DM.R_G1}', '${ST.R}', 'member', '${AT.DM}'),
  ('${DM.R_G1}', '${ST.G1}', 'member', '${AT.DM}');

insert into public.messages (id, room_id, sender_id, kind, body, created_at) values
  ('${MSG.DM_Q}', '${DM.Q_N}', '${ST.Q}', 'text', 'qa84 레슨 문의드려요', '2026-11-10 09:05:00+09'),
  ('${MSG.DM_G1F}', '${DM.G1_F}', '${ST.G1}', 'text', 'qa84 숙제 같이 해요', '2026-11-10 09:10:00+09');
`;

const safety = `
insert into public.blocks (blocker_id, blocked_id) values
  ('${ST.Y}', '${TR.N}'),
  ('${TR.N}', '${ST.Z}');

insert into public.user_restrictions (user_id, reason, restricted_by, created_at, lifted_at, lifted_by) values
  ('${ST.R}', 'qa84 이용 제한 사유', '${SEED.admin}', '2026-11-25 10:00:00+09', null, null),
  ('${ST.G2}', 'qa84 풀린 제한', '${SEED.admin}', '2026-11-02 10:00:00+09', '2026-11-03 10:00:00+09', '${SEED.admin}');
`;

export const FIXTURE_SQL = [people, lessons, tickets, groupRooms, directRooms, safety].join("\n");

/** seed DB + 이번 준비 데이터(서버로 넣고 커밋한다) */
export async function createBundle84Db(): Promise<PGlite> {
  const db = await createTestDb();
  try {
    await db.transaction(async (tx) => {
      await tx.exec("set local role service_role");
      await tx.exec(FIXTURE_SQL);
    });
  } catch (error) {
    await db.close();
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`#84 준비 데이터를 서버(service_role)로 넣지 못했다: ${message}`, {
      cause: error,
    });
  }
  return db;
}

// ---------------------------------------------------------------------------
// 읽기 도우미
// ---------------------------------------------------------------------------

export type Sql = { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> };
export type ChatDb = Sql & { transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T> };

/** 그 트레이너의 단체 채팅방 id(없으면 null) */
export async function groupRoomOf(tx: Transaction | PGlite, trainerId: string) {
  const r = await tx.query<{ id: string }>(
    `select id from public.chat_rooms where type = 'group' and trainer_id = $1`,
    [trainerId],
  );
  return r.rows[0]?.id ?? null;
}

export type MemberRow = {
  user_id: string;
  member_role: string;
  muted: boolean;
  joined_at: string;
  left_at: string | null;
  left_reason: string | null;
};

/** 방의 참여 행(user_id 순) */
export async function membersOf(tx: Transaction | PGlite, roomId: string): Promise<MemberRow[]> {
  const r = await tx.query<MemberRow>(
    `select user_id::text, member_role::text, muted, joined_at::text, left_at::text, left_reason::text
     from public.chat_members where room_id = $1 order by user_id`,
    [roomId],
  );
  return r.rows;
}

/** 그 트레이너 단체 채팅방의 그 사람 참여 행(없으면 null) */
export async function groupMemberOf(
  tx: Transaction | PGlite,
  trainerId: string,
  userId: string,
): Promise<MemberRow | null> {
  const room = await groupRoomOf(tx, trainerId);
  if (!room) return null;
  return (await membersOf(tx, room)).find((m) => m.user_id === userId) ?? null;
}

/** 두 사람 모두 참여 행이 있는 1:1 대화 id들 */
export async function directRoomsBetween(
  tx: Transaction | PGlite,
  a: string,
  b: string,
): Promise<string[]> {
  const r = await tx.query<{ id: string }>(
    `select r.id from public.chat_rooms r
     where r.type = 'direct'
       and exists (select 1 from public.chat_members m where m.room_id = r.id and m.user_id = $1)
       and exists (select 1 from public.chat_members m where m.room_id = r.id and m.user_id = $2)
     order by r.id`,
    [a, b],
  );
  return r.rows.map((x) => x.id);
}

/** 판정에 쓰는 표(바뀌었는지 비교) */
export const CHAT_TABLES = [
  "chat_rooms",
  "chat_members",
  "messages",
  "notifications",
  "blocks",
  "reports",
  "user_restrictions",
  "tickets",
  "enrollments",
] as const;

export async function snapshot(
  tx: Transaction | PGlite,
  tables: readonly string[] = CHAT_TABLES,
): Promise<Record<string, unknown>> {
  const parts = tables
    .map((t) => `'${t}', (select coalesce(json_agg(x order by x::text), '[]') from public.${t} x)`)
    .join(",\n");
  const r = await tx.query<{ s: Record<string, unknown> }>(
    `select json_build_object(${parts}) as s`,
  );
  return r.rows[0]?.s ?? {};
}

/** 서버 권한으로 SQL을 실행하고 역할을 되돌린다(withActor setup 안에서 쓴다) */
export async function asServer(tx: Transaction, sql: string, params: unknown[] = []) {
  await tx.exec("set local role service_role");
  if (params.length) await tx.query(sql, params);
  else await tx.exec(sql);
  await tx.exec("reset role");
}

// ---------------------------------------------------------------------------
// 서버 함수 불러오기
// ---------------------------------------------------------------------------

export const FUNCTIONS_DIR = join(SUPABASE_DIR, "functions");
export const OPEN_DIR = join(FUNCTIONS_DIR, "open-direct-chat");
export const SEND_DIR = join(FUNCTIONS_DIR, "send-message");

export type OpenResult =
  | { ok: true; room_id: string; [key: string]: unknown }
  | { ok: false; error: string; [key: string]: unknown };
export type SendResult =
  | {
      ok: true;
      message: {
        id: string;
        room_id: string;
        sender_id: string;
        kind: string;
        body: string;
        created_at: unknown;
      };
      [key: string]: unknown;
    }
  | { ok: false; error: string; [key: string]: unknown };
export type OpenDirectChat = (
  deps: { db: ChatDb },
  input: { callerId: string | null; body: unknown },
) => Promise<OpenResult>;
export type SendMessage = (
  deps: { db: ChatDb; forbiddenWords?: readonly string[] },
  input: { callerId: string | null; body: unknown },
) => Promise<SendResult>;

async function loadCore(dir: string, exportName: string): Promise<unknown> {
  const path = join(dir, "core.ts");
  let mod: Record<string, unknown>;
  try {
    mod = (await import(/* @vite-ignore */ pathToFileURL(path).href)) as Record<string, unknown>;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`서버 함수 핵심 처리(${path})를 가져오지 못했다 (이슈 #84): ${message}`, {
      cause: error,
    });
  }
  const fn = mod[exportName];
  if (typeof fn !== "function")
    throw new Error(`${path}가 ${exportName} 함수를 내보내지 않는다 (이슈 #84)`);
  return fn;
}
export const loadOpenDirectChat = async () =>
  (await loadCore(OPEN_DIR, "openDirectChat")) as OpenDirectChat;
export const loadSendMessage = async () => (await loadCore(SEND_DIR, "sendMessage")) as SendMessage;
