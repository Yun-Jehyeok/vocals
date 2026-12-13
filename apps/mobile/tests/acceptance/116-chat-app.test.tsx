// #116 [버그] Android에서 키보드가 채팅 입력칸을 가림 — 재현(인수) 테스트(QA). 렌더 테스트, 채팅방(S-18·S-21·T-22 방).
// 근거: 이슈 #116 완료 조건 1·3·4, docs/design.md "#84 키보드"(입력에 포커스가 가면 ChatComposer가 키보드 위로 올라간다),
//   design.md 13장 safe area(#105: 하단 고정 영역에 안전 영역을 더한다), PRD CHAT-05·DM-04(보내기), NFR-01(iOS·Android 동시).
// T-18(FeedbackComposer)은 116-feedback-app.test.tsx.
//
// 방법: #84 채팅 대역·데이터를 그대로 쓰고(84-app.test.tsx 하네스 복사), 아래쪽 안전 영역 48(Android 3버튼 내비)을 켠다.
//   방을 열기 전에 Platform.OS = "android"로 둔다. 입력 칸 조상에 화면 틀(390×844)을 알린 뒤 Android가 보내는
//   keyboardDidShow(키보드 높이 300, 윗변 = 844 − 300 − 48)·keyboardDidHide를 보낸다.
//   판정은 "입력 칸 아래 끝이 화면 아래에서 얼마나 위에 있는가"(inputLift)로 한다. KeyboardAvoidingView behavior
//   "padding"·"height"·"position", Keyboard 이벤트로 직접 여백을 주는 방법 모두 잡힌다(구현 방법은 정하지 않는다).
//   - 키보드가 떠 있으면: inputLift ≥ 키보드가 덮는 높이(300 + 48) — 입력과 [보내기]가 키보드 위에 보인다(조건 1)
//   - 키보드가 떠 있으면: inputLift < 덮는 높이 + space3 + insets.bottom — 안전 영역 여백을 더하지 않아 틈이 없다(조건 3)
//   - 키보드가 내려가면: inputLift ≥ space3 + insets.bottom(#105 그대로), 키보드 여백은 0으로 돌아간다(조건 3)
// 대상 화면 고르기(2026-12-13 main f796a6c 기준, 앱 소스의 KeyboardAvoidingView·하단 고정 TextInput 검색):
//   ChatRoomScreen(S-18 단체·S-21 1:1·T-22 트레이너 단체 방, ChatComposer) · SubmissionFeedbackScreen(T-18, FeedbackComposer).
//   둘 다 behavior={Platform.OS === "ios" ? "padding" : undefined}라 Android에서 아무것도 하지 않는다.
//   다른 TextInput(가입 폼·숙제 등록·홈 검색·신고 시트 "기타")은 하단 고정 입력이 아니다(스크롤 안 또는 시트 안).
//   - 알림 끄기·켜기: chat_members update { muted } — 내 참여 행만.
//   - 나가기: chat_members update { left_at, left_reason: "self" } — 내 단체 방 참여 행만. 그 뒤 목록(S-17)으로 간다.
//   - 내보내기: chat_members update { left_at, left_reason: "kicked" } — 그 학생의 참여 행만.
//   - 가리기: messages update { hidden_by: 나 } — 그 메시지만.
//   - 차단: blocks insert { blocker_id: 나, blocked_id }.  신고: reports insert(위).
// 대역: 표는 "지금 로그인한 사람에게 RLS가 보여 주는 행"을 매번 다시 계산한다(마이그레이션 chat_* 정책을 옮김).
import * as routerTesting from "expo-router/testing-library";
import type * as ReactModule from "react";
import type * as ReactNativeModule from "react-native";
import type * as SafeAreaNs from "react-native-safe-area-context";
import type * as FakeModuleNs from "./63-postgrest-fake";
import type { Row, Tables } from "./63-postgrest-fake";

type FakeModule = typeof FakeModuleNs;
type SafeAreaModule = typeof SafeAreaNs;

jest.mock("@supabase/supabase-js", () => mockSupabaseModule());
jest.mock("expo-web-browser", () => mockWebBrowserModule());
jest.mock("expo-auth-session", () => mockAuthSessionModule());
jest.mock("expo-secure-store", () => mockSecureStoreModule());
jest.mock("@react-native-async-storage/async-storage", () => mockAsyncStorageModule());

process.env.TZ = "UTC";

// ---------------------------------------------------------------------------
// 시각: 2026-11-23(월) 12:00 KST
// ---------------------------------------------------------------------------

const NOW = Date.parse("2026-11-23T03:00:00Z");
const RealDate = Date;
function installClock() {
  const offset = NOW - RealDate.now();
  class FakeDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(RealDate.now() + offset);
      else super(...(args as [string]));
    }
    static override now() {
      return RealDate.now() + offset;
    }
  }
  globalThis.Date = FakeDate as DateConstructor;
}
function restoreClock() {
  globalThis.Date = RealDate;
}
const kst = (local: string) => new RealDate(`${local}+09:00`).toISOString();

// ---------------------------------------------------------------------------
// 데이터
// ---------------------------------------------------------------------------

const id = (n: number) => `00000000-0000-4084-8084-${String(n).padStart(12, "0")}`;
const TRAINER = id(1);
const TRAINER2 = id(2);
const T_EMPTY = id(3);
const ME = id(11);
const G1 = id(12);
const G2 = id(13);
const BL = id(14);
const WD = id(15);
const Q = id(16);
const NEWBIE = id(17);
const NAME = { TRAINER: "한소리", TRAINER2: "윤가람", T_EMPTY: "빈코치" } as const;
const NICK: Record<string, string> = {
  [TRAINER]: "한소리닉",
  [TRAINER2]: "윤가람닉",
  [T_EMPTY]: "빈코치닉",
  [ME]: "민트초코",
  [G1]: "새벽감성",
  [G2]: "봄바람",
  [BL]: "광고왕",
  [WD]: "떠난사람",
  [Q]: "궁금이",
  [NEWBIE]: "새내기",
};
const ROOM = {
  RG: id(101), // 한소리 단체 방: 한소리(admin), 민트초코, 새벽감성, 봄바람, 광고왕, 떠난사람(탈퇴)
  RG2: id(102), // 윤가람 단체 방: 민트초코는 스스로 나감
  DM_G1: id(103), // 민트초코 ↔ 새벽감성 (민트초코 알림 끔)
  DM_T2: id(104), // 민트초코 ↔ 윤가람(트레이너)
  DM_WD: id(105), // 민트초코 ↔ 떠난사람(탈퇴)
  DM_TQ: id(106), // 한소리 ↔ 궁금이(문의)
} as const;
/** 메시지 글(방마다 겹치지 않는다) */
const M = {
  r1: "이번 주 숙제 잊지 마세요", // 한소리(트레이너) 11:00
  r2: "저 먼저 갈게요", // 떠난사람(탈퇴) 11:10
  r3: "할인 링크 드려요", // 광고왕 11:20
  r4: "넵 알겠습니다", // 민트초코(나) 11:30
  r5: "오늘 레슨 재밌었어요", // 봄바람 11:40
  r6: "다음 주에 봬요", // 새벽감성 11:50 (단체 방 마지막)
  d1: "숙제 같이 할래요?", // 새벽감성 11:35
  d2: "좋아요 같이 해요", // 민트초코 11:45 (DM_G1 마지막)
  t1: "레슨 문의드려요", // 민트초코 11/22 20:00
  t2: "네 언제든지요", // 윤가람 11/22 20:30 (DM_T2 마지막)
  w1: "안녕히 계세요", // 떠난사람 11/20 10:00 (DM_WD 마지막)
  x1: "윤가람 단체방 공지", // 윤가람 11/22 10:00 (민트초코가 나간 뒤)
  q1: "체험 레슨 되나요?", // 궁금이 11/22 09:00
} as const;
const MID = {
  r1: id(201),
  r2: id(202),
  r3: id(203),
  r4: id(204),
  r5: id(205),
  r6: id(206),
  d1: id(207),
  d2: id(208),
  t1: id(209),
  t2: id(210),
  w1: id(211),
  x1: id(212),
  q1: id(213),
} as const;
const SUPPORT_EMAIL = "qa84-help@example.test";
const MANY = 55;
const manyBody = (i: number) => `단체 메시지 ${String(i).padStart(2, "0")}`;
const manyId = (i: number) => id(1000 + i);

function user(uid: string, role: string, status = "active"): Row {
  return {
    id: uid,
    role,
    nickname: NICK[uid],
    profile_image_url: null,
    status,
    created_at: kst("2026-09-01T10:00:00"),
  };
}
function profileRow(uid: string, name: string, slug: string): Row {
  return {
    user_id: uid,
    display_name: name,
    bio: null,
    career: null,
    lesson_place: null,
    region_id: null,
    link_slug: slug,
    approval_status: "approved",
    is_pilot: false,
    listed: true,
    approved_at: kst("2026-10-01T10:00:00"),
    created_at: kst("2026-09-01T10:00:00"),
  };
}
function member(
  room: string,
  uid: string,
  o: Partial<{ role: string; muted: boolean; joined: string; left: string; reason: string }> = {},
): Row {
  return {
    id: id(5000 + Number(room.slice(-3)) * 20 + Number(uid.slice(-2))),
    room_id: room,
    user_id: uid,
    member_role: o.role ?? "member",
    muted: o.muted ?? false,
    joined_at: kst(o.joined ?? "2026-11-01T10:00:00"),
    left_at: o.left ? kst(o.left) : null,
    left_reason: o.reason ?? null,
    created_at: kst("2026-11-01T10:00:00"),
  };
}
function message(mid: string, room: string, sender: string, body: string, at: string): Row {
  return {
    id: mid,
    room_id: room,
    sender_id: sender,
    kind: "text",
    body,
    image_url: null,
    hidden_by: null,
    created_at: kst(at),
  };
}

type WorldOptions = { manyMessages?: boolean };

/** 전체 표(RLS 전). viewFor가 로그인한 사람에게 보이는 행을 고른다 */
function buildWorld(options: WorldOptions = {}): Tables {
  const users = [
    user(TRAINER, "trainer"),
    user(TRAINER2, "trainer"),
    user(T_EMPTY, "trainer"),
    user(ME, "student"),
    user(G1, "student"),
    user(G2, "student"),
    user(BL, "student"),
    user(WD, "student", "withdrawn"),
    user(Q, "student"),
    user(NEWBIE, "student"),
  ];
  const product: Row = {
    id: id(301),
    trainer_id: TRAINER,
    lesson_type: "private",
    ticket_type: "regular",
    session_count: 8,
    price: 440_000,
    duration_min: 50,
    active: true,
    created_at: kst("2026-10-01T10:00:00"),
  };
  const enrollments: Row[] = [];
  const tickets: Row[] = [];
  let seq = 400;
  const enroll = (student: string, trainer: string, status = "active") => {
    const eid = id(seq++);
    enrollments.push({
      id: eid,
      student_id: student,
      trainer_id: trainer,
      source: "trainer_link",
      pilot_free: false,
      created_at: kst("2026-10-05T10:00:00"),
    });
    tickets.push({
      id: id(seq++),
      enrollment_id: eid,
      product_id: trainer === TRAINER ? product.id : null,
      payment_id: null,
      lesson_type: "private",
      ticket_type: "regular",
      total_sessions: 8,
      remaining_sessions: status === "ended" ? 0 : 6,
      price_paid: trainer === TRAINER ? 440_000 : 0,
      fee_rate: trainer === TRAINER ? 0.08 : null,
      valid_until: "2027-10-05",
      group_class_id: null,
      status,
      end_reason: status === "ended" ? "used_up" : null,
      created_at: kst("2026-10-05T10:00:00"),
    });
  };
  for (const s of [ME, G1, G2, BL, WD]) enroll(s, TRAINER);
  enroll(ME, TRAINER2);
  enroll(NEWBIE, TRAINER2, "waiting_schedule");

  const chat_rooms: Row[] = [
    { id: ROOM.RG, type: "group", trainer_id: TRAINER, created_at: kst("2026-11-01T10:00:00") },
    { id: ROOM.RG2, type: "group", trainer_id: TRAINER2, created_at: kst("2026-11-01T10:00:00") },
    ...[ROOM.DM_G1, ROOM.DM_T2, ROOM.DM_WD, ROOM.DM_TQ].map((rid) => ({
      id: rid,
      type: "direct",
      trainer_id: null,
      created_at: kst("2026-11-10T10:00:00"),
    })),
  ];
  const chat_members: Row[] = [
    member(ROOM.RG, TRAINER, { role: "admin" }),
    member(ROOM.RG, ME),
    member(ROOM.RG, G1),
    member(ROOM.RG, G2),
    member(ROOM.RG, BL),
    member(ROOM.RG, WD),
    member(ROOM.RG2, TRAINER2, { role: "admin" }),
    member(ROOM.RG2, ME, { left: "2026-11-15T10:00:00", reason: "self" }),
    member(ROOM.DM_G1, ME, { muted: true, joined: "2026-11-10T10:00:00" }),
    member(ROOM.DM_G1, G1, { joined: "2026-11-10T10:00:00" }),
    member(ROOM.DM_T2, ME, { joined: "2026-11-10T10:00:00" }),
    member(ROOM.DM_T2, TRAINER2, { joined: "2026-11-10T10:00:00" }),
    member(ROOM.DM_WD, ME, { joined: "2026-11-10T10:00:00" }),
    member(ROOM.DM_WD, WD, { joined: "2026-11-10T10:00:00" }),
    member(ROOM.DM_TQ, TRAINER, { joined: "2026-11-10T10:00:00" }),
    member(ROOM.DM_TQ, Q, { joined: "2026-11-10T10:00:00" }),
  ];
  const groupMessages = options.manyMessages
    ? Array.from({ length: MANY }, (_, k) => {
        const i = k + 1;
        const sender = [G1, G2, TRAINER][i % 3] as string;
        const minute = String(i % 60).padStart(2, "0");
        const hour = String(10 + Math.floor(i / 60)).padStart(2, "0");
        return message(manyId(i), ROOM.RG, sender, manyBody(i), `2026-11-23T${hour}:${minute}:00`);
      })
    : [
        message(MID.r1, ROOM.RG, TRAINER, M.r1, "2026-11-23T11:00:00"),
        message(MID.r2, ROOM.RG, WD, M.r2, "2026-11-23T11:10:00"),
        message(MID.r3, ROOM.RG, BL, M.r3, "2026-11-23T11:20:00"),
        message(MID.r4, ROOM.RG, ME, M.r4, "2026-11-23T11:30:00"),
        message(MID.r5, ROOM.RG, G2, M.r5, "2026-11-23T11:40:00"),
        message(MID.r6, ROOM.RG, G1, M.r6, "2026-11-23T11:50:00"),
      ];
  const messages: Row[] = [
    ...groupMessages,
    message(MID.d1, ROOM.DM_G1, G1, M.d1, "2026-11-23T11:35:00"),
    message(MID.d2, ROOM.DM_G1, ME, M.d2, "2026-11-23T11:45:00"),
    message(MID.t1, ROOM.DM_T2, ME, M.t1, "2026-11-22T20:00:00"),
    message(MID.t2, ROOM.DM_T2, TRAINER2, M.t2, "2026-11-22T20:30:00"),
    message(MID.w1, ROOM.DM_WD, WD, M.w1, "2026-11-20T10:00:00"),
    message(MID.x1, ROOM.RG2, TRAINER2, M.x1, "2026-11-22T10:00:00"),
    message(MID.q1, ROOM.DM_TQ, Q, M.q1, "2026-11-22T09:00:00"),
  ];
  return {
    users,
    trainer_profiles: [
      profileRow(TRAINER, NAME.TRAINER, "qa84me000001"),
      profileRow(TRAINER2, NAME.TRAINER2, "qa84me000002"),
      profileRow(T_EMPTY, NAME.T_EMPTY, "qa84me000003"),
    ],
    trainer_genres: [],
    genres: [],
    regions: [],
    lesson_products: [product],
    group_classes: [],
    fixed_schedules: [],
    fixed_schedule_slots: [],
    enrollments,
    tickets,
    payments: [],
    lesson_sessions: [],
    session_attendees: [],
    homeworks: [],
    homework_targets: [],
    homework_videos: [],
    videos: [],
    submissions: [],
    feedback_comments: [],
    notifications: [],
    reviews: [],
    review_replies: [],
    trainer_profile_videos: [],
    refund_requests: [],
    chat_rooms,
    chat_members,
    messages,
    blocks: [],
    reports: [],
    user_restrictions: [],
  };
}

/** 마이그레이션 chat_* RLS를 옮긴 "그 사람에게 보이는 행". 행 객체는 world와 같은 것(update가 world를 바꾼다) */
function viewFor(world: Tables, uid: string): Tables {
  const rows = (t: string) => world[t] ?? [];
  const current = rows("chat_members").filter((m) => m.user_id === uid && m.left_at === null);
  const currentRooms = new Set(current.map((m) => m.room_id));
  const joinedAt = new Map(current.map((m) => [m.room_id, String(m.joined_at)]));
  const groupTrainer = new Map(
    rows("chat_rooms")
      .filter((r) => r.type === "group")
      .map((r) => [r.id, r.trainer_id]),
  );
  const blocked = new Set(
    rows("blocks")
      .filter((b) => b.blocker_id === uid)
      .map((b) => b.blocked_id),
  );
  const mine = (t: string, key: string) => rows(t).filter((r) => r[key] === uid);
  const enrollments = rows("enrollments").filter(
    (e) => e.student_id === uid || e.trainer_id === uid,
  );
  const enrollmentIds = new Set(enrollments.map((e) => e.id));
  return {
    ...world,
    enrollments,
    tickets: rows("tickets").filter((t) => enrollmentIds.has(t.enrollment_id)),
    notifications: mine("notifications", "user_id"),
    chat_rooms: rows("chat_rooms").filter((r) => currentRooms.has(r.id)),
    chat_members: rows("chat_members").filter(
      (m) => m.user_id === uid || currentRooms.has(m.room_id),
    ),
    messages: rows("messages").filter(
      (m) =>
        currentRooms.has(m.room_id) &&
        new RealDate(String(m.created_at)).getTime() >=
          new RealDate(joinedAt.get(m.room_id) as string).getTime() &&
        (m.hidden_by === null || groupTrainer.get(m.room_id) === uid) &&
        !blocked.has(m.sender_id),
    ),
    blocks: mine("blocks", "blocker_id"),
    reports: mine("reports", "reporter_id"),
    user_restrictions: mine("user_restrictions", "user_id"),
  };
}

// ---------------------------------------------------------------------------
// 테스트 대역
// ---------------------------------------------------------------------------

const TEST_SUPABASE_URL = "https://qa84testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa84_test_key";
const EXPO_GO_REDIRECT = "exp://127.0.0.1:8081/--/auth/callback";

type AuthListener = (event: string, session: unknown) => void;
type StorageAdapter = {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
  removeItem: (key: string) => Promise<void> | void;
};
type ClientOptions = { auth?: { storage?: StorageAdapter; storageKey?: string } };
type RealtimeSub = {
  channel: string;
  filter: { event?: string; schema?: string; table?: string; filter?: string };
  cb: (payload: unknown) => void;
  active: boolean;
};

function createDoubles() {
  return {
    world: buildWorld() as Tables,
    userId: ME,
    failing: null as ((table: string) => boolean) | null,
    writes: [] as { table: string; op: string; payload: unknown }[],
    invokes: [] as { name: string; body: unknown }[],
    /** 서버 함수 대역이 돌려줄 오류(네트워크 실패 흉내는 "network") */
    invokeError: null as string | null,
    /** open-direct-chat 대역: 새로 열 수 있는 상대(이미 있는 대화는 늘 돌려준다) */
    openable: new Set<string>([TRAINER, TRAINER2]),
    /** 다음 reports insert를 23505로 실패시킨다(onWrite가 정한다) */
    reportDuplicate: false,
    /** 다음 blocks insert를 23505로 실패시킨다(이미 같은 차단 행이 있을 때, onWrite가 정한다) */
    blockDuplicate: false,
    /** messages 읽기 결과(행 id 목록), 읽은 차례대로 */
    messageReads: [] as string[][],
    subs: [] as RealtimeSub[],
    removedChannels: 0,
    secureStore: {} as Record<string, string>,
    asyncStore: {} as Record<string, string>,
    memoryStore: {} as Record<string, string>,
    listeners: new Set<AuthListener>(),
  };
}
type Doubles = ReturnType<typeof createDoubles>;
const DOUBLES_KEY = "__qa116c_doubles__";
function mockDoubles(): Doubles {
  const g = globalThis as unknown as Record<string, Doubles | undefined>;
  if (!g[DOUBLES_KEY]) g[DOUBLES_KEY] = createDoubles();
  return g[DOUBLES_KEY] as Doubles;
}
const d = mockDoubles;
let rowSeq = 0;
const newId = () => `00000000-0000-4084-8fff-${String(++rowSeq).padStart(12, "0")}`;

/** 실시간 INSERT 하나를 RLS대로(그 사람에게 보이는 행이면) 구독자에게 보낸다 */
function deliverInsert(row: Row) {
  const s = mockDoubles();
  const visible = (viewFor(s.world, s.userId).messages ?? []).includes(row);
  if (!visible) return;
  for (const sub of s.subs) {
    if (!sub.active) continue;
    const f = sub.filter;
    if (f.table && f.table !== "messages") continue;
    if (f.event && !["INSERT", "*"].includes(f.event)) continue;
    if (f.filter && f.filter !== `room_id=eq.${String(row.room_id)}`) continue;
    sub.cb({
      schema: "public",
      table: "messages",
      commit_timestamp: row.created_at,
      eventType: "INSERT",
      new: { ...row },
      old: {},
      errors: null,
    });
  }
}

/** 서버 함수 대역: send-message·open-direct-chat (계약: supabase/tests/acceptance/84-fixture.ts) */
function mockInvoke(
  s: Doubles,
  name: string,
  body: unknown,
  httpError: (status: number, code: string) => unknown,
): unknown {
  const b = (body ?? {}) as Record<string, unknown>;
  const world = s.world;
  const me = s.userId;
  const restricted = (world.user_restrictions ?? []).some(
    (r) => r.user_id === me && r.lifted_at === null,
  );
  if (name === "send-message") {
    const isMember = (world.chat_members ?? []).some(
      (m) => m.room_id === b.room_id && m.user_id === me && m.left_at === null,
    );
    if (!isMember) return httpError(403, "not_member");
    if (restricted) return httpError(403, "restricted");
    const text = typeof b.body === "string" ? b.body.trim() : "";
    if ([...text].length < 1 || [...text].length > 1000) return httpError(400, "invalid_body");
    const row = message(newId(), String(b.room_id), me, text, "2026-11-23T12:00:00");
    row.created_at = new Date().toISOString();
    (world.messages ??= []).push(row);
    // 자기 메시지도 실시간으로 다시 온다(Realtime 그대로)
    setTimeout(() => deliverInsert(row), 0);
    return { data: { ok: true, message: { ...row } }, error: null };
  }
  if (name === "open-direct-chat") {
    const other = String(b.user_id ?? "");
    const existing = (world.chat_rooms ?? []).find(
      (r) =>
        r.type === "direct" &&
        (world.chat_members ?? []).some((m) => m.room_id === r.id && m.user_id === me) &&
        (world.chat_members ?? []).some((m) => m.room_id === r.id && m.user_id === other),
    );
    if (existing) return { data: { ok: true, room_id: existing.id }, error: null };
    if (restricted) return httpError(403, "restricted");
    if (!s.openable.has(other)) return httpError(403, "not_allowed");
    const rid = newId();
    (world.chat_rooms ??= []).push({
      id: rid,
      type: "direct",
      trainer_id: null,
      created_at: new Date().toISOString(),
    });
    for (const uid of [me, other]) {
      (world.chat_members ??= []).push({
        id: newId(),
        room_id: rid,
        user_id: uid,
        member_role: "member",
        muted: false,
        joined_at: new Date().toISOString(),
        left_at: null,
        left_reason: null,
        created_at: new Date().toISOString(),
      });
    }
    return { data: { ok: true, room_id: rid }, error: null };
  }
  return httpError(404, "not_found");
}

function mockSupabaseModule() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createFrom } = require("./63-postgrest-fake") as FakeModule;
  return {
    createClient: (url: string, _key: string, options?: ClientOptions) => {
      const s = mockDoubles();
      const storageKey =
        options?.auth?.storageKey ?? `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
      const storage: StorageAdapter = options?.auth?.storage ?? {
        getItem: (k) => s.memoryStore[k] ?? null,
        setItem: (k, v) => void (s.memoryStore[k] = v),
        removeItem: (k) => void delete s.memoryStore[k],
      };
      const session = () => {
        const now = Math.floor(Date.now() / 1000);
        return {
          access_token: "qa84-access-token",
          refresh_token: "qa84-refresh-token",
          token_type: "bearer",
          expires_in: 3600,
          expires_at: now + 3600,
          user: {
            id: mockDoubles().userId,
            aud: "authenticated",
            role: "authenticated",
            email: "",
            app_metadata: { provider: "kakao", providers: ["kakao"] },
            user_metadata: {},
            identities: [],
            created_at: "2026-11-23T00:00:00Z",
          },
        };
      };
      const read = async () => {
        const raw = await storage.getItem(storageKey);
        return raw ? (JSON.parse(raw) as unknown) : null;
      };
      const emit = (event: string, value: unknown) => {
        for (const l of [...mockDoubles().listeners]) l(event, value);
      };
      const baseFrom = createFrom(() => viewFor(mockDoubles().world, mockDoubles().userId), {
        fail: (table) => Boolean(mockDoubles().failing?.(table)),
        onWrite: (table, op, payload) => {
          const st = mockDoubles();
          st.writes.push({ table, op, payload });
          // 보이는 행만 고른 복사본 표에 넣으면 사라지므로, insert는 world에도 넣는다(blocks·reports)
          if (op === "insert" && (table === "blocks" || table === "reports")) {
            for (const p of (Array.isArray(payload) ? payload : [payload]) as Row[]) {
              if (
                table === "blocks" &&
                (st.world.blocks ?? []).some(
                  (r) => r.blocker_id === p.blocker_id && r.blocked_id === p.blocked_id,
                )
              ) {
                st.blockDuplicate = true;
                continue;
              }
              if (
                table === "reports" &&
                (st.world.reports ?? []).some(
                  (r) =>
                    r.reporter_id === p.reporter_id &&
                    r.target_type === p.target_type &&
                    r.target_id === p.target_id &&
                    r.status === "open",
                )
              ) {
                st.reportDuplicate = true;
                continue;
              }
              (st.world[table] ??= []).push({
                id: newId(),
                ...(table === "reports" ? { status: "open", handled_by: null } : {}),
                ...p,
                created_at: new Date().toISOString(),
              });
            }
          }
        },
        applyWrites: true,
        applyUpdates: true,
        failWrite: (table) => {
          const st = mockDoubles();
          if (table === "blocks" && st.blockDuplicate) {
            st.blockDuplicate = false;
            return {
              message:
                'duplicate key value violates unique constraint "blocks_blocker_id_blocked_id_key"',
              code: "23505",
            };
          }
          if (table === "reports" && st.reportDuplicate) {
            st.reportDuplicate = false;
            return {
              message:
                'duplicate key value violates unique constraint "reports_open_reporter_target_key"',
              code: "23505",
            };
          }
          return null;
        },
      });
      // messages 읽기 결과를 기록한다(처음 50개·이전 메시지 판정)
      const from = (table: string) => {
        const builder = baseFrom(table) as unknown as {
          then: (res?: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise<unknown>;
        };
        if (table !== "messages") return builder;
        const origThen = builder.then.bind(builder);
        builder.then = (res, rej) =>
          origThen((r) => {
            const data = (r as { data?: unknown }).data;
            const list = Array.isArray(data) ? data : data ? [data] : [];
            const ids = list
              .map((x) => (x as Row | null)?.id)
              .filter((x): x is string => typeof x === "string");
            if (ids.length > 0) mockDoubles().messageReads.push(ids);
            return res ? res(r) : r;
          }, rej);
        return builder;
      };
      const makeChannel = (name: string) => {
        const mine: RealtimeSub[] = [];
        const channel = {
          topic: `realtime:${name}`,
          on: (type: string, filter: RealtimeSub["filter"], cb: (p: unknown) => void) => {
            if (type === "postgres_changes") {
              const sub = { channel: name, filter: filter ?? {}, cb, active: false };
              mine.push(sub);
              mockDoubles().subs.push(sub);
            }
            return channel;
          },
          subscribe: (cb?: (status: string, err?: unknown) => void) => {
            for (const sub of mine) sub.active = true;
            if (cb) setTimeout(() => cb("SUBSCRIBED"), 0);
            return channel;
          },
          unsubscribe: async () => {
            for (const sub of mine) sub.active = false;
            return "ok";
          },
          send: async () => "ok",
        };
        return channel;
      };
      return {
        auth: {
          getSession: async () => ({ data: { session: await read() }, error: null }),
          getUser: async () => {
            const v = (await read()) as { user?: unknown } | null;
            return { data: { user: v?.user ?? null }, error: null };
          },
          onAuthStateChange: (cb: AuthListener) => {
            mockDoubles().listeners.add(cb);
            void (async () => {
              const v = await read();
              if (mockDoubles().listeners.has(cb)) cb("INITIAL_SESSION", v);
            })();
            return {
              data: {
                subscription: {
                  id: "qa84",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa84testref.supabase.co/auth/v1/authorize?provider=kakao",
            },
            error: null,
          }),
          exchangeCodeForSession: async () => {
            const v = session();
            await storage.setItem(storageKey, JSON.stringify(v));
            emit("SIGNED_IN", v);
            return { data: { session: v, user: v.user }, error: null };
          },
          signOut: async () => {
            await storage.removeItem(storageKey);
            emit("SIGNED_OUT", null);
            return { error: null };
          },
          startAutoRefresh: async () => undefined,
          stopAutoRefresh: async () => undefined,
        },
        from,
        channel: (name: string) => makeChannel(name),
        removeChannel: async (ch: { unsubscribe?: () => Promise<unknown> }) => {
          mockDoubles().removedChannels++;
          await ch?.unsubscribe?.();
          return "ok";
        },
        removeAllChannels: async () => {
          for (const sub of mockDoubles().subs) sub.active = false;
          return [];
        },
        getChannels: () => [],
        realtime: { setAuth: () => undefined },
        rpc: async () => ({
          data: null,
          error: { message: "QA 대역: #84는 rpc를 쓰지 않는다", code: "PGRST202" },
        }),
        functions: {
          invoke: async (fname: string, opts?: { body?: unknown }) => {
            const st = mockDoubles();
            st.invokes.push({ name: fname, body: opts?.body });
            const httpError = (status: number, code: string) => ({
              data: null,
              error: {
                name: "FunctionsHttpError",
                message: "Edge Function returned a non-2xx status code",
                context: { status, json: async () => ({ ok: false, error: code }) },
              },
            });
            if (st.invokeError === "network")
              return {
                data: null,
                error: { name: "FunctionsFetchError", message: "Failed to send a request" },
              };
            if (st.invokeError) return httpError(500, st.invokeError);
            return mockInvoke(st, fname, opts?.body, httpError);
          },
        },
      };
    },
  };
}
function mockWebBrowserModule() {
  return {
    openAuthSessionAsync: async (_url: string, redirect?: string | null) => ({
      type: "success",
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa84-auth-code`,
    }),
    maybeCompleteAuthSession: () => ({ type: "failed", message: "QA 대역" }),
    warmUpAsync: async () => ({}),
    coolDownAsync: async () => ({}),
    dismissAuthSession: () => undefined,
    dismissBrowser: () => undefined,
    openBrowserAsync: async () => ({ type: "opened" }),
    WebBrowserResultType: {
      CANCEL: "cancel",
      DISMISS: "dismiss",
      OPENED: "opened",
      LOCKED: "locked",
    },
  };
}
function mockAuthSessionModule() {
  return { ...jest.requireActual("expo-auth-session"), makeRedirectUri: () => EXPO_GO_REDIRECT };
}
function mockSecureStoreModule() {
  const store = () => mockDoubles().secureStore;
  return {
    isAvailableAsync: async () => true,
    getItemAsync: async (k: string) => store()[k] ?? null,
    setItemAsync: async (k: string, v: string) => void (store()[k] = v),
    deleteItemAsync: async (k: string) => void delete store()[k],
    getItem: (k: string) => store()[k] ?? null,
    setItem: (k: string, v: string) => void (store()[k] = v),
    canUseBiometricAuthentication: () => false,
    AFTER_FIRST_UNLOCK: 0,
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
    ALWAYS: 2,
    WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 3,
    ALWAYS_THIS_DEVICE_ONLY: 4,
    WHEN_UNLOCKED: 5,
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  };
}
function mockAsyncStorageModule() {
  const mock = jest.requireActual(
    "@react-native-async-storage/async-storage/jest/async-storage-mock",
  );
  Object.defineProperty(mock, "__INTERNAL_MOCK_STORAGE__", {
    configurable: true,
    get: () => mockDoubles().asyncStore,
    set: () => undefined,
  });
  return mock;
}

// ---------------------------------------------------------------------------
// 앱 켜기·화면 읽기 (#63·#76과 같은 방법)
// ---------------------------------------------------------------------------

type TestingLibrary = typeof routerTesting;
type ReactNative = typeof ReactNativeModule;
type App = {
  lib: TestingLibrary;
  rn: ReactNative;
  screen: TestingLibrary["screen"];
  router: routerTesting.RenderRouterResult;
};
type Node = {
  type: unknown;
  props: Record<string, unknown>;
  parent: Node | null;
  children: (Node | string)[];
};

const SHARED_LIBRARIES = [
  "react",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
  "react-native",
  "expo-router",
  "expo-router/tabs",
  "expo-router/stack",
  "expo-router/head",
  "expo-router/ui",
  "react-native-safe-area-context",
  "react-native-screens",
  "expo-linking",
  "expo-constants",
  "expo-modules-core",
  // #76과 같다: expo 기본 모듈을 다시 읽으면 winter 런타임이 전역을 바꿔 끼운다. 한 번 읽은 expo를 나눠 쓴다.
  "expo",
];
const MOCKED_BY_PRESET = new Set(["expo-modules-core"]);
const sharedLibs = new Map<string, unknown>();
for (const name of SHARED_LIBRARIES) {
  try {
    sharedLibs.set(
      name,
      MOCKED_BY_PRESET.has(name) ? jest.requireMock(name) : jest.requireActual(name),
    );
  } catch {
    // 설치되지 않은 하위 경로는 건너뛴다
  }
}
// #116: 아래쪽 안전 영역(Android 3버튼 내비게이션 바)을 켠다(#105 105-app.test.tsx와 같은 방법).
const INSETS = { top: 24, right: 0, bottom: 48, left: 0 } as const;
const SCREEN = { width: 390, height: 844 } as const;
{
  const real = sharedLibs.get("react-native-safe-area-context") as SafeAreaModule;
  const react = sharedLibs.get("react") as typeof ReactModule;
  const metrics = { frame: { x: 0, y: 0, ...SCREEN }, insets: INSETS };
  sharedLibs.set("react-native-safe-area-context", {
    ...real,
    initialWindowMetrics: metrics,
    SafeAreaProvider: (props: Parameters<SafeAreaModule["SafeAreaProvider"]>[0]) =>
      react.createElement(real.SafeAreaProvider, { ...props, initialMetrics: metrics }),
  });
}
const sharedRN = sharedLibs.get("react-native") as ReactNative;
let current: App | null = null;
let alertSpies: jest.SpyInstance[] = [];

async function startApp() {
  await stopApp();
  jest.resetModules();
  for (const [name, mod] of sharedLibs) jest.doMock(name, () => mod);
  const router = await routerTesting.renderRouter("./app", { initialUrl: "/" });
  alertSpies.push(jest.spyOn(sharedRN.Alert, "alert").mockImplementation(() => undefined));
  current = { lib: routerTesting, rn: sharedRN, screen: routerTesting.screen, router };
  return current;
}
async function stopApp() {
  if (!current) return;
  current = null;
  await routerTesting.cleanup();
}
async function flush(app: App) {
  await app.lib.act(async () => {
    for (let i = 0; i < 50; i++) await Promise.resolve();
  });
}
async function press(app: App, node: unknown) {
  await app.lib.fireEvent.press(node as never);
  await flush(app);
}
function rootOf(app: App): Node {
  return app.screen.root as unknown as Node;
}
/** 스택에 가려진 화면(aria-hidden)과 display none은 빼고 본다(#63) */
function hidden(app: App, n: Node): boolean {
  if (n.props["aria-hidden"] === true) return true;
  const style = (app.rn.StyleSheet.flatten(n.props.style as never) ?? {}) as Record<
    string,
    unknown
  >;
  return style.display === "none";
}
function allNodes(app: App): Node[] {
  const out: Node[] = [];
  const walk = (n: Node | string) => {
    if (typeof n === "string" || hidden(app, n)) return;
    out.push(n);
    n.children.forEach(walk);
  };
  walk(rootOf(app));
  return out;
}
function allText(app: App): string {
  const parts: string[] = [];
  const walk = (n: Node | string) => {
    if (typeof n === "string") parts.push(n);
    else if (!hidden(app, n)) n.children.forEach(walk);
  };
  walk(rootOf(app));
  return parts.join("\n");
}
const LOADING_LABEL = "불러오는 중";
const loadingShown = (app: App) => app.screen.queryAllByLabelText(LOADING_LABEL).length > 0;

function visible(app: App, node: unknown): boolean {
  for (let n: Node | null = node as Node; n; n = n.parent) if (hidden(app, n)) return false;
  return true;
}
function buttons(app: App, name: RegExp | string): Node[] {
  return (
    app.screen.queryAllByRole("button", { name, includeHiddenElements: true }) as unknown as Node[]
  ).filter((b) => visible(app, b));
}
/** 요소와 그 아래의 글자·accessibilityLabel을 모두 모은다 */
function textOf(n: Node | string): string {
  if (typeof n === "string") return n;
  const label = typeof n.props.accessibilityLabel === "string" ? n.props.accessibilityLabel : "";
  return [label, ...n.children.map(textOf)].join(" ");
}
/** 입력 칸(TextInput): accessibilityLabel 또는 placeholder에 re가 든 것 */
function textInputs(app: App, re?: RegExp): Node[] {
  const all = allNodes(app).filter((n) => n.type === "TextInput");
  if (!re) return all;
  return all.filter(
    (n) =>
      re.test(String(n.props.accessibilityLabel ?? "")) ||
      re.test(String(n.props.placeholder ?? "")),
  );
}

const KAKAO_LABEL = "카카오로 시작하기";

async function login(userId: string, options: WorldOptions & { keepWorld?: boolean } = {}) {
  if (!options.keepWorld) d().world = buildWorld(options);
  // 다른 사용자로 다시 로그인할 때 앞 세션이 남지 않게 저장소를 비운다
  d().secureStore = {};
  d().userId = userId;
  d().subs = [];
  const app = await startApp();
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  await app.lib.waitFor(
    () => expect(app.screen.queryAllByRole("tab", { name: "채팅" }).length).toBe(1),
    { timeout: 3000 },
  );
  return app;
}
/** 채팅 탭을 눌러 S-17·T-22 목록을 연다(방 안이면 AppBar "뒤로 가기"로 탭이 보일 때까지 돌아간다) */
async function openChatTab(app: App) {
  for (let i = 0; i < 5; i++) {
    const chatTab = app.screen.queryAllByRole("tab", { name: "채팅" })[0];
    if (chatTab) {
      await press(app, chatTab);
      break;
    }
    const back = buttons(app, /^뒤로 가기$/)[0];
    if (!back) throw new Error('채팅 탭도 "뒤로 가기"도 보이지 않는다');
    await press(app, back);
  }
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
/** 목록 줄: role button, 이름에 "단체" 또는 "1:1" */
const listRows = (app: App) => buttons(app, /단체|1:1/);
function rowOf(app: App, name: RegExp | string): Node | undefined {
  return listRows(app).find((r) =>
    typeof name === "string" ? textOf(r).includes(name) : name.test(textOf(r)),
  );
}
const messageInput = (app: App) => textInputs(app, /메시지/)[0];
const sendButton = (app: App) => buttons(app, "보내기")[0];
/** 목록에서 그 이름의 방을 연다 */
async function openRoom(app: App, name: RegExp | string, waitFor: string) {
  await openChatTab(app);
  await app.lib.waitFor(() => expect(rowOf(app, name)).toBeDefined(), { timeout: 3000 });
  await press(app, rowOf(app, name));
  await app.lib.waitFor(() => expect(allText(app)).toContain(waitFor), { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}

// ---------------------------------------------------------------------------

jest.setTimeout(60_000);

beforeEach(() => {
  (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
  installClock();
  process.env.EXPO_PUBLIC_SUPABASE_URL = TEST_SUPABASE_URL;
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = TEST_PUBLISHABLE_KEY;
  process.env.EXPO_PUBLIC_SUPPORT_EMAIL = SUPPORT_EMAIL;
  alertSpies = [];
});
afterEach(async () => {
  await stopApp();
  for (const s of alertSpies) s.mockRestore();
  alertSpies = [];
  restoreClock();
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.EXPO_PUBLIC_SUPPORT_EMAIL;
});

// ---------------------------------------------------------------------------
// #116 키보드 도우미(Android)
// ---------------------------------------------------------------------------
// 근거: react-native 0.88 ReactRootView.checkForKeyboardEvents(Android). keyboardDidShow의
//   endCoordinates.height = IME 아래 inset − 시스템 바 아래 inset(키보드 자체 높이),
//   endCoordinates.screenY = 보이는 영역 아래 끝 = 키보드 윗변. edge-to-edge(SDK 58)에서는 창이 줄지 않는다.
//   그래서 아래쪽 안전 영역(내비게이션 바 48)이 있으면 키보드는 화면 아래에서 KB_HEIGHT + INSETS.bottom만큼 덮는다.
//   Android에서는 keyboardWill* 이벤트가 오지 않고 keyboardDidShow·keyboardDidHide만 온다.
const KB_HEIGHT = 300;
/** 키보드가 화면 아래를 덮는 높이(키보드 + 그 아래 내비게이션 바) */
const KB_COVER = KB_HEIGHT + INSETS.bottom;

/**
 * 플랫폼을 Android로 둔다. react-native의 Platform은 앱을 켠 뒤(jest.resetModules 뒤)의 인스턴스를 앱이 쓰므로
 * startApp 뒤, 대상 화면을 열기 전에 부른다.
 */
function setAndroid(app: App) {
  const platform = app.rn.Platform as unknown as Record<string, unknown>;
  platform.OS = "android";
  platform.select = (spec: Record<string, unknown>) =>
    "android" in spec ? spec.android : "native" in spec ? spec.native : spec.default;
}

/**
 * 화면 틀을 깐다: 입력 칸의 조상 중 onLayout을 받는 요소에 화면 전체 틀(0,0,390×844)을 알린다.
 * 하단 고정 입력의 조상은 모두 화면 아래 끝까지 닿으므로 아래 끝 = 844다.
 */
async function layoutAncestors(app: App, input: Node) {
  for (let n: Node | null = input.parent; n; n = n.parent) {
    if (typeof n.props.onLayout !== "function") continue;
    await app.lib.act(async () => {
      app.lib.fireEvent(n as never, "layout", {
        nativeEvent: { layout: { x: 0, y: 0, ...SCREEN } },
        persist: () => undefined,
      });
    });
  }
  await flush(app);
}

async function emitKeyboard(app: App, event: "keyboardDidShow" | "keyboardDidHide") {
  const payload =
    event === "keyboardDidShow"
      ? {
          endCoordinates: {
            screenX: 0,
            screenY: SCREEN.height - KB_COVER,
            width: SCREEN.width,
            height: KB_HEIGHT,
          },
          easing: "keyboard",
          duration: 0,
        }
      : {
          endCoordinates: { screenX: 0, screenY: SCREEN.height, width: SCREEN.width, height: 0 },
          easing: "keyboard",
          duration: 0,
        };
  await app.lib.act(async () => {
    app.rn.DeviceEventEmitter.emit(event, payload);
  });
  await flush(app);
}

type LiftStyle = Record<string, unknown>;
const liftNum = (v: unknown) => (typeof v === "number" ? v : 0);
const liftPad = (s: LiftStyle) => liftNum(s.paddingBottom ?? s.paddingVertical ?? s.padding);
const liftMargin = (s: LiftStyle) => liftNum(s.marginBottom ?? s.marginVertical ?? s.margin);
function liftTranslate(s: LiftStyle): number {
  const t = Array.isArray(s.transform) ? (s.transform as Record<string, unknown>[]) : [];
  return t.reduce((sum, x) => sum - liftNum(x.translateY), 0);
}

/**
 * 입력 칸 아래 끝이 화면 아래 끝에서 얼마나 위에 있는가(구현 방법을 정하지 않는다):
 * 입력 칸부터 화면 끝까지 조상 사슬의 아래 padding + 아래 margin + bottom(position) + 위로 옮김(translateY 음수)
 * + 화면 틀(844)을 받은 조상의 높이가 줄어든 만큼(KeyboardAvoidingView behavior "height").
 * KeyboardAvoidingView의 "padding"·"height"·"position", Keyboard 이벤트로 직접 여백을 주는 방법이 모두 여기에 잡힌다.
 */
function inputLift(app: App, input: Node): number {
  let lift = 0;
  for (let n: Node | null = input; n; n = n.parent) {
    if (n !== input) {
      const s = (app.rn.StyleSheet.flatten(n.props.style as never) ?? {}) as LiftStyle;
      lift += liftPad(s) + liftMargin(s) + liftNum(s.bottom) + liftTranslate(s);
      if (
        typeof n.props.onLayout === "function" &&
        typeof s.height === "number" &&
        s.height < SCREEN.height
      ) {
        lift += SCREEN.height - s.height;
      }
    }
  }
  return lift;
}

// ===========================================================================
// #116 채팅방 하단 입력(ChatComposer) — Android 키보드
// ===========================================================================

const SPACE3 = 12; // docs/design.md 2장

/** 방을 Android로 열고 입력 칸·[보내기]가 보일 때까지 기다린다 */
async function openRoomOnAndroid(userId: string, room: string, anchor: string) {
  const app = await login(userId);
  setAndroid(app);
  await openRoom(app, room, anchor);
  await app.lib.waitFor(() => expect(messageInput(app)).toBeDefined(), { timeout: 3000 });
  expect(sendButton(app)).toBeDefined();
  const input = messageInput(app) as Node;
  await layoutAncestors(app, input);
  return app;
}
const sendLift = (app: App) => inputLift(app, sendButton(app) as Node);

const ROOMS: [string, string, () => string, string][] = [
  ["S-18 학생 단체 방", "학생", () => NAME.TRAINER, M.r6],
  ["S-21 학생 1:1 대화", "학생", () => NICK[G1] as string, M.d2],
  ["T-22 트레이너 단체 방", "트레이너", () => NAME.TRAINER, M.r6],
];
const userOf = (who: string) => (who === "트레이너" ? TRAINER : ME);

describe("#116 CHAT-05·DM-04 채팅방(Android): 키보드가 올라오면 하단 입력칸과 [보내기]가 키보드 바로 위에 보인다 — NFR-01", () => {
  it.each(ROOMS)(
    "CHAT-05 %s(%s): keyboardDidShow 뒤 입력칸·[보내기] 아래 끝이 키보드가 덮는 높이(키보드 + 내비 바) 위에 있다",
    async (_label, who, room, anchor) => {
      const app = await openRoomOnAndroid(userOf(who), room(), anchor);
      await emitKeyboard(app, "keyboardDidShow");
      expect(inputLift(app, messageInput(app) as Node)).toBeGreaterThanOrEqual(KB_COVER);
      expect(sendLift(app)).toBeGreaterThanOrEqual(KB_COVER);
    },
  );
});

describe("#116 CHAT-05 채팅방(Android): 키보드가 떠 있는 동안 #105 하단 안전 영역 여백을 더하지 않고, 내려가면 그대로다 — NFR-01", () => {
  it.each(ROOMS)(
    "CHAT-05 %s(%s): 키보드가 떠 있으면 입력칸 아래 틈 < space3 + insets.bottom(안전 영역을 두 번 더하지 않는다)",
    async (_label, who, room, anchor) => {
      const app = await openRoomOnAndroid(userOf(who), room(), anchor);
      await emitKeyboard(app, "keyboardDidShow");
      const lift = inputLift(app, messageInput(app) as Node);
      expect(lift).toBeGreaterThanOrEqual(KB_COVER);
      expect(lift).toBeLessThan(KB_COVER + SPACE3 + INSETS.bottom);
    },
  );

  it.each(ROOMS)(
    "CHAT-05 %s(%s): 키보드가 내려가면 키보드 여백이 사라지고 하단 여백은 space3 + insets.bottom 그대로(#105)",
    async (_label, who, room, anchor) => {
      const app = await openRoomOnAndroid(userOf(who), room(), anchor);
      const before = inputLift(app, messageInput(app) as Node);
      expect(before).toBeGreaterThanOrEqual(SPACE3 + INSETS.bottom);
      await emitKeyboard(app, "keyboardDidShow");
      // 키보드가 떠 있는 동안 입력칸이 올라가야 이 판정이 뜻을 가진다(조건 1)
      expect(inputLift(app, messageInput(app) as Node)).toBeGreaterThanOrEqual(KB_COVER);
      await emitKeyboard(app, "keyboardDidHide");
      const after = inputLift(app, messageInput(app) as Node);
      expect(after).toBe(before);
      expect(after).toBeLessThan(KB_COVER);
    },
  );
});

// ===========================================================================
// #116 경계(판정 단계 QA 추가): iOS 동작 그대로, 높이 0 keyboardDidShow, 방을 나가면 키보드 리스너 해제
// ===========================================================================

/** 플랫폼을 iOS로 되돌린다(setAndroid가 공유 Platform을 바꾸므로 순서에 기대지 않는다) */
function setIos(app: App) {
  const platform = app.rn.Platform as unknown as Record<string, unknown>;
  platform.OS = "ios";
  platform.select = (spec: Record<string, unknown>) =>
    "ios" in spec ? spec.ios : "native" in spec ? spec.native : spec.default;
}

/** 높이 0인 keyboardDidShow(떠 있는 키보드·하드웨어 키보드처럼 아래를 덮지 않는 경우) */
async function emitZeroHeightShow(app: App) {
  await app.lib.act(async () => {
    app.rn.DeviceEventEmitter.emit("keyboardDidShow", {
      endCoordinates: { screenX: 0, screenY: SCREEN.height, width: SCREEN.width, height: 0 },
      easing: "keyboard",
      duration: 0,
    });
  });
  await flush(app);
}

const KEYBOARD_EVENTS = ["keyboardDidShow", "keyboardDidHide"] as const;
function keyboardListenerCounts(app: App): number[] {
  const emitter = app.rn.DeviceEventEmitter as unknown as {
    listenerCount: (event: string) => number;
  };
  return KEYBOARD_EVENTS.map((e) => emitter.listenerCount(e));
}

describe("#116 NFR-01 경계: iOS 하단 입력 여백은 바뀌지 않는다(훅은 Android에서만 켜진다)", () => {
  it("CHAT-05 S-18 학생 단체 방(iOS): Android 키보드 이벤트가 와도 입력칸 하단 여백은 space3 + insets.bottom 그대로", async () => {
    const app = await login(ME);
    setIos(app);
    await openRoom(app, NAME.TRAINER, M.r6);
    await app.lib.waitFor(() => expect(messageInput(app)).toBeDefined(), { timeout: 3000 });
    const input = messageInput(app) as Node;
    await layoutAncestors(app, input);
    const before = inputLift(app, messageInput(app) as Node);
    expect(before).toBe(SPACE3 + INSETS.bottom);
    await emitKeyboard(app, "keyboardDidShow");
    expect(inputLift(app, messageInput(app) as Node)).toBe(before);
    await emitKeyboard(app, "keyboardDidHide");
    expect(inputLift(app, messageInput(app) as Node)).toBe(before);
  });
});

describe("#116 NFR-01 경계: Android 높이 0 keyboardDidShow는 키보드가 없는 것으로 본다", () => {
  it.each(ROOMS)(
    "CHAT-05 %s(%s): 높이 0 keyboardDidShow 뒤에도 하단 여백 space3 + insets.bottom 그대로(틈·겹침 없음)",
    async (_label, who, room, anchor) => {
      const app = await openRoomOnAndroid(userOf(who), room(), anchor);
      const before = inputLift(app, messageInput(app) as Node);
      expect(before).toBe(SPACE3 + INSETS.bottom);
      await emitZeroHeightShow(app);
      expect(inputLift(app, messageInput(app) as Node)).toBe(before);
    },
  );

  it("CHAT-05 S-18 학생 단체 방: 높이 300 → 높이 0 keyboardDidShow로 바뀌면 여백이 원래대로 돌아온다", async () => {
    const app = await openRoomOnAndroid(ME, NAME.TRAINER, M.r6);
    const before = inputLift(app, messageInput(app) as Node);
    await emitKeyboard(app, "keyboardDidShow");
    expect(inputLift(app, messageInput(app) as Node)).toBeGreaterThanOrEqual(KB_COVER);
    await emitZeroHeightShow(app);
    expect(inputLift(app, messageInput(app) as Node)).toBe(before);
  });
});

describe("#116 NFR-01 경계: 채팅방을 나가면 키보드 리스너가 모두 해제된다", () => {
  it("CHAT-05 S-18 학생 단체 방(Android): 방을 열면 keyboardDidShow·Hide 리스너가 늘고, 뒤로 가면 열기 전 수로 돌아온다", async () => {
    const app = await login(ME);
    setAndroid(app);
    await openChatTab(app);
    const before = keyboardListenerCounts(app);
    await openRoom(app, NAME.TRAINER, M.r6);
    await app.lib.waitFor(() => expect(messageInput(app)).toBeDefined(), { timeout: 3000 });
    const inRoom = keyboardListenerCounts(app);
    inRoom.forEach((n, i) => expect(n).toBeGreaterThan(before[i] as number));
    await openChatTab(app);
    await app.lib.waitFor(() => expect(keyboardListenerCounts(app)).toEqual(before), {
      timeout: 3000,
    });
    // 나간 뒤 키보드 이벤트가 와도 오류 없이 지나간다(해제된 setState를 부르지 않는다)
    await emitKeyboard(app, "keyboardDidShow");
    await emitKeyboard(app, "keyboardDidHide");
  });
});
