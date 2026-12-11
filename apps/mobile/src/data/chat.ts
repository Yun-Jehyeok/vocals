// 채팅(이슈 #84, CHAT-01~08, DM-01~07, ADM-04, AUTH-06, AUTH-08): S-17·T-22 목록, S-18·S-21·T-22 방.
// 읽기는 RLS(마이그레이션 chat_* 정책)가 보여 주는 행만 읽는다. 방·참여 행 만들기와 메시지 보내기는 서버 함수
// (open-direct-chat·send-message)가 한다. 앱이 직접 쓰는 것은 클라이언트 grant가 있는 것뿐이다:
// chat_members update(muted · 나가기 left_at·left_reason self · 내보내기 kicked), messages update(hidden_by),
// blocks insert, reports insert. 테이블·컬럼 이름은 docs/erd.md 7장 그대로다. 오류 내용은 화면 문구로만 바꾸고 로그에 남기지 않는다.
import type { SupabaseClient } from "@supabase/supabase-js";
import { must } from "../lib/useLoader";

/** 처음 읽기·이전 메시지 한 번에 읽는 개수(CHAT-04) */
export const MESSAGE_PAGE_SIZE = 50;

export type ChatRoomType = "group" | "direct";

/** 화면에 보이는 사람(보낸 사람·참여자). 탈퇴한 사용자는 닉네임을 쓰지 않는다(AUTH-06) */
export interface ChatPerson {
  id: string;
  nickname: string;
  profile_image_url: string | null;
  role: string;
  withdrawn: boolean;
  /** 트레이너면 trainer_profiles.display_name(읽을 수 없으면 null) */
  trainerName: string | null;
}

export const WITHDRAWN_NAME = "탈퇴한 사용자";

/** 메시지·참여자 목록에 쓰는 이름: 닉네임, 탈퇴한 사용자는 "탈퇴한 사용자"(AUTH-06, AUTH-08) */
export function personName(p: ChatPerson | null | undefined): string {
  if (!p || p.withdrawn) return WITHDRAWN_NAME;
  return p.nickname;
}

/** 방 이름·1:1 상대 이름: 트레이너는 프로필 이름(design S-17·S-21), 탈퇴는 "탈퇴한 사용자" */
export function partnerName(p: ChatPerson | null | undefined): string {
  if (!p || p.withdrawn) return WITHDRAWN_NAME;
  return p.role === "trainer" && p.trainerName ? p.trainerName : p.nickname;
}

export interface ChatMessage {
  id: string;
  room_id: string;
  sender_id: string;
  kind: string;
  body: string | null;
  hidden_by: string | null;
  created_at: string;
}

export interface ChatListRoom {
  id: string;
  type: ChatRoomType;
  /** 단체 = 트레이너 프로필 이름, 1:1 = 상대 이름 */
  name: string;
  /** 1:1 상대(사진). 단체는 null */
  partner: ChatPerson | null;
  muted: boolean;
  last: (ChatMessage & { mine: boolean }) | null;
  /** 정렬 기준: 마지막 메시지 시각, 없으면 방 만든 시각 */
  sortAt: string;
}

type UserRow = {
  id: string;
  nickname: string | null;
  profile_image_url: string | null;
  role: string;
  status: string;
  trainer_profiles: { display_name: string | null } | null;
};

const USER_COLUMNS =
  "id, nickname, profile_image_url, role, status, trainer_profiles(display_name)";

function toPerson(u: UserRow | null | undefined, fallbackId: string): ChatPerson {
  if (!u) {
    return {
      id: fallbackId,
      nickname: "",
      profile_image_url: null,
      role: "student",
      withdrawn: true,
      trainerName: null,
    };
  }
  const withdrawn = u.status === "withdrawn";
  return {
    id: u.id,
    nickname: withdrawn ? "" : (u.nickname ?? ""),
    profile_image_url: withdrawn ? null : u.profile_image_url,
    role: u.role,
    withdrawn,
    trainerName: u.trainer_profiles?.display_name ?? null,
  };
}

const MESSAGE_COLUMNS = "id, room_id, sender_id, kind, body, hidden_by, created_at";

type MemberRow = {
  user_id: string;
  member_role: string;
  muted: boolean;
  left_at: string | null;
  users: UserRow | null;
};

type RoomRow = {
  id: string;
  type: ChatRoomType;
  trainer_id: string | null;
  created_at: string;
  trainer_profiles: { display_name: string | null } | null;
  chat_members: MemberRow[];
  messages: ChatMessage[];
};

/**
 * S-17·T-22 목록(CHAT-01, DM-01, CHAT-08): 내가 지금 참여 중인 방(RLS: 현재 참여자만 방을 읽는다)과
 * 방마다 마지막 메시지 하나(RLS: 내 joined_at 이후, 차단한 사람 제외). 마지막 메시지가 새로운 순.
 */
export async function loadChatList(client: SupabaseClient, me: string): Promise<ChatListRoom[]> {
  const rows = must(
    await client
      .from("chat_rooms")
      .select(
        `id, type, trainer_id, created_at, trainer_profiles(display_name), chat_members(user_id, member_role, muted, left_at, users(${USER_COLUMNS})), messages(${MESSAGE_COLUMNS})`,
      )
      .order("created_at", { referencedTable: "messages", ascending: false })
      .limit(1, { referencedTable: "messages" }),
  ) as RoomRow[];
  const rooms: ChatListRoom[] = [];
  for (const row of rows ?? []) {
    const mine = row.chat_members.find((m) => m.user_id === me);
    // 나간 방은 목록에 없다(RLS도 현재 참여 중인 방만 보여 준다)
    if (!mine || mine.left_at !== null) continue;
    const people = new Map(row.chat_members.map((m) => [m.user_id, toPerson(m.users, m.user_id)]));
    const partnerRow =
      row.type === "direct" ? row.chat_members.find((m) => m.user_id !== me) : undefined;
    const partner = partnerRow ? toPerson(partnerRow.users, partnerRow.user_id) : null;
    const name =
      row.type === "group"
        ? (row.trainer_profiles?.display_name ??
          partnerName(people.get(row.trainer_id ?? "") ?? null))
        : partnerName(partner);
    const lastRow = row.messages[0] ?? null;
    rooms.push({
      id: row.id,
      type: row.type,
      name,
      partner,
      muted: mine.muted,
      last: lastRow ? { ...lastRow, mine: lastRow.sender_id === me } : null,
      sortAt: lastRow?.created_at ?? row.created_at,
    });
  }
  return rooms.sort((a, b) => Date.parse(b.sortAt) - Date.parse(a.sortAt));
}

export interface ChatMember {
  person: ChatPerson;
  member_role: string;
  muted: boolean;
}

export interface ChatRoomData {
  id: string;
  type: ChatRoomType;
  trainer_id: string | null;
  /** 단체 = 트레이너 프로필 이름, 1:1 = 상대 이름 */
  name: string;
  /** 현재 참여자(나 포함) */
  members: ChatMember[];
  /** 1:1 상대 */
  partner: ChatPerson | null;
  muted: boolean;
  /** 이용 제한 중(user_restrictions에 풀리지 않은 내 줄, ADM-04) */
  restricted: boolean;
  /** 내가 차단한 사람 */
  blocked: string[];
  /** 최신 50개(새로운 순) */
  messages: ChatMessage[];
  /** 보낸 사람 정보(id → 사람) */
  senders: Record<string, ChatPerson>;
  hasOlder: boolean;
}

/** null = 내가 참여 중인 방이 아님(나갔거나 내보내짐) */
export async function loadChatRoom(
  client: SupabaseClient,
  me: string,
  roomId: string,
): Promise<ChatRoomData | null> {
  const [roomResult, restrictionResult, blockResult, page] = await Promise.all([
    client
      .from("chat_rooms")
      .select(
        `id, type, trainer_id, created_at, trainer_profiles(display_name), chat_members(user_id, member_role, muted, left_at, users(${USER_COLUMNS}))`,
      )
      .eq("id", roomId)
      .maybeSingle(),
    client.from("user_restrictions").select("id").eq("user_id", me).is("lifted_at", null).limit(1),
    client.from("blocks").select("blocked_id").eq("blocker_id", me),
    loadMessagePage(client, roomId, null),
  ]);
  const room = must(roomResult) as Omit<RoomRow, "messages"> | null;
  const restrictions = must(restrictionResult) as { id: string }[] | null;
  const blocks = must(blockResult) as { blocked_id: string }[] | null;
  if (!room) return null;
  const current = room.chat_members.filter((m) => m.left_at === null);
  const mine = current.find((m) => m.user_id === me);
  if (!mine) return null;
  const members = current.map((m) => ({
    person: toPerson(m.users, m.user_id),
    member_role: m.member_role,
    muted: m.muted,
  }));
  const partner =
    room.type === "direct" ? (members.find((m) => m.person.id !== me)?.person ?? null) : null;
  const trainer = members.find((m) => m.person.id === room.trainer_id)?.person ?? null;
  const name =
    room.type === "group"
      ? (room.trainer_profiles?.display_name ?? partnerName(trainer))
      : partnerName(partner);
  const senders: Record<string, ChatPerson> = { ...page.senders };
  for (const m of members) senders[m.person.id] = m.person;
  return {
    id: room.id,
    type: room.type,
    trainer_id: room.trainer_id,
    name,
    members,
    partner,
    muted: mine.muted,
    restricted: (restrictions ?? []).length > 0,
    blocked: (blocks ?? []).map((b) => b.blocked_id),
    messages: page.messages,
    senders,
    hasOlder: page.hasOlder,
  };
}

type MessageRow = ChatMessage & { users: UserRow | null };

/**
 * 메시지 한 쪽(CHAT-04): before가 없으면 최신 50개, 있으면 그 메시지보다 오래된 50개. 새로운 순.
 * 보낸 사람은 users!sender_id로 붙여 읽는다(messages → users FK가 sender_id·hidden_by 둘이다).
 */
export async function loadMessagePage(
  client: SupabaseClient,
  roomId: string,
  before: ChatMessage | null,
): Promise<{ messages: ChatMessage[]; senders: Record<string, ChatPerson>; hasOlder: boolean }> {
  let query = client
    .from("messages")
    .select(`${MESSAGE_COLUMNS}, users!sender_id(${USER_COLUMNS})`)
    .eq("room_id", roomId);
  // 같은 시각의 메시지를 빠뜨리지 않게 그 시각까지 읽고, 이미 있는 메시지는 뺀다
  if (before) query = query.lte("created_at", before.created_at).neq("id", before.id);
  const rows = must(
    await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(MESSAGE_PAGE_SIZE),
  ) as MessageRow[] | null;
  const senders: Record<string, ChatPerson> = {};
  const messages: ChatMessage[] = [];
  for (const { users, ...m } of rows ?? []) {
    senders[m.sender_id] = toPerson(users, m.sender_id);
    messages.push(m);
  }
  return { messages, senders, hasOlder: messages.length === MESSAGE_PAGE_SIZE };
}

/** 실시간으로 온 메시지의 보낸 사람(참여자 목록에 없을 때만) */
export async function loadPerson(client: SupabaseClient, userId: string): Promise<ChatPerson> {
  const row = must(
    await client.from("users").select(USER_COLUMNS).eq("id", userId).maybeSingle(),
  ) as UserRow | null;
  return toPerson(row, userId);
}

/**
 * 실시간 수신(CHAT-04, DM-04): 이 방의 messages INSERT. 돌려주는 함수로 구독을 끊는다.
 * Realtime도 RLS(messages_select)를 거치므로 읽을 수 없는 메시지는 오지 않는다.
 */
export function subscribeRoomMessages(
  client: SupabaseClient,
  roomId: string,
  onInsert: (message: ChatMessage) => void,
): () => void {
  const channel = client
    .channel(`chat-room:${roomId}`)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "messages", filter: `room_id=eq.${roomId}` },
      (payload: { new?: unknown }) => {
        const row = payload.new as Partial<ChatMessage> | undefined;
        if (!row || typeof row.id !== "string" || typeof row.sender_id !== "string") return;
        onInsert({
          id: row.id,
          room_id: String(row.room_id ?? roomId),
          sender_id: row.sender_id,
          kind: String(row.kind ?? "text"),
          body: typeof row.body === "string" ? row.body : null,
          hidden_by: typeof row.hidden_by === "string" ? row.hidden_by : null,
          created_at: String(row.created_at ?? new Date().toISOString()),
        });
      },
    )
    .subscribe();
  return () => {
    void client.removeChannel(channel);
  };
}

/** 서버 함수 오류 응답 본문의 error 코드(4xx 본문은 invoke 오류의 context에 있다). 네트워크 실패는 null */
async function functionErrorCode(error: unknown): Promise<string | null> {
  const context = (error as { context?: unknown } | null)?.context as
    { json?: () => Promise<unknown> } | undefined;
  if (!context || typeof context.json !== "function") return null;
  try {
    const code = ((await context.json()) as { error?: unknown } | null)?.error;
    return typeof code === "string" ? code : "failed";
  } catch {
    return "failed";
  }
}

export type SendErrorCode =
  "network" | "failed" | "restricted" | "forbidden_word" | "not_member" | "invalid_body";

const SEND_ERRORS: readonly SendErrorCode[] = [
  "restricted",
  "forbidden_word",
  "not_member",
  "invalid_body",
];

/** 메시지 보내기(CHAT-05, DM-04): 서버 함수 send-message. 앱은 messages를 insert하지 않는다 */
export async function sendChatMessage(
  client: SupabaseClient,
  roomId: string,
  body: string,
): Promise<{ ok: true; message: ChatMessage | null } | { ok: false; error: SendErrorCode }> {
  try {
    const { data, error } = await client.functions.invoke("send-message", {
      body: { room_id: roomId, body },
    });
    if (!error) {
      const result = data as { ok?: unknown; message?: Partial<ChatMessage> } | null;
      if (result?.ok !== true) return { ok: false, error: "failed" };
      const m = result.message;
      const message =
        m && typeof m.id === "string" && typeof m.sender_id === "string"
          ? {
              id: m.id,
              room_id: String(m.room_id ?? roomId),
              sender_id: m.sender_id,
              kind: String(m.kind ?? "text"),
              body: typeof m.body === "string" ? m.body : null,
              hidden_by: null,
              created_at: String(m.created_at ?? new Date().toISOString()),
            }
          : null;
      return { ok: true, message };
    }
    const code = await functionErrorCode(error);
    if (code === null) return { ok: false, error: "network" };
    return {
      ok: false,
      error: (SEND_ERRORS as readonly string[]).includes(code) ? (code as SendErrorCode) : "failed",
    };
  } catch {
    return { ok: false, error: "network" };
  }
}

export type OpenDirectResult =
  { ok: true; roomId: string } | { ok: false; error: "not_allowed" | "restricted" | "failed" };

/** 1:1 대화 열기(DM-01~03): 서버 함수 open-direct-chat. 이미 있으면 그 방을 돌려준다 */
export async function openDirectChat(
  client: SupabaseClient,
  userId: string,
): Promise<OpenDirectResult> {
  try {
    const { data, error } = await client.functions.invoke("open-direct-chat", {
      body: { user_id: userId },
    });
    if (!error) {
      const result = data as { ok?: unknown; room_id?: unknown } | null;
      return result?.ok === true && typeof result.room_id === "string"
        ? { ok: true, roomId: result.room_id }
        : { ok: false, error: "failed" };
    }
    const code = await functionErrorCode(error);
    if (code === "not_allowed" || code === "restricted") return { ok: false, error: code };
    return { ok: false, error: "failed" };
  } catch {
    return { ok: false, error: "failed" };
  }
}

/** 알림 끄기·켜기(CHAT-08, DM-06): 내 참여 행의 muted만 */
export async function setRoomMuted(
  client: SupabaseClient,
  me: string,
  roomId: string,
  muted: boolean,
): Promise<boolean> {
  const { error } = await client
    .from("chat_members")
    .update({ muted })
    .eq("room_id", roomId)
    .eq("user_id", me);
  return !error;
}

/** 나가기(CHAT-03): 학생의 단체 채팅방 참여 행을 self로 */
export async function leaveRoom(client: SupabaseClient, me: string, roomId: string) {
  const { error } = await client
    .from("chat_members")
    .update({ left_at: new Date().toISOString(), left_reason: "self" })
    .eq("room_id", roomId)
    .eq("user_id", me);
  return !error;
}

/** 내보내기(CHAT-06): 트레이너가 자기 단체 채팅방의 학생 참여 행을 kicked로 */
export async function kickMember(client: SupabaseClient, roomId: string, userId: string) {
  const { error } = await client
    .from("chat_members")
    .update({ left_at: new Date().toISOString(), left_reason: "kicked" })
    .eq("room_id", roomId)
    .eq("user_id", userId);
  return !error;
}

/** 가리기(CHAT-06): 트레이너가 자기 단체 채팅방 메시지를 자기 이름으로 가린다 */
export async function hideMessage(client: SupabaseClient, me: string, messageId: string) {
  const { error } = await client
    .from("messages")
    .update({ hidden_by: me })
    .eq("id", messageId)
    .is("hidden_by", null);
  return !error;
}

/** 차단(CHAT-07, DM-05) */
export async function blockUser(client: SupabaseClient, me: string, userId: string) {
  const { error } = await client.from("blocks").insert({ blocker_id: me, blocked_id: userId });
  // 이미 차단한 사람(unique)이면 차단된 것으로 본다
  return !error || (error as { code?: string }).code === "23505";
}

export type ReportTarget = { type: "message" | "user"; id: string };

/** 신고(CHAT-07, DM-05, DM-07): done / already(같은 대상 처리 대기 신고, 23505) / failed */
export async function reportTarget(
  client: SupabaseClient,
  me: string,
  target: ReportTarget,
  reason: string,
): Promise<"done" | "already" | "failed"> {
  try {
    const { error } = await client.from("reports").insert({
      reporter_id: me,
      target_type: target.type,
      target_id: target.id,
      reason,
    });
    if (!error) return "done";
    return (error as { code?: string }).code === "23505" ? "already" : "failed";
  } catch {
    return "failed";
  }
}
