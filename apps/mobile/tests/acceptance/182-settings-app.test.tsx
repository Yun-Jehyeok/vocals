// #182 설정(C-07) 인수 테스트(QA) — 렌더 테스트. 완료 조건 1~9.
// 근거: 이슈 #182 완료 조건 1~9(기획), docs/screens.md C-07 #182 줄·S-19·T-23(#183로 main에 merge됨),
//   docs/tech-stack.md 3.12(EXPO_PUBLIC_SUPPORT_EMAIL·EXPO_PUBLIC_TERMS_URL·EXPO_PUBLIC_PRIVACY_URL), docs/decisions.md 2026-12-11(#85 (2))·
//   2026-12-15(#134 (4)), NOTI-01, CHAT-07, CHAT-08, DM-06, NFR-02(+AUTH-07 회귀). 세계(사람·수강·숙제·채팅)와 대역은 169-app.test.tsx와 같다.
// 결정 대기는 추천안으로 썼다: 팀장 T1(로그아웃·탈퇴는 S-19·T-23 그대로), T2(학생·트레이너 같은 화면), T3(앱 정보는 버전만),
//   PM P1 A(약관·처리방침 주소는 앱 설정 값, 비면 줄 없음), P2 A(알림 종류별 스위치 없음). 답이 바뀌면 QA가 고친다.
//
// 화면 모양은 디자인이 아직 정하지 않았다. 이 파일은 완료 조건에 적힌 접근성 이름·문구·흐름·호출만 판정한다.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(화면을 찾는 방법·외부 경계). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// - 진입: S-19·T-23(승인·정지) "앱" 묶음의 role button, 이름 정확히 "설정"(지금 줄 그대로). 누르면 "준비 중이에요" 안내 없이
//   C-07이 쌓이는 화면(stack)으로 열린다(주소가 바뀌고 앞 화면은 aria-hidden으로 가려진다).
// - C-07을 찾는 법: role button 이름 정확히 "기기 알림 설정 열기"와 글자 "앱 정보"가 함께 보인다. AppBar 뒤로 가기는
//   role button 이름 정확히 "뒤로 가기"(AppBar 기본). 누르면 연 화면(S-19·T-23, 같은 주소)으로 돌아온다.
// - 알림 권한: expo-notifications getPermissionsAsync()의 status가 "granted"면 화면 글 정확히 "켜짐", 그 밖("denied"·
//   "undetermined")이면 정확히 "꺼짐"(둘 중 하나만 보인다). C-07을 열 때 읽고, react-native AppState "change"가 "active"가 될 때
//   (기기 설정에서 돌아올 때) 다시 읽는다. requestPermissionsAsync는 C-07에서 부르지 않는다.
// - [기기 알림 설정 열기] → react-native Linking.openSettings() 한 번(expo-linking openSettings도 같은 함수를 부른다).
// - 안내 글 "채팅 알림은 채팅방 메뉴에서 방마다 끌 수 있어요"(끝 마침표는 있어도 된다). C-07에 role "switch"는 없다.
// - 문의하기: EXPO_PUBLIC_SUPPORT_EMAIL(앞뒤 공백 지운 값)이 있으면 그 이메일 글자가 보이고, 이름(라벨 또는 안의 글)에 그 이메일이 든
//   role button 또는 link("복사"가 든 것은 빼고)를 누르면 Linking.openURL("mailto:<이메일>")(뒤에 ?… 붙여도 됨).
//   메일 앱이 없을 때(Linking.canOpenURL이 false이거나 openURL이 거부): 이름에 "복사"가 든 role button이 보이거나(늘 보여도 된다)
//   Alert 버튼 text에 "복사"가 든 것이 뜨고, 누르면 expo-clipboard setStringAsync(<이메일>) 한 번. 값이 비면 C-07에 "문의" 낱말과
//   이메일이 없다(묶음 제목도 숨긴다).
// - 이용약관·개인정보 처리방침: EXPO_PUBLIC_TERMS_URL·EXPO_PUBLIC_PRIVACY_URL(앞뒤 공백 지운 값). 값이 있는 것만 role button 또는
//   link, 이름 정확히 "이용약관"·"개인정보 처리방침". 누르면 그 주소 그대로 기기 브라우저로 연다: Linking.openURL(주소) 또는
//   expo-web-browser openBrowserAsync(주소) 중 하나, 한 번. 값이 없으면 그 낱말 자체가 C-07에 없다("준비 중" 줄로 두지 않는다).
//   C-02 약관 문장의 두 낱말도 값이 있으면 같은 주소를 같은 방법으로 열고 "준비 중" 안내를 띄우지 않는다.
//   값이 없을 때 C-02 두 낱말은 지금처럼 "준비 중" 안내(56-app 결정 4 판정 그대로, 이 파일은 판정하지 않는다).
// - 앱 정보: 글자 "앱 정보"와 앱 버전 글자. 버전은 expo-constants Constants.expoConfig.version(= apps/mobile/app.json expo.version,
//   지금 "0.1.0")에서 읽는다(jest에서는 expoConfig가 비어 있어 테스트가 app.json 값을 넣는다). 빌드 번호·업데이트 id는 넣지 않는다(T3).
// - 로그아웃·탈퇴: C-07에는 role button "로그아웃"·"탈퇴하기"가 없다. S-19·T-23에는 그대로 있다(#134·#169 판정 그대로).
// - 서버: C-07을 여는 동안 supabase from(읽기·쓰기)·rpc·functions.invoke를 부르지 않는다. 서버가 모두 실패해도 C-07은 다 보인다.
import { readFileSync } from "node:fs";
import { join } from "node:path";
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
// #182: 문의처 이메일 복사(메일 앱이 없을 때). 부르면 기록한다.
jest.mock("expo-clipboard", () => ({
  setStringAsync: async (text: string) => {
    mockDoubles().clipboard.push(text);
    return true;
  },
  getStringAsync: async () => "",
}));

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
    storage_key: `qa182pb-${vid.slice(-6)}`,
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
      profileRow(TRAINER, TRAINER_NAME, "qa182me000001"),
      profileRow(TRAINER2, TRAINER2_NAME, "qa182me000002"),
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

const TEST_SUPABASE_URL = "https://qa182testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa182_test_key";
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
    /** #182: supabase from(table) 호출(읽기·쓰기 모두) */
    froms: [] as string[],
    /** #182: expo-clipboard setStringAsync 인자 */
    clipboard: [] as string[],
    /** #182: expo-web-browser openBrowserAsync 주소 */
    browserOpens: [] as string[],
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
const DOUBLES_KEY = "__qa182_doubles__";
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
    const token = `qa182tok-${String(v.id).slice(-6)}`;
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
        { testID: "qa182-video-view", accessibilityLabel: "영상 재생기" },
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
          access_token: "qa182-access-token",
          refresh_token: "qa182-refresh-token",
          token_type: "bearer",
          expires_in: 3600,
          expires_at: now + 3600,
          user: {
            id: mockDoubles().userId,
            aud: "authenticated",
            role: "authenticated",
            email: "",
            app_metadata: {
              provider: "kakao",
              providers: ["kakao"],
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
        mockDoubles().froms.push(table);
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
                  id: "qa182",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa182testref.supabase.co/auth/v1/authorize?provider=kakao",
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
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa182-auth-code`,
    }),
    maybeCompleteAuthSession: () => ({ type: "failed", message: "QA 대역" }),
    warmUpAsync: async () => ({}),
    coolDownAsync: async () => ({}),
    dismissAuthSession: () => undefined,
    dismissBrowser: () => undefined,
    openBrowserAsync: async (url: string) => {
      mockDoubles().browserOpens.push(url);
      return { type: "opened" };
    },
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
  // #182: react-native의 Linking·AppState는 읽을 때 모듈 표에서 꺼내므로 resetModules 뒤에 대역을 건다
  installDeviceSpies();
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
    token: "ExponentPushToken[qa182-app-device]",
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
    getDevicePushTokenAsync: async () => ({ type: "ios", data: "qa182-device-token" }),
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
    scheduleNotificationAsync: async () => "qa182-local",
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

const KAKAO_LABEL = "카카오로 시작하기";
const EAS_PROJECT_ID = "qa182-eas-project-id";
const ME_TAB = "내 정보";
const LOGOUT = /^로그아웃$/;
const CANCEL = /^취소$/;
const CONFIRM_TITLE = "로그아웃할까요?";

const invokesOf = (name: string) => d().invokes.filter((i) => i.name === name);
const alertCalls = (): unknown[][] => alertSpies.flatMap((s) => s.mock.calls as unknown[][]);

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
/** 화면의 [로그아웃](확인 창 안 버튼·탭 제외) */
function screenLogoutButtons(app: App): Node[] {
  const dialog = screenDialog(app);
  return buttons(app, LOGOUT).filter((b) => !isTab(b) && !(dialog && contains(dialog, b)));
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
// ---------------------------------------------------------------------------
// #182 도우미
// ---------------------------------------------------------------------------

const SETTINGS_ROW = /^설정$/;
const OPEN_DEVICE_SETTINGS = /^기기 알림 설정 열기$/;
const APP_INFO = "앱 정보";
const BACK = /^뒤로 가기$/;
const WITHDRAW = /^탈퇴하기$/;
const ON = "켜짐";
const OFF = "꺼짐";
const CHAT_MUTE_NOTE = "채팅 알림은 채팅방 메뉴에서 방마다 끌 수 있어요";
const PREPARING = "준비 중이에요";
const SUPPORT_EMAIL = "qa182-help@example.test";
const TERMS_URL = "https://qa182.example.test/terms";
const PRIVACY_URL = "https://qa182.example.test/privacy";
const TERMS = /^이용약관$/;
const PRIVACY = /^개인정보 처리방침$/;
const COPY = /복사/;
/** apps/mobile/app.json의 expo.version(지금 "0.1.0"). 앱은 expo-constants Constants.expoConfig.version으로 읽는다 */
const APP_VERSION = (
  JSON.parse(readFileSync(join(__dirname, "..", "..", "app.json"), "utf8")) as {
    expo: { version: string };
  }
).expo.version;

/**
 * jest에서는 expo-constants의 Constants.expoConfig가 빈 객체다(app.json을 읽지 않는다). 실제 빌드처럼 app.json 버전을 넣는다.
 * expo-constants는 한 번 읽은 것을 나눠 쓰므로(SHARED_LIBRARIES) 같은 객체를 고친다.
 */
function expoConfig(): Record<string, unknown> {
  const mod = sharedLibs.get("expo-constants") as {
    default: { expoConfig: Record<string, unknown> | null };
  };
  const cfg = mod.default.expoConfig;
  if (!cfg) throw new Error("expo-constants Constants.expoConfig가 없다");
  return cfg;
}

type Spies = {
  openURL: jest.SpyInstance;
  canOpenURL: jest.SpyInstance;
  openSettings: jest.SpyInstance;
};
let spies: Spies;
/** 앱이 건 AppState "change" 핸들러 */
let appStateHandlers: ((state: string) => void)[] = [];

function installDeviceSpies() {
  const L = sharedRN.Linking;
  spies = {
    openURL: jest.spyOn(L, "openURL").mockImplementation(async () => undefined),
    canOpenURL: jest.spyOn(L, "canOpenURL").mockImplementation(async () => true),
    openSettings: jest.spyOn(L, "openSettings").mockImplementation(async () => undefined),
  };
  appStateHandlers = [];
  jest.spyOn(sharedRN.AppState, "addEventListener").mockImplementation((type, handler) => {
    const h = handler as (state: string) => void;
    if (type === "change") appStateHandlers.push(h);
    return {
      remove: () => {
        appStateHandlers = appStateHandlers.filter((x) => x !== h);
      },
    } as ReturnType<typeof sharedRN.AppState.addEventListener>;
  });
}
/** 메일 앱이 없는 기기: mailto를 열 수 없다 */
function noMailApp() {
  spies.canOpenURL.mockImplementation(async (url: string) => !String(url).startsWith("mailto:"));
  spies.openURL.mockImplementation(async (url: string) => {
    if (String(url).startsWith("mailto:")) throw new Error("QA 대역: 메일 앱이 없다");
  });
}
/** 기기 설정에 다녀온다(앱이 뒤로 갔다가 다시 앞으로) */
async function returnFromDeviceSettings(app: App) {
  await app.lib.act(async () => {
    for (const h of [...appStateHandlers]) h("background");
  });
  await flush(app);
  await app.lib.act(async () => {
    for (const h of [...appStateHandlers]) h("active");
  });
  await flush(app);
}

const urlArgs = (spy: jest.SpyInstance) => spy.mock.calls.map((c: unknown[]) => String(c[0]));
const mailtoCalls = () => urlArgs(spies.openURL).filter((u) => u.startsWith("mailto:"));
/** 기기 브라우저로 연 주소(Linking.openURL의 http(s) 주소 + openBrowserAsync) */
const browserUrls = () => [
  ...urlArgs(spies.openURL).filter((u) => /^https?:/.test(u)),
  ...d().browserOpens,
];
const preparingCount = (app: App) =>
  lastAlertText().filter((t) => t.includes(PREPARING)).length +
  (allText(app).match(/준비 중이에요/g) ?? []).length;

/** 보이는 role button·link 중 이름이 name에 맞는 것(탭 제외) */
function actionables(app: App, name: RegExp | string): Node[] {
  const q = (role: "button" | "link") =>
    app.screen.queryAllByRole(role, { name, includeHiddenElements: true }) as unknown as Node[];
  return [...q("button"), ...q("link")].filter((n) => visible(app, n) && !isTab(n));
}
/** 보이는 role button·link 중 글자(라벨·안의 글)에 text가 든 것 */
function actionablesContaining(app: App, text: string): Node[] {
  const q = (role: "button" | "link") =>
    app.screen.queryAllByRole(role, { includeHiddenElements: true }) as unknown as Node[];
  return [...q("button"), ...q("link")].filter(
    (n) => visible(app, n) && !isTab(n) && textOf(n).includes(text),
  );
}
/** 화면 글 노드 중 글자가 정확히 text인 것 */
const exactTexts = (app: App, text: string) => textNodes(app, text, true);
/** C-07이 보이는가 */
function onC07(app: App): boolean {
  return actionables(app, OPEN_DEVICE_SETTINGS).length > 0 && allText(app).includes(APP_INFO);
}
async function waitC07(app: App) {
  await app.lib.waitFor(() => expect(onC07(app)).toBe(true), { timeout: 3000 });
}
/** 권한 표시: "켜짐"·"꺼짐" 중 보이는 것 */
function permissionShown(app: App): string[] {
  return [ON, OFF].filter((t) => exactTexts(app, t).length > 0);
}
async function pressFirst(app: App, nodes: Node[], what: string) {
  const n = nodes[0];
  if (!n) throw new Error(`화면에 ${what}이(가) 없다`);
  await press(app, n);
}
/** 내 정보의 [설정] 줄 */
function settingsRow(app: App): Node[] {
  return buttons(app, SETTINGS_ROW).filter((b) => !isTab(b));
}
/** 내 정보 → [설정] → C-07 */
async function openC07(app: App) {
  const before = pathname(app);
  await pressFirst(app, settingsRow(app), '[설정](role button, 이름 "설정")');
  await waitC07(app);
  expect(pathname(app)).not.toBe(before);
}
/** 정지(suspended) 트레이너로 로그인해 T-23을 연다 */
async function loginSuspendedAndOpenMe() {
  const t = trainerView(buildWorld());
  t.trainer_profiles = (t.trainer_profiles ?? []).map((p) =>
    p.user_id === TRAINER ? { ...p, approval_status: "suspended" } : p,
  );
  d().notif.status = "granted";
  d().tables = t;
  d().userId = TRAINER;
  const app = await startApp();
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
  await waitHome(app, "trainer", TRAINER);
  await openMe(app);
  return app;
}
async function loginAndOpenC07(kind: Role) {
  const app = await loginAndOpenMe(kind);
  await openC07(app);
  return app;
}
/** 로그인하지 않은 채로 C-02를 연다 */
async function openC02() {
  const app = await startApp();
  await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 });
  return app;
}
/** 서버(읽기·쓰기·rpc·서버 함수) 호출 수 */
const serverCalls = () => d().froms.length + d().rpcCalls.length + d().invokes.length;

// ---------------------------------------------------------------------------

jest.setTimeout(60_000);

const ENV_KEYS = [
  "EXPO_PUBLIC_SUPABASE_URL",
  "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "EXPO_PUBLIC_EAS_PROJECT_ID",
  "EXPO_PUBLIC_SUPPORT_EMAIL",
  "EXPO_PUBLIC_TERMS_URL",
  "EXPO_PUBLIC_PRIVACY_URL",
] as const;

beforeEach(() => {
  (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
  installClock();
  process.env.EXPO_PUBLIC_SUPABASE_URL = TEST_SUPABASE_URL;
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = TEST_PUBLISHABLE_KEY;
  process.env.EXPO_PUBLIC_EAS_PROJECT_ID = EAS_PROJECT_ID;
  process.env.EXPO_PUBLIC_SUPPORT_EMAIL = SUPPORT_EMAIL;
  expoConfig().version = APP_VERSION;
  delete process.env.EXPO_PUBLIC_TERMS_URL;
  delete process.env.EXPO_PUBLIC_PRIVACY_URL;
  alertSpies = [];
});
afterEach(async () => {
  d().signOutHold?.resolve();
  await stopApp();
  jest.useRealTimers();
  restoreClock();
  for (const k of ENV_KEYS) delete process.env[k];
  delete expoConfig().version;
  jest.restoreAllMocks();
});

const ROLES: [string, Role][] = [
  ["S-19(학생)", "student"],
  ["T-23(트레이너)", "trainer"],
];

// ===========================================================================
// 완료 조건 1: 진입·뒤로
// ===========================================================================

describe("#182 완료 조건 1 S-19·T-23(승인·정지) [설정] → C-07, '준비 중' 없음, 뒤로 가면 연 화면 — NOTI-01", () => {
  for (const [name, kind] of ROLES) {
    it(`NOTI-01 ${name} [설정]을 누르면 '준비 중이에요' 없이 C-07이 열리고, [뒤로 가기]로 그 화면에 돌아온다`, async () => {
      const app = await loginAndOpenMe(kind);
      const mePath = pathname(app);
      const before = preparingCount(app);
      await openC07(app);
      expect(preparingCount(app)).toBe(before);
      await pressFirst(app, buttons(app, BACK), '[뒤로 가기](role button, 이름 "뒤로 가기")');
      await app.lib.waitFor(() => expect(onC07(app)).toBe(false), { timeout: 3000 });
      expect(pathname(app)).toBe(mePath);
      expect(tab(app, ME_TAB)).toBeTruthy();
      expect(settingsRow(app).length).toBe(1);
      expect(screenLogoutButtons(app).length).toBe(1);
    });
  }

  it("NOTI-01 정지(suspended) 트레이너의 T-23 [설정]도 C-07을 연다('준비 중' 없음)", async () => {
    const app = await loginSuspendedAndOpenMe();
    const before = preparingCount(app);
    await openC07(app);
    expect(preparingCount(app)).toBe(before);
  });

  it("NOTI-01 학생과 트레이너의 C-07은 같은 화면이다(같은 주소, 같은 항목)", async () => {
    const student = await loginAndOpenC07("student");
    const studentPath = pathname(student);
    const studentHas = [APP_INFO, CHAT_MUTE_NOTE, SUPPORT_EMAIL, APP_VERSION].map((t) =>
      allText(student).includes(t),
    );
    // 새 기기로 트레이너가 로그인한다(대역을 새로 만든다)
    await stopApp();
    (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
    const trainer = await loginAndOpenC07("trainer");
    expect(pathname(trainer)).toBe(studentPath);
    expect(
      [APP_INFO, CHAT_MUTE_NOTE, SUPPORT_EMAIL, APP_VERSION].map((t) =>
        allText(trainer).includes(t),
      ),
    ).toEqual(studentHas);
  });
});

// ===========================================================================
// 완료 조건 2: 권한 켜짐·꺼짐, 돌아오면 다시 읽음
// ===========================================================================

describe("#182 완료 조건 2 C-07 '알림': 기기 푸시 권한 허용이면 '켜짐', 거부·묻지 않음이면 '꺼짐', 돌아오면 다시 읽는다 — NOTI-01", () => {
  it.each([
    ["granted", ON],
    ["denied", OFF],
    ["undetermined", OFF],
  ])("NOTI-01 권한 %s → '%s'", async (status, shown) => {
    const app = await loginAndOpenMe("student");
    d().notif.status = status;
    await openC07(app);
    await app.lib.waitFor(() => expect(permissionShown(app)).toEqual([shown]), { timeout: 3000 });
  });

  it.each(ROLES)(
    "NOTI-01 %s: 기기 설정에서 끄고 앱으로 돌아오면 '켜짐' → '꺼짐'으로 바뀐다",
    async (_n, kind) => {
      const app = await loginAndOpenC07(kind);
      await app.lib.waitFor(() => expect(permissionShown(app)).toEqual([ON]), { timeout: 3000 });
      const checks = d().notif.permissionChecks;
      d().notif.status = "denied";
      await returnFromDeviceSettings(app);
      await app.lib.waitFor(() => expect(permissionShown(app)).toEqual([OFF]), { timeout: 3000 });
      expect(d().notif.permissionChecks).toBeGreaterThan(checks);
    },
  );

  it("NOTI-01 기기 설정에서 켜고 앱으로 돌아오면 '꺼짐' → '켜짐'으로 바뀐다", async () => {
    const app = await loginAndOpenMe("student");
    d().notif.status = "denied";
    await openC07(app);
    await app.lib.waitFor(() => expect(permissionShown(app)).toEqual([OFF]), { timeout: 3000 });
    d().notif.status = "granted";
    await returnFromDeviceSettings(app);
    await app.lib.waitFor(() => expect(permissionShown(app)).toEqual([ON]), { timeout: 3000 });
  });
});

// ===========================================================================
// 완료 조건 3: 기기 알림 설정 열기, 권한 창 없음
// ===========================================================================

describe("#182 완료 조건 3 [기기 알림 설정 열기]는 기기 설정의 이 앱 화면을 열고, 권한 창을 다시 띄우지 않는다 — NOTI-01", () => {
  it.each(["denied", "undetermined"])(
    "NOTI-01 권한 %s: C-07을 열어도 권한 창이 뜨지 않고, [기기 알림 설정 열기]는 Linking.openSettings 한 번",
    async (status) => {
      const app = await loginAndOpenMe("student");
      d().notif.status = status;
      const requests = d().notif.requests;
      await openC07(app);
      await flush(app);
      expect(d().notif.requests).toBe(requests);
      await pressFirst(app, actionables(app, OPEN_DEVICE_SETTINGS), "[기기 알림 설정 열기]");
      await app.lib.waitFor(() => expect(spies.openSettings).toHaveBeenCalledTimes(1));
      expect(d().notif.requests).toBe(requests);
      expect(onC07(app)).toBe(true);
    },
  );

  it("NOTI-01 거부 상태로 기기 설정에 다녀와도(바꾸지 않음) 권한 창을 다시 띄우지 않는다", async () => {
    const app = await loginAndOpenMe("trainer");
    d().notif.status = "denied";
    const requests = d().notif.requests;
    await openC07(app);
    await pressFirst(app, actionables(app, OPEN_DEVICE_SETTINGS), "[기기 알림 설정 열기]");
    await returnFromDeviceSettings(app);
    await app.lib.waitFor(() => expect(permissionShown(app)).toEqual([OFF]), { timeout: 3000 });
    expect(d().notif.requests).toBe(requests);
  });
});

// ===========================================================================
// 완료 조건 4: 채팅 알림 안내, 종류별 스위치 없음
// ===========================================================================

describe("#182 완료 조건 4 채팅 알림은 방 메뉴에서 끈다는 안내, 알림 종류별 스위치 없음 — CHAT-08, DM-06", () => {
  it.each(ROLES)(
    "CHAT-08 DM-06 %s의 C-07: 안내 글이 보이고 role switch가 없다",
    async (_n, kind) => {
      const app = await loginAndOpenC07(kind);
      expect(allText(app)).toContain(CHAT_MUTE_NOTE);
      const switches = (
        app.screen.queryAllByRole("switch", { includeHiddenElements: true }) as unknown as Node[]
      ).filter((n) => visible(app, n));
      expect(switches).toHaveLength(0);
    },
  );
});

// ===========================================================================
// 완료 조건 5: 문의하기
// ===========================================================================

describe("#182 완료 조건 5 '문의하기': 이메일이 보이고 누르면 받는 사람이 채워진 메일 앱, 없으면 복사, 값이 비면 줄 없음 — CHAT-07", () => {
  it.each(ROLES)(
    "CHAT-07 %s: 문의처 이메일을 누르면 mailto:<이메일>로 메일 앱을 연다",
    async (_n, kind) => {
      const app = await loginAndOpenC07(kind);
      expect(allText(app)).toContain(SUPPORT_EMAIL);
      const target = actionablesContaining(app, SUPPORT_EMAIL).filter((n) => !COPY.test(textOf(n)));
      await pressFirst(app, target, `이메일(${SUPPORT_EMAIL})을 담은 role button·link`);
      await app.lib.waitFor(() => expect(mailtoCalls()).toHaveLength(1));
      expect(mailtoCalls()[0]).toMatch(
        new RegExp(`^mailto:${SUPPORT_EMAIL.replace(/[.]/g, "\\.")}(\\?.*)?$`),
      );
      expect(d().clipboard).toHaveLength(0);
    },
  );

  it("CHAT-07 앞뒤 공백이 있는 값은 지운 이메일로 보이고 연다", async () => {
    process.env.EXPO_PUBLIC_SUPPORT_EMAIL = `  ${SUPPORT_EMAIL}  `;
    const app = await loginAndOpenC07("student");
    const target = actionablesContaining(app, SUPPORT_EMAIL).filter((n) => !COPY.test(textOf(n)));
    await pressFirst(app, target, "이메일 줄");
    await app.lib.waitFor(() => expect(mailtoCalls()).toHaveLength(1));
    expect(mailtoCalls()[0]).toMatch(/^mailto:qa182-help@example\.test(\?.*)?$/);
  });

  it("CHAT-07 메일 앱이 없으면 이메일을 복사할 수 있다(expo-clipboard setStringAsync(이메일))", async () => {
    const app = await loginAndOpenC07("trainer");
    noMailApp();
    const target = actionablesContaining(app, SUPPORT_EMAIL).filter((n) => !COPY.test(textOf(n)));
    await pressFirst(app, target, "이메일 줄");
    await flush(app);
    const copyButton = actionables(app, COPY)[0];
    if (copyButton) {
      await press(app, copyButton);
    } else {
      const btn = alertCalls()
        .flatMap((c) => (c[2] ?? []) as AlertButton[])
        .find((b) => COPY.test(String(b.text ?? "")));
      if (!btn) throw new Error('메일 앱이 없을 때 "복사" 버튼(화면 또는 Alert)이 없다');
      await app.lib.act(async () => {
        await btn.onPress?.();
      });
      await flush(app);
    }
    await app.lib.waitFor(() => expect(d().clipboard).toEqual([SUPPORT_EMAIL]));
    expect(onC07(app)).toBe(true);
  });

  it.each([
    ["없음", undefined],
    ["빈 문자열", ""],
    ["공백만", "   "],
  ])("CHAT-07 EXPO_PUBLIC_SUPPORT_EMAIL %s: C-07에 '문의' 줄·이메일이 없다", async (_n, value) => {
    if (value === undefined) delete process.env.EXPO_PUBLIC_SUPPORT_EMAIL;
    else process.env.EXPO_PUBLIC_SUPPORT_EMAIL = value;
    const app = await loginAndOpenC07("student");
    expect(allText(app)).not.toMatch(/문의/);
    expect(allText(app)).not.toContain("@");
    expect(actionablesContaining(app, "@")).toHaveLength(0);
    expect(actionables(app, COPY)).toHaveLength(0);
  });
});

// ===========================================================================
// 완료 조건 6: 이용약관·개인정보 처리방침
// ===========================================================================

describe("#182 완료 조건 6 이용약관·개인정보 처리방침: 주소 값이 있을 때만 줄, 누르면 기기 브라우저, C-02 두 낱말도 같은 주소 — NFR-02", () => {
  it.each(ROLES)(
    "NFR-02 %s: 두 값이 있으면 두 줄이 보이고 각각 그 주소를 연다",
    async (_n, kind) => {
      process.env.EXPO_PUBLIC_TERMS_URL = TERMS_URL;
      process.env.EXPO_PUBLIC_PRIVACY_URL = ` ${PRIVACY_URL} `;
      const app = await loginAndOpenC07(kind);
      const before = preparingCount(app);
      await pressFirst(app, actionables(app, TERMS), '"이용약관" 줄(role button·link)');
      await app.lib.waitFor(() => expect(browserUrls()).toEqual([TERMS_URL]));
      await pressFirst(app, actionables(app, PRIVACY), '"개인정보 처리방침" 줄(role button·link)');
      await app.lib.waitFor(() => expect(browserUrls()).toEqual([TERMS_URL, PRIVACY_URL]));
      expect(preparingCount(app)).toBe(before);
      expect(onC07(app)).toBe(true);
    },
  );

  it("NFR-02 두 값이 없으면 C-07에 두 낱말이 없고 '준비 중'도 없다", async () => {
    const app = await loginAndOpenC07("student");
    expect(allText(app)).not.toContain("이용약관");
    expect(allText(app)).not.toContain("개인정보 처리방침");
    expect(allText(app)).not.toContain("준비 중");
  });

  it("NFR-02 빈 문자열·공백만인 값은 없는 것으로 본다", async () => {
    process.env.EXPO_PUBLIC_TERMS_URL = "";
    process.env.EXPO_PUBLIC_PRIVACY_URL = "   ";
    const app = await loginAndOpenC07("trainer");
    expect(actionables(app, TERMS)).toHaveLength(0);
    expect(actionables(app, PRIVACY)).toHaveLength(0);
    expect(allText(app)).not.toContain("이용약관");
  });

  it.each([
    ["이용약관만", "EXPO_PUBLIC_TERMS_URL", TERMS, PRIVACY, "개인정보 처리방침", TERMS_URL],
    ["개인정보 처리방침만", "EXPO_PUBLIC_PRIVACY_URL", PRIVACY, TERMS, "이용약관", PRIVACY_URL],
  ] as const)(
    "NFR-02 %s 값이 있으면 그 줄만 보인다",
    async (_n, key, shownRe, hiddenRe, hiddenWord, url) => {
      process.env[key] = url;
      const app = await loginAndOpenC07("student");
      expect(actionables(app, shownRe)).toHaveLength(1);
      expect(actionables(app, hiddenRe)).toHaveLength(0);
      expect(allText(app)).not.toContain(hiddenWord);
      await press(app, actionables(app, shownRe)[0]);
      await app.lib.waitFor(() => expect(browserUrls()).toEqual([url]));
    },
  );

  it.each([
    ["이용약관", TERMS_URL],
    ["개인정보 처리방침", PRIVACY_URL],
  ])(
    "NFR-02 C-02 약관 문장의 '%s' 낱말을 누르면 '준비 중' 없이 같은 주소를 연다(로그인을 시작하지 않는다)",
    async (word, url) => {
      process.env.EXPO_PUBLIC_TERMS_URL = TERMS_URL;
      process.env.EXPO_PUBLIC_PRIVACY_URL = PRIVACY_URL;
      const app = await openC02();
      const node = exactTexts(app, word)[0];
      if (!node) throw new Error(`C-02에 "${word}" 글자가 없다`);
      await press(app, node);
      await app.lib.waitFor(() => expect(browserUrls()).toEqual([url]));
      expect(preparingCount(app)).toBe(0);
      expect(d().events.filter((e) => e.startsWith("invoke:"))).toHaveLength(0);
      expect(app.screen.queryAllByRole("button", { name: KAKAO_LABEL }).length).toBe(1);
    },
  );
});

// ===========================================================================
// 완료 조건 7: 앱 정보
// ===========================================================================

describe("#182 완료 조건 7 '앱 정보'에 앱 버전이 보인다 — NOTI-01", () => {
  it.each(ROLES)(
    `NOTI-01 %s의 C-07: '앱 정보'와 app.json 버전(${APP_VERSION})`,
    async (_n, kind) => {
      const app = await loginAndOpenC07(kind);
      expect(exactTexts(app, APP_INFO).length).toBeGreaterThan(0);
      expect(allText(app)).toContain(APP_VERSION);
    },
  );

  it("NOTI-01 버전 글자는 고정 값이 아니라 앱 설정(expoConfig.version)에서 읽는다", async () => {
    expoConfig().version = "0.1.1-qa182";
    const app = await loginAndOpenC07("student");
    expect(allText(app)).toContain("0.1.1-qa182");
  });
});

// ===========================================================================
// 완료 조건 8: 로그아웃·탈퇴는 S-19·T-23에 그대로
// ===========================================================================

describe("#182 완료 조건 8 [로그아웃]·[탈퇴하기]는 S-19·T-23에 있고 C-07에는 없다 — AUTH-07", () => {
  it.each(ROLES)(
    "AUTH-07 %s: 내 정보에 [로그아웃]·[탈퇴하기]가 하나씩, C-07에는 없다",
    async (_n, kind) => {
      const app = await loginAndOpenMe(kind);
      expect(screenLogoutButtons(app)).toHaveLength(1);
      expect(buttons(app, WITHDRAW).filter((b) => !isTab(b))).toHaveLength(1);
      await openC07(app);
      expect(buttons(app, LOGOUT)).toHaveLength(0);
      expect(buttons(app, WITHDRAW)).toHaveLength(0);
      expect(d().signOutCalls).toHaveLength(0);
    },
  );
});

// ===========================================================================
// 완료 조건 9: 서버에 쓰지 않는다, 실패할 서버 호출 없음
// ===========================================================================

describe("#182 완료 조건 9 C-07은 서버를 부르지 않는다(서버가 모두 실패해도 다 보인다) — NOTI-01", () => {
  it.each(ROLES)(
    "NOTI-01 %s: C-07을 열고 줄을 눌러도 읽기·쓰기·rpc·서버 함수 호출이 없다",
    async (_n, kind) => {
      process.env.EXPO_PUBLIC_TERMS_URL = TERMS_URL;
      const app = await loginAndOpenMe(kind);
      await flush(app);
      d().failing = () => true;
      d().invokeError = "internal";
      const calls = serverCalls();
      const writes = d().writes.length;
      await openC07(app);
      await app.lib.waitFor(() => expect(permissionShown(app)).toEqual([ON]), { timeout: 3000 });
      await pressFirst(app, actionables(app, OPEN_DEVICE_SETTINGS), "[기기 알림 설정 열기]");
      await returnFromDeviceSettings(app);
      await pressFirst(
        app,
        actionablesContaining(app, SUPPORT_EMAIL).filter((n) => !COPY.test(textOf(n))),
        "이메일 줄",
      );
      await pressFirst(app, actionables(app, TERMS), '"이용약관" 줄');
      await flush(app);
      expect(onC07(app)).toBe(true);
      expect(allText(app)).toContain(APP_VERSION);
      expect(allText(app)).not.toMatch(/불러오지 못했|다시 시도/);
      expect(serverCalls()).toBe(calls);
      expect(d().writes.length).toBe(writes);
    },
  );
});
