// 1:1 대화 열기 서버 함수의 핵심 처리 (이슈 #84, 팀장 결정 2026-12-11 #84 (3)(4)(6), docs/erd.md 7장 "채팅 서버 쪽 동작",
// DM-01, DM-02, DM-03, DM-05, DM-06, CHAT-07, ADM-04, AUTH-09)
//
// Deno 진입점(index.ts)과 나눈다. 이 파일은 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
//
// - 입력은 상대 사용자 id(user_id)뿐이다.
// - 두 사람의 1:1 대화(type = direct, 두 사람 모두 참여 행)가 이미 있으면 그 방 id를 돌려준다. 사이·차단·이용 제한을 다시 보지 않는다.
// - 없으면 여는 사람(활성 학생·트레이너, 이용 제한 중이 아님), 상대(자기 자신 아님·활성), 차단(어느 쪽도 아님),
//   사이(@vocals/shared canOpenDirectChat)를 모두 만족할 때만 방과 두 참여 행을 한 트랜잭션으로 만든다.
// - "열 수 없음"은 모두 같은 결과(not_allowed)로 끝내 차단 여부·상대가 있는지를 드러내지 않는다.
// - 동시에 두 번 불려도 방이 하나만 생기게 두 사람 쌍마다 트랜잭션 잠금을 잡고 그 안에서 찾고 만든다
//   (참여 행 트리거 chat_members_before_write와 같은 잠금 키).
// - notifications 행을 만들지 않는다(결정 (6)). 로그를 남기지 않는다(사용자 id를 다루지 않게, CLAUDE.md 보안).
import { canOpenDirectChat } from "@vocals/shared";
import type { ChatTrainerApprovalStatus, ChatUserRole } from "@vocals/shared";

export interface ChatSql {
  query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

/** 서버 권한(RLS를 거치지 않는) Postgres 연결. transaction(fn)은 fn이 던지면 전부 되돌린다 */
export interface ChatDb extends ChatSql {
  transaction<T>(fn: (tx: ChatSql) => Promise<T>): Promise<T>;
}

export const OPEN_DIRECT_CHAT_ERROR_CODES = [
  "unauthenticated",
  "invalid_request",
  "restricted",
  "not_allowed",
] as const;
export type OpenDirectChatErrorCode = (typeof OPEN_DIRECT_CHAT_ERROR_CODES)[number];

export type OpenDirectChatResult =
  { ok: true; room_id: string } | { ok: false; error: OpenDirectChatErrorCode };

export interface OpenDirectChatInput {
  /** 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null */
  callerId: string | null;
  /** { user_id } (상대 사용자 id). 다른 키는 쓰지 않는다 */
  body: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const CHAT_ROLES: readonly string[] = ["student", "trainer", "admin"];
const APPROVAL: readonly string[] = ["pending", "approved", "rejected", "suspended"];

class Rejected extends Error {
  constructor(readonly code: OpenDirectChatErrorCode) {
    super(code);
  }
}

type UserRow = { role: string; status: string; approval_status: string | null };

async function userOf(tx: ChatSql, id: string): Promise<UserRow | null> {
  const r = await tx.query<UserRow>(
    `select u.role::text as role, u.status::text as status, tp.approval_status::text as approval_status
       from public.users u
       left join public.trainer_profiles tp on tp.user_id = u.id
      where u.id = $1::uuid`,
    [id],
  );
  return r.rows[0] ?? null;
}

async function exists(tx: ChatSql, sql: string, params: unknown[]): Promise<boolean> {
  const r = await tx.query<{ found: boolean }>(`select exists (${sql}) as found`, params);
  return r.rows[0]?.found === true;
}

async function open(tx: ChatSql, callerId: string, targetId: string): Promise<string> {
  // 두 사람 쌍 잠금(동시에 두 번 불려도 방은 하나). 참여 행 트리거와 같은 키라 그 트리거와도 엇갈리지 않는다
  await tx.query(
    `select pg_catalog.pg_advisory_xact_lock(
       pg_catalog.hashtextextended(
         'chat_members:direct:' || least($1::uuid, $2::uuid)::text || ':' || greatest($1::uuid, $2::uuid)::text,
         0
       )
     )`,
    [callerId, targetId],
  );

  // 여는 사람: 활성 학생·트레이너(탈퇴·users 행 없음·운영자는 열지 않는다, erd 7장 AUTH-08)
  const me = await userOf(tx, callerId);
  if (!me || me.status !== "active" || (me.role !== "student" && me.role !== "trainer"))
    throw new Rejected("not_allowed");

  if (callerId === targetId) throw new Rejected("not_allowed");

  // 이미 있는 1:1 대화(이미 들어간 방 읽기): 사이·차단·이용 제한을 다시 보지 않는다(결정 (4))
  const existing = await tx.query<{ id: string }>(
    `select r.id::text as id
       from public.chat_rooms r
      where r.type = 'direct'
        and exists (select 1 from public.chat_members a where a.room_id = r.id and a.user_id = $1::uuid)
        and exists (select 1 from public.chat_members b where b.room_id = r.id and b.user_id = $2::uuid)
      order by r.created_at, r.id
      limit 1`,
    [callerId, targetId],
  );
  if (existing.rows[0]) return existing.rows[0].id;

  // ADM-04: 이용 제한 중이면 새 대화를 열지 못한다
  if (
    await exists(
      tx,
      `select 1 from public.user_restrictions x where x.user_id = $1::uuid and x.lifted_at is null`,
      [callerId],
    )
  )
    throw new Rejected("restricted");

  // 상대: 있고 탈퇴하지 않았다
  const target = await userOf(tx, targetId);
  if (!target || target.status !== "active") throw new Rejected("not_allowed");

  // CHAT-07, DM-05: 어느 쪽이든 차단했으면 열지 않는다
  if (
    await exists(
      tx,
      `select 1 from public.blocks b
        where (b.blocker_id = $1::uuid and b.blocked_id = $2::uuid)
           or (b.blocker_id = $2::uuid and b.blocked_id = $1::uuid)`,
      [callerId, targetId],
    )
  )
    throw new Rejected("not_allowed");

  if (!CHAT_ROLES.includes(me.role) || !CHAT_ROLES.includes(target.role))
    throw new Rejected("not_allowed");

  // 사이 판정에 필요한 사실. 학생·트레이너 쌍일 때만 수강 관계·수강권을 본다
  const studentId = me.role === "student" ? callerId : target.role === "student" ? targetId : null;
  const trainerId = me.role === "trainer" ? callerId : target.role === "trainer" ? targetId : null;
  const pair = studentId !== null && trainerId !== null && studentId !== trainerId;

  const hasEnrollment =
    pair &&
    (await exists(
      tx,
      `select 1 from public.enrollments e where e.student_id = $1::uuid and e.trainer_id = $2::uuid`,
      [studentId, trainerId],
    ));
  const hasOpenTicket =
    pair &&
    (await exists(
      tx,
      `select 1 from public.tickets t
         join public.enrollments e on e.id = t.enrollment_id
        where e.student_id = $1::uuid and e.trainer_id = $2::uuid
          and t.status in ('waiting_schedule', 'active')`,
      [studentId, trainerId],
    ));
  const sharesGroupRoom = await exists(
    tx,
    `select 1 from public.chat_rooms r
      where r.type = 'group'
        and exists (select 1 from public.chat_members a
                     where a.room_id = r.id and a.user_id = $1::uuid and a.left_at is null)
        and exists (select 1 from public.chat_members b
                     where b.room_id = r.id and b.user_id = $2::uuid and b.left_at is null)`,
    [callerId, targetId],
  );

  const allowed = canOpenDirectChat({
    openerRole: me.role as ChatUserRole,
    targetRole: target.role as ChatUserRole,
    targetApprovalStatus:
      target.role === "trainer" &&
      target.approval_status &&
      APPROVAL.includes(target.approval_status)
        ? (target.approval_status as ChatTrainerApprovalStatus)
        : null,
    hasEnrollment,
    hasOpenTicket,
    sharesGroupRoom,
  });
  if (!allowed) throw new Rejected("not_allowed");

  const room = await tx.query<{ id: string }>(
    `insert into public.chat_rooms (type, trainer_id) values ('direct', null) returning id::text as id`,
  );
  const roomId = room.rows[0]?.id;
  if (!roomId) throw new Error("chat room insert returned no row");
  await tx.query(
    `insert into public.chat_members (room_id, user_id, member_role)
     values ($1::uuid, $2::uuid, 'member'), ($1::uuid, $3::uuid, 'member')`,
    [roomId, callerId, targetId],
  );
  return roomId;
}

/** 1:1 대화 열기 (이슈 #84 완료 조건 8~13·18) */
export async function openDirectChat(
  deps: { db: ChatDb },
  input: OpenDirectChatInput,
): Promise<OpenDirectChatResult> {
  const callerId = input.callerId;
  if (typeof callerId !== "string" || !UUID.test(callerId))
    return { ok: false, error: "unauthenticated" };

  const body = input.body;
  if (!isObject(body) || typeof body.user_id !== "string" || !UUID.test(body.user_id))
    return { ok: false, error: "invalid_request" };
  const targetId = body.user_id.toLowerCase();
  const me = callerId.toLowerCase();

  try {
    const roomId = await deps.db.transaction((tx) => open(tx, me, targetId));
    return { ok: true, room_id: roomId };
  } catch (error) {
    if (error instanceof Rejected) return { ok: false, error: error.code };
    throw error;
  }
}
