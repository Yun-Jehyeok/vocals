// #84 채팅(S-17·S-18·S-21·T-22·S-03) 인수 테스트(QA) — 렌더 테스트. 완료 조건 20~30(앱). 31은 81-app.test.tsx S-03.
// 근거: 이슈 #84 완료 조건 20~31, docs/decisions.md 2026-12-11 #84 줄 (1)~(10), docs/screens.md S-17·S-18·S-21·T-22와 "#84 범위",
//   docs/erd.md 7장 "채팅 서버 쪽 동작"·8장, 마이그레이션 chat_* RLS·grant, PRD CHAT-01~08, DM-01~07, ADM-04, AUTH-06, AUTH-08.
//
// 채팅 화면 디자인(아트보드)은 아직 없다. 문구는 문서·이슈에 있는 것만 단정한다:
//   "단체"·"1:1" 구분, "알림 끔", "트레이너", "탈퇴한 사용자", "가린 메시지", "이미 신고했어요", "대화를 열 수 없어요",
//   신고 사유 다섯 개(스팸·광고 / 욕설·괴롭힘 / 음란·불쾌한 내용 / 플랫폼 밖 결제 유도 / 기타), 버튼 이름(아래 계약).
//   나머지는 상태·흐름·데이터·서버 함수 호출로 본다.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(화면을 찾는 방법·외부 경계). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// 들어가기: 학생·트레이너 탭바의 "채팅" 탭(role tab)을 누르면 S-17(학생)·T-22(트레이너) 목록. 방은 목록 줄을 눌러 연다.
// 목록 줄(S-17·T-22) = role button, 이름(라벨 또는 글)에 "단체" 또는 "1:1"과 방 이름, 마지막 메시지 앞부분, 시각이 든다.
//   알림을 끈 방은 줄에 "알림 끔". 단체 방 이름 = 트레이너 이름(trainer_profiles.display_name), 1:1 = 상대 닉네임(탈퇴면 "탈퇴한 사용자").
//   빈 화면: "단체 채팅방"이 든 안내(학생은 "수강권"도).
// 채팅방(S-18·S-21·T-22 방)
//   - 메시지 목록 = accessibilityLabel "메시지 목록"(ScrollView·FlatList). 처음 읽기는 최신 50개.
//     이전 메시지 더 불러오기는 아래 중 하나에 걸린다: 목록의 스크롤(위 끝 contentOffset.y = 0 또는 inverted 목록의 끝),
//     onStartReached·onEndReached, onRefresh, 또는 role button 이름에 "이전 메시지".
//     (판정은 messages 읽기 결과로 한다: 처음 읽기 = 최신 50개, 그 뒤 읽기에 더 오래된 메시지)
//   - 입력 = TextInput, accessibilityLabel 또는 placeholder에 "메시지". [보내기] = role button 이름 정확히 "보내기".
//     보낼 수 없으면 accessibilityState.disabled(또는 disabled). 사진·이미지·갤러리·카메라·첨부 버튼은 없다.
//   - 보내기 = supabase.functions.invoke("send-message", { body: { room_id, body } }) (84-fixture.ts 계약). 앱은 messages를 insert하지 않는다.
//     실패(오류 응답·네트워크)면 쓴 글이 입력(value)에 남고 안내가 화면 글 또는 Alert로 보인다(restricted면 "제한"이 든 안내).
//   - 실시간: supabase.channel(이름).on("postgres_changes", { event: "INSERT"(또는 "*"), schema: "public", table: "messages",
//     filter?: "room_id=eq.<방 id>" }, 콜백).subscribe(). 내가 보낸 메시지도 이 콜백으로 다시 온다 — 한 번만 보인다(id로 거른다).
//     방을 떠나면 removeChannel 또는 unsubscribe.
//   - 보낸 사람: 닉네임(트레이너 메시지에는 "트레이너" 표시), 탈퇴한 사용자는 "탈퇴한 사용자"(닉네임을 보이지 않는다).
//     users를 메시지에 붙여 읽을 때 messages→users FK가 둘(sender_id, hidden_by)이라 힌트가 필요하다(예: users!sender_id(...)).
//   - 방 메뉴 = role button accessibilityLabel "채팅방 메뉴". 항목: "알림 끄기"/"알림 켜기", "참여자 목록", "나가기"(학생의 단체 방만).
//   - 메시지 길게 누르기(onLongPress): 항목 "신고"(남의 메시지만), "가리기"(트레이너의 자기 단체 방만).
//   - 참여자 목록 줄 = role button, 이름에 닉네임. 누르면 프로필 시트: "1:1 대화", "신고", "차단", 트레이너는 학생 줄에 "내보내기".
//     자기 자신의 시트(또는 줄)에는 이 버튼이 없다.
//   - 메뉴·시트·확인은 Alert.alert 버튼(text) 또는 화면의 role button(이름이 정확히 그 글)이다(ActionSheetIOS는 쓰지 않는다).
//     차단·나가기·가리기·내보내기는 확인 뒤에만 쓴다. 확인 버튼 이름에 그 동작 글자("차단"·"나가기"·"가리기"·"내보내기") 또는 "확인".
//   - 신고 시트: 사유 = role button(또는 radio) 이름 정확히 위 다섯 개. "기타"는 TextInput(라벨·placeholder에 "사유" 또는 "내용")에
//     글이 있어야 [신고하기](role button 이름 정확히 "신고하기")를 누를 수 있다.
//     보내면 reports insert { reporter_id: 나, target_type: "message" | "user", target_id, reason }. reason은 고른 사유 글 그대로,
//     기타는 입력한 글이 든 값. 완료 안내에 EXPO_PUBLIC_SUPPORT_EMAIL 값. 같은 대상 처리 대기 신고가 있으면(insert가 23505)
//     "이미 신고했어요".
//   - 1:1 대화 열기 = supabase.functions.invoke("open-direct-chat", { body: { user_id } }) → { ok, room_id }이면 S-21.
//     not_allowed면 "대화를 열 수 없어요". S-21에서 상대가 트레이너면 이름에 "프로필"이 든 role button → S-01(/trainer/<id>).
//     S-01 [문의하기]는 "준비 중" 그대로(63-app.test.tsx S-01이 본다).
//   - 이용 제한 중(user_restrictions에 lifted_at 없는 내 줄)이면 입력 칸 대신 "제한"이 든 안내.
// 쓰기(이 모양만. 56-static 허용 목록에 더했다)
//   - 알림 끄기·켜기: chat_members update { muted } — 내 참여 행만.
//   - 나가기: chat_members update { left_at, left_reason: "self" } — 내 단체 방 참여 행만. 그 뒤 목록(S-17)으로 간다.
//   - 내보내기: chat_members update { left_at, left_reason: "kicked" } — 그 학생의 참여 행만.
//   - 가리기: messages update { hidden_by: 나 } — 그 메시지만.
//   - 차단: blocks insert { blocker_id: 나, blocked_id }.  신고: reports insert(위).
// 대역: 표는 "지금 로그인한 사람에게 RLS가 보여 주는 행"을 매번 다시 계산한다(마이그레이션 chat_* 정책을 옮김).
import * as routerTesting from "expo-router/testing-library";
import type * as ReactNativeModule from "react-native";
import type * as FakeModuleNs from "./63-postgrest-fake";
import type { Row, Tables } from "./63-postgrest-fake";

type FakeModule = typeof FakeModuleNs;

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
const DOUBLES_KEY = "__qa84_doubles__";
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
function isDisabled(node: unknown): boolean {
  for (let n: Node | null = node as Node; n; n = n.parent) {
    const st = n.props.accessibilityState as { disabled?: boolean; busy?: boolean } | undefined;
    if (st?.disabled || st?.busy) return true;
    if (n.props.disabled === true) return true;
  }
  return false;
}
/** 요소와 그 아래의 글자·accessibilityLabel을 모두 모은다 */
function textOf(n: Node | string): string {
  if (typeof n === "string") return n;
  const label = typeof n.props.accessibilityLabel === "string" ? n.props.accessibilityLabel : "";
  return [label, ...n.children.map(textOf)].join(" ");
}
const pathname = (app: App) => app.router.getPathname();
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
async function typeInto(app: App, input: Node | undefined, value: string) {
  if (!input) throw new Error("입력 칸이 없다");
  await app.lib.fireEvent.changeText(input as never, value);
  await flush(app);
}
const lastAlertText = () =>
  alertSpies
    .flatMap((s) => s.mock.calls)
    .map((c) =>
      c
        .slice(0, 2)
        .filter((v: unknown) => typeof v === "string")
        .join(" "),
    );
function preparingShown(app: App): boolean {
  return lastAlertText().some((t) => t.includes("준비 중")) || /준비 중이에요/.test(allText(app));
}

// ---------------------------------------------------------------------------
// #84 화면 읽기 도우미
// ---------------------------------------------------------------------------

const KAKAO_LABEL = "카카오로 시작하기";
const MENU_LABEL = "채팅방 메뉴";
const REASONS = ["스팸·광고", "욕설·괴롭힘", "음란·불쾌한 내용", "플랫폼 밖 결제 유도", "기타"];
const PHOTO = /사진|이미지|갤러리|카메라|첨부/;

const invokesOf = (name: string) => d().invokes.filter((i) => i.name === name);
const writesTo = (table: string, op: string) =>
  d().writes.filter((w) => w.table === table && w.op === op);
const memberRow = (room: string, uid: string) =>
  (d().world.chat_members ?? []).find((m) => m.room_id === room && m.user_id === uid) as Row;
const messageRow = (mid: string) => (d().world.messages ?? []).find((m) => m.id === mid) as Row;

type AlertButton = { text?: string; onPress?: () => void; style?: string };
const alertCalls = () => alertSpies.flatMap((s) => s.mock.calls) as unknown[][];
/** 화면 글 + Alert 제목·본문(안내가 어디에 뜨든 읽는다) */
const noticeText = (app: App) => [allText(app), ...lastAlertText()].join("\n");

/** 화면의 role button(이름이 re에 맞는 것) 또는 가장 최근 Alert의 버튼(text가 re에 맞는 것) */
function findAction(
  app: App,
  re: RegExp,
): { kind: "screen"; node: Node } | { kind: "alert"; button: AlertButton } | null {
  const onScreen = buttons(app, re).filter((b) => !isDisabled(b));
  if (onScreen[0]) return { kind: "screen", node: onScreen[0] };
  const calls = alertCalls();
  for (let i = calls.length - 1; i >= 0; i--) {
    const list = Array.isArray(calls[i]?.[2]) ? (calls[i]?.[2] as AlertButton[]) : [];
    const hit = list.find((b) => typeof b.text === "string" && re.test(b.text));
    if (hit) return { kind: "alert", button: hit };
  }
  return null;
}
/** 마지막으로 고른 항목 직전의 Alert 개수(확인 창은 그 뒤에 뜬 것에서 찾는다) */
let alertMark = 0;
async function chooseAction(app: App, re: RegExp) {
  alertMark = alertCalls().length;
  const found = findAction(app, re);
  if (!found) throw new Error(`"${re}" 항목(화면 버튼 또는 Alert 버튼)이 없다`);
  if (found.kind === "screen") await press(app, found.node);
  else {
    await app.lib.act(async () => {
      found.button.onPress?.();
    });
    await flush(app);
  }
}
/** 지금 보이는 메뉴·시트에 그 항목이 있는가(화면 버튼 또는 이번에 뜬 Alert 버튼) */
function actionShown(app: App, re: RegExp, alertsFrom = 0): boolean {
  if (buttons(app, re).length > 0) return true;
  return alertCalls()
    .slice(alertsFrom)
    .some((c) =>
      (Array.isArray(c[2]) ? (c[2] as AlertButton[]) : []).some(
        (b) => typeof b.text === "string" && re.test(b.text),
      ),
    );
}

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
async function waitRows(app: App, count: number) {
  await app.lib.waitFor(() => expect(listRows(app).length).toBe(count), { timeout: 3000 });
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
/** 그 글이 든 메시지를 길게 누른다 */
async function longPressMessage(app: App, body: string) {
  const node = allNodes(app).find((n) =>
    n.children.some((c) => typeof c === "string" && c.includes(body)),
  );
  if (!node) throw new Error(`메시지 "${body}"가 화면에 없다`);
  await app.lib.fireEvent(node as never, "longPress");
  await flush(app);
}
async function openMenu(app: App) {
  const menu = buttons(app, MENU_LABEL)[0];
  if (!menu) throw new Error(`방 메뉴(role button "${MENU_LABEL}")가 없다`);
  await press(app, menu);
}
/** 방 메뉴 → 참여자 목록 → 그 사람 줄 */
async function openProfile(app: App, uid: string) {
  await openMenu(app);
  await chooseAction(app, /^참여자 목록$/);
  const nick = NICK[uid] as string;
  await app.lib.waitFor(() => expect(buttons(app, new RegExp(nick)).length).toBeGreaterThan(0), {
    timeout: 3000,
  });
  const row = buttons(app, new RegExp(nick)).at(-1);
  await press(app, row);
}
/** 확인 버튼을 누르기 전에는 쓰지 않는다 → 확인 */
async function confirmWith(app: App, re: RegExp) {
  const before = d().writes.length;
  const invokes = d().invokes.length;
  const mark = alertMark;
  // 확인 창: 항목을 고른 뒤 새로 뜬 Alert의 버튼, 없으면 화면에서 가장 나중에 그려진 같은 이름 버튼
  // (시트의 같은 이름 버튼이 아직 보여도 확인 창의 버튼을 누른다)
  const confirmButton = (): (() => void | Promise<void>) | null => {
    const calls = alertCalls().slice(mark);
    for (let i = calls.length - 1; i >= 0; i--) {
      const list = Array.isArray(calls[i]?.[2]) ? (calls[i]?.[2] as AlertButton[]) : [];
      const hit = list.find((b) => typeof b.text === "string" && re.test(b.text));
      if (hit) return () => app.lib.act(async () => void hit.onPress?.());
    }
    const onScreen = buttons(app, re).filter((b) => !isDisabled(b));
    const last = onScreen[onScreen.length - 1];
    return last ? () => press(app, last) : null;
  };
  await app.lib.waitFor(() => expect(confirmButton()).not.toBeNull(), { timeout: 3000 });
  expect(d().writes.slice(before)).toEqual([]);
  expect(d().invokes.length).toBe(invokes);
  await (confirmButton() as () => Promise<void>)();
  await flush(app);
}
/** 방 화면(메시지 입력과 그 글이 보이는 곳)으로 돌아간다 */
async function backToRoom(app: App, anchor: string) {
  for (let i = 0; i < 4; i++) {
    if (messageInput(app) && allText(app).includes(anchor)) return;
    const back = buttons(app, /^(뒤로 가기|닫기)$/)[0];
    if (!back) break;
    await press(app, back);
  }
  await app.lib.waitFor(() => expect(allText(app)).toContain(anchor), { timeout: 3000 });
}
/** 이전 메시지 더 불러오기를 시도한다(계약에 적은 방법 모두) */
async function loadOlder(app: App) {
  const older = buttons(app, /이전 메시지/)[0];
  if (older) {
    await press(app, older);
    return;
  }
  const list = allNodes(app).find((n) => n.props.accessibilityLabel === "메시지 목록");
  if (!list) throw new Error('메시지 목록(accessibilityLabel "메시지 목록")이 없다');
  const fire = async (event: string, ...args: unknown[]) => {
    try {
      await app.lib.act(async () => {
        app.lib.fireEvent(list as never, event, ...args);
      });
    } catch {
      // 그 이벤트를 받지 않는 목록이면 다음 방법으로
    }
    await flush(app);
  };
  const layout = { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } };
  await fire("layout", layout);
  await fire("contentSizeChange", 400, 6000);
  const scrollTo = (y: number) => ({
    nativeEvent: {
      contentOffset: { x: 0, y },
      contentSize: { width: 400, height: 6000 },
      layoutMeasurement: { width: 400, height: 800 },
      contentInset: { top: 0, left: 0, bottom: 0, right: 0 },
      zoomScale: 1,
    },
    timeStamp: Date.now(),
  });
  await fire("scroll", scrollTo(2600));
  await fire("scroll", scrollTo(0));
  await fire("scroll", scrollTo(5200));
  await fire("refresh");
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
// 20 목록
// ---------------------------------------------------------------------------

describe("#84 20 CHAT-01·DM-01·CHAT-08 S-17·T-22 채팅 목록", () => {
  it("CHAT-01·DM-01 학생: 참여 중인 단체 채팅방과 1:1 대화가 마지막 메시지가 새로운 순으로 보이고, 나간 단체 채팅방은 없다", async () => {
    const app = await login(ME);
    await openChatTab(app);
    await waitRows(app, 4);
    const rows = listRows(app).map(textOf);
    const order = [NAME.TRAINER, NICK[G1] as string, NAME.TRAINER2, "탈퇴한 사용자"];
    expect(rows.map((t) => order.findIndex((n) => t.includes(n)))).toEqual([0, 1, 2, 3]);
    // 나간 단체 채팅방(윤가람)·그 방 메시지는 없다
    expect(allText(app)).not.toContain(M.x1);
    expect(rows.filter((t) => t.includes("단체"))).toHaveLength(1);
  });

  it("CHAT-01·DM-01 줄마다 단체/1:1 구분, 이름, 마지막 메시지 앞부분, 시각이 있다", async () => {
    const app = await login(ME);
    await openChatTab(app);
    await waitRows(app, 4);
    const TIME = /\d{1,2}:\d{2}|\d{1,2}월\s?\d{1,2}일|어제|\d{1,2}[./]\s?\d{1,2}/;
    const cases: [string | RegExp, string, string][] = [
      [NAME.TRAINER, "단체", M.r6],
      [NICK[G1] as string, "1:1", M.d2],
      [/윤가람/, "1:1", M.t2],
      ["탈퇴한 사용자", "1:1", M.w1],
    ];
    for (const [name, kind, last] of cases) {
      const row = rowOf(app, name);
      expect(row).toBeDefined();
      const t = textOf(row as Node);
      expect(t).toContain(kind);
      expect(t).toContain(last.slice(0, 6));
      expect(t).toMatch(TIME);
    }
    // 탈퇴한 상대의 닉네임은 보이지 않는다
    expect(allText(app)).not.toContain(NICK[WD]);
  });

  it("CHAT-08 알림을 끈 방(새벽감성 1:1)에만 '알림 끔' 표시가 있다", async () => {
    const app = await login(ME);
    await openChatTab(app);
    await waitRows(app, 4);
    expect(textOf(rowOf(app, NICK[G1] as string) as Node)).toContain("알림 끔");
    for (const name of [NAME.TRAINER, NAME.TRAINER2, "탈퇴한 사용자"]) {
      expect(textOf(rowOf(app, name) as Node)).not.toContain("알림 끔");
    }
  });

  it("CHAT-01·DM-01 트레이너(T-22): 자기 단체 채팅방과 문의 1:1 대화가 보인다", async () => {
    const app = await login(TRAINER);
    await openChatTab(app);
    await waitRows(app, 2);
    const rows = listRows(app).map(textOf);
    expect(rows[0]).toContain(NAME.TRAINER);
    expect(rows[0]).toContain("단체");
    expect(rows[1]).toContain(NICK[Q]);
    expect(rows[1]).toContain("1:1");
  });

  it("CHAT-01 학생 빈 화면: 방이 없으면 단체 채팅방·수강권 안내가 보인다", async () => {
    const app = await login(NEWBIE);
    await openChatTab(app);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/단체 채팅방/), { timeout: 3000 });
    expect(allText(app)).toMatch(/수강권/);
    expect(listRows(app)).toHaveLength(0);
  });

  it("CHAT-01 트레이너 빈 화면: 방이 없으면 단체 채팅방 안내가 보인다", async () => {
    const app = await login(T_EMPTY);
    await openChatTab(app);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/단체 채팅방/), { timeout: 3000 });
    expect(listRows(app)).toHaveLength(0);
  });

  it("CHAT-01 채팅 탭은 '준비 중' 안내가 아니다(데이터를 쓰지 않는다)", async () => {
    const app = await login(ME);
    await openChatTab(app);
    await waitRows(app, 4);
    expect(preparingShown(app)).toBe(false);
    expect(d().writes).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 21 메시지·이름
// ---------------------------------------------------------------------------

describe("#84 21 CHAT-04·AUTH-06·AUTH-08 메시지 50개·이전 메시지·보낸 사람 이름", () => {
  it("CHAT-04 처음 읽기는 최신 50개이고, 위로 올리면 이전 메시지(01~05)를 더 불러온다", async () => {
    const app = await login(ME, { manyMessages: true });
    // 목록 미리보기 읽기는 세지 않는다: 방에 들어간 뒤의 읽기만 본다
    await openChatTab(app);
    await app.lib.waitFor(() => expect(rowOf(app, NAME.TRAINER)).toBeDefined(), { timeout: 3000 });
    await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
    const readsFrom = d().messageReads.length;
    await press(app, rowOf(app, NAME.TRAINER));
    await app.lib.waitFor(() => expect(allText(app)).toContain(manyBody(MANY)), { timeout: 3000 });
    const newest50 = Array.from({ length: 50 }, (_, k) => manyId(MANY - k)).sort();
    const isGroupMsg = (x: string) => /^00000000-0000-4084-8084-0000000010\d\d$/.test(x);
    const reads = () =>
      d()
        .messageReads.slice(readsFrom)
        .map((ids) => ids.filter(isGroupMsg))
        .filter((ids) => ids.length > 0);
    await app.lib.waitFor(() => expect(reads().length).toBeGreaterThan(0), { timeout: 3000 });
    // 이 방의 처음 읽기 = 최신 50개
    expect(reads().some((ids) => [...ids].sort().join() === newest50.join())).toBe(true);
    const oldest = [1, 2, 3, 4, 5].map(manyId);
    expect(reads().some((ids) => oldest.some((o) => ids.includes(o)))).toBe(false);
    await loadOlder(app);
    await app.lib.waitFor(
      () => expect(reads().some((ids) => oldest.every((o) => ids.includes(o)))).toBe(true),
      { timeout: 3000 },
    );
  });

  it("AUTH-06·AUTH-08 트레이너 메시지에는 '트레이너' 표시, 탈퇴한 사용자는 '탈퇴한 사용자'(닉네임 없음)", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    const text = allText(app);
    for (const body of [M.r1, M.r2, M.r3, M.r4, M.r5, M.r6]) expect(text).toContain(body);
    expect(text).toContain("트레이너");
    expect(text).toMatch(new RegExp(`${NICK[TRAINER]}|${NAME.TRAINER}`));
    expect(text).toContain(NICK[G1]);
    expect(text).toContain("탈퇴한 사용자");
    expect(text).not.toContain(NICK[WD]);
  });

  it("CHAT-03 나가기 전에 읽을 수 없는 메시지는 없다: 1:1 대화(새벽감성)도 같은 방식으로 열린다", async () => {
    const app = await login(ME);
    await openRoom(app, NICK[G1] as string, M.d2);
    expect(allText(app)).toContain(M.d1);
    expect(allText(app)).not.toContain(M.r6);
  });
});

// ---------------------------------------------------------------------------
// 22 실시간
// ---------------------------------------------------------------------------

describe("#84 22 CHAT-04·DM-04 실시간 수신", () => {
  it("CHAT-04 방을 열어 둔 동안 다른 사람이 보낸 메시지가 다시 열지 않아도 붙는다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    await app.lib.waitFor(
      () =>
        expect(
          d().subs.some(
            (s) =>
              s.active &&
              (s.filter.table ?? "messages") === "messages" &&
              (!s.filter.filter || s.filter.filter === `room_id=eq.${ROOM.RG}`),
          ),
        ).toBe(true),
      { timeout: 3000 },
    );
    const row = message(id(901), ROOM.RG, G2, "실시간으로 온 메시지", "2026-11-23T12:00:00");
    await app.lib.act(async () => {
      d().world.messages?.push(row);
      deliverInsert(row);
    });
    await flush(app);
    await app.lib.waitFor(() => expect(allText(app)).toContain("실시간으로 온 메시지"), {
      timeout: 3000,
    });
  });

  it("DM-04 1:1 대화에서도 상대 메시지가 실시간으로 붙는다", async () => {
    const app = await login(ME);
    await openRoom(app, NICK[G1] as string, M.d2);
    const row = message(id(902), ROOM.DM_G1, G1, "1:1 실시간 메시지", "2026-11-23T12:00:00");
    await app.lib.act(async () => {
      d().world.messages?.push(row);
      deliverInsert(row);
    });
    await flush(app);
    await app.lib.waitFor(() => expect(allText(app)).toContain("1:1 실시간 메시지"), {
      timeout: 3000,
    });
  });

  it("CHAT-04 내가 보낸 메시지는 바로 보이고, 실시간으로 다시 와도 한 번만 보인다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    await typeInto(app, messageInput(app), "  제가 보낸 새 글  ");
    await press(app, sendButton(app));
    await app.lib.waitFor(() => expect(allText(app)).toContain("제가 보낸 새 글"), {
      timeout: 3000,
    });
    await flush(app);
    await flush(app);
    expect(allText(app).split("제가 보낸 새 글").length - 1).toBe(1);
    const sent = invokesOf("send-message");
    expect(sent).toHaveLength(1);
    const body = sent[0]?.body as { room_id?: string; body?: string };
    expect(body.room_id).toBe(ROOM.RG);
    expect(String(body.body).trim()).toBe("제가 보낸 새 글");
    // 앱은 messages를 insert하지 않는다(보내기는 서버 함수)
    expect(writesTo("messages", "insert")).toEqual([]);
  });

  it("CHAT-04 방을 떠나면 구독을 끊는다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    await app.lib.waitFor(() => expect(d().subs.some((s) => s.active)).toBe(true), {
      timeout: 3000,
    });
    await openChatTab(app);
    await app.lib.waitFor(() => expect(d().subs.some((s) => s.active)).toBe(false), {
      timeout: 3000,
    });
  });
});

// ---------------------------------------------------------------------------
// 23 보내기
// ---------------------------------------------------------------------------

describe("#84 23 CHAT-05·DM-04 보내기", () => {
  it("CHAT-05 사진 보내기 버튼이 없다(단체·1:1)", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    expect(buttons(app, PHOTO)).toEqual([]);
    await openRoom(app, NICK[G1] as string, M.d2);
    expect(buttons(app, PHOTO)).toEqual([]);
  });

  it("CHAT-05 공백뿐이거나 1000자를 넘는 글은 보낼 수 없고, 1000자는 보낼 수 있다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    expect(messageInput(app)).toBeDefined();
    await typeInto(app, messageInput(app), "   \n ");
    expect(isDisabled(sendButton(app))).toBe(true);
    await typeInto(app, messageInput(app), "가".repeat(1001));
    expect(isDisabled(sendButton(app))).toBe(true);
    await press(app, sendButton(app));
    expect(invokesOf("send-message")).toEqual([]);
    await typeInto(app, messageInput(app), "가".repeat(1000));
    expect(isDisabled(sendButton(app))).toBe(false);
  });

  it("DM-04 보내기에 실패하면(네트워크) 쓴 글이 남고 안내가 보인다", async () => {
    const app = await login(ME);
    await openRoom(app, NICK[G1] as string, M.d2);
    d().invokeError = "network";
    await typeInto(app, messageInput(app), "실패할 글");
    await press(app, sendButton(app));
    await app.lib.waitFor(() => expect(noticeText(app)).toMatch(/못했|실패|보내지|다시/), {
      timeout: 3000,
    });
    expect(messageInput(app)?.props.value).toBe("실패할 글");
  });

  it("ADM-04 보낼 때 이용 제한(restricted)이면 쓴 글이 남고 '제한' 안내가 보인다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    d().world.user_restrictions?.push({
      id: id(951),
      user_id: ME,
      reason: "qa84",
      restricted_by: id(99),
      lifted_at: null,
      lifted_by: null,
      created_at: kst("2026-11-23T11:59:00"),
    });
    await typeInto(app, messageInput(app), "제한 중에 쓴 글");
    await press(app, sendButton(app));
    await app.lib.waitFor(() => expect(noticeText(app)).toMatch(/제한/), { timeout: 3000 });
    expect(messageInput(app)?.props.value).toBe("제한 중에 쓴 글");
  });

  it("ADM-04 이용 제한 중이면 방을 열 때 입력 칸 대신 제한 안내가 보인다", async () => {
    d().world = buildWorld();
    d().world.user_restrictions?.push({
      id: id(952),
      user_id: ME,
      reason: "qa84",
      restricted_by: id(99),
      lifted_at: null,
      lifted_by: null,
      created_at: kst("2026-11-22T10:00:00"),
    });
    const app = await login(ME, { keepWorld: true });
    await openRoom(app, NAME.TRAINER, M.r6);
    expect(messageInput(app)).toBeUndefined();
    expect(sendButton(app)).toBeUndefined();
    expect(allText(app)).toMatch(/제한/);
  });
});

// ---------------------------------------------------------------------------
// 24 메시지 신고
// ---------------------------------------------------------------------------

async function pickReason(app: App, reason: string) {
  const re = new RegExp(`^${reason}$`);
  await app.lib.waitFor(
    () =>
      expect(
        buttons(app, re).length + app.screen.queryAllByRole("radio", { name: re }).length,
      ).toBeGreaterThan(0),
    { timeout: 3000 },
  );
  const node = buttons(app, re)[0] ?? app.screen.queryAllByRole("radio", { name: re })[0];
  await press(app, node);
}
const submitReport = (app: App) => buttons(app, /^신고하기$/)[0];

describe("#84 24 CHAT-07·DM-05·DM-07 메시지 신고", () => {
  it("CHAT-07·DM-07 남의 메시지를 길게 눌러 신고: 사유 다섯 개, 고르면 reports(message) 한 줄, 완료 안내에 문의처 이메일", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    await longPressMessage(app, M.r3);
    await chooseAction(app, /^신고$/);
    for (const reason of REASONS) {
      const re = new RegExp(`^${reason}$`);
      expect(
        buttons(app, re).length + app.screen.queryAllByRole("radio", { name: re }).length,
      ).toBeGreaterThan(0);
    }
    await pickReason(app, "스팸·광고");
    await press(app, submitReport(app));
    await app.lib.waitFor(() => expect(writesTo("reports", "insert")).toHaveLength(1), {
      timeout: 3000,
    });
    const payload = writesTo("reports", "insert")[0]?.payload as Row | Row[];
    const row = (Array.isArray(payload) ? payload[0] : payload) as Row;
    expect(row).toMatchObject({
      reporter_id: ME,
      target_type: "message",
      target_id: MID.r3,
      reason: "스팸·광고",
    });
    await app.lib.waitFor(() => expect(noticeText(app)).toContain(SUPPORT_EMAIL), {
      timeout: 3000,
    });
  });

  it("DM-05 기타는 직접 입력해야 보낼 수 있고, 입력한 글이 사유에 들어간다", async () => {
    const app = await login(ME);
    await openRoom(app, NICK[G1] as string, M.d2);
    await longPressMessage(app, M.d1);
    await chooseAction(app, /^신고$/);
    await pickReason(app, "기타");
    expect(submitReport(app)).toBeDefined();
    expect(isDisabled(submitReport(app))).toBe(true);
    const input = textInputs(app, /사유|내용/)[0];
    expect(input).toBeDefined();
    await typeInto(app, input, "   ");
    expect(isDisabled(submitReport(app))).toBe(true);
    await typeInto(app, input, "같은 글을 계속 보내요");
    expect(isDisabled(submitReport(app))).toBe(false);
    await press(app, submitReport(app));
    await app.lib.waitFor(() => expect(writesTo("reports", "insert")).toHaveLength(1), {
      timeout: 3000,
    });
    const payload = writesTo("reports", "insert")[0]?.payload as Row | Row[];
    const row = (Array.isArray(payload) ? payload[0] : payload) as Row;
    expect(row).toMatchObject({ reporter_id: ME, target_type: "message", target_id: MID.d1 });
    expect(String(row.reason)).toContain("같은 글을 계속 보내요");
  });

  it("CHAT-07 같은 대상에 처리 대기 신고가 있으면 '이미 신고했어요'가 보이고 새 신고가 생기지 않는다", async () => {
    d().world = buildWorld();
    d().world.reports?.push({
      id: id(961),
      reporter_id: ME,
      target_type: "message",
      target_id: MID.r3,
      reason: "스팸·광고",
      status: "open",
      handled_by: null,
      created_at: kst("2026-11-23T11:30:00"),
    });
    const app = await login(ME, { keepWorld: true });
    await openRoom(app, NAME.TRAINER, M.r6);
    await longPressMessage(app, M.r3);
    await chooseAction(app, /^신고$/);
    // 미리 알려도 되고(시트를 열 때), 사유를 골라 보낸 뒤 알려도 된다
    if (!noticeText(app).includes("이미 신고했어요")) {
      await pickReason(app, "욕설·괴롭힘");
      await press(app, submitReport(app));
    }
    await app.lib.waitFor(() => expect(noticeText(app)).toContain("이미 신고했어요"), {
      timeout: 3000,
    });
    expect((d().world.reports ?? []).filter((r) => r.target_id === MID.r3)).toHaveLength(1);
  });

  it("CHAT-07 내 메시지를 길게 눌러도 신고가 없다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    const alerts = alertCalls().length;
    await longPressMessage(app, M.r4);
    expect(actionShown(app, /^신고$/, alerts)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 25 프로필 시트 신고·차단
// ---------------------------------------------------------------------------

describe("#84 25 CHAT-07·DM-05 프로필 시트 신고·차단", () => {
  it("CHAT-07 프로필 시트에서 사용자를 신고하면 target_type = user 신고가 생긴다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    await openProfile(app, G2);
    await chooseAction(app, /^신고$/);
    await pickReason(app, "욕설·괴롭힘");
    await press(app, submitReport(app));
    await app.lib.waitFor(() => expect(writesTo("reports", "insert")).toHaveLength(1), {
      timeout: 3000,
    });
    const payload = writesTo("reports", "insert")[0]?.payload as Row | Row[];
    expect((Array.isArray(payload) ? payload[0] : payload) as Row).toMatchObject({
      reporter_id: ME,
      target_type: "user",
      target_id: G2,
      reason: "욕설·괴롭힘",
    });
  });

  it("DM-05 차단하면(확인 뒤) blocks 한 줄이 생기고 그 사람의 메시지가 방에서 사라진다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    expect(allText(app)).toContain(M.r3);
    await openProfile(app, BL);
    await chooseAction(app, /^차단$/);
    await confirmWith(app, /차단|확인/);
    await app.lib.waitFor(() => expect(writesTo("blocks", "insert")).toHaveLength(1), {
      timeout: 3000,
    });
    const payload = writesTo("blocks", "insert")[0]?.payload as Row | Row[];
    expect((Array.isArray(payload) ? payload[0] : payload) as Row).toEqual({
      blocker_id: ME,
      blocked_id: BL,
    });
    await backToRoom(app, M.r6);
    await app.lib.waitFor(() => expect(allText(app)).not.toContain(M.r3), { timeout: 3000 });
    expect(allText(app)).toContain(M.r5);
  });

  // 다른 기기에서 이미 차단해 blocks insert가 23505(unique)로 실패해도 차단된 것으로 보고 메시지를 가린다(실패 안내 없음)
  it("DM-05 이미 같은 차단 행이 있어(23505) insert가 실패해도 차단된 것으로 보고 그 사람의 메시지가 사라진다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    expect(allText(app)).toContain(M.r3);
    // 방을 연 뒤 다른 기기에서 차단했다
    (d().world.blocks ??= []).push({
      id: id(9840),
      blocker_id: ME,
      blocked_id: BL,
      created_at: new Date().toISOString(),
    });
    await openProfile(app, BL);
    await chooseAction(app, /^차단$/);
    const alerts = alertCalls().length;
    await confirmWith(app, /차단|확인/);
    await app.lib.waitFor(() => expect(writesTo("blocks", "insert")).toHaveLength(1), {
      timeout: 3000,
    });
    expect((d().world.blocks ?? []).filter((b) => b.blocked_id === BL)).toHaveLength(1);
    await backToRoom(app, M.r6);
    await app.lib.waitFor(() => expect(allText(app)).not.toContain(M.r3), { timeout: 3000 });
    expect(allText(app)).toContain(M.r5);
    // 실패 안내(Alert "…하지 못했어요")가 뜨지 않았다
    expect(
      alertCalls()
        .slice(alerts)
        .some((c) => /하지 못했어요/.test(String(c[0]))),
    ).toBe(false);
  });

  it("CHAT-07 내 프로필 시트에는 1:1 대화·신고·차단 버튼이 없다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    const alerts = alertCalls().length;
    await openProfile(app, ME);
    for (const re of [/^1:1 대화$/, /^신고$/, /^차단$/])
      expect(actionShown(app, re, alerts)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 26 알림 끄기·켜기
// ---------------------------------------------------------------------------

describe("#84 26 CHAT-08·DM-06 알림 끄기·켜기", () => {
  it("CHAT-08 단체 방 메뉴 '알림 끄기'가 내 참여 행 muted를 true로 바꾸고 목록에 '알림 끔'이 붙는다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    await openMenu(app);
    await chooseAction(app, /^알림 끄기$/);
    await app.lib.waitFor(() => expect(memberRow(ROOM.RG, ME).muted).toBe(true), {
      timeout: 3000,
    });
    const updates = writesTo("chat_members", "update");
    expect(updates).toHaveLength(1);
    expect(updates[0]?.payload).toEqual({ muted: true });
    // 다른 사람의 행은 그대로
    expect(memberRow(ROOM.RG, G1).muted).toBe(false);
    await openChatTab(app);
    await app.lib.waitFor(
      () => expect(textOf(rowOf(app, NAME.TRAINER) as Node)).toContain("알림 끔"),
      { timeout: 3000 },
    );
  });

  it("DM-06 알림을 끈 1:1 대화 메뉴에는 '알림 켜기'가 있고 누르면 muted false, 목록 표시가 사라진다", async () => {
    const app = await login(ME);
    await openRoom(app, NICK[G1] as string, M.d2);
    await openMenu(app);
    await chooseAction(app, /^알림 켜기$/);
    await app.lib.waitFor(() => expect(memberRow(ROOM.DM_G1, ME).muted).toBe(false), {
      timeout: 3000,
    });
    expect(writesTo("chat_members", "update")[0]?.payload).toEqual({ muted: false });
    await openChatTab(app);
    await app.lib.waitFor(
      () => expect(textOf(rowOf(app, NICK[G1] as string) as Node)).not.toContain("알림 끔"),
      { timeout: 3000 },
    );
  });
});

// ---------------------------------------------------------------------------
// 27 나가기
// ---------------------------------------------------------------------------

describe("#84 27 CHAT-03 나가기", () => {
  it("CHAT-03 학생이 단체 방에서 나가기(확인 뒤)를 하면 left_reason = self가 되고 목록에서 사라진다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    await openMenu(app);
    await chooseAction(app, /^나가기$/);
    await confirmWith(app, /나가기|확인/);
    await app.lib.waitFor(() => expect(memberRow(ROOM.RG, ME).left_reason).toBe("self"), {
      timeout: 3000,
    });
    expect(memberRow(ROOM.RG, ME).left_at).toEqual(expect.any(String));
    const updates = writesTo("chat_members", "update");
    expect(updates).toHaveLength(1);
    expect(Object.keys(updates[0]?.payload as Row).sort()).toEqual(["left_at", "left_reason"]);
    await app.lib.waitFor(() => expect(listRows(app).length).toBe(3), { timeout: 3000 });
    expect(rowOf(app, NAME.TRAINER)).toBeUndefined();
  });

  it("CHAT-03 1:1 대화 메뉴에는 나가기가 없다", async () => {
    const app = await login(ME);
    await openRoom(app, NICK[G1] as string, M.d2);
    const alerts = alertCalls().length;
    const menu = buttons(app, MENU_LABEL)[0];
    if (menu) await press(app, menu);
    expect(actionShown(app, /^나가기$/, alerts)).toBe(false);
  });

  it("CHAT-03 트레이너의 단체 방 메뉴에는 나가기가 없다", async () => {
    const app = await login(TRAINER);
    await openRoom(app, NAME.TRAINER, M.r6);
    const alerts = alertCalls().length;
    await openMenu(app);
    expect(actionShown(app, /^나가기$/, alerts)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 28 1:1 대화 열기
// ---------------------------------------------------------------------------

describe("#84 28 DM-01·DM-03 1:1 대화 열기", () => {
  it("DM-03 참여자 목록 → 새벽감성 프로필 → [1:1 대화]가 open-direct-chat을 부르고 그 대화(S-21)가 열린다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    await openProfile(app, G1);
    await chooseAction(app, /^1:1 대화$/);
    await app.lib.waitFor(() => expect(invokesOf("open-direct-chat")).toHaveLength(1), {
      timeout: 3000,
    });
    expect(invokesOf("open-direct-chat")[0]?.body).toEqual({ user_id: G1 });
    await app.lib.waitFor(() => expect(allText(app)).toContain(M.d1), { timeout: 3000 });
    expect(messageInput(app)).toBeDefined();
  });

  it("DM-01 학생 → 트레이너: [1:1 대화]로 새 대화가 열리고 상단 프로필 버튼이 S-01(/trainer/<id>)로 간다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    await openProfile(app, TRAINER);
    await chooseAction(app, /^1:1 대화$/);
    await app.lib.waitFor(() => expect(invokesOf("open-direct-chat")).toHaveLength(1), {
      timeout: 3000,
    });
    expect(invokesOf("open-direct-chat")[0]?.body).toEqual({ user_id: TRAINER });
    await app.lib.waitFor(() => expect(buttons(app, /프로필/).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    await press(app, buttons(app, /프로필/)[0]);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(`/trainer/${TRAINER}`), {
      timeout: 3000,
    });
  });

  it("DM-01 목록의 트레이너 1:1 대화(윤가람)에서도 상단 프로필 버튼이 S-01로 간다", async () => {
    const app = await login(ME);
    await openRoom(app, /윤가람/, M.t2);
    await press(app, buttons(app, /프로필/)[0]);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(`/trainer/${TRAINER2}`), {
      timeout: 3000,
    });
  });

  it("DM-03 not_allowed면 '대화를 열 수 없어요' 안내가 보이고 대화가 열리지 않는다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    await openProfile(app, G2);
    await chooseAction(app, /^1:1 대화$/);
    await app.lib.waitFor(() => expect(noticeText(app)).toContain("대화를 열 수 없어요"), {
      timeout: 3000,
    });
    expect(invokesOf("open-direct-chat")[0]?.body).toEqual({ user_id: G2 });
  });

  it("DM-01 상대가 학생인 1:1 대화(새벽감성)에는 프로필(S-01) 버튼이 없다", async () => {
    const app = await login(ME);
    await openRoom(app, NICK[G1] as string, M.d2);
    expect(buttons(app, /프로필/).filter((b) => !/메뉴/.test(textOf(b)))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 29 가리기
// ---------------------------------------------------------------------------

describe("#84 29 CHAT-06 가리기", () => {
  it("CHAT-06 트레이너가 자기 단체 방 메시지를 가리면(확인 뒤) hidden_by가 채워지고 '가린 메시지'로 보인다. 학생이 다시 열면 없다", async () => {
    const app = await login(TRAINER);
    await openRoom(app, NAME.TRAINER, M.r6);
    await longPressMessage(app, M.r5);
    await chooseAction(app, /^가리기$/);
    await confirmWith(app, /가리기|확인/);
    await app.lib.waitFor(() => expect(messageRow(MID.r5).hidden_by).toBe(TRAINER), {
      timeout: 3000,
    });
    const updates = writesTo("messages", "update");
    expect(updates).toHaveLength(1);
    expect(updates[0]?.payload).toEqual({ hidden_by: TRAINER });
    expect(messageRow(MID.r6).hidden_by).toBeNull();
    await app.lib.waitFor(() => expect(allText(app)).toContain("가린 메시지"), { timeout: 3000 });

    await stopApp();
    const student = await login(G1, { keepWorld: true });
    await openRoom(student, NAME.TRAINER, M.r6);
    expect(allText(student)).not.toContain(M.r5);
    expect(allText(student)).not.toContain("가린 메시지");
  });

  it("CHAT-06 학생 화면에는 가리기가 없다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    const alerts = alertCalls().length;
    await longPressMessage(app, M.r5);
    expect(actionShown(app, /^가리기$/, alerts)).toBe(false);
  });

  it("CHAT-06 트레이너의 1:1 대화에는 가리기가 없다", async () => {
    const app = await login(TRAINER);
    await openRoom(app, NICK[Q] as string, M.q1);
    const alerts = alertCalls().length;
    await longPressMessage(app, M.q1);
    expect(actionShown(app, /^가리기$/, alerts)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 30 내보내기
// ---------------------------------------------------------------------------

describe("#84 30 CHAT-06 내보내기", () => {
  it("CHAT-06 트레이너가 참여자를 내보내면(확인 뒤) left_reason = kicked가 되고 그 학생의 목록에서 방이 사라진다", async () => {
    const app = await login(TRAINER);
    await openRoom(app, NAME.TRAINER, M.r6);
    await openProfile(app, G2);
    await chooseAction(app, /^내보내기$/);
    await confirmWith(app, /내보내기|확인/);
    await app.lib.waitFor(() => expect(memberRow(ROOM.RG, G2).left_reason).toBe("kicked"), {
      timeout: 3000,
    });
    expect(memberRow(ROOM.RG, G2).left_at).toEqual(expect.any(String));
    const updates = writesTo("chat_members", "update");
    expect(updates).toHaveLength(1);
    expect(Object.keys(updates[0]?.payload as Row).sort()).toEqual(["left_at", "left_reason"]);
    expect(memberRow(ROOM.RG, G1).left_at).toBeNull();

    await stopApp();
    const student = await login(G2, { keepWorld: true });
    await openChatTab(student);
    await student.lib.waitFor(() => expect(loadingShown(student)).toBe(false), { timeout: 3000 });
    expect(rowOf(student, NAME.TRAINER)).toBeUndefined();
  });

  it("CHAT-06 트레이너 자신의 프로필 시트에는 내보내기가 없다", async () => {
    const app = await login(TRAINER);
    await openRoom(app, NAME.TRAINER, M.r6);
    const alerts = alertCalls().length;
    await openProfile(app, TRAINER);
    expect(actionShown(app, /^내보내기$/, alerts)).toBe(false);
  });

  it("CHAT-06 학생의 프로필 시트에는 내보내기가 없다", async () => {
    const app = await login(ME);
    await openRoom(app, NAME.TRAINER, M.r6);
    const alerts = alertCalls().length;
    await openProfile(app, G2);
    expect(actionShown(app, /^내보내기$/, alerts)).toBe(false);
    expect(actionShown(app, /^1:1 대화$/, alerts)).toBe(true);
  });
});
