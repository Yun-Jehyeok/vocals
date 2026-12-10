// 인수 테스트 #73 출결 체크의 준비 데이터와 서버 함수를 부르는 장치. QA가 쓴다. 개발은 고치지 않는다.
//
// 사람·수강권·회차·영상은 #32·#35 준비 데이터(createBundle4Db)를 그대로 쓰고, 이번 판정에 필요한 행만 서버(service_role)로 더한다.
// 새 테이블은 없다(이슈 #73 데이터 변경: 테이블·컬럼·enum 변경 없음). 그래서 준비 데이터는 개발 전에도 들어간다.
//
// 지금 시각(NOW) = 2026-12-10(목) 12:00 KST. 서버 함수에 now로 넘긴다(아래 "서버 함수 계약").
//   지난 회차: LS.A2(12/01, 학생A none, TK.A 3회 남음), LS.R1A(12/05 그룹, 학생G·학생H none), LS.AS(12/07 일회권, 학생A none),
//             LS.MK(12/09 보강, 이번에 학생A none 행을 더함), LS.B1(T2 회차, 학생B none)
//   시작 전: LS.R1B(12/12 그룹, 이번에 학생G none 행을 더함)
//
// ---------------------------------------------------------------------------
// 서버 함수 계약 (이슈 #73 A. 개발이 따를 것. 이름은 문서에 없어 [질문]으로 확인을 받는다)
// ---------------------------------------------------------------------------
// Edge Function 이름: check-attendance (폴더 supabase/functions/check-attendance/)
// 로컬에서 시험할 수 있게 Deno 진입점(index.ts)과 핵심 처리를 나눈다.
//   supabase/functions/check-attendance/core.ts 가 다음을 내보낸다(Deno 전역·npm:·jsr: 가져오기 없이, Node(vitest)에서 import 된다):
//
//   export async function checkAttendance(
//     deps: { db: AttendanceDb },
//     input: { callerId: string | null; body: unknown; now: Date },
//   ): Promise<{ ok: true } | { ok: false; error: CheckAttendanceErrorCode }>
//
//   interface AttendanceSql { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> }
//   interface AttendanceDb extends AttendanceSql {
//     transaction<T>(fn: (tx: AttendanceSql) => Promise<T>): Promise<T>   // fn이 던지면 전부 되돌린다
//   }
//
//   - callerId: 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null.
//   - db: 서버 권한(RLS를 거치지 않는) Postgres 연결. 진입점은 Supabase가 주는 환경 변수(SUPABASE_DB_URL 등)로 만든다.
//     테스트는 PGlite를 service_role로 넘긴다. DB 함수(RPC)를 두면 core가 이 연결로 `select …`해서 부른다.
//   - now: 기록 시각. checked_at, 시작 판정(starts_at ≤ now), purge_after 계산의 기준이다. 진입점은 new Date()를 넘긴다.
//   - body: { session_id: uuid, records: [{ student_id: uuid, attendance: "present" | "absent" | "makeup" }] }
//     (한 회차의 여러 학생을 한 번에. 키 이름은 erd 4장 컬럼 이름)
//   - 쓰기(참여 행·수강권·알림·영상 purge_after)는 db.transaction 하나 안에서 한다. 실패하면 { ok: false }이고 아무것도 바뀌지 않는다.
//   - 오류 코드(진입점의 HTTP 상태는 개발이 정한다)
//       unauthenticated        callerId 없음
//       forbidden | not_found   그 회차의 트레이너가 아님(다른 트레이너·학생·운영자·탈퇴한 트레이너), 없는 회차
//       not_recordable         시작 전(starts_at > now) 회차, canceled 회차
//       already_recorded       참여 행이 none이 아님(출석·결석·보강·사전 취소)
//       no_remaining_sessions  참여 행의 수강권 remaining_sessions가 0
//       invalid_attendance     회차 종류에 맞지 않는 값(일반·일회권에 makeup, 보강에 present), none·pre_canceled
//       invalid_request        body 모양이 틀림, 빈 records, 같은 학생 두 번, 그 회차 참여 행이 없는 학생
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { SUPABASE_DIR } from "../helpers/db.ts";
import { HW, LS, SUB, TK, U, V, createBundle4Db } from "./35-fixture.ts";

export { HW, LS, SUB, TK, U, V };

const uuid = (suffix: string) => `00000000-0000-4000-8073-0000000000${suffix}`;

/** 지금 시각: 2026-12-10(목) 12:00 KST */
export const NOW = new Date("2026-12-10T12:00:00+09:00");
/** NOW의 1년 뒤 같은 날짜·시각(Asia/Seoul) — 횟수 소진 때 연습 영상 purge_after (HW-14) */
export const NOW_PLUS_1Y = "2027-12-10T12:00:00+09:00";

/** 이번에 더하는 사람 */
export const U73 = {
  /** 학생 S6: T1의 1:1 정기 6회 100,000원 수강권 하나뿐(A3) */
  S6: uuid("01"),
  /** 학생 SP: T1과 파일럿 무료 수강 관계, 0원 2회 수강권 하나뿐(A3) */
  SP: uuid("02"),
} as const;

/** 이번에 더하는 수강권 */
export const TK73 = {
  /** S6 1:1 정기 6회 100,000원, 6회 남음 */
  SIX: uuid("11"),
  /** SP 파일럿 무료 1:1 정기 2회 0원, 2회 남음 */
  PILOT: uuid("12"),
  /** 학생A 1:1 정기 4회, ended(refunded), 0회 남음 — 남은 횟수 0 */
  A_ZERO: uuid("13"),
} as const;

/** 이번에 더하는 회차 */
export const LS73 = {
  /** S6 회차 6개(11/02~11/07) */
  SIX: [uuid("21"), uuid("22"), uuid("23"), uuid("24"), uuid("25"), uuid("26")] as const,
  /** SP 회차 2개(11/09, 11/10) */
  PILOT: [uuid("27"), uuid("28")] as const,
  /** 학생A 1:1 정기, 11/26 지남, canceled인데 참여 행이 none(취소 회차 판정만 보려고) */
  CANCELED: uuid("29"),
  /** R1 그룹 회차 11/28 지남. 학생G none, 학생H pre_canceled(student) */
  R1C: uuid("2a"),
  /** 학생A의 TK73.A_ZERO 회차 11/30 지남, none */
  ZERO: uuid("2b"),
} as const;

/** 이번에 더하는 영상 (TK.AS 연습 영상: 일회권을 소진하면 purge_after가 정해진다) */
export const V73 = {
  /** 학생A 연습(TK.AS), purge_after가 NOW+1년보다 이르다(탈퇴 값) → 그대로 */
  AS_EARLY: uuid("31"),
  /** 학생A 연습(TK.AS), purge_after가 NOW+1년보다 늦다 → NOW+1년으로 */
  AS_LATE: uuid("32"),
} as const;
export const AS_EARLY_PURGE = "2027-03-01T00:00:00+09:00";
export const AS_LATE_PURGE = "2029-01-01T00:00:00+09:00";

/** 이번에 더하는 참여 행 */
export const SA73 = {
  /** LS.MK(보강, 12/09) 학생A none, TK.A */
  MK_A: uuid("41"),
  /** LS.R1B(12/12, 시작 전) 학생G none */
  R1B_G: uuid("42"),
  CANCELED_A: uuid("43"),
  R1C_G: uuid("44"),
  R1C_H: uuid("45"),
  ZERO_A: uuid("46"),
  SIX: [uuid("51"), uuid("52"), uuid("53"), uuid("54"), uuid("55"), uuid("56")] as const,
  PILOT: [uuid("57"), uuid("58")] as const,
} as const;

const P73 = { SIX: uuid("61"), PILOT: uuid("62") } as const;
const E73 = { S6: uuid("71"), SP: uuid("72") } as const;
const PAY73 = { SIX: uuid("81") } as const;
const FS73 = { SIX: uuid("91"), PILOT: uuid("92"), ZERO: uuid("93") } as const;

/** #32 fixture의 학생A 수강 관계·상품·고정 일정 id(32-fixture.ts의 E.A, P.T1_PRIVATE, FS.A와 같다) */
const E_A = "00000000-0000-4000-8032-0000000000b1";
const P_T1_PRIVATE = "00000000-0000-4000-8032-0000000000a1";
const FS_A = "00000000-0000-4000-8032-0000000000f1";

const sixSessions = LS73.SIX.map(
  (id, i) =>
    `('${id}', '${U.T1}', null, '${FS73.SIX}', 'regular', 'offline', '2026-11-0${i + 2} 18:00:00+09', '2026-11-0${i + 2} 18:50:00+09', 'scheduled')`,
).join(",\n  ");
const sixAttendees = SA73.SIX.map(
  (id, i) =>
    `('${id}', '${LS73.SIX[i]}', '${TK73.SIX}', '${U73.S6}', 'none', null, false, null, null)`,
).join(",\n  ");

export const FIXTURE_SQL = `
insert into auth.users (id, email) values
  ('${U73.S6}', 'b73.s6@example.test'),
  ('${U73.SP}', 'b73.sp@example.test');

insert into public.users (id, role, nickname) values
  ('${U73.S6}', 'student', '묶음73학생6'),
  ('${U73.SP}', 'student', '묶음73학생P');

insert into public.user_private_profiles (user_id, legal_name, birth_date, phone) values
  ('${U73.S6}', '가짜칠삼학생육', '2000-07-03', '01007300006'),
  ('${U73.SP}', '가짜칠삼학생피', '2000-07-04', '01007300007');

insert into public.lesson_products
  (id, trainer_id, lesson_type, ticket_type, session_count, price, duration_min, active) values
  ('${P73.SIX}', '${U.T1}', 'private', 'regular', 6, 100000, 50, true),
  ('${P73.PILOT}', '${U.T1}', 'private', 'regular', 2, 60000, 50, true);

insert into public.enrollments (id, student_id, trainer_id, source, pilot_free) values
  ('${E73.S6}', '${U73.S6}', '${U.T1}', 'trainer_link', false),
  ('${E73.SP}', '${U73.SP}', '${U.T1}', 'trainer_link', true);

insert into public.payments
  (id, student_id, product_id, amount, method, pg_transaction_id, status, paid_at) values
  ('${PAY73.SIX}', '${U73.S6}', '${P73.SIX}', 100000, 'card', 'b73-pg-six', 'paid', '2026-11-01 10:00:00+09');

insert into public.tickets
  (id, enrollment_id, product_id, payment_id, lesson_type, ticket_type, total_sessions,
   remaining_sessions, price_paid, fee_rate, valid_until, group_class_id, status, end_reason) values
  ('${TK73.SIX}', '${E73.S6}', '${P73.SIX}', '${PAY73.SIX}', 'private', 'regular', 6, 6, 100000, 0.08, '2027-11-01', null, 'active', null),
  ('${TK73.PILOT}', '${E73.SP}', '${P73.PILOT}', null, 'private', 'regular', 2, 2, 0, null, '2027-11-01', null, 'active', null),
  ('${TK73.A_ZERO}', '${E_A}', '${P_T1_PRIVATE}', null, 'private', 'regular', 4, 0, 200000, 0.08, '2027-10-01', null, 'ended', 'refunded');

insert into public.fixed_schedules (id, ticket_id, group_class_id, effective_from, effective_to) values
  ('${FS73.SIX}', '${TK73.SIX}', null, '2026-11-01', null),
  ('${FS73.PILOT}', '${TK73.PILOT}', null, '2026-11-01', null),
  ('${FS73.ZERO}', '${TK73.A_ZERO}', null, '2026-11-01', null);

insert into public.lesson_sessions
  (id, trainer_id, group_class_id, fixed_schedule_id, kind, mode, starts_at, ends_at, status) values
  ${sixSessions},
  ('${LS73.PILOT[0]}', '${U.T1}', null, '${FS73.PILOT}', 'regular', 'offline', '2026-11-09 18:00:00+09', '2026-11-09 18:50:00+09', 'scheduled'),
  ('${LS73.PILOT[1]}', '${U.T1}', null, '${FS73.PILOT}', 'regular', 'offline', '2026-11-10 18:00:00+09', '2026-11-10 18:50:00+09', 'scheduled'),
  ('${LS73.CANCELED}', '${U.T1}', null, '${FS_A}', 'regular', 'offline', '2026-11-26 19:00:00+09', '2026-11-26 19:50:00+09', 'canceled'),
  ('${LS73.R1C}', '${U.T1}', '00000000-0000-4000-8032-0000000000e1', '00000000-0000-4000-8032-0000000000f3', 'regular', 'offline', '2026-11-28 10:00:00+09', '2026-11-28 11:00:00+09', 'scheduled'),
  ('${LS73.ZERO}', '${U.T1}', null, '${FS73.ZERO}', 'regular', 'offline', '2026-11-30 19:00:00+09', '2026-11-30 19:50:00+09', 'scheduled');

insert into public.session_attendees
  (id, session_id, ticket_id, student_id, attendance, canceled_by, deducted, session_amount, checked_at) values
  ('${SA73.MK_A}', '${LS.MK}', '${TK.A}', '${U.SA}', 'none', null, false, null, null),
  ('${SA73.R1B_G}', '${LS.R1B}', '${TK.G}', '${U.SG}', 'none', null, false, null, null),
  ('${SA73.CANCELED_A}', '${LS73.CANCELED}', '${TK.A}', '${U.SA}', 'none', null, false, null, null),
  ('${SA73.R1C_G}', '${LS73.R1C}', '${TK.G}', '${U.SG}', 'none', null, false, null, null),
  ('${SA73.R1C_H}', '${LS73.R1C}', '${TK.H}', '${U.SH}', 'pre_canceled', 'student', false, null, '2026-11-27 09:00:00+09'),
  ('${SA73.ZERO_A}', '${LS73.ZERO}', '${TK73.A_ZERO}', '${U.SA}', 'none', null, false, null, null),
  ('${SA73.PILOT[0]}', '${LS73.PILOT[0]}', '${TK73.PILOT}', '${U73.SP}', 'none', null, false, null, null),
  ('${SA73.PILOT[1]}', '${LS73.PILOT[1]}', '${TK73.PILOT}', '${U73.SP}', 'none', null, false, null, null),
  ${sixAttendees};

insert into public.videos
  (id, owner_id, purpose, storage_key, duration_sec, upload_status, hidden_in_library, ticket_id,
   purge_after, purge_notified_at) values
  ('${V73.AS_EARLY}', '${U.SA}', 'practice', 'b73-as-early', 60, 'ready', false, '${TK.AS}', '${AS_EARLY_PURGE}', null),
  ('${V73.AS_LATE}', '${U.SA}', 'practice', 'b73-as-late', 60, 'ready', false, '${TK.AS}', '${AS_LATE_PURGE}', null);
`;

/**
 * #32·#35 준비 데이터가 들어간 테스트 DB에 #73 준비 데이터를 서버(service_role)로 넣는다(커밋).
 */
export async function createBundle73Db(): Promise<PGlite> {
  const db = await createBundle4Db();
  try {
    await db.transaction(async (tx) => {
      await tx.exec("set local role service_role");
      await tx.exec(FIXTURE_SQL);
    });
  } catch (error) {
    await db.close();
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`#73 준비 데이터를 서버(service_role)로 넣지 못했다: ${message}`, {
      cause: error,
    });
  }
  return db;
}

// ---------------------------------------------------------------------------
// 서버 함수 부르기
// ---------------------------------------------------------------------------

export const FUNCTION_DIR = join(SUPABASE_DIR, "functions", "check-attendance");
export const CORE_PATH = join(FUNCTION_DIR, "core.ts");

export type CheckResult = { ok: true } | { ok: false; error: string };
type Sql = { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> };
type AttendanceDb = Sql & { transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T> };
type CheckAttendance = (
  deps: { db: AttendanceDb },
  input: { callerId: string | null; body: unknown; now: Date },
) => Promise<CheckResult>;

/** core.ts의 checkAttendance. 없으면(개발 전) 분명한 오류로 실패한다 */
export async function loadCheckAttendance(): Promise<CheckAttendance> {
  let mod: Record<string, unknown>;
  try {
    const url = pathToFileURL(CORE_PATH).href;
    mod = (await import(/* @vite-ignore */ url)) as Record<string, unknown>;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `서버 함수 핵심 처리(supabase/functions/check-attendance/core.ts)를 가져오지 못했다 (이슈 #73 A): ${message}`,
      { cause: error },
    );
  }
  const fn = mod.checkAttendance;
  if (typeof fn !== "function")
    throw new Error("core.ts가 checkAttendance 함수를 내보내지 않는다 (이슈 #73 A)");
  return fn as CheckAttendance;
}

let savepointSeq = 0;
/**
 * 바깥 트랜잭션(tx) 안에서 서버 함수에 줄 db를 만든다. transaction(fn)은 savepoint로 흉내 낸다:
 * fn이 던지면 그 안의 쓰기만 되돌린다(실제 트랜잭션과 같다). 테스트가 끝나면 바깥 트랜잭션을 되돌린다.
 */
export function savepointDb(tx: Transaction): AttendanceDb {
  const sql: Sql = {
    query: async <R>(text: string, params: unknown[] = []) => {
      const r = await tx.query<R>(text, params);
      return { rows: r.rows };
    },
  };
  return {
    ...sql,
    transaction: async <T>(fn: (inner: Sql) => Promise<T>) => {
      const name = `qa73_sp_${++savepointSeq}`;
      await tx.exec(`savepoint ${name}`);
      try {
        const result = await fn(sql);
        await tx.exec(`release savepoint ${name}`);
        return result;
      } catch (error) {
        await tx.exec(`rollback to savepoint ${name}`);
        await tx.exec(`release savepoint ${name}`);
        throw error;
      }
    },
  };
}

/** 커밋하는 db(동시 호출 판정용). 트랜잭션마다 service_role로 실행한다 */
export function committingDb(db: PGlite): AttendanceDb {
  const run = async <R>(t: Transaction, text: string, params: unknown[]) => {
    const r = await t.query<R>(text, params);
    return { rows: r.rows };
  };
  return {
    query: <R>(text: string, params: unknown[] = []) =>
      db.transaction(async (t) => {
        await t.exec("set local role service_role");
        return run<R>(t, text, params);
      }),
    transaction: <T>(fn: (inner: Sql) => Promise<T>) =>
      db.transaction(async (t) => {
        await t.exec("set local role service_role");
        return fn({ query: <R>(text: string, params: unknown[] = []) => run<R>(t, text, params) });
      }),
  };
}

/** 판정에 쓰는 표 전체 모습(바뀌었는지 비교) */
export async function snapshot(tx: Transaction | PGlite): Promise<unknown> {
  const r = await tx.query<{ s: unknown }>(`
    select json_build_object(
      'session_attendees', (select coalesce(json_agg(t order by t.id), '[]') from public.session_attendees t),
      'tickets', (select coalesce(json_agg(t order by t.id), '[]') from public.tickets t),
      'notifications', (select coalesce(json_agg(t order by t.id), '[]') from public.notifications t),
      'videos', (select coalesce(json_agg(t order by t.id), '[]') from public.videos t),
      'lesson_sessions', (select coalesce(json_agg(t order by t.id), '[]') from public.lesson_sessions t)
    ) as s`);
  return r.rows[0]?.s;
}

// ---------------------------------------------------------------------------
// 준비 작업 (관리자로 시작한다)
// ---------------------------------------------------------------------------

export type Setup = (tx: Transaction) => Promise<void>;

async function asServer(tx: Transaction, fn: () => Promise<unknown>): Promise<void> {
  await tx.exec("set local role service_role");
  await fn();
  await tx.exec("reset role");
}

/** 운영자가 T1을 정지한 상태 (ADM-02) */
export const suspendT1: Setup = (tx) =>
  asServer(tx, () =>
    tx.query(
      `update public.trainer_profiles set approval_status = 'suspended' where user_id = $1`,
      [U.T1],
    ),
  );

/** 서버가 T1을 탈퇴 처리한 상태 (AUTH-07) */
export const withdrawT1: Setup = (tx) =>
  asServer(tx, () =>
    tx.query(`update public.users set status = 'withdrawn' where id = $1`, [U.T1]),
  );
