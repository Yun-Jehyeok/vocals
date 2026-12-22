// #85 푸시 알림(C-06·S-04 종 버튼·알림 권한·기기 토큰·푸시 누르기) 인수 테스트(QA) — 렌더 테스트. 완료 조건 16~24(앱).
// 근거: 이슈 #85 완료 조건 16~24, docs/decisions.md 2026-12-11 #85 줄 (3)(4)(5)(7)(8), docs/screens.md C-06·S-04,
//   docs/erd.md 8장, docs/tech-stack.md 3.6·3.12(EXPO_PUBLIC_EAS_PROJECT_ID), PRD NOTI-01, NOTI-02, HW-01, HW-10, CHAT-08, DM-06.
//
// C-06 화면 디자인(아트보드)은 아직 없다. 문구는 문서에 있는 것만 단정한다: 종류별 고정 문구(screens C-06), "볼 수 없는 알림이에요".
// 나머지는 상태·흐름·데이터·서버 함수 호출로 본다. 세계(사람·숙제·제출·코멘트)는 83-app.test.tsx와 같다.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(화면을 찾는 방법·외부 경계). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// expo-notifications(테스트는 jest.mock 대역, 실기기 API와 같은 이름)
//   - 권한: getPermissionsAsync() → { status: "granted" | "denied" | "undetermined", granted, canAskAgain },
//     requestPermissionsAsync() → 같은 모양. 로그인 뒤 역할 홈(S-04·T-06)에 처음 들어갈 때 status가 "granted"가 아니면 한 번 부른다.
//     한 번 물은 뒤에는(거부해도, 앱을 다시 켜도, 홈에 다시 들어와도) 다시 부르지 않는다. 로그인 전·다른 화면에서는 부르지 않는다.
//   - 토큰: getExpoPushTokenAsync({ projectId: EXPO_PUBLIC_EAS_PROJECT_ID }) → { type: "expo", data: 토큰 }.
//     권한이 granted이고 로그인했으면 앱을 켤 때마다(그리고 권한을 받은 직후) 토큰을 받아 register-push-token을 부른다.
//     EXPO_PUBLIC_EAS_PROJECT_ID가 비었거나 토큰 받기가 실패(던짐)하면 부르지 않고 오류를 보이지 않는다.
//     (Device.isDevice·Constants.executionEnvironment로 미리 걸러도 된다. 이 대역에서 isDevice는 true다)
//   - 앱을 켤 때 setNotificationHandler({ handleNotification })를 건다. handleNotification(notification)의 결과에서
//     shouldShowBanner·shouldShowList·shouldShowAlert 중 하나라도 true면 "보인다", 모두 false(또는 없음)면 "보이지 않는다".
//     지금 열어 둔 채팅방(S-18·S-21·T-22 방)의 data { type: "chat_message", room_id }만 보이지 않고 나머지는 보인다.
//   - 푸시 누르기: addNotificationResponseReceivedListener(콜백)(앱이 켜져 있을 때)와
//     getLastNotificationResponseAsync() 또는 useLastNotificationResponse()(누른 푸시로 앱이 켜질 때).
//     response.notification.request.content.data가 서버가 보낸 data다(85-fixture.ts 계약).
//     알림 행 data { notification_id, type, payload } → C-06 줄을 누른 것과 같다. 채팅 data → 그 방(학생 /chat/<id>, 트레이너 /coach-chat/<id>).
//     로그아웃 상태면 아무 데도 가지 않고 아무것도 쓰지 않는다(앱만 연다).
// expo-device: 대역 { isDevice: true }.
// 서버 함수(supabase.functions.invoke, 85-fixture.ts 계약)
//   - register-push-token { token, platform: Platform.OS("ios" | "android") }, unregister-push-token { token }, send-pending-pushes (본문 없음·빈 객체).
//   - 로그아웃(로그아웃 버튼이 있는 모든 화면, 이 파일은 운영자 자리 표시 화면으로 본다): unregister-push-token을 auth.signOut보다 먼저 부른다.
//     토큰을 받을 수 없으면 건너뛴다. unregister가 실패해도 로그아웃한다(C-02로 돌아간다).
//   - 숙제 등록(T-15): homework_targets insert가 성공한 뒤 send-pending-pushes를 한 번 부른다. 대상 연결이 실패하면 부르지 않는다.
//     T-18 [보내기]: feedback_comments insert가 성공한 뒤 한 번 부른다. 실패한 insert 뒤에는 부르지 않는다.
//     send-pending-pushes가 실패해도(오류 응답·네트워크) 숙제 등록·코멘트 보내기는 성공으로 보인다("못했" 안내 없음).
// 화면 요소
//   - S-04 앱바 종 버튼 = role button, 이름(라벨)에 "알림". S-04에 하나, T-06에는 없다. 읽지 않은 알림이 있으면
//     종 버튼의 라벨(또는 그 안의 글)에 "읽지 않은"이 들고, 없으면 들지 않는다. 누르면 C-06.
//   - C-06 목록 = accessibilityLabel "알림 목록"(FlatList·ScrollView). 한 줄 = 그 목록 안의 role button(최신순).
//     줄의 글(라벨 또는 안의 글)에 종류별 고정 문구(@vocals/shared notificationText). 읽지 않은 줄에는 "읽지 않음"이 들고 읽은 줄에는 없다.
//     읽기는 notifications를 created_at 내림차순으로 30개씩(처음 읽기 결과 = 최신 30개). 더 불러오기는 목록의 onEndReached
//     또는 스크롤(아래 끝)에 걸린다(84-app 이전 메시지와 같은 방법으로 본다). 빈 목록이면 "알림이 없"이 든 안내.
//   - 줄·푸시 누르기: read_at이 비어 있으면 notifications update { read_at }(그 알림만), 이미 읽은 알림은 read_at을 바꾸지 않는다.
//     그 뒤 이동: homework_created → S-14(/homework/<homework_id>), feedback_added → S-16(/submission/<submission_id>),
//     ticket_one_left·schedule_set·schedule_changed → S-07(payload.ticket_id, #180 T1부터. 그 전에는 S-04 /home).
//     S-07 주소는 180-app.test.tsx 계약((student)/ticket(s)/[id] 동적 라우트 하나). 이동할 곳을 볼 수 없거나(RLS로 0행)
//     모르는 type·payload면 이동하지 않고 "볼 수 없는 알림이에요"(화면 글 또는 Alert). 이때도 읽음 표시는 한다.
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import * as routerTesting from "expo-router/testing-library";
import type * as ReactModule from "react";
import type * as ReactNativeModule from "react-native";
import type * as FakeModuleNs from "./63-postgrest-fake";
import type { Row, Tables } from "./63-postgrest-fake";

type FakeModule = typeof FakeModuleNs;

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
const PHRASE = {
  homework_created: "새 숙제가 등록됐어요",
  feedback_added: "연습 영상에 피드백이 달렸어요",
  ticket_one_left: "수강권이 1회 남았어요",
  schedule_set: "레슨 일정이 정해졌어요",
  schedule_changed: "레슨 일정이 바뀌었어요",
} as const;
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
/** 최신순 알림 id(민트초코) */
const S1_ORDER = [N.HW, N.FB, N.ONE, N.SET, N.CHG, N.UNKNOWN, N.HIDDEN, N.BAD, ...FILLER];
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
    storage_key: `qa85pb-${vid.slice(-6)}`,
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
      profileRow(TRAINER, TRAINER_NAME, "qa85me000001"),
      profileRow(TRAINER2, TRAINER2_NAME, "qa85me000002"),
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

const TEST_SUPABASE_URL = "https://qa85testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa85_test_key";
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
    tables: buildWorld() as Tables,
    userId: TRAINER,
    failing: null as ((table: string) => boolean) | null,
    failWrite: null as ((table: string, op: string) => string | null) | null,
    writes: [] as { table: string; op: string; payload: unknown }[],
    invokes: [] as { name: string; body: unknown }[],
    invokeError: null as string | null,
    /** 함수 이름별 실패(오류 코드, "network"면 네트워크 오류처럼 던짐) */
    invokeErrors: {} as Record<string, string>,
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
const DOUBLES_KEY = "__qa85_doubles__";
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
    const token = `qa85tok-${String(v.id).slice(-6)}`;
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
        { testID: "qa85-video-view", accessibilityLabel: "영상 재생기" },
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
          access_token: "qa85-access-token",
          refresh_token: "qa85-refresh-token",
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
      const baseFrom = createFrom(() => mockDoubles().tables, {
        fail: (table) => Boolean(mockDoubles().failing?.(table)),
        onWrite: (table, op, payload) => {
          mockDoubles().writes.push({ table, op, payload });
          mockDoubles().events.push(`write:${table}:${op}`);
        },
        applyWrites: true,
        applyUpdates: true,
        failWrite: (table, op) => mockDoubles().failWrite?.(table, op) ?? null,
      });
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
                  id: "qa85",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa85testref.supabase.co/auth/v1/authorize?provider=kakao",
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
            mockDoubles().events.push("signOut");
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
        rpc: async () => ({
          data: null,
          error: { message: "QA 대역: #85는 rpc를 쓰지 않는다", code: "PGRST202" },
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
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa85-auth-code`,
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
/** app/ 아래 동적 라우트 파일 중 경로가 re에 맞는 것 하나로 주소를 만든다(#63·#71·#76) */
function routeFor(re: RegExp, idValue: string): string {
  const appDir = join(__dirname, "..", "..", "app");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(name) && !/\.test\./.test(name) && !name.startsWith("_"))
        files.push(p);
    }
  };
  walk(appDir);
  const candidates = files
    .map((p) => relative(appDir, p).replace(/\\/g, "/"))
    .filter((p) => re.test(p) && (p.match(/\[[^\]]+\]/g) ?? []).length === 1)
    .filter((p) => /\[[^\]]+\](\/index)?\.tsx?$/.test(p));
  if (candidates.length !== 1)
    throw new Error(
      `${re} 동적 라우트 파일이 정확히 1개여야 한다: ${candidates.join(", ") || "없음"}`,
    );
  const path = (candidates[0] as string)
    .replace(/\.tsx?$/, "")
    .split("/")
    .filter((seg) => !/^\(.*\)$/.test(seg) && seg !== "index")
    .map((seg) => (/^\[[^\]]+\]$/.test(seg) ? idValue : seg))
    .join("/");
  return `/${path}`;
}
async function openRoute(app: App, url: string) {
  await app.lib.act(async () => {
    app.lib.testRouter.push(url as never);
  });
  await flush(app);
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
    token: "ExponentPushToken[qa85-app-device]",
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
    getDevicePushTokenAsync: async () => ({ type: "ios", data: "qa85-device-token" }),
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
    scheduleNotificationAsync: async () => "qa85-local",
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
// #85 도우미
// ---------------------------------------------------------------------------

const KAKAO_LABEL = "카카오로 시작하기";
const EAS_PROJECT_ID = "qa85-eas-project-id";
const NOT_VIEWABLE = "볼 수 없는 알림이에요";
/** S-07 수강권 상세(#180 계약) */
const S07_ROUTE = /^\(student\)\/tickets?\/\[/;
const T18_ROUTE = /^\(coach\)\/(.*\/)?[^/]*(submission|feedback)[^/]*\/\[[^\]]+\]/;
const invokesOf = (name: string) => d().invokes.filter((i) => i.name === name);
const writesTo = (table: string, op = "insert") =>
  d().writes.filter((w) => w.table === table && w.op === op);
const notiRow = (nid: string) => (d().tables.notifications ?? []).find((x) => x.id === nid);
const notice = (app: App) => [allText(app), ...lastAlertText()].join("\n");

type ViewName = "student" | "trainer" | "admin";
function viewOf(uid: string): Tables {
  const world = buildWorld();
  if (uid === TRAINER) return trainerView(world);
  if (uid === ADMIN) return { ...world, notifications: [] };
  return studentView(world, uid);
}
async function waitHome(app: App, kind: ViewName, uid: string) {
  if (kind === "trainer") await app.screen.findByText("오늘의 레슨", {}, { timeout: 3000 });
  else if (kind === "student")
    await app.screen.findByText(NICK[uid] as string, { exact: false }, { timeout: 3000 });
  else await app.screen.findByText(/준비 중이에요/, {}, { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
async function login(uid: string, kind: ViewName) {
  d().tables = viewOf(uid);
  d().userId = uid;
  const app = await startApp();
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
  await waitHome(app, kind, uid);
  return app;
}
/** 세션을 둔 채 앱을 다시 켠다 */
async function restart(kind: ViewName, uid: string) {
  const app = await startApp();
  await waitHome(app, kind, uid);
  return app;
}
const loginStudent = (uid: string = S.S1) => login(uid, "student");
const loginTrainer = () => login(TRAINER, "trainer");

function bells(app: App): Node[] {
  return buttons(app, /알림/);
}
async function openC06(app: App) {
  const bell = bells(app)[0];
  if (!bell) throw new Error('S-04 종 버튼(role button, 이름에 "알림")이 없다');
  await press(app, bell);
  await app.lib.waitFor(() => expect(notiList(app)).toBeDefined(), { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
function notiList(app: App): Node | undefined {
  return allNodes(app).find((x) => x.props.accessibilityLabel === "알림 목록");
}
/** C-06 목록 안의 줄(role button, 바깥쪽 것만, 화면 차례) */
function rows(app: App): Node[] {
  const list = notiList(app);
  if (!list) return [];
  const out: Node[] = [];
  const isButton = (x: Node) => x.props.accessibilityRole === "button" || x.props.role === "button";
  const walk = (x: Node | string) => {
    if (typeof x === "string" || hidden(app, x)) return;
    if (x !== list && isButton(x)) {
      out.push(x);
      return;
    }
    x.children.forEach(walk);
  };
  walk(list);
  return out;
}
async function waitRows(app: App, atLeast: number) {
  await app.lib.waitFor(() => expect(rows(app).length).toBeGreaterThanOrEqual(atLeast), {
    timeout: 3000,
  });
}
/** C-06 목록 끝까지 내려 더 불러오기(onEndReached·스크롤) */
async function loadMore(app: App) {
  const list = notiList(app);
  if (!list) throw new Error('C-06 목록(accessibilityLabel "알림 목록")이 없다');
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
  await fire("layout", { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
  await fire("contentSizeChange", 400, 3000);
  await fire("scroll", {
    nativeEvent: {
      contentOffset: { x: 0, y: 2200 },
      contentSize: { width: 400, height: 3000 },
      layoutMeasurement: { width: 400, height: 800 },
      contentInset: { top: 0, left: 0, bottom: 0, right: 0 },
      zoomScale: 1,
    },
    timeStamp: Date.now(),
  });
  await fire("endReached", { distanceFromEnd: 0 });
  await fire("momentumScrollEnd", {
    nativeEvent: {
      contentOffset: { x: 0, y: 2200 },
      contentSize: { width: 400, height: 3000 },
      layoutMeasurement: { width: 400, height: 800 },
    },
  });
}
let pushSeq = 0;
const notificationFor = (data: Record<string, unknown>) => ({
  date: Date.now(),
  request: {
    identifier: `qa85-push-${++pushSeq}`,
    content: { title: "알림", body: "알림", data },
    trigger: { type: "push" },
  },
});
const responseFor = (data: Record<string, unknown>) => ({
  actionIdentifier: "expo.modules.notifications.actions.DEFAULT",
  notification: notificationFor(data),
});
const notiData = (nid: string) => {
  const row = (buildWorld().notifications ?? []).find((x) => x.id === nid) as Row;
  return { notification_id: nid, type: row.type, payload: row.payload };
};
/** 앱이 켜져 있을 때 푸시를 누른다 */
async function tapPush(app: App, data: Record<string, unknown>) {
  const listeners = [...d().notif.responseListeners];
  const response = responseFor(data);
  d().notif.lastResponse = response;
  await app.lib.act(async () => {
    for (const cb of listeners) cb(response);
  });
  await flush(app);
}
async function shownInForeground(app: App, data: Record<string, unknown>): Promise<boolean> {
  const handler = d().notif.handler;
  if (!handler) throw new Error("setNotificationHandler가 걸리지 않았다");
  let result: Record<string, unknown> = {};
  await app.lib.act(async () => {
    result = (await handler.handleNotification(notificationFor(data))) ?? {};
  });
  return Boolean(result.shouldShowBanner || result.shouldShowList || result.shouldShowAlert);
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
  await stopApp();
  jest.useRealTimers();
  restoreClock();
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  jest.restoreAllMocks();
});

// ===========================================================================
// 완료 조건 16: 알림 권한·기기 토큰 등록
// ===========================================================================

describe("#85 완료 조건 16 알림 권한은 역할 홈에 처음 들어갈 때 한 번, 허용되면 기기 토큰 등록 — NOTI-01", () => {
  it("로그인 전(C-02)에는 권한을 묻지 않고 토큰을 등록하지 않는다", async () => {
    const app = await startApp();
    await app.screen.findByRole("button", { name: KAKAO_LABEL });
    await flush(app);
    expect(d().notif.requests).toBe(0);
    expect(invokesOf("register-push-token")).toEqual([]);
  });

  it("학생: S-04에 처음 들어가면 한 번 묻고, 허용하면 그 토큰과 플랫폼으로 register-push-token을 부른다(EAS 프로젝트 ID로 토큰을 받는다)", async () => {
    const app = await loginStudent();
    await app.lib.waitFor(() => expect(invokesOf("register-push-token").length).toBe(1), {
      timeout: 3000,
    });
    expect(d().notif.requests).toBe(1);
    const body = invokesOf("register-push-token")[0]?.body as Record<string, unknown>;
    expect(body).toEqual({ token: d().notif.token, platform: app.rn.Platform.OS });
    expect(["ios", "android"]).toContain(body.platform);
    expect(d().notif.tokenCalls).toContainEqual(
      expect.objectContaining({ projectId: EAS_PROJECT_ID }),
    );
  });

  it("트레이너: T-06에 처음 들어가면 한 번 묻는다", async () => {
    // renderRouter가 jest 가짜 타이머를 켠다(#63): 진짜 setTimeout을 기다리면 멈추므로 waitFor로 본다
    const app = await loginTrainer();
    await app.lib.waitFor(() => expect(d().notif.requests).toBe(1), { timeout: 3000 });
    await flush(app);
    expect(d().notif.requests).toBe(1);
  });

  it("C-06에 갔다 S-04로 돌아와도, 앱을 다시 켜도 다시 묻지 않는다", async () => {
    let app = await loginStudent();
    await app.lib.waitFor(() => expect(d().notif.requests).toBe(1), { timeout: 3000 });
    await openC06(app);
    await app.lib.act(async () => app.lib.testRouter.back());
    await flush(app);
    app = await restart("student", S.S1);
    await flush(app);
    expect(d().notif.requests).toBe(1);
  });

  it("거부하면 다시 묻지 않고(앱을 다시 켜도) 토큰을 등록하지 않는다", async () => {
    d().notif.answer = "denied";
    let app = await loginStudent();
    await app.lib.waitFor(() => expect(d().notif.requests).toBe(1), { timeout: 3000 });
    app = await restart("student", S.S1);
    await flush(app);
    expect(d().notif.requests).toBe(1);
    expect(invokesOf("register-push-token")).toEqual([]);
  });

  it("이미 허용된 기기는 묻지 않고, 앱을 켤 때마다 등록한다", async () => {
    d().notif.status = "granted";
    let app = await loginStudent();
    await app.lib.waitFor(() => expect(invokesOf("register-push-token").length).toBe(1), {
      timeout: 3000,
    });
    app = await restart("student", S.S1);
    await app.lib.waitFor(() => expect(invokesOf("register-push-token").length).toBe(2), {
      timeout: 3000,
    });
    expect(d().notif.requests).toBe(0);
  });

  it.each<[string, () => void]>([
    [
      "EXPO_PUBLIC_EAS_PROJECT_ID가 비어 있음",
      () => void (process.env.EXPO_PUBLIC_EAS_PROJECT_ID = ""),
    ],
    ["토큰을 받을 수 없음(Expo Go·시뮬레이터)", () => void (d().notif.tokenFails = true)],
  ])("%s → 등록하지 않고 오류를 보이지 않는다(S-04는 그대로)", async (_n, setup) => {
    d().notif.status = "granted";
    setup();
    const app = await loginStudent();
    // 권한 확인이 끝날 때까지(가짜 타이머라 진짜 setTimeout 대신 타이머를 흘려보낸다, #63)
    await app.lib.waitFor(() => expect(d().notif.permissionChecks).toBeGreaterThan(0), {
      timeout: 3000,
    });
    await flush(app);
    await app.lib.act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await flush(app);
    expect(invokesOf("register-push-token")).toEqual([]);
    expect(lastAlertText()).toEqual([]);
    expect(allText(app)).toContain(NICK[S.S1] as string);
  });

  it("register-push-token이 실패해도 오류를 보이지 않고 S-04를 쓴다", async () => {
    d().notif.status = "granted";
    d().invokeErrors["register-push-token"] = "network";
    const app = await loginStudent();
    await app.lib.waitFor(() => expect(invokesOf("register-push-token").length).toBe(1), {
      timeout: 3000,
    });
    await flush(app);
    expect(lastAlertText()).toEqual([]);
    expect(bells(app).length).toBe(1);
  });
});

// ===========================================================================
// 완료 조건 17: 로그아웃
// ===========================================================================

describe("#85 완료 조건 17 로그아웃 직전 unregister-push-token — NOTI-01", () => {
  async function loginAdmin() {
    d().notif.status = "granted";
    const app = await login(ADMIN, "admin");
    await app.lib.waitFor(() => expect(invokesOf("register-push-token").length).toBe(1), {
      timeout: 3000,
    });
    return app;
  }

  it("로그아웃을 누르면 그 기기 토큰으로 unregister-push-token을 먼저 부르고 그 뒤 로그아웃한다(C-02)", async () => {
    const app = await loginAdmin();
    await press(app, buttons(app, "로그아웃")[0]);
    await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 });
    expect(invokesOf("unregister-push-token").map((i) => i.body)).toEqual([
      { token: d().notif.token },
    ]);
    const ev = d().events;
    expect(ev.indexOf("invoke:unregister-push-token")).toBeGreaterThanOrEqual(0);
    expect(ev.indexOf("invoke:unregister-push-token")).toBeLessThan(ev.indexOf("signOut"));
  });

  it.each<[string]>([["network"], ["internal"]])(
    "unregister-push-token이 실패해도(%s) 로그아웃한다",
    async (code) => {
      const app = await loginAdmin();
      d().invokeErrors["unregister-push-token"] = code;
      await press(app, buttons(app, "로그아웃")[0]);
      await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 });
      expect(d().events).toContain("signOut");
    },
  );
});

// ===========================================================================
// 완료 조건 18: 숙제 등록·피드백 뒤 send-pending-pushes
// ===========================================================================

describe("#85 완료 조건 18 숙제 등록·피드백 코멘트가 성공한 뒤 send-pending-pushes — HW-01, HW-10, NOTI-01", () => {
  async function openRegister() {
    const app = await loginTrainer();
    await openRoute(app, `/session/${SS.PAST_S1}/new-homework`);
    await app.lib.waitFor(() => expect(textInputs(app).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
    await app.lib.fireEvent.changeText(textInputs(app)[0] as never, "#85 새 숙제\n설명");
    await flush(app);
    return app;
  }
  const submit = (app: App) => app.screen.getByRole("button", { name: "등록" });

  it("T-15 [등록]: 대상 연결 insert가 성공한 뒤 한 번 부른다", async () => {
    const app = await openRegister();
    await press(app, submit(app));
    await app.lib.waitFor(() => expect(invokesOf("send-pending-pushes").length).toBe(1), {
      timeout: 3000,
    });
    const ev = d().events;
    expect(ev.indexOf("write:homework_targets:insert")).toBeGreaterThanOrEqual(0);
    expect(ev.indexOf("write:homework_targets:insert")).toBeLessThan(
      ev.indexOf("invoke:send-pending-pushes"),
    );
  });

  it("T-15: send-pending-pushes가 실패해도 등록은 성공으로 보인다(T-12로 돌아가 목록에 보이고 '못했' 안내 없음)", async () => {
    d().invokeErrors["send-pending-pushes"] = "network";
    const app = await openRegister();
    await press(app, submit(app));
    await app.lib.waitFor(() => expect(invokesOf("send-pending-pushes").length).toBe(1), {
      timeout: 3000,
    });
    await app.lib.waitFor(() => {
      expect(textInputs(app)).toHaveLength(0);
      expect(allText(app)).toContain("#85 새 숙제");
    });
    expect(notice(app)).not.toMatch(/못했/);
  });

  it("T-15: 대상 연결이 실패하면 부르지 않는다", async () => {
    d().failWrite = (table, op) =>
      table === "homework_targets" && op === "insert" ? "QA 대역: 대상 연결 실패" : null;
    const app = await openRegister();
    await press(app, submit(app));
    await app.lib.waitFor(() => expect(writesTo("homework_targets").length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    await flush(app);
    expect(invokesOf("send-pending-pushes")).toEqual([]);
  });

  async function openT18AndType(text: string) {
    const app = await loginTrainer();
    await openRoute(app, routeFor(T18_ROUTE, SUB.B2));
    await app.lib.waitFor(() => expect(allText(app)).toContain("1번째 제출"), { timeout: 3000 });
    await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
    const input = textInputs(app, /코멘트|피드백/)[0];
    if (!input) throw new Error("T-18 코멘트 입력 칸이 없다");
    await app.lib.fireEvent.changeText(input as never, text);
    await flush(app);
    return app;
  }

  it("T-18 [보내기]: feedback_comments insert가 성공한 뒤 한 번 부른다", async () => {
    const app = await openT18AndType("#85 피드백");
    await press(app, buttons(app, "보내기")[0]);
    await app.lib.waitFor(() => expect(invokesOf("send-pending-pushes").length).toBe(1), {
      timeout: 3000,
    });
    const ev = d().events;
    expect(ev.indexOf("write:feedback_comments:insert")).toBeLessThan(
      ev.indexOf("invoke:send-pending-pushes"),
    );
  });

  it("T-18: send-pending-pushes가 실패해도 보낸 코멘트가 목록에 보이고 '못했' 안내가 없다", async () => {
    d().invokeErrors["send-pending-pushes"] = "internal";
    const app = await openT18AndType("#85 실패해도 보이는 피드백");
    await press(app, buttons(app, "보내기")[0]);
    await app.lib.waitFor(() => expect(invokesOf("send-pending-pushes").length).toBe(1), {
      timeout: 3000,
    });
    await app.lib.waitFor(() => expect(allText(app)).toContain("#85 실패해도 보이는 피드백"));
    expect(notice(app)).not.toMatch(/못했/);
  });

  it("T-18: 코멘트 insert가 실패하면 부르지 않는다", async () => {
    d().failWrite = (table, op) =>
      table === "feedback_comments" && op === "insert" ? "QA 대역: 코멘트 저장 실패" : null;
    const app = await openT18AndType("#85 저장 실패");
    await press(app, buttons(app, "보내기")[0]);
    await app.lib.waitFor(() => expect(writesTo("feedback_comments").length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    await flush(app);
    expect(invokesOf("send-pending-pushes")).toEqual([]);
  });
});

// ===========================================================================
// 완료 조건 19: 종 버튼
// ===========================================================================

describe("#85 완료 조건 19 S-04 종 버튼과 읽지 않음 점, T-06에는 없음 — NOTI-02", () => {
  it("S-04 앱바에 종 버튼 하나, 읽지 않은 알림이 있으면 '읽지 않은' 표시", async () => {
    const app = await loginStudent();
    expect(bells(app)).toHaveLength(1);
    await app.lib.waitFor(() => expect(textOf(bells(app)[0] as Node)).toContain("읽지 않은"), {
      timeout: 3000,
    });
  });

  it("읽지 않은 알림이 없으면 표시가 없다(새벽감성: 알림 없음)", async () => {
    const app = await loginStudent(S.G1);
    expect(bells(app)).toHaveLength(1);
    await flush(app);
    expect(textOf(bells(app)[0] as Node)).not.toContain("읽지 않은");
  });

  it("모두 읽은 알림뿐이어도 표시가 없다", async () => {
    const world = studentView(buildWorld(), S.S1);
    d().tables = {
      ...world,
      notifications: (world.notifications ?? []).map((x) => ({ ...x, read_at: SET_READ_AT })),
    };
    d().userId = S.S1;
    const app = await startApp();
    await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
    await waitHome(app, "student", S.S1);
    expect(bells(app)).toHaveLength(1);
    expect(textOf(bells(app)[0] as Node)).not.toContain("읽지 않은");
  });

  it("T-06에는 종 버튼(이름에 '알림'인 버튼)이 없다", async () => {
    const app = await loginTrainer();
    expect(bells(app)).toEqual([]);
  });
});

// ===========================================================================
// 완료 조건 20: C-06 목록
// ===========================================================================

describe("#85 완료 조건 20 C-06 내 알림 최신순 30개씩, 읽지 않음 구분, 빈 목록 — NOTI-02", () => {
  it("종을 누르면 C-06: 처음 읽기는 최신 30개, 줄은 최신순이고 고정 문구가 보인다", async () => {
    const app = await loginStudent();
    await openC06(app);
    await waitRows(app, 5);
    expect(d().notificationReads).toContainEqual(S1_ORDER.slice(0, 30));
    const texts = rows(app).map(textOf);
    expect(texts[0]).toContain(PHRASE.homework_created);
    expect(texts[1]).toContain(PHRASE.feedback_added);
    expect(texts[2]).toContain(PHRASE.ticket_one_left);
    expect(texts[3]).toContain(PHRASE.schedule_set);
    expect(texts[4]).toContain(PHRASE.schedule_changed);
  });

  it("읽지 않은 줄에는 '읽지 않음', 읽은 줄에는 없다", async () => {
    const app = await loginStudent();
    await openC06(app);
    await waitRows(app, 5);
    const texts = rows(app).map(textOf);
    expect(texts[0]).toContain("읽지 않음"); // N.HW
    expect(texts[2]).toContain("읽지 않음"); // N.ONE
    expect(texts[3]).not.toContain("읽지 않음"); // N.SET
    expect(texts[4]).not.toContain("읽지 않음"); // N.CHG
  });

  it("끝까지 내리면 그다음(31번째부터) 알림을 더 불러온다", async () => {
    const app = await loginStudent();
    await openC06(app);
    await waitRows(app, 5);
    await loadMore(app);
    await app.lib.waitFor(
      () =>
        expect(d().notificationReads.some((ids) => ids.includes(S1_ORDER[30] as string))).toBe(
          true,
        ),
      { timeout: 3000 },
    );
    const later = d().notificationReads.find((ids) => ids.includes(S1_ORDER[34] as string));
    expect(later).toBeDefined();
  });

  it("다른 사람의 알림은 보이지 않는다(새벽감성: 빈 목록 안내 '알림이 없')", async () => {
    const app = await loginStudent(S.G1);
    await openC06(app);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/알림이 없/), { timeout: 3000 });
    expect(rows(app)).toEqual([]);
  });

  it("C-06에는 지우기·모두 읽음이 없다", async () => {
    const app = await loginStudent();
    await openC06(app);
    await waitRows(app, 5);
    expect(buttons(app, /모두 읽음|전체 읽음|지우기|삭제/)).toEqual([]);
    expect(writesTo("notifications", "delete")).toEqual([]);
  });
});

// ===========================================================================
// 완료 조건 21·22: 줄 누르기
// ===========================================================================

describe("#85 완료 조건 21 줄을 누르면 읽음 뒤 이동 — NOTI-02, HW-01, HW-10", () => {
  async function pressRow(index: number) {
    const app = await loginStudent();
    await openC06(app);
    await waitRows(app, 8);
    await press(app, rows(app)[index]);
    return app;
  }

  it.each<[string, number, string, () => string]>([
    ["homework_created → S-14", 0, N.HW, () => `/homework/${HW.A}`],
    ["feedback_added → S-16", 1, N.FB, () => `/submission/${SUB.A1}`],
    ["ticket_one_left → S-07(#180)", 2, N.ONE, () => routeFor(S07_ROUTE, TK.S1)],
  ])("%s, read_at이 채워진다", async (_n, index, nid, path) => {
    const app = await pressRow(index);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(path()), { timeout: 3000 });
    expect(notiRow(nid)?.read_at).toBeTruthy();
    // 다른 읽지 않은 알림은 그대로
    for (const other of [N.HW, N.FB, N.ONE, N.UNKNOWN].filter((x) => x !== nid))
      expect(notiRow(other)?.read_at).toBeNull();
    for (const w of writesTo("notifications", "update"))
      expect(Object.keys(w.payload as Row)).toEqual(["read_at"]);
  });

  it.each<[string, number, string]>([
    ["schedule_set(이미 읽음) → S-07(#180), read_at은 바뀌지 않는다", 3, N.SET],
    ["schedule_changed(이미 읽음) → S-07(#180)", 4, N.CHG],
  ])("%s", async (_n, index, nid) => {
    const app = await pressRow(index);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(routeFor(S07_ROUTE, TK.S1)), {
      timeout: 3000,
    });
    expect(notiRow(nid)?.read_at).toBe(SET_READ_AT);
  });
});

describe("#85 완료 조건 22 볼 수 없거나 모르는 알림은 이동하지 않고 안내, 읽음은 한다 — NOTI-02", () => {
  it.each<[string, number, string]>([
    ["모르는 type(homework_submitted)", 5, N.UNKNOWN],
    ["볼 수 없는 숙제(HW.B, RLS로 0행)", 6, N.HIDDEN],
    ["payload에 submission_id 없음", 7, N.BAD],
  ])("%s → '볼 수 없는 알림이에요', C-06에 머문다, read_at 채움", async (_n, index, nid) => {
    const app = await loginStudent();
    await openC06(app);
    await waitRows(app, 8);
    const before = pathname(app);
    await press(app, rows(app)[index]);
    await app.lib.waitFor(() => expect(notice(app)).toContain(NOT_VIEWABLE), { timeout: 3000 });
    expect(pathname(app)).toBe(before);
    expect(pathname(app)).not.toMatch(/homework|submission/);
    await app.lib.waitFor(() => expect(notiRow(nid)?.read_at).toBeTruthy(), { timeout: 3000 });
  });
});

// ===========================================================================
// 완료 조건 23: 푸시 누르기
// ===========================================================================

describe("#85 완료 조건 23 푸시를 누르면 C-06 줄과 같이, 채팅 푸시는 그 방 — NOTI-02, CHAT-08, DM-06", () => {
  it("앱이 켜져 있을 때 homework_created 푸시 → 읽음 뒤 S-14", async () => {
    const app = await loginStudent();
    await tapPush(app, notiData(N.HW));
    await app.lib.waitFor(() => expect(pathname(app)).toBe(`/homework/${HW.A}`), {
      timeout: 3000,
    });
    expect(notiRow(N.HW)?.read_at).toBeTruthy();
  });

  it("feedback_added 푸시 → S-16, ticket_one_left 푸시 → S-07(#180)", async () => {
    const app = await loginStudent();
    await tapPush(app, notiData(N.FB));
    await app.lib.waitFor(() => expect(pathname(app)).toBe(`/submission/${SUB.A1}`), {
      timeout: 3000,
    });
    expect(notiRow(N.FB)?.read_at).toBeTruthy();
    await tapPush(app, notiData(N.ONE));
    await app.lib.waitFor(() => expect(pathname(app)).toBe(routeFor(S07_ROUTE, TK.S1)), {
      timeout: 3000,
    });
    expect(notiRow(N.ONE)?.read_at).toBeTruthy();
  });

  it("볼 수 없는 숙제 푸시 → 이동하지 않고 '볼 수 없는 알림이에요', 읽음 표시", async () => {
    const app = await loginStudent();
    const before = pathname(app);
    await tapPush(app, notiData(N.HIDDEN));
    await app.lib.waitFor(() => expect(notice(app)).toContain(NOT_VIEWABLE), { timeout: 3000 });
    expect(pathname(app)).toBe(before);
    await app.lib.waitFor(() => expect(notiRow(N.HIDDEN)?.read_at).toBeTruthy(), { timeout: 3000 });
  });

  // #180 완료 조건 9(QA 추가): 수강권 알림 세 종류 모두 푸시로도 payload.ticket_id의 S-07, 볼 수 없는 수강권은 안내
  it.each<[string, string]>([
    ["schedule_set", N.SET],
    ["schedule_changed", N.CHG],
  ])(
    "#180 NOTI-02 %s 푸시 → 그 수강권 S-07, 이미 읽은 알림의 read_at은 그대로",
    async (_n, nid) => {
      const app = await loginStudent();
      await tapPush(app, notiData(nid));
      await app.lib.waitFor(() => expect(pathname(app)).toBe(routeFor(S07_ROUTE, TK.S1)), {
        timeout: 3000,
      });
      expect(notiRow(nid)?.read_at).toBe(SET_READ_AT);
    },
  );

  it("#180 NOTI-02 PAY-03 다른 학생 수강권(payload.ticket_id)의 ticket_one_left 푸시 → 이동하지 않고 '볼 수 없는 알림이에요', 읽음 표시", async () => {
    const app = await loginStudent();
    const before = pathname(app);
    await tapPush(app, { ...notiData(N.ONE), payload: { ticket_id: TK.G2 } });
    await app.lib.waitFor(() => expect(notice(app)).toContain(NOT_VIEWABLE), { timeout: 3000 });
    expect(pathname(app)).toBe(before);
    expect(pathname(app)).not.toMatch(/ticket/);
    await app.lib.waitFor(() => expect(notiRow(N.ONE)?.read_at).toBeTruthy(), { timeout: 3000 });
  });

  it("누른 푸시로 앱이 켜지면(로그인한 채) 그 화면으로 간다(homework_created → S-14)", async () => {
    let app = await loginStudent();
    await stopApp();
    d().notif.lastResponse = responseFor(notiData(N.HW));
    app = await startApp();
    await app.lib.waitFor(() => expect(pathname(app)).toBe(`/homework/${HW.A}`), {
      timeout: 5000,
    });
    expect(notiRow(N.HW)?.read_at).toBeTruthy();
  });

  it("학생: 채팅 푸시 → 그 방(/chat/<room_id>), 알림 행을 쓰지 않는다", async () => {
    const app = await loginStudent();
    await tapPush(app, { type: "chat_message", room_id: ROOM.GROUP });
    await app.lib.waitFor(() => expect(pathname(app)).toBe(`/chat/${ROOM.GROUP}`), {
      timeout: 3000,
    });
    expect(writesTo("notifications", "update")).toEqual([]);
  });

  it("트레이너: 채팅 푸시 → 그 방(/coach-chat/<room_id>)", async () => {
    const app = await loginTrainer();
    await tapPush(app, { type: "chat_message", room_id: ROOM.DM });
    await app.lib.waitFor(() => expect(pathname(app)).toBe(`/coach-chat/${ROOM.DM}`), {
      timeout: 3000,
    });
  });

  it("로그아웃 상태에서 누르면 앱만 연다(C-02에 머물고 아무것도 쓰지 않는다)", async () => {
    const app = await startApp();
    await app.screen.findByRole("button", { name: KAKAO_LABEL });
    await tapPush(app, notiData(N.HW));
    await flush(app);
    expect(app.screen.queryAllByRole("button", { name: KAKAO_LABEL }).length).toBeGreaterThan(0);
    expect(pathname(app)).not.toMatch(/homework/);
    expect(d().writes).toEqual([]);
  });
});

// ===========================================================================
// 완료 조건 24: 앱을 쓰는 중 온 푸시
// ===========================================================================

describe("#85 완료 조건 24 앱을 쓰는 중 온 푸시: 지금 열어 둔 채팅방 것만 보이지 않는다 — CHAT-08, DM-06, NOTI-01", () => {
  it("S-04에서는 채팅 푸시·알림 푸시 모두 보인다", async () => {
    const app = await loginStudent();
    expect(await shownInForeground(app, { type: "chat_message", room_id: ROOM.GROUP })).toBe(true);
    expect(await shownInForeground(app, notiData(N.HW))).toBe(true);
  });

  it("단체 방을 열어 둔 동안 그 방 푸시는 보이지 않고, 다른 방·알림 푸시는 보인다. 방을 나오면 다시 보인다", async () => {
    const app = await loginStudent();
    await openRoute(app, `/chat/${ROOM.GROUP}`);
    await app.lib.waitFor(() => expect(allText(app)).toContain("단체 방 공지"), { timeout: 3000 });
    expect(await shownInForeground(app, { type: "chat_message", room_id: ROOM.GROUP })).toBe(false);
    expect(await shownInForeground(app, { type: "chat_message", room_id: ROOM.DM })).toBe(true);
    expect(await shownInForeground(app, notiData(N.FB))).toBe(true);
    await app.lib.act(async () => app.lib.testRouter.back());
    await flush(app);
    await app.lib.waitFor(() => expect(allText(app)).not.toContain("단체 방 공지"), {
      timeout: 3000,
    });
    expect(await shownInForeground(app, { type: "chat_message", room_id: ROOM.GROUP })).toBe(true);
  });

  it("트레이너가 1:1 대화를 열어 둔 동안 그 대화 푸시는 보이지 않는다", async () => {
    const app = await loginTrainer();
    await openRoute(app, `/coach-chat/${ROOM.DM}`);
    await app.lib.waitFor(() => expect(allText(app)).toContain("1:1 문의"), { timeout: 3000 });
    expect(await shownInForeground(app, { type: "chat_message", room_id: ROOM.DM })).toBe(false);
    expect(await shownInForeground(app, { type: "chat_message", room_id: ROOM.GROUP })).toBe(true);
  });
});
