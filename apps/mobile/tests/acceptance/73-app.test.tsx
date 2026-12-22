// #73 트레이너 출결 체크 인수 테스트(QA) — 렌더 테스트. 완료 조건 C1~C4.
// 근거: 이슈 #73 완료 조건 C, docs/screens.md T-07·T-08·T-12·T-13·S-04, docs/decisions.md 2026-12-09 #73 (1)(3),
//   docs/design.md 3장 상태 배지('일정 대기'·'미체크'·'사전 취소')·T-06·T-12, #63 C14(재결제 배너 "1회 남았어요").
//
// T-07·T-08·T-13은 디자인(아트보드)이 아직 없다. 그래서 문구·배치는 단정하지 않고 상태·흐름·데이터·쓰기로 본다.
//   단정하는 글자는 문서·이슈에 있는 것뿐이다: 출결 값 "출석"·"결석"·"보강"·"사전 취소"(screens T-13·ATT-01),
//   "일정 대기"(design 3장 배지), "본인인증 정보 없음"(팀장 결정 2026-12-08 (8)), "준비 중"(T-14·T-20 자리. T-09는 #82에서 연결),
//   권한 없음 "볼 수 없"(#63·#71과 같은 모양), 로딩 '불러오는 중'(스켈레톤 라벨), 오류 [다시 시도], T-06 섹션 제목(#49 아트보드).
//   디자인 뒤 판정 때 아트보드 문구 검사를 더한다.
//
// 서버 함수: 앱은 supabase-js `functions.invoke("check-attendance", { body })`로 부른다.
//   body = { session_id, records: [{ student_id, attendance: "present" | "absent" | "makeup" }] }
//   (계약은 supabase/tests/acceptance/73-fixture.ts 머리말과 같다. 그 판정은 73-attendance-function.test.ts)
//   대역은 성공하면 서버처럼 표를 바꾼다(참여 행 출결·차감, 수강권 남은 횟수 1 감소, 0이면 ended·used_up).
//   이름이 다르면 실제 Supabase처럼 실패한다(404).
// 표에는 "로그인한 트레이너에게 RLS가 보여 주는 행"만 둔다(#63·#71과 같다). 개인정보 행(user_private_profiles)은
//   끝나지 않은 수강권이 있는 학생 것만 있다(AUTH-09 정책. 수강권이 모두 끝난 학생 것은 RLS가 숨긴다).
//
// 화면을 찾는 방법(개발에게 드리는 계약, #63·#71과 같은 것은 생략)
//   - T-13은 T-12와 T-06의 [출결 체크](글자 "출결 체크" 하나만 든 요소)로 연다. 주소는 정하지 않는다:
//     테스트가 한 번 열어 본 주소에서 회차 id를 바꿔 다른 회차(시작 전·취소·남의 회차)를 연다.
//   - T-13 학생 줄: 학생 닉네임 다음(다음 학생 닉네임 전까지)에 고를 값이 글자 하나만 든 요소("출석"·"결석"·"보강")로 있다.
//     누르면 고른다. 고른 값은 그 요소나 조상의 accessibilityState.checked/selected로 알린다.
//     기록할 수 없는 학생(사전 취소·이미 기록함)과 기록할 수 없는 회차에는 고를 값 요소가 없다(상태 글자·배지만).
//   - T-13 저장 버튼: role "button", 이름에 "저장"·"기록"·"완료" 중 하나. 저장 중·못 누를 때 accessibilityState.disabled 또는 busy
//   - T-07: 트레이너 하단 탭 "학생". 학생 줄의 닉네임을 누르면 T-08. T-08 주소도 테스트가 열어 본 주소에서 학생 id를 바꾼다
//   - T-08 자리 버튼: "환불 처리"가 든 글자(일정 입력·수정은 #82에서 T-09로, 보강 만들기는 #178에서 T-14로 연결)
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
const MISSING = id(999);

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
    link_slug: "qa73-me",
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
      storage_key: "qa73-dummy-501",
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

/** 서버 함수 대역이 서버처럼 표를 바꾼다(73-attendance-function.test.ts가 실제 규칙을 판정한다) */
function mockApplyCheck(t: Tables, body: unknown): string | null {
  const b = body as { session_id?: string; records?: { student_id: string; attendance: string }[] };
  if (!b || typeof b.session_id !== "string" || !Array.isArray(b.records) || !b.records.length)
    return "invalid_request";
  const session = (t.lesson_sessions ?? []).find((s) => s.id === b.session_id);
  if (!session || session.trainer_id !== ME) return "not_found";
  if (
    session.status !== "scheduled" ||
    new Date(session.starts_at as string).getTime() > Date.now()
  )
    return "not_recordable";
  const allowed = session.kind === "makeup" ? ["makeup", "absent"] : ["present", "absent"];
  const rows = b.records.map((r) =>
    (t.session_attendees ?? []).find(
      (a) => a.session_id === b.session_id && a.student_id === r.student_id,
    ),
  );
  for (const [i, r] of b.records.entries()) {
    if (!allowed.includes(r.attendance)) return "invalid_attendance";
    if (!rows[i]) return "invalid_request";
    if (rows[i]?.attendance !== "none") return "already_recorded";
  }
  for (const [i, r] of b.records.entries()) {
    const row = rows[i] as Row;
    const tk = (t.tickets ?? []).find((x) => x.id === row.ticket_id) as Row;
    const left = (tk.remaining_sessions as number) - 1;
    Object.assign(row, {
      attendance: r.attendance,
      deducted: true,
      session_amount: 40_000,
      checked_at: new Date().toISOString(),
    });
    Object.assign(
      tk,
      left === 0
        ? { remaining_sessions: 0, status: "ended", end_reason: "used_up" }
        : { remaining_sessions: left },
    );
    if (left === 1)
      (t.notifications ??= []).push({
        id: id(900 + (t.notifications?.length ?? 0)),
        user_id: r.student_id,
        type: "ticket_one_left",
        payload: { ticket_id: tk.id },
        read_at: null,
        created_at: new Date().toISOString(),
      });
  }
  return null;
}

// ---------------------------------------------------------------------------
// 테스트 대역 (#63·#71과 같은 구조, functions.invoke를 더함)
// ---------------------------------------------------------------------------

const TEST_SUPABASE_URL = "https://qa73testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa73_test_key";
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
const DOUBLES_KEY = "__qa73_doubles__";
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
          access_token: "qa73-access-token",
          refresh_token: "qa73-refresh-token",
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
                  id: "qa73",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa73testref.supabase.co/auth/v1/authorize?provider=kakao",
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
          error: { message: "QA 대역: #73은 rpc를 쓰지 않는다", code: "PGRST202" },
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
            if (name !== "check-attendance") return httpError(404, "not_found");
            const failure = mockApplyCheck(s.tables, options?.body);
            if (failure) return httpError(409, failure);
            return { data: { ok: true }, error: null };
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
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa73-auth-code`,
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
const LOADING_LABEL = "불러오는 중";
const loadingShown = (app: App) => app.screen.queryAllByLabelText(LOADING_LABEL).length > 0;
function tab(app: App, label: string) {
  return app.screen.getByRole("tab", { name: label });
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
async function openRoute(app: App, url: string) {
  await app.lib.act(async () => {
    app.lib.testRouter.push(url as never);
  });
  await flush(app);
}
/** 선택 상태: 그 글자 요소나 조상의 accessibilityState.checked/selected */

// ---------------------------------------------------------------------------
// #73 화면 읽기 도우미
// ---------------------------------------------------------------------------

const RETRY = "다시 시도";
const KAKAO_LABEL = "카카오로 시작하기";
const T06 = {
  today: "오늘의 레슨",
  attendance: "출결 체크가 필요한 회차",
  waiting: "일정 입력이 필요한 학생",
};
const ATTENDANCE_LABELS = ["출석", "결석", "보강"] as const;
const SAVE_NAME = /저장|기록|완료/;
const STUDENT_NAMES = Object.values(NICK);

/** 요소 자신이 가진 글자 */
const own = (n: Node) =>
  n.children
    .filter((c): c is string => typeof c === "string")
    .join("")
    .trim();
function textNodes(app: App): Node[] {
  return allNodes(app).filter((n) => own(n).length > 0);
}
/**
 * 학생 줄의 고를 값 요소: 닉네임 요소 다음(다음 학생 닉네임 전까지)에 글자가 정확히 label인 요소.
 * 닉네임이 머리(1:1 회차 정보)에도 나오면, 뒤에 고를 값이 붙은 쪽을 쓴다.
 */
function optionNodes(app: App, name: string, label: string): Node[] {
  const nodes = textNodes(app);
  const out: Node[] = [];
  nodes.forEach((n, i) => {
    if (own(n) !== name) return;
    for (const m of nodes.slice(i + 1)) {
      if (STUDENT_NAMES.includes(own(m))) break;
      if (own(m) === label) {
        out.push(m);
        break;
      }
    }
  });
  return out;
}
function option(app: App, name: string, label: string): Node {
  const found = optionNodes(app, name, label);
  if (!found.length) throw new Error(`${name} 줄에 고를 값 "${label}"이 없다`);
  return found[found.length - 1] as Node;
}
const hasOption = (app: App, name: string, label: string) =>
  optionNodes(app, name, label).length > 0;
/** 선택 상태: 그 요소나 조상의 accessibilityState.checked/selected */
function selected(node: Node): boolean {
  for (let n: Node | null = node; n; n = n.parent) {
    const st = n.props.accessibilityState as { checked?: unknown; selected?: unknown } | undefined;
    if (st && (st.checked !== undefined || st.selected !== undefined))
      return st.checked === true || st.selected === true;
  }
  throw new Error(`"${own(node)}"에 선택 상태(accessibilityState.checked/selected)가 없다`);
}
function saveButtons(app: App) {
  return app.screen.queryAllByRole("button", { name: SAVE_NAME });
}
function isDisabledButton(node: unknown): boolean {
  for (let n: Node | null = node as Node; n; n = n.parent) {
    const st = n.props.accessibilityState as { disabled?: boolean; busy?: boolean } | undefined;
    if (st?.disabled || st?.busy) return true;
    if (n.props.disabled === true) return true;
  }
  return false;
}
const enabledSave = (app: App) => saveButtons(app).filter((b) => !isDisabledButton(b));
/** 글자가 정확히 "출결 체크"인 요소 */
const checkButtons = (app: App) => app.screen.queryAllByText("출결 체크", { exact: true });
const pathname = (app: App) => app.router.getPathname();
const anyAttendanceOption = (app: App) =>
  STUDENT_NAMES.some((n) => ATTENDANCE_LABELS.some((l) => hasOption(app, n, l)));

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
  await app.screen.findByText(T06.today, {}, { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  return app;
}
async function settle(app: App) {
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
/** T-12(회차 상세) */
async function openSession(app: App, sid: string) {
  await openRoute(app, sessionRoute(sid));
  await settle(app);
}
/** T-12의 [출결 체크]로 T-13 */
async function openCheckFromSession(app: App, sid: string) {
  await openSession(app, sid);
  const buttons = await app.screen.findAllByText("출결 체크", { exact: true }, { timeout: 3000 });
  await press(app, buttons[0]);
  await app.lib.waitFor(() => expect(pathname(app)).not.toBe(sessionRoute(sid)), {
    timeout: 3000,
  });
  await settle(app);
}
/** 한 번 열어 본 T-13 주소에서 회차 id만 바꿔 연다 */
async function openCheckDirect(app: App, sid: string) {
  await openCheckFromSession(app, SS.PAST_S1);
  const url = pathname(app);
  if (!url.includes(SS.PAST_S1)) throw new Error(`T-13 주소에 회차 id가 없다: ${url}`);
  await app.lib.act(async () => app.lib.testRouter.back());
  await flush(app);
  await openRoute(app, url.replace(SS.PAST_S1, sid));
  await settle(app);
}
async function choose(app: App, name: string, label: string) {
  await app.lib.waitFor(() => expect(hasOption(app, name, label)).toBe(true), { timeout: 3000 });
  await press(app, option(app, name, label));
}
async function save(app: App) {
  const buttons = enabledSave(app);
  if (!buttons.length) throw new Error("누를 수 있는 저장 버튼(저장·기록·완료)이 없다");
  await press(app, buttons[0]);
}
const recordsOf = (i: number) =>
  ((d().invokes[i]?.body as { records?: { student_id: string; attendance: string }[] })?.records ??
    []) as { student_id: string; attendance: string }[];
const byStudent = (records: { student_id: string; attendance: string }[]) =>
  Object.fromEntries(records.map((r) => [r.student_id, r.attendance]));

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
// C1 T-13 출결 체크
// ===========================================================================

describe("#73 C1 T-13 출결 체크 — ATT-01, ATT-02, ATT-03 (screens T-13, 결정 2026-12-09 (1)(3))", () => {
  it("ATT-01 1:1 일반 회차: 학생 줄에 출석·결석(보강 없음), 고르면 선택 표시, 저장하면 check-attendance를 한 번 부른다", async () => {
    const app = await loginToTrainerHome();
    await openCheckFromSession(app, SS.PAST_S1);
    await choose(app, "민트초코", "결석");
    expect(hasOption(app, "민트초코", "출석")).toBe(true);
    expect(hasOption(app, "민트초코", "보강")).toBe(false);
    expect(selected(option(app, "민트초코", "결석"))).toBe(true);
    expect(selected(option(app, "민트초코", "출석"))).toBe(false);
    await press(app, option(app, "민트초코", "출석"));
    expect(selected(option(app, "민트초코", "출석"))).toBe(true);
    await save(app);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1));
    expect(d().invokes[0]).toEqual({
      name: "check-attendance",
      body: { session_id: SS.PAST_S1, records: [{ student_id: S.S1, attendance: "present" }] },
    });
  });

  it("ATT-01 보강 회차: 보강·결석만(출석 없음), 보강으로 기록한다", async () => {
    const app = await loginToTrainerHome();
    await openCheckFromSession(app, SS.MAKEUP_NP);
    await choose(app, "무지개", "보강");
    expect(hasOption(app, "무지개", "결석")).toBe(true);
    expect(hasOption(app, "무지개", "출석")).toBe(false);
    await save(app);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1));
    expect(byStudent(recordsOf(0))).toEqual({ [S.NP]: "makeup" });
  });

  it("ATT-01 ATT-03 그룹 회차(시작했고 아직 안 끝남): 사전 취소 학생은 '사전 취소'로 표시되고 고를 수 없다, 나머지 둘을 한 번에 기록", async () => {
    const app = await loginToTrainerHome();
    await openCheckFromSession(app, SS.ONGOING_GROUP);
    await app.lib.waitFor(() => expect(hasOption(app, "새벽감성", "출석")).toBe(true), {
      timeout: 3000,
    });
    expect(rowOf(app, "여름밤")).toContain("사전 취소");
    expect(hasOption(app, "여름밤", "출석")).toBe(false);
    expect(hasOption(app, "여름밤", "결석")).toBe(false);
    await choose(app, "새벽감성", "출석");
    await choose(app, "봄바람", "결석");
    await save(app);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1));
    expect(d().invokes[0]?.name).toBe("check-attendance");
    expect((d().invokes[0]?.body as { session_id: string }).session_id).toBe(SS.ONGOING_GROUP);
    expect(byStudent(recordsOf(0))).toEqual({ [S.G1]: "present", [S.G2]: "absent" });
  });

  it("ATT-03 저장 중: 저장 버튼을 다시 누를 수 없고(disabled·busy) 서버 함수는 한 번만 불린다", async () => {
    const app = await loginToTrainerHome();
    await openCheckFromSession(app, SS.PAST_S1);
    await choose(app, "민트초코", "출석");
    d().invokeHold = deferred();
    const button = enabledSave(app)[0];
    if (!button) throw new Error("저장 버튼이 없다");
    await press(app, button);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1));
    const now = saveButtons(app);
    expect(now.length === 0 || now.every((b) => isDisabledButton(b))).toBe(true);
    for (const b of now) await press(app, b);
    expect(d().invokes).toHaveLength(1);
    await app.lib.act(async () => d().invokeHold?.resolve());
    await flush(app);
  });

  it("ATT-03 저장 실패: 같은 화면에 남고 고른 값이 그대로이며, 다시 저장할 수 있다", async () => {
    const app = await loginToTrainerHome();
    await openCheckFromSession(app, SS.PAST_S1);
    const t13 = pathname(app);
    await choose(app, "민트초코", "결석");
    d().invokeFail = true;
    await save(app);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1));
    await flush(app);
    // 오류를 알린다(화면 글자나 알림 창). 문구는 디자인이 정한다
    const alerted = alertSpies.some((s) => s.mock.calls.length > 0);
    expect(alerted || /못했|실패|다시/.test(allText(app))).toBe(true);
    expect(pathname(app)).toBe(t13);
    expect(selected(option(app, "민트초코", "결석"))).toBe(true);
    d().invokeFail = false;
    await save(app);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(2));
    expect(byStudent(recordsOf(1))).toEqual({ [S.S1]: "absent" });
  });

  it("ATT-03 이미 기록한 회차는 읽기 전용: 학생마다 기록한 값이 보이고 고를 값·누를 수 있는 저장 버튼이 없다", async () => {
    const app = await loginToTrainerHome();
    await openCheckDirect(app, SS.CHECKED_GROUP);
    await app.lib.waitFor(() => expect(allText(app)).toContain("봄바람"), { timeout: 3000 });
    expect(rowOf(app, "새벽감성")).toContain("출석");
    expect(rowOf(app, "봄바람")).toContain("결석");
    expect(rowOf(app, "새벽감성")).not.toContain("결석");
    expect(rowOf(app, "봄바람")).not.toContain("출석");
    expect(enabledSave(app)).toHaveLength(0);
    expect(d().invokes).toEqual([]);
  });

  it.each([
    ["시작 전 회차(11/26)", SS.FUTURE_S1],
    ["취소된 회차(11/19)", SS.CANCELED_S1],
  ])("ATT-03 %s는 기록할 수 없다: 고를 값·누를 수 있는 저장 버튼이 없다", async (_n, sid) => {
    const app = await loginToTrainerHome();
    await openCheckDirect(app, sid);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/민트초코|취소|시작/), {
      timeout: 3000,
    });
    expect(anyAttendanceOption(app)).toBe(false);
    expect(enabledSave(app)).toHaveLength(0);
    expect(d().invokes).toEqual([]);
  });

  it("ATT-03 권한 없음: 남의 회차 id(RLS로 0행)로 열면 '볼 수 없' 상태, 고를 값·저장 없음", async () => {
    const app = await loginToTrainerHome();
    await openCheckDirect(app, MISSING);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/볼 수 없/), { timeout: 3000 });
    expect(anyAttendanceOption(app)).toBe(false);
    expect(enabledSave(app)).toHaveLength(0);
  });

  it("ATT-06 수정 안내 문구('정산 확정 전까지 고칠 수 있다')가 없다 (결정 2026-12-09 (3))", async () => {
    const app = await loginToTrainerHome();
    await openCheckFromSession(app, SS.PAST_S1);
    await app.lib.waitFor(() => expect(hasOption(app, "민트초코", "출석")).toBe(true));
    expect(allText(app)).not.toMatch(/정산 확정|고칠 수 있/);
  });

  it("ATT-03 T-12 [출결 체크]는 시작한 회차(끝나기 전 포함)에만 보이고, 시작 전·취소 회차에는 없다", async () => {
    const app = await loginToTrainerHome();
    await openSession(app, SS.ONGOING_GROUP);
    await app.lib.waitFor(() => expect(checkButtons(app).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    await app.lib.act(async () => app.lib.testRouter.back());
    await flush(app);
    await openSession(app, SS.FUTURE_S1);
    await app.lib.waitFor(() => expect(allText(app)).toContain("민트초코"), { timeout: 3000 });
    expect(checkButtons(app)).toHaveLength(0);
    await app.lib.act(async () => app.lib.testRouter.back());
    await flush(app);
    await openSession(app, SS.CANCELED_S1);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/취소/), { timeout: 3000 });
    expect(checkButtons(app)).toHaveLength(0);
  });

  it("ATT-03 T-06 '출결 체크가 필요한 회차'의 [출결 체크]는 그 회차의 T-13을 연다", async () => {
    const app = await loginToTrainerHome();
    const section = between(app, T06.attendance, null);
    expect(section).toMatch(/11월 20일/);
    // 11월 20일 줄 다음의 첫 [출결 체크]
    const nodes = textNodes(app);
    const start = nodes.findIndex((n) => /11월 20일/.test(own(n)));
    const button = nodes.slice(start).find((n) => own(n) === "출결 체크");
    if (!button) throw new Error("11월 20일 회차 줄에 [출결 체크]가 없다");
    await press(app, button);
    await app.lib.waitFor(() => expect(hasOption(app, "민트초코", "출석")).toBe(true), {
      timeout: 3000,
    });
    expect(pathname(app)).toContain(SS.PAST_S1);
  });

  it("ATT-03 저장하면 뒤의 T-12와 T-06에서 그 회차의 미체크 표시가 사라진다", async () => {
    const app = await loginToTrainerHome();
    const home = pathname(app);
    expect(between(app, T06.attendance, null)).toMatch(/11월 20일/);
    await openSession(app, SS.PAST_S1);
    const t12 = pathname(app);
    expect(allText(app)).toContain("미체크");
    await press(app, (await app.screen.findAllByText("출결 체크", { exact: true }))[0]);
    await choose(app, "민트초코", "출석");
    await save(app);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1));
    await flush(app);
    // 저장 뒤 T-12로 돌아가지 않았으면 뒤로 간다
    if (pathname(app) !== t12) {
      await app.lib.act(async () => app.lib.testRouter.back());
      await flush(app);
    }
    expect(pathname(app)).toBe(t12);
    await app.lib.waitFor(
      () => {
        expect(allText(app)).toContain("민트초코");
        expect(allText(app)).not.toContain("미체크");
        expect(rowOf(app, "민트초코")).toContain("출석");
      },
      { timeout: 3000 },
    );
    await app.lib.act(async () => app.lib.testRouter.back());
    await flush(app);
    expect(pathname(app)).toBe(home);
    await app.lib.waitFor(
      () => {
        const section = between(app, T06.attendance, T06.waiting);
        expect(section).not.toMatch(/11월 20일/);
        expect(section).toMatch(/11월 22일/); // 보강 회차는 아직 미체크
      },
      { timeout: 3000 },
    );
  });
});

// ===========================================================================
// C2 T-07 학생 목록
// ===========================================================================

function tabSelected(app: App, label: string): boolean {
  const node = tab(app, label) as unknown as Node;
  return Boolean((node.props.accessibilityState as { selected?: boolean } | undefined)?.selected);
}
/** 트레이너 탭 "학생"(T-07). 탭이 선택되어야 한다("준비 중" 안내가 아니라) */
async function openStudents(app: App) {
  await press(app, tab(app, "학생"));
  await app.lib.waitFor(() => expect(tabSelected(app, "학생")).toBe(true), { timeout: 3000 });
}

describe("#73 C2 T-07 학생 목록 — PAY-05, PAY-08 (screens T-07)", () => {
  it("PAY-08 수강 중인 학생(끝나지 않은 수강권)만: 남은 횟수, 일정 대기 표시, 그룹 반 소속. 수강권이 모두 끝난 학생은 없다", async () => {
    const app = await loginToTrainerHome();
    await openStudents(app);
    await app.lib.waitFor(() => expect(allText(app)).toContain("가을하늘"), { timeout: 3000 });
    await settle(app);
    const text = allText(app);
    for (const n of ["민트초코", "새벽감성", "봄바람", "여름밤", "가을하늘", "무지개"])
      expect(text).toContain(n);
    expect(text).not.toContain("겨울잠");
    expect(rowOf(app, "민트초코")).toMatch(/(^|\D)2\s*(회|\/)/);
    expect(rowOf(app, "새벽감성")).toMatch(/(^|\D)6\s*(회|\/)/);
    expect(rowOf(app, "새벽감성")).toContain(GC_NAME);
    expect(rowOf(app, "가을하늘")).toContain("일정 대기");
    expect(rowOf(app, "민트초코")).not.toContain("일정 대기");
    expect(rowOf(app, "민트초코")).not.toContain(GC_NAME);
  });

  it("PAY-08 학생을 누르면 T-08(그 학생 상세)", async () => {
    const app = await loginToTrainerHome();
    await openStudents(app);
    await press(app, (await app.screen.findAllByText("민트초코", {}, { timeout: 3000 }))[0]);
    await app.lib.waitFor(() => expect(allText(app)).toContain(PRIVATE[S.S1]?.legal_name), {
      timeout: 3000,
    });
    expect(pathname(app)).toContain(S.S1);
  });

  it("PAY-08 빈 화면: 수강 중인 학생이 없으면 학생 줄이 없고 빈 안내('없어요')", async () => {
    const app = await loginToTrainerHome({ noStudents: true });
    await openStudents(app);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/없어요/), { timeout: 3000 });
    expect(allText(app)).not.toContain("겨울잠");
  });

  it("PAY-08 로딩(300ms 넘으면 스켈레톤)·오류(+ 다시 시도)", async () => {
    const app = await loginToTrainerHome();
    d().failing = () => true;
    await openStudents(app);
    expect(
      await app.screen.findByRole("button", { name: RETRY }, { timeout: 3000 }),
    ).toBeOnTheScreen();
    d().failing = null;
    const gate = deferred();
    d().hold = { match: () => true, gate };
    await press(app, app.screen.getByRole("button", { name: RETRY }));
    await sleep(app, 500);
    expect(loadingShown(app)).toBe(true);
    await app.lib.act(async () => gate.resolve());
    expect(
      (await app.screen.findAllByText("가을하늘", {}, { timeout: 3000 }))[0],
    ).toBeOnTheScreen();
  });
});

// ===========================================================================
// C3 T-08 학생 상세
// ===========================================================================

/** T-07에서 민트초코를 눌러 연 T-08 주소에서 학생 id만 바꿔 연다 */
async function openStudent(app: App, studentId: string) {
  await openStudents(app);
  await press(app, (await app.screen.findAllByText("민트초코", {}, { timeout: 3000 }))[0]);
  await app.lib.waitFor(() => expect(pathname(app)).toContain(S.S1), { timeout: 3000 });
  const url = pathname(app);
  if (studentId !== S.S1) {
    await app.lib.act(async () => app.lib.testRouter.back());
    await flush(app);
    await openRoute(app, url.replace(S.S1, studentId));
  }
  await settle(app);
  return url;
}
const digits = (s: string) => s.replace(/\D/g, "");

describe("#73 C3 T-08 학생 상세 — AUTH-09, PAY-08, ATT-05, HW-11 (screens T-08)", () => {
  it("AUTH-09 PAY-08 ATT-05 HW-11 기본: 실명·생년월일·휴대폰, 수강권(남은 횟수), 고정 일정, 회차별 출결, 숙제 제출 현황", async () => {
    const app = await loginToTrainerHome();
    await openStudent(app, S.S1);
    await app.lib.waitFor(() => expect(allText(app)).toContain("테스트민트"), { timeout: 3000 });
    const text = allText(app);
    expect(text).toContain("민트초코");
    expect(text).toMatch(/2001/);
    expect(digits(text)).toContain("01000000731");
    // 수강권: 남은 횟수 2
    expect(text).toMatch(/(^|\D)2\s*(회|\/)/);
    // 고정 일정: 토요일 오전 9:30 (민트초코 회차에는 토요일·9:30이 없다)
    expect(text).toMatch(/토/);
    expect(text).toMatch(/9:30|9시 30분/);
    // 회차별 출결: 11/20 미체크, 11/19 취소(사전 취소)
    expect(text).toMatch(/11월 20일/);
    expect(text).toMatch(/11월 19일/);
    expect(text).toContain("미체크");
    // 숙제 제출 현황
    expect(text).toContain(HW_TITLE.S1_DONE);
    expect(text).toContain(HW_TITLE.S1_TODO);
    expect(text).toContain("제출됨");
    expect(text).toContain("미제출");
  });

  it("AUTH-09 수강권이 모두 끝난 학생: 개인정보 칸이 없다('본인인증 정보 없음'도 아님), 지난 수강권·출결은 보인다", async () => {
    const app = await loginToTrainerHome();
    await openStudent(app, S.X1);
    await app.lib.waitFor(() => expect(allText(app)).toContain("겨울잠"), { timeout: 3000 });
    const text = allText(app);
    expect(text).not.toContain("본인인증 정보 없음");
    expect(text).toMatch(/10월 10일/);
    expect(d().invokes).toEqual([]);
  });

  it("AUTH-09 끝나지 않은 수강권이 있는데 본인인증 행이 없으면 '본인인증 정보 없음' (팀장 결정 2026-12-08 (8))", async () => {
    const app = await loginToTrainerHome();
    await openStudent(app, S.NP);
    await app.lib.waitFor(() => expect(allText(app)).toContain("본인인증 정보 없음"), {
      timeout: 3000,
    });
    expect(allText(app)).toContain("무지개");
  });

  it("PAY-08 권한 없음: 내 학생이 아닌 id(RLS로 0행)로 열면 '볼 수 없' 상태, 개인정보 없음", async () => {
    const app = await loginToTrainerHome();
    await openStudent(app, MISSING);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/볼 수 없/), { timeout: 3000 });
    expect(allText(app)).not.toContain("테스트");
  });

  it("PAY-08 로딩(스켈레톤)·오류(+ 다시 시도)", async () => {
    const app = await loginToTrainerHome();
    const url = await openStudent(app, S.S1);
    await app.lib.act(async () => app.lib.testRouter.back());
    await flush(app);
    d().failing = () => true;
    await openRoute(app, url);
    expect(
      await app.screen.findByRole("button", { name: RETRY }, { timeout: 3000 }),
    ).toBeOnTheScreen();
    d().failing = null;
    const gate = deferred();
    d().hold = { match: () => true, gate };
    await press(app, app.screen.getByRole("button", { name: RETRY }));
    await sleep(app, 500);
    expect(loadingShown(app)).toBe(true);
    await app.lib.act(async () => gate.resolve());
    await app.lib.waitFor(() => expect(allText(app)).toContain("테스트민트"), { timeout: 3000 });
  });

  // 1:1 정기권의 [일정 입력]/[일정 수정]은 #82에서 T-09로 잇는다(82-app.test.tsx 완료 조건 17).
  // [보강 만들기](T-14)는 #178에서 동작한다(178-app.test.tsx 완료 조건 9·10).
  it("PAY-08 환불 처리(T-20)는 '준비 중'만, 화면이 바뀌지 않고 쓰지 않는다", async () => {
    const app = await loginToTrainerHome();
    await openStudent(app, S.S1);
    await app.lib.waitFor(() => expect(allText(app)).toContain("테스트민트"), { timeout: 3000 });
    await expectPreparing(app, app.screen.getAllByText(/환불 처리/)[0], "테스트민트");
    expect(d().invokes).toEqual([]);
  });
});

// ===========================================================================
// C4 학생 S-04 재결제 배너
// ===========================================================================

describe("#73 C4 트레이너가 기록한 뒤 학생 S-04 재결제 배너 — PAY-07 (#63 C14)", () => {
  async function recordThenStudentHome(s1Remaining: number) {
    const app = await loginToTrainerHome({ s1Remaining });
    await openCheckFromSession(app, SS.PAST_S1);
    await choose(app, "민트초코", "출석");
    await save(app);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1));
    await flush(app);
    const tables = studentView(d().tables, S.S1);
    await stopApp();
    const student = await login(tables, S.S1);
    await student.screen.findByText(/민트초코/, {}, { timeout: 3000 });
    await settle(student);
    return student;
  }
  it("PAY-07 남은 횟수 2 → 기록 → 1: 학생 홈에 '1회 남았어요' 배너", async () => {
    const app = await recordThenStudentHome(2);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/1회 남았어요/), { timeout: 3000 });
  });
  it("PAY-07 남은 횟수 3 → 기록 → 2: 배너가 없다", async () => {
    const app = await recordThenStudentHome(3);
    expect(allText(app)).not.toMatch(/1회 남았어요/);
  });
});
