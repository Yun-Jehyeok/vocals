// 인수 테스트 #81 트레이너 링크로 학생 합류의 준비 데이터와 합류 서버 함수를 부르는 장치. QA가 쓴다. 개발은 고치지 않는다.
//
// 사람은 seed(학생 1·2, 트레이너 11 approved·12 unlisted·13 pilot·14 pending·15 rejected·16 suspended, 운영자 99)를 쓰고,
// 이번 판정에 필요한 사람만 서버(관리자)로 더한다. 새 테이블·컬럼·enum은 없다(이슈 #81 데이터 변경: 서버 함수만 추가).
//
// seed에서 쓰는 것
//   - 학생2 ↔ 파일럿 트레이너 13: source = marketplace, pilot_free = false (이미 있는 수강 관계, PLT-07)
//   - 학생1 ↔ 파일럿 트레이너 13: source = trainer_link, pilot_free = true (이미 있는 링크 수강 관계)
//   - 승인 트레이너 11(`seed-approved`): approved, is_pilot = false
//   - 14 `seed-pending`, 15 `seed-rejected`, 16 `seed-suspended`
//
// ---------------------------------------------------------------------------
// 서버 함수 계약 (이슈 #81, 팀장 결정 2026-12-11 (3), docs/erd.md 3장 "파일럿 링크 합류". 개발이 따를 것)
// ---------------------------------------------------------------------------
// Edge Function 이름: join-trainer-link (폴더 supabase/functions/join-trainer-link/). #73 check-attendance·#79 complete-signup과 같은 구조다.
//   supabase/functions/join-trainer-link/core.ts 가 다음을 내보낸다(Deno 전역·npm:·jsr: 가져오기 없이, Node(vitest)에서 import 된다):
//
//   export async function joinTrainerLink(
//     deps: { db: JoinDb },
//     input: { callerId: string | null; body: unknown },
//   ): Promise<
//     | { ok: true; result: "created" | "already_enrolled" }
//     | { ok: false; error: JoinTrainerLinkErrorCode }
//   >
//
//   interface JoinSql { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> }
//   interface JoinDb extends JoinSql {
//     transaction<T>(fn: (tx: JoinSql) => Promise<T>): Promise<T>   // fn이 던지면 전부 되돌린다
//   }
//
//   - callerId: 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null.
//   - db: 서버 권한(RLS를 거치지 않는) Postgres 연결. 진입점은 SUPABASE_DB_URL과 postgres.js(prepare: false)로 만든다(#79 index.ts와 같음).
//     테스트는 PGlite를 service_role로 넘긴다.
//   - body: { link_slug: string } 만 쓴다. 트레이너 id·source·pilot_free를 보내도 쓰지 않는다(erd 3장 "클라이언트는 … 보내지 않는다").
//   - 결과
//       { ok: true, result: "created" }           수강 관계 한 줄을 만들었다(source = trainer_link, pilot_free = true)
//       { ok: true, result: "already_enrolled" }  그 학생·트레이너의 수강 관계가 이미 있다(어느 source든). 만들지도 바꾸지도 않는다.
//                                                 동시에 두 번 불려 unique 제약에 걸린 쪽도 이것으로 끝난다(erd 3장).
//   - 오류 코드(진입점의 HTTP 상태는 개발이 정한다). 실패하면 아무 행도 생기거나 바뀌지 않는다.
//       unauthenticated   callerId 없음
//       not_student       users 행이 없음, role이 trainer·admin, status = withdrawn (AUTH-02)
//       link_unavailable  없는 link_slug, 트레이너가 approved가 아님(pending·rejected·suspended), 탈퇴한 트레이너(users.status = withdrawn).
//                         모두 같은 결과 객체(코드·메시지가 있으면 메시지도 같음)다. 트레이너가 있는지 드러내지 않는다(TRN-02, 팀장 결정 (3)).
//       not_pilot         트레이너가 approved이지만 is_pilot = false (일반 트레이너는 결제로 수강 관계가 생긴다, PAY-04)
//       invalid_request   body 모양이 틀림(객체가 아님, link_slug가 문자열이 아님·없음)
//   - 이용 제한(user_restrictions 풀리지 않은 줄)은 막지 않는다(ADM-04, PM 결정 2026-11-22).
//   - tickets(수강권)·payments·채팅 행은 만들지 않는다(PLT-03, 이슈 범위 밖).
//   - 로그(console.*)에 link_slug·요청 본문을 남기지 않는다(CLAUDE.md 보안).
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { SUPABASE_DIR, createTestDb } from "../helpers/db.ts";
import { SEED } from "../helpers/seed-ids.ts";

export { SEED };
export { committingDb, postgresJsRunner, savepointDb } from "./79-fixture.ts";

const uuid = (suffix: string) => `00000000-0000-4000-8081-0000000000${suffix}`;

/** 이번에 더하는 사람 */
export const U81 = {
  /** 활성 학생: 수강 관계·이용 제한 없음 */
  STUDENT: uuid("01"),
  /** 활성 학생: 풀리지 않은 이용 제한이 있음(ADM-04) */
  RESTRICTED: uuid("02"),
  /** 탈퇴 학생 */
  WD_STUDENT: uuid("03"),
  /** auth 사용자만 있고 users 행이 없음(가입 전) */
  NO_ROW: uuid("04"),
  /** approved·is_pilot = true 파일럿 트레이너(수강 관계 없음) */
  PILOT: uuid("11"),
  /** 두 번째 파일럿 트레이너(동시 호출 판정용) */
  PILOT2: uuid("12"),
  /** 탈퇴한 트레이너: users.status = withdrawn, 프로필은 approved·is_pilot = true로 남아 있다(가장 나쁜 경우) */
  WD_TRAINER: uuid("13"),
} as const;

/** link_slug (generate_link_slug와 같은 모양: 영문 소문자·숫자 12자) */
export const SLUG = {
  PILOT: "qa81pilot001",
  PILOT2: "qa81pilot002",
  WD_TRAINER: "qa81wdtrain1",
  /** seed */
  APPROVED_NOT_PILOT: "seed-approved",
  SEED_PILOT: "seed-pilot",
  PENDING: "seed-pending",
  REJECTED: "seed-rejected",
  SUSPENDED: "seed-suspended",
  /** 어느 트레이너에게도 없는 값 */
  MISSING: "qa81nosuch00",
} as const;

export const FIXTURE_SQL = `
insert into auth.users (id, email) values
  ('${U81.STUDENT}', 'qa81-student@example.test'),
  ('${U81.RESTRICTED}', 'qa81-restricted@example.test'),
  ('${U81.WD_STUDENT}', 'qa81-wd-student@example.test'),
  ('${U81.NO_ROW}', 'qa81-norow@example.test'),
  ('${U81.PILOT}', 'qa81-pilot@example.test'),
  ('${U81.PILOT2}', 'qa81-pilot2@example.test'),
  ('${U81.WD_TRAINER}', 'qa81-wd-trainer@example.test');

insert into public.users (id, role, nickname, status) values
  ('${U81.STUDENT}', 'student', '링크학생', 'active'),
  ('${U81.RESTRICTED}', 'student', '제한학생', 'active'),
  ('${U81.WD_STUDENT}', 'student', '탈퇴학생', 'withdrawn'),
  ('${U81.PILOT}', 'trainer', '파일럿코치', 'active'),
  ('${U81.PILOT2}', 'trainer', '파일럿코치둘', 'active'),
  ('${U81.WD_TRAINER}', 'trainer', '탈퇴코치', 'withdrawn');

insert into public.user_account_records (user_id, withdrawn_at, purge_after) values
  ('${U81.STUDENT}', null, null),
  ('${U81.RESTRICTED}', null, null),
  ('${U81.WD_STUDENT}', '2026-12-01 10:00:00+09', '2027-06-01 10:00:00+09'),
  ('${U81.PILOT}', null, null),
  ('${U81.PILOT2}', null, null),
  ('${U81.WD_TRAINER}', '2026-12-01 10:00:00+09', '2027-06-01 10:00:00+09');

insert into public.trainer_profiles (user_id, display_name, link_slug, approval_status, is_pilot, listed, approved_at) values
  ('${U81.PILOT}', '파일럿 코치', '${SLUG.PILOT}', 'approved', true, true, '2026-12-01 10:00:00+09'),
  ('${U81.PILOT2}', '파일럿 코치 둘', '${SLUG.PILOT2}', 'approved', true, false, '2026-12-01 10:00:00+09'),
  ('${U81.WD_TRAINER}', '탈퇴한 코치', '${SLUG.WD_TRAINER}', 'approved', true, true, '2026-11-01 10:00:00+09');

insert into public.trainer_business_profiles (trainer_id, business_type) values
  ('${U81.PILOT}', 'individual'),
  ('${U81.PILOT2}', 'individual'),
  ('${U81.WD_TRAINER}', 'individual');

insert into public.user_restrictions (user_id, reason, restricted_by) values
  ('${U81.RESTRICTED}', 'QA81 제한: 단체 채팅방 도배', '${SEED.admin}');
`;

/** seed DB + 이번 준비 데이터 */
export async function createBundle81Db(): Promise<PGlite> {
  const db = await createTestDb();
  try {
    await db.exec(FIXTURE_SQL);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`#81 준비 데이터 적용 실패: ${message}`, { cause: error });
  }
  return db;
}

// ---------------------------------------------------------------------------
// 서버 함수 불러오기
// ---------------------------------------------------------------------------

export const FUNCTION_DIR = join(SUPABASE_DIR, "functions", "join-trainer-link");
export const CORE_PATH = join(FUNCTION_DIR, "core.ts");

export type JoinResult =
  | { ok: true; result: "created" | "already_enrolled" }
  | { ok: false; error: string; [key: string]: unknown };
export type Sql = { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> };
export type JoinDb = Sql & { transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T> };
export type JoinTrainerLink = (
  deps: { db: JoinDb },
  input: { callerId: string | null; body: unknown },
) => Promise<JoinResult>;

/** core.ts의 joinTrainerLink. 없으면(개발 전) 분명한 오류로 실패한다 */
export async function loadJoinTrainerLink(): Promise<JoinTrainerLink> {
  let mod: Record<string, unknown>;
  try {
    const url = pathToFileURL(CORE_PATH).href;
    mod = (await import(/* @vite-ignore */ url)) as Record<string, unknown>;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `합류 서버 함수 핵심 처리(supabase/functions/join-trainer-link/core.ts)를 가져오지 못했다 (이슈 #81): ${message}`,
      { cause: error },
    );
  }
  const fn = mod.joinTrainerLink;
  if (typeof fn !== "function")
    throw new Error("core.ts가 joinTrainerLink 함수를 내보내지 않는다 (이슈 #81)");
  return fn as JoinTrainerLink;
}

/** enrollments를 뺀 모든 public 표, 그리고 enrollments 따로(바뀌었는지 비교) */
export const ALL_TABLES = [
  "users",
  "user_private_profiles",
  "user_account_records",
  "trainer_profiles",
  "trainer_business_profiles",
  "trainer_genres",
  "user_restrictions",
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
