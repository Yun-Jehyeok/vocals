// #134 파일럿 로그아웃(S-19 최소·T-23 [로그아웃]) 인수 테스트(QA) — 렌더 테스트. 완료 조건 1~10.
// 근거: 이슈 #134 완료 조건 1~10(기획), docs/screens.md S-19·T-23·C-07 #134 줄·docs/decisions.md 2026-12-15(docs PR #135, 아직 main 밖),
//   AUTH-07, NOTI-01(#85 완료 조건 17), TRN-02(#81 완료 조건 9). 세계(사람·수강·숙제·채팅)와 대역은 85-app.test.tsx와 같다.
//
// 화면 모양(줄인지 버튼인지, 확인 창이 Alert인지 화면 안 창인지)은 디자인이 아직 정하지 않았다.
// 이 파일은 완료 조건에 적힌 접근성 이름·문구·흐름·호출만 판정한다.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(화면을 찾는 방법·외부 경계). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// - 탭바: 학생·트레이너 모두 role "tab", 이름 "내 정보"(기존 TabBar). 학생 [내 정보]는 더 이상 "준비 중" 안내를 띄우지 않는다.
// - S-19 머리: 닉네임 글자(users.nickname 그대로)와 caption 글자 정확히 "학생". 사진이 있으면 그 주소(users.profile_image_url)를
//   source.uri로 쓰는 Image, 없으면 Image 없이 기본 모양. 닉네임과 "학생"을 함께 담은 가장 가까운 요소를 "머리"로 본다.
// - S-19 줄: role button(탭·[로그아웃] 밖). #180·#182를 합친 뒤로 S-19에는 "준비 중이에요"를 띄우는 줄이 없다.
//   #142부터 [프로필 수정]은 학생 프로필 수정 화면을 연다 — 142-app 완료 조건 1.
//   #180부터 [수강권]은 S-06을 열고 [결제 내역]은 파일럿에서 숨긴다(T4) — 180-app 완료 조건 1·11.
//   #182부터 [설정]은 C-07을 연다 — 182-settings-app 완료 조건 1.
//   여기서는 S-19의 줄을 하나씩 눌러 모두 다른 화면으로 가고 "준비 중이에요" 안내가 없는지만 본다.
// - T-23 줄: #81 그대로(이름에 "링크 공유"인 줄 → T-05, 상품·후기·정산 계좌·정산 내역 → "준비 중이에요").
//   #182부터 [설정]은 C-07을 연다(182-settings-app 완료 조건 1).
//   #142부터 [프로필 편집]은 T-03을 연다 — 그 판정은 142-app 완료 조건 10·15가 한다.
// - [로그아웃]: S-19·T-23에 role button, 이름 정확히 "로그아웃". 누르면 바로 로그아웃하지 않고 확인 창을 띄운다.
//   확인 창은 둘 중 하나:
//     (가) Alert.alert(제목 또는 본문에 "로그아웃할까요?", …, 버튼 [{ text: "취소" }, { text: "로그아웃", onPress }])
//     (나) 화면 안 창: 글자 "로그아웃할까요?"와 role button "취소"·"로그아웃"을 함께 담은 요소(Modal 등)
// - 확인 창 [로그아웃] → AuthProvider.signOut(= unregister-push-token 뒤 auth.signOut({ scope: "local" })) 한 번.
//   끝날 때까지 [로그아웃]을 다시 눌러도 확인 창이 다시 뜨지 않고 signOut을 다시 부르지 않는다.
// - 성공: C-02(“카카오로 시작하기”)로 가고 탭바가 없으며 뒤로 갈 곳이 없다(router.canGoBack() false).
// - 실패(signOut false: auth.signOut이 { error }를 돌려주거나 던짐): 그 화면(탭바 "내 정보"·[로그아웃])에 남고
//   "로그아웃하지 못했어요. 다시 시도해 주세요."가 화면 글(accessibilityRole "alert" 권장) 또는 Alert로 보인다. [로그아웃]은 다시 눌린다.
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
    storage_key: `qa134pb-${vid.slice(-6)}`,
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
      profileRow(TRAINER, TRAINER_NAME, "qa134me000001"),
      profileRow(TRAINER2, TRAINER2_NAME, "qa134me000002"),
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

const TEST_SUPABASE_URL = "https://qa134testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa134_test_key";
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
const DOUBLES_KEY = "__qa134_doubles__";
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
    const token = `qa134tok-${String(v.id).slice(-6)}`;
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
        { testID: "qa134-video-view", accessibilityLabel: "영상 재생기" },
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
          access_token: "qa134-access-token",
          refresh_token: "qa134-refresh-token",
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
                  id: "qa134",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa134testref.supabase.co/auth/v1/authorize?provider=kakao",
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
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa134-auth-code`,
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
    token: "ExponentPushToken[qa134-app-device]",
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
    getDevicePushTokenAsync: async () => ({ type: "ios", data: "qa134-device-token" }),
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
    scheduleNotificationAsync: async () => "qa134-local",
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
const EAS_PROJECT_ID = "qa134-eas-project-id";
const ME_TAB = "내 정보";
const LOGOUT = /^로그아웃$/;
const CANCEL = /^취소$/;
const CONFIRM_TITLE = "로그아웃할까요?";
const FAIL_TEXT = "로그아웃하지 못했어요. 다시 시도해 주세요.";
const PREPARING = "준비 중이에요";
const STUDENT_CAPTION = "학생";
const TRAINER_SLUG = "qa134me000001";
const PHOTO_URL = `${TEST_SUPABASE_URL}/storage/v1/object/public/profile-images/${S.S1}/qa134-me.jpg`;
// #142: "프로필 수정"은 준비 중이 아니라 수정 화면을 연다(142-app 완료 조건 1). 여기서 뺀다.
// #180: [수강권]은 S-06을 열고 [결제 내역]은 파일럿에서 숨긴다(T4) — 180-app.test.tsx 완료 조건 1·11이 본다.
// #182: [설정]은 C-07을 연다(182-settings-app 완료 조건 1). 그래서 S-19에 "준비 중" 줄 목록(S19_ROWS)은 없다.
/** T-23 기존 줄(#81 완료 조건 9와 같다). [링크 공유] 밖. #182: "설정"은 C-07을 연다 */
const T23_SHARE = /링크 공유/;
// #142: "프로필 편집"은 준비 중이 아니라 T-03을 연다(142-app 완료 조건 10·15). 여기서 뺀다.
const T23_OTHERS: [string, RegExp][] = [
  ["레슨 상품", /상품/],
  ["받은 후기", /후기/],
  ["정산 계좌", /정산 계좌/],
  ["정산 내역", /정산 내역/],
];
const linkOf = (slug: string) => `vocals://t/${slug}`;

const invokesOf = (name: string) => d().invokes.filter((i) => i.name === name);
const alertCalls = (): unknown[][] => alertSpies.flatMap((s) => s.mock.calls as unknown[][]);
const notice = (app: App) => [allText(app), ...lastAlertText()].join("\n");
const preparingCount = (app: App) =>
  lastAlertText().filter((s) => s.includes(PREPARING)).length +
  (allText(app).match(/준비 중이에요/g) ?? []).length;
const canGoBack = () =>
  (sharedLibs.get("expo-router") as { router: { canGoBack: () => boolean } }).router.canGoBack();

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
/** a·b 노드를 함께 담은 가장 가까운 조상 */
function commonAncestor(a: Node, b: Node): Node | null {
  for (let n: Node | null = a; n; n = n.parent) if (contains(n, b)) return n;
  return null;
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
async function pressScreenLogout(app: App) {
  await press(app, screenLogout(app));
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
/** 같은 앱에서 C-02 [카카오로 시작하기]로 그 계정에 로그인한다 */
async function signInAs(app: App, uid: string, kind: Role) {
  d().tables = viewOf(uid);
  d().userId = uid;
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 }));
  await waitHome(app, kind, uid);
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
/** 트레이너 [내 정보] → T-23([링크 공유]가 보일 때까지, [로그아웃]과 상관없이. 완료 조건 4) */
async function loginAndOpenT23() {
  const app = await login("trainer");
  const meTab = tab(app, ME_TAB);
  if (!meTab) throw new Error('탭바에 "내 정보" 탭이 없다');
  await press(app, meTab);
  await app.lib.waitFor(
    () => expect(buttons(app, T23_SHARE).filter((b) => !isTab(b)).length).toBeGreaterThan(0),
    { timeout: 3000 },
  );
  return app;
}
/** 줄(role button, 탭·[로그아웃] 제외) */
function rowButtons(app: App, re: RegExp): Node[] {
  return buttons(app, re).filter(
    (b) => !isTab(b) && !LOGOUT.test(textOf(b).trim()) && !T23_SHARE.test(textOf(b)),
  );
}
/** 그 화면(내 정보)에 남아 있는가 */
function onMe(app: App): boolean {
  return Boolean(tab(app, ME_TAB)) && screenLogoutButtons(app).length > 0;
}
async function expectC02(app: App) {
  await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 });
  await app.lib.waitFor(() => expect(tab(app, ME_TAB)).toBeUndefined(), { timeout: 3000 });
  expect(screenLogoutButtons(app)).toHaveLength(0);
}
/** S-19 머리: 닉네임과 caption "학생"을 함께 담은 가장 가까운 요소 */
function s19Header(app: App, nickname: string): Node | null {
  for (const nick of textNodes(app, nickname, true))
    for (const cap of textNodes(app, STUDENT_CAPTION, true)) {
      const a = commonAncestor(nick, cap);
      if (a) return headerRegion(a);
    }
  return null;
}
function hasButton(root: Node): boolean {
  const isButton = (x: Node) => x.props.accessibilityRole === "button" || x.props.role === "button";
  const walk = (x: Node | string): boolean =>
    typeof x !== "string" && (isButton(x) || x.children.some(walk));
  return walk(root);
}
/** 머리 영역: 닉네임·caption의 공통 조상에서 줄(role button)을 담기 직전까지 넓힌 요소(사진은 그 옆에 있다) */
function headerRegion(start: Node): Node {
  let cur = start;
  while (cur.parent && !hasButton(cur.parent)) cur = cur.parent;
  return cur;
}
function imageUris(root: Node): string[] {
  const out: string[] = [];
  const walk = (n: Node | string) => {
    if (typeof n === "string") return;
    // Image(react-native)·expo-image 모두 source.uri로 본다
    const src = n.props.source as { uri?: unknown } | { uri?: unknown }[] | undefined;
    const list = Array.isArray(src) ? src : src && typeof src === "object" ? [src] : [];
    for (const s of list) if (typeof s?.uri === "string" && !out.includes(s.uri)) out.push(s.uri);
    n.children.forEach(walk);
  };
  walk(root);
  return out;
}
/** 확인 창 [로그아웃]까지 누른다 */
async function confirmLogout(app: App) {
  const before = confirmShownCount(app);
  await pressScreenLogout(app);
  const dialog = await waitConfirm(app, before);
  await dialog.press("로그아웃");
  return dialog;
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

const ROLES: [string, Role][] = [
  ["S-19(학생)", "student"],
  ["T-23(트레이너)", "trainer"],
];

// ===========================================================================
// 완료 조건 1: 학생 [내 정보] → S-19
// ===========================================================================

describe("#134 완료 조건 1 학생 탭바 [내 정보]는 '준비 중' 대신 S-19를 연다 — AUTH-07", () => {
  it("AUTH-07 [내 정보]를 누르면 '준비 중이에요' 안내 없이 S-19가 열리고 머리에 닉네임·'학생'이 보인다(사진 없음 → 기본 모양)", async () => {
    const app = await login("student");
    const before = preparingCount(app);
    await openMe(app);
    expect(preparingCount(app)).toBe(before);
    const header = s19Header(app, NICK[S.S1] as string);
    if (!header) throw new Error(`S-19 머리(닉네임 "${NICK[S.S1]}"와 caption "학생")가 없다`);
    expect(imageUris(header)).toEqual([]);
  });
  it("AUTH-07 내 프로필 사진이 있으면 S-19 머리에 그 사진이 보인다", async () => {
    const app = await loginAndOpenMe("student", { photo: PHOTO_URL });
    const header = s19Header(app, NICK[S.S1] as string);
    if (!header) throw new Error(`S-19 머리(닉네임 "${NICK[S.S1]}"와 caption "학생")가 없다`);
    expect(imageUris(header)).toContain(PHOTO_URL);
  });
});

// ===========================================================================
// 완료 조건 2: S-19 줄은 "준비 중"만
// ===========================================================================

describe("#134 완료 조건 2 S-19에는 '준비 중이에요' 안내를 띄우는 줄이 없다 — AUTH-07", () => {
  it("AUTH-07 S-19 줄을 하나씩 누르면 모두 다른 화면이 열리고 '준비 중이에요' 안내·로그아웃이 없다", async () => {
    const first = await loginAndOpenMe("student");
    // [로그아웃]은 확인 창을 띄운다(완료 조건 3·5가 본다). textOf가 접근성 이름과 글을 이어 붙여 LOGOUT(^…$)에 안 걸리므로 여기서 뺀다
    const names = rowButtons(first, /./)
      .map((b) => textOf(b).trim())
      .filter((n) => !/로그아웃/.test(n));
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      // 한 it 안에서 다시 로그인한다: 앞 줄의 세션이 남지 않게 테스트 대역을 새로 만든다
      await stopApp();
      (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
      const app = await loginAndOpenMe("student");
      const row = rowButtons(app, /./).find((b) => textOf(b).trim() === name);
      if (!row) throw new Error(`S-19에 "${name}" 줄(role button)이 없다`);
      const before = preparingCount(app);
      const path = pathname(app);
      await press(app, row);
      await app.lib.waitFor(() => expect(pathname(app)).not.toBe(path), { timeout: 3000 });
      expect({ name, preparing: preparingCount(app) }).toEqual({ name, preparing: before });
      expect(d().signOutCalls).toHaveLength(0);
    }
  });
});

// ===========================================================================
// 완료 조건 3·4: [로그아웃]이 보인다, T-23 기존 줄은 그대로
// ===========================================================================

// #182: T-23 "설정" 줄은 "준비 중"이 아니라 C-07을 연다(182-settings-app 완료 조건 1). 그 판정을 여기서 뺐다.
describe("#134 완료 조건 3 S-19·T-23에 [로그아웃]이 보인다 — AUTH-07", () => {
  it.each(ROLES)("AUTH-07 %s에 [로그아웃]이 보인다", async (_n, kind) => {
    const app = await loginAndOpenMe(kind);
    expect(screenLogoutButtons(app).length).toBeGreaterThan(0);
  });
});

describe("#134 완료 조건 4 T-23 [링크 공유]는 T-05, 나머지 기존 줄은 '준비 중' — TRN-02", () => {
  it("TRN-02 [링크 공유]를 누르면 T-05(내 링크)가 열린다. '준비 중' 안내는 없다", async () => {
    const app = await loginAndOpenT23();
    const share = buttons(app, T23_SHARE).filter((b) => !isTab(b))[0];
    if (!share) throw new Error("T-23에 [링크 공유]가 없다");
    const before = preparingCount(app);
    await press(app, share);
    await app.lib.waitFor(() => expect(allText(app)).toContain(linkOf(TRAINER_SLUG)), {
      timeout: 3000,
    });
    expect(preparingCount(app)).toBe(before);
  });
  it.each(T23_OTHERS)(
    "TRN-02 T-23 '%s' 줄을 누르면 '준비 중이에요' 안내만, T-23에 남는다",
    async (_name, re) => {
      const app = await loginAndOpenT23();
      const row = rowButtons(app, re)[0];
      if (!row) throw new Error(`T-23에 "${_name}" 줄이 없다`);
      const before = preparingCount(app);
      const path = pathname(app);
      await press(app, row);
      await app.lib.waitFor(() => expect(preparingCount(app)).toBeGreaterThan(before));
      expect(pathname(app)).toBe(path);
      expect(tab(app, ME_TAB)).toBeTruthy();
      expect(buttons(app, T23_SHARE).filter((b) => !isTab(b)).length).toBeGreaterThan(0);
      expect(allText(app)).not.toContain(linkOf(TRAINER_SLUG));
    },
  );
});

// ===========================================================================
// 완료 조건 5: 확인 창 [취소]
// ===========================================================================

describe("#134 완료 조건 5 [로그아웃] → 확인 창 '로그아웃할까요?' [취소]·[로그아웃], [취소]는 로그아웃하지 않는다 — AUTH-07", () => {
  it.each(ROLES)(
    "AUTH-07 %s [로그아웃]을 누르면 확인 창이 뜨고 아직 로그아웃하지 않는다",
    async (_n, kind) => {
      const app = await loginAndOpenMe(kind);
      await pressScreenLogout(app);
      const dialog = await waitConfirm(app);
      expect(dialog.labels()).toEqual(expect.arrayContaining(["취소", "로그아웃"]));
      expect(d().signOutCalls).toHaveLength(0);
      expect(invokesOf("unregister-push-token")).toHaveLength(0);
    },
  );
  it.each(ROLES)(
    "AUTH-07 %s 확인 창 [취소]를 누르면 그 화면에 남고 signOut을 부르지 않는다",
    async (_n, kind) => {
      const app = await loginAndOpenMe(kind);
      await pressScreenLogout(app);
      const dialog = await waitConfirm(app);
      await dialog.press("취소");
      await flush(app);
      expect(d().signOutCalls).toHaveLength(0);
      expect(d().events).not.toContain("signOut");
      expect(invokesOf("unregister-push-token")).toHaveLength(0);
      expect(screenDialog(app)).toBeNull();
      expect(onMe(app)).toBe(true);
      expect(buttons(app, KAKAO_LABEL)).toHaveLength(0);
    },
  );
});

// ===========================================================================
// 완료 조건 6: 한 번만
// ===========================================================================

describe("#134 완료 조건 6 확인 창 [로그아웃] → signOut 한 번, 끝날 때까지 다시 눌리지 않는다 — AUTH-07", () => {
  it.each(ROLES)(
    "AUTH-07 %s 로그아웃이 끝나기 전에 [로그아웃]을 여러 번 눌러도 확인 창이 다시 뜨지 않고 signOut은 한 번",
    async (_n, kind) => {
      const app = await loginAndOpenMe(kind);
      d().signOutHold = deferred();
      const dialog = await confirmLogout(app);
      await app.lib.waitFor(() => expect(d().signOutCalls).toHaveLength(1), { timeout: 3000 });
      const shown = confirmShownCount(app);
      // 화면의 [로그아웃]을 순서대로 두 번 더 누른다(눌리지 않으면 아무 일도 없다)
      for (let i = 0; i < 2; i++) {
        const again = screenLogoutButtons(app)[0];
        if (again) await press(app, again);
      }
      // 화면 안 확인 창이 남아 있으면 그 [로그아웃]도 다시 누른다
      if (dialog.kind === "screen") {
        const box = screenDialog(app);
        const inBox = box ? buttons(app, LOGOUT).find((b) => contains(box, b)) : undefined;
        if (inBox) await press(app, inBox);
      }
      expect(confirmShownCount(app)).toBeLessThanOrEqual(shown);
      expect(d().signOutCalls).toHaveLength(1);
      d().signOutHold?.resolve();
      await expectC02(app);
      expect(d().signOutCalls).toHaveLength(1);
      expect(d().events.filter((e) => e === "signOut")).toHaveLength(1);
    },
  );
});

// ===========================================================================
// 완료 조건 7: 성공 → C-02, 뒤로 가기 없음
// ===========================================================================

describe("#134 완료 조건 7 signOut이 성공하면 C-02로 가고 뒤로 가기로 탭 화면에 돌아가지 않는다 — AUTH-07", () => {
  it.each(ROLES)("AUTH-07 %s 로그아웃 → C-02, 뒤로 갈 곳이 없다", async (_n, kind) => {
    const app = await loginAndOpenMe(kind);
    await confirmLogout(app);
    await expectC02(app);
    expect(canGoBack()).toBe(false);
    expect(notice(app)).not.toContain(FAIL_TEXT);
  });
});

// ===========================================================================
// 완료 조건 8: 실패 → 그 화면에 남고 안내, 다시 누를 수 있다
// ===========================================================================

describe("#134 완료 조건 8 signOut이 실패하면 그 화면에 남고 안내, [로그아웃]을 다시 누를 수 있다 — AUTH-07", () => {
  it.each<[string, Role, "error" | "throw"]>([
    ["S-19(학생), 오류 응답", "student", "error"],
    ["S-19(학생), 네트워크 예외", "student", "throw"],
    ["T-23(트레이너), 오류 응답", "trainer", "error"],
    ["T-23(트레이너), 네트워크 예외", "trainer", "throw"],
  ])(
    "AUTH-07 %s: 안내 '로그아웃하지 못했어요. 다시 시도해 주세요.'가 보이고 그 화면에 남는다. 다시 누르면 로그아웃된다",
    async (_n, kind, mode) => {
      const app = await loginAndOpenMe(kind);
      d().signOutMode = mode;
      await confirmLogout(app);
      await app.lib.waitFor(() => expect(notice(app)).toContain(FAIL_TEXT), { timeout: 3000 });
      expect(d().signOutCalls).toHaveLength(1);
      expect(onMe(app)).toBe(true);
      expect(buttons(app, KAKAO_LABEL)).toHaveLength(0);
      // 다시 시도: 이번에는 성공
      d().signOutMode = "ok";
      await confirmLogout(app);
      await expectC02(app);
      expect(d().signOutCalls).toHaveLength(2);
    },
  );
});

// ===========================================================================
// 완료 조건 9: 푸시 토큰 해제 뒤 이 기기 세션만 끝낸다
// ===========================================================================

describe("#134 완료 조건 9 로그아웃은 기존 signOut 그대로: unregister-push-token 뒤 이 기기 세션만 끝낸다 — NOTI-01", () => {
  it.each(ROLES)(
    "NOTI-01 %s 로그아웃: 이 기기 토큰으로 unregister-push-token을 한 번 부른 뒤 auth.signOut({ scope: 'local' })",
    async (_n, kind) => {
      const app = await loginAndOpenMe(kind);
      await confirmLogout(app);
      await expectC02(app);
      expect(invokesOf("unregister-push-token").map((i) => i.body)).toEqual([
        { token: d().notif.token },
      ]);
      const ev = d().events;
      expect(ev.indexOf("invoke:unregister-push-token")).toBeGreaterThanOrEqual(0);
      expect(ev.indexOf("invoke:unregister-push-token")).toBeLessThan(ev.indexOf("signOut"));
      expect(d().signOutCalls).toEqual([{ scope: "local" }]);
    },
  );
});

// ===========================================================================
// 완료 조건 10: 같은 기기에서 다른 계정으로
// ===========================================================================

describe("#134 완료 조건 10 로그아웃 뒤 같은 기기(앱을 끄지 않음)에서 다른 역할 계정으로 로그인하면 그 계정의 첫 화면 — AUTH-07", () => {
  it("AUTH-07 학생 로그아웃 → 트레이너 로그인: T-06이 열리고 [내 정보]는 T-23(트레이너)이다", async () => {
    const app = await loginAndOpenMe("student");
    await confirmLogout(app);
    await expectC02(app);
    await signInAs(app, TRAINER, "trainer");
    expect(tab(app, "찾기")).toBeUndefined();
    await openMe(app);
    await app.lib.waitFor(() => expect(buttons(app, T23_SHARE).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    expect(textNodes(app, "트레이너", true).length).toBeGreaterThan(0);
    expect(textNodes(app, STUDENT_CAPTION, true)).toHaveLength(0);
  });
  it("AUTH-07 트레이너 로그아웃 → 학생 로그인: S-04가 열리고 [내 정보]는 S-19(그 학생 닉네임·'학생')이다", async () => {
    const app = await loginAndOpenMe("trainer");
    await confirmLogout(app);
    await expectC02(app);
    await signInAs(app, S.S1, "student");
    expect(tab(app, "찾기")).toBeTruthy();
    expect(allText(app)).not.toContain("오늘의 레슨");
    await openMe(app);
    expect(s19Header(app, NICK[S.S1] as string)).not.toBeNull();
    expect(buttons(app, T23_SHARE).filter((b) => !isTab(b))).toHaveLength(0);
  });
  // QA 판정 때 더함: 완료 조건 10의 "S-04·S-05" 중 S-05 갈래(수강 관계가 없는 학생)
  it("AUTH-07 트레이너 로그아웃 → 수강 관계가 없는 학생 로그인: S-05가 열리고 [내 정보]는 S-19다", async () => {
    const app = await loginAndOpenMe("trainer");
    await confirmLogout(app);
    await expectC02(app);
    const view = viewOf(S.S1);
    view.enrollments = [];
    view.tickets = [];
    view.lesson_sessions = [];
    d().tables = view;
    d().userId = S.S1;
    await press(
      app,
      await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 }),
    );
    await app.screen.findByText(
      "아직 수강 중인 트레이너가 없어요.",
      { exact: false },
      { timeout: 3000 },
    );
    expect(tab(app, "찾기")).toBeTruthy();
    expect(allText(app)).not.toContain("오늘의 레슨");
    await openMe(app);
    expect(s19Header(app, NICK[S.S1] as string)).not.toBeNull();
    expect(buttons(app, T23_SHARE).filter((b) => !isTab(b))).toHaveLength(0);
  });
});
