// #83 트레이너 피드백(T-18·S-16) 인수 테스트(QA) — 렌더 테스트. 완료 조건 10~18(앱).
// 근거: 이슈 #83 완료 조건 10~18, docs/decisions.md 2026-12-11 #83 줄 (2)(4)(5)(6), docs/screens.md T-06·T-17·T-18·S-16과 "#83 범위",
//   docs/erd.md 5장 "피드백"·8장 feedback_added, PRD HW-07, HW-10, HW-11, HW-12, HW-13, NFR-04, NOTI-02.
//
// T-18과 S-16 코멘트 부분의 화면 디자인(아트보드)은 아직 없다. 그래서 문구는 문서·이슈에 있는 것만 단정한다:
//   "아직 피드백이 없어요"(S-16), "n번째 제출"(T-18·S-16), [이전 제출]·[다음 제출](T-18). 권한 없음은 "볼 수 없"이 든 글(#71 T-17과 같은 방식).
//   나머지는 상태·흐름·데이터·서버 함수 호출로 본다.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(화면을 찾는 방법·외부 경계). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// 라우트: T-18은 app/(coach)/ 아래 동적 라우트 하나, 경로에 "submission" 또는 "feedback"이 든다(예: (coach)/trainer-submission/[id].tsx).
//   [id] = submissions.id. S-16은 #76의 (student)/submission/[id].tsx 그대로.
// 쓰기(이 순서·이 모양만. 56-static 허용 목록에 더했다)
//   - T-18 [보내기]: feedback_comments insert 한 번 { submission_id, author_id: 나, body: normalizeFeedbackBody 값, at_sec: 정수 | null }.
//     알림 행은 DB 트리거가 만든다 — 앱은 notifications를 insert하지 않는다.
//   - S-16 열기: notifications update { read_at } — 그 제출(payload.submission_id)의 내 읽지 않은 feedback_added만. 다른 컬럼·다른 알림은 쓰지 않는다.
//     (읽지 않은 것이 없을 때 update를 보내도 되고 안 보내도 된다)
// 재생: expo-video. 테스트는 jest.mock으로 대역을 둔다(실기기 API와 같은 이름):
//   useVideoPlayer(source, setup) → player { currentTime(읽기·쓰기), playing, duration, play(), pause(), seekBy(d), addListener(event, cb) }
//   이벤트 "playingChange" { isPlaying, oldIsPlaying }, "timeUpdate" { currentTime }. useEvent(player, event, initial)·useEventListener도 동작한다.
//   - 사용자가 기기 컨트롤로 멈춤 = player.playing false + currentTime 설정 + "playingChange"(false)·"timeUpdate" 이벤트(테스트 도우미 userPause).
//   - 시점으로 이동 = player.currentTime = at_sec 대입(또는 seekBy로 그 위치에 닿게). 대역이 기록한다.
//   VideoView는 testID "qa83-video-view".
// 서버 함수: video-playback(#76 계약, supabase/tests/acceptance/76-fixture.ts). 대역은 그 사람이 볼 수 있는(표에 있는) ready 영상에만 준다.
// 화면 요소
//   - 코멘트 입력 = TextInput, accessibilityLabel 또는 placeholder에 "코멘트" 또는 "피드백". [보내기] = role button 이름 정확히 "보내기".
//     보낼 수 없으면 accessibilityState.disabled(또는 disabled). 멈추면 입력에 시점 "m:ss"(초 내림)가 붙고,
//     그 시점을 빼는 버튼 = role button, 이름에 "시점"과 "빼기"·"삭제"·"지우기"·"제거" 중 하나.
//   - 보내기 실패: 쓴 글이 입력(value)에 남고, "못했"이 든 오류 글이 화면에 보이거나 Alert.alert로 뜬다.
//   - 코멘트 목록(S-16·T-18): 시점 코멘트 줄의 시점은 role button, 이름에 "m:ss". 누르면 그 위치로 이동.
//     위치 표시 줄 = accessibilityLabel에 "시점 표시"가 든 요소, 그 안에 시점 코멘트마다 "m:ss"가 든 요소(라벨 또는 글).
//   - T-18 머리: 학생 닉네임, 숙제 제목(설명 첫 줄), "n번째 제출 · <제출 날짜·시각>"(S-16과 같은 형식, 예 "11월 19일 (목) 오후 9:12"),
//     학생 질문(있을 때만. 없으면 "질문"이라는 글자가 화면에 없다).
//   - [이전 제출]·[다음 제출] = role button(이름에 그 글자). 누를 수 없으면 disabled.
//   - T-17 '제출됨' 학생 줄을 누르면 T-18, '미제출' 줄은 눌러도 아무 일 없다("준비 중" 안내 없음). T-06 "새 숙제 제출" 줄 → T-18.
//   - T-18 뒤로 가기 = AppBar "뒤로 가기"(role button).
// S-04 "새로 온 피드백" 줄을 누르는 동작은 #83 완료 조건에 없다(#176에서 S-16을 열게 됐다 — 176-app.test.tsx). 이 파일은 S-16을 열었다 돌아온 뒤 줄이 빠지는 것만 본다.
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
const ORDER_A1 = [C.c3, C.c5, C.c2, C.c1, C.c4];
const NOTI = {
  /** 민트초코 SUB_A1 feedback_added 읽지 않음 → S-16을 열면 읽음 */
  A1_UNREAD: id(701),
  /** 민트초코 SUB_A1 feedback_added 예전에 읽음 → 그대로 */
  A1_READ: id(702),
  /** 민트초코 SUB_A3 feedback_added 읽지 않음 → 그대로 */
  A3_UNREAD: id(703),
  /** 민트초코 schedule_set 읽지 않음 → 그대로 */
  SCHEDULE: id(704),
} as const;
const A1_READ_AT = kst("2026-11-19T23:00:00");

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
    storage_key: `qa83pb-${vid.slice(-6)}`,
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
      profileRow(TRAINER, TRAINER_NAME, "qa83me000001"),
      profileRow(TRAINER2, TRAINER2_NAME, "qa83me000002"),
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
    notifications: [
      noti(
        NOTI.A1_READ,
        "feedback_added",
        { submission_id: SUB.A1 },
        "2026-11-19T22:00:00",
        A1_READ_AT,
      ),
      noti(
        NOTI.A1_UNREAD,
        "feedback_added",
        { submission_id: SUB.A1 },
        "2026-11-20T10:00:00",
        null,
      ),
      noti(
        NOTI.A3_UNREAD,
        "feedback_added",
        { submission_id: SUB.A3 },
        "2026-11-22T22:00:00",
        null,
      ),
      noti(NOTI.SCHEDULE, "schedule_set", { ticket_id: TK.S1 }, "2026-10-05T10:00:00", null),
    ],
    reviews: [],
    review_replies: [],
    trainer_profile_videos: [],
    refund_requests: [],
  };
}

/** 같은 표에서 트레이너(TRAINER)에게 RLS가 보여 주는 행: 알림은 자기 것만(없음) */
function trainerView(t: Tables): Tables {
  return { ...t, notifications: [] };
}
/** 다른 트레이너(TRAINER2)에게 RLS가 보여 주는 행: TRAINER의 수강·숙제·제출·피드백·영상은 하나도 없다 */
function otherTrainerView(t: Tables): Tables {
  return {
    ...t,
    users: (t.users ?? []).filter((u) => u.id === TRAINER2),
    trainer_profiles: (t.trainer_profiles ?? []).filter((p) => p.user_id === TRAINER2),
    lesson_products: [],
    group_classes: [],
    enrollments: [],
    tickets: [],
    lesson_sessions: [],
    session_attendees: [],
    homeworks: [],
    homework_targets: [],
    homework_videos: [],
    videos: [],
    submissions: [],
    feedback_comments: [],
    notifications: [],
  };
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
  };
}

// ---------------------------------------------------------------------------
// 테스트 대역
// ---------------------------------------------------------------------------

const TEST_SUPABASE_URL = "https://qa83testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa83_test_key";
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
const DOUBLES_KEY = "__qa83_doubles__";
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
    const token = `qa83tok-${String(v.id).slice(-6)}`;
    return {
      data: {
        ok: true,
        url: `https://stream.mux.com/${String(v.storage_key)}.m3u8?token=${token}`,
        token,
      },
      error: null,
    };
  }
  return httpError(404, "not_found");
}
const playUrlOf = (vid: string) =>
  `https://stream.mux.com/qa83pb-${vid.slice(-6)}.m3u8?token=qa83tok-${vid.slice(-6)}`;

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
        { testID: "qa83-video-view", accessibilityLabel: "영상 재생기" },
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
          access_token: "qa83-access-token",
          refresh_token: "qa83-refresh-token",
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
      const from = createFrom(() => mockDoubles().tables, {
        fail: (table) => Boolean(mockDoubles().failing?.(table)),
        onWrite: (table, op, payload) => void mockDoubles().writes.push({ table, op, payload }),
        applyWrites: true,
        applyUpdates: true,
        failWrite: (table, op) => mockDoubles().failWrite?.(table, op) ?? null,
      });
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
                  id: "qa83",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa83testref.supabase.co/auth/v1/authorize?provider=kakao",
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
        rpc: async () => ({
          data: null,
          error: { message: "QA 대역: #83은 rpc를 쓰지 않는다", code: "PGRST202" },
        }),
        functions: {
          invoke: async (name: string, options?: { body?: unknown }) => {
            const s = mockDoubles();
            s.invokes.push({ name, body: options?.body });
            const httpError = (status: number, code: string) => ({
              data: null,
              error: {
                name: "FunctionsHttpError",
                message: "Edge Function returned a non-2xx status code",
                context: { status, json: async () => ({ ok: false, error: code }) },
              },
            });
            if (s.invokeError) return httpError(500, s.invokeError);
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
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa83-auth-code`,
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
// #83 화면 읽기 도우미
// ---------------------------------------------------------------------------

const KAKAO_LABEL = "카카오로 시작하기";
const BACK = "뒤로 가기";
const NO_FEEDBACK = "아직 피드백이 없어요";
const T18_ROUTE = /^\(coach\)\/(.*\/)?[^/]*(submission|feedback)[^/]*\/\[[^\]]+\]/;
const S16_ROUTE = /^\(student\)\/submission\/\[/;
const T17_ROUTE = /^\(coach\)\/trainer-homework\/\[/;

const invokesOf = (name: string) => d().invokes.filter((i) => i.name === name);
const playbackInvokes = () => invokesOf("video-playback");
const playedIds = () => playbackInvokes().map((i) => (i.body as { video_id?: string }).video_id);
const writesTo = (table: string, op = "insert") =>
  d()
    .writes.filter((w) => w.table === table && w.op === op)
    .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Row[]);
/** 대역 표에 새로 생긴 코멘트(대역이 만든 id) */
const newComments = () =>
  (d().tables.feedback_comments ?? []).filter((f) => String(f.id).includes("-8fff-"));
const lastPlayer = (): FakePlayer => {
  const p = d().players.at(-1);
  if (!p) throw new Error("expo-video 플레이어가 만들어지지 않았다");
  return p;
};
const lastSeek = () => d().seeks.at(-1);

/** 사용자가 기기 컨트롤로 그 위치(초, 소수)에서 멈춘다 */
async function userPause(app: App, seconds: number) {
  const p = lastPlayer();
  await app.lib.act(async () => {
    p.time = seconds;
    const old = p.isPlaying;
    p.isPlaying = false;
    p.emit("timeUpdate", { currentTime: seconds, bufferedPosition: seconds });
    p.emit("playingChange", { isPlaying: false, oldIsPlaying: old });
  });
  await flush(app);
}
/** 사용자가 기기 컨트롤로 다시 재생한다 */
async function userPlay(app: App) {
  const p = lastPlayer();
  await app.lib.act(async () => {
    const old = p.isPlaying;
    p.isPlaying = true;
    p.emit("playingChange", { isPlaying: true, oldIsPlaying: old });
  });
  await flush(app);
}

async function login(userId: string) {
  const world = buildWorld();
  d().tables =
    userId === TRAINER
      ? trainerView(world)
      : userId === TRAINER2
        ? otherTrainerView(world)
        : studentView(world, userId);
  d().userId = userId;
  const app = await startApp();
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  return app;
}
async function loginTrainer(userId: string = TRAINER) {
  const app = await login(userId);
  await app.screen.findByText("오늘의 레슨", {}, { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  return app;
}
async function loginStudent(studentId: string = S.S1) {
  const app = await login(studentId);
  await app.screen.findByText(NICK[studentId] as string, { exact: false }, { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  return app;
}
/** T-18을 그 제출로 연다(트레이너) */
async function openT18(sub: string, ordinal: number, userId: string = TRAINER) {
  const app = await loginTrainer(userId);
  await openRoute(app, routeFor(T18_ROUTE, sub));
  await waitT18(app, ordinal);
  return app;
}
async function waitT18(app: App, ordinal: number) {
  await app.lib.waitFor(() => expect(allText(app)).toContain(`${ordinal}번째 제출`), {
    timeout: 3000,
  });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
/** S-16을 그 제출로 연다(학생) */
async function openS16(sub: string, studentId: string = S.S1) {
  const app = await loginStudent(studentId);
  await openRoute(app, routeFor(S16_ROUTE, sub));
  await app.lib.waitFor(() => expect(allText(app)).toMatch(/\d+번째 제출/), { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  return app;
}
const commentInput = (app: App) => textInputs(app, /코멘트|피드백/)[0];
const sendButton = (app: App) => buttons(app, "보내기")[0];
const REMOVE_TIME = /시점.*(빼기|삭제|지우기|제거)|(빼기|삭제|지우기|제거).*시점/;
async function typeComment(app: App, value: string) {
  const input = commentInput(app);
  if (!input)
    throw new Error("T-18 코멘트 입력 칸(라벨·placeholder에 '코멘트' 또는 '피드백')이 없다");
  await typeInto(app, input, value);
}
async function pressSend(app: App) {
  const btn = sendButton(app);
  if (!btn) throw new Error("T-18 [보내기] 버튼이 없다");
  await press(app, btn);
}
/** 화면 글에서 각 글이 처음 나오는 위치(차례 비교용) */
function positions(app: App, texts: string[]): number[] {
  const text = allText(app);
  return texts.map((t) => text.indexOf(t));
}
/** 위치 표시 줄: accessibilityLabel에 "시점 표시"가 든 요소 */
function markerBar(app: App): Node | undefined {
  return allNodes(app).find((n) => /시점 표시/.test(String(n.props.accessibilityLabel ?? "")));
}

// ---------------------------------------------------------------------------

jest.setTimeout(60_000);

beforeEach(() => {
  (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
  installClock();
  process.env.EXPO_PUBLIC_SUPABASE_URL = TEST_SUPABASE_URL;
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = TEST_PUBLISHABLE_KEY;
  alertSpies = [];
});
afterEach(async () => {
  await stopApp();
  jest.useRealTimers();
  restoreClock();
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  jest.restoreAllMocks();
});

// ===========================================================================
// S-16 C10·C11
// ===========================================================================

describe("#83 S-16 읽음 처리 — HW-10, NOTI-02 (완료 조건 10)", () => {
  it("C10 NOTI-02 S-16(SUB_A1)을 열면 그 제출의 읽지 않은 feedback_added만 read_at이 채워진다(예전에 읽은 것·다른 제출·다른 종류는 그대로)", async () => {
    const app = await openS16(SUB.A1);
    const noti = (nid: string) => d().tables.notifications?.find((n) => n.id === nid);
    await app.lib.waitFor(() => expect(noti(NOTI.A1_UNREAD)?.read_at).toBeTruthy(), {
      timeout: 3000,
    });
    expect(noti(NOTI.A1_READ)?.read_at).toBe(A1_READ_AT);
    expect(noti(NOTI.A3_UNREAD)?.read_at).toBeNull();
    expect(noti(NOTI.SCHEDULE)?.read_at).toBeNull();
    // 앱의 쓰기는 notifications update(read_at만)뿐이다
    expect(d().writes.filter((w) => !(w.table === "notifications" && w.op === "update"))).toEqual(
      [],
    );
    for (const w of writesTo("notifications", "update"))
      expect(Object.keys(w)).toEqual(["read_at"]);
  });

  it("C10 NOTI-02 S-04 '새로 온 피드백'에서 S-16을 열었다 돌아오면 그 제출(1번째 제출) 줄이 빠지고 다른 제출(3번째 제출)은 남는다", async () => {
    const app = await loginStudent(S.S1);
    await app.screen.findByText("새로 온 피드백", {}, { timeout: 3000 });
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/1번째 제출/), { timeout: 3000 });
    expect(allText(app)).toMatch(/3번째 제출/);
    const home = pathname(app);
    await openRoute(app, routeFor(S16_ROUTE, SUB.A1));
    await app.lib.waitFor(() => expect(pathname(app)).not.toBe(home), { timeout: 3000 });
    await app.lib.waitFor(
      () =>
        expect(
          d().tables.notifications?.find((n) => n.id === NOTI.A1_UNREAD)?.read_at,
        ).toBeTruthy(),
      { timeout: 3000 },
    );
    await press(app, buttons(app, BACK)[0]);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(home), { timeout: 3000 });
    await app.lib.waitFor(
      () => {
        const text = allText(app);
        expect(text).not.toMatch(/1번째 제출/);
        expect(text).toMatch(/3번째 제출/);
      },
      { timeout: 3000 },
    );
  });
});

describe("#83 S-16 코멘트 목록 — HW-10 (완료 조건 11)", () => {
  it("C11 HW-10 시점 코멘트가 at_sec 오름차순(같으면 작성 순)으로 먼저, 그다음 텍스트 코멘트가 작성 순으로 보인다", async () => {
    const app = await openS16(SUB.A1);
    await app.screen.findByText(C.c1, {}, { timeout: 3000 });
    const pos = positions(app, ORDER_A1);
    for (const p of pos) expect(p).toBeGreaterThanOrEqual(0);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
    // 시점 코멘트 줄에는 시점이 보인다
    expect(allText(app) + textOf(rootOf(app))).toMatch(/0:10/);
    expect(textOf(rootOf(app))).toMatch(/0:30/);
  });

  it("C11 HW-10 시점을 누르면 영상이 그 위치로 이동한다(0:30 → 30초, 0:10 → 10초)", async () => {
    const app = await openS16(SUB.A1);
    await app.screen.findByText(C.c2, {}, { timeout: 3000 });
    await app.lib.waitFor(() => expect(d().videoSources).toContain(playUrlOf(VID.PV1)), {
      timeout: 3000,
    });
    const at30 = buttons(app, /0:30/);
    expect(at30.length).toBeGreaterThan(0);
    await press(app, at30[0]);
    expect(lastSeek()).toBe(30);
    await press(app, buttons(app, /0:10/)[0]);
    expect(lastSeek()).toBe(10);
  });

  it("C11 HW-10 플레이어 아래 위치 표시 줄에 시점 코멘트의 위치(0:10·0:30)가 보이고, 텍스트 코멘트는 표시가 없다", async () => {
    const app = await openS16(SUB.A1);
    await app.screen.findByText(C.c2, {}, { timeout: 3000 });
    const bar = markerBar(app);
    if (!bar) throw new Error("accessibilityLabel에 '시점 표시'가 든 위치 표시 줄이 없다");
    const inside = textOf(bar);
    expect(inside).toMatch(/0:10/);
    expect(inside).toMatch(/0:30/);
    expect(inside).not.toContain(C.c1);
  });

  it("C11 HW-10 코멘트가 없는 제출(SUB_A2)은 '아직 피드백이 없어요'", async () => {
    const app = await openS16(SUB.A2);
    expect(await app.screen.findByText(NO_FEEDBACK, {}, { timeout: 3000 })).toBeOnTheScreen();
    expect(allText(app)).not.toContain(C.c1);
  });

  it("C11 HW-10 S-16에는 코멘트를 쓰거나 고치는 곳이 없다(입력 칸·[보내기] 없음)", async () => {
    const app = await openS16(SUB.A1);
    await app.screen.findByText(C.c1, {}, { timeout: 3000 });
    expect(commentInput(app)).toBeUndefined();
    expect(sendButton(app)).toBeUndefined();
    expect(writesTo("feedback_comments")).toEqual([]);
  });
});

// ===========================================================================
// T-18 C11(같은 목록)·C12·C13·C14·C15·C18
// ===========================================================================

describe("#83 T-18 머리·재생 — HW-10, HW-13 (완료 조건 12)", () => {
  it("C12 HW-10 HW-13 학생 닉네임, 숙제 제목, '1번째 제출 · 11월 19일 … 오후 9:12', 학생 질문이 보이고 그 연습 영상을 재생한다", async () => {
    const app = await openT18(SUB.A1, 1);
    const text = allText(app);
    expect(text).toContain(NICK[S.S1]);
    expect(text).toContain(HW_TITLE.A);
    expect(text).toMatch(/1번째 제출[\s\S]*11월 19일[\s\S]*오후 9:12/);
    expect(text).toContain(QUESTION_A1);
    await app.lib.waitFor(() => expect(playedIds()).toContain(VID.PV1), { timeout: 3000 });
    await app.lib.waitFor(() => expect(d().videoSources).toContain(playUrlOf(VID.PV1)), {
      timeout: 3000,
    });
    expect(app.screen.queryAllByTestId("qa83-video-view").length).toBeGreaterThan(0);
  });

  it("C12 HW-13 질문이 없는 제출(SUB_A2)에는 질문 칸이 없다('질문'이라는 글자 없음)", async () => {
    const app = await openT18(SUB.A2, 2);
    const text = allText(app);
    expect(text).toContain(NICK[S.S1]);
    expect(text).not.toContain(QUESTION_A1);
    expect(text).not.toMatch(/질문/);
  });

  it("C11 HW-10 T-18도 S-16과 같은 순서로 코멘트를 보이고, 시점을 누르면 그 위치로 이동한다", async () => {
    const app = await openT18(SUB.A1, 1);
    await app.screen.findByText(C.c1, {}, { timeout: 3000 });
    const pos = positions(app, ORDER_A1);
    for (const p of pos) expect(p).toBeGreaterThanOrEqual(0);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
    await press(app, buttons(app, /0:30/)[0]);
    expect(lastSeek()).toBe(30);
    const bar = markerBar(app);
    if (!bar) throw new Error("T-18에 accessibilityLabel '시점 표시'가 든 위치 표시 줄이 없다");
    expect(textOf(bar)).toMatch(/0:10/);
  });
});

describe("#83 T-18 코멘트 달기 — HW-10 (완료 조건 13)", () => {
  it("C13 HW-10 42.7초에서 멈추고 보내면 at_sec 42(초 내림)로 저장되고, 보낸 코멘트가 목록에 바로 보인다", async () => {
    const app = await openT18(SUB.A2, 2);
    await app.lib.waitFor(() => expect(d().videoSources).toContain(playUrlOf(VID.PV2)), {
      timeout: 3000,
    });
    await userPause(app, 42.7);
    // 입력에 시점이 붙는다
    await app.lib.waitFor(() => expect(textOf(rootOf(app))).toMatch(/0:42/), { timeout: 3000 });
    await typeComment(app, "여기서 숨이 짧아요");
    await pressSend(app);
    await app.lib.waitFor(() => expect(newComments()).toHaveLength(1), { timeout: 3000 });
    expect(newComments()[0]).toMatchObject({
      submission_id: SUB.A2,
      author_id: TRAINER,
      body: "여기서 숨이 짧아요",
      at_sec: 42,
    });
    expect(
      await app.screen.findByText("여기서 숨이 짧아요", {}, { timeout: 3000 }),
    ).toBeOnTheScreen();
    // 앱은 알림을 만들지 않는다(DB 트리거가 만든다)
    expect(d().writes.map((w) => `${w.op} ${w.table}`)).toEqual(["insert feedback_comments"]);
  });

  it("C13 HW-10 0.4초에서 멈추면 at_sec 0", async () => {
    const app = await openT18(SUB.A2, 2);
    await app.lib.waitFor(() => expect(d().players.length).toBeGreaterThan(0), { timeout: 3000 });
    await userPause(app, 0.4);
    await typeComment(app, "첫 음부터 힘이 들어가요");
    await pressSend(app);
    await app.lib.waitFor(() => expect(newComments()).toHaveLength(1), { timeout: 3000 });
    expect(newComments()[0]?.at_sec).toBe(0);
  });

  it("C13 HW-10 붙은 시점을 빼고 보내면 at_sec 없이(텍스트 코멘트) 저장된다", async () => {
    const app = await openT18(SUB.A2, 2);
    await app.lib.waitFor(() => expect(d().players.length).toBeGreaterThan(0), { timeout: 3000 });
    await userPause(app, 20.2);
    await app.lib.waitFor(() => expect(buttons(app, REMOVE_TIME).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    await press(app, buttons(app, REMOVE_TIME)[0]);
    await typeComment(app, "전체적으로 좋아요");
    await pressSend(app);
    await app.lib.waitFor(() => expect(newComments()).toHaveLength(1), { timeout: 3000 });
    expect(newComments()[0]?.at_sec ?? null).toBeNull();
    expect(newComments()[0]?.body).toBe("전체적으로 좋아요");
  });

  it("C13 HW-10 재생 중에 보내면 at_sec 없이 저장된다(멈춘 적 없음)", async () => {
    const app = await openT18(SUB.A2, 2);
    await app.lib.waitFor(() => expect(d().players.length).toBeGreaterThan(0), { timeout: 3000 });
    await userPlay(app);
    await typeComment(app, "재생 중 코멘트");
    await pressSend(app);
    await app.lib.waitFor(() => expect(newComments()).toHaveLength(1), { timeout: 3000 });
    expect(newComments()[0]?.at_sec ?? null).toBeNull();
  });

  it("C13 HW-10 멈췄다가 다시 재생한 뒤 보내면 at_sec 없이 저장된다", async () => {
    const app = await openT18(SUB.A2, 2);
    await app.lib.waitFor(() => expect(d().players.length).toBeGreaterThan(0), { timeout: 3000 });
    await userPause(app, 33.3);
    await userPlay(app);
    await typeComment(app, "다시 재생하고 보낸 코멘트");
    await pressSend(app);
    await app.lib.waitFor(() => expect(newComments()).toHaveLength(1), { timeout: 3000 });
    expect(newComments()[0]?.at_sec ?? null).toBeNull();
  });

  it("C13 HW-10 영상을 불러오지 못했을 때(video-playback 실패) 보내면 at_sec 없이 저장된다", async () => {
    d().invokeError = "upstream_failed";
    const app = await openT18(SUB.A2, 2);
    await typeComment(app, "영상 없이 단 코멘트");
    await pressSend(app);
    await app.lib.waitFor(() => expect(newComments()).toHaveLength(1), { timeout: 3000 });
    expect(newComments()[0]?.at_sec ?? null).toBeNull();
  });
});

describe("#83 T-18 보낼 수 없는 글·실패 — HW-10 (완료 조건 14)", () => {
  it("C14 HW-10 비었거나 공백뿐인 글은 [보내기]를 누를 수 없고 눌러도 쓰지 않는다", async () => {
    const app = await openT18(SUB.A2, 2);
    const btn0 = sendButton(app);
    if (!btn0) throw new Error("T-18 [보내기] 버튼이 없다");
    expect(isDisabled(btn0)).toBe(true);
    await typeComment(app, "   \n  ");
    expect(isDisabled(sendButton(app))).toBe(true);
    await press(app, sendButton(app));
    expect(writesTo("feedback_comments")).toEqual([]);
  });

  it("C14 HW-10 1000자는 보낼 수 있고 1001자는 누를 수 없다", async () => {
    const app = await openT18(SUB.A2, 2);
    await typeComment(app, "가".repeat(1001));
    expect(isDisabled(sendButton(app))).toBe(true);
    await press(app, sendButton(app));
    expect(writesTo("feedback_comments")).toEqual([]);
    await typeComment(app, "가".repeat(1000));
    expect(isDisabled(sendButton(app))).toBe(false);
  });

  it("C14 HW-10 앞뒤 공백은 지우고 보낸다(normalizeFeedbackBody)", async () => {
    const app = await openT18(SUB.A2, 2);
    await typeComment(app, "  호흡이 좋아졌어요\n");
    await pressSend(app);
    await app.lib.waitFor(() => expect(newComments()).toHaveLength(1), { timeout: 3000 });
    expect(newComments()[0]?.body).toBe("호흡이 좋아졌어요");
  });

  it("C14 HW-10 보내기에 실패하면 쓴 글이 입력에 남고 오류가 보이며, 목록에 더해지지 않는다", async () => {
    const app = await openT18(SUB.A2, 2);
    d().failWrite = (t, op) =>
      t === "feedback_comments" && op === "insert" ? "QA 대역: 쓰기 실패" : null;
    const typed = "실패해도 남아야 하는 글";
    await typeComment(app, typed);
    await pressSend(app);
    await app.lib.waitFor(
      () =>
        expect(/못했/.test(allText(app)) || lastAlertText().some((t) => /못했/.test(t))).toBe(true),
      { timeout: 3000 },
    );
    expect(commentInput(app)?.props.value).toBe(typed);
    expect(newComments()).toEqual([]);
    expect(app.screen.queryAllByText(typed)).toHaveLength(0);
    // 다시 보내면 된다
    d().failWrite = null;
    await pressSend(app);
    await app.lib.waitFor(() => expect(newComments()).toHaveLength(1), { timeout: 3000 });
    expect(newComments()[0]?.body).toBe(typed);
  });
});

describe("#83 T-18 이전·다음 제출 — HW-07 (완료 조건 15)", () => {
  const prev = (app: App) => buttons(app, /이전 제출/)[0];
  const next = (app: App) => buttons(app, /다음 제출/)[0];

  it("C15 HW-07 민트초코 HW_A: 2번째에서 [이전 제출] → 1번째(PV1), 첫 제출에서는 [이전 제출]을 누를 수 없다", async () => {
    const app = await openT18(SUB.A2, 2);
    expect(prev(app)).toBeDefined();
    expect(isDisabled(prev(app))).toBe(false);
    expect(isDisabled(next(app))).toBe(false);
    await press(app, prev(app));
    await waitT18(app, 1);
    expect(allText(app)).toContain(QUESTION_A1);
    await app.lib.waitFor(() => expect(playedIds()).toContain(VID.PV1), { timeout: 3000 });
    expect(isDisabled(prev(app))).toBe(true);
    expect(isDisabled(next(app))).toBe(false);
  });

  it("C15 HW-07 민트초코 HW_A: 1번째에서 [다음 제출] 두 번 → 3번째(PV3), 마지막 제출에서는 [다음 제출]을 누를 수 없다", async () => {
    const app = await openT18(SUB.A1, 1);
    await press(app, next(app));
    await waitT18(app, 2);
    await press(app, next(app));
    await waitT18(app, 3);
    await app.lib.waitFor(() => expect(playedIds()).toContain(VID.PV3), { timeout: 3000 });
    expect(allText(app)).toContain(C.a3);
    expect(isDisabled(next(app))).toBe(true);
    expect(isDisabled(prev(app))).toBe(false);
  });

  it("C15 HW-07 같은 숙제의 다른 학생 제출은 넘기지 않는다: 새벽감성 HW_B 2번째(마지막)에서 [이전 제출] → 새벽감성 1번째, 그다음은 없다", async () => {
    const app = await openT18(SUB.B1B, 2);
    expect(allText(app)).toContain(NICK[S.G1]);
    expect(isDisabled(next(app))).toBe(true);
    await press(app, prev(app));
    await waitT18(app, 1);
    await app.lib.waitFor(() => expect(playedIds()).toContain(VID.PG1A), { timeout: 3000 });
    const text = allText(app);
    expect(text).toContain(NICK[S.G1]);
    expect(text).not.toContain(NICK[S.G2]);
    expect(text).not.toContain(C.b2);
    expect(isDisabled(prev(app))).toBe(true);
    expect(playedIds()).not.toContain(VID.PG2);
  });
});

// ===========================================================================
// T-17·T-06 진입 C16·C17
// ===========================================================================

describe("#83 T-17 학생 줄 → T-18 — HW-07, HW-11 (완료 조건 16)", () => {
  async function openStatus() {
    const app = await loginTrainer();
    await openRoute(app, routeFor(T17_ROUTE, HW.B));
    await app.screen.findAllByText(HW_TITLE.B, {}, { timeout: 3000 });
    await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
    return app;
  }

  it("C16 HW-11 '미제출' 줄(여름밤)은 눌러도 화면이 바뀌지 않고 '준비 중' 안내도 없다", async () => {
    const app = await openStatus();
    const here = pathname(app);
    await press(app, app.screen.getAllByText(NICK[S.G3] as string)[0]);
    await flush(app);
    expect(pathname(app)).toBe(here);
    expect(preparingShown(app)).toBe(false);
  });

  it("C16 HW-07 '제출됨' 줄(새벽감성)을 누르면 그 학생의 그 숙제 마지막 제출(2번째, PG1B) T-18이 열린다('준비 중' 없음)", async () => {
    const app = await openStatus();
    const here = pathname(app);
    await press(app, app.screen.getAllByText(NICK[S.G1] as string)[0]);
    await app.lib.waitFor(() => expect(pathname(app)).not.toBe(here), { timeout: 3000 });
    await waitT18(app, 2);
    expect(allText(app)).toContain(NICK[S.G1]);
    await app.lib.waitFor(() => expect(playedIds()).toContain(VID.PG1B), { timeout: 3000 });
    expect(playedIds()).not.toContain(VID.PG1A);
    expect(preparingShown(app)).toBe(false);
  });

  it("C16 HW-07 '제출됨' 줄(봄바람, 제출 1번)을 누르면 1번째 제출 T-18, 이미 단 코멘트가 보인다", async () => {
    const app = await openStatus();
    await press(app, app.screen.getAllByText(NICK[S.G2] as string)[0]);
    await waitT18(app, 1);
    expect(await app.screen.findByText(C.b2, {}, { timeout: 3000 })).toBeOnTheScreen();
    await app.lib.waitFor(() => expect(playedIds()).toContain(VID.PG2), { timeout: 3000 });
  });
});

describe("#83 T-06 새 숙제 제출 → T-18 — HW-10 (완료 조건 17)", () => {
  it("C17 HW-10 '새 숙제 제출'의 민트초코 줄(SUB_A2)을 누르면 그 제출의 T-18이 열리고, 코멘트를 달고 돌아오면 그 줄이 빠진다", async () => {
    const app = await loginTrainer();
    await app.screen.findByText("새 숙제 제출", {}, { timeout: 3000 });
    const home = pathname(app);
    await press(app, app.screen.getAllByText(HW_TITLE.A)[0]);
    await app.lib.waitFor(() => expect(pathname(app)).not.toBe(home), { timeout: 3000 });
    await waitT18(app, 2);
    expect(preparingShown(app)).toBe(false);
    await app.lib.waitFor(() => expect(playedIds()).toContain(VID.PV2), { timeout: 3000 });
    await typeComment(app, "두 번째 제출 잘 들었어요");
    await pressSend(app);
    await app.lib.waitFor(() => expect(newComments()).toHaveLength(1), { timeout: 3000 });
    expect(newComments()[0]?.submission_id).toBe(SUB.A2);
    await press(app, buttons(app, BACK)[0]);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(home), { timeout: 3000 });
    await app.lib.waitFor(() => expect(app.screen.queryAllByText(HW_TITLE.A)).toHaveLength(0), {
      timeout: 3000,
    });
    // 새벽감성의 두 제출(HW_B)은 아직 피드백이 없어 남는다
    expect(app.screen.queryAllByText(HW_TITLE.B).length).toBeGreaterThan(0);
  });
});

// ===========================================================================
// 다른 트레이너 C18
// ===========================================================================

describe("#83 T-18 권한 없음 — HW-12, NFR-04 (완료 조건 18)", () => {
  it("C18 HW-12 NFR-04 다른 트레이너(윤가람)가 T-18(SUB_A1)을 열면 권한 없음이 보이고 재생 토큰을 받지 못한다", async () => {
    const app = await loginTrainer(TRAINER2);
    await openRoute(app, routeFor(T18_ROUTE, SUB.A1));
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/볼 수 없/), { timeout: 3000 });
    await flush(app);
    const text = allText(app);
    expect(text).not.toContain(NICK[S.S1]);
    expect(text).not.toContain(QUESTION_A1);
    expect(text).not.toContain(C.c1);
    // 토큰을 받은 재생 요청이 없다(대역은 볼 수 없는 영상에 404)
    expect(d().videoSources).toEqual([]);
    expect(playedIds().filter((v) => v === VID.PV1)).toEqual([]);
    expect(commentInput(app)).toBeUndefined();
    expect(d().writes).toEqual([]);
  });
});
