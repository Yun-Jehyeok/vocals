// #71 트레이너 숙제 흐름 인수 테스트(QA) — 렌더 테스트. 완료 조건 C1~C13.
// 근거: 이슈 #71 완료 조건 C, 팀장 결정 1~8(docs/decisions.md 2026-12-08), docs/screens.md T-06·T-11·T-12·T-15·T-17,
//   docs/design.md 3장(상태 배지)·5장(상태 전환), 화면 캔버스 T-06 아트보드 문구.
//
// T-11·T-12·T-15·T-17은 아트보드가 아직 없다. 그래서 이 화면들은 문구 대신 상태·흐름·역할·데이터로 본다(문구 검사는 디자인 뒤 판정 때 더한다).
// T-06 문구는 #49 아트보드("오늘의 레슨", "출결 체크가 필요한 회차", "일정 입력이 필요한 학생", "새 숙제 제출", "환불 요청",
//   빈 화면 "확인할 일이 모두 끝났어요"·"오늘은 레슨이 없어요.", 오류 "홈을 불러오지 못했어요")를 쓴다.
//
// 테스트 대역은 #63과 같다(63-postgrest-fake.ts: 메모리 표 위의 작은 PostgREST). 이번에는 insert를 표에 반영한다(applyWrites).
//   표에는 "로그인한 사람에게 RLS가 보여 주는 행"만 둔다. 트레이너가 쓸 수 있는지·학생에게 보이는지의 권한은
//   supabase/tests/acceptance/71-homework-rls.test.ts(A1~A7, C12 DB 부분)가 본다.
// 클라이언트는 homeworks.id를 넣을 수 없다(DB 권한). 대역도 payload의 id를 버리고 새 id를 만든다 — 앱은 돌려받은 id로 대상을 연결해야 한다.
//
// 화면을 찾는 방법(개발에게 드리는 계약, #63과 같은 것은 생략)
//   - 트레이너 하단 탭: role "tab" + label 홈·학생·일정·채팅·내 정보(screens 1장)
//   - T-12·T-17을 id로 여는 주소: app/ 아래 동적 라우트 파일 하나 — T-12는 경로에 "session", T-17은 "trainer"와 "homework"가 모두 든 것
//   - T-15: 설명 입력은 화면의 첫 TextInput. 대상 학생 줄은 학생 닉네임을 누르면 선택이 바뀌고, 그 줄(또는 조상)의
//     accessibilityState.checked/selected로 선택을 알린다. 등록 버튼은 role "button" name "등록", 못 누르면 accessibilityState.disabled
//   - 권한 없음·볼 수 없음은 "볼 수 없" 문구(S-14·S-01과 같은 모양)
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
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

// 기기 시간대는 서울이 아니다(C13)
process.env.TZ = "UTC";

// ---------------------------------------------------------------------------
// 시각: 2026-11-23(월) 12:00 KST. 렌더 전에 Date를 옮기면 renderRouter가 가짜 타이머 시계를 그 시각에 맞춘다(#63)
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

const ME = "0f71a0a0-0000-4000-8000-0000000qa071";
const ME_NAME = "한소리";
const id = (n: number) => `00000000-0000-4071-8071-${String(n).padStart(12, "0")}`;
const MISSING = id(999);

const S = {
  S1: id(1), // 민트초코 — 1:1 active
  G1: id(2), // 새벽감성 — 저녁 그룹반
  G2: id(3), // 봄바람 — 저녁 그룹반
  G3: id(4), // 여름밤 — 저녁 그룹반, 오늘 저녁 그룹 회차 사전 취소
  W1: id(5), // 가을하늘 — waiting_schedule
} as const;
const NICK: Record<string, string> = {
  [S.S1]: "민트초코",
  [S.G1]: "새벽감성",
  [S.G2]: "봄바람",
  [S.G3]: "여름밤",
  [S.W1]: "가을하늘",
};
const GC = id(20);
const GC_NAME = "저녁 그룹반";
const TK = { S1: id(31), G1: id(32), G2: id(33), G3: id(34), W1: id(35) } as const;
const E = { S1: id(41), G1: id(42), G2: id(43), G3: id(44), W1: id(45) } as const;
const P = { PRIVATE8: id(51), GROUP8: id(52) } as const;

/** 회차 */
const SS = {
  TODAY_DONE: id(101), // S1 1:1, 오늘 10:00–10:50, 미체크 → 오늘의 레슨 + 출결 체크 필요
  TODAY_GROUP: id(102), // 그룹, 오늘 19:00–20:00, G1·G2 none, G3 사전 취소 → 오늘의 레슨
  PAST_UNCHECKED: id(103), // S1 11/20(금) 20:00, 미체크 → 출결 체크 필요
  PAST_CHECKED: id(104), // S1 11/16(월) 18:00, 출석 (HW_A가 붙음)
  PAST_GROUP: id(105), // 그룹 11/21(토) 19:00, G1 출석·G2 출석·G3 결석 (HW_B가 붙음)
  CANCELED: id(106), // S1 11/25(수) 19:00, 취소
  NEXT_S1: id(107), // S1 11/26(목) 19:00
  NEXT_GROUP: id(108), // 그룹 11/30(월) 19:00 (이 반의 마지막 회차)
} as const;
const HW = { A: id(201), B: id(202) } as const;
const HW_TITLE = { A: "호흡 — 4초 들숨, 8초 날숨", B: "‘봄날’ 1절 가사 발음" } as const;
const SUB = { A1: id(301), B1a: id(302), B1b: id(303) } as const;
const REFUND = id(401);

interface WorldOptions {
  /** 내 users·trainer_profiles 상태 */
  role?: "trainer" | "student";
  approval?: "approved" | "suspended" | "pending" | "rejected";
  /** 할 일·오늘 레슨이 모두 없는 트레이너(빈 화면) */
  empty?: boolean;
  /** 환불 요청·일정 대기를 뺀다(섹션 숨김 확인) */
  noRefundNoWaiting?: boolean;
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
  const role = o.role ?? "trainer";
  const users: Row[] = [
    user(ME, role, "한소리닉"),
    ...Object.entries(NICK).map(([uid, n]) => user(uid, "student", n)),
  ];
  if (role === "student") {
    // 학생 분기(#63)가 그대로인지: 수강 관계 없는 학생 → S-05
    return {
      users,
      trainer_profiles: [],
      enrollments: [],
      tickets: [],
      lesson_sessions: [],
      session_attendees: [],
      homeworks: [],
      homework_targets: [],
      homework_videos: [],
      submissions: [],
      feedback_comments: [],
      notifications: [],
      lesson_products: [],
      trainer_genres: [],
      genres: [],
      regions: [],
      reviews: [],
      review_replies: [],
      trainer_profile_videos: [],
      videos: [],
      payments: [],
      group_classes: [],
      fixed_schedules: [],
      refund_requests: [],
    };
  }
  const profile: Row = {
    user_id: ME,
    display_name: ME_NAME,
    bio: null,
    career: null,
    lesson_place: null,
    region_id: null,
    link_slug: "qa71-me",
    approval_status: o.approval ?? "approved",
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
    group: boolean,
    status: string,
    remaining: number,
  ): Row => ({
    id: tid,
    enrollment_id: eid,
    product_id: group ? P.GROUP8 : P.PRIVATE8,
    payment_id: null,
    lesson_type: group ? "group" : "private",
    ticket_type: "regular",
    total_sessions: 8,
    remaining_sessions: remaining,
    price_paid: group ? 320_000 : 440_000,
    fee_rate: 0.08,
    valid_until: "2027-10-05",
    group_class_id: group ? GC : null,
    status,
    end_reason: null,
    created_at: kst("2026-10-05T10:00:00"),
  });
  const withWaiting = !o.empty && !o.noRefundNoWaiting;
  const enrollments = [
    enrollment(E.S1, S.S1),
    enrollment(E.G1, S.G1),
    enrollment(E.G2, S.G2),
    enrollment(E.G3, S.G3),
    ...(withWaiting ? [enrollment(E.W1, S.W1)] : []),
  ];
  const tickets = [
    ticket(TK.S1, E.S1, false, "active", 5),
    ticket(TK.G1, E.G1, true, "active", 6),
    ticket(TK.G2, E.G2, true, "active", 6),
    ticket(TK.G3, E.G3, true, "active", 6),
    ...(withWaiting ? [ticket(TK.W1, E.W1, false, "waiting_schedule", 8)] : []),
  ];
  const session = (
    sid: string,
    start: string,
    minutes: number,
    group: boolean,
    status = "scheduled",
  ): Row => ({
    id: sid,
    trainer_id: ME,
    group_class_id: group ? GC : null,
    fixed_schedule_id: null,
    kind: "regular",
    mode: "offline",
    starts_at: kst(start),
    ends_at: new RealDate(new RealDate(kst(start)).getTime() + minutes * 60_000).toISOString(),
    status,
    created_at: kst("2026-10-05T10:00:00"),
  });
  let seq = 600;
  const att = (
    sid: string,
    student: string,
    attendance: string,
    canceledBy: string | null = null,
  ): Row => ({
    id: id(seq++),
    session_id: sid,
    ticket_id:
      student === S.S1 ? TK.S1 : student === S.G1 ? TK.G1 : student === S.G2 ? TK.G2 : TK.G3,
    student_id: student,
    attendance,
    canceled_by: canceledBy,
    deducted: attendance === "present" || attendance === "absent",
    session_amount: null,
    checked_at: attendance === "none" ? null : kst("2026-11-21T21:00:00"),
    created_at: kst("2026-10-05T10:00:00"),
  });
  const allSessions = [
    session(SS.TODAY_DONE, "2026-11-23T10:00:00", 50, false),
    session(SS.TODAY_GROUP, "2026-11-23T19:00:00", 60, true),
    session(SS.PAST_UNCHECKED, "2026-11-20T20:00:00", 50, false),
    session(SS.PAST_CHECKED, "2026-11-16T18:00:00", 50, false),
    session(SS.PAST_GROUP, "2026-11-21T19:00:00", 60, true),
    session(SS.CANCELED, "2026-11-25T19:00:00", 50, false, "canceled"),
    session(SS.NEXT_S1, "2026-11-26T19:00:00", 50, false),
    session(SS.NEXT_GROUP, "2026-11-30T19:00:00", 60, true),
  ];
  const allAttendees = [
    att(SS.TODAY_DONE, S.S1, "none"),
    att(SS.TODAY_GROUP, S.G1, "none"),
    att(SS.TODAY_GROUP, S.G2, "none"),
    att(SS.TODAY_GROUP, S.G3, "pre_canceled", "student"),
    att(SS.PAST_UNCHECKED, S.S1, "none"),
    att(SS.PAST_CHECKED, S.S1, "present"),
    att(SS.PAST_GROUP, S.G1, "present"),
    att(SS.PAST_GROUP, S.G2, "present"),
    att(SS.PAST_GROUP, S.G3, "absent"),
    att(SS.CANCELED, S.S1, "pre_canceled", "trainer"),
    att(SS.NEXT_S1, S.S1, "none"),
    att(SS.NEXT_GROUP, S.G1, "none"),
    att(SS.NEXT_GROUP, S.G2, "none"),
    att(SS.NEXT_GROUP, S.G3, "none"),
  ];
  // 빈 화면: 오늘 회차·미체크 회차가 없다(지난 체크된 회차와 다가오는 회차만)
  const emptyKeep = new Set<string>([SS.PAST_CHECKED, SS.PAST_GROUP, SS.NEXT_S1, SS.NEXT_GROUP]);
  const sessions = o.empty ? allSessions.filter((x) => emptyKeep.has(x.id as string)) : allSessions;
  const attendees = allAttendees.filter((a) => sessions.some((x) => x.id === a.session_id));

  const homework = (hid: string, sid: string, title: string, body: string, due: string): Row => ({
    id: hid,
    session_id: sid,
    trainer_id: ME,
    description: `${title}\n${body}`,
    due_at: kst(due),
    created_at: kst("2026-11-16T19:00:00"),
  });
  const homeworks = [
    homework(
      HW.A,
      SS.PAST_CHECKED,
      HW_TITLE.A,
      "하루 10분씩 연습하고 1분만 찍어 올려 주세요.",
      "2026-11-20T23:59:00",
    ),
    homework(
      HW.B,
      SS.PAST_GROUP,
      HW_TITLE.B,
      "1절 가사를 또박또박 읽고 불러 보세요.",
      "2026-11-23T23:59:00",
    ),
  ];
  const targets: Row[] = [
    { id: id(seq++), homework_id: HW.A, student_id: S.S1, created_at: kst("2026-11-16T19:00:00") },
    { id: id(seq++), homework_id: HW.B, student_id: S.G1, created_at: kst("2026-11-21T20:00:00") },
    { id: id(seq++), homework_id: HW.B, student_id: S.G2, created_at: kst("2026-11-21T20:00:00") },
  ];
  const video = (vid: number, owner: string, ticketId: string): Row => ({
    id: id(vid),
    owner_id: owner,
    purpose: "practice",
    storage_key: `qa71-dummy-${vid}`,
    duration_sec: 90,
    upload_status: "ready",
    visibility: "private",
    hidden_in_library: false,
    ticket_id: ticketId,
    purge_after: null,
    purge_notified_at: null,
    created_at: kst("2026-11-19T21:00:00"),
  });
  const videos = [video(501, S.S1, TK.S1), video(502, S.G1, TK.G1), video(503, S.G1, TK.G1)];
  const submissions: Row[] = o.empty
    ? []
    : [
        {
          id: SUB.A1,
          homework_id: HW.A,
          student_id: S.S1,
          video_id: id(501),
          question: null,
          submitted_at: kst("2026-11-19T21:12:00"),
          created_at: kst("2026-11-19T21:12:00"),
        },
        {
          id: SUB.B1a,
          homework_id: HW.B,
          student_id: S.G1,
          video_id: id(502),
          question: null,
          submitted_at: kst("2026-11-21T22:00:00"),
          created_at: kst("2026-11-21T22:00:00"),
        },
        {
          id: SUB.B1b,
          homework_id: HW.B,
          student_id: S.G1,
          video_id: id(503),
          question: "고음이 흔들려요",
          submitted_at: kst("2026-11-22T21:00:00"),
          created_at: kst("2026-11-22T21:00:00"),
        },
      ];
  const fb = (sub: string, body: string): Row => ({
    id: id(seq++),
    submission_id: sub,
    author_id: ME,
    body,
    at_sec: null,
    created_at: kst("2026-11-22T22:00:00"),
  });
  // G1의 두 제출은 모두 피드백이 있다 → 새 숙제 제출은 S1의 SUB.A1 하나
  const feedback = o.empty ? [] : [fb(SUB.B1a, "좋아요"), fb(SUB.B1b, "고음은 이렇게")];
  const refunds: Row[] =
    o.empty || o.noRefundNoWaiting
      ? []
      : [
          {
            id: REFUND,
            ticket_id: TK.S1,
            reason: null,
            status: "requested",
            created_at: kst("2026-11-21T10:00:00"),
          },
        ];

  return {
    users,
    trainer_profiles: [profile],
    trainer_genres: [],
    genres: [],
    regions: [],
    lesson_products: products,
    group_classes: groupClasses,
    fixed_schedules: [],
    enrollments,
    tickets,
    payments: [],
    lesson_sessions: sessions,
    session_attendees: attendees,
    homeworks,
    homework_targets: targets,
    homework_videos: [],
    submissions: o.empty ? [] : submissions,
    feedback_comments: feedback,
    videos,
    notifications: [],
    reviews: [],
    review_replies: [],
    trainer_profile_videos: [],
    refund_requests: refunds,
  };
}

/**
 * 같은 표에서 학생(studentId)에게 RLS가 보여 주는 행만 남긴다(C12: 트레이너가 등록한 뒤 학생으로 다시 불러오기).
 * 숙제·대상은 그 학생이 대상인 것만, 회차·참여 행은 그 학생의 것만, 수강권·수강 관계도 그 학생 것만.
 */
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
    users: (t.users ?? []).map((u) => (u.id === studentId ? { ...u } : u)),
    homeworks: (t.homeworks ?? []).filter((h) => hwIds.has(h.id)),
    homework_targets: targets,
    session_attendees: attendees,
    lesson_sessions: (t.lesson_sessions ?? []).filter((x) => sessionIds.has(x.id)),
    enrollments,
    tickets: (t.tickets ?? []).filter((x) => enrollmentIds.has(x.enrollment_id)),
    submissions,
    feedback_comments: (t.feedback_comments ?? []).filter((f) => subIds.has(f.submission_id)),
    videos: (t.videos ?? []).filter((v) => v.owner_id === studentId),
    refund_requests: [],
    notifications: [],
  };
}

// ---------------------------------------------------------------------------
// 테스트 대역 (#63과 같은 구조)
// ---------------------------------------------------------------------------

const TEST_SUPABASE_URL = "https://qa71testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa71_test_key";
const EXPO_GO_REDIRECT = "exp://127.0.0.1:8081/--/auth/callback";

type AuthListener = (event: string, session: unknown) => void;
type StorageAdapter = {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
  removeItem: (key: string) => Promise<void> | void;
};
type ClientOptions = { auth?: { storage?: StorageAdapter; storageKey?: string } };
type Deferred<T = void> = { promise: Promise<T>; resolve: (v: T) => void };
function deferred<T = void>(): Deferred<T> {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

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
    secureStore: {} as Record<string, string>,
    asyncStore: {} as Record<string, string>,
    memoryStore: {} as Record<string, string>,
    listeners: new Set<AuthListener>(),
  };
}
type Doubles = ReturnType<typeof createDoubles>;
const DOUBLES_KEY = "__qa71_doubles__";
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
          access_token: "qa71-access-token",
          refresh_token: "qa71-refresh-token",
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
                  id: "qa71",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa71testref.supabase.co/auth/v1/authorize?provider=kakao",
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
          error: { message: "QA 대역: #71은 rpc를 쓰지 않는다", code: "PGRST202" },
        }),
      };
    },
  };
}
function mockWebBrowserModule() {
  return {
    openAuthSessionAsync: async (_url: string, redirect?: string | null) => ({
      type: "success",
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa71-auth-code`,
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
type App = { lib: TestingLibrary; rn: ReactNative; screen: TestingLibrary["screen"] };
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
const sharedRN = sharedLibs.get("react-native") as ReactNative;
let current: App | null = null;
let alertSpies: jest.SpyInstance[] = [];

async function startApp() {
  await stopApp();
  jest.resetModules();
  for (const [name, mod] of sharedLibs) jest.doMock(name, () => mod);
  await routerTesting.renderRouter("./app", { initialUrl: "/" });
  // react-native의 Alert는 게터라 앱을 켠 뒤의 인스턴스에 스파이를 건다(#63)
  alertSpies.push(jest.spyOn(sharedRN.Alert, "alert").mockImplementation(() => undefined));
  current = { lib: routerTesting, rn: sharedRN, screen: routerTesting.screen };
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
/** 가짜 타이머 시간을 흘려보낸다(#63) */
async function sleep(app: App, ms: number) {
  await app.lib.act(async () => {
    jest.advanceTimersByTime(ms);
  });
  await flush(app);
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
function between(app: App, start: string, end: string | null): string {
  const text = allText(app);
  const s = text.indexOf(start);
  if (s < 0) throw new Error(`"${start}"가 화면에 없다`);
  const e = end ? text.indexOf(end, s + start.length) : -1;
  return text.slice(s + start.length, e >= 0 ? e : undefined);
}
function expectOrder(app: App, texts: (string | RegExp)[]) {
  const text = allText(app);
  let last = -1;
  for (const t of texts) {
    const idx =
      typeof t === "string" ? text.indexOf(t, last + 1) : text.slice(last + 1).search(t) + last + 1;
    if (idx <= last) throw new Error(`"${String(t)}"가 화면에 없거나 순서가 다르다`);
    last = idx;
  }
}
/** 학생 닉네임부터 다음 학생 닉네임(또는 화면 끝)까지의 글자 — 학생 줄 하나 */
function rowOf(app: App, name: string): string {
  const text = allText(app);
  const start = text.indexOf(name);
  if (start < 0) throw new Error(`"${name}"가 화면에 없다`);
  const after = start + name.length;
  const ends = Object.values(NICK)
    .filter((n) => n !== name)
    .map((n) => text.indexOf(n, after))
    .filter((i) => i >= 0);
  return text.slice(after, ends.length ? Math.min(...ends) : undefined);
}
/** 트리 순서에서 date 글자 다음에 처음 나오는 time 글자 요소 */
function timeAfter(app: App, date: RegExp, time: RegExp): Node {
  const nodes = allNodes(app).filter((n) => n.children.some((c) => typeof c === "string"));
  const own = (n: Node) => n.children.filter((c): c is string => typeof c === "string").join("");
  const start = nodes.findIndex((n) => date.test(own(n)));
  if (start < 0) throw new Error(`${String(date)}가 화면에 없다`);
  const hit = nodes.slice(start).find((n) => time.test(own(n)));
  if (!hit) throw new Error(`${String(date)} 다음에 ${String(time)}가 없다`);
  return hit;
}
/** 섹션 제목처럼 그 글자 하나만 든 요소가 있는가(설명 문장 속 낱말은 세지 않는다) */
const hasHeading = (app: App, title: string) =>
  app.screen.queryAllByText(title, { exact: true }).length > 0;
const LOADING_LABEL = "불러오는 중";
const loadingShown = (app: App) => app.screen.queryAllByLabelText(LOADING_LABEL).length > 0;
function tab(app: App, label: string) {
  return app.screen.getByRole("tab", { name: label });
}
function tabSelected(app: App, label: string): boolean {
  const node = tab(app, label) as unknown as Node;
  return Boolean((node.props.accessibilityState as { selected?: boolean } | undefined)?.selected);
}
function preparingCount(app: App): number {
  const fromAlert = alertSpies
    .flatMap((spy) => spy.mock.calls)
    .filter((c) =>
      c.slice(0, 2).some((v: unknown) => typeof v === "string" && v.includes("준비 중")),
    ).length;
  return fromAlert + app.screen.queryAllByText(/준비 중이에요/).length;
}
async function expectPreparing(app: App, node: unknown, stillVisible: string | RegExp) {
  const before = preparingCount(app);
  const writes = d().writes.length;
  await press(app, node);
  await app.lib.waitFor(() => expect(preparingCount(app)).toBeGreaterThan(before));
  expect(app.screen.queryAllByText(stillVisible).length).toBeGreaterThan(0);
  expect(d().writes.slice(writes)).toEqual([]);
}
/** app/ 아래 동적 라우트 파일 중 경로에 keywords가 모두 든 것 하나로 주소를 만든다 */
function routeFor(keywords: RegExp[], idValue: string): string {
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
    .filter((p) => keywords.every((k) => k.test(p)) && (p.match(/\[[^\]]+\]/g) ?? []).length === 1)
    .filter((p) => /\[[^\]]+\](\/index)?\.tsx?$/.test(p));
  if (candidates.length !== 1) {
    throw new Error(
      `${keywords.join(" + ")} 동적 라우트 파일이 정확히 1개여야 한다: ${candidates.join(", ") || "없음"}`,
    );
  }
  const path = (candidates[0] as string)
    .replace(/\.tsx?$/, "")
    .split("/")
    .filter((seg) => !/^\(.*\)$/.test(seg) && seg !== "index")
    .map((seg) => (/^\[[^\]]+\]$/.test(seg) ? idValue : seg))
    .join("/");
  return `/${path}`;
}
const sessionRoute = (sid: string) => routeFor([/session/i], sid);
const statusRoute = (hid: string) => routeFor([/trainer/i, /homework/i], hid);
async function openRoute(app: App, url: string) {
  await app.lib.act(async () => {
    app.lib.testRouter.push(url as never);
  });
  await flush(app);
}
/** 선택 상태: 그 글자 요소나 조상의 accessibilityState.checked/selected */
function isChecked(app: App, text: string): boolean {
  const node = app.screen.getAllByText(text)[0] as unknown as Node;
  for (let n: Node | null = node; n; n = n.parent) {
    const st = n.props.accessibilityState as { checked?: unknown; selected?: unknown } | undefined;
    if (st && (st.checked !== undefined || st.selected !== undefined))
      return st.checked === true || st.selected === true;
  }
  throw new Error(`"${text}" 줄에 선택 상태(accessibilityState.checked/selected)가 없다`);
}
function submitButton(app: App) {
  return app.screen.getByRole("button", { name: "등록" });
}
function isDisabled(node: unknown): boolean {
  const st = (node as Node).props.accessibilityState as
    { disabled?: boolean; busy?: boolean } | undefined;
  return Boolean(st?.disabled || st?.busy);
}
function textInputs(app: App): Node[] {
  return allNodes(app).filter((n) => n.type === "TextInput");
}

// 화면 문구(T-06 아트보드)
const KAKAO_LABEL = "카카오로 시작하기";
const RETRY = "다시 시도";
const TRAINER_TABS = ["홈", "학생", "일정", "채팅", "내 정보"];
const T06 = {
  today: "오늘의 레슨",
  attendance: "출결 체크가 필요한 회차",
  waiting: "일정 입력이 필요한 학생",
  submissions: "새 숙제 제출",
  refunds: "환불 요청",
  emptyToday: "오늘은 레슨이 없어요.",
  emptyAll: "확인할 일이 모두 끝났어요",
  error: "홈을 불러오지 못했어요",
  sectionError: "이 부분을 불러오지 못했어요",
};
const SECTION_ORDER = [T06.today, T06.attendance, T06.waiting, T06.submissions, T06.refunds];

async function login(world: WorldOptions = {}, userId = ME) {
  d().tables = buildTrainerWorld(world);
  d().userId = userId;
  // 한 테스트에서 앱을 두 번 켤 때 앞의 로그인 세션이 기기 저장소에 남아 있으면 C-02를 건너뛴다. 새로 로그인한다
  d().memoryStore = {};
  d().asyncStore = {};
  d().secureStore = {};
  const app = await startApp();
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
  return app;
}
/** 트레이너로 로그인해 T-06이 다 그려질 때까지 */
async function loginToTrainerHome(world: WorldOptions = {}) {
  const app = await login(world);
  await app.screen.findByText(new RegExp(`${ME_NAME}`), {}, { timeout: 3000 });
  await app.screen.findByText(T06.today, {}, { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  return app;
}
async function openSession(sid: string, world: WorldOptions = {}) {
  const app = await loginToTrainerHome(world);
  await openRoute(app, sessionRoute(sid));
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  return app;
}
async function openRegister(sid: string) {
  const app = await openSession(sid);
  await press(app, await app.screen.findByText("숙제 등록"));
  await app.lib.waitFor(() => expect(textInputs(app).length).toBeGreaterThan(0), { timeout: 3000 });
  return app;
}
const isRead = (t: string) => t === "users" || t === "trainer_profiles" || t === "enrollments";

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
  await stopApp();
  jest.useRealTimers();
  restoreClock();
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  jest.restoreAllMocks();
});

// ===========================================================================
// C1 로그인 분기
// ===========================================================================

describe("#71 C1 로그인 분기 — AUTH-02 (팀장 결정 3)", () => {
  it.each(["approved", "suspended"] as const)(
    "AUTH-02 트레이너 %s → 트레이너 탭(홈·학생·일정·채팅·내 정보)과 T-06",
    async (approval) => {
      const app = await loginToTrainerHome({ approval });
      for (const label of TRAINER_TABS) expect(tab(app, label)).toBeOnTheScreen();
      expect(tabSelected(app, "홈")).toBe(true);
      expect(app.screen.queryByRole("tab", { name: "찾기" })).toBeNull();
    },
  );
  // #79 B3·C4: 승인 전·거절 트레이너는 '준비 중' 자리 표시 대신 T-02(승인 대기 홈·거절 상태)로 간다(#79 QA가 고침)
  it.each([
    ["pending", /운영자 확인 중/],
    ["rejected", /가입 신청이 승인되지 않았어요/],
  ] as const)("AUTH-02 AUTH-05 트레이너 %s → T-02(탭 없음, T-06 아님)", async (approval, text) => {
    const app = await login({ approval });
    expect((await app.screen.findAllByText(text, {}, { timeout: 3000 })).length).toBeGreaterThan(0);
    expect(app.screen.queryAllByRole("tab")).toHaveLength(0);
    expect(app.screen.queryByText(T06.today)).toBeNull();
  });
  it("AUTH-02 학생 분기(#63)는 그대로: 수강 관계 없는 학생 → S-05와 학생 탭", async () => {
    const app = await login({ role: "student" });
    expect(
      await app.screen.findByText("아직 수강 중인 트레이너가 없어요.", {}, { timeout: 3000 }),
    ).toBeOnTheScreen();
    expect(tab(app, "찾기")).toBeOnTheScreen();
  });
});

// ===========================================================================
// T-06 홈 C2~C4
// ===========================================================================

describe("#71 T-06 홈 — SCH-09, ATT-03, PAY-05, PAY-10, HW-11", () => {
  it("C2 SCH-09 인사말·오늘 날짜(KST), 오늘의 레슨은 오늘(서울) 회차를 가까운 순으로", async () => {
    const app = await loginToTrainerHome();
    const text = allText(app);
    expect(text).toMatch(/한소리/);
    expect(text).toMatch(/11월 23일 \(월\)/);
    const today = between(app, T06.today, T06.attendance);
    expect(today).toMatch(/오전 10:00/);
    expect(today).toMatch(/오후 7:00/);
    expect(today.search(/오전 10:00/)).toBeLessThan(today.search(/오후 7:00/));
    expect(today).toContain(GC_NAME);
    expect(today).toContain("민트초코");
    // 다른 날 회차(11/20 오후 8:00 등)는 오늘의 레슨에 없다
    expect(today).not.toMatch(/오후 8:00/);
  });

  it("C2 ATT-03 PAY-05 PAY-10 HW-11 섹션과 건수: 출결 체크 필요 2, 일정 입력 필요 1, 새 숙제 제출 1, 환불 요청 1 (화면 순서대로)", async () => {
    const app = await loginToTrainerHome();
    expectOrder(app, SECTION_ORDER);
    // 짝: 섹션 제목은 제목 하나만 든 요소다(C3·C2 숨김 판정이 헛돌지 않음을 보인다)
    expect(SECTION_ORDER.filter((t) => !hasHeading(app, t))).toEqual([]);
    const countOf = (title: string, next: string | null) =>
      between(app, title, next)
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)[0];
    expect(countOf(T06.attendance, T06.waiting)).toBe("2");
    expect(countOf(T06.waiting, T06.submissions)).toBe("1");
    expect(countOf(T06.submissions, T06.refunds)).toBe("1");
    expect(countOf(T06.refunds, null)).toBe("1");
    const attendance = between(app, T06.attendance, T06.waiting);
    expect(attendance).toMatch(/11월 20일 \(금\)/);
    expect(attendance).toContain("미체크");
    expect(attendance).not.toMatch(/11월 21일/); // 체크된 지난 그룹 회차
    expect(between(app, T06.waiting, T06.submissions)).toContain("가을하늘");
    const subs = between(app, T06.submissions, T06.refunds);
    expect(subs).toContain(HW_TITLE.A);
    expect(subs).toContain("민트초코");
    expect(subs).not.toContain(HW_TITLE.B); // 새벽감성의 제출은 모두 피드백이 있다
    expect(between(app, T06.refunds, null)).toContain("민트초코");
  });

  it("C2 항목이 없는 섹션(일정 입력 필요·환불 요청)은 숨기고 오늘의 레슨은 항상 보인다", async () => {
    const app = await loginToTrainerHome({ noRefundNoWaiting: true });
    const text = allText(app);
    expect(text).toContain(T06.today);
    expect(text).toContain(T06.attendance);
    expect(hasHeading(app, T06.waiting)).toBe(false);
    expect(hasHeading(app, T06.refunds)).toBe(false);
    expect(text).not.toContain("가을하늘");
  });

  it("C3 할 일이 모두 없으면 빈 화면 카드('확인할 일이 모두 끝났어요'), 오늘의 레슨은 '오늘은 레슨이 없어요.'", async () => {
    const app = await login({ empty: true });
    expect(await app.screen.findByText(T06.emptyAll, {}, { timeout: 3000 })).toBeOnTheScreen();
    const text = allText(app);
    expect(text).toContain(T06.today);
    expect(text).toContain(T06.emptyToday);
    // 할 일 섹션(제목·줄)이 하나도 없다. 빈 카드 설명 문장에 섹션 이름이 들어가는 것은 괜찮다(아트보드 문구)
    expect(
      [T06.attendance, T06.waiting, T06.submissions, T06.refunds].filter((t) => hasHeading(app, t)),
    ).toEqual([]);
    expect(app.screen.queryAllByText("출결 체크", { exact: true })).toHaveLength(0);
    expect(app.screen.queryAllByText("일정 입력", { exact: true })).toHaveLength(0);
  });

  it("C3 로딩: 300ms 넘게 걸리면 스켈레톤('불러오는 중')", async () => {
    const gate = deferred();
    d().hold = { match: (t) => !isRead(t), gate };
    const app = await login();
    await sleep(app, 500);
    expect(loadingShown(app)).toBe(true);
    await app.lib.act(async () => gate.resolve());
    expect(await app.screen.findByText(T06.attendance)).toBeOnTheScreen();
  });

  it("C3 오류: '홈을 불러오지 못했어요' + [다시 시도], 당겨서 새로고침도 다시 불러온다", async () => {
    d().failing = (t) => !isRead(t);
    const app = await login();
    expect(await app.screen.findByText(T06.error, {}, { timeout: 3000 })).toBeOnTheScreen();
    expect(app.screen.getByRole("button", { name: RETRY })).toBeOnTheScreen();
    expect(allText(app)).not.toContain("Network request failed");
    d().failing = null;
    const refreshable = allNodes(app).find(
      (n) =>
        (n.props.refreshControl as { props?: { onRefresh?: unknown } } | undefined)?.props
          ?.onRefresh,
    );
    if (!refreshable) throw new Error("당겨서 새로고침(refreshControl)이 없다");
    const onRefresh = (refreshable.props.refreshControl as { props: { onRefresh: () => unknown } })
      .props.onRefresh;
    await app.lib.act(async () => {
      await onRefresh();
    });
    expect(await app.screen.findByText(T06.attendance)).toBeOnTheScreen();
  });

  it("C3 일부 섹션만 실패하면 그 섹션 자리에 한 줄 오류, 다른 섹션은 보인다(환불 요청 실패)", async () => {
    d().failing = (t) => t === "refund_requests";
    const app = await login();
    expect(
      await app.screen.findByText(new RegExp(T06.sectionError), {}, { timeout: 3000 }),
    ).toBeOnTheScreen();
    const text = allText(app);
    expect(text).toContain(T06.attendance);
    expect(text).not.toContain(T06.error);
  });

  it("C4 SCH-09 오늘의 레슨 줄을 누르면 T-12(그 회차의 학생들)", async () => {
    const app = await loginToTrainerHome();
    const row = app.screen.getAllByText(/오후 7:00/)[0];
    await press(app, row);
    await app.lib.waitFor(() => {
      const text = allText(app);
      expect(text).toContain("새벽감성");
      expect(text).toContain("봄바람");
      expect(text).toContain("여름밤");
      expect(text).not.toContain(T06.attendance);
    });
  });

  // [출결 체크]는 #73에서 T-13으로 잇는다(73-app.test.tsx C1). 여기서는 나머지 자리만 본다.
  // [일정 입력]은 #82에서 T-09로 잇는다(82-app.test.tsx 완료 조건 17).
  // 새 숙제 제출 줄은 #83에서 T-18로 잇는다(83-app.test.tsx 완료 조건 17).
  it("C4 환불 요청 줄은 '준비 중'만, 화면이 바뀌지 않고 쓰지 않는다", async () => {
    const app = await loginToTrainerHome();
    const refundRows = app.screen.getAllByText(/민트초코/);
    await expectPreparing(app, refundRows[refundRows.length - 1], T06.attendance);
    expect(d().writes).toEqual([]);
  });
});

// ===========================================================================
// T-11 일정 C5
// ===========================================================================

describe("#71 T-11 일정 — SCH-09 (팀장 결정 4)", () => {
  it("C5 SCH-09 자기 회차를 모두 보여 주고, 다가오는 회차는 날짜순, 1:1·그룹 반 이름, 취소 회차 배지", async () => {
    const app = await loginToTrainerHome();
    await press(app, tab(app, "일정"));
    await app.screen.findAllByText(/11월 30일 \(월\)/, {}, { timeout: 3000 });
    const text = allText(app);
    for (const day of [
      /11월 16일 \(월\)/,
      /11월 20일 \(금\)/,
      /11월 21일 \(토\)/,
      /11월 25일 \(수\)/,
      /11월 26일 \(목\)/,
      /11월 30일 \(월\)/,
    ]) {
      expect(text).toMatch(day);
    }
    expect(text).toContain(GC_NAME);
    expect(text).toMatch(/1:1/);
    expectOrder(app, [/11월 25일 \(수\)/, /11월 26일 \(목\)/, /11월 30일 \(월\)/]);
    // 취소 회차(11/25) 줄에 '취소' 배지
    const canceledLine = between(app, "11월 25일 (수)", "11월 26일 (목)");
    expect(canceledLine).toMatch(/취소/);
  });

  it("C5 회차를 누르면 T-12", async () => {
    const app = await loginToTrainerHome();
    await press(app, tab(app, "일정"));
    // 날짜 머리 아래에 회차를 묶어도(디자인 T-11), 줄 안에 날짜를 써도 되게 그 날짜 다음의 회차 시각 줄을 누른다
    await app.screen.findAllByText(/11월 21일 \(토\)/, {}, { timeout: 3000 });
    await press(app, timeAfter(app, /11월 21일 \(토\)/, /오후 7:00/));
    await app.lib.waitFor(() => {
      const text = allText(app);
      expect(text).toContain("결석");
      expect(text).toContain(HW_TITLE.B);
    });
  });

  // #181부터 '주간 캘린더'는 '준비 중'이 아니라 주간 캘린더를 연다. 캘린더 판정은 181-app.test.tsx.
  it("C5 '주간 캘린더' 전환은 '준비 중' 안내를 띄우지 않고 데이터를 쓰지 않는다(#181)", async () => {
    const app = await loginToTrainerHome();
    await press(app, tab(app, "일정"));
    await app.screen.findAllByText(/11월 30일 \(월\)/, {}, { timeout: 3000 });
    const before = preparingCount(app);
    const writes = d().writes.length;
    await press(app, app.screen.getAllByText(/캘린더/)[0]);
    await flush(app);
    expect(preparingCount(app)).toBe(before);
    expect(d().writes.slice(writes)).toEqual([]);
  });

  it("C5 빈 화면(회차 없음)·로딩·오류", async () => {
    // 빈 화면: 회차가 하나도 없는 트레이너
    d().tables = buildTrainerWorld();
    const app = await loginToTrainerHome();
    d().tables.lesson_sessions = [];
    d().tables.session_attendees = [];
    await press(app, tab(app, "일정"));
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/없어요/), { timeout: 3000 });
    for (const day of [/11월 16일/, /11월 21일/, /11월 26일/, /11월 30일/])
      expect(allText(app)).not.toMatch(day);
    // 오류 → 다시 시도
    d().tables = buildTrainerWorld();
    const app2 = await loginToTrainerHome();
    d().failing = (t) => t === "lesson_sessions";
    await press(app2, tab(app2, "일정"));
    expect(
      await app2.screen.findByRole("button", { name: RETRY }, { timeout: 3000 }),
    ).toBeOnTheScreen();
    // 로딩
    const gate = deferred();
    d().failing = null;
    d().hold = { match: (t) => t === "lesson_sessions", gate };
    await press(app2, app2.screen.getByRole("button", { name: RETRY }));
    await sleep(app2, 500);
    expect(loadingShown(app2)).toBe(true);
    await app2.lib.act(async () => gate.resolve());
    expect((await app2.screen.findAllByText(/11월 30일 \(월\)/))[0]).toBeOnTheScreen();
  });
});

// ===========================================================================
// T-12 회차 상세 C6·C7
// ===========================================================================

describe("#71 T-12 회차 상세 — SCH-09, ATT-03, ATT-05, HW-01", () => {
  it("C6 ATT-05 일시·그룹·학생마다 출결 배지(출석·결석), 이 회차 숙제, [숙제 등록]", async () => {
    const app = await openSession(SS.PAST_GROUP);
    const text = allText(app);
    expect(text).toMatch(/11월 21일 \(토\)/);
    expect(text).toMatch(/오후 7:00/);
    expect(text).toMatch(/그룹/);
    expect(rowOf(app, "새벽감성")).toContain("출석");
    expect(rowOf(app, "봄바람")).toContain("출석");
    expect(rowOf(app, "여름밤")).toContain("결석");
    expect(text).toContain(HW_TITLE.B);
    expect(app.screen.getAllByText("숙제 등록").length).toBeGreaterThan(0);
  });

  it("C6 ATT-03 끝난 1:1 회차의 미체크 배지, 사전 취소 배지", async () => {
    const done = await openSession(SS.TODAY_DONE);
    expect(allText(done)).toContain("미체크");
    expect(allText(done)).toContain("민트초코");
    await stopApp();
    const group = await openSession(SS.TODAY_GROUP);
    expect(rowOf(group, "여름밤")).toContain("사전 취소");
    expect(rowOf(group, "새벽감성")).not.toContain("사전 취소");
  });

  it("C6 HW-01 취소된 회차에서는 [숙제 등록]이 보이지 않는다", async () => {
    const app = await openSession(SS.CANCELED);
    expect(allText(app)).toMatch(/11월 25일 \(수\)/);
    expect(app.screen.queryAllByText("숙제 등록")).toHaveLength(0);
  });

  it("C6 숙제 목록 줄을 누르면 T-17, [숙제 등록]은 T-15", async () => {
    const app = await openSession(SS.PAST_GROUP);
    await press(app, app.screen.getAllByText(HW_TITLE.B)[0]);
    await app.lib.waitFor(() => {
      const text = allText(app);
      expect(text).toContain("제출됨");
      expect(text).toContain("미제출");
    });
    await app.lib.act(async () => app.lib.testRouter.back());
    await flush(app);
    await press(app, (await app.screen.findAllByText("숙제 등록"))[0]);
    await app.lib.waitFor(() => expect(textInputs(app).length).toBeGreaterThan(0));
  });

  // [출결 체크]는 #73에서 T-13으로 잇는다(73-app.test.tsx C1). 여기서는 나머지 자리만 본다.
  // 일정 변경·회차 취소는 #178에서 동작한다(178-app.test.tsx). 이미 시작한 회차에는 두 버튼이 없다(#178 완료 조건 1).
  it("C7 SCH-03 시작한 회차(오늘 10:00)에는 일정 변경·회차 취소가 없고 '준비 중'도 아니다(#178)", async () => {
    const app = await openSession(SS.TODAY_DONE);
    await app.lib.waitFor(() => expect(allText(app)).toContain("민트초코"), { timeout: 3000 });
    expect(app.screen.queryAllByText(/일정 변경/)).toHaveLength(0);
    expect(app.screen.queryAllByText(/회차 취소/)).toHaveLength(0);
  });

  it("C7 권한 없음: 다른 트레이너 회차 id(RLS로 0행)로 열면 '볼 수 없' 상태, [숙제 등록] 없음", async () => {
    const app = await openSession(MISSING);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/볼 수 없/), { timeout: 3000 });
    expect(app.screen.queryAllByText("숙제 등록")).toHaveLength(0);
  });

  it("C7 로딩·오류(+ 다시 시도)", async () => {
    const app = await loginToTrainerHome();
    d().failing = (t) => t === "lesson_sessions";
    await openRoute(app, sessionRoute(SS.PAST_GROUP));
    expect(
      await app.screen.findByRole("button", { name: RETRY }, { timeout: 3000 }),
    ).toBeOnTheScreen();
    const gate = deferred();
    d().failing = null;
    d().hold = { match: (t) => t === "lesson_sessions", gate };
    await press(app, app.screen.getByRole("button", { name: RETRY }));
    await sleep(app, 500);
    expect(loadingShown(app)).toBe(true);
    await app.lib.act(async () => gate.resolve());
    expect((await app.screen.findAllByText(HW_TITLE.B))[0]).toBeOnTheScreen();
  });
});

// ===========================================================================
// T-15 숙제 등록 C8~C10
// ===========================================================================

const hwWrites = () => d().writes.filter((w) => w.table === "homeworks" && w.op === "insert");
const targetWrites = () =>
  d().writes.filter((w) => w.table === "homework_targets" && w.op === "insert");
const targetIds = () =>
  targetWrites()
    .flatMap(
      (w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as { student_id: string }[],
    )
    .map((p) => p.student_id);

async function typeDescription(app: App, value: string) {
  const input = textInputs(app)[0];
  if (!input) throw new Error("설명 TextInput이 없다");
  await app.lib.fireEvent.changeText(input as never, value);
  await flush(app);
}

describe("#71 T-15 숙제 등록 — HW-01, HW-02, HW-03 (팀장 결정 5·6·7)", () => {
  it("C8 HW-03 그룹 회차의 대상 기본값은 사전 취소를 뺀 참여 학생 전원(새벽감성·봄바람 선택, 여름밤 해제)", async () => {
    const app = await openRegister(SS.TODAY_GROUP);
    expect(isChecked(app, "새벽감성")).toBe(true);
    expect(isChecked(app, "봄바람")).toBe(true);
    expect(isChecked(app, "여름밤")).toBe(false);
  });

  it("C8 HW-02 마감 기본값: 그룹은 같은 반의 다음 회차 11/30(월) 오후 7:00, 1:1은 같은 수강권의 다음 회차 11/26(목)(취소 11/25 건너뜀)", async () => {
    const group = await openRegister(SS.TODAY_GROUP);
    expect(allText(group)).toMatch(/11월 30일 \(월\)/);
    expect(allText(group)).toMatch(/오후 7:00/);
    await stopApp();
    const single = await openRegister(SS.TODAY_DONE);
    expect(isChecked(single, "민트초코")).toBe(true);
    expect(allText(single)).toMatch(/11월 26일 \(목\)/);
    expect(allText(single)).not.toMatch(/11월 25일 \(수\)/);
  });

  it("C8 C9 HW-02 다음 회차가 없으면 마감 기본값이 없고, 설명을 써도 [등록]을 누를 수 없다(이 반의 마지막 회차 11/30)", async () => {
    const app = await openRegister(SS.NEXT_GROUP);
    await typeDescription(app, "마지막 회차 숙제\n설명");
    expect(isDisabled(submitButton(app))).toBe(true);
  });

  // #76에서 바뀜: 예시 영상 붙이기([새로 촬영]·[갤러리]·[영상 보관함])는 #76 C24·C25(76-app.test.tsx)가 본다.

  it("C9 HW-01 설명이 비었거나 대상이 0명이면 [등록]을 누를 수 없다", async () => {
    const app = await openRegister(SS.TODAY_GROUP);
    expect(isDisabled(submitButton(app))).toBe(true); // 설명 없음
    await typeDescription(app, "새 그룹 숙제\n둘째 줄");
    expect(isDisabled(submitButton(app))).toBe(false);
    await press(app, app.screen.getAllByText("새벽감성")[0]);
    await press(app, app.screen.getAllByText("봄바람")[0]);
    expect(isChecked(app, "새벽감성")).toBe(false);
    expect(isChecked(app, "봄바람")).toBe(false);
    expect(isDisabled(submitButton(app))).toBe(true); // 대상 0명
    await press(app, app.screen.getAllByText("여름밤")[0]); // 사전 취소 학생도 고를 수 있다(결정 6)
    expect(isChecked(app, "여름밤")).toBe(true);
    expect(isDisabled(submitButton(app))).toBe(false);
  });

  it("C9 HW-01 HW-03 등록하면 homeworks(내 이름·이 회차·설명·기본 마감) → 돌려받은 id로 대상 연결, T-12로 돌아가 목록에 보인다", async () => {
    const app = await openRegister(SS.TODAY_GROUP);
    await typeDescription(app, "새 그룹 숙제\n둘째 줄");
    await press(app, submitButton(app));
    await app.lib.waitFor(() => expect(targetWrites().length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    expect(hwWrites()).toHaveLength(1);
    const payload = (
      Array.isArray(hwWrites()[0]?.payload)
        ? (hwWrites()[0]?.payload as Row[])[0]
        : hwWrites()[0]?.payload
    ) as Row;
    expect(payload.session_id).toBe(SS.TODAY_GROUP);
    expect(payload.trainer_id).toBe(ME);
    expect(payload.description).toBe("새 그룹 숙제\n둘째 줄");
    expect(new RealDate(String(payload.due_at)).getTime()).toBe(
      new RealDate(kst("2026-11-30T19:00:00")).getTime(),
    );
    const created = (d().tables.homeworks ?? []).find(
      (h) => h.description === "새 그룹 숙제\n둘째 줄",
    );
    expect(created).toBeDefined();
    const targetPayloads = targetWrites().flatMap(
      (w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Row[],
    );
    for (const t of targetPayloads) expect(t.homework_id).toBe(created?.id);
    expect(targetIds().sort()).toEqual([S.G1, S.G2].sort());
    // T-12로 돌아가 숙제 목록에 보인다
    await app.lib.waitFor(() => {
      expect(textInputs(app)).toHaveLength(0);
      expect(allText(app)).toContain("새 그룹 숙제");
    });
  });

  it("C10 저장 중에는 [등록]을 다시 누를 수 없다(숙제 insert 한 번)", async () => {
    const app = await openRegister(SS.TODAY_GROUP);
    await typeDescription(app, "저장 중 숙제\n설명");
    const gate = deferred();
    d().hold = { match: (t) => t === "homeworks", gate };
    // 핸들러가 붙잡힌 insert를 기다리므로 누르기만 하고 마이크로태스크를 흘린 뒤 확인한다(#56 pressNoWait)
    void app.lib.fireEvent.press(submitButton(app) as never);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    await flush(app);
    expect(isDisabled(submitButton(app))).toBe(true);
    await app.lib.act(async () => gate.resolve());
    await app.lib.waitFor(() => expect(targetWrites().length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    expect(hwWrites()).toHaveLength(1);
  });

  it("C10 숙제는 만들어졌는데 대상 연결이 실패하면 같은 화면에서 대상 연결만 다시 시도한다(숙제를 새로 만들지 않음, 결정 7)", async () => {
    const app = await openRegister(SS.TODAY_GROUP);
    await typeDescription(app, "대상 실패 숙제\n설명");
    d().failWrite = (table) =>
      table === "homework_targets" ? "permission denied for table homework_targets" : null;
    await press(app, submitButton(app));
    const retry = await app.screen.findByRole(
      "button",
      { name: new RegExp(RETRY) },
      { timeout: 3000 },
    );
    expect(textInputs(app).length).toBeGreaterThan(0); // 같은 화면
    expect(allText(app)).not.toContain("permission denied");
    expect(hwWrites()).toHaveLength(1);
    d().failWrite = null;
    const created = (d().tables.homeworks ?? []).filter(
      (h) => h.description === "대상 실패 숙제\n설명",
    );
    expect(created).toHaveLength(1);
    const linked = () =>
      (d().tables.homework_targets ?? [])
        .filter((t) => t.homework_id === created[0]?.id)
        .map((t) => t.student_id as string);
    expect(linked()).toEqual([]);
    await press(app, retry);
    await app.lib.waitFor(() => expect([...linked()].sort()).toEqual([S.G1, S.G2].sort()), {
      timeout: 3000,
    });
    expect(hwWrites()).toHaveLength(1); // 숙제를 다시 만들지 않는다
  });

  it("C10 숙제 insert가 실패하면 오류 안내 뒤 입력을 유지한다(같은 화면, 설명 그대로)", async () => {
    const app = await openRegister(SS.TODAY_GROUP);
    await typeDescription(app, "숙제 실패\n설명");
    d().failWrite = (table) =>
      table === "homeworks" ? "permission denied for table homeworks" : null;
    await press(app, submitButton(app));
    await app.lib.waitFor(() => expect(hwWrites()).toHaveLength(1));
    await flush(app);
    const input = textInputs(app)[0];
    expect(input?.props.value).toBe("숙제 실패\n설명");
    expect(targetWrites()).toHaveLength(0);
    expect(allText(app)).not.toContain("permission denied");
    expect(isDisabled(submitButton(app))).toBe(false);
  });
});

// ===========================================================================
// T-17 숙제 제출 현황 C11
// ===========================================================================

describe("#71 T-17 숙제 제출 현황 — HW-11, HW-07", () => {
  it("C11 HW-11 설명 첫 줄·마감일, 대상 학생마다 미제출/제출됨, 제출됨이면 제출 수·마지막 제출 시각·피드백 여부, 마감 배지(#63 규칙)", async () => {
    const app = await loginToTrainerHome();
    await openRoute(app, statusRoute(HW.B));
    await app.screen.findAllByText(HW_TITLE.B, {}, { timeout: 3000 });
    const text = allText(app);
    expect(text).toMatch(/23:59/); // 마감(오늘 23:59)
    const g1 = rowOf(app, "새벽감성");
    expect(g1).toContain("제출됨");
    expect(g1).toMatch(/2\s*(번|회|개)|제출\s*2/); // 제출 수
    expect(g1).toMatch(/11월 22일 \(일\)|어제/); // 마지막 제출 11/22 21:00 KST
    expect(g1).toMatch(/피드백/);
    expect(g1).not.toContain("마감 임박");
    const g2 = rowOf(app, "봄바람");
    expect(g2).toContain("미제출");
    expect(g2).toContain("마감 임박"); // 오늘 23:59 마감, 24시간 이내
    expect(text).not.toContain("여름밤"); // 대상이 아닌 학생
  });

  // 학생 줄을 누르는 동작은 #83에서 T-18로 잇는다(83-app.test.tsx 완료 조건 16).

  it("C11 권한 없음(남의 숙제 id, RLS로 0행)·오류·로딩", async () => {
    const app = await loginToTrainerHome();
    await openRoute(app, statusRoute(MISSING));
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/볼 수 없/), { timeout: 3000 });
    d().failing = (t) => t === "homeworks";
    await openRoute(app, statusRoute(HW.A));
    expect(
      await app.screen.findByRole("button", { name: RETRY }, { timeout: 3000 }),
    ).toBeOnTheScreen();
    const gate = deferred();
    d().failing = null;
    d().hold = { match: (t) => t === "homeworks", gate };
    await press(app, app.screen.getByRole("button", { name: RETRY }));
    await sleep(app, 500);
    expect(loadingShown(app)).toBe(true);
    await app.lib.act(async () => gate.resolve());
    expect((await app.screen.findAllByText(HW_TITLE.A))[0]).toBeOnTheScreen();
  });
});

// ===========================================================================
// 학생 쪽 연결 C12, 시각 C13
// ===========================================================================

describe("#71 C12 트레이너가 T-15로 등록한 숙제는 대상 학생이 다시 불러오면 S-04·S-13·S-14에 보인다 — HW-11, HW-12", () => {
  async function registerAsTrainer() {
    const app = await openRegister(SS.TODAY_GROUP);
    await press(app, app.screen.getAllByText("봄바람")[0]); // 대상: 새벽감성만
    await typeDescription(app, "트레이너가 낸 새 숙제\n천천히 불러 보세요");
    await press(app, submitButton(app));
    await app.lib.waitFor(() => expect(targetIds()).toEqual([S.G1]), { timeout: 3000 });
    await stopApp();
    return d().tables;
  }

  it("HW-11 대상 학생(새벽감성): S-04 해야 할 숙제·S-13 미제출·S-14 상세(설명·마감·트레이너 이름)", async () => {
    const tables = await registerAsTrainer();
    // 학생으로 다시 켠다(같은 표에서 그 학생에게 보이는 행만)
    d().tables = studentView(tables, S.G1);
    d().userId = S.G1;
    d().memoryStore = {};
    d().asyncStore = {};
    d().secureStore = {};
    const app = await startApp();
    await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
    await app.screen.findByText("해야 할 숙제", {}, { timeout: 3000 });
    expect(between(app, "해야 할 숙제", "새로 온 피드백")).toContain("트레이너가 낸 새 숙제");
    await press(app, tab(app, "레슨"));
    await app.screen.findAllByText("트레이너가 낸 새 숙제", {}, { timeout: 3000 });
    await press(app, app.screen.getAllByText("트레이너가 낸 새 숙제")[0]);
    await app.lib.waitFor(() => {
      const text = allText(app);
      expect(text).toContain("천천히 불러 보세요");
      expect(text).toContain(ME_NAME);
      expect(text).toMatch(/11월 30일 \(월\)/);
    });
  });

  it("HW-12 대상이 아닌 학생(봄바람)에게는 보이지 않는다", async () => {
    const tables = await registerAsTrainer();
    d().tables = studentView(tables, S.G2);
    d().userId = S.G2;
    d().memoryStore = {};
    d().asyncStore = {};
    d().secureStore = {};
    const app = await startApp();
    await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
    await app.screen.findByText("해야 할 숙제", {}, { timeout: 3000 });
    expect(allText(app)).not.toContain("트레이너가 낸 새 숙제");
    await press(app, tab(app, "레슨"));
    await app.lib.waitFor(() => expect(allText(app)).toContain(HW_TITLE.B));
    expect(allText(app)).not.toContain("트레이너가 낸 새 숙제");
  });
});

describe("#71 C13 시각은 Asia/Seoul — 2026-11-21 결정 #32", () => {
  it("C13 기기 시간대가 UTC여도 T-06·T-12를 KST로 보여 준다", async () => {
    expect(new Date(NOW).getUTCHours()).toBe(3);
    const app = await loginToTrainerHome();
    const today = between(app, T06.today, T06.attendance);
    expect(today).toMatch(/오전 10:00/); // 01:00Z
    expect(today).toMatch(/오후 7:00/); // 10:00Z
    expect(today).not.toMatch(/오전 1:00/); // UTC로 보이면 나오는 값
    await openRoute(app, sessionRoute(SS.PAST_UNCHECKED));
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/11월 20일 \(금\)/), {
      timeout: 3000,
    });
    expect(allText(app)).toMatch(/오후 8:00/); // 11:00Z
  });
});
