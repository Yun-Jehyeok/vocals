// 트레이너 링크 합류 서버 함수의 핵심 처리 (이슈 #81, 팀장 결정 2026-12-11 (3), erd 3장 "파일럿 링크 합류",
// PLT-02, PLT-03, PAY-04, MKT-06, TRN-02, AUTH-02, ADM-02, ADM-04)
//
// Deno 진입점(index.ts)과 나눈다. 이 파일은 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
//
// - 입력은 link_slug뿐이다. 트레이너 id·source·pilot_free는 받지 않는다(보내도 쓰지 않는다). 클라이언트가 무료 여부를 정하지 못한다.
// - 부르는 사람: users.role = student, status = active. 이용 제한(user_restrictions)은 막지 않는다(PM 결정 2026-11-22).
// - 트레이너: approved이고 탈퇴하지 않았으면(users.status = active) 볼 수 있다. 볼 수 없으면(없음·승인 전·거절·정지·탈퇴)
//   모두 같은 결과(link_unavailable)로 끝내 트레이너가 있는지 드러내지 않는다(TRN-02). is_pilot = false면 not_pilot(PAY-04).
// - 수강 관계는 (학생, 트레이너) unique 제약에 기대어 on conflict do nothing으로 만든다. 이미 있으면(어느 source든)
//   만들지도 바꾸지도 않고 already_enrolled. 동시에 두 번 불려도 한 줄만 생기고 나중 것은 already_enrolled로 끝난다.
// - 수강권(tickets)·결제·채팅 행은 만들지 않는다(PLT-03).
// - 로그를 남기지 않는다(link_slug·사용자 id를 다루지 않게, CLAUDE.md 보안).

export interface JoinSql {
  query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

/** 서버 권한(RLS를 거치지 않는) Postgres 연결. transaction(fn)은 fn이 던지면 전부 되돌린다 */
export interface JoinDb extends JoinSql {
  transaction<T>(fn: (tx: JoinSql) => Promise<T>): Promise<T>;
}

export const JOIN_TRAINER_LINK_ERROR_CODES = [
  "unauthenticated",
  "not_student",
  "link_unavailable",
  "not_pilot",
  "invalid_request",
] as const;
export type JoinTrainerLinkErrorCode = (typeof JOIN_TRAINER_LINK_ERROR_CODES)[number];

export const JOIN_TRAINER_LINK_RESULTS = ["created", "already_enrolled"] as const;
export type JoinTrainerLinkOutcome = (typeof JOIN_TRAINER_LINK_RESULTS)[number];

export type JoinTrainerLinkResult =
  { ok: true; result: JoinTrainerLinkOutcome } | { ok: false; error: JoinTrainerLinkErrorCode };

export interface JoinTrainerLinkInput {
  /** 진입점이 검증한 JWT의 sub. 로그인하지 않았으면 null */
  callerId: string | null;
  /** { link_slug } (erd 2장 trainer_profiles.link_slug). 다른 키는 쓰지 않는다 */
  body: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

class Rejected extends Error {
  constructor(readonly code: JoinTrainerLinkErrorCode) {
    super(code);
  }
}

async function join(
  tx: JoinSql,
  callerId: string,
  linkSlug: string,
): Promise<JoinTrainerLinkOutcome> {
  // AUTH-02: 활성 학생만. users 행이 없거나 트레이너·운영자·탈퇴면 만들지 않는다
  const caller = await tx.query<{ role: string; status: string }>(
    `select role::text as role, status::text as status from public.users where id = $1::uuid`,
    [callerId],
  );
  const me = caller.rows[0];
  if (!me || me.role !== "student" || me.status !== "active") throw new Rejected("not_student");

  // TRN-02, ADM-02: 볼 수 있는 트레이너(approved, 탈퇴하지 않음)만. 볼 수 없으면 모두 같은 오류
  const trainer = await tx.query<{
    user_id: string;
    approval_status: string;
    is_pilot: boolean;
    status: string;
  }>(
    `select tp.user_id, tp.approval_status::text as approval_status, tp.is_pilot, u.status::text as status
       from public.trainer_profiles tp
       join public.users u on u.id = tp.user_id
      where tp.link_slug = $1::text`,
    [linkSlug],
  );
  const t = trainer.rows[0];
  if (!t || t.approval_status !== "approved" || t.status !== "active")
    throw new Rejected("link_unavailable");
  // PAY-04: 파일럿이 아닌 트레이너와는 결제로 수강 관계가 생긴다
  if (t.is_pilot !== true) throw new Rejected("not_pilot");

  // PLT-02, PAY-04, MKT-06: 이미 있으면(어느 source든) 만들지도 바꾸지도 않는다. 동시 호출은 unique 제약이 하나만 받는다
  const inserted = await tx.query<{ id: string }>(
    `insert into public.enrollments (student_id, trainer_id, source, pilot_free)
     values ($1::uuid, $2::uuid, 'trainer_link', true)
     on conflict (student_id, trainer_id) do nothing
     returning id`,
    [callerId, t.user_id],
  );
  return inserted.rows.length > 0 ? "created" : "already_enrolled";
}

/** 트레이너 링크로 학생 합류 (이슈 #81 완료 조건 1~7) */
export async function joinTrainerLink(
  deps: { db: JoinDb },
  input: JoinTrainerLinkInput,
): Promise<JoinTrainerLinkResult> {
  const callerId = input.callerId;
  if (typeof callerId !== "string" || !UUID.test(callerId))
    return { ok: false, error: "unauthenticated" };

  const body = input.body;
  if (!isObject(body) || typeof body.link_slug !== "string")
    return { ok: false, error: "invalid_request" };
  const linkSlug = body.link_slug;

  try {
    const result = await deps.db.transaction((tx) => join(tx, callerId, linkSlug));
    return { ok: true, result };
  } catch (error) {
    if (error instanceof Rejected) return { ok: false, error: error.code };
    throw error;
  }
}
