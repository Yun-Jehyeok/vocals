// 인수 테스트 #79 파일럿 가입의 준비 데이터와 가입 서버 함수를 부르는 장치. QA가 쓴다. 개발은 고치지 않는다.
//
// 사람은 seed(학생 1·2, 트레이너 11 approved·14 pending·15 rejected·16 suspended, 운영자 99)를 쓰고,
// 이번 판정에 필요한 사람만 서버(관리자)로 더한다. 새 테이블은 없다(이슈 #79 데이터 변경: 테이블·컬럼·enum 추가 없음).
//
// ---------------------------------------------------------------------------
// 서버 함수 계약 (이슈 #79 A, 팀장 결정 7: 이름 complete-signup. 개발이 따를 것)
// ---------------------------------------------------------------------------
// Edge Function 이름: complete-signup (폴더 supabase/functions/complete-signup/). #73 check-attendance와 같은 구조다.
//   supabase/functions/complete-signup/core.ts 가 다음을 내보낸다(Deno 전역·npm:·jsr: 가져오기 없이, Node(vitest)에서 import 된다):
//
//   export async function completeSignup(
//     deps: { db: SignupDb },
//     input: { callerId: string | null; body: unknown },
//   ): Promise<{ ok: true } | { ok: false; error: CompleteSignupErrorCode }>
//
//   interface SignupSql { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> }
//   interface SignupDb extends SignupSql {
//     transaction<T>(fn: (tx: SignupSql) => Promise<T>): Promise<T>   // fn이 던지면 전부 되돌린다
//   }
//
//   - callerId: 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null.
//   - db: 서버 권한(RLS를 거치지 않는) Postgres 연결. 진입점은 SUPABASE_DB_URL과 postgres.js로 만든다(#73 index.ts와 같음).
//     테스트는 PGlite를 service_role로 넘긴다. 쓰기용 DB 함수를 두면 core가 이 연결로 `select …`해서 부른다(실행 권한은 service_role만).
//   - body (키 이름은 erd 2장 컬럼 이름)
//       { role: "student" | "trainer",
//         nickname: string,                          // 앞뒤 공백을 지워 저장(B1 normalizeNickname)
//         profile_image_url?: string | null,         // 없거나 null이면 null. 본인 폴더 공개 주소만(A8)
//         business_type?: "individual" | "sole_proprietor" | "corporation",   // 트레이너만, 필수
//         business_registration_no?: string | null } // 사업자면 필수. 하이픈 허용, 숫자 10자리로 저장(B2 normalizeBusinessInfo)
//     학생이 business_type·business_registration_no를 보내면 실패한다(A4).
//   - 쓰기(users·user_account_records, 트레이너면 trainer_profiles·trainer_business_profiles)는 db.transaction 하나 안에서 한다.
//     실패하면 { ok: false }이고 아무 행도 생기지 않는다. user_private_profiles는 만들지 않는다.
//   - 오류 코드(진입점의 HTTP 상태는 개발이 정한다)
//       unauthenticated        callerId 없음
//       already_registered     users 행이 이미 있음(active·withdrawn 모두)
//       invalid_role           role이 student·trainer가 아님(admin, 목록에 없는 값, 없음)
//       invalid_nickname       닉네임 규칙(B1) 위반, 문자열이 아님
//       invalid_business       트레이너의 사업자 정보(B2)가 빠지거나 틀림
//       invalid_profile_image  profile_image_url이 본인 폴더 공개 주소가 아님
//       invalid_request        body 모양이 틀림(객체가 아님 등), 학생이 사업자 정보를 보냄(invalid_business도 받는다)
//   - 공유 규칙(@vocals/shared): SIGNUP_ROLES, normalizeNickname, normalizeBusinessInfo (79-shared-rules.test.ts)
//   - 로그(console.*)에 닉네임·사업자등록번호·요청 본문을 남기지 않는다(D1).
//
// 프로필 사진 주소(A8, 팀장 결정 4): Supabase Storage 공개 주소
//   https://<프로젝트 ref>.supabase.co/storage/v1/object/public/profile-images/<user_id>/<파일 이름>
//   DB는 프로젝트 ref를 모르므로 이 테스트는 호스트가 `<ref>.supabase.co`(https)인 주소를 바른 주소로 쓴다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { SUPABASE_DIR, createTestDb } from "../helpers/db.ts";
import { SEED } from "../helpers/seed-ids.ts";

export { SEED };

const uuid = (suffix: string) => `00000000-0000-4000-8079-0000000000${suffix}`;

/** 이번에 더하는 사람 */
export const U79 = {
  /** 가입 중: auth 사용자만 있고 users 행이 없다(가입 함수를 부르는 사람) */
  NEW: uuid("01"),
  /** 가입 중인 다른 사람(남의 폴더 판정용) */
  NEW2: uuid("02"),
  /** 탈퇴(withdrawn) 학생 */
  WD_STUDENT: uuid("03"),
  /** 탈퇴(withdrawn) 트레이너, 프로필 pending·사업자 정보 individual */
  WD_TRAINER: uuid("04"),
} as const;

/** 테스트용 프로젝트 주소(실제 ref가 아니다) */
export const PROJECT_URL = "https://qa79testref.supabase.co";
export const BUCKET = "profile-images";
export const publicUrl = (path: string, base = PROJECT_URL) =>
  `${base}/storage/v1/object/public/${BUCKET}/${path}`;
/** 본인 폴더의 사진 주소 */
export const photoUrl = (userId: string, file = "0b6e3f0a-79aa-4c1e-9d1a-000000000079.jpg") =>
  publicUrl(`${userId}/${file}`);

export const FIXTURE_SQL = `
insert into auth.users (id, email) values
  ('${U79.NEW}', 'qa79-new@example.test'),
  ('${U79.NEW2}', 'qa79-new2@example.test'),
  ('${U79.WD_STUDENT}', 'qa79-wd-student@example.test'),
  ('${U79.WD_TRAINER}', 'qa79-wd-trainer@example.test');

insert into public.users (id, role, nickname, status) values
  ('${U79.WD_STUDENT}', 'student', '탈퇴학생', 'withdrawn'),
  ('${U79.WD_TRAINER}', 'trainer', '탈퇴트레이너', 'withdrawn');

insert into public.user_account_records (user_id, withdrawn_at, purge_after) values
  ('${U79.WD_STUDENT}', '2026-12-01 10:00:00+09', '2027-06-01 10:00:00+09'),
  ('${U79.WD_TRAINER}', '2026-12-01 10:00:00+09', '2027-06-01 10:00:00+09');

insert into public.trainer_profiles (user_id, display_name, approval_status) values
  ('${U79.WD_TRAINER}', '탈퇴한 트레이너', 'pending');

insert into public.trainer_business_profiles (trainer_id, business_type) values
  ('${U79.WD_TRAINER}', 'individual');
`;

/** seed DB + 이번 준비 데이터 */
export async function createBundle79Db(): Promise<PGlite> {
  const db = await createTestDb();
  try {
    await db.exec(FIXTURE_SQL);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`#79 준비 데이터 적용 실패: ${message}`, { cause: error });
  }
  return db;
}

// ---------------------------------------------------------------------------
// 서버 함수 불러오기·연결
// ---------------------------------------------------------------------------

export const FUNCTION_DIR = join(SUPABASE_DIR, "functions", "complete-signup");
export const CORE_PATH = join(FUNCTION_DIR, "core.ts");

export type SignupResult = { ok: true } | { ok: false; error: string };
export type Sql = { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }> };
export type SignupDb = Sql & { transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T> };
export type CompleteSignup = (
  deps: { db: SignupDb },
  input: { callerId: string | null; body: unknown },
) => Promise<SignupResult>;

/** core.ts의 completeSignup. 없으면(개발 전) 분명한 오류로 실패한다 */
export async function loadCompleteSignup(): Promise<CompleteSignup> {
  let mod: Record<string, unknown>;
  try {
    const url = pathToFileURL(CORE_PATH).href;
    mod = (await import(/* @vite-ignore */ url)) as Record<string, unknown>;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `가입 서버 함수 핵심 처리(supabase/functions/complete-signup/core.ts)를 가져오지 못했다 (이슈 #79 A): ${message}`,
      { cause: error },
    );
  }
  const fn = mod.completeSignup;
  if (typeof fn !== "function")
    throw new Error("core.ts가 completeSignup 함수를 내보내지 않는다 (이슈 #79 A)");
  return fn as CompleteSignup;
}

let savepointSeq = 0;
/**
 * 바깥 트랜잭션(tx) 안에서 서버 함수에 줄 db. transaction(fn)은 savepoint로 흉내 낸다(#73과 같다).
 * runner를 주면 query를 그것으로 실행한다(postgres.js 직렬화 흉내).
 */
export function savepointDb(
  tx: Transaction,
  runner?: (text: string, params: unknown[]) => Promise<unknown[]>,
): SignupDb {
  const sql: Sql = {
    query: async <R>(text: string, params: unknown[] = []) => {
      if (runner) return { rows: (await runner(text, params)) as R[] };
      const r = await tx.query<R>(text, params);
      return { rows: r.rows };
    },
  };
  return {
    ...sql,
    transaction: async <T>(fn: (inner: Sql) => Promise<T>) => {
      const name = `qa79_sp_${++savepointSeq}`;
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

/** 커밋하는 db(동시 호출 판정용). 트랜잭션마다 service_role로 실행한다(#73과 같다) */
export function committingDb(db: PGlite): SignupDb {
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

// ---------------------------------------------------------------------------
// postgres.js 직렬화 흉내 (실제 드라이버 함정, #73 판정에서 본 jsonb 이중 인코딩)
// ---------------------------------------------------------------------------
// 진입점은 postgres.js `sql.unsafe(text, params)`로 core의 SQL을 보낸다. postgres.js는 서버가 알려 준 파라미터 타입으로
// 값을 직렬화한다:
//   - json·jsonb 파라미터: 값이 무엇이든 JSON.stringify(값). 이미 JSON 문자열로 만든 값을 넘기면 문자열 하나로 두 번 인코딩된다.
//   - undefined 파라미터: 오류(UNDEFINED_VALUE)
//   - 배열이 아닌 객체를 json이 아닌 파라미터에 넘기면 글자("[object Object]")가 된다.
// PGlite는 이렇게 하지 않아 이 함정을 가린다. 그래서 같은 직렬화를 한 뒤 PGlite로 실행하는 runner를 둔다.
// 파라미터 타입은 같은 트랜잭션 안에서 PREPARE → pg_prepared_statements로 서버에게 묻는다.
let prepareSeq = 0;
export function postgresJsRunner(tx: Transaction) {
  return async (text: string, params: unknown[]): Promise<unknown[]> => {
    let types: string[] = [];
    if (params.length > 0) {
      const name = `qa79_desc_${++prepareSeq}`;
      await tx.exec(`savepoint ${name}`);
      try {
        await tx.exec(`prepare ${name} as ${text}`);
        const r = await tx.query<{ t: string[] }>(
          `select parameter_types::text[] as t from pg_prepared_statements where name = $1`,
          [name],
        );
        types = r.rows[0]?.t ?? [];
        await tx.exec(`deallocate ${name}`);
        await tx.exec(`release savepoint ${name}`);
      } catch {
        // 서버가 문장을 받지 못하면 그대로 실행해 실제 오류를 낸다
        await tx.exec(`rollback to savepoint ${name}`);
        await tx.exec(`release savepoint ${name}`);
      }
    }
    const serialized = params.map((value, i) => {
      const type = types[i] ?? "unknown";
      if (value === undefined)
        throw new Error(`postgres.js: UNDEFINED_VALUE — $${i + 1}에 undefined를 넘겼다`);
      if (value === null) return null;
      if (type === "json" || type === "jsonb") return JSON.stringify(value);
      if (value instanceof Date) return value.toISOString();
      if (Array.isArray(value)) return type.endsWith("[]") ? value : String(value);
      if (typeof value === "object") return String(value);
      return value;
    });
    const r = await tx.query(text, serialized);
    return r.rows;
  };
}

/** 가입 판정에 쓰는 표 전체 모습(바뀌었는지 비교) */
export async function snapshot(tx: Transaction | PGlite): Promise<unknown> {
  const r = await tx.query<{ s: unknown }>(`
    select json_build_object(
      'users', (select coalesce(json_agg(t order by t.id), '[]') from public.users t),
      'user_account_records', (select coalesce(json_agg(t order by t.user_id), '[]') from public.user_account_records t),
      'user_private_profiles', (select coalesce(json_agg(t order by t.user_id), '[]') from public.user_private_profiles t),
      'trainer_profiles', (select coalesce(json_agg(t order by t.user_id), '[]') from public.trainer_profiles t),
      'trainer_business_profiles', (select coalesce(json_agg(t order by t.trainer_id), '[]') from public.trainer_business_profiles t),
      'trainer_genres', (select coalesce(json_agg(t order by t.id), '[]') from public.trainer_genres t)
    ) as s`);
  return r.rows[0]?.s;
}

export type Setup = (tx: Transaction) => Promise<void>;
