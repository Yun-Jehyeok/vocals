// #179 학생 일정 보기(S-10·S-11) 인수 테스트(QA) — 렌더 테스트. 완료 조건 1~12.
// 근거: 이슈 #179 완료 조건, docs/screens.md 1장·S-04·S-10·S-11(#183 파일럿 범위), docs/erd.md 4장(학생은 자기 참여 행이 있는
//   회차와 자기 참여 행만 본다), PRD SCH-09·ATT-05·SCH-05·HW-01.
// 결정(되돌릴 수 있음): 팀장 T1 S-10은 레슨 탭 안의 보기 전환, 트레이너 칩은 숙제·일정 두 보기가 함께 쓰고 오가도 유지,
//   S-04 "일정 전체 보기"는 레슨 탭을 일정 보기로 연다. T2 지난 회차는 30개씩 더 불러오기, 다가오는 회차는 모두.
//   T3 "출결 전" 배지는 끝났는데 미체크(none)인 내 참여 행.
// PM P1(학생 사전 취소, SCH-05)은 이 테스트를 쓸 때 답이 없어 추천안 A로 썼다: S-11에 취소 버튼이 없고
//   "레슨을 취소하려면 트레이너에게 채팅으로 말해 주세요" 안내(문구는 디자인, /트레이너에게 채팅으로/만 본다). B·C로 정해지면
//   완료 조건 12를 이 파일에서 바꾸고 학생 사전 취소 조건을 더한다.
// #178(트레이너 일정 변경·취소·보강) 계약을 따른다(PR #184 supabase/tests/acceptance/178-fixture.ts 머리말):
//   트레이너가 취소한 회차 = lesson_sessions.status "canceled" + 참여 행 attendance "pre_canceled"·canceled_by "trainer" → "취소됨".
//   학생 사전 취소 = 회차 scheduled + 참여 행 pre_canceled·canceled_by "student" → "사전 취소". 보강 회차 = kind "makeup" → "보강".
//   시간 변경 = 같은 회차의 starts_at·ends_at이 바뀐다.
// 서버·RLS: 새 서버 함수·테이블·정책이 없다(이슈 데이터 변경 "없음", 읽기만). 완료 조건 11의 RLS 부분(학생은 자기 참여 행이 있는
//   회차와 자기 참여 행만)은 기존 supabase/tests/acceptance/32-schedules-attendance-rls.test.ts가 판정한다(회귀).
//
// 테스트 대역·표·화면 읽기 도우미는 176-app.test.tsx(#83 계약)와 같다. 표에는 로그인한 학생에게 RLS가 보여 주는 행만 넣는다.
// 지금 시각은 2026-11-23(월) 12:00 KST. 기기 시간대는 UTC(시각은 Asia/Seoul로 보여야 한다).
//
// 화면을 찾는 방법(개발에게 드리는 계약)
//   - S-10: 레슨 탭(S-13) 위 세그먼트 버튼 "숙제"·"일정"(accessibilityRole "button", 선택은 accessibilityState.selected, 지금 Chips
//     SegmentedControl). "일정"이 선택되면 같은 탭 안에서 S-10을 그린다(새 경로 아님). 묶음 제목 "다가오는 레슨"·"지난 레슨".
//   - S-10 줄: accessibilityRole "button" 하나가 한 회차다. 그 안의 글자에 날짜 "11월 26일 (목)"(한 Text 안에 날짜와 요일),
//     시각("오후 7:00" 또는 "19:00" 모양, Asia/Seoul), 트레이너 이름, "1:1" 또는 "그룹", 보강 회차면 "보강", 상태 배지
//     (출석·결석·보강·사전 취소·출결 전·취소됨)가 든다.
//   - S-10 줄은 S-13처럼 스크롤 요소 안에 바로 그린다(가상 목록이 첫 10개만 그리지 않게). 지난 레슨은 처음 30개, 스크롤 요소의
//     onScroll이 끝에 닿거나 onEndReached가 불리면 다음 30개를 더 그린다.
//   - 트레이너 칩: S-13과 같은 FilterChip(버튼 "전체"·트레이너 이름, 선택은 accessibilityState.selected).
//   - 빈 안내: 일정 대기 수강권이 있고 회차가 없으면 /일정을 입력하면/이 든 글. 불러오기 실패: /불러오지 못했어요/와 [다시 시도].
//   - S-11 주소: app/ 아래 (student)/lesson/[id] 동적 라우트 하나 → /lesson/<lesson_sessions.id>.
//     S-11 글: 날짜(요일 포함)·시작~끝 시각, 장소(트레이너 프로필 lesson_place, 없으면 줄 없음 — "장소" 글자도 없다), 트레이너 이름,
//     "1:1" 또는 "그룹"과 반 이름, 보강이면 "보강", 내 출결 상태, "이 회차 숙제"(숙제 첫 줄 = 제목, 누르면 /homework/<id>),
//     없으면 "이 회차에 받은 숙제가 없어요". 볼 수 없는 회차는 "볼 수 없는 레슨이에요". 뒤로 가기 버튼 "뒤로 가기".
//   - 학생 일정 화면은 읽기만 한다: 데이터 쓰기·rpc·서버 함수 호출이 없다.
//   - "준비 중" 안내: Alert.alert(제목이나 본문에 "준비 중") 또는 화면 글자 "준비 중이에요"(#63).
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

const TRAINER = "0f83a0a0-0000-4000-8000-0000000qa179";
const TRAINER2 = "0f83a0a0-0000-4000-8000-0000000qa180";
const TRAINER_NAME = "한소리";
const TRAINER2_NAME = "윤가람";
const TRAINER_PLACE = "합정 연습실 3호";
const id = (n: number) => `00000000-0000-4179-8179-${String(n).padStart(12, "0")}`;
/** ME = 나(민트초코): 한소리 1:1 + 윤가람 그룹. OTHER = 같은 그룹 반의 다른 학생. STRANGER = 한소리 1:1의 다른 학생 */
const ME = id(1);
const OTHER = id(2);
const STRANGER = id(3);
const NICK: Record<string, string> = {
  [ME]: "민트초코",
  [OTHER]: "새벽감성",
  [STRANGER]: "봄바람",
};
const GC = id(20);
const GROUP_NAME = "저녁 그룹반";
const TK = { ME1: id(31), ME2: id(32), OTHER: id(33), STRANGER: id(34) } as const;
const E = { ME1: id(41), ME2: id(42), OTHER: id(43), STRANGER: id(44) } as const;
const SS = {
  /** 한소리 1:1 11/14(토) 18:00 50분, 내 출결 보강(attendance makeup) */
  PAST_MAKEUP_ATT: id(101),
  /** 한소리 1:1 11/16(월) 18:00 50분, 출석 — HW_A */
  PAST_PRESENT: id(102),
  /** 한소리 1:1 11/18(수) 18:00 50분, 결석, 숙제 없음 */
  PAST_ABSENT: id(103),
  /** 한소리 1:1 11/19(목) 18:00 50분, 학생 사전 취소(canceled_by student) */
  PAST_STUDENT_CANCELED: id(104),
  /** 한소리 1:1 11/20(금) 18:00 50분, 미체크 → 출결 전 */
  PAST_UNCHECKED: id(105),
  /** 윤가람 그룹 11/21(토) 19:00 60분, 나 출석·OTHER 결석 — HW_C */
  PAST_GROUP: id(106),
  /** 한소리 1:1 11/23(월) 11:00 60분, 끝난 시각 = 지금 → 지난 레슨, 미체크 → 출결 전 */
  ENDED_AT_NOW: id(107),
  /** 한소리 1:1 11/23(월) 11:30 50분, 진행 중(끝나지 않음) → 다가오는 레슨 */
  ONGOING: id(108),
  /** 윤가람 그룹 11/23(월) 19:00 60분 */
  TODAY_GROUP: id(109),
  /** 한소리 1:1 11/25(수) 19:00 50분, 트레이너가 취소(#178: canceled, pre_canceled·trainer) */
  TRAINER_CANCELED: id(110),
  /** 한소리 1:1 11/26(목) 19:00 50분 */
  NEXT: id(111),
  /** 한소리 1:1 보강 회차(kind makeup) 11/28(토) 14:00 40분 */
  MAKEUP_NEXT: id(112),
  /** STRANGER의 한소리 1:1 11/27(금) 15:00 — 나는 참여 행이 없다 */
  STRANGER_SESSION: id(113),
} as const;
const HW = { A: id(201), C: id(203) } as const;
const HW_TITLE = { A: "호흡 — 4초 들숨, 8초 날숨", C: "‘봄날’ 1절 가사 발음" } as const;

type WorldOptions = {
  /** 지난 회차 30개를 더 둔다: 한소리 1:1 10/1(목)~10/30(금) 매일 10:00, 출석 */
  manyPast?: boolean;
  /** 내 회차가 하나도 없고 수강권은 일정 대기(waiting_schedule) */
  noSessions?: boolean;
};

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
function profileRow(uid: string, name: string, slug: string, place: string | null): Row {
  return {
    user_id: uid,
    display_name: name,
    bio: null,
    career: null,
    lesson_place: place,
    region_id: null,
    link_slug: slug,
    approval_status: "approved",
    is_pilot: false,
    listed: true,
    approved_at: kst("2026-10-01T10:00:00"),
    created_at: kst("2026-09-01T10:00:00"),
  };
}

/** 모든 사람의 행(서버에 있는 것). 학생에게 보이는 행은 studentView로 거른다 */
function buildWorld(opts: WorldOptions = {}): Tables {
  const users: Row[] = [
    user(TRAINER, "trainer", "한소리닉"),
    user(TRAINER2, "trainer", "윤가람닉"),
    ...Object.entries(NICK).map(([uid, n]) => user(uid, "student", n)),
  ];
  const enrollment = (eid: string, sid: string, trainer: string): Row => ({
    id: eid,
    student_id: sid,
    trainer_id: trainer,
    source: "trainer_link",
    pilot_free: false,
    created_at: kst("2026-09-05T10:00:00"),
  });
  const ticket = (tid: string, eid: string, group: boolean): Row => ({
    id: tid,
    enrollment_id: eid,
    product_id: null,
    payment_id: null,
    lesson_type: group ? "group" : "private",
    ticket_type: "regular",
    total_sessions: 40,
    remaining_sessions: opts.noSessions ? 40 : 20,
    price_paid: 0,
    fee_rate: 0.08,
    valid_until: "2027-10-05",
    group_class_id: group ? GC : null,
    status: opts.noSessions ? "waiting_schedule" : "active",
    end_reason: null,
    created_at: kst("2026-09-05T10:00:00"),
  });
  const session = (
    sid: string,
    trainer: string,
    start: string,
    minutes: number,
    group: boolean,
    extra: Partial<Row> = {},
  ): Row => ({
    id: sid,
    trainer_id: trainer,
    group_class_id: group ? GC : null,
    fixed_schedule_id: null,
    kind: "regular",
    mode: "offline",
    starts_at: kst(start),
    ends_at: new RealDate(new RealDate(kst(start)).getTime() + minutes * 60_000).toISOString(),
    status: "scheduled",
    created_at: kst("2026-09-05T10:00:00"),
    ...extra,
  });
  let seq = 600;
  const att = (
    sessionId: string,
    student: string,
    ticketId: string,
    attendance = "none",
    canceledBy: string | null = null,
  ): Row => ({
    id: id(seq++),
    session_id: sessionId,
    ticket_id: ticketId,
    student_id: student,
    attendance,
    canceled_by: canceledBy,
    deducted: attendance === "present" || attendance === "absent",
    session_amount: null,
    checked_at:
      attendance === "none" || attendance === "pre_canceled" ? null : kst("2026-11-10T21:00:00"),
    created_at: kst("2026-09-05T10:00:00"),
  });
  const homework = (hid: string, sid: string, trainer: string, title: string): Row => ({
    id: hid,
    session_id: sid,
    trainer_id: trainer,
    description: `${title}\n하루 10분씩 연습하고 찍어 올려 주세요.`,
    due_at: kst("2026-11-30T23:59:00"),
    created_at: kst("2026-11-16T19:00:00"),
  });
  const target = (hid: string, sid: string): Row => ({
    id: id(seq++),
    homework_id: hid,
    student_id: sid,
    created_at: kst("2026-11-16T19:00:00"),
  });

  const sessions: Row[] = [];
  const attendees: Row[] = [];
  if (!opts.noSessions) {
    const mine: [string, string, string, number, boolean, string, string | null, Partial<Row>][] = [
      [SS.PAST_MAKEUP_ATT, TRAINER, "2026-11-14T18:00:00", 50, false, "makeup", null, {}],
      [SS.PAST_PRESENT, TRAINER, "2026-11-16T18:00:00", 50, false, "present", null, {}],
      [SS.PAST_ABSENT, TRAINER, "2026-11-18T18:00:00", 50, false, "absent", null, {}],
      [
        SS.PAST_STUDENT_CANCELED,
        TRAINER,
        "2026-11-19T18:00:00",
        50,
        false,
        "pre_canceled",
        "student",
        {},
      ],
      [SS.PAST_UNCHECKED, TRAINER, "2026-11-20T18:00:00", 50, false, "none", null, {}],
      [SS.PAST_GROUP, TRAINER2, "2026-11-21T19:00:00", 60, true, "present", null, {}],
      [SS.ENDED_AT_NOW, TRAINER, "2026-11-23T11:00:00", 60, false, "none", null, {}],
      [SS.ONGOING, TRAINER, "2026-11-23T11:30:00", 50, false, "none", null, {}],
      [SS.TODAY_GROUP, TRAINER2, "2026-11-23T19:00:00", 60, true, "none", null, {}],
      [
        SS.TRAINER_CANCELED,
        TRAINER,
        "2026-11-25T19:00:00",
        50,
        false,
        "pre_canceled",
        "trainer",
        { status: "canceled" },
      ],
      [SS.NEXT, TRAINER, "2026-11-26T19:00:00", 50, false, "none", null, {}],
      [SS.MAKEUP_NEXT, TRAINER, "2026-11-28T14:00:00", 40, false, "none", null, { kind: "makeup" }],
    ];
    for (const [sid, trainer, start, minutes, group, attendance, by, extra] of mine) {
      sessions.push(session(sid, trainer, start, minutes, group, extra));
      attendees.push(att(sid, ME, group ? TK.ME2 : TK.ME1, attendance, by));
    }
    if (opts.manyPast) {
      for (let day = 1; day <= 30; day++) {
        const sid = id(1000 + day);
        sessions.push(
          session(sid, TRAINER, `2026-10-${String(day).padStart(2, "0")}T10:00:00`, 50, false),
        );
        attendees.push(att(sid, ME, TK.ME1, "present"));
      }
    }
    attendees.push(att(SS.PAST_GROUP, OTHER, TK.OTHER, "absent"));
    attendees.push(att(SS.TODAY_GROUP, OTHER, TK.OTHER));
  }
  sessions.push(session(SS.STRANGER_SESSION, TRAINER, "2026-11-27T15:00:00", 50, false));
  attendees.push(att(SS.STRANGER_SESSION, STRANGER, TK.STRANGER));

  return {
    users,
    trainer_profiles: [
      profileRow(TRAINER, TRAINER_NAME, "qa179me00001", TRAINER_PLACE),
      profileRow(TRAINER2, TRAINER2_NAME, "qa179me00002", null),
    ],
    trainer_genres: [],
    genres: [],
    regions: [],
    lesson_products: [],
    group_classes: [
      {
        id: GC,
        trainer_id: TRAINER2,
        name: GROUP_NAME,
        capacity: 4,
        duration_min: 60,
        created_at: kst("2026-09-01T10:00:00"),
      },
    ],
    fixed_schedules: [],
    enrollments: [
      enrollment(E.ME1, ME, TRAINER),
      enrollment(E.ME2, ME, TRAINER2),
      enrollment(E.OTHER, OTHER, TRAINER2),
      enrollment(E.STRANGER, STRANGER, TRAINER),
    ],
    tickets: [
      ticket(TK.ME1, E.ME1, false),
      ticket(TK.ME2, E.ME2, true),
      ticket(TK.OTHER, E.OTHER, true),
      ticket(TK.STRANGER, E.STRANGER, false),
    ],
    payments: [],
    lesson_sessions: sessions,
    session_attendees: attendees,
    homeworks: opts.noSessions
      ? []
      : [
          homework(HW.A, SS.PAST_PRESENT, TRAINER, HW_TITLE.A),
          homework(HW.C, SS.PAST_GROUP, TRAINER2, HW_TITLE.C),
        ],
    homework_targets: opts.noSessions
      ? []
      : [target(HW.A, ME), target(HW.C, ME), target(HW.C, OTHER)],
    homework_videos: [],
    videos: [],
    submissions: [],
    feedback_comments: [],
    notifications: [],
    reviews: [],
    review_replies: [],
    trainer_profile_videos: [],
    refund_requests: [],
  };
}

/** 같은 표에서 학생에게 RLS가 보여 주는 행만(#76·#83 studentView): 자기 참여 행과 그 회차, 자기 숙제 대상 */
function studentView(t: Tables, studentId: string): Tables {
  const mine = (rows: Row[] | undefined, key: string) =>
    (rows ?? []).filter((r) => r[key] === studentId);
  const targets = mine(t.homework_targets, "student_id");
  const hwIds = new Set(targets.map((r) => r.homework_id));
  const attendees = mine(t.session_attendees, "student_id");
  const sessionIds = new Set(attendees.map((r) => r.session_id));
  const enrollments = mine(t.enrollments, "student_id");
  const enrollmentIds = new Set(enrollments.map((r) => r.id));
  return {
    ...t,
    users: (t.users ?? []).filter((u) => u.id === studentId || u.role === "trainer"),
    homeworks: (t.homeworks ?? []).filter((h) => hwIds.has(h.id)),
    homework_targets: targets,
    session_attendees: attendees,
    lesson_sessions: (t.lesson_sessions ?? []).filter((x) => sessionIds.has(x.id)),
    enrollments,
    tickets: (t.tickets ?? []).filter((x) => enrollmentIds.has(x.enrollment_id)),
    submissions: mine(t.submissions, "student_id"),
    videos: [],
    refund_requests: [],
    notifications: mine(t.notifications, "user_id"),
  };
}

// ---------------------------------------------------------------------------
// 테스트 대역
// ---------------------------------------------------------------------------

const TEST_SUPABASE_URL = "https://qa179testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa179_test_key";
const EXPO_GO_REDIRECT = "exp://127.0.0.1:8081/--/auth/callback";

type AuthListener = (event: string, session: unknown) => void;
type StorageAdapter = {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
  removeItem: (key: string) => Promise<void> | void;
};
type ClientOptions = { auth?: { storage?: StorageAdapter; storageKey?: string } };

function createDoubles() {
  return {
    tables: {} as Tables,
    userId: ME,
    failing: null as ((table: string) => boolean) | null,
    writes: [] as { table: string; op: string; payload: unknown }[],
    rpcCalls: [] as { name: string; args: unknown }[],
    invokes: [] as { name: string; body: unknown }[],
    secureStore: {} as Record<string, string>,
    asyncStore: {} as Record<string, string>,
    memoryStore: {} as Record<string, string>,
    listeners: new Set<AuthListener>(),
  };
}
type Doubles = ReturnType<typeof createDoubles>;
const DOUBLES_KEY = "__qa179_doubles__";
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
          access_token: "qa179-access-token",
          refresh_token: "qa179-refresh-token",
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
                  id: "qa179",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa179testref.supabase.co/auth/v1/authorize?provider=kakao",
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
        rpc: async (name: string, args: unknown) => {
          mockDoubles().rpcCalls.push({ name, args });
          return {
            data: null,
            error: { message: "QA 대역: 학생 일정은 rpc를 쓰지 않는다", code: "PGRST202" },
          };
        },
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
            return httpError(404, "not_found");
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
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa179-auth-code`,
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
// 앱 켜기·화면 읽기 (#63·#76·#83과 같은 방법)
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
function preparingShown(app: App): boolean {
  return lastAlertText().some((t) => t.includes("준비 중")) || /준비 중이에요/.test(allText(app));
}

// ---------------------------------------------------------------------------
// #179 화면 읽기 도우미
// ---------------------------------------------------------------------------

const KAKAO_LABEL = "카카오로 시작하기";
const BACK = "뒤로 가기";
const RETRY = "다시 시도";
const S11_ROUTE = /^\(student\)\/lesson\/\[/;
const HW_ROUTE = /^\(student\)\/homework\/\[/;
const S10 = { upcoming: /다가오는 레슨/, past: /지난 레슨/ } as const;
const S11 = {
  forbidden: /볼 수 없는 레슨이에요/,
  noHomework: /이 회차에 받은 숙제가 없어요/,
  chatGuide: /트레이너에게 채팅으로/,
} as const;
/** 날짜 글(한 Text 안에 날짜와 요일) */
const DATE = {
  N14: "11월 14일 (토)",
  N16: "11월 16일 (월)",
  N18: "11월 18일 (수)",
  N19: "11월 19일 (목)",
  N20: "11월 20일 (금)",
  N21: "11월 21일 (토)",
  N23: "11월 23일 (월)",
  N25: "11월 25일 (수)",
  N26: "11월 26일 (목)",
  N27: "11월 27일 (금)",
  N28: "11월 28일 (토)",
  O1: "10월 1일 (목)",
  O7: "10월 7일 (수)",
  O8: "10월 8일 (목)",
} as const;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** 시각: 12시간("오후 7:00") 또는 24시간("19:00") 표기 */
const time = (h24: number, m: number) => {
  const mm = String(m).padStart(2, "0");
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return new RegExp(
    `(${h24 < 12 ? "오전" : "오후"} ${h12}:${mm}|(^|[^0-9])${String(h24).padStart(2, "0")}:${mm})`,
  );
};

async function login(userId: string, opts: WorldOptions = {}) {
  d().tables = studentView(buildWorld(opts), userId);
  d().userId = userId;
  const app = await startApp();
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  await app.screen.findByText(NICK[userId] as string, { exact: false }, { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  return app;
}
function tab(app: App, label: string) {
  return app.screen.getByRole("tab", { name: label });
}
function selected(node: unknown): boolean {
  const state = (node as Node).props.accessibilityState as { selected?: boolean } | undefined;
  return Boolean(state?.selected);
}
/** 세그먼트("숙제"·"일정")·칩 버튼(이름이 정확히 label) */
function exactButton(app: App, label: string): Node {
  const found = buttons(app, new RegExp(`^${esc(label)}$`));
  if (found.length !== 1) throw new Error(`'${label}' 버튼이 하나여야 한다: ${found.length}개`);
  return found[0] as Node;
}
async function openLessonsTab(app: App) {
  await press(app, tab(app, "레슨"));
  await app.screen.findByText(new RegExp(esc(HW_TITLE.A)), {}, { timeout: 3000 });
}
async function openSchedule(app: App) {
  await openLessonsTab(app);
  await press(app, exactButton(app, "일정"));
  await waitSchedule(app);
}
async function waitSchedule(app: App) {
  await app.screen.findByText(S10.upcoming, {}, { timeout: 3000 });
  await app.screen.findByText(S10.past, {}, { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
/** text가 든 Text에서 가장 가까운 버튼(줄)까지 올라가 그 줄의 글을 모은다 */
function rowTexts(app: App, text: string): string[] {
  const nodes = app.screen.queryAllByText(new RegExp(esc(text))) as unknown as Node[];
  const rows = new Set<Node>();
  for (const n of nodes) {
    if (!visible(app, n)) continue;
    for (let p: Node | null = n; p; p = p.parent) {
      if (p.props.accessibilityRole === "button" || p.props.role === "button") {
        rows.add(p);
        break;
      }
    }
  }
  return [...rows].map((r) => {
    const parts: string[] = [];
    const walk = (x: Node | string) => {
      if (typeof x === "string") parts.push(x);
      else if (!hidden(app, x)) x.children.forEach(walk);
    };
    walk(r);
    return parts.join(" ");
  });
}
/** date가 든 줄 중 시각 re에 맞는 줄 하나 */
function row(app: App, date: string, at?: RegExp): string {
  const found = rowTexts(app, date).filter((t) => !at || at.test(t));
  if (found.length !== 1)
    throw new Error(`${date} 줄이 하나여야 한다(${found.length}개): ${found.join(" | ")}`);
  return found[0] as string;
}
async function pressRow(app: App, date: string, at?: RegExp) {
  const nodes = (app.screen.queryAllByText(new RegExp(esc(date))) as unknown as Node[]).filter(
    (n) => visible(app, n),
  );
  for (const n of nodes) {
    let p: Node | null = n;
    while (p && p.props.accessibilityRole !== "button" && p.props.role !== "button") p = p.parent;
    if (!p) continue;
    const parts: string[] = [];
    const walk = (x: Node | string) => {
      if (typeof x === "string") parts.push(x);
      else x.children.forEach(walk);
    };
    walk(p);
    if (!at || at.test(parts.join(" "))) {
      await press(app, p);
      return;
    }
  }
  throw new Error(`${date} 줄을 찾지 못했다`);
}
/** "지난 레슨" 앞(다가오는)과 뒤(지난) 글 */
function sections(app: App): { upcoming: string; past: string } {
  const text = allText(app);
  const at = text.search(S10.past);
  if (at < 0) throw new Error("'지난 레슨' 묶음이 없다");
  const start = text.search(S10.upcoming);
  return { upcoming: text.slice(start, at), past: text.slice(at) };
}
function expectOrder(text: string, items: string[]) {
  const at = items.map((s) => text.indexOf(s));
  items.forEach((s, i) => expect([s, at[i]]).not.toEqual([s, -1]));
  for (let i = 1; i < at.length; i++)
    expect([items[i - 1], items[i], (at[i - 1] as number) < (at[i] as number)]).toEqual([
      items[i - 1],
      items[i],
      true,
    ]);
}
/** 아래로 끝까지 내린다: 스크롤 요소의 onScroll(끝에 닿음)과 onEndReached를 부른다 */
async function scrollToEnd(app: App, times = 1) {
  const targets: Node[] = [];
  const walk = (n: Node | string) => {
    if (typeof n === "string" || hidden(app, n)) return;
    if (typeof n.props.onScroll === "function" || typeof n.props.onEndReached === "function")
      targets.push(n);
    n.children.forEach(walk);
  };
  walk(rootOf(app));
  await app.lib.act(async () => {
    // times > 1: 같은 프레임에 끝 도달 이벤트가 여러 번 오는 경우(빠른 스크롤)
    for (let i = 0; i < times; i++)
      for (const n of targets) {
        const onScroll = n.props.onScroll as ((e: unknown) => void) | undefined;
        onScroll?.({
          nativeEvent: {
            contentOffset: { x: 0, y: 9200 },
            contentSize: { width: 400, height: 10000 },
            layoutMeasurement: { width: 400, height: 800 },
            contentInset: { top: 0, left: 0, bottom: 0, right: 0 },
            zoomScale: 1,
          },
        });
        const onEndReached = n.props.onEndReached as ((e: unknown) => void) | undefined;
        onEndReached?.({ distanceFromEnd: 0 });
      }
  });
  await flush(app);
}
const lessonPath = (sessionId: string) => routeFor(S11_ROUTE, sessionId);
async function openLesson(app: App, sessionId: string) {
  // testRouter.push는 안쪽 act 직후 주소를 단정한다. 바깥 act 안에서 그 Promise를 기다리면
  // 이동이 아직 반영되지 않아 '/home'으로 실패하므로 돌려주지 않는다(63·105·116·120·149와 같은 방식).
  // 도착 주소는 아래 waitFor로 본다.
  await app.lib.act(async () => {
    app.lib.testRouter.push(lessonPath(sessionId) as never);
  });
  await flush(app);
  await app.lib.waitFor(() => expect(pathname(app)).toBe(lessonPath(sessionId)), {
    timeout: 3000,
  });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
function expectReadOnly() {
  expect(d().writes).toEqual([]);
  expect(d().rpcCalls).toEqual([]);
  expect(d().invokes).toEqual([]);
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
// S-10 진입·전환 (완료 조건 1·2)
// ===========================================================================

describe("#179 완료 조건 1·2 S-10은 레슨 탭의 '일정' 보기 — SCH-09", () => {
  it("C1 SCH-09 레슨 탭에서 '일정'을 누르면 S-10(다가오는·지난 레슨)이 보이고 '준비 중' 안내가 뜨지 않는다", async () => {
    const app = await login(ME);
    await openLessonsTab(app);
    expect(selected(exactButton(app, "숙제"))).toBe(true);
    await press(app, exactButton(app, "일정"));
    await waitSchedule(app);
    expect(selected(exactButton(app, "일정"))).toBe(true);
    expect(selected(tab(app, "레슨"))).toBe(true);
    expect(rowTexts(app, DATE.N26)).toHaveLength(1);
    expect(preparingShown(app)).toBe(false);
  });

  it("C1 SCH-09 S-10에서 '숙제'를 누르면 S-13(미제출 숙제)으로 돌아온다", async () => {
    const app = await login(ME);
    await openSchedule(app);
    await press(app, exactButton(app, "숙제"));
    await app.screen.findByText(new RegExp(esc(HW_TITLE.A)), {}, { timeout: 3000 });
    expect(selected(exactButton(app, "숙제"))).toBe(true);
    expect(app.screen.queryByText(S10.past)).toBeNull();
    expect(preparingShown(app)).toBe(false);
  });

  it("C2 SCH-09 S-04 '일정 전체 보기'를 누르면 레슨 탭이 '일정' 보기로 열린다('준비 중' 안내 없음)", async () => {
    const app = await login(ME);
    await press(app, app.screen.getByText(/일정 전체 보기/));
    await waitSchedule(app);
    expect(selected(tab(app, "레슨"))).toBe(true);
    expect(selected(exactButton(app, "일정"))).toBe(true);
    expect(preparingShown(app)).toBe(false);
    expectReadOnly();
  });
});

// ===========================================================================
// S-10 목록 (완료 조건 3·4)
// ===========================================================================

describe("#179 완료 조건 3 다가오는 레슨(끝나지 않은 회차, 이른 순)·지난 레슨(끝난 회차, 최근 순) — SCH-09", () => {
  it("C3 SCH-09 다가오는 레슨: 진행 중(11:30~12:20)·오늘 19:00·11/25(취소됨)·11/26·11/28(보강) 이른 순, 끝난 시각 = 지금인 회차는 없다", async () => {
    const app = await login(ME);
    await openSchedule(app);
    const { upcoming } = sections(app);
    expectOrder(upcoming, [DATE.N23, DATE.N25, DATE.N26, DATE.N28]);
    // 같은 날(11/23): 11:30(진행 중)이 19:00보다 먼저, 11:00(지금 끝남)은 다가오는 레슨에 없다
    expect(upcoming).toMatch(time(11, 30));
    expect(upcoming).toMatch(time(19, 0));
    expect(upcoming.search(time(11, 30))).toBeLessThan(upcoming.search(time(19, 0)));
    expect(upcoming).not.toMatch(time(11, 0));
    for (const past of [DATE.N14, DATE.N16, DATE.N18, DATE.N19, DATE.N20, DATE.N21])
      expect(upcoming).not.toContain(past);
  });

  it("C3 SCH-09 지난 레슨: 11/23 11:00(끝난 시각 = 지금) → 11/21 → 11/20 → 11/19 → 11/18 → 11/16 → 11/14 최근 순, 진행 중 회차는 없다", async () => {
    const app = await login(ME);
    await openSchedule(app);
    const { past } = sections(app);
    expectOrder(past, [DATE.N23, DATE.N21, DATE.N20, DATE.N19, DATE.N18, DATE.N16, DATE.N14]);
    expect(past).toMatch(time(11, 0));
    expect(past).not.toMatch(time(11, 30));
    for (const next of [DATE.N25, DATE.N26, DATE.N28]) expect(past).not.toContain(next);
  });

  it("C3 SCH-09 다른 학생만 참여한 회차(11/27 STRANGER)는 보이지 않는다", async () => {
    const app = await login(ME);
    await openSchedule(app);
    expect(allText(app)).not.toContain(DATE.N27);
  });

  it("C3 결정 T2 지난 레슨은 처음 30개(10/8까지)만, 내리면 다음을 더 불러온다(10/7·10/1). 다가오는 레슨은 모두", async () => {
    const app = await login(ME, { manyPast: true });
    await openSchedule(app);
    expect(rowTexts(app, DATE.O8)).toHaveLength(1);
    expect(allText(app)).not.toContain(DATE.O7);
    expect(allText(app)).not.toContain(DATE.O1);
    expect(rowTexts(app, DATE.N28)).toHaveLength(1);
    await scrollToEnd(app);
    await app.lib.waitFor(
      () => {
        expect(rowTexts(app, DATE.O7)).toHaveLength(1);
        expect(rowTexts(app, DATE.O1)).toHaveLength(1);
      },
      { timeout: 3000 },
    );
    // 같은 회차를 두 번 그리지 않는다
    expect(rowTexts(app, DATE.O8)).toHaveLength(1);
    expectReadOnly();
  });

  it("C3 결정 T2 끝 도달이 한 번에 여러 번 와도(빠른 스크롤) 다음 묶음을 한 번만 붙여 같은 회차가 두 번 보이지 않는다", async () => {
    const app = await login(ME, { manyPast: true });
    await openSchedule(app);
    await scrollToEnd(app, 3);
    await app.lib.waitFor(() => expect(rowTexts(app, DATE.O1)).toHaveLength(1), {
      timeout: 3000,
    });
    await scrollToEnd(app, 2);
    await flush(app);
    for (const date of [DATE.O8, DATE.O7, DATE.O1]) expect(rowTexts(app, date)).toHaveLength(1);
    expectReadOnly();
  });
});

describe("#179 완료 조건 4 줄마다 날짜·요일·시각·트레이너·1:1/그룹·보강·상태 배지 — SCH-09, 결정 T3", () => {
  it("C4 SCH-09 1:1 줄: 11/26(목) 오후 7:00, 한소리, '1:1'", async () => {
    const app = await login(ME);
    await openSchedule(app);
    const text = row(app, DATE.N26);
    expect(text).toMatch(time(19, 0));
    expect(text).toContain(TRAINER_NAME);
    expect(text).toContain("1:1");
    expect(text).not.toContain("그룹");
  });

  it("C4 SCH-09 그룹 줄: 11/21(토) 오후 7:00, 윤가람, '그룹', 내 출결 '출석'(같은 반 다른 학생의 '결석'은 없다)", async () => {
    const app = await login(ME);
    await openSchedule(app);
    const text = row(app, DATE.N21);
    expect(text).toMatch(time(19, 0));
    expect(text).toContain(TRAINER2_NAME);
    expect(text).toContain("그룹");
    expect(text).toContain("출석");
    expect(text).not.toContain("결석");
    expect(text).not.toContain(NICK[OTHER]);
  });

  it.each([
    ["출석", DATE.N16, "출석"],
    ["결석", DATE.N18, "결석"],
    ["사전 취소(학생, canceled_by student)", DATE.N19, "사전 취소"],
    ["출결 전(끝났는데 미체크, 결정 T3)", DATE.N20, "출결 전"],
    ["보강(내 출결 makeup)", DATE.N14, "보강"],
  ])("C4 ATT-05 지난 회차 상태 배지 %s", async (_label, date, badge) => {
    const app = await login(ME);
    await openSchedule(app);
    expect(row(app, date)).toContain(badge);
  });

  it("C4 결정 T3 끝난 시각 = 지금인 미체크 회차(11/23 11:00)는 '출결 전', 진행 중 회차(11:30)는 '출결 전'이 아니다", async () => {
    const app = await login(ME);
    await openSchedule(app);
    expect(row(app, DATE.N23, time(11, 0))).toContain("출결 전");
    expect(row(app, DATE.N23, time(11, 30))).not.toContain("출결 전");
  });

  it("C4 SCH-09 #178 트레이너가 취소한 회차(11/25: canceled, pre_canceled·trainer)는 '취소됨'이고 '사전 취소'가 아니다", async () => {
    const app = await login(ME);
    await openSchedule(app);
    const text = row(app, DATE.N25);
    expect(text).toContain("취소됨");
    expect(text).not.toContain("사전 취소");
  });

  it("C4 SCH-08 보강 회차(11/28 kind makeup)에 '보강'이 보이고 정기 회차(11/26)에는 없다", async () => {
    const app = await login(ME);
    await openSchedule(app);
    const text = row(app, DATE.N28);
    expect(text).toContain("보강");
    expect(text).toMatch(time(14, 0));
    expect(row(app, DATE.N26)).not.toContain("보강");
  });
});

// ===========================================================================
// 트레이너 칩 (완료 조건 5)
// ===========================================================================

describe("#179 완료 조건 5 트레이너 칩으로 거르고, 숙제·일정 보기를 오가도 유지 — SCH-09, 결정 T1", () => {
  it("C5 SCH-09 칩 '전체'·'한소리'·'윤가람'. '윤가람'을 누르면 그룹 회차(11/21·11/23 19:00)만, '전체'면 모두", async () => {
    const app = await login(ME);
    await openSchedule(app);
    expect(selected(exactButton(app, "전체"))).toBe(true);
    exactButton(app, TRAINER_NAME);
    await press(app, exactButton(app, TRAINER2_NAME));
    await app.lib.waitFor(() => expect(allText(app)).not.toContain(DATE.N26), { timeout: 3000 });
    expect(selected(exactButton(app, TRAINER2_NAME))).toBe(true);
    expect(rowTexts(app, DATE.N21)).toHaveLength(1);
    expect(rowTexts(app, DATE.N23)).toHaveLength(1);
    for (const date of [DATE.N14, DATE.N16, DATE.N18, DATE.N19, DATE.N20, DATE.N25, DATE.N28])
      expect(allText(app)).not.toContain(date);
    await press(app, exactButton(app, "전체"));
    await app.lib.waitFor(() => expect(rowTexts(app, DATE.N26)).toHaveLength(1), {
      timeout: 3000,
    });
  });

  it("C5 결정 T1 일정에서 고른 칩('윤가람')은 숙제 보기로 가도, 다시 일정으로 와도 그대로다", async () => {
    const app = await login(ME);
    await openSchedule(app);
    await press(app, exactButton(app, TRAINER2_NAME));
    await press(app, exactButton(app, "숙제"));
    await app.screen.findByText(new RegExp(esc(HW_TITLE.C)), {}, { timeout: 3000 });
    expect(selected(exactButton(app, TRAINER2_NAME))).toBe(true);
    expect(app.screen.queryByText(new RegExp(esc(HW_TITLE.A)))).toBeNull();
    await press(app, exactButton(app, "일정"));
    await waitSchedule(app);
    expect(selected(exactButton(app, TRAINER2_NAME))).toBe(true);
    expect(allText(app)).not.toContain(DATE.N26);
    expect(rowTexts(app, DATE.N21)).toHaveLength(1);
  });

  it("C5 결정 T1 숙제 보기에서 고른 칩('한소리')도 일정 보기에서 그대로 거른다", async () => {
    const app = await login(ME);
    await openLessonsTab(app);
    await press(app, exactButton(app, TRAINER_NAME));
    await press(app, exactButton(app, "일정"));
    await waitSchedule(app);
    expect(selected(exactButton(app, TRAINER_NAME))).toBe(true);
    expect(allText(app)).not.toContain(DATE.N21);
    expect(rowTexts(app, DATE.N26)).toHaveLength(1);
  });
});

// ===========================================================================
// 빈 화면·오류 (완료 조건 6)
// ===========================================================================

describe("#179 완료 조건 6 빈 안내와 다시 시도 — SCH-09", () => {
  it("C6 SCH-09 회차가 하나도 없고 일정 대기 수강권이 있으면 '트레이너가 일정을 입력하면 …' 빈 안내", async () => {
    const app = await login(ME, { noSessions: true });
    await press(app, tab(app, "레슨"));
    await press(app, exactButton(app, "일정"));
    await app.lib.waitFor(
      () => {
        expect(loadingShown(app)).toBe(false);
        expect(allText(app)).toMatch(/일정을 입력하면/);
      },
      { timeout: 3000 },
    );
    expect(preparingShown(app)).toBe(false);
    expect(allText(app)).not.toContain(DATE.N26);
  });

  it("C6 SCH-09 불러오기에 실패하면 오류와 [다시 시도], 누르면 다시 읽어 목록이 보인다", async () => {
    const app = await login(ME);
    await openLessonsTab(app);
    d().failing = (t) => t === "session_attendees" || t === "lesson_sessions";
    await press(app, exactButton(app, "일정"));
    await app.screen.findByText(/불러오지 못했어요/, {}, { timeout: 3000 });
    const retry = buttons(app, new RegExp(RETRY));
    expect(retry.length).toBeGreaterThan(0);
    d().failing = null;
    await press(app, retry[0]);
    await waitSchedule(app);
    expect(rowTexts(app, DATE.N26)).toHaveLength(1);
  });
});

// ===========================================================================
// S-11 열기·내용 (완료 조건 7·8·9)
// ===========================================================================

describe("#179 완료 조건 7 S-04 다가오는 레슨 줄·S-10 줄 → 그 회차 S-11 — SCH-09", () => {
  it("C7 SCH-09 S-04 다가오는 레슨 첫 줄(11/23 오후 7:00 그룹)을 누르면 그 회차 S-11이 열리고 '준비 중' 안내가 없다", async () => {
    const app = await login(ME);
    await press(app, app.screen.getAllByText(new RegExp(esc(DATE.N23)))[0]);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(lessonPath(SS.TODAY_GROUP)), {
      timeout: 3000,
    });
    expect(preparingShown(app)).toBe(false);
    await app.lib.waitFor(() => expect(allText(app)).toContain(GROUP_NAME), { timeout: 3000 });
  });

  it("C7 SCH-09 S-10 줄(11/26)을 누르면 그 회차 S-11, 뒤로 가면 S-10(일정 보기)", async () => {
    const app = await login(ME);
    await openSchedule(app);
    await pressRow(app, DATE.N26);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(lessonPath(SS.NEXT)), {
      timeout: 3000,
    });
    expect(preparingShown(app)).toBe(false);
    await app.lib.waitFor(() => expect(allText(app)).toContain(DATE.N26), { timeout: 3000 });
    await press(app, buttons(app, BACK)[0]);
    await waitSchedule(app);
    expect(selected(exactButton(app, "일정"))).toBe(true);
  });

  it("C7 SCH-09 S-10 지난 줄(11/23 11:00)을 누르면 그 회차(진행 중 11:30 아님) S-11", async () => {
    const app = await login(ME);
    await openSchedule(app);
    await pressRow(app, DATE.N23, time(11, 0));
    await app.lib.waitFor(() => expect(pathname(app)).toBe(lessonPath(SS.ENDED_AT_NOW)), {
      timeout: 3000,
    });
  });
});

describe("#179 완료 조건 8 S-11 일시·장소·트레이너·1:1/그룹·보강·내 출결, 학생은 출결을 바꿀 수 없다 — SCH-09, ATT-05", () => {
  it("C8 SCH-09 1:1(11/26): 날짜·요일, 시작~끝(오후 7:00~7:50), 장소(한소리 프로필 레슨 장소), 한소리, '1:1', 보강 아님", async () => {
    const app = await login(ME);
    await openLesson(app, SS.NEXT);
    await app.lib.waitFor(() => expect(allText(app)).toContain(DATE.N26), { timeout: 3000 });
    const text = allText(app);
    expect(text).toMatch(time(19, 0));
    expect(text).toMatch(time(19, 50));
    expect(text).toContain(TRAINER_PLACE);
    expect(text).toContain(TRAINER_NAME);
    expect(text).toContain("1:1");
    expect(text).not.toContain("보강");
    expect(text).not.toContain(GROUP_NAME);
  });

  it("C8 SCH-09 그룹(11/23 19:00): '그룹'과 반 이름, 윤가람, 레슨 장소가 없는 트레이너라 장소 줄이 없다", async () => {
    const app = await login(ME);
    await openLesson(app, SS.TODAY_GROUP);
    await app.lib.waitFor(() => expect(allText(app)).toContain(GROUP_NAME), { timeout: 3000 });
    const text = allText(app);
    expect(text).toContain(DATE.N23);
    expect(text).toMatch(time(19, 0));
    expect(text).toMatch(time(20, 0));
    expect(text).toContain("그룹");
    expect(text).toContain(TRAINER2_NAME);
    expect(text).not.toContain("장소");
    expect(text).not.toContain(TRAINER_PLACE);
    expect(text).not.toMatch(/null|undefined/);
  });

  it("C8 SCH-08 보강 회차(11/28 kind makeup) S-11에 '보강'과 오후 2:00~2:40", async () => {
    const app = await login(ME);
    await openLesson(app, SS.MAKEUP_NEXT);
    await app.lib.waitFor(() => expect(allText(app)).toContain(DATE.N28), { timeout: 3000 });
    const text = allText(app);
    expect(text).toContain("보강");
    expect(text).toMatch(time(14, 0));
    expect(text).toMatch(time(14, 40));
  });

  it.each([
    ["결석", SS.PAST_ABSENT, DATE.N18, "결석"],
    ["출석", SS.PAST_PRESENT, DATE.N16, "출석"],
    ["사전 취소", SS.PAST_STUDENT_CANCELED, DATE.N19, "사전 취소"],
    ["출결 전", SS.PAST_UNCHECKED, DATE.N20, "출결 전"],
    ["취소됨(#178 트레이너 취소)", SS.TRAINER_CANCELED, DATE.N25, "취소됨"],
  ])("C8 ATT-05 내 출결 상태 %s가 보인다", async (_label, sessionId, date, status) => {
    const app = await login(ME);
    await openLesson(app, sessionId);
    await app.lib.waitFor(() => expect(allText(app)).toContain(date), { timeout: 3000 });
    expect(allText(app)).toContain(status);
  });

  it("C8 ATT-05 학생은 출결을 바꿀 수 없다: S-11에 출결 체크 버튼이 없고 데이터 쓰기·rpc·서버 함수 호출이 없다", async () => {
    const app = await login(ME);
    await openLesson(app, SS.PAST_UNCHECKED);
    await app.lib.waitFor(() => expect(allText(app)).toContain(DATE.N20), { timeout: 3000 });
    expect(buttons(app, /출석|결석|출결|보강 처리/)).toHaveLength(0);
    expectReadOnly();
  });
});

describe("#179 완료 조건 9 S-11 '이 회차 숙제' → S-14, 없으면 안내 — HW-01", () => {
  it("C9 HW-01 11/16 회차 S-11에 그 회차에서 받은 숙제(HW_A)가 보이고 누르면 S-14(/homework/<id>)", async () => {
    const app = await login(ME);
    await openLesson(app, SS.PAST_PRESENT);
    await app.screen.findByText(/이 회차 숙제/, {}, { timeout: 3000 });
    const hw = await app.screen.findByText(new RegExp(esc(HW_TITLE.A)), {}, { timeout: 3000 });
    expect(allText(app)).not.toContain(HW_TITLE.C);
    expect(allText(app)).not.toMatch(S11.noHomework);
    await press(app, hw);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(routeFor(HW_ROUTE, HW.A)), {
      timeout: 3000,
    });
    expect(preparingShown(app)).toBe(false);
  });

  it("C9 HW-01 숙제가 없는 회차(11/18)는 '이 회차에 받은 숙제가 없어요'", async () => {
    const app = await login(ME);
    await openLesson(app, SS.PAST_ABSENT);
    await app.screen.findByText(S11.noHomework, {}, { timeout: 3000 });
    expect(allText(app)).not.toContain(HW_TITLE.A);
    expect(allText(app)).not.toContain(HW_TITLE.C);
  });
});

// ===========================================================================
// #178 변경 반영 (완료 조건 10)
// ===========================================================================

/** #178 계약: 시간 변경 = 같은 회차의 starts_at·ends_at, 트레이너 취소 = 회차 canceled + 참여 행 pre_canceled·trainer */
function trainerChanges() {
  const sessions = d().tables.lesson_sessions ?? [];
  const next = sessions.find((s) => s.id === SS.NEXT) as Row;
  next.starts_at = kst("2026-11-27T20:00:00");
  next.ends_at = kst("2026-11-27T20:50:00");
  const group = sessions.find((s) => s.id === SS.TODAY_GROUP) as Row;
  group.status = "canceled";
  const mine = (d().tables.session_attendees ?? []).find(
    (a) => a.session_id === SS.TODAY_GROUP && a.student_id === ME,
  ) as Row;
  mine.attendance = "pre_canceled";
  mine.canceled_by = "trainer";
}

describe("#179 완료 조건 10 트레이너가 시간을 바꾸거나 취소하면(#178) 다시 열었을 때 바뀐 값 — SCH-09", () => {
  it("C10 SCH-09 S-10: 11/26 회차가 11/27(금) 오후 8:00으로, 오늘 19:00 그룹 회차가 '취소됨'으로 보인다(탭을 다시 열면)", async () => {
    const app = await login(ME);
    await openSchedule(app);
    expect(row(app, DATE.N23, time(19, 0))).not.toContain("취소됨");
    await press(app, tab(app, "홈"));
    trainerChanges();
    await press(app, tab(app, "레슨"));
    if (!selected(exactButton(app, "일정"))) await press(app, exactButton(app, "일정"));
    await waitSchedule(app);
    await app.lib.waitFor(() => expect(rowTexts(app, DATE.N27)).toHaveLength(1), {
      timeout: 3000,
    });
    expect(row(app, DATE.N27)).toMatch(time(20, 0));
    expect(allText(app)).not.toContain(DATE.N26);
    expect(row(app, DATE.N23, time(19, 0))).toContain("취소됨");
  });

  it("C10 SCH-09 S-10 → S-11에서 뒤로 돌아오면 다시 읽어 바뀐 시간(11/27 오후 8:00)과 '취소됨'이 보인다(docs/design.md #179 진입·전환)", async () => {
    const app = await login(ME);
    await openSchedule(app);
    await pressRow(app, DATE.N26);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(lessonPath(SS.NEXT)), {
      timeout: 3000,
    });
    trainerChanges();
    await press(app, buttons(app, BACK)[0]);
    await waitSchedule(app);
    expect(selected(exactButton(app, "일정"))).toBe(true);
    await app.lib.waitFor(() => expect(rowTexts(app, DATE.N27)).toHaveLength(1), {
      timeout: 3000,
    });
    expect(row(app, DATE.N27)).toMatch(time(20, 0));
    expect(allText(app)).not.toContain(DATE.N26);
    expect(row(app, DATE.N23, time(19, 0))).toContain("취소됨");
  });

  it("C10 SCH-09 S-11: 시간이 바뀐 회차를 다시 열면 11/27(금) 오후 8:00~8:50, 취소된 회차는 '취소됨'", async () => {
    const app = await login(ME);
    await openLesson(app, SS.NEXT);
    await app.lib.waitFor(() => expect(allText(app)).toContain(DATE.N26), { timeout: 3000 });
    await press(app, buttons(app, BACK)[0]);
    trainerChanges();
    await openLesson(app, SS.NEXT);
    await app.lib.waitFor(() => expect(allText(app)).toContain(DATE.N27), { timeout: 3000 });
    expect(allText(app)).toMatch(time(20, 0));
    expect(allText(app)).toMatch(time(20, 50));
    expect(allText(app)).not.toContain(DATE.N26);
    await press(app, buttons(app, BACK)[0]);
    await openLesson(app, SS.TODAY_GROUP);
    await app.lib.waitFor(() => expect(allText(app)).toContain("취소됨"), { timeout: 3000 });
  });
});

// ===========================================================================
// 볼 수 있는 회차 (완료 조건 11)
// ===========================================================================

describe("#179 완료 조건 11 학생은 자기 참여 행이 있는 회차만 연다 — SCH-09, erd 4장", () => {
  it("C11 SCH-09 다른 학생의 회차 id(STRANGER 11/27)로 S-11을 열면 '볼 수 없는 레슨이에요', 그 회차 정보는 없다", async () => {
    const app = await login(ME);
    await openLesson(app, SS.STRANGER_SESSION);
    await app.screen.findByText(S11.forbidden, {}, { timeout: 3000 });
    expect(allText(app)).not.toContain(DATE.N27);
    expect(allText(app)).not.toContain(NICK[STRANGER]);
    expectReadOnly();
  });

  it("C11 SCH-09 없는 회차 id도 같은 '볼 수 없는 레슨이에요'", async () => {
    const app = await login(ME);
    await openLesson(app, id(9999));
    await app.screen.findByText(S11.forbidden, {}, { timeout: 3000 });
  });

  it("C11 ATT-05 같은 그룹 회차(11/21)의 S-11에는 내 출결(출석)만, 같은 반 다른 학생의 이름·출결(결석)은 없다", async () => {
    const app = await login(ME);
    await openLesson(app, SS.PAST_GROUP);
    await app.lib.waitFor(() => expect(allText(app)).toContain(DATE.N21), { timeout: 3000 });
    const text = allText(app);
    expect(text).toContain("출석");
    expect(text).not.toContain("결석");
    expect(text).not.toContain(NICK[OTHER]);
  });
});

// ===========================================================================
// 학생 사전 취소 (완료 조건 12, P1 A)
// ===========================================================================

describe("#179 완료 조건 12 (P1 A) S-11에 취소 버튼 대신 '트레이너에게 채팅으로' 안내 — SCH-05", () => {
  it.each([
    ["24시간보다 많이 남은 회차(11/26)", SS.NEXT, DATE.N26],
    ["24시간 안의 회차(오늘 19:00)", SS.TODAY_GROUP, DATE.N23],
  ])(
    "C12 SCH-05 %s: 취소 버튼이 없고 '레슨을 취소하려면 트레이너에게 채팅으로 …' 안내",
    async (_l, sessionId, date) => {
      const app = await login(ME);
      await openLesson(app, sessionId);
      await app.lib.waitFor(() => expect(allText(app)).toContain(date), { timeout: 3000 });
      expect(allText(app)).toMatch(S11.chatGuide);
      // 안내 줄 자체가 채팅으로 가는 버튼이어도 된다. 그 밖에 "취소"가 든 버튼은 없다
      expect(buttons(app, /^(?!.*채팅).*취소/)).toHaveLength(0);
      expectReadOnly();
    },
  );
});
