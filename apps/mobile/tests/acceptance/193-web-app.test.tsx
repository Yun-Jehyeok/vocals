// #193 웹 앱 2 인수 테스트(QA) — 렌더 테스트: 웹 확인 대화상자, 기기 설정 버튼 숨김, 웹 푸시 없음, 트레이너 링크(T-05·S-05·C-01),
//   공유 실패 시 복사, 웹 재생 주소, 애플 버튼 없음, 네이티브 회귀 없음.
// 근거: 이슈 #193 조사·범위·완료 조건 6·7·10~16, docs/tech-stack.md 3.13, docs/screens.md "웹 앱"(25줄), docs/decisions.md 2026-12-28
//   (P5 A 웹 푸시 없음·C-07 안내, P6 A 웹은 카카오만, T3 앱 안 확인 대화상자·window.confirm 안 씀, T4 기기 설정 열기 숨김 + 안내 한 줄,
//   T7 T-05 https 링크·S-05 vocals://와 https). PRD AUTH-01, AUTH-07, CHAT-07, TRN-02, NOTI-01, HW-12, NFR-01, NFR-04.
//
// 방법: #182 하네스(182-settings-app.test.tsx: 세계·supabase 대역·expo-notifications·expo-video 대역)를 그대로 복사하고,
//   #192 방법으로 "웹"을 연다: jest.resetModules 뒤 앱 모듈을 읽기 전에 react-native Platform.OS = "web"(select는 web → default)과
//   브라우저 전역(location·history·localStorage·document)을 둔다. 웹 로그인은 #192가 판정했으므로 여기서는 로그인한 세션을
//   localStorage에 넣어 두고 연다(P4 A, supabase-js 기본 저장소). react-native Alert.alert는 react-native-web처럼 아무것도 하지 않는
//   대역이다(앱을 읽기 전에 건다. 앱이 읽을 때 Alert.alert를 바꿔 끼우면 그쪽이 쓰인다).
//
// 판정 때 따로 보는 것(렌더 테스트로 볼 수 없다): 실제 브라우저(아이폰 사파리·데스크톱 크롬)에서 HLS 영상이 재생되는지(완료 조건 6),
//   `Alert.alert`를 쓰던 25곳(13개 파일) 중 이 파일이 열지 않은 곳(회차 관리·숙제 등록·제출·피드백·보관함·링크 진입·로그인 약관·알림 열기·
//   메일 앱 없음)의 웹 대화상자는 웹 export를 브라우저로 열어 본다. 이 파일은 로그아웃(S-19·T-23)·채팅 나가기·차단·"준비 중" 안내를 연다.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(문서에 없는 구체 사항). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// - 웹 분기는 실행 때 react-native `Platform.OS === "web"`(#192와 같다. `.web.tsx` 파일은 이 하네스가 고르지 못한다).
// - 확인 대화상자(T3): 웹에서 `Alert.alert(title, message, buttons)`를 쓰던 곳은 화면 트리 안에 대화상자를 그린다(Modal이어도 된다).
//   대화상자 = 제목 글자(Alert 제목 그대로)와 버튼들(role button, 이름 = Alert 버튼 text 그대로. 버튼이 없던 곳은 "확인" 하나)을
//   함께 담은 요소. 탭바는 그 안에 없다. 취소(style cancel) 버튼은 아무것도 바꾸지 않고(쓰기·서버 호출·로그아웃 없음) 대화상자를 닫는다.
//   다른 버튼은 앱의 Alert onPress와 같은 동작을 하고 대화상자를 닫는다. `window.confirm`·`window.alert`·전역 confirm/alert는 쓰지 않는다.
//   네이티브는 지금처럼 Alert.alert(옛 판정 #134·#182·#84 그대로).
// - 기기 설정 열기(T4): 웹 C-07에는 role button "기기 알림 설정 열기"가 없고 웹에서 푸시가 오지 않는다는 안내 한 줄이 있다
//   (글자에 "웹"과 "알림" 또는 "푸시"가 함께 든다. 문구는 디자인이 정한다). 웹 S-15 카메라 거부 안내에는 role button "설정 열기"가 없다.
//   웹에서 Linking.openSettings를 부르지 않는다. 네이티브 C-07은 그대로(#182).
// - 웹 푸시(P5 A): 웹에서는 expo-notifications 권한을 묻지 않고(requestPermissionsAsync 0회) 토큰을 받지 않으며(getExpoPushTokenAsync 0회)
//   register-push-token을 부르지 않는다. S-04 종 버튼 → C-06 알림 목록은 그대로.
// - 웹 주소(T7, #195 P7 전이라 설정 값으로 받는다): 앱 설정 값 `EXPO_PUBLIC_WEB_URL`(예 `https://vocals.example`, 앞뒤 공백·끝 `/`는 지운다).
//   · T-05 링크 = `<웹 주소>/t/<link_slug>`(iOS·Android·웹 모두). 값이 비면 네이티브는 지금처럼 `vocals://t/<link_slug>`,
//     웹은 `window.location.origin/t/<link_slug>`. [링크 복사]·[공유하기]·보내는 글도 같은 링크.
//   · S-05 붙여 넣기는 `vocals://t/<slug>`와 `<웹 주소>/t/<slug>`(웹에서 값이 비면 location.origin)를 받는다. slug 규칙(#137)·처음 것·
//     앞뒤 글 허용은 그대로. 다른 주소(`https://다른곳/t/<slug>`)는 링크 오류. 찾으면 지금처럼 `/t/<slug>`(S-01 링크 진입)로 간다.
//   · `.env.example`에 `EXPO_PUBLIC_WEB_URL=` 키 이름을 더한다(193-web-static).
// - 공유(T-05 [공유하기]) 웹: react-native Share.share(react-native-web는 navigator.share를 부른다) 또는 navigator.share를 쓴다.
//   공유 시트를 열 수 없으면(navigator.share 없음·NotAllowedError 등 AbortError가 아닌 실패) 링크를 복사하고(expo-clipboard
//   setStringAsync(링크)) 토스트(글자에 "복사")를 보인다. 사용자가 시트를 닫으면(AbortError) 아무것도 하지 않는다.
// - 웹 재생(완료 조건 6·7): video-playback이 준 서명 주소(토큰 포함) 그대로를 재생기에 넘긴다(expo-video 소스, hls.js loadSource,
//   또는 `video` 요소 src 중 하나). 다른 주소(토큰 없는 주소 등)를 만들지 않는다. video-playback이 실패하면 지금처럼
//   "영상을 재생하지 못했어요"이고 재생기에 주소를 넘기지 않는다. hls.js를 더할지는 개발이 정한다(이 파일은 대역을 virtual로 둔다).
// - 웹 C-02에 이름에 "Apple"·"애플"이 든 버튼이 없다(P6 A, #192 판정과 같다).
//
// 의존성: hls.js 등 새 의존성을 더하면 옛 기준선 테스트(138·145·150·155의 "그 밖의 의존성은 main과 같다")가 깨진다. 그때 QA가
//   #192처럼 그 줄만 기준선에서 빼고 193-web-static에 정확한 값(Expo SDK·pnpm-lock 범위)을 고정한다. 개발은 더한 이름을 PR에 적는다.
import { notificationText } from "@vocals/shared";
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
// #193: S-15 고르기(카메라 권한)와 웹 HLS 재생(hls.js를 더하면 그 대역, 더하지 않아도 돈다)
jest.mock("expo-image-picker", () => mockImagePickerModule(), { virtual: true });
jest.mock("hls.js", () => mockHlsModule(), { virtual: true });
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
    storage_key: `qa193pb-${vid.slice(-6)}`,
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
      profileRow(TRAINER, TRAINER_NAME, "qa193me000001"),
      profileRow(TRAINER2, TRAINER2_NAME, "qa193me000002"),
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

const TEST_SUPABASE_URL = "https://qa193testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa193_test_key";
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
    // #193
    /** 지금 플랫폼(대역이 웹·네이티브 동작을 고른다) */
    platform: "ios" as "ios" | "android" | "web",
    /** 브라우저 localStorage(웹 세션, P4 A) */
    localStore: {} as Record<string, string>,
    /** hls.js loadSource 주소 */
    hlsSources: [] as string[],
    /** 카메라 권한 응답 */
    cameraGranted: true,
    pickerCalls: [] as string[],
    /** navigator.share 호출 */
    navShares: [] as unknown[],
    /** react-native Share.share 호출 */
    rnShares: [] as unknown[],
  };
}
type Doubles = ReturnType<typeof createDoubles>;
const DOUBLES_KEY = "__qa193_doubles__";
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
    const token = `qa193tok-${String(v.id).slice(-6)}`;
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
        { testID: "qa193-video-view", accessibilityLabel: "영상 재생기" },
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
      // supabase-js 기본: 저장소를 넘기지 않으면 localStorage(있으면, 웹), 없으면 메모리(#192와 같다)
      const ls = (globalThis as unknown as { localStorage?: Storage }).localStorage;
      const storage: StorageAdapter =
        options?.auth?.storage ??
        (ls
          ? {
              getItem: (k) => ls.getItem(k),
              setItem: (k, v) => ls.setItem(k, v),
              removeItem: (k) => ls.removeItem(k),
            }
          : {
              getItem: (k) => s.memoryStore[k] ?? null,
              setItem: (k, v) => void (s.memoryStore[k] = v),
              removeItem: (k) => void delete s.memoryStore[k],
            });
      const session = () => {
        const now = Math.floor(Date.now() / 1000);
        return {
          access_token: "qa193-access-token",
          refresh_token: "qa193-refresh-token",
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
                  id: "qa193",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa193testref.supabase.co/auth/v1/authorize?provider=kakao",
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
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa193-auth-code`,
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

async function startApp(os: Os = "ios", path = "/") {
  await stopApp();
  jest.resetModules();
  for (const [name, mod] of sharedLibs) jest.doMock(name, () => mod);
  // #193: 앱 모듈을 읽기 전에 플랫폼과 브라우저 전역을 둔다(#192와 같은 방법)
  mockDoubles().platform = os;
  setPlatform(os);
  if (os === "web") installWeb(path);
  else uninstallWeb();
  installShareSpies();
  // react-native-web의 Alert.alert는 아무것도 하지 않는다. 웹에서 Alert만 부르면 아무것도 보이지 않는다(이슈 #193 조사).
  // 앱을 읽기 전에 건다: 앱이 읽을 때 Alert.alert를 바꿔 끼우면 그쪽이 쓰인다
  alertSpies.push(jest.spyOn(sharedRN.Alert, "alert").mockImplementation(() => undefined));
  // #182: react-native의 Linking·AppState는 읽을 때 모듈 표에서 꺼내므로 resetModules 뒤에 대역을 건다
  installDeviceSpies();
  // 앞 앱이 남긴 expo-notifications 핸들러·리스너를 비운다(새로 켠 앱이 다시 건다)
  const n = mockDoubles().notif;
  n.handler = null;
  n.responseListeners = [];
  n.receivedListeners = [];
  const router = await routerTesting.renderRouter("./app", { initialUrl: path });
  if (sharedRN.Platform.OS !== os) throw new Error(`하네스: Platform.OS가 ${os}가 아니다`);
  current = { lib: routerTesting, rn: sharedRN, screen: routerTesting.screen, router };
  await flush(current);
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
    token: "ExponentPushToken[qa193-app-device]",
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
    getDevicePushTokenAsync: async () => ({ type: "ios", data: "qa193-device-token" }),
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
    scheduleNotificationAsync: async () => "qa193-local",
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
const EAS_PROJECT_ID = "qa193-eas-project-id";
const ME_TAB = "내 정보";
const LOGOUT = /^로그아웃$/;
const CANCEL = /^취소$/;
const CONFIRM_TITLE = "로그아웃할까요?";

const invokesOf = (name: string) => d().invokes.filter((i) => i.name === name);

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
const PREPARING = "준비 중이에요";
const SUPPORT_EMAIL = "qa193-help@example.test";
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

/** 보이는 role button·link 중 이름이 name에 맞는 것(탭 제외) */
function actionables(app: App, name: RegExp | string): Node[] {
  const q = (role: "button" | "link") =>
    app.screen.queryAllByRole(role, { name, includeHiddenElements: true }) as unknown as Node[];
  return [...q("button"), ...q("link")].filter((n) => visible(app, n) && !isTab(n));
}
/** C-07이 보이는가 */
function onC07(app: App): boolean {
  return actionables(app, OPEN_DEVICE_SETTINGS).length > 0 && allText(app).includes(APP_INFO);
}
async function waitC07(app: App) {
  await app.lib.waitFor(() => expect(onC07(app)).toBe(true), { timeout: 3000 });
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
async function loginAndOpenC07(kind: Role) {
  const app = await loginAndOpenMe(kind);
  await openC07(app);
  return app;
}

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
// ---------------------------------------------------------------------------
// #193 플랫폼·브라우저 전역(#192와 같은 방법)
// ---------------------------------------------------------------------------

type Os = "ios" | "android" | "web";
const realPlatform = { OS: sharedRN.Platform.OS, select: sharedRN.Platform.select };
function setPlatform(os: Os) {
  const platform = sharedRN.Platform as unknown as Record<string, unknown>;
  platform.OS = os;
  platform.select = (spec: Record<string, unknown>) =>
    os in spec ? spec[os] : os !== "web" && "native" in spec ? spec.native : spec.default;
}
function restorePlatform() {
  const platform = sharedRN.Platform as unknown as Record<string, unknown>;
  platform.OS = realPlatform.OS;
  platform.select = realPlatform.select;
}

const WEB_ORIGIN = "https://vocals-web.qa193.example";
const WEB_GLOBALS = ["location", "history", "localStorage", "sessionStorage", "document"] as const;
function storageOf(get: () => Record<string, string>): Storage {
  return {
    get length() {
      return Object.keys(get()).length;
    },
    key: (i: number) => Object.keys(get())[i] ?? null,
    getItem: (k: string) => (k in get() ? (get()[k] as string) : null),
    setItem: (k: string, v: string) => void (get()[k] = String(v)),
    removeItem: (k: string) => void delete get()[k],
    clear: () => {
      for (const k of Object.keys(get())) delete get()[k];
    },
  } as Storage;
}
function installWeb(path: string) {
  const g = globalThis as unknown as Record<string, unknown>;
  let url = new URL(`${WEB_ORIGIN}${path}`);
  const set = (v: string | URL | null | undefined) => {
    if (v !== undefined && v !== null) url = new URL(String(v), url);
  };
  g.location = {
    get href() {
      return url.href;
    },
    set href(v: string) {
      set(v);
    },
    get origin() {
      return url.origin;
    },
    get protocol() {
      return url.protocol;
    },
    get host() {
      return url.host;
    },
    get hostname() {
      return url.hostname;
    },
    get port() {
      return url.port;
    },
    get pathname() {
      return url.pathname;
    },
    get search() {
      return url.search;
    },
    get hash() {
      return url.hash;
    },
    assign: set,
    replace: set,
    reload: () => undefined,
    toString: () => url.href,
  };
  g.history = {
    length: 1,
    state: null,
    scrollRestoration: "auto",
    pushState: (_s: unknown, _t: string, u?: string | URL | null) => set(u),
    replaceState: (_s: unknown, _t: string, u?: string | URL | null) => set(u),
    back: () => undefined,
    forward: () => undefined,
    go: () => undefined,
  };
  g.localStorage = storageOf(() => mockDoubles().localStore);
  g.sessionStorage = storageOf(() => ({}) as Record<string, string>);
  g.document = {
    title: "",
    visibilityState: "visible",
    hidden: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    documentElement: { lang: "ko", style: {} },
  };
}
function uninstallWeb() {
  const g = globalThis as unknown as Record<string, unknown>;
  for (const k of WEB_GLOBALS) delete g[k];
}

// --- 공유(react-native-web Share.share처럼 navigator.share를 부른다) ---------------

type NavShare = ((data: unknown) => Promise<void>) | undefined;
function setNavigatorShare(fn: NavShare) {
  const nav = (globalThis as unknown as { navigator?: Record<string, unknown> }).navigator;
  if (!nav) return;
  if (fn)
    nav.share = (data: unknown) => {
      mockDoubles().navShares.push(data);
      return fn(data);
    };
  else delete nav.share;
}
function installShareSpies() {
  jest.spyOn(sharedRN.Share, "share").mockImplementation((async (content: unknown) => {
    mockDoubles().rnShares.push(content);
    if (mockDoubles().platform !== "web") return { action: "sharedAction" };
    const nav = (globalThis as unknown as { navigator?: { share?: (d: unknown) => Promise<void> } })
      .navigator;
    if (!nav?.share) throw new Error("Share is not supported in this browser");
    const c = content as { title?: string; message?: string; url?: string };
    await nav.share({ title: c.title, text: c.message, url: c.url });
    return { action: "sharedAction" };
  }) as never);
}
function abortError(): Error {
  const e = new Error("Share canceled");
  e.name = "AbortError";
  return e;
}

// --- 고르기·HLS 대역 ----------------------------------------------------------

function mockImagePickerModule() {
  const perm = () =>
    mockDoubles().cameraGranted
      ? { status: "granted", granted: true, canAskAgain: true, expires: "never" }
      : { status: "denied", granted: false, canAskAgain: false, expires: "never" };
  return {
    requestCameraPermissionsAsync: async () => perm(),
    getCameraPermissionsAsync: async () => perm(),
    requestMediaLibraryPermissionsAsync: async () => perm(),
    getMediaLibraryPermissionsAsync: async () => perm(),
    launchCameraAsync: async () => {
      mockDoubles().pickerCalls.push("camera");
      return { canceled: true, assets: null };
    },
    launchImageLibraryAsync: async () => {
      mockDoubles().pickerCalls.push("gallery");
      return { canceled: true, assets: null };
    },
    MediaTypeOptions: { Images: "Images", All: "All", Videos: "Videos" },
    PermissionStatus: { GRANTED: "granted", DENIED: "denied", UNDETERMINED: "undetermined" },
  };
}
function mockHlsModule() {
  class Hls {
    static isSupported() {
      return true;
    }
    static Events = {
      MANIFEST_PARSED: "hlsManifestParsed",
      ERROR: "hlsError",
      MEDIA_ATTACHED: "hlsMediaAttached",
    };
    loadSource(url: string) {
      mockDoubles().hlsSources.push(url);
    }
    attachMedia() {
      return undefined;
    }
    detachMedia() {
      return undefined;
    }
    on() {
      return undefined;
    }
    off() {
      return undefined;
    }
    destroy() {
      return undefined;
    }
  }
  return { __esModule: true, default: Hls, Hls };
}

// ---------------------------------------------------------------------------
// #193 도우미
// ---------------------------------------------------------------------------

const STORAGE_KEY = "sb-qa193testref-auth-token";
const WEB_URL = "https://vocals.qa193.example";
const TRAINER_SLUG = "qa193me000001";
const NEWBIE = id(9);
const NEWBIE_NICK = "새싹학생";
const LINK_ERROR_TEXT = "열 수 없는 링크예요";

/** 웹에서 로그인한 세션(supabase-js가 localStorage에 둔 모양) */
function seedWebSession(uid: string) {
  const now = Math.floor(Date.now() / 1000);
  d().localStore[STORAGE_KEY] = JSON.stringify({
    access_token: "qa193-access-token",
    refresh_token: "qa193-refresh-token",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: now + 3600,
    user: {
      id: uid,
      aud: "authenticated",
      role: "authenticated",
      email: "",
      app_metadata: { provider: "kakao", providers: ["kakao"] },
      user_metadata: {},
      identities: [],
      created_at: "2026-11-23T00:00:00Z",
    },
  });
}
/** 웹에서 로그인한 채로 역할 홈을 열고, path가 있으면 그 주소로 간다(주소 창에 친 것처럼 router.push) */
async function openWeb(kind: Role | "newbie", path = "/", tables?: Tables) {
  const uid = kind === "trainer" ? TRAINER : kind === "newbie" ? NEWBIE : S.S1;
  d().tables = tables ?? (kind === "newbie" ? newbieView() : viewOf(uid));
  d().userId = uid;
  seedWebSession(uid);
  const app = await startApp("web", "/");
  if (kind === "newbie")
    await app.screen.findByPlaceholderText("링크를 붙여 넣어 주세요", {}, { timeout: 3000 });
  else await waitHome(app, kind, uid);
  if (path !== "/") await goTo(app, path);
  await flush(app);
  return app;
}
async function goTo(app: App, path: string) {
  const { router } = sharedLibs.get("expo-router") as { router: { push: (h: string) => void } };
  await app.lib.act(async () => {
    router.push(path);
  });
  await flush(app);
  await app.lib.waitFor(() => expect(pathname(app)).toBe(path), { timeout: 3000 });
}
/** 수강 관계가 없는 학생(S-05)에게 보이는 행 */
function newbieView(): Tables {
  const world = buildWorld();
  world.users = [...(world.users ?? []), user(NEWBIE, "student", NEWBIE_NICK)];
  return studentView(world, NEWBIE);
}

/** title 글자와 names 버튼을 모두 담은 가장 가까운 요소(탭바는 담지 않는다) = 화면 안 대화상자 */
function dialogOf(app: App, title: string, names: RegExp[]): Node | null {
  const tabs = app.screen.queryAllByRole("tab", {
    includeHiddenElements: true,
  }) as unknown as Node[];
  for (const t of textNodes(app, title)) {
    for (let n: Node | null = t; n; n = n.parent) {
      const box = n;
      if (tabs.some((tb) => contains(box, tb))) break;
      if (names.every((re) => buttons(app, re).some((b) => contains(box, b)))) return box;
    }
  }
  return null;
}
function dialogButton(app: App, dialog: Node, re: RegExp): Node {
  const b = buttons(app, re).find((x) => contains(dialog, x));
  if (!b) throw new Error(`대화상자에 ${re} 버튼이 없다`);
  return b;
}
async function waitDialog(app: App, title: string, names: RegExp[]): Promise<Node> {
  await app.lib.waitFor(() => expect(dialogOf(app, title, names)).not.toBeNull(), {
    timeout: 3000,
  });
  return dialogOf(app, title, names) as Node;
}
/** 대화상자가 닫혔다(제목 글자가 보이지 않는다) */
async function waitClosed(app: App, title: string) {
  await app.lib.waitFor(() => expect(textNodes(app, title).length).toBe(0), { timeout: 3000 });
}

/** 채팅 탭 → 단체 방 */
async function openGroupRoom(app: App) {
  const chatTab = tab(app, "채팅");
  if (!chatTab) throw new Error('탭바에 "채팅" 탭이 없다');
  await press(app, chatTab);
  await app.lib.waitFor(() => expect(buttons(app, /단체/).length).toBeGreaterThan(0), {
    timeout: 3000,
  });
  await press(app, buttons(app, /단체/)[0]);
  await app.lib.waitFor(() => expect(allText(app)).toContain("단체 방 공지"), { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
async function openRoomMenu(app: App) {
  const menu = buttons(app, "채팅방 메뉴")[0];
  if (!menu) throw new Error('방 메뉴(role button "채팅방 메뉴")가 없다');
  await press(app, menu);
}

const writesOf = (table: string) => d().writes.filter((w) => w.table === table);
/** 화면·Alert 어디에도 넘겨진 재생 주소(expo-video 소스, hls.js loadSource, video 요소 src) */
function playbackSources(app: App): string[] {
  const videoEls = allNodes(app)
    .filter((n) => n.type === "video" && typeof n.props.src === "string")
    .map((n) => String(n.props.src));
  return [...d().videoSources, ...d().hlsSources, ...videoEls];
}
const SIGNED = (vid: string) =>
  `https://stream.mux.com/qa193pb-${vid.slice(-6)}.m3u8?token=qa193tok-${vid.slice(-6)}`;

afterEach(() => {
  restorePlatform();
  uninstallWeb();
  setNavigatorShare(undefined);
  delete process.env.EXPO_PUBLIC_WEB_URL;
});

// ===========================================================================
// 완료 조건 10: 확인 창 → 앱 안 대화상자(T3)
// ===========================================================================

describe("#193 완료 조건 10 웹 확인 창은 앱 안 대화상자: [취소]는 아무것도 바꾸지 않고 확인 버튼은 앱과 같은 동작 — AUTH-07 CHAT-07 (T3)", () => {
  it.each(ROLES)(
    "AUTH-07 웹 %s [로그아웃] → 대화상자 '로그아웃할까요?' [취소][로그아웃]. [취소]는 로그아웃하지 않고 닫힌다",
    async (_name, kind) => {
      const app = await openWeb(kind);
      await openMe(app);
      await press(app, screenLogoutButtons(app)[0]);
      const dialog = await waitDialog(app, CONFIRM_TITLE, [CANCEL, LOGOUT]);
      await press(app, dialogButton(app, dialog, CANCEL));
      await waitClosed(app, CONFIRM_TITLE);
      expect(d().signOutCalls).toEqual([]);
      expect(screenLogoutButtons(app).length).toBeGreaterThan(0);
    },
  );

  it.each(ROLES)(
    "AUTH-07 웹 %s 대화상자 [로그아웃] → 로그아웃(auth.signOut 한 번) → C-02",
    async (_name, kind) => {
      const app = await openWeb(kind);
      await openMe(app);
      await press(app, screenLogoutButtons(app)[0]);
      const dialog = await waitDialog(app, CONFIRM_TITLE, [CANCEL, LOGOUT]);
      await press(app, dialogButton(app, dialog, LOGOUT));
      await app.lib.waitFor(() => expect(d().signOutCalls).toHaveLength(1), { timeout: 3000 });
      await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 });
    },
  );

  it("CHAT-07 웹 단체 채팅방 [나가기] → 대화상자 [취소]는 쓰지 않고, [나가기]는 참여 행을 바꾼다", async () => {
    const app = await openWeb("student");
    await openGroupRoom(app);
    await openRoomMenu(app);
    await press(app, buttons(app, /^(채팅방 )?나가기$/)[0]);
    const title = "단체 채팅방에서 나갈까요?";
    let dialog = await waitDialog(app, title, [CANCEL, /^나가기$/]);
    const before = d().writes.length;
    await press(app, dialogButton(app, dialog, CANCEL));
    await waitClosed(app, title);
    expect(d().writes.slice(before)).toEqual([]);
    await openRoomMenu(app);
    await press(app, buttons(app, /^(채팅방 )?나가기$/).at(-1));
    dialog = await waitDialog(app, title, [CANCEL, /^나가기$/]);
    await press(app, dialogButton(app, dialog, /^나가기$/));
    await app.lib.waitFor(() => expect(writesOf("chat_members").length).toBeGreaterThan(0), {
      timeout: 3000,
    });
  });

  it("CHAT-07 웹 참여자 프로필 [차단] → 대화상자 '<닉네임> 님을 차단할까요?' [취소]는 쓰지 않고, [차단]은 blocks 한 줄", async () => {
    const app = await openWeb("student");
    await openGroupRoom(app);
    await openRoomMenu(app);
    await press(app, buttons(app, /^참여자 목록$/)[0]);
    const nick = NICK[S.G1] as string;
    await app.lib.waitFor(() => expect(buttons(app, new RegExp(nick)).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    await press(app, buttons(app, new RegExp(nick)).at(-1));
    await press(app, buttons(app, /^차단$/).at(-1));
    const title = `${nick} 님을 차단할까요?`;
    let dialog = await waitDialog(app, title, [CANCEL, /^차단$/]);
    await press(app, dialogButton(app, dialog, CANCEL));
    await waitClosed(app, title);
    expect(writesOf("blocks")).toEqual([]);
    await press(app, buttons(app, /^차단$/).at(-1));
    dialog = await waitDialog(app, title, [CANCEL, /^차단$/]);
    await press(app, dialogButton(app, dialog, /^차단$/));
    await app.lib.waitFor(() => expect(writesOf("blocks")).toHaveLength(1), { timeout: 3000 });
    expect(writesOf("blocks")[0]?.payload).toEqual(
      expect.objectContaining({ blocker_id: S.S1, blocked_id: S.G1 }),
    );
  });

  it("NFR-01 웹 버튼 없는 안내(T-23 '레슨 상품' 줄 → '준비 중이에요')도 대화상자로 보이고 [확인]으로 닫힌다", async () => {
    const app = await openWeb("trainer");
    await openMe(app);
    await pressFirst(app, buttons(app, /^레슨 상품$/), "[레슨 상품]");
    const dialog = await waitDialog(app, PREPARING, [/^확인$/]);
    await press(app, dialogButton(app, dialog, /^확인$/));
    await waitClosed(app, PREPARING);
  });

  it("NFR-01 iOS는 그대로 Alert.alert(화면 안 대화상자 없음) — 로그아웃 확인", async () => {
    const app = await loginAndOpenMe("student");
    await press(app, screenLogoutButtons(app)[0]);
    expect(lastAlertText().some((t) => t.includes(CONFIRM_TITLE))).toBe(true);
    expect(dialogOf(app, CONFIRM_TITLE, [CANCEL, LOGOUT])).toBeNull();
  });
});

// ===========================================================================
// 완료 조건 11: 기기 설정 열기 숨김(T4) + 웹 푸시 없음 안내(P5 A)
// ===========================================================================

describe("#193 완료 조건 11 웹 C-07·S-15에는 기기 설정 열기 버튼이 없고 안내 한 줄 — NFR-01 NOTI-01 (T4·P5 A)", () => {
  it.each(ROLES)(
    "NFR-01 웹 %s C-07: [기기 알림 설정 열기]가 없고 웹에서는 푸시가 오지 않는다는 안내(글자에 '웹'과 '알림'·'푸시')가 있다",
    async (_name, kind) => {
      const app = await openWeb(kind);
      await openMe(app);
      await pressFirst(app, settingsRow(app), "[설정]");
      await app.lib.waitFor(() => expect(allText(app)).toContain(APP_INFO), { timeout: 3000 });
      expect(actionables(app, OPEN_DEVICE_SETTINGS).length).toBe(0);
      expect(allText(app)).toMatch(/웹[^\n]*(알림|푸시)|(알림|푸시)[^\n]*웹/);
      expect(spies.openSettings).not.toHaveBeenCalled();
    },
  );

  it("NFR-01 iOS C-07은 그대로 [기기 알림 설정 열기]가 있다", async () => {
    const app = await loginAndOpenC07("student");
    expect(actionables(app, OPEN_DEVICE_SETTINGS).length).toBeGreaterThan(0);
  });

  it("NFR-01 웹 S-15 [새로 촬영]에서 카메라를 쓸 수 없어도 [설정 열기]가 없고 Linking.openSettings를 부르지 않는다", async () => {
    d().cameraGranted = false;
    const app = await openWeb("student", `/submit/${HW.A}`);
    await app.lib.waitFor(() => expect(buttons(app, /^새로 촬영$/).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    await press(app, buttons(app, /^새로 촬영$/)[0]);
    await flush(app);
    expect(actionables(app, /^설정 열기$/).length).toBe(0);
    expect(spies.openSettings).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// 완료 조건 14: 웹 푸시 없음(P5 A)
// ===========================================================================

describe("#193 완료 조건 14 웹에서는 알림 권한을 묻지 않고 register-push-token을 부르지 않으며 C-06은 그대로 — NOTI-01 (P5 A)", () => {
  it.each(ROLES)(
    "NOTI-01 웹 %s 홈: requestPermissionsAsync 0회, getExpoPushTokenAsync 0회, register-push-token 0회",
    async (_name, kind) => {
      d().notif.status = "undetermined";
      const app = await openWeb(kind);
      for (let i = 0; i < 5; i++) await flush(app);
      expect(d().notif.requests).toBe(0);
      expect(d().notif.tokenCalls).toEqual([]);
      expect(invokesOf("register-push-token")).toEqual([]);
    },
  );

  it("NOTI-01 웹 S-04 종 버튼 → C-06 알림 목록이 보인다(최신 알림 문구)", async () => {
    const app = await openWeb("student");
    const bell = buttons(app, /알림/).find((b) => !isTab(b));
    if (!bell) throw new Error('S-04 종 버튼(이름에 "알림")이 없다');
    await press(app, bell);
    await app.lib.waitFor(
      () => expect(allText(app)).toContain(notificationText("homework_created") as string),
      { timeout: 3000 },
    );
  });
});

// ===========================================================================
// 완료 조건 6·7: 웹 재생
// ===========================================================================

describe("#193 완료 조건 6·7 웹 재생은 video-playback 서명 주소 그대로, 볼 수 없으면 재생하지 않는다 — NFR-04 HW-12", () => {
  it("NFR-04 웹 S-16: video-playback(그 영상 id)이 준 서명 HLS 주소를 그대로 재생기에 넘긴다", async () => {
    const app = await openWeb("student", `/submission/${SUB.A1}`);
    await app.lib.waitFor(() => expect(playbackSources(app)).toContain(SIGNED(VID.PV1)), {
      timeout: 3000,
    });
    expect(invokesOf("video-playback").map((i) => i.body)).toContainEqual({ video_id: VID.PV1 });
    expect(playbackSources(app).every((u) => u === SIGNED(VID.PV1))).toBe(true);
  });

  it("NFR-04 웹 T-18: 트레이너가 연 제출 영상도 서명 주소 그대로", async () => {
    const app = await openWeb("trainer", `/trainer-submission/${SUB.A1}`);
    await app.lib.waitFor(() => expect(playbackSources(app)).toContain(SIGNED(VID.PV1)), {
      timeout: 3000,
    });
    expect(playbackSources(app).every((u) => u.includes("token="))).toBe(true);
  });

  it("HW-12 웹: video-playback이 거절하면(볼 수 없는 영상) '영상을 재생하지 못했어요'이고 재생기에 주소를 넘기지 않는다", async () => {
    d().invokeErrors["video-playback"] = "not_found";
    const app = await openWeb("student", `/submission/${SUB.A1}`);
    await app.lib.waitFor(() => expect(allText(app)).toContain("영상을 재생하지 못했어요"), {
      timeout: 3000,
    });
    expect(playbackSources(app)).toEqual([]);
  });
});

// ===========================================================================
// 완료 조건 12·13: 트레이너 링크(T7)·공유
// ===========================================================================

describe("#193 완료 조건 13 T-05 링크는 https 웹 주소, S-05는 vocals://와 https 둘 다, 웹에서 링크를 열면 C-01 — TRN-02 (T7)", () => {
  it.each([
    ["웹", "web"],
    ["iOS", "ios"],
  ] as const)(
    "TRN-02 %s T-05: EXPO_PUBLIC_WEB_URL이 있으면 `<웹 주소>/t/<link_slug>`를 보이고 vocals://는 보이지 않는다(끝 / 지움)",
    async (_name, os) => {
      process.env.EXPO_PUBLIC_WEB_URL = ` ${WEB_URL}/ `;
      const app = os === "web" ? await openWebLinkShare() : await loginAndOpenLinkShare();
      const link = `${WEB_URL}/t/${TRAINER_SLUG}`;
      await app.lib.waitFor(() => expect(allText(app)).toContain(link), { timeout: 3000 });
      expect(allText(app)).not.toContain("vocals://");
      expect(allText(app)).not.toContain(`${WEB_URL}//t/`);
      await press(app, buttons(app, /^링크 복사$/)[0]);
      expect(d().clipboard.at(-1)).toBe(link);
    },
  );

  it("TRN-02 웹 T-05: 값이 비면 지금 연 웹 주소(location.origin)로 `/t/<link_slug>`", async () => {
    const app = await openWebLinkShare();
    await app.lib.waitFor(() => expect(allText(app)).toContain(`${WEB_ORIGIN}/t/${TRAINER_SLUG}`), {
      timeout: 3000,
    });
    expect(allText(app)).not.toContain("vocals://");
  });

  it("TRN-02 iOS T-05: 값이 비면 지금처럼 vocals://t/<link_slug>(회귀 없음)", async () => {
    const app = await loginAndOpenLinkShare();
    await app.lib.waitFor(() => expect(allText(app)).toContain(`vocals://t/${TRAINER_SLUG}`), {
      timeout: 3000,
    });
  });

  it.each([
    [
      "https 웹 주소 링크(앞뒤 글 있음)",
      (w: string) => `이 링크로 들어와 주세요 ${w}/t/${TRAINER_SLUG} 감사합니다`,
    ],
    ["vocals:// 링크", () => `vocals://t/${TRAINER_SLUG}`],
  ])("TRN-02 웹 S-05: %s를 붙여 넣고 [링크 열기] → S-01 링크 진입(/t/<slug>)", async (_n, text) => {
    process.env.EXPO_PUBLIC_WEB_URL = WEB_URL;
    const app = await openWeb("newbie");
    await pasteLink(app, text(WEB_URL));
    await app.lib.waitFor(() => expect(pathname(app)).toBe(`/t/${TRAINER_SLUG}`), {
      timeout: 3000,
    });
  });

  it("TRN-02 웹 S-05: 값이 비면 지금 연 웹 주소(location.origin)의 링크를 받는다", async () => {
    const app = await openWeb("newbie");
    await pasteLink(app, `${WEB_ORIGIN}/t/${TRAINER_SLUG}`);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(`/t/${TRAINER_SLUG}`), {
      timeout: 3000,
    });
  });

  it("TRN-02 웹 S-05: 다른 주소(https://다른곳/t/<slug>)는 링크 오류이고 이동하지 않는다", async () => {
    process.env.EXPO_PUBLIC_WEB_URL = WEB_URL;
    const app = await openWeb("newbie");
    await pasteLink(app, `https://other.qa193.example/t/${TRAINER_SLUG}`);
    await app.lib.waitFor(() => expect(allText(app)).toContain(LINK_ERROR_TEXT), { timeout: 3000 });
    expect(pathname(app)).not.toBe(`/t/${TRAINER_SLUG}`);
  });

  it("TRN-02 웹 iOS S-05: vocals:// 붙여 넣기는 그대로 된다(회귀 없음, iOS)", async () => {
    process.env.EXPO_PUBLIC_WEB_URL = WEB_URL;
    d().tables = newbieView();
    d().userId = NEWBIE;
    const app = await startApp("ios");
    await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
    await pasteLink(app, `vocals://t/${TRAINER_SLUG}`);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(`/t/${TRAINER_SLUG}`), {
      timeout: 3000,
    });
  });

  it("TRN-02 웹에서 `<웹 주소>/t/<link_slug>`를 열면(로그인 전) C-01이 그 트레이너를 보인다", async () => {
    d().tables = buildWorld();
    const app = await startApp("web", `/t/${TRAINER_SLUG}`);
    await app.lib.waitFor(() => expect(allText(app)).toContain(TRAINER_NAME), { timeout: 3000 });
  });
});

describe("#193 완료 조건 12 웹 T-05 [공유하기]: 공유 시트를 열거나, 열 수 없으면 링크를 복사하고 토스트 — TRN-02", () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_WEB_URL = WEB_URL;
  });
  const LINK = () => `${WEB_URL}/t/${TRAINER_SLUG}`;
  async function openShare() {
    const app = await openWebLinkShare();
    await app.lib.waitFor(() => expect(allText(app)).toContain(LINK()), { timeout: 3000 });
    return app;
  }
  const sharedTexts = () =>
    [...d().navShares, ...d().rnShares].map((x) => JSON.stringify(x ?? null)).join("\n");

  it("TRN-02 웹 공유 시트가 있으면(navigator.share) 링크가 든 글로 연다. 복사하지 않는다", async () => {
    setNavigatorShare(async () => undefined);
    const app = await openShare();
    await press(app, buttons(app, /^공유하기$/)[0]);
    await app.lib.waitFor(() => expect(d().navShares.length).toBeGreaterThan(0), { timeout: 3000 });
    expect(sharedTexts()).toContain(LINK());
    expect(d().clipboard).toEqual([]);
  });

  it.each([
    ["공유 시트가 없는 브라우저(navigator.share 없음)", undefined],
    [
      "공유를 막은 브라우저(NotAllowedError)",
      async () => {
        const e = new Error("not allowed");
        e.name = "NotAllowedError";
        throw e;
      },
    ],
  ] as [string, NavShare][])(
    "TRN-02 웹 %s: 링크를 복사하고 '복사' 토스트를 보인다",
    async (_n, share) => {
      setNavigatorShare(share);
      const app = await openShare();
      await press(app, buttons(app, /^공유하기$/)[0]);
      await app.lib.waitFor(() => expect(d().clipboard).toContain(LINK()), { timeout: 3000 });
      await app.lib.waitFor(() => expect(allText(app)).toMatch(/복사/), { timeout: 3000 });
    },
  );

  it("TRN-02 웹 사용자가 공유 시트를 닫으면(AbortError) 복사하지 않고 토스트도 없다", async () => {
    setNavigatorShare(async () => {
      throw abortError();
    });
    const app = await openShare();
    const before = (allText(app).match(/복사했어요/g) ?? []).length;
    await press(app, buttons(app, /^공유하기$/)[0]);
    await app.lib.waitFor(() => expect(d().navShares.length).toBeGreaterThan(0), { timeout: 3000 });
    await flush(app);
    expect(d().clipboard).toEqual([]);
    expect((allText(app).match(/복사했어요/g) ?? []).length).toBe(before);
  });
});

// ===========================================================================
// 완료 조건 15: 웹 C-02 애플 버튼 없음(P6 A)
// ===========================================================================

describe("#193 완료 조건 15 웹 C-02에는 애플 로그인 버튼이 없다 — AUTH-01 (P6 A)", () => {
  it("AUTH-01 웹 C-02: 카카오 버튼은 있고 이름에 Apple·애플이 든 버튼은 없다", async () => {
    d().tables = buildWorld();
    const app = await startApp("web", "/");
    await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 });
    expect(buttons(app, /apple|애플/i).length).toBe(0);
  });
});

// ---------------------------------------------------------------------------

/** iOS에서 트레이너로 로그인해 T-23 → [링크 공유] */
async function loginAndOpenLinkShare() {
  const app = await loginAndOpenMe("trainer");
  await press(app, buttons(app, /^링크 공유$/)[0]);
  await app.lib.waitFor(() => expect(pathname(app)).toBe("/link-share"), { timeout: 3000 });
  return app;
}
/** 웹에서 트레이너로 T-23 → [링크 공유] */
async function openWebLinkShare() {
  const app = await openWeb("trainer");
  await openMe(app);
  await press(app, buttons(app, /^링크 공유$/)[0]);
  await app.lib.waitFor(() => expect(pathname(app)).toBe("/link-share"), { timeout: 3000 });
  return app;
}
/** S-05 링크 칸에 글을 넣고 [링크 열기] */
async function pasteLink(app: App, text: string) {
  await app.lib.waitFor(
    () => expect(app.screen.queryAllByPlaceholderText("링크를 붙여 넣어 주세요").length).toBe(1),
    { timeout: 3000 },
  );
  const input = app.screen.getByPlaceholderText("링크를 붙여 넣어 주세요");
  await app.lib.fireEvent.changeText(input, text);
  await flush(app);
  await press(app, buttons(app, /^링크 열기$/)[0]);
}

// QA 최종 판정에서 더함: 완료 조건 5의 "T-16 보관함에서 고르기"는 웹 렌더 테스트가 없었다.
describe("#193 완료 조건 5 웹 T-16: T-15에서 영상 보관함을 열어 예시 영상을 고르면 T-15에 붙는다 — HW-04", () => {
  it("HW-04 웹 T-15 [영상 보관함] → T-16 목록 → [영상 고르기] → T-15에 '영상 보관함에서 고름'", async () => {
    const tables = viewOf(TRAINER);
    tables.videos = [
      ...(tables.videos ?? []),
      {
        ...videoRow(id(399), TRAINER, TK.S1, "2026-11-20T12:00:00"),
        purpose: "example",
        ticket_id: null,
      },
    ];
    const app = await openWeb("trainer", `/session/${SS.PAST_S1}/new-homework`, tables);
    await press(
      app,
      await app.screen.findByRole("button", { name: /영상 보관함/ }, { timeout: 3000 }),
    );
    const pick = await app.screen.findByRole("button", { name: /영상 고르기$/ }, { timeout: 3000 });
    expect(app.screen.queryByText(/영상 보관함에서 고름/)).toBeNull();
    await press(app, pick);
    await app.screen.findByText(/영상 보관함에서 고름/, {}, { timeout: 3000 });
  });
});
