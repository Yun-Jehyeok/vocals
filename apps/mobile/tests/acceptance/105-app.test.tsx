// #105 [버그] 스크롤 화면의 마지막 내용이 Android 하단 바에 가려 잘림 — 재현(인수) 테스트(QA). 렌더 테스트.
// 근거: 이슈 #105 완료 조건 1~3, docs/design.md 13장 "safe area: 앱바·탭바·하단 고정 영역에 safe area를 더한다",
//   docs/screens.md T-08·T-12·T-13·T-17·T-18·S-16. 기존 아래 여백은 space8(32, design.md 2장)이다.
//
// 방법: 앱 전체(#73과 같은 대역·데이터)를 아래쪽 안전 영역 48(Android 3버튼 내비게이션 바)로 켠다.
//   앱의 SafeAreaProvider가 처음부터 insets { top: 24, bottom: 48 }을 알린다(react-native-safe-area-context initialMetrics).
//   그래서 화면은 useSafeAreaInsets()(코드 전체가 쓰는 방식)로 이 값을 읽는다.
//   SafeAreaView(네이티브가 padding을 넣는 방식)는 jest에서 값이 보이지 않으므로 이 판정에서 잴 수 없다.
//
// "스크롤 콘텐츠의 아래 여백"(개발에게 드리는 계약, scrollBottomGap):
//   지금 보이는 세로 ScrollView·FlatList의 contentContainerStyle 아래 padding
//   + 콘텐츠 마지막 자식 사슬 중 배경·테두리 없는 감싸기 View의 아래 padding·margin + 사슬 끝 요소의 아래 margin.
//   (카드 안쪽 padding은 세지 않는다. 화면 바깥 틀(View)에 padding을 주는 방식은 스크롤 콘텐츠 여백이 아니다)
//
// 대상 화면 고르기(하단 고정 바·입력창 없이 스크롤로 끝나는 화면, 2026-12-12 main 코드 기준)
//   - T-08 학생 상세, T-17 숙제 제출 현황: 하단 바 없음, trainerStyles.detailContent의 paddingBottom space8만
//   - T-12 회차 상세: 취소된 회차에는 하단 [숙제 등록] 바가 없다(같은 detailContent). 바가 있는 회차는 두 번 더하지 않기만 본다
//   - T-13 출결 체크: 기록할 학생이 없으면(이미 기록·시작 전·취소) 하단 저장 바가 없다. 바가 있는 회차는 두 번 더하지 않기만 본다
//   - S-16 제출 상세(학생): 하단 바 없음, 본문 View paddingBottom space8만
//   - T-18 제출 영상 피드백: 하단 고정 입력(FeedbackComposer)이 insets.bottom을 더하지 않는다(design.md 13장과 다름, 같은 증상).
//     입력 영역이 더해야 하고, 스크롤에는 다시 더하지 않는다.
//   빼는 화면: 탭 첫 화면(아래 TabBar가 insets.bottom을 더한다: S-04·S-13·S-20·S-17·T-06·T-07·T-11·T-22·T-23),
//     하단 바·입력이 이미 더하는 화면(S-01·S-14·S-15·T-15·T-09·T-23 링크 공유·가입 화면들·파일럿 시작·채팅방),
//     이미 더하는 화면(알림 FlatList·로그인·역할 대기·랜딩 오류), 개발 모드 전용(탭 미리보기), 설정 없음 안내(ConfigMissing).
import { existsSync } from "node:fs";
import { join } from "node:path";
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

// 기기 시간대는 서울이 아니다
process.env.TZ = "UTC";

// ---------------------------------------------------------------------------
// 시각: 2026-11-23(월) 12:00 KST (#71과 같은 방법)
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
// 데이터: 트레이너(나)에게 RLS가 보여 주는 행
// ---------------------------------------------------------------------------

const ME = "0f73a0a0-0000-4000-8000-0000000qa073";
const ME_NAME = "한소리";
const id = (n: number) => `00000000-0000-4073-8073-${String(n).padStart(12, "0")}`;

const S = {
  S1: id(1), // 민트초코 — 1:1 active(남은 횟수 2, 옵션으로 바꿈)
  G1: id(2), // 새벽감성 — 저녁 그룹반
  G2: id(3), // 봄바람 — 저녁 그룹반
  G3: id(4), // 여름밤 — 저녁 그룹반, 오늘 그룹 회차 사전 취소
  W1: id(5), // 가을하늘 — waiting_schedule
  X1: id(6), // 겨울잠 — 수강권 모두 ended(T-07에 없음, T-08 개인정보 칸 없음)
  NP: id(7), // 무지개 — active인데 본인인증 행 없음, 보강 회차
} as const;
const NICK: Record<string, string> = {
  [S.S1]: "민트초코",
  [S.G1]: "새벽감성",
  [S.G2]: "봄바람",
  [S.G3]: "여름밤",
  [S.W1]: "가을하늘",
  [S.X1]: "겨울잠",
  [S.NP]: "무지개",
};
/** 가짜 본인인증 값(실제 사람 값이 아니다) */
const PRIVATE: Record<string, { legal_name: string; birth_date: string; phone: string }> = {
  [S.S1]: { legal_name: "테스트민트", birth_date: "2001-02-03", phone: "01000000731" },
  [S.G1]: { legal_name: "테스트새벽", birth_date: "2002-03-04", phone: "01000000732" },
  [S.G2]: { legal_name: "테스트봄", birth_date: "2002-03-05", phone: "01000000733" },
  [S.G3]: { legal_name: "테스트여름", birth_date: "2002-03-06", phone: "01000000734" },
  [S.W1]: { legal_name: "테스트가을", birth_date: "2003-04-05", phone: "01000000735" },
};
const GC = id(20);
const GC_NAME = "저녁 그룹반";
const TK = {
  S1: id(31),
  G1: id(32),
  G2: id(33),
  G3: id(34),
  W1: id(35),
  X1: id(36),
  NP: id(37),
} as const;
const E = {
  S1: id(41),
  G1: id(42),
  G2: id(43),
  G3: id(44),
  W1: id(45),
  X1: id(46),
  NP: id(47),
} as const;
const P = { PRIVATE8: id(51), GROUP8: id(52), PRIVATE4: id(53) } as const;
const FS_S1 = id(61);

/** 회차 */
const SS = {
  PAST_S1: id(101), // S1 1:1 11/20(금) 20:00–20:50, none → T-06 출결 체크 필요
  ONGOING_GROUP: id(102), // 그룹 오늘 11:30–12:30(시작했고 아직 안 끝남), G1·G2 none, G3 사전 취소
  MAKEUP_NP: id(103), // NP 보강 11/22(일) 14:00–14:50, none → T-06 출결 체크 필요
  CHECKED_GROUP: id(104), // 그룹 11/21(토) 19:00, G1 출석·G2 결석·G3 출석
  FUTURE_S1: id(105), // S1 11/26(목) 19:00, none(시작 전)
  CANCELED_S1: id(106), // S1 11/19(목) 19:00, canceled, 사전 취소(trainer)
  X1_PAST: id(107), // X1 10/10, 출석
} as const;
const HW = { S1_DONE: id(201), S1_TODO: id(202) } as const;
const HW_TITLE = { S1_DONE: "호흡 — 4초 들숨, 8초 날숨", S1_TODO: "‘봄날’ 1절 가사 발음" } as const;

interface WorldOptions {
  /** 민트초코 수강권 남은 횟수(기본 2) */
  s1Remaining?: number;
  /** 수강 중인 학생이 없는 트레이너(T-07 빈 화면) */
  noStudents?: boolean;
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

function buildTrainerWorld(o: WorldOptions = {}): Tables {
  const users: Row[] = [
    user(ME, "trainer", "한소리닉"),
    ...Object.entries(NICK).map(([uid, n]) => user(uid, "student", n)),
  ];
  const profile: Row = {
    user_id: ME,
    display_name: ME_NAME,
    bio: null,
    career: null,
    lesson_place: null,
    region_id: null,
    link_slug: "qa105-me",
    approval_status: "approved",
    is_pilot: false,
    listed: true,
    approved_at: kst("2026-10-01T10:00:00"),
    created_at: kst("2026-09-01T10:00:00"),
  };
  const product = (pid: string, lesson: string, count: number, price: number): Row => ({
    id: pid,
    trainer_id: ME,
    lesson_type: lesson,
    ticket_type: "regular",
    session_count: count,
    price,
    duration_min: lesson === "group" ? 60 : 50,
    active: true,
    created_at: kst("2026-10-01T10:00:00"),
  });
  const products = [
    product(P.PRIVATE8, "private", 8, 440_000),
    product(P.GROUP8, "group", 8, 320_000),
    product(P.PRIVATE4, "private", 4, 220_000),
  ];
  const groupClasses: Row[] = [
    {
      id: GC,
      trainer_id: ME,
      name: GC_NAME,
      capacity: 4,
      duration_min: 60,
      created_at: kst("2026-10-01T10:00:00"),
    },
  ];
  const enrollment = (eid: string, sid: string): Row => ({
    id: eid,
    student_id: sid,
    trainer_id: ME,
    source: "trainer_link",
    pilot_free: false,
    created_at: kst("2026-10-05T10:00:00"),
  });
  const ticket = (
    tid: string,
    eid: string,
    kind: "private8" | "group8" | "private4",
    status: string,
    remaining: number,
    endReason: string | null = null,
  ): Row => ({
    id: tid,
    enrollment_id: eid,
    product_id: kind === "group8" ? P.GROUP8 : kind === "private8" ? P.PRIVATE8 : P.PRIVATE4,
    payment_id: null,
    lesson_type: kind === "group8" ? "group" : "private",
    ticket_type: "regular",
    total_sessions: kind === "private4" ? 4 : 8,
    remaining_sessions: remaining,
    price_paid: kind === "group8" ? 320_000 : kind === "private8" ? 440_000 : 220_000,
    fee_rate: 0.08,
    valid_until: "2027-10-05",
    group_class_id: kind === "group8" ? GC : null,
    status,
    end_reason: endReason,
    created_at: kst("2026-10-05T10:00:00"),
  });
  const enrollments = [
    enrollment(E.S1, S.S1),
    enrollment(E.G1, S.G1),
    enrollment(E.G2, S.G2),
    enrollment(E.G3, S.G3),
    enrollment(E.W1, S.W1),
    enrollment(E.X1, S.X1),
    enrollment(E.NP, S.NP),
  ];
  const tickets = [
    ticket(TK.S1, E.S1, "private8", "active", o.s1Remaining ?? 2),
    ticket(TK.G1, E.G1, "group8", "active", 6),
    ticket(TK.G2, E.G2, "group8", "active", 6),
    ticket(TK.G3, E.G3, "group8", "active", 6),
    ticket(TK.W1, E.W1, "private8", "waiting_schedule", 8),
    ticket(TK.X1, E.X1, "private8", "ended", 0, "used_up"),
    ticket(TK.NP, E.NP, "private4", "active", 3),
  ];
  const ticketOf: Record<string, string> = {
    [S.S1]: TK.S1,
    [S.G1]: TK.G1,
    [S.G2]: TK.G2,
    [S.G3]: TK.G3,
    [S.W1]: TK.W1,
    [S.X1]: TK.X1,
    [S.NP]: TK.NP,
  };
  const session = (
    sid: string,
    start: string,
    minutes: number,
    group: boolean,
    extra: { status?: string; kind?: string; fixed?: string | null } = {},
  ): Row => ({
    id: sid,
    trainer_id: ME,
    group_class_id: group ? GC : null,
    fixed_schedule_id: extra.fixed ?? null,
    kind: extra.kind ?? "regular",
    mode: "offline",
    starts_at: kst(start),
    ends_at: new RealDate(new RealDate(kst(start)).getTime() + minutes * 60_000).toISOString(),
    status: extra.status ?? "scheduled",
    created_at: kst("2026-10-05T10:00:00"),
  });
  let seq = 600;
  const deductedValue = (a: string) => a === "present" || a === "absent" || a === "makeup";
  const att = (
    sid: string,
    student: string,
    attendance: string,
    canceledBy: string | null = null,
  ): Row => ({
    id: id(seq++),
    session_id: sid,
    ticket_id: ticketOf[student],
    student_id: student,
    attendance,
    canceled_by: canceledBy,
    deducted: deductedValue(attendance),
    session_amount: deductedValue(attendance) ? 40_000 : null,
    checked_at: attendance === "none" ? null : kst("2026-11-21T21:00:00"),
    created_at: kst("2026-10-05T10:00:00"),
  });
  const sessions = [
    session(SS.PAST_S1, "2026-11-20T20:00:00", 50, false, { fixed: FS_S1 }),
    session(SS.ONGOING_GROUP, "2026-11-23T11:30:00", 60, true),
    session(SS.MAKEUP_NP, "2026-11-22T14:00:00", 50, false, { kind: "makeup" }),
    session(SS.CHECKED_GROUP, "2026-11-21T19:00:00", 60, true),
    session(SS.FUTURE_S1, "2026-11-26T19:00:00", 50, false, { fixed: FS_S1 }),
    session(SS.CANCELED_S1, "2026-11-19T19:00:00", 50, false, {
      status: "canceled",
      fixed: FS_S1,
    }),
    session(SS.X1_PAST, "2026-10-10T15:00:00", 50, false),
  ];
  const attendees = [
    att(SS.PAST_S1, S.S1, "none"),
    att(SS.ONGOING_GROUP, S.G1, "none"),
    att(SS.ONGOING_GROUP, S.G2, "none"),
    att(SS.ONGOING_GROUP, S.G3, "pre_canceled", "student"),
    att(SS.MAKEUP_NP, S.NP, "none"),
    att(SS.CHECKED_GROUP, S.G1, "present"),
    att(SS.CHECKED_GROUP, S.G2, "absent"),
    att(SS.CHECKED_GROUP, S.G3, "present"),
    att(SS.FUTURE_S1, S.S1, "none"),
    att(SS.CANCELED_S1, S.S1, "pre_canceled", "trainer"),
    att(SS.X1_PAST, S.X1, "present"),
  ];
  const fixedSchedules: Row[] = [
    {
      id: FS_S1,
      ticket_id: TK.S1,
      group_class_id: null,
      effective_from: "2026-10-05",
      effective_to: null,
      created_at: kst("2026-10-05T10:00:00"),
    },
  ];
  const fixedSlots: Row[] = [
    {
      id: id(62),
      fixed_schedule_id: FS_S1,
      weekday: 6,
      start_time: "09:30:00",
      created_at: kst("2026-10-05T10:00:00"),
    },
  ];
  const homeworks: Row[] = [
    {
      id: HW.S1_DONE,
      session_id: SS.PAST_S1,
      trainer_id: ME,
      description: `${HW_TITLE.S1_DONE}\n하루 10분씩 연습하고 1분만 찍어 올려 주세요.`,
      due_at: kst("2026-11-22T23:59:00"),
      created_at: kst("2026-11-20T21:00:00"),
    },
    {
      id: HW.S1_TODO,
      session_id: SS.PAST_S1,
      trainer_id: ME,
      description: `${HW_TITLE.S1_TODO}\n1절 가사를 또박또박 읽고 불러 보세요.`,
      due_at: kst("2026-11-26T19:00:00"),
      created_at: kst("2026-11-20T21:00:00"),
    },
  ];
  const targets: Row[] = [
    {
      id: id(seq++),
      homework_id: HW.S1_DONE,
      student_id: S.S1,
      created_at: kst("2026-11-20T21:00:00"),
    },
    {
      id: id(seq++),
      homework_id: HW.S1_TODO,
      student_id: S.S1,
      created_at: kst("2026-11-20T21:00:00"),
    },
  ];
  const videos: Row[] = [
    {
      id: id(501),
      owner_id: S.S1,
      purpose: "practice",
      storage_key: "qa105-dummy-501",
      duration_sec: 90,
      upload_status: "ready",
      visibility: "private",
      hidden_in_library: false,
      ticket_id: TK.S1,
      purge_after: null,
      purge_notified_at: null,
      created_at: kst("2026-11-21T21:00:00"),
    },
  ];
  const submissions: Row[] = [
    {
      id: id(301),
      homework_id: HW.S1_DONE,
      student_id: S.S1,
      video_id: id(501),
      question: null,
      submitted_at: kst("2026-11-21T21:12:00"),
      created_at: kst("2026-11-21T21:12:00"),
    },
  ];
  // 개인정보: 끝나지 않은 수강권이 있는 학생 것만 RLS가 보여 준다(X1 없음). NP는 행이 없다.
  const privateProfiles: Row[] = Object.entries(PRIVATE).map(([uid, p]) => ({
    user_id: uid,
    ...p,
    created_at: kst("2026-10-01T10:00:00"),
  }));

  const tables: Tables = {
    users,
    user_private_profiles: privateProfiles,
    trainer_profiles: [profile],
    trainer_genres: [],
    genres: [],
    regions: [],
    lesson_products: products,
    group_classes: groupClasses,
    fixed_schedules: fixedSchedules,
    fixed_schedule_slots: fixedSlots,
    enrollments,
    tickets,
    payments: [],
    lesson_sessions: sessions,
    session_attendees: attendees,
    homeworks,
    homework_targets: targets,
    homework_videos: [],
    submissions,
    feedback_comments: [],
    videos,
    notifications: [],
    reviews: [],
    review_replies: [],
    trainer_profile_videos: [],
    refund_requests: [],
  };
  if (o.noStudents) {
    // 수강 중인 학생 없음: 끝난 수강권(겨울잠)만 남긴다
    tables.tickets = tickets.filter((t) => t.id === TK.X1);
    tables.enrollments = enrollments.filter((e) => e.id === E.X1);
    tables.session_attendees = attendees.filter((a) => a.student_id === S.X1);
    tables.lesson_sessions = sessions.filter((x) => x.id === SS.X1_PAST);
    tables.user_private_profiles = [];
    tables.homeworks = [];
    tables.homework_targets = [];
    tables.submissions = [];
    tables.fixed_schedules = [];
    tables.fixed_schedule_slots = [];
  }
  return tables;
}

/** 같은 표에서 학생(studentId)에게 RLS가 보여 주는 행만 남긴다(C4: 트레이너가 기록한 뒤 학생으로 다시 불러오기, #71 C12와 같다) */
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
    user_private_profiles: mine(t.user_private_profiles, "user_id"),
    homeworks: (t.homeworks ?? []).filter((h) => hwIds.has(h.id)),
    homework_targets: targets,
    session_attendees: attendees,
    lesson_sessions: (t.lesson_sessions ?? []).filter((x) => sessionIds.has(x.id)),
    enrollments,
    tickets: (t.tickets ?? []).filter((x) => enrollmentIds.has(x.enrollment_id)),
    fixed_schedules: [],
    fixed_schedule_slots: [],
    submissions,
    feedback_comments: (t.feedback_comments ?? []).filter((f) => subIds.has(f.submission_id)),
    videos: (t.videos ?? []).filter((v) => v.owner_id === studentId),
    refund_requests: [],
    notifications: mine(t.notifications, "user_id"),
  };
}

// ---------------------------------------------------------------------------
// 테스트 대역 (#63·#71과 같은 구조, functions.invoke를 더함)
// ---------------------------------------------------------------------------

const TEST_SUPABASE_URL = "https://qa105testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa105_test_key";
const EXPO_GO_REDIRECT = "exp://127.0.0.1:8081/--/auth/callback";

type AuthListener = (event: string, session: unknown) => void;
type StorageAdapter = {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
  removeItem: (key: string) => Promise<void> | void;
};
type ClientOptions = { auth?: { storage?: StorageAdapter; storageKey?: string } };
type Deferred<T = void> = { promise: Promise<T>; resolve: (v: T) => void };

function createDoubles() {
  return {
    tables: buildTrainerWorld() as Tables,
    /** 로그인한 사람 */
    userId: ME,
    hold: null as { match: (table: string) => boolean; gate: Deferred } | null,
    failing: null as ((table: string) => boolean) | null,
    /** 쓰기 실패: 오류 메시지를 돌려주면 실패 */
    failWrite: null as ((table: string, op: string) => string | null) | null,
    writes: [] as { table: string; op: string; payload: unknown }[],
    /** functions.invoke 호출 */
    invokes: [] as { name: string; body: unknown }[],
    /** 서버 함수 응답을 붙잡는다(저장 중 상태) */
    invokeHold: null as Deferred | null,
    /** 서버 함수 실패(네트워크·서버 오류) */
    invokeFail: false,
    secureStore: {} as Record<string, string>,
    asyncStore: {} as Record<string, string>,
    memoryStore: {} as Record<string, string>,
    listeners: new Set<AuthListener>(),
  };
}
type Doubles = ReturnType<typeof createDoubles>;
const DOUBLES_KEY = "__qa105_doubles__";
function mockDoubles(): Doubles {
  const g = globalThis as unknown as Record<string, Doubles | undefined>;
  if (!g[DOUBLES_KEY]) g[DOUBLES_KEY] = createDoubles();
  return g[DOUBLES_KEY] as Doubles;
}
const d = mockDoubles;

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
          access_token: "qa105-access-token",
          refresh_token: "qa105-refresh-token",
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
        before: async (table) => {
          const hold = mockDoubles().hold;
          if (hold && hold.match(table)) await hold.gate.promise;
        },
        fail: (table) => Boolean(mockDoubles().failing?.(table)),
        onWrite: (table, op, payload) => void mockDoubles().writes.push({ table, op, payload }),
        applyWrites: true,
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
                  id: "qa105",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa105testref.supabase.co/auth/v1/authorize?provider=kakao",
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
          error: { message: "QA 대역: #105는 rpc를 쓰지 않는다", code: "PGRST202" },
        }),
        functions: {
          invoke: async (name: string, options?: { body?: unknown }) => {
            const s = mockDoubles();
            s.invokes.push({ name, body: options?.body });
            if (s.invokeHold) await s.invokeHold.promise;
            const httpError = (status: number, code: string) => ({
              data: null,
              error: {
                name: "FunctionsHttpError",
                message: "Edge Function returned a non-2xx status code",
                context: { status, json: async () => ({ ok: false, error: code }) },
              },
            });
            if (s.invokeFail)
              return {
                data: null,
                error: {
                  name: "FunctionsFetchError",
                  message: "Failed to send a request to the Edge Function",
                },
              };
            // #105는 서버 함수를 부르지 않는다(영상 재생 주소 등은 실패해도 레이아웃 판정과 관계없다)
            return httpError(404, `not_found:${name}`);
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
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa105-auth-code`,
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
// 앱 켜기·화면 읽기 (#63과 같은 방법)
// ---------------------------------------------------------------------------

type TestingLibrary = typeof routerTesting;
type ReactNative = typeof ReactNativeModule;
type App = {
  lib: TestingLibrary;
  rn: ReactNative;
  screen: TestingLibrary["screen"];
  /** renderRouter 결과(주소 읽기) */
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
// 아래쪽 안전 영역(Android 3버튼 내비게이션 바 높이 정도). 앱의 SafeAreaProvider가 이 값을 처음부터 알린다.
const INSETS = { top: 24, right: 0, bottom: 48, left: 0 } as const;
{
  const real = sharedLibs.get("react-native-safe-area-context") as SafeAreaModule;
  const react = sharedLibs.get("react") as typeof ReactModule;
  const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: INSETS };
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
  // react-native의 Alert는 게터라 앱을 켠 뒤의 인스턴스에 스파이를 건다(#63)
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
const APP_DIR = join(__dirname, "..", "..", "app");
/** 라우트 파일이 있는지 확인하고 주소를 돌려준다(화면 주소는 #73·#76·#83에서 정해진 것) */
function route(file: string, url: string): string {
  if (!existsSync(join(APP_DIR, file))) throw new Error(`라우트 파일이 없다: app/${file}`);
  return url;
}
const T08 = (studentId: string) => route("(coach)/student/[id].tsx", `/student/${studentId}`);
const T12 = (sid: string) => route("(coach)/session/[id]/index.tsx", `/session/${sid}`);
const T13 = (sid: string) =>
  route("(coach)/session/[id]/attendance.tsx", `/session/${sid}/attendance`);
const T17 = (hid: string) => route("(coach)/trainer-homework/[id].tsx", `/trainer-homework/${hid}`);
const T18 = (subId: string) =>
  route("(coach)/trainer-submission/[id].tsx", `/trainer-submission/${subId}`);
const S16 = (subId: string) => route("(student)/submission/[id].tsx", `/submission/${subId}`);
async function openRoute(app: App, url: string) {
  await app.lib.act(async () => {
    app.lib.testRouter.push(url as never);
  });
  await flush(app);
}
// ---------------------------------------------------------------------------
// 화면 열기
// ---------------------------------------------------------------------------

const KAKAO_LABEL = "카카오로 시작하기";
const T06_TODAY = "오늘의 레슨";
const LOADING_LABEL = "불러오는 중";
const loadingShown = (app: App) => app.screen.queryAllByLabelText(LOADING_LABEL).length > 0;

async function login(tables: Tables, userId = ME) {
  d().tables = tables;
  d().userId = userId;
  d().memoryStore = {};
  d().asyncStore = {};
  d().secureStore = {};
  const app = await startApp();
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
  return app;
}
async function loginToTrainerHome(world: WorldOptions = {}) {
  const app = await login(buildTrainerWorld(world));
  await app.screen.findByText(new RegExp(ME_NAME), {}, { timeout: 3000 });
  await app.screen.findByText(T06_TODAY, {}, { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  return app;
}
async function settle(app: App) {
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
async function loginStudent(studentId: string) {
  const app = await login(studentView(buildTrainerWorld(), studentId), studentId);
  await app.screen.findByText(new RegExp(NICK[studentId] as string), {}, { timeout: 3000 });
  await settle(app);
  return app;
}
async function open(app: App, url: string) {
  await openRoute(app, url);
  await settle(app);
}

// ---------------------------------------------------------------------------
// 아래 여백 재기
// ---------------------------------------------------------------------------

/** docs/design.md 2장 간격 토큰 */
const SPACE3 = 12;
const SPACE8 = 32;

type Style = Record<string, unknown>;
const flat = (app: App, s: unknown) => (app.rn.StyleSheet.flatten(s as never) ?? {}) as Style;
const num = (v: unknown) => (typeof v === "number" ? v : 0);
const padBottom = (s: Style) => num(s.paddingBottom ?? s.paddingVertical ?? s.padding);
const marginBottom = (s: Style) => num(s.marginBottom ?? s.marginVertical ?? s.margin);
/** 배경·테두리가 없는 감싸기 View(카드처럼 보이는 상자가 아니다) */
const isWrapper = (n: Node, s: Style) =>
  n.type === "View" && !s.backgroundColor && !num(s.borderWidth) && !num(s.borderBottomWidth);
const kids = (app: App, n: Node) =>
  n.children.filter((c): c is Node => typeof c !== "string" && !hidden(app, c));

/** 지금 보이는 화면의 세로 스크롤(가로 칩 줄 같은 안쪽 스크롤은 뺀다). 트리 순서에서 처음 것 */
function mainScroll(app: App): Node | undefined {
  return allNodes(app).find((n) => n.type === "RCTScrollView" && n.props.horizontal !== true);
}

/**
 * 스크롤 콘텐츠의 아래 여백: contentContainerStyle의 아래 padding
 * + 콘텐츠 마지막 자식 사슬(배경·테두리 없는 감싸기 View)의 아래 padding·margin
 * + 그 사슬 끝 요소(카드·글자 등)의 아래 margin.
 * (FlatList도 RCTScrollView로 그려지고 contentContainerStyle을 같은 방식으로 받는다)
 */
function scrollBottomGap(app: App): number {
  const scroll = mainScroll(app);
  if (!scroll) throw new Error("보이는 세로 스크롤(ScrollView·FlatList)이 없다");
  let gap = padBottom(flat(app, scroll.props.contentContainerStyle));
  let node = scroll;
  for (;;) {
    const list = kids(app, node);
    const last = list[list.length - 1];
    if (!last) break;
    const s = flat(app, last.props.style);
    gap += marginBottom(s);
    if (!isWrapper(last, s)) break;
    gap += padBottom(s);
    node = last;
  }
  return gap;
}

async function expectScrollGap(app: App) {
  await app.lib.waitFor(() => expect(mainScroll(app)).toBeDefined(), { timeout: 3000 });
  return scrollBottomGap(app);
}

// ---------------------------------------------------------------------------

jest.setTimeout(30_000);

beforeEach(() => {
  (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
  installClock();
  process.env.EXPO_PUBLIC_SUPABASE_URL = TEST_SUPABASE_URL;
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = TEST_PUBLISHABLE_KEY;
  alertSpies = [];
});
afterEach(async () => {
  d().hold?.gate.resolve();
  d().invokeHold?.resolve();
  await stopApp();
  jest.useRealTimers();
  restoreClock();
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  jest.restoreAllMocks();
});

// ===========================================================================

// ===========================================================================
// 완료 조건 1·3: 하단 고정 바·입력창 없이 스크롤로 끝나는 화면은 아래 여백에 insets.bottom을 더한다
// ===========================================================================

describe("#105 하단 바 없는 스크롤 화면: 아래 여백 = 기존 여백(space8) + 아래쪽 안전 영역 — NFR-01 (Android edge-to-edge)", () => {
  it("PAY-08 T-08 학생 상세: 마지막 카드('이 학생에게 낸 숙제가 없어요.') 아래 여백이 space8 + insets.bottom 이상", async () => {
    const app = await loginToTrainerHome();
    await open(app, T08(S.X1));
    await app.screen.findByText(/이 학생에게 낸 숙제가 없어요/, {}, { timeout: 3000 });
    expect(await expectScrollGap(app)).toBeGreaterThanOrEqual(SPACE8 + INSETS.bottom);
  });

  it("PAY-08 T-08 학생 상세(숙제·출결이 있는 학생): 아래 여백이 space8 + insets.bottom 이상", async () => {
    const app = await loginToTrainerHome();
    await open(app, T08(S.S1));
    await app.screen.findByText(HW_TITLE.S1_TODO, {}, { timeout: 3000 });
    expect(await expectScrollGap(app)).toBeGreaterThanOrEqual(SPACE8 + INSETS.bottom);
  });

  it("HW-11 T-17 숙제 제출 현황: 아래 여백이 space8 + insets.bottom 이상", async () => {
    const app = await loginToTrainerHome();
    await open(app, T17(HW.S1_DONE));
    await app.screen.findAllByText(new RegExp(HW_TITLE.S1_DONE), {}, { timeout: 3000 });
    expect(await expectScrollGap(app)).toBeGreaterThanOrEqual(SPACE8 + INSETS.bottom);
  });

  it("ATT-05 T-12 취소된 회차(하단 [숙제 등록] 바 없음): 아래 여백이 space8 + insets.bottom 이상", async () => {
    const app = await loginToTrainerHome();
    await open(app, T12(SS.CANCELED_S1));
    await app.screen.findAllByText(/취소/, {}, { timeout: 3000 });
    expect(allText(app)).not.toMatch(/숙제 등록/);
    expect(await expectScrollGap(app)).toBeGreaterThanOrEqual(SPACE8 + INSETS.bottom);
  });

  it("ATT-03 T-13 이미 기록한 회차(읽기 전용, 하단 저장 바 없음): 아래 여백이 space8 + insets.bottom 이상", async () => {
    const app = await loginToTrainerHome();
    await open(app, T13(SS.CHECKED_GROUP));
    await app.screen.findAllByText("결석", {}, { timeout: 3000 });
    expect(app.screen.queryAllByRole("button", { name: /저장|기록|완료/ })).toHaveLength(0);
    expect(await expectScrollGap(app)).toBeGreaterThanOrEqual(SPACE8 + INSETS.bottom);
  });

  it("HW-10 S-16 학생 제출 상세: 아래 여백이 space8 + insets.bottom 이상", async () => {
    const app = await loginStudent(S.S1);
    await open(app, S16(id(301)));
    await app.screen.findByText(/아직 피드백이 없어요/, {}, { timeout: 3000 });
    expect(await expectScrollGap(app)).toBeGreaterThanOrEqual(SPACE8 + INSETS.bottom);
  });
});

// ===========================================================================
// 완료 조건 2: 하단 바·입력창이 이미 insets.bottom을 더하는 화면은 스크롤 여백에 두 번 더하지 않는다
// ===========================================================================

describe("#105 하단 고정 바가 있는 화면: 스크롤 아래 여백에 insets.bottom을 다시 더하지 않는다 — NFR-01", () => {
  it("ATT-05 T-12 회차 상세(하단 [숙제 등록] 바 있음): 스크롤 아래 여백 < space8 + insets.bottom", async () => {
    const app = await loginToTrainerHome();
    await open(app, T12(SS.PAST_S1));
    await app.screen.findAllByText(/숙제 등록/, {}, { timeout: 3000 });
    expect(await expectScrollGap(app)).toBeLessThan(SPACE8 + INSETS.bottom);
  });

  it("ATT-01 T-13 기록할 회차(하단 저장 바 있음): 스크롤 아래 여백 < space8 + insets.bottom", async () => {
    const app = await loginToTrainerHome();
    await open(app, T13(SS.PAST_S1));
    await app.lib.waitFor(
      () =>
        expect(
          app.screen.queryAllByRole("button", { name: /저장|기록|완료/ }).length,
        ).toBeGreaterThan(0),
      { timeout: 3000 },
    );
    expect(await expectScrollGap(app)).toBeLessThan(SPACE8 + INSETS.bottom);
  });
});

// ===========================================================================
// 같은 증상으로 찾은 버그: T-18 하단 고정 코멘트 입력(FeedbackComposer)이 아래쪽 안전 영역을 더하지 않는다.
// 근거: docs/design.md 13장 "앱바·탭바·하단 고정 영역에 safe area를 더한다". 입력창이 시스템 바에 가린다.
// ===========================================================================

describe("#105 T-18 하단 고정 코멘트 입력: 아래 padding에 insets.bottom을 더한다 — HW-10, NFR-01 (design.md safe area)", () => {
  it("HW-10 T-18 코멘트 입력창을 감싼 하단 고정 영역의 아래 padding이 space3 + insets.bottom 이상", async () => {
    const app = await loginToTrainerHome();
    await open(app, T18(id(301)));
    await app.lib.waitFor(
      () => expect(allNodes(app).some((n) => n.type === "TextInput")).toBe(true),
      { timeout: 3000 },
    );
    const inputs = allNodes(app).filter((n) => n.type === "TextInput");
    expect(inputs.length).toBeGreaterThan(0);
    let best = 0;
    for (let n: Node | null = inputs[inputs.length - 1] as Node; n; n = n.parent) {
      best = Math.max(best, padBottom(flat(app, n.props.style)));
    }
    expect(best).toBeGreaterThanOrEqual(SPACE3 + INSETS.bottom);
  });

  it("HW-10 T-18 스크롤 아래 여백에는 insets.bottom을 다시 더하지 않는다(입력 영역이 더한다)", async () => {
    const app = await loginToTrainerHome();
    await open(app, T18(id(301)));
    await app.lib.waitFor(
      () => expect(allNodes(app).some((n) => n.type === "TextInput")).toBe(true),
      { timeout: 3000 },
    );
    expect(await expectScrollGap(app)).toBeLessThan(SPACE8 + INSETS.bottom);
  });
});

// ===========================================================================
// 개발이 추가로 고친 화면: T-16 영상 보관함(T-15 위에 덮어 그린다. 이때 T-15의 하단 바는 숨는다).
// 근거: 이슈 #105 완료 조건 2·3, docs/design.md 13장, docs/screens.md T-15·T-16(HW-05).
//   T-16 목록은 하단 바 없이 끝나므로 아래 여백에 insets.bottom을 더한다.
//   보관함을 닫은 T-15는 하단 [등록] 바가 더하므로 스크롤에 다시 더하지 않는다.
// ===========================================================================

const T15 = (sid: string) =>
  route("(coach)/session/[id]/new-homework.tsx", `/session/${sid}/new-homework`);
const LIBRARY_TILE = "영상 보관함";
const LIBRARY_INTRO = /숙제에 붙일 예시 영상을 골라 주세요/;

/** 트레이너(나)의 예시 영상 하나가 보관함에 있는 세계 */
async function loginToTrainerHomeWithLibrary() {
  const tables = buildTrainerWorld();
  (tables.videos as Row[]).push({
    id: id(502),
    owner_id: ME,
    purpose: "example",
    storage_key: "qa105-dummy-502",
    duration_sec: 42,
    upload_status: "ready",
    visibility: "private",
    hidden_in_library: false,
    ticket_id: null,
    purge_after: null,
    purge_notified_at: null,
    created_at: kst("2026-11-20T12:00:00"),
  });
  const app = await login(tables);
  await app.screen.findByText(new RegExp(ME_NAME), {}, { timeout: 3000 });
  await app.screen.findByText(T06_TODAY, {}, { timeout: 3000 });
  await settle(app);
  return app;
}

describe("#105 T-16 영상 보관함(T-15 위): 하단 바 없이 끝나는 목록은 insets.bottom을 더하고, T-15는 다시 더하지 않는다 — HW-05, NFR-01", () => {
  it("HW-05 T-16 영상 보관함 목록: 아래 여백이 space8 + insets.bottom 이상", async () => {
    const app = await loginToTrainerHomeWithLibrary();
    await open(app, T15(SS.PAST_S1));
    await press(
      app,
      await app.screen.findByRole("button", { name: new RegExp(LIBRARY_TILE) }, { timeout: 3000 }),
    );
    await app.screen.findByText(LIBRARY_INTRO, {}, { timeout: 3000 });
    await settle(app);
    expect(await expectScrollGap(app)).toBeGreaterThanOrEqual(SPACE8 + INSETS.bottom);
  });

  it("HW-05 T-15 숙제 등록(하단 [등록] 바 있음, 보관함 닫힘): 스크롤 아래 여백 < space8 + insets.bottom", async () => {
    const app = await loginToTrainerHomeWithLibrary();
    await open(app, T15(SS.PAST_S1));
    await app.screen.findByRole("button", { name: new RegExp(LIBRARY_TILE) }, { timeout: 3000 });
    expect(app.screen.queryByText(LIBRARY_INTRO)).toBeNull();
    expect(await expectScrollGap(app)).toBeLessThan(SPACE8 + INSETS.bottom);
  });
});
