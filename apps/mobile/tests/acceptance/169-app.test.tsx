// #169 앱 안 탈퇴(AUTH-07·AUTH-08) 인수 테스트(QA) — 렌더 테스트. 완료 조건 1~4, 16(애플 창 없이 탈퇴하는 계정).
// 근거: 이슈 #169 완료 조건 1~4·16(기획), 팀장 결정 T1·T6(추천 A), 문서 PR #170 docs/screens.md C-07·C-08 #169 줄,
//   docs/tech-stack.md 3.12, PRD AUTH-07, AUTH-08. 세계(사람·수강·숙제·채팅)와 대역은 134-app.test.tsx와 같다(그 파일에서 가져와 더했다).
// PM 결정 대기 P1(보관 기간): 답이 없어 추천 A(6개월 그대로 + C-08 안내)로 썼다. B(30일)로 정해지면 QA가 고친다(삭제 예정일·"6개월").
// 애플로 로그인한 계정의 확인 창·authorizationCode 전달·창 취소(완료 조건 14)는 #163(PR #167) 머지 뒤 더한다.
//   여기서는 #163 없이 판정할 수 있는 것만: 카카오·구글·이메일 계정은 애플 창을 띄우지 않고 코드 없이 탈퇴한다(완료 조건 16).
//
// 화면 모양은 디자인이 아직 정하지 않았다. 이 파일은 완료 조건에 적힌 접근성 이름·문구·흐름·호출만 판정한다.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(화면을 찾는 방법·외부 경계). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// - 진입: role button, 이름 정확히 "탈퇴하기". S-19·T-23에서는 [로그아웃] 아래(화면 순서로 [로그아웃] 뒤)에 있다.
//   승인 전(pending)·거절(rejected) 트레이너 화면(T-02, 이슈의 "준비 중" 화면)에도 있다. 누르면 C-08이 열린다(바로 탈퇴하지 않는다).
// - C-08: 쌓이는 화면(stack)이다. 열리면 앞 화면의 [탈퇴하기]는 가려지고(aria-hidden), C-08의 [탈퇴하기](danger) 하나만 보인다.
//   삭제 예정일은 오늘(Asia/Seoul) 기준 6개월 뒤 날짜를 "2027년 5월 23일"·"2027. 5. 23."·"2027.05.23" 같은 꼴로 보인다.
//   안내 글: 보관 기간 "6개월", 지우는 것("계정 정보"·"닉네임"·"프로필 사진"·"영상"), 남는 것("메시지"·"후기"는 "탈퇴한 사용자"로
//   보이다 삭제일에 지움, "결제"·"정산" 기록은 "법"정 기간), "수강권"이 끝난다("끝나"·"종료"), "되돌릴 수 없"고 같은 계정으로
//   "다시 가입"할 수 없다.
// - C-08 [탈퇴하기] 한 번 → supabase.functions.invoke("delete-account", { body }) 한 번(확인 창 없음, 문서 "한 번으로 탈퇴").
//   body는 {} (카카오·구글·이메일). 다른 사용자 id 같은 키를 넣지 않는다. 애플 계정이면 { apple_authorization_code }(#163 뒤 판정).
//   끝날 때까지 다시 눌러도 다시 부르지 않는다.
// - 성공({ ok: true }): 이 기기 로그아웃(AuthProvider.signOut — auth.signOut) → C-02("카카오로 시작하기"),
//   "탈퇴했어요"가 화면 글 또는 Alert로 보인다.
// - 실패(오류 응답·네트워크 오류): C-08에 남고 "탈퇴하지 못했어요. 다시 시도해 주세요."가 화면 글 또는 Alert로 보인다.
//   로그아웃하지 않는다. [탈퇴하기]를 다시 누를 수 있다.
// - 탈퇴한 계정(users.status = withdrawn)으로 로그인: 역할 화면·"이 역할 화면은 준비 중이에요" 대신 "탈퇴한 계정이에요" 화면.
//   삭제 예정일(user_account_records.purge_after, 본인 읽기 가능)의 날짜, 문의처(EXPO_PUBLIC_SUPPORT_EMAIL 값 그대로),
//   role button "로그아웃"(누르면 로그아웃 — 확인 창 "로그아웃할까요?"가 있으면 그 [로그아웃]까지). 탭바 없음.
// - 애플 확인 창: expo-apple-authentication의 signInAsync·refreshAsync. 카카오·구글·이메일 계정은 부르지 않는다.
import * as routerTesting from "expo-router/testing-library";
import type * as ReactModule from "react";
import type * as ReactNativeModule from "react-native";
import type * as FakeModuleNs from "./63-postgrest-fake";
import type * as LinkFakeModuleNs from "./148-link-fake";
import type { Row, Tables } from "./63-postgrest-fake";

type FakeModule = typeof FakeModuleNs;
type LinkFakeModule = typeof LinkFakeModuleNs;

jest.mock("@supabase/supabase-js", () => mockSupabaseModule());
jest.mock("expo-web-browser", () => mockWebBrowserModule());
jest.mock("expo-auth-session", () => mockAuthSessionModule());
jest.mock("expo-secure-store", () => mockSecureStoreModule());
jest.mock("@react-native-async-storage/async-storage", () => mockAsyncStorageModule());
jest.mock("expo-video", () => mockExpoVideoModule());
// expo-notifications·expo-device는 #85에서 개발이 설치한다. 설치 전에도 이 파일이 돌도록 virtual로 둔다(설치 뒤에도 이 대역을 쓴다).
jest.mock("expo-notifications", () => mockNotificationsModule(), { virtual: true });
jest.mock("expo-device", () => ({ isDevice: true, osName: "iOS", deviceType: 1 }), {
  virtual: true,
});
// #169: 애플 확인 창(expo-apple-authentication)은 #163에서 설치된다. 설치 전에도 돌도록 virtual로 두고, 부르면 기록한다.
jest.mock("expo-apple-authentication", () => mockAppleAuthenticationModule(), { virtual: true });

process.env.TZ = "UTC";

// ---------------------------------------------------------------------------
// 시각: 2026-11-23(월) 12:00 KST (#71·#76과 같다)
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

const TRAINER = "0f83a0a0-0000-4000-8000-0000000qa083";
const TRAINER2 = "0f83a0a0-0000-4000-8000-0000000qa084";
const TRAINER_NAME = "한소리";
const TRAINER2_NAME = "윤가람";
const id = (n: number) => `00000000-0000-4083-8083-${String(n).padStart(12, "0")}`;
const S = { S1: id(1), G1: id(2), G2: id(3), G3: id(4) } as const;
const NICK: Record<string, string> = {
  [S.S1]: "민트초코",
  [S.G1]: "새벽감성",
  [S.G2]: "봄바람",
  [S.G3]: "여름밤",
};
const GC = id(20);
const TK = { S1: id(31), G1: id(32), G2: id(33), G3: id(34) } as const;
const E = { S1: id(41), G1: id(42), G2: id(43), G3: id(44) } as const;
const P = { PRIVATE8: id(51), GROUP8: id(52) } as const;
const SS = {
  PAST_S1: id(101), // 민트초코 1:1 11/16(월) 18:00 출석 — HW_A
  PAST_GROUP: id(102), // 그룹 11/21(토) 19:00 — HW_B
  TODAY_GROUP: id(103), // 그룹 오늘 19:00
  NEXT_S1: id(104), // 민트초코 11/26(목) 19:00
} as const;
const HW = { A: id(201), B: id(202) } as const;
const HW_TITLE = { A: "호흡 — 4초 들숨, 8초 날숨", B: "‘봄날’ 1절 가사 발음" } as const;
/** 연습 영상(모두 ready) */
const VID = {
  PV1: id(311), // 민트초코 SUB_A1 1:30
  PV2: id(312), // 민트초코 SUB_A2 1:15
  PV3: id(313), // 민트초코 SUB_A3 1:00
  PG1A: id(314), // 새벽감성 SUB_B1A 1:20
  PG1B: id(315), // 새벽감성 SUB_B1B 1:10
  PG2: id(316), // 봄바람 SUB_B2 1:05
} as const;
const DUR: Record<string, number> = {
  [VID.PV1]: 90,
  [VID.PV2]: 75,
  [VID.PV3]: 60,
  [VID.PG1A]: 80,
  [VID.PG1B]: 70,
  [VID.PG2]: 65,
};
/** 제출. 같은 숙제·같은 학생의 제출 순서: A1 → A2 → A3, B1A → B1B */
const SUB = {
  A1: id(401), // 민트초코 HW_A 11/19(목) 21:12, 질문 있음, 코멘트 5개
  A2: id(402), // 민트초코 HW_A 11/21(토) 20:00, 코멘트 없음
  A3: id(403), // 민트초코 HW_A 11/22(일) 21:00, 코멘트 1개
  B1A: id(404), // 새벽감성 HW_B 11/21(토) 21:00, 코멘트 없음
  B1B: id(405), // 새벽감성 HW_B 11/22(일) 19:00, 코멘트 없음(마지막 제출)
  B2: id(406), // 봄바람 HW_B 11/22(일) 20:00, 코멘트 1개
} as const;
const QUESTION_A1 = "고음에서 목이 조여요";
/** SUB_A1 코멘트(작성 순 c1..c5). 보이는 순서: c3(0:10) → c5(0:10) → c2(0:30) → c1 → c4 */
const C = {
  c1: "전체적으로 호흡이 좋아요",
  c2: "고음 전에 숨을 먼저 채워요",
  c3: "첫 음이 조금 낮아요",
  c4: "다음엔 거울 보고 연습해요",
  c5: "턱에 힘을 빼 보세요",
  a3: "세 번째 제출은 확실히 좋아졌어요",
  b2: "봄바람 발음 좋아요",
} as const;
const ADMIN = "0f83a0a0-0000-4000-8000-0000000qa099";
/** 민트초코(S1)의 알림. 최신순으로 N.HW → … → N.BAD, 그다음 FILLER(읽음) 27개. 모두 35개, 읽지 않음 6개 */
const N = {
  HW: id(701), // homework_created { homework_id: HW.A } 읽지 않음 11:00
  FB: id(702), // feedback_added { submission_id: SUB.A1 } 읽지 않음 10:00
  ONE: id(703), // ticket_one_left { ticket_id: TK.S1 } 읽지 않음 09:00
  SET: id(704), // schedule_set { ticket_id: TK.S1 } 읽음 08:00
  CHG: id(705), // schedule_changed { ticket_id: TK.S1 } 읽음 07:00
  UNKNOWN: id(706), // 모르는 type(homework_submitted) 읽지 않음 06:00
  HIDDEN: id(707), // homework_created { homework_id: HW.B } — 민트초코가 볼 수 없는 숙제, 읽지 않음 05:00
  BAD: id(708), // feedback_added {} — payload에 submission_id 없음, 읽지 않음 04:00
} as const;
const FILLER = Array.from({ length: 27 }, (_, i) => id(720 + i));
const SET_READ_AT = kst("2026-11-23T08:30:00");
type NotiFn = (nid: string, type: string, payload: Row, at: string, readAt: string | null) => Row;
function s1Notifications(noti: NotiFn): Row[] {
  return [
    noti(N.HW, "homework_created", { homework_id: HW.A }, "2026-11-23T11:00:00", null),
    noti(N.FB, "feedback_added", { submission_id: SUB.A1 }, "2026-11-23T10:00:00", null),
    noti(N.ONE, "ticket_one_left", { ticket_id: TK.S1 }, "2026-11-23T09:00:00", null),
    noti(N.SET, "schedule_set", { ticket_id: TK.S1 }, "2026-11-23T08:00:00", SET_READ_AT),
    noti(N.CHG, "schedule_changed", { ticket_id: TK.S1 }, "2026-11-23T07:00:00", SET_READ_AT),
    noti(N.UNKNOWN, "homework_submitted", { screen: "T-17" }, "2026-11-23T06:00:00", null),
    noti(N.HIDDEN, "homework_created", { homework_id: HW.B }, "2026-11-23T05:00:00", null),
    noti(N.BAD, "feedback_added", {}, "2026-11-23T04:00:00", null),
    ...FILLER.map((nid, i) =>
      noti(
        nid,
        "schedule_changed",
        { ticket_id: TK.S1 },
        new RealDate(new RealDate(kst("2026-11-20T12:00:00")).getTime() - i * 3_600_000)
          .toISOString()
          .replace("Z", "")
          .slice(0, 19),
        SET_READ_AT,
      ),
    ),
  ];
}
/** 채팅방: 트레이너 단체 방(민트초코·새벽감성 참여)과 민트초코 ↔ 트레이너 1:1 대화 */
const ROOM = { GROUP: id(801), DM: id(802) } as const;
function chatTables(): Tables {
  const member = (room: string, uid: string, role = "member"): Row => ({
    id: id(810 + Number(room.slice(-1)) * 10 + Number(uid.slice(-1))),
    room_id: room,
    user_id: uid,
    member_role: role,
    muted: false,
    joined_at: kst("2026-11-01T10:00:00"),
    left_at: null,
    left_reason: null,
    created_at: kst("2026-11-01T10:00:00"),
  });
  const message = (mid: string, room: string, sender: string, body: string): Row => ({
    id: mid,
    room_id: room,
    sender_id: sender,
    kind: "text",
    body,
    image_url: null,
    hidden_by: null,
    created_at: kst("2026-11-22T20:00:00"),
  });
  return {
    chat_rooms: [
      {
        id: ROOM.GROUP,
        type: "group",
        trainer_id: TRAINER,
        created_at: kst("2026-11-01T10:00:00"),
      },
      { id: ROOM.DM, type: "direct", trainer_id: null, created_at: kst("2026-11-02T10:00:00") },
    ],
    chat_members: [
      member(ROOM.GROUP, TRAINER, "admin"),
      member(ROOM.GROUP, S.S1),
      member(ROOM.GROUP, S.G1),
      member(ROOM.DM, S.S1),
      member(ROOM.DM, TRAINER),
    ],
    messages: [
      message(id(851), ROOM.GROUP, TRAINER, "단체 방 공지"),
      message(id(852), ROOM.DM, S.S1, "1:1 문의"),
    ],
  };
}
/** 그 사람이 현재 참여한 방만(RLS) */
function chatView(t: Tables, uid: string): Tables {
  const rooms = new Set(
    (t.chat_members ?? [])
      .filter((m) => m.user_id === uid && m.left_at === null)
      .map((m) => m.room_id),
  );
  return {
    chat_rooms: (t.chat_rooms ?? []).filter((r) => rooms.has(r.id)),
    chat_members: (t.chat_members ?? []).filter((m) => rooms.has(m.room_id)),
    messages: (t.messages ?? []).filter((m) => rooms.has(m.room_id)),
  };
}

function user(uid: string, role: string, nickname: string): Row {
  return {
    id: uid,
    role,
    nickname,
    profile_image_url: null,
    status: "active",
    created_at: kst("2026-09-01T10:00:00"),
  };
}
function videoRow(vid: string, owner: string, ticket: string, created: string): Row {
  return {
    id: vid,
    owner_id: owner,
    purpose: "practice",
    storage_key: `qa169pb-${vid.slice(-6)}`,
    duration_sec: DUR[vid] ?? 60,
    upload_status: "ready",
    visibility: "private",
    hidden_in_library: false,
    ticket_id: ticket,
    purge_after: null,
    purge_notified_at: null,
    created_at: kst(created),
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

/** 트레이너(TRAINER)에게 RLS가 보여 주는 행(전체) */
function buildWorld(): Tables {
  const users: Row[] = [
    user(TRAINER, "trainer", "한소리닉"),
    user(TRAINER2, "trainer", "윤가람닉"),
    user(ADMIN, "admin", "큐에이운영자"),
    ...Object.entries(NICK).map(([uid, n]) => user(uid, "student", n)),
  ];
  const product = (pid: string, lesson: string, price: number): Row => ({
    id: pid,
    trainer_id: TRAINER,
    lesson_type: lesson,
    ticket_type: "regular",
    session_count: 8,
    price,
    duration_min: lesson === "group" ? 60 : 50,
    active: true,
    created_at: kst("2026-10-01T10:00:00"),
  });
  const enrollment = (eid: string, sid: string): Row => ({
    id: eid,
    student_id: sid,
    trainer_id: TRAINER,
    source: "trainer_link",
    pilot_free: false,
    created_at: kst("2026-10-05T10:00:00"),
  });
  const ticket = (tid: string, eid: string, group: boolean): Row => ({
    id: tid,
    enrollment_id: eid,
    product_id: group ? P.GROUP8 : P.PRIVATE8,
    payment_id: null,
    lesson_type: group ? "group" : "private",
    ticket_type: "regular",
    total_sessions: 8,
    remaining_sessions: 6,
    price_paid: group ? 320_000 : 440_000,
    fee_rate: 0.08,
    valid_until: "2027-10-05",
    group_class_id: group ? GC : null,
    status: "active",
    end_reason: null,
    created_at: kst("2026-10-05T10:00:00"),
  });
  const session = (sid: string, start: string, minutes: number, group: boolean): Row => ({
    id: sid,
    trainer_id: TRAINER,
    group_class_id: group ? GC : null,
    fixed_schedule_id: null,
    kind: "regular",
    mode: "offline",
    starts_at: kst(start),
    ends_at: new RealDate(new RealDate(kst(start)).getTime() + minutes * 60_000).toISOString(),
    status: "scheduled",
    created_at: kst("2026-10-05T10:00:00"),
  });
  let seq = 600;
  const ticketOf: Record<string, string> = {
    [S.S1]: TK.S1,
    [S.G1]: TK.G1,
    [S.G2]: TK.G2,
    [S.G3]: TK.G3,
  };
  const att = (sessionId: string, student: string, attendance = "none"): Row => ({
    id: id(seq++),
    session_id: sessionId,
    ticket_id: ticketOf[student],
    student_id: student,
    attendance,
    canceled_by: null,
    deducted: attendance === "present" || attendance === "absent",
    session_amount: null,
    checked_at: attendance === "none" ? null : kst("2026-11-21T21:00:00"),
    created_at: kst("2026-10-05T10:00:00"),
  });
  const homework = (hid: string, sid: string, title: string, due: string): Row => ({
    id: hid,
    session_id: sid,
    trainer_id: TRAINER,
    description: `${title}\n하루 10분씩 연습하고 찍어 올려 주세요.`,
    due_at: kst(due),
    created_at: kst("2026-11-16T19:00:00"),
  });
  const target = (hid: string, sid: string): Row => ({
    id: id(seq++),
    homework_id: hid,
    student_id: sid,
    created_at: kst("2026-11-16T19:00:00"),
  });
  const submission = (
    sub: string,
    hid: string,
    sid: string,
    vid: string,
    at: string,
    question: string | null = null,
  ): Row => ({
    id: sub,
    homework_id: hid,
    student_id: sid,
    video_id: vid,
    question,
    submitted_at: kst(at),
    created_at: kst(at),
  });
  const fb = (sub: string, body: string, atSec: number | null, at: string): Row => ({
    id: id(seq++),
    submission_id: sub,
    author_id: TRAINER,
    body,
    at_sec: atSec,
    created_at: kst(at),
  });
  const noti = (nid: string, type: string, payload: Row, at: string, readAt: string | null) => ({
    id: nid,
    user_id: S.S1,
    type,
    payload,
    read_at: readAt,
    created_at: kst(at),
  });
  return {
    users,
    trainer_profiles: [
      profileRow(TRAINER, TRAINER_NAME, "qa169me000001"),
      profileRow(TRAINER2, TRAINER2_NAME, "qa169me000002"),
    ],
    trainer_genres: [],
    genres: [],
    regions: [],
    lesson_products: [product(P.PRIVATE8, "private", 440_000), product(P.GROUP8, "group", 320_000)],
    group_classes: [
      {
        id: GC,
        trainer_id: TRAINER,
        name: "저녁 그룹반",
        capacity: 4,
        duration_min: 60,
        created_at: kst("2026-10-01T10:00:00"),
      },
    ],
    fixed_schedules: [],
    enrollments: [
      enrollment(E.S1, S.S1),
      enrollment(E.G1, S.G1),
      enrollment(E.G2, S.G2),
      enrollment(E.G3, S.G3),
    ],
    tickets: [
      ticket(TK.S1, E.S1, false),
      ticket(TK.G1, E.G1, true),
      ticket(TK.G2, E.G2, true),
      ticket(TK.G3, E.G3, true),
    ],
    payments: [],
    lesson_sessions: [
      session(SS.PAST_S1, "2026-11-16T18:00:00", 50, false),
      session(SS.PAST_GROUP, "2026-11-21T19:00:00", 60, true),
      session(SS.TODAY_GROUP, "2026-11-23T19:00:00", 60, true),
      session(SS.NEXT_S1, "2026-11-26T19:00:00", 50, false),
    ],
    session_attendees: [
      att(SS.PAST_S1, S.S1, "present"),
      att(SS.PAST_GROUP, S.G1, "present"),
      att(SS.PAST_GROUP, S.G2, "present"),
      att(SS.PAST_GROUP, S.G3, "present"),
      att(SS.TODAY_GROUP, S.G1),
      att(SS.TODAY_GROUP, S.G2),
      att(SS.TODAY_GROUP, S.G3),
      att(SS.NEXT_S1, S.S1),
    ],
    homeworks: [
      homework(HW.A, SS.PAST_S1, HW_TITLE.A, "2026-11-25T23:59:00"),
      homework(HW.B, SS.PAST_GROUP, HW_TITLE.B, "2026-11-28T23:59:00"),
    ],
    homework_targets: [
      target(HW.A, S.S1),
      target(HW.B, S.G1),
      target(HW.B, S.G2),
      target(HW.B, S.G3),
    ],
    homework_videos: [],
    videos: [
      videoRow(VID.PV1, S.S1, TK.S1, "2026-11-19T21:00:00"),
      videoRow(VID.PV2, S.S1, TK.S1, "2026-11-21T19:50:00"),
      videoRow(VID.PV3, S.S1, TK.S1, "2026-11-22T20:50:00"),
      videoRow(VID.PG1A, S.G1, TK.G1, "2026-11-21T20:50:00"),
      videoRow(VID.PG1B, S.G1, TK.G1, "2026-11-22T18:50:00"),
      videoRow(VID.PG2, S.G2, TK.G2, "2026-11-22T19:50:00"),
    ],
    submissions: [
      submission(SUB.A1, HW.A, S.S1, VID.PV1, "2026-11-19T21:12:00", QUESTION_A1),
      submission(SUB.A2, HW.A, S.S1, VID.PV2, "2026-11-21T20:00:00"),
      submission(SUB.A3, HW.A, S.S1, VID.PV3, "2026-11-22T21:00:00"),
      submission(SUB.B1A, HW.B, S.G1, VID.PG1A, "2026-11-21T21:00:00"),
      submission(SUB.B1B, HW.B, S.G1, VID.PG1B, "2026-11-22T19:00:00"),
      submission(SUB.B2, HW.B, S.G2, VID.PG2, "2026-11-22T20:00:00"),
    ],
    feedback_comments: [
      fb(SUB.A1, C.c1, null, "2026-11-20T10:00:00"),
      fb(SUB.A1, C.c2, 30, "2026-11-20T10:01:00"),
      fb(SUB.A1, C.c3, 10, "2026-11-20T10:02:00"),
      fb(SUB.A1, C.c4, null, "2026-11-20T10:03:00"),
      fb(SUB.A1, C.c5, 10, "2026-11-20T10:04:00"),
      fb(SUB.A3, C.a3, null, "2026-11-22T22:00:00"),
      fb(SUB.B2, C.b2, null, "2026-11-22T22:00:00"),
    ],
    notifications: s1Notifications(noti),
    user_account_records: [],
    reviews: [],
    review_replies: [],
    trainer_profile_videos: [],
    refund_requests: [],
    ...chatTables(),
    blocks: [],
    reports: [],
    user_restrictions: [],
  };
}

/** 같은 표에서 트레이너(TRAINER)에게 RLS가 보여 주는 행: 알림은 자기 것만(없음) */
function trainerView(t: Tables): Tables {
  return { ...t, notifications: [], ...chatView(t, TRAINER) };
}
/** 같은 표에서 학생에게 RLS가 보여 주는 행만(#76 studentView + 자기 알림) */
function studentView(t: Tables, studentId: string): Tables {
  const mine = (rows: Row[] | undefined, key: string) =>
    (rows ?? []).filter((r) => r[key] === studentId);
  const targets = mine(t.homework_targets, "student_id");
  const hwIds = new Set(targets.map((r) => r.homework_id));
  const attendees = mine(t.session_attendees, "student_id");
  const sessionIds = new Set(attendees.map((r) => r.session_id));
  const enrollments = mine(t.enrollments, "student_id");
  const enrollmentIds = new Set(enrollments.map((r) => r.id));
  const submissions = mine(t.submissions, "student_id");
  const subIds = new Set(submissions.map((r) => r.id));
  return {
    ...t,
    homeworks: (t.homeworks ?? []).filter((h) => hwIds.has(h.id)),
    homework_targets: targets,
    homework_videos: [],
    session_attendees: attendees,
    lesson_sessions: (t.lesson_sessions ?? []).filter((x) => sessionIds.has(x.id)),
    enrollments,
    tickets: (t.tickets ?? []).filter((x) => enrollmentIds.has(x.enrollment_id)),
    submissions,
    feedback_comments: (t.feedback_comments ?? []).filter((f) => subIds.has(f.submission_id)),
    videos: (t.videos ?? []).filter((v) => v.owner_id === studentId),
    refund_requests: [],
    notifications: mine(t.notifications, "user_id"),
    ...chatView(t, studentId),
  };
}

// ---------------------------------------------------------------------------
// 테스트 대역
// ---------------------------------------------------------------------------

const TEST_SUPABASE_URL = "https://qa169testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa169_test_key";
const EXPO_GO_REDIRECT = "exp://127.0.0.1:8081/--/auth/callback";

type AuthListener = (event: string, session: unknown) => void;
type StorageAdapter = {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
  removeItem: (key: string) => Promise<void> | void;
};
type ClientOptions = { auth?: { storage?: StorageAdapter; storageKey?: string } };
type Listener = (payload: unknown) => void;
/** expo-video 플레이어 대역 */
type FakePlayer = {
  source: string | null;
  time: number;
  isPlaying: boolean;
  listeners: Map<string, Set<Listener>>;
  emit: (event: string, payload: unknown) => void;
  currentTime: number;
  playing: boolean;
  duration: number;
  [key: string]: unknown;
};

function createDoubles() {
  return {
    /** #148: 컬럼 읽기 권한(link_slug)으로 실패한 쿼리 */
    grantViolations: [] as string[],
    /** #148: rpc 호출 */
    rpcCalls: [] as { fn: string; args: unknown }[],
    tables: buildWorld() as Tables,
    userId: TRAINER,
    failing: null as ((table: string) => boolean) | null,
    failWrite: null as ((table: string, op: string) => string | null) | null,
    writes: [] as { table: string; op: string; payload: unknown }[],
    invokes: [] as { name: string; body: unknown }[],
    invokeError: null as string | null,
    /** 함수 이름별 실패(오류 코드, "network"면 네트워크 오류처럼 던짐) */
    invokeErrors: {} as Record<string, string>,
    /** #169: 로그인한 계정의 공급자(app_metadata.provider) */
    provider: "kakao" as string,
    /** #169: expo-apple-authentication 호출(함수 이름) */
    appleCalls: [] as string[],
    /** #169: 있으면 그 서버 함수가 이것이 풀릴 때까지 끝나지 않는다 */
    invokeHolds: {} as Record<string, Deferred>,
    /** auth.signOut 호출 인자(#134) */
    signOutCalls: [] as unknown[],
    /** 있으면 auth.signOut이 이것이 풀릴 때까지 끝나지 않는다(#134) */
    signOutHold: null as Deferred | null,
    /** ok: 로그아웃 · error: { error } 돌려줌 · throw: 예외(#134) */
    signOutMode: "ok" as "ok" | "error" | "throw",
    /** 일어난 차례: "invoke:<이름>", "signOut" */
    events: [] as string[],
    /** notifications 읽기 결과(id 목록) */
    notificationReads: [] as string[][],
    /** expo-notifications 대역 상태 */
    notif: createNotifState(),
    secureStore: {} as Record<string, string>,
    asyncStore: {} as Record<string, string>,
    memoryStore: {} as Record<string, string>,
    listeners: new Set<AuthListener>(),
    // 재생(expo-video)
    videoSources: [] as string[],
    players: [] as FakePlayer[],
    /** 앱이 옮긴 재생 위치(currentTime 대입·seekBy 결과) */
    seeks: [] as number[],
  };
}
type Doubles = ReturnType<typeof createDoubles>;
const DOUBLES_KEY = "__qa169_doubles__";
function mockDoubles(): Doubles {
  const g = globalThis as unknown as Record<string, Doubles | undefined>;
  if (!g[DOUBLES_KEY]) g[DOUBLES_KEY] = createDoubles();
  return g[DOUBLES_KEY] as Doubles;
}
const d = mockDoubles;

/** 서버 함수 대역: video-playback (계약: supabase/tests/acceptance/76-fixture.ts) */
function mockInvoke(
  s: Doubles,
  name: string,
  body: unknown,
  httpError: (status: number, code: string) => unknown,
): unknown {
  const b = (body ?? {}) as Record<string, unknown>;
  if (name === "video-playback") {
    const v = s.tables.videos?.find((x) => x.id === b.video_id);
    if (!v || v.upload_status !== "ready") return httpError(404, "not_found");
    const token = `qa169tok-${String(v.id).slice(-6)}`;
    return {
      data: {
        ok: true,
        url: `https://stream.mux.com/${String(v.storage_key)}.m3u8?token=${token}`,
        token,
      },
      error: null,
    };
  }
  // #85 기기 토큰 등록·해제, 푸시 보내기(85-fixture.ts 계약): 성공은 { ok: true }만 돌려준다
  // #169 탈퇴(169-fixture.ts 계약): 성공은 { ok: true }
  if (name === "delete-account") return { data: { ok: true }, error: null };
  if (
    name === "register-push-token" ||
    name === "unregister-push-token" ||
    name === "send-pending-pushes"
  )
    return { data: { ok: true }, error: null };
  return httpError(404, "not_found");
}

function mockExpoVideoModule() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require("react") as typeof ReactModule;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require("react-native") as typeof ReactNativeModule;
  const uriOf = (source: unknown) => {
    const uri =
      typeof source === "string" ? source : ((source as { uri?: unknown } | null)?.uri ?? null);
    return typeof uri === "string" && uri ? uri : null;
  };
  const makePlayer = (source: unknown): FakePlayer => {
    const listeners = new Map<string, Set<Listener>>();
    const player = {
      source: uriOf(source),
      time: 0,
      isPlaying: false,
      listeners,
      duration: 0,
      status: "readyToPlay",
      loop: false,
      muted: false,
      volume: 1,
      playbackRate: 1,
      timeUpdateEventInterval: 0,
      emit(event: string, payload: unknown) {
        for (const l of [...(listeners.get(event) ?? [])]) l(payload);
      },
      get currentTime() {
        return player.time;
      },
      set currentTime(value: number) {
        player.time = value;
        mockDoubles().seeks.push(value);
        player.emit("timeUpdate", { currentTime: value, bufferedPosition: value });
      },
      get playing() {
        return player.isPlaying;
      },
      play() {
        const old = player.isPlaying;
        player.isPlaying = true;
        player.emit("playingChange", { isPlaying: true, oldIsPlaying: old });
      },
      pause() {
        const old = player.isPlaying;
        player.isPlaying = false;
        player.emit("playingChange", { isPlaying: false, oldIsPlaying: old });
      },
      seekBy(delta: number) {
        player.currentTime = player.time + delta;
      },
      replay() {
        player.currentTime = 0;
      },
      replace(next: unknown) {
        player.source = uriOf(next);
        if (player.source) mockDoubles().videoSources.push(player.source);
      },
      async replaceAsync(next: unknown) {
        player.source = uriOf(next);
        if (player.source) mockDoubles().videoSources.push(player.source);
      },
      release() {
        listeners.clear();
      },
      addListener(event: string, cb: Listener) {
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event)?.add(cb);
        return { remove: () => void listeners.get(event)?.delete(cb) };
      },
    } as unknown as FakePlayer;
    if (player.source) mockDoubles().videoSources.push(player.source);
    mockDoubles().players.push(player);
    return player;
  };
  return {
    useVideoPlayer: (source: unknown, setup?: (p: unknown) => void) => {
      const key = typeof source === "string" ? source : JSON.stringify(source ?? null);
      const player = React.useMemo(() => {
        const p = makePlayer(source);
        setup?.(p);
        return p;
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [key]);
      return player;
    },
    createVideoPlayer: (source: unknown) => makePlayer(source),
    VideoView: (props: Record<string, unknown>) =>
      React.createElement(
        View,
        { testID: "qa169-video-view", accessibilityLabel: "영상 재생기" },
        props.children as never,
      ),
    isPictureInPictureSupported: () => false,
    useEvent: (player: FakePlayer | null, event: string, initial?: unknown) => {
      const [value, setValue] = React.useState<unknown>(initial ?? null);
      React.useEffect(() => {
        if (!player?.addListener) return undefined;
        const sub = (player.addListener as (e: string, cb: Listener) => { remove: () => void })(
          event,
          (payload) => setValue(payload),
        );
        return () => sub.remove();
      }, [player, event]);
      return value;
    },
    useEventListener: (player: FakePlayer | null, event: string, listener: Listener) => {
      const ref = React.useRef(listener);
      ref.current = listener;
      React.useEffect(() => {
        if (!player?.addListener) return undefined;
        const sub = (player.addListener as (e: string, cb: Listener) => { remove: () => void })(
          event,
          (payload) => ref.current(payload),
        );
        return () => sub.remove();
      }, [player, event]);
    },
  };
}

function mockSupabaseModule() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createFrom } = require("./63-postgrest-fake") as FakeModule;
  // #148: link_slug 컬럼 읽기 권한·DB 함수 대역(148-link-fake.ts)
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { withColumnGrants, linkRpc } = require("./148-link-fake") as LinkFakeModule;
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
          access_token: "qa169-access-token",
          refresh_token: "qa169-refresh-token",
          token_type: "bearer",
          expires_in: 3600,
          expires_at: now + 3600,
          user: {
            id: mockDoubles().userId,
            aud: "authenticated",
            role: "authenticated",
            email: "",
            app_metadata: {
              provider: mockDoubles().provider,
              providers: [mockDoubles().provider],
            },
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
      const baseFrom = withColumnGrants(
        createFrom(() => mockDoubles().tables, {
          fail: (table) => Boolean(mockDoubles().failing?.(table)),
          onWrite: (table, op, payload) => {
            mockDoubles().writes.push({ table, op, payload });
            mockDoubles().events.push(`write:${table}:${op}`);
          },
          applyWrites: true,
          applyUpdates: true,
          failWrite: (table, op) => mockDoubles().failWrite?.(table, op) ?? null,
        }),
        () => mockDoubles().tables,
        (v) => void mockDoubles().grantViolations.push(v),
      );
      // notifications 읽기 결과를 기록한다(C-06 30개씩 판정)
      const from = (table: string) => {
        const builder = baseFrom(table) as unknown as {
          then: (res?: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise<unknown>;
        };
        if (table !== "notifications") return builder;
        const origThen = builder.then.bind(builder);
        builder.then = (res, rej) =>
          origThen((r) => {
            const data = (r as { data?: unknown }).data;
            const list = Array.isArray(data) ? data : data ? [data] : [];
            const ids = list
              .map((x) => (x as Row | null)?.id)
              .filter((x): x is string => typeof x === "string");
            if (ids.length > 0) mockDoubles().notificationReads.push(ids);
            return res ? res(r) : r;
          }, rej);
        return builder;
      };
      const makeChannel = (name: string) => {
        const channel = {
          topic: `realtime:${name}`,
          on: () => channel,
          subscribe: (cb?: (status: string) => void) => {
            if (cb) setTimeout(() => cb("SUBSCRIBED"), 0);
            return channel;
          },
          unsubscribe: async () => "ok",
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
                  id: "qa169",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa169testref.supabase.co/auth/v1/authorize?provider=kakao",
            },
            error: null,
          }),
          exchangeCodeForSession: async () => {
            const v = session();
            await storage.setItem(storageKey, JSON.stringify(v));
            emit("SIGNED_IN", v);
            return { data: { session: v, user: v.user }, error: null };
          },
          signOut: async (options?: unknown) => {
            const s = mockDoubles();
            s.events.push("signOut");
            s.signOutCalls.push(options ?? null);
            const hold = s.signOutHold;
            if (hold) await hold.promise;
            if (s.signOutMode === "throw") throw new Error("QA 대역: 네트워크 오류");
            if (s.signOutMode === "error")
              return {
                error: { name: "AuthApiError", message: "QA 대역: 로그아웃 실패", status: 500 },
              };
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
          await ch?.unsubscribe?.();
          return "ok";
        },
        removeAllChannels: async () => [],
        getChannels: () => [],
        realtime: { setAuth: () => undefined },
        // #148: link_slug는 DB 함수로만 읽는다(find_trainer_by_link_slug·my_trainer_link_slug). 그 밖의 rpc는 PGRST202
        rpc: linkRpc({
          tables: () => mockDoubles().tables,
          caller: async () =>
            ((await read()) as { user?: { id?: string } } | null)?.user?.id ?? null,
          onCall: (c) => void mockDoubles().rpcCalls.push(c),
          fail: () => Boolean(mockDoubles().failing?.("trainer_profiles")),
        }),
        functions: {
          invoke: async (name: string, options?: { body?: unknown }) => {
            const s = mockDoubles();
            s.invokes.push({ name, body: options?.body });
            s.events.push(`invoke:${name}`);
            const hold = s.invokeHolds[name];
            if (hold) await hold.promise;
            const httpError = (status: number, code: string) => ({
              data: null,
              error: {
                name: "FunctionsHttpError",
                message: "Edge Function returned a non-2xx status code",
                context: { status, json: async () => ({ ok: false, error: code }) },
              },
            });
            if (s.invokeError) return httpError(500, s.invokeError);
            const perName = s.invokeErrors[name];
            if (perName === "network")
              return {
                data: null,
                error: {
                  name: "FunctionsFetchError",
                  message: "Failed to send a request to the Edge Function",
                },
              };
            if (perName) return httpError(500, perName);
            return mockInvoke(s, name, options?.body, httpError);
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
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa169-auth-code`,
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
  // 앞 앱이 남긴 expo-notifications 핸들러·리스너를 비운다(새로 켠 앱이 다시 건다)
  const n = mockDoubles().notif;
  n.handler = null;
  n.responseListeners = [];
  n.receivedListeners = [];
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
const pathname = (app: App) => app.router.getPathname();
const lastAlertText = () =>
  alertSpies
    .flatMap((s) => s.mock.calls)
    .map((c) =>
      c
        .slice(0, 2)
        .filter((v: unknown) => typeof v === "string")
        .join(" "),
    );

// ---------------------------------------------------------------------------
// expo-notifications 대역
// ---------------------------------------------------------------------------

type NotificationHandler = {
  handleNotification: (
    notification: unknown,
  ) => Promise<Record<string, unknown>> | Record<string, unknown>;
};
function createNotifState() {
  return {
    /** getPermissionsAsync가 돌려줄 상태 */
    status: "undetermined" as string,
    /** requestPermissionsAsync를 부르면 이 상태가 된다 */
    answer: "granted" as string,
    requests: 0,
    /** getPermissionsAsync를 부른 횟수(권한 확인이 돌았는지 기다릴 때 쓴다) */
    permissionChecks: 0,
    tokenCalls: [] as unknown[],
    tokenFails: false,
    token: "ExponentPushToken[qa169-app-device]",
    handler: null as NotificationHandler | null,
    responseListeners: [] as ((response: unknown) => void)[],
    receivedListeners: [] as ((notification: unknown) => void)[],
    lastResponse: null as unknown,
  };
}
function mockNotificationsModule() {
  const n = () => mockDoubles().notif;
  const permission = () => ({
    status: n().status,
    granted: n().status === "granted",
    canAskAgain: true,
    expires: "never",
  });
  const listen = <T,>(list: () => T[], cb: T) => {
    list().push(cb);
    return {
      remove: () => {
        const arr = list();
        const i = arr.indexOf(cb);
        if (i >= 0) arr.splice(i, 1);
      },
    };
  };
  return {
    getPermissionsAsync: async () => {
      n().permissionChecks += 1;
      return permission();
    },
    requestPermissionsAsync: async () => {
      n().requests += 1;
      n().status = n().answer;
      return permission();
    },
    getExpoPushTokenAsync: async (options?: unknown) => {
      n().tokenCalls.push(options ?? null);
      if (n().tokenFails) throw new Error("QA 대역: 이 기기에서는 푸시 토큰을 받을 수 없다");
      return { type: "expo", data: n().token };
    },
    getDevicePushTokenAsync: async () => ({ type: "ios", data: "qa169-device-token" }),
    setNotificationHandler: (handler: NotificationHandler | null) => {
      n().handler = handler;
    },
    addNotificationResponseReceivedListener: (cb: (r: unknown) => void) =>
      listen(() => n().responseListeners, cb),
    addNotificationReceivedListener: (cb: (x: unknown) => void) =>
      listen(() => n().receivedListeners, cb),
    removeNotificationSubscription: (sub: { remove?: () => void } | null) => sub?.remove?.(),
    getLastNotificationResponseAsync: async () => n().lastResponse,
    getLastNotificationResponse: () => n().lastResponse,
    useLastNotificationResponse: () => n().lastResponse,
    clearLastNotificationResponseAsync: async () => {
      n().lastResponse = null;
    },
    clearLastNotificationResponse: () => {
      n().lastResponse = null;
    },
    setNotificationChannelAsync: async () => null,
    getNotificationChannelsAsync: async () => [],
    setBadgeCountAsync: async () => true,
    dismissAllNotificationsAsync: async () => undefined,
    scheduleNotificationAsync: async () => "qa169-local",
    AndroidImportance: {
      UNKNOWN: 0,
      UNSPECIFIED: -1000,
      NONE: 0,
      MIN: 1,
      LOW: 2,
      DEFAULT: 3,
      HIGH: 4,
      MAX: 5,
    },
    PermissionStatus: { GRANTED: "granted", DENIED: "denied", UNDETERMINED: "undetermined" },
    DEFAULT_ACTION_IDENTIFIER: "expo.modules.notifications.actions.DEFAULT",
  };
}

// ---------------------------------------------------------------------------
// #134 도우미
// ---------------------------------------------------------------------------

type Deferred<T = void> = { promise: Promise<T>; resolve: (v: T) => void };
function deferred<T = void>(): Deferred<T> {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const KAKAO_LABEL = "카카오로 시작하기";
const EAS_PROJECT_ID = "qa169-eas-project-id";
const ME_TAB = "내 정보";
const LOGOUT = /^로그아웃$/;
const CANCEL = /^취소$/;
const CONFIRM_TITLE = "로그아웃할까요?";

const invokesOf = (name: string) => d().invokes.filter((i) => i.name === name);
const alertCalls = (): unknown[][] => alertSpies.flatMap((s) => s.mock.calls as unknown[][]);
const notice = (app: App) => [allText(app), ...lastAlertText()].join("\n");

function isTab(node: unknown): boolean {
  return (node as Node).props.accessibilityRole === "tab" || (node as Node).props.role === "tab";
}
function tab(app: App, label: string): Node | undefined {
  return (app.screen.queryAllByRole("tab", { name: label }) as unknown as Node[]).find((t) =>
    visible(app, t),
  );
}
function contains(ancestor: Node, node: Node): boolean {
  for (let n: Node | null = node; n; n = n.parent) if (n === ancestor) return true;
  return false;
}
function insideTab(node: Node): boolean {
  for (let n: Node | null = node; n; n = n.parent) if (isTab(n)) return true;
  return false;
}
/** 화면 글 노드(문자열 자식) 중 text를 담은 것(탭바 글자는 뺀다) */
function textNodes(app: App, text: string, exact = false): Node[] {
  return allNodes(app).filter(
    (n) =>
      !insideTab(n) &&
      n.children.some(
        (c) => typeof c === "string" && (exact ? c.trim() === text : c.includes(text)),
      ),
  );
}

// --- 확인 창 ---------------------------------------------------------------

type AlertButton = { text?: string; onPress?: () => unknown; style?: string };
/** (가) Alert로 띄운 확인 창들 */
function confirmAlerts(): unknown[][] {
  return alertCalls().filter((c) =>
    c.slice(0, 2).some((v) => typeof v === "string" && v.includes(CONFIRM_TITLE)),
  );
}
/** (나) 화면 안 확인 창: "로그아웃할까요?"와 [취소]·[로그아웃]을 함께 담은 가장 가까운 요소 */
function screenDialog(app: App): Node | null {
  for (const title of textNodes(app, CONFIRM_TITLE)) {
    for (let n: Node | null = title; n; n = n.parent) {
      const inside = (b: Node) => contains(n as Node, b);
      if (buttons(app, CANCEL).some(inside) && buttons(app, LOGOUT).some(inside)) return n;
    }
  }
  return null;
}
/** 지금까지 뜬 확인 창 수(Alert 호출 수 + 화면 안 창이 떠 있으면 1) */
const confirmShownCount = (app: App) => confirmAlerts().length + (screenDialog(app) ? 1 : 0);
/** 화면의 [로그아웃](확인 창 안 버튼·탭 제외) */
function screenLogoutButtons(app: App): Node[] {
  const dialog = screenDialog(app);
  return buttons(app, LOGOUT).filter((b) => !isTab(b) && !(dialog && contains(dialog, b)));
}
function screenLogout(app: App): Node {
  const b = screenLogoutButtons(app)[0];
  if (!b) throw new Error('화면에 [로그아웃](role button, 이름 "로그아웃")이 없다');
  return b;
}
/** 확인 창이 떴는지 기다리고, 그 창의 버튼을 누르는 함수를 돌려준다 */
async function waitConfirm(app: App, before = 0) {
  await app.lib.waitFor(() => expect(confirmShownCount(app)).toBeGreaterThan(before), {
    timeout: 3000,
  });
  const dialog = screenDialog(app);
  const alertCall = confirmAlerts().at(-1);
  const labels = (): string[] => {
    if (dialog)
      return [...buttons(app, CANCEL), ...buttons(app, LOGOUT)]
        .filter((b) => contains(dialog, b))
        .map((b) => textOf(b).trim());
    const btns = (alertCall?.[2] ?? []) as AlertButton[];
    return btns.map((b) => String(b.text ?? ""));
  };
  const pressIn = async (which: "취소" | "로그아웃") => {
    if (dialog) {
      const re = which === "취소" ? CANCEL : LOGOUT;
      const b = buttons(app, re).find((x) => contains(dialog, x));
      if (!b) throw new Error(`확인 창 안에 [${which}]가 없다`);
      await press(app, b);
      return;
    }
    const btns = (alertCall?.[2] ?? []) as AlertButton[];
    const b = btns.find((x) => String(x.text ?? "").trim() === which);
    if (!b) throw new Error(`확인 창(Alert) 버튼에 [${which}]가 없다`);
    await app.lib.act(async () => {
      await b.onPress?.();
    });
    await flush(app);
  };
  return { kind: dialog ? "screen" : "alert", labels, press: pressIn };
}

// --- 로그인·화면 열기 --------------------------------------------------------

type Role = "student" | "trainer";
function viewOf(uid: string, photo: string | null = null): Tables {
  const world = buildWorld();
  const t = uid === TRAINER ? trainerView(world) : studentView(world, uid);
  if (photo)
    t.users = (t.users ?? []).map((u) => (u.id === uid ? { ...u, profile_image_url: photo } : u));
  return t;
}
async function waitHome(app: App, kind: Role, uid: string) {
  if (kind === "trainer") await app.screen.findByText("오늘의 레슨", {}, { timeout: 3000 });
  else await app.screen.findByText(NICK[uid] as string, { exact: false }, { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
/** 알림 권한이 있는 기기에서 로그인한다(기기 토큰 등록까지 기다린다, #85) */
async function login(kind: Role, opts: { photo?: string } = {}) {
  const uid = kind === "trainer" ? TRAINER : S.S1;
  d().notif.status = "granted";
  d().tables = viewOf(uid, opts.photo ?? null);
  d().userId = uid;
  const app = await startApp();
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
  await waitHome(app, kind, uid);
  await app.lib.waitFor(() => expect(invokesOf("register-push-token").length).toBe(1), {
    timeout: 3000,
  });
  await flush(app);
  return app;
}
/** 탭바 [내 정보] → S-19·T-23([로그아웃]이 보일 때까지) */
async function openMe(app: App) {
  const meTab = tab(app, ME_TAB);
  if (!meTab) throw new Error('탭바에 "내 정보" 탭이 없다');
  await press(app, meTab);
  await app.lib.waitFor(() => expect(screenLogoutButtons(app).length).toBeGreaterThan(0), {
    timeout: 3000,
  });
}
async function loginAndOpenMe(kind: Role, opts: { photo?: string } = {}) {
  const app = await login(kind, opts);
  await openMe(app);
  return app;
}
async function expectC02(app: App) {
  await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 });
  await app.lib.waitFor(() => expect(tab(app, ME_TAB)).toBeUndefined(), { timeout: 3000 });
  expect(screenLogoutButtons(app)).toHaveLength(0);
}

// ---------------------------------------------------------------------------

jest.setTimeout(60_000);

beforeEach(() => {
  (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
  installClock();
  process.env.EXPO_PUBLIC_SUPABASE_URL = TEST_SUPABASE_URL;
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = TEST_PUBLISHABLE_KEY;
  process.env.EXPO_PUBLIC_EAS_PROJECT_ID = EAS_PROJECT_ID;
  alertSpies = [];
});
afterEach(async () => {
  d().signOutHold?.resolve();
  await stopApp();
  jest.useRealTimers();
  restoreClock();
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  jest.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// #169 도우미
// ---------------------------------------------------------------------------

function mockAppleAuthenticationModule() {
  const record = (name: string) => async () => {
    mockDoubles().appleCalls.push(name);
    return {
      user: "qa169-apple-user",
      authorizationCode: "qa169-apple-authorization-code",
      identityToken: "qa169-apple-identity-token",
      email: null,
      fullName: null,
      realUserStatus: 1,
      state: null,
    };
  };
  return {
    isAvailableAsync: async () => true,
    signInAsync: record("signInAsync"),
    refreshAsync: record("refreshAsync"),
    signOutAsync: async () => undefined,
    getCredentialStateAsync: async () => 1,
    AppleAuthenticationButton: () => null,
    AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
    AppleAuthenticationButtonType: { SIGN_IN: 0, CONTINUE: 1, SIGN_UP: 2 },
    AppleAuthenticationButtonStyle: { WHITE: 0, WHITE_OUTLINE: 1, BLACK: 2 },
    AppleAuthenticationCredentialState: { REVOKED: 0, AUTHORIZED: 1, NOT_FOUND: 2, TRANSFERRED: 3 },
    AppleAuthenticationUserDetectionStatus: { UNSUPPORTED: 0, UNKNOWN: 1, LIKELY_REAL: 2 },
  };
}

const WITHDRAW = /^탈퇴하기$/;
const WITHDRAW_FAIL = "탈퇴하지 못했어요. 다시 시도해 주세요.";
const WITHDRAWN_DONE = "탈퇴했어요";
const WITHDRAWN_TITLE = "탈퇴한 계정이에요";
const ROLE_PENDING_TITLE = "이 역할 화면은 준비 중";
const SUPPORT_EMAIL = "qa169-help@example.test";
/** 날짜 글(“2027년 5월 23일”·“2027. 5. 23.”·“2027.05.23”·“2027-05-23”) */
const dateRe = (y: number, m: number, day: number) =>
  new RegExp(`${y}\\s*(?:년|\\.|-|/)\\s*0?${m}\\s*(?:월|\\.|-|/)\\s*0?${day}(?!\\d)`);
/** 오늘(2026-11-23 KST)의 6개월 뒤 */
const C08_DATE = dateRe(2027, 5, 23);
/** 탈퇴한 계정의 purge_after(2027-05-20 10:00 KST) */
const WITHDRAWN_PURGE = kst("2027-05-20T10:00:00");
const WITHDRAWN_DATE = dateRe(2027, 5, 20);

const deleteInvokes = () => invokesOf("delete-account");

/** 화면의 [탈퇴하기](탭 제외) */
function withdrawButtons(app: App): Node[] {
  return buttons(app, WITHDRAW).filter((b) => !isTab(b));
}
/** C-08이 보이는가: 삭제 예정일 글과 [탈퇴하기] 하나 */
function onC08(app: App): boolean {
  return C08_DATE.test(allText(app)) && withdrawButtons(app).length === 1;
}
async function waitC08(app: App) {
  await app.lib.waitFor(() => expect(onC08(app)).toBe(true), { timeout: 3000 });
}
/** 진입 [탈퇴하기]를 눌러 C-08을 연다 */
async function openC08(app: App) {
  const entry = withdrawButtons(app)[0];
  if (!entry) throw new Error('화면에 [탈퇴하기](role button, 이름 "탈퇴하기")가 없다');
  const before = pathname(app);
  await press(app, entry);
  await waitC08(app);
  expect(pathname(app)).not.toBe(before);
}
/** C-08의 [탈퇴하기]를 누른다 */
async function pressC08Withdraw(app: App) {
  const b = withdrawButtons(app)[0];
  if (!b) throw new Error("C-08에 [탈퇴하기]가 없다");
  await press(app, b);
}
const isDisabled = (n: Node) =>
  n.props.disabled === true ||
  (n.props.accessibilityState as { disabled?: boolean } | undefined)?.disabled === true ||
  n.props["aria-disabled"] === true;

/** 트레이너(TRAINER) 승인 상태를 바꾼 세계 */
function trainerViewWith(approval: string): Tables {
  const t = trainerView(buildWorld());
  t.trainer_profiles = (t.trainer_profiles ?? []).map((p) =>
    p.user_id === TRAINER ? { ...p, approval_status: approval } : p,
  );
  return t;
}
/** 탈퇴한 계정의 세계(users.status = withdrawn, 본인 user_account_records) */
function withdrawnView(uid: string): Tables {
  const t = uid === TRAINER ? trainerView(buildWorld()) : studentView(buildWorld(), uid);
  t.users = (t.users ?? []).map((u) => (u.id === uid ? { ...u, status: "withdrawn" } : u));
  t.user_account_records = [
    {
      user_id: uid,
      identity_key: null,
      withdrawn_at: kst("2026-11-20T10:00:00"),
      purge_after: WITHDRAWN_PURGE,
      created_at: kst("2026-09-01T10:00:00"),
    },
  ];
  return t;
}
/** 그 세계로 [카카오로 시작하기] 로그인만 한다(첫 화면은 테스트가 기다린다) */
async function loginWith(uid: string, tables: Tables, provider = "kakao") {
  d().notif.status = "granted";
  d().tables = tables;
  d().userId = uid;
  d().provider = provider;
  const app = await startApp();
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
  return app;
}
/** S-19·T-23을 열고 C-08까지 */
async function openC08From(kind: Role, provider = "kakao") {
  d().provider = provider;
  const app = await loginAndOpenMe(kind);
  await openC08(app);
  return app;
}
/** 승인 전·거절 트레이너 화면(T-02)이 [탈퇴하기]와 함께 보일 때까지 */
async function loginApplicant(approval: "pending" | "rejected") {
  const app = await loginWith(TRAINER, trainerViewWith(approval));
  // T-02 승인 대기("가입 신청을 받았어요")·거절("가입 신청이 승인되지 않았어요")
  // 단계 카드 제목 "가입 신청"과 겹치지 않게 머리 문장 전체로 찾는다
  await app.screen.findByText(
    /^가입 신청(을 받았어요|이 승인되지 않았어요)$/,
    {},
    { timeout: 3000 },
  );
  await app.lib.waitFor(() => expect(withdrawButtons(app).length).toBeGreaterThan(0), {
    timeout: 3000,
  });
  expect(tab(app, ME_TAB)).toBeUndefined();
  return app;
}
function nodeIndex(app: App, n: Node): number {
  return allNodes(app).indexOf(n);
}

// ---------------------------------------------------------------------------

jest.setTimeout(60_000);

beforeEach(() => {
  (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
  installClock();
  process.env.EXPO_PUBLIC_SUPABASE_URL = TEST_SUPABASE_URL;
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = TEST_PUBLISHABLE_KEY;
  process.env.EXPO_PUBLIC_EAS_PROJECT_ID = EAS_PROJECT_ID;
  process.env.EXPO_PUBLIC_SUPPORT_EMAIL = SUPPORT_EMAIL;
  alertSpies = [];
});
afterEach(async () => {
  d().signOutHold?.resolve();
  for (const h of Object.values(d().invokeHolds)) h.resolve();
  await stopApp();
  jest.useRealTimers();
  restoreClock();
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  delete process.env.EXPO_PUBLIC_SUPPORT_EMAIL;
  jest.restoreAllMocks();
});

const ROLES: [string, Role][] = [
  ["S-19(학생)", "student"],
  ["T-23(트레이너)", "trainer"],
];

// ===========================================================================
// 완료 조건 1: 진입
// ===========================================================================

describe("#169 완료 조건 1 S-19·T-23(승인·정지)·승인 전·거절 트레이너 화면의 [탈퇴하기] → C-08 — AUTH-07", () => {
  for (const [name, kind] of ROLES) {
    it(`AUTH-07 ${name}: [로그아웃] 아래에 [탈퇴하기]가 있고, 누르면 C-08이 열린다(아직 탈퇴하지 않는다)`, async () => {
      const app = await loginAndOpenMe(kind);
      const entry = withdrawButtons(app)[0];
      expect(entry).toBeDefined();
      expect(nodeIndex(app, entry as Node)).toBeGreaterThan(nodeIndex(app, screenLogout(app)));
      await openC08(app);
      expect(deleteInvokes()).toHaveLength(0);
      expect(d().signOutCalls).toHaveLength(0);
    });
  }

  it("AUTH-07 정지(suspended) 트레이너의 T-23에도 [탈퇴하기]가 있고 C-08이 열린다", async () => {
    const app = await loginWith(TRAINER, trainerViewWith("suspended"));
    await waitHome(app, "trainer", TRAINER);
    await openMe(app);
    await openC08(app);
    expect(deleteInvokes()).toHaveLength(0);
  });

  for (const approval of ["pending", "rejected"] as const) {
    it(`AUTH-07 ${approval === "pending" ? "승인 전" : "거절"} 트레이너 화면(T-02)에 [탈퇴하기]가 있고 C-08이 열린다`, async () => {
      const app = await loginApplicant(approval);
      await openC08(app);
      expect(deleteInvokes()).toHaveLength(0);
      expect(d().signOutCalls).toHaveLength(0);
    });
  }
});

// ===========================================================================
// 완료 조건 2: C-08 안내
// ===========================================================================

describe("#169 완료 조건 2 C-08 안내: 삭제 예정일·지우는 것·남는 것·수강권 종료·되돌릴 수 없음 — AUTH-08", () => {
  const MUST: [string, RegExp][] = [
    ["보관 기간 6개월(P1 추천 A)", /6\s*개월/],
    ["지우는 것: 계정 정보", /계정 정보/],
    ["지우는 것: 닉네임", /닉네임/],
    ["지우는 것: 프로필 사진", /프로필 사진/],
    ["지우는 것: 영상", /영상/],
    ["남는 것: 메시지", /메시지/],
    ["남는 것: 후기", /후기/],
    ["남는 것: '탈퇴한 사용자'로 보임", /탈퇴한 사용자/],
    ["남는 것: 결제", /결제/],
    ["남는 것: 정산", /정산/],
    ["남는 것: 법정 기간", /법/],
    ["수강권", /수강권/],
    ["수강권이 끝남", /끝나|끝납|종료/],
    ["되돌릴 수 없음", /되돌릴 수 없/],
    ["같은 계정으로 다시 가입할 수 없음", /다시 가입/],
  ];
  for (const [name, kind] of ROLES) {
    it(`AUTH-08 ${name}에서 연 C-08에 삭제 예정일(오늘 기준 6개월 뒤 2027-05-23)과 안내 글이 모두 보인다`, async () => {
      const app = await openC08From(kind);
      const text = allText(app);
      expect(text).toMatch(C08_DATE);
      const missing = MUST.filter(([, re]) => !re.test(text)).map(([label]) => label);
      expect(missing).toEqual([]);
    });
  }
});

// ===========================================================================
// 완료 조건 3: 누르는 동안·성공·실패
// ===========================================================================

describe("#169 완료 조건 3 C-08 [탈퇴하기]: 누르는 동안 다시 눌리지 않고, 성공하면 로그아웃·C-02·'탈퇴했어요', 실패하면 C-08에 남는다 — AUTH-07", () => {
  it("AUTH-07 [탈퇴하기] 한 번으로 delete-account를 한 번 부르고(확인 창 없음), 끝날 때까지 다시 눌러도 다시 부르지 않는다", async () => {
    const app = await openC08From("student");
    d().invokeHolds["delete-account"] = deferred();
    await pressC08Withdraw(app);
    await app.lib.waitFor(() => expect(deleteInvokes()).toHaveLength(1), { timeout: 3000 });
    const again = withdrawButtons(app)[0];
    if (again && !isDisabled(again)) await press(app, again);
    await flush(app);
    expect(deleteInvokes()).toHaveLength(1);
    expect(d().signOutCalls).toHaveLength(0);
    d().invokeHolds["delete-account"]?.resolve();
    await flush(app);
    await expectC02(app);
    expect(deleteInvokes()).toHaveLength(1);
  });

  for (const [name, kind] of ROLES) {
    it(`AUTH-07 ${name}: 성공하면 이 기기에서 로그아웃하고 C-02로 가며 '탈퇴했어요'가 보인다`, async () => {
      const app = await openC08From(kind);
      await pressC08Withdraw(app);
      await expectC02(app);
      expect(deleteInvokes()).toHaveLength(1);
      expect(d().signOutCalls.length).toBeGreaterThanOrEqual(1);
      // 서버 탈퇴가 먼저, 이 기기 로그아웃은 그 뒤
      expect(d().events.indexOf("invoke:delete-account")).toBeLessThan(
        d().events.lastIndexOf("signOut"),
      );
      await app.lib.waitFor(() => expect(notice(app)).toContain(WITHDRAWN_DONE), {
        timeout: 3000,
      });
      expect(tab(app, ME_TAB)).toBeUndefined();
    });
  }

  for (const [label, mode] of [
    ["서버 오류 응답", "internal"],
    ["네트워크 오류", "network"],
  ] as const) {
    it(`AUTH-07 실패(${label})하면 C-08에 남고 '${WITHDRAW_FAIL}'가 보이며, 로그아웃하지 않고 다시 누를 수 있다`, async () => {
      const app = await openC08From("student");
      d().invokeErrors["delete-account"] = mode;
      await pressC08Withdraw(app);
      await app.lib.waitFor(() => expect(notice(app)).toContain(WITHDRAW_FAIL), { timeout: 3000 });
      expect(onC08(app)).toBe(true);
      expect(d().signOutCalls).toHaveLength(0);
      expect(notice(app)).not.toContain(WITHDRAWN_DONE);
      // 다시 누르면 다시 부르고, 이번에 성공하면 C-02
      delete d().invokeErrors["delete-account"];
      const b = withdrawButtons(app)[0] as Node;
      expect(isDisabled(b)).toBe(false);
      await pressC08Withdraw(app);
      await app.lib.waitFor(() => expect(deleteInvokes()).toHaveLength(2), { timeout: 3000 });
      await expectC02(app);
    });
  }
});

// ===========================================================================
// 완료 조건 4: 탈퇴한 계정으로 다시 로그인
// ===========================================================================

describe("#169 완료 조건 4 탈퇴한 계정으로 로그인하면 '탈퇴한 계정이에요'(삭제 예정일·문의처·[로그아웃]) — AUTH-07", () => {
  for (const [name, kind] of [
    ["학생", "student"],
    ["트레이너", "trainer"],
  ] as const) {
    it(`AUTH-07 탈퇴한 ${name} 계정: 역할 화면·'준비 중' 대신 '탈퇴한 계정이에요', 삭제 예정일·문의처·[로그아웃]이 보인다`, async () => {
      const uid = kind === "trainer" ? TRAINER : S.S1;
      const app = await loginWith(uid, withdrawnView(uid));
      await app.screen.findByText(WITHDRAWN_TITLE, { exact: false }, { timeout: 3000 });
      await app.lib.waitFor(() => expect(allText(app)).toMatch(WITHDRAWN_DATE), { timeout: 3000 });
      const text = allText(app);
      expect(text).toContain(SUPPORT_EMAIL);
      expect(text).not.toContain(ROLE_PENDING_TITLE);
      expect(tab(app, ME_TAB)).toBeUndefined();
      expect(withdrawButtons(app)).toHaveLength(0);
      expect(buttons(app, LOGOUT).filter((b) => !isTab(b))).toHaveLength(1);
    });
  }

  it("AUTH-07 '탈퇴한 계정이에요' 화면의 [로그아웃]을 누르면 로그아웃하고 C-02로 간다", async () => {
    const app = await loginWith(S.S1, withdrawnView(S.S1));
    await app.screen.findByText(WITHDRAWN_TITLE, { exact: false }, { timeout: 3000 });
    const before = confirmShownCount(app);
    await press(app, buttons(app, LOGOUT).filter((b) => !isTab(b))[0]);
    await flush(app);
    if (confirmShownCount(app) > before) {
      const dialog = await waitConfirm(app, before);
      await dialog.press("로그아웃");
    }
    await app.lib.waitFor(() => expect(d().signOutCalls.length).toBeGreaterThanOrEqual(1), {
      timeout: 3000,
    });
    await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 });
    expect(deleteInvokes()).toHaveLength(0);
  });
});

// ===========================================================================
// 완료 조건 16: 카카오·구글·이메일 계정은 애플 창 없이
// ===========================================================================

describe("#169 완료 조건 16 카카오·구글·이메일(테스트) 계정은 애플 확인 창 없이 탈퇴한다 — AUTH-07", () => {
  for (const provider of ["kakao", "google", "email"]) {
    it(`AUTH-07 ${provider} 계정: 애플 창(signInAsync·refreshAsync)을 띄우지 않고 코드 없이 delete-account를 부른다`, async () => {
      const app = await openC08From("student", provider);
      await pressC08Withdraw(app);
      await expectC02(app);
      expect(d().appleCalls).toEqual([]);
      expect(deleteInvokes()).toHaveLength(1);
      const body = (deleteInvokes()[0]?.body ?? {}) as Record<string, unknown>;
      expect(body).not.toHaveProperty("apple_authorization_code");
      for (const key of ["user_id", "id", "userId", "student_id", "trainer_id"])
        expect(body).not.toHaveProperty(key);
    });
  }
});
