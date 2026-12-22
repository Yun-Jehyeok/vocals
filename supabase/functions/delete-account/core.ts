// 탈퇴 서버 함수의 핵심 처리 (이슈 #169, AUTH-07, AUTH-08, HW-14, docs/erd.md 2장 "탈퇴 처리", 팀장 결정 2026-12-22 T1~T8)
//
// Deno 진입점(index.ts)과 나눈다. 이 파일은 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
//
// - 부른 본인만 탈퇴한다. 다른 사용자 id를 받는 입력은 없다(body의 그 밖의 키는 읽지 않는다).
// - 판정 차례: unauthenticated → invalid_request → not_allowed. 실패하면 아무것도 바꾸지 않고 세션 끝내기·애플 취소를 부르지 않는다.
// - DB 변경은 서버 권한 연결의 한 트랜잭션(withdraw). 삭제 예정일은 @vocals/shared withdrawalPurgeAfter,
//   끝난 수강권 연습 영상은 practicePurgeAfter(종료 + 1년)로 계산한다.
//   DB 함수로 두지 않는다: 새 private 함수는 users·enrollments를 직접 조회하지 않는다는 기존 권한 원칙(#32·#45 인수 테스트).
// - 커밋 뒤 모든 기기 세션을 끝내고(endSessions), 애플 코드가 있고 비밀값이 있으면(apple) 토큰을 취소한다.
//   둘 다 실패해도 탈퇴는 끝난 것이다(T2). 로그에는 이유만 남기고 코드·토큰·사용자 id는 남기지 않는다(CLAUDE.md 보안).
import { practicePurgeAfter, withdrawalPurgeAfter } from "@vocals/shared";

export interface AccountSql {
  query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

/** 서버 권한(RLS를 거치지 않는) Postgres 연결. transaction(fn)은 fn이 던지면 전부 되돌린다 */
export interface AccountDb extends AccountSql {
  transaction<T>(fn: (tx: AccountSql) => Promise<T>): Promise<T>;
}

/** 애플 토큰 교환·취소(tech-stack 3.12). 진입점은 비밀값이 모두 있을 때만 만든다 */
export interface AppleRevoker {
  revoke(authorizationCode: string): Promise<void>;
}

export interface DeleteAccountDeps {
  db: AccountDb;
  /** 그 사용자의 모든 기기 로그인 세션을 끝낸다(완료 조건 11) */
  endSessions: (userId: string) => Promise<void>;
  /** 비밀값이 없으면 null(애플 취소를 건너뛴다) */
  apple: AppleRevoker | null;
  /** 탈퇴 시각. 주지 않으면 지금 */
  now?: () => Date;
}

export const DELETE_ACCOUNT_ERROR_CODES = [
  "unauthenticated",
  "invalid_request",
  "not_allowed",
] as const;
export type DeleteAccountErrorCode = (typeof DELETE_ACCOUNT_ERROR_CODES)[number];

export type DeleteAccountResult = { ok: true } | { ok: false; error: DeleteAccountErrorCode };

export interface DeleteAccountInput {
  /** 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null */
  callerId: string | null;
  /** null, {} 또는 { apple_authorization_code } */
  body: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** 로그에 남길 이유: 오류 이름과 메시지만(코드·토큰은 메시지에 넣지 않는다, _shared/apple.ts) */
function reasonOf(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return "unknown";
}

/**
 * 탈퇴 처리 한 트랜잭션 (erd 2장 "탈퇴 처리", 완료 조건 6~8·10·11). 탈퇴할 수 없으면 아무것도 바꾸지 않고 false.
 * users 행을 잠그고 status를 보므로 동시에 두 번 불려도 한 번만 처리된다(두 번째는 잠금이 풀린 뒤 withdrawn을 보고 false).
 */
async function withdraw(
  tx: AccountSql,
  userId: string,
  withdrawnAt: Date,
  purgeAfter: Date,
  practicePurge: Date,
): Promise<boolean> {
  const at = withdrawnAt.toISOString();
  const purge = purgeAfter.toISOString();

  // AUTH-07: 학생·트레이너이고 탈퇴하지 않은 본인만(운영자·이미 탈퇴·users 행 없음은 거절, T8)
  const found = await tx.query<{ role: string }>(
    `select u.role::text as role
       from public.users u
      where u.id = $1::uuid and u.status = 'active'
      for update`,
    [userId],
  );
  const role = found.rows[0]?.role;
  if (role !== "student" && role !== "trainer") return false;

  // AUTH-08: 상태와 기록(행이 없으면 만든다, identity_key 없음)
  await tx.query(`update public.users set status = 'withdrawn' where id = $1::uuid`, [userId]);
  await tx.query(
    `insert into public.user_account_records (user_id, withdrawn_at, purge_after)
     values ($1::uuid, $2::timestamptz, $3::timestamptz)
     on conflict (user_id) do update
       set withdrawn_at = excluded.withdrawn_at, purge_after = excluded.purge_after`,
    [userId, at, purge],
  );

  // AUTH-08, HW-14: 올린 영상 모두(용도 무관) — 기존 값과 탈퇴 값 중 빠른 날
  await tx.query(
    `update public.videos
        set purge_after = $2::timestamptz
      where owner_id = $1::uuid
        and (purge_after is null or purge_after > $2::timestamptz)`,
    [userId, purge],
  );

  // AUTH-07(T4): 끝나지 않은 1:1 수강권 — 학생이면 자기 것, 트레이너면 자기 학생들 것.
  // 그룹 수강권(group_class_id 있음)과 그룹 반 회차는 #169 범위 밖이라 바꾸지 않는다.
  // 단체 채팅방 참여 행은 tickets_after_write_chat 트리거가 ticket_ended로 바꾼다(CHAT-04).
  const ended = await tx.query<{ id: string }>(
    `update public.tickets t
        set status = 'ended', end_reason = 'withdrawn'
       from public.enrollments e
      where e.id = t.enrollment_id
        and t.group_class_id is null
        and t.status in ('waiting_schedule', 'active')
        and (case when $2::text = 'student' then e.student_id else e.trainer_id end) = $1::uuid
      returning t.id::text as id`,
    [userId, role],
  );
  const ticketIds = ended.rows.map((r) => r.id);
  if (ticketIds.length > 0) {
    // 아직 시작하지 않은 scheduled 회차만 취소. 지난 회차·출결·차감은 그대로
    await tx.query(
      `update public.lesson_sessions s
          set status = 'canceled'
        where s.status = 'scheduled'
          and s.group_class_id is null
          and s.starts_at > $2::timestamptz
          and exists (
            select 1 from public.session_attendees a
             where a.session_id = s.id and a.ticket_id = any ($1::uuid[])
          )`,
      [ticketIds, at],
    );
    // HW-14: 그 수강권 연습 영상 — 종료 + 1년과 기존 값 중 빠른 날(트레이너 탈퇴 값은 학생 영상에 쓰지 않는다)
    await tx.query(
      `update public.videos
          set purge_after = $2::timestamptz
        where purpose = 'practice'
          and ticket_id = any ($1::uuid[])
          and (purge_after is null or purge_after > $2::timestamptz)`,
      [ticketIds, practicePurge.toISOString()],
    );
  }

  // 완료 조건 11: 기기 토큰 모두
  await tx.query(`delete from public.push_tokens where user_id = $1::uuid`, [userId]);
  return true;
}

/** 탈퇴 (이슈 #169 완료 조건 5~11·15) */
export async function deleteAccount(
  deps: DeleteAccountDeps,
  input: DeleteAccountInput,
): Promise<DeleteAccountResult> {
  const callerId = input.callerId;
  if (typeof callerId !== "string" || !UUID.test(callerId))
    return { ok: false, error: "unauthenticated" };

  const body = input.body ?? {};
  if (!isObject(body)) return { ok: false, error: "invalid_request" };
  const code = body.apple_authorization_code;
  if (code !== undefined && (typeof code !== "string" || code.trim() === ""))
    return { ok: false, error: "invalid_request" };

  const withdrawnAt = new Date((deps.now ? deps.now() : new Date()).getTime());
  const purgeAfter = withdrawalPurgeAfter(withdrawnAt);
  const practicePurge = practicePurgeAfter(withdrawnAt, null);

  const done = await deps.db.transaction((tx) =>
    withdraw(tx, callerId, withdrawnAt, purgeAfter, practicePurge),
  );
  if (!done) return { ok: false, error: "not_allowed" };

  try {
    await deps.endSessions(callerId);
  } catch (error) {
    console.error("delete-account end sessions failed", { reason: reasonOf(error) });
  }

  if (typeof code === "string" && !deps.apple) {
    // Apple 개발자 계정 전·Expo Go: 비밀값이 없어 취소를 건너뛴다(T2)
    console.warn("delete-account apple revoke skipped", { reason: "missing_apple_secrets" });
  } else if (typeof code === "string" && deps.apple) {
    try {
      await deps.apple.revoke(code);
    } catch (error) {
      console.error("delete-account apple revoke failed", { reason: reasonOf(error) });
    }
  }

  return { ok: true };
}
