// #120 [버그] Android에서 입력칸 안내 문구가 위로 붙어 잘림 — 재현(인수) 테스트(QA). 렌더 테스트, 화면 안 입력.
// 근거: 이슈 #120 완료 조건 1~3, docs/design.md 2.2 body(16/24), PRD NFR-01(iOS·Android 동시).
// 판정 기준은 120-input-style.ts 머리말. 공통 입력 컴포넌트(TextField·ChatComposer·ReportForm·FeedbackComposer)는
//   120-components.test.tsx.
//
// 대상(2026-12-13 main 기준, 앱 소스의 <TextInput 검색 6곳 중 화면 안 2곳):
//   - S-05 첫 홈(screens/HomeScreen.tsx) "트레이너 링크" 한 줄 입력(안내 문구 "링크를 붙여 넣어 주세요").
//     이슈 본문의 "홈 검색"은 지금 앱에 TextInput이 없다(트레이너 찾기는 버튼). 홈의 한 줄 입력은 이 칸뿐이다.
//   - T-15 숙제 등록(screens/trainer/HomeworkRegisterScreen.tsx) "설명" 여러 줄 입력(화면의 첫 TextInput, #71 계약).
//
// 방법: #71 하네스(71-app.test.tsx: 63-postgrest-fake 대역, 카카오 로그인, 트레이너 세계)를 그대로 복사해 쓴다.
//   Platform은 startApp 안에서 jest.resetModules 뒤, 앱 모듈을 읽기 전에 바꾼다(앱 모듈이 StyleSheet.create·
//   Platform.select·Platform.OS를 읽을 때 정해지는 구현도 잡는다). react-native의 Platform 게터는 지금 레지스트리에서
//   새로 읽으므로 resetModules 앞에서 바꾸면 앱에 닿지 않는다. 테스트마다 android·ios를 명시하고, 끝나면 ios로 되돌린다.
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import * as routerTesting from "expo-router/testing-library";
import type * as ReactNativeModule from "react-native";
import type * as FakeModuleNs from "./63-postgrest-fake";
import type { Row, Tables } from "./63-postgrest-fake";
import {
  BODY,
  androidMultilineProblems,
  androidSingleLineProblems,
  flatStyle,
  iosPick,
  setPlatform,
} from "./120-input-style";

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

// ---------------------------------------------------------------------------
// 테스트 대역 (#63과 같은 구조)
// ---------------------------------------------------------------------------

const TEST_SUPABASE_URL = "https://qa120testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa120_test_key";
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
    secureStore: {} as Record<string, string>,
    asyncStore: {} as Record<string, string>,
    memoryStore: {} as Record<string, string>,
    listeners: new Set<AuthListener>(),
  };
}
type Doubles = ReturnType<typeof createDoubles>;
const DOUBLES_KEY = "__qa120_doubles__";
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
              url: "https://qa120testref.supabase.co/auth/v1/authorize?provider=kakao",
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
/** 다음 startApp이 앱을 켤 플랫폼(테스트가 setAppPlatform으로 정한다) */
let appPlatform: "android" | "ios" = "ios";
let alertSpies: jest.SpyInstance[] = [];

async function startApp() {
  await stopApp();
  jest.resetModules();
  for (const [name, mod] of sharedLibs) jest.doMock(name, () => mod);
  // 플랫폼은 resetModules 뒤, 앱 모듈을 읽기 전에 정한다. react-native의 Platform은 게터가 지금 모듈 레지스트리에서
  //   새로 읽으므로 resetModules 앞에서 바꾼 값은 앱이 읽는 인스턴스에 닿지 않는다(#120 개발 질문).
  setPlatform(sharedRN, appPlatform);
  await routerTesting.renderRouter("./app", { initialUrl: "/" });
  // 하네스 자체 확인: 앱이 쓰는 react-native(공유 인스턴스, 지금 레지스트리)의 Platform이 정한 값인지
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const appRN = require("react-native") as ReactNative;
  if (
    appRN.Platform.OS !== appPlatform ||
    appRN.Platform.select({ android: "android", ios: "ios" }) !== appPlatform
  ) {
    throw new Error(`하네스: 앱이 읽는 Platform이 ${appPlatform}가 아니다(${appRN.Platform.OS})`);
  }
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
const LOADING_LABEL = "불러오는 중";
const loadingShown = (app: App) => app.screen.queryAllByLabelText(LOADING_LABEL).length > 0;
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
async function openRoute(app: App, url: string) {
  await app.lib.act(async () => {
    app.lib.testRouter.push(url as never);
  });
  await flush(app);
}
function textInputs(app: App): Node[] {
  return allNodes(app).filter((n) => n.type === "TextInput");
}

// 화면 문구(T-06 아트보드)
const KAKAO_LABEL = "카카오로 시작하기";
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
// #120 화면 안 입력: S-05 트레이너 링크(한 줄) · T-15 숙제 설명(여러 줄)
// ===========================================================================

/** 다음에 켤 앱의 플랫폼을 정한다. 실제 적용은 startApp이 resetModules 뒤, 앱 모듈을 읽기 전에 한다 */
function setAppPlatform(os: "android" | "ios") {
  appPlatform = os;
}
afterEach(() => {
  appPlatform = "ios";
  setPlatform(sharedRN, "ios");
});

const LINK_PLACEHOLDER = "링크를 붙여 넣어 주세요";

/** S-05(수강 관계 없는 학생 첫 홈)의 트레이너 링크 입력 */
async function openLinkInput(os: "android" | "ios"): Promise<{ app: App; input: Node }> {
  setAppPlatform(os);
  const app = await login({ role: "student" });
  await app.screen.findByText("아직 수강 중인 트레이너가 없어요.", {}, { timeout: 3000 });
  const input = textInputs(app).find((n) => n.props.placeholder === LINK_PLACEHOLDER);
  if (!input) throw new Error(`S-05에 "${LINK_PLACEHOLDER}" TextInput이 없다`);
  return { app, input };
}

/** T-15 숙제 등록의 설명 입력(화면의 첫 TextInput, #71 계약) */
async function openDescriptionInput(os: "android" | "ios"): Promise<{ app: App; input: Node }> {
  setAppPlatform(os);
  const app = await openRegister(SS.TODAY_DONE);
  const input = textInputs(app)[0];
  if (!input) throw new Error("T-15 설명 TextInput이 없다");
  expect(input.props.multiline).toBe(true);
  return { app, input };
}

describe("#120 완료 조건 1 Android 한 줄 입력(S-05 트레이너 링크): 안내 문구·글자가 칸 세로 가운데에 오고 잘리지 않는다 — NFR-01", () => {
  it("NFR-01 TRN-02 S-05 트레이너 링크(빈 칸, Android): textAlignVertical center · includeFontPadding false · lineHeight가 칸을 밀지 않는다", async () => {
    const { app, input } = await openLinkInput("android");
    expect(androidSingleLineProblems(app.rn, input)).toEqual([]);
    expect(flatStyle(app.rn, input).fontSize).toBe(BODY.fontSize);
  });

  it("NFR-01 TRN-02 S-05 트레이너 링크(글자를 넣은 뒤, Android): 같은 조건이 유지된다", async () => {
    const { app, input } = await openLinkInput("android");
    await app.lib.fireEvent.changeText(input as never, "https://vocals.app/t/abc");
    await flush(app);
    const after = textInputs(app).find((n) => n.props.placeholder === LINK_PLACEHOLDER) as Node;
    expect(androidSingleLineProblems(app.rn, after)).toEqual([]);
  });
});

describe("#120 완료 조건 2 Android 여러 줄 입력(T-15 숙제 설명): 안내 문구가 위쪽 여백 안에서 시작하고 잘리지 않는다 — NFR-01", () => {
  it("NFR-01 HW-01 T-15 숙제 설명(빈 칸, Android): textAlignVertical top · includeFontPadding false · 위 padding이 정해져 있다", async () => {
    const { app, input } = await openDescriptionInput("android");
    expect(androidMultilineProblems(app.rn, input)).toEqual([]);
    expect(flatStyle(app.rn, input).fontSize).toBe(BODY.fontSize);
  });
});

describe("#120 완료 조건 3 iOS 모양은 바뀌지 않는다(화면 안 입력) — NFR-01", () => {
  it("NFR-01 TRN-02 S-05 트레이너 링크(iOS): 글자 16/24 · 칸 52 · 좌우 16 · 테두리 1 그대로, 위아래 padding이 새로 생기지 않는다", async () => {
    const { app, input } = await openLinkInput("ios");
    expect(iosPick(app.rn, input)).toMatchObject({
      ...BODY,
      minHeight: 52,
      paddingHorizontal: 16,
      borderWidth: 1,
      borderRadius: 10,
    });
    const s = flatStyle(app.rn, input);
    for (const key of ["height", "paddingTop", "paddingBottom", "paddingVertical"] as const) {
      expect([undefined, 0]).toContain(s[key]);
    }
  });

  it("NFR-01 HW-01 T-15 숙제 설명(iOS): 글자 16/24 · 최소 120 · 위아래 12 · 좌우 16 · 테두리 1 그대로", async () => {
    const { app, input } = await openDescriptionInput("ios");
    expect(iosPick(app.rn, input)).toMatchObject({
      ...BODY,
      minHeight: 120,
      paddingVertical: 12,
      paddingHorizontal: 16,
      borderWidth: 1,
      borderRadius: 10,
    });
  });
});
