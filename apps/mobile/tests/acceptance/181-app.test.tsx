// #181 트레이너 주간 캘린더(T-11) 인수 테스트(QA) — 렌더 테스트. 완료 조건 1~9.
// 근거: 이슈 #181 완료 조건, 팀장 결정 T1(월요일 시작)·T2(라이브러리 추가 없음)·T3(탭을 다시 열면 목록으로 시작) 추천안,
//   docs/screens.md T-11("#181 범위"), docs/design.md T-11(#71 목록 줄 규칙), docs/decisions.md 2026-11-21(Asia/Seoul),
//   PRD SCH-09. #178 계약(회차 canceled → "취소됨", kind makeup → "보강", 일정 변경 = 같은 회차의 starts_at·ends_at 변경,
//   서버 함수 manage-session)은 178-app.test.tsx 머리말과 같다.
// 서버·RLS: 새 테이블·정책·서버 함수가 없다(이슈 데이터 변경 "없음"). 완료 조건 8의 RLS 부분(트레이너는 자기 회차만)은
//   기존 supabase/tests/acceptance/32-schedules-attendance-rls.test.ts·63-read-rls.test.ts가 판정한다(회귀).
//   여기서는 대역 표에 다른 트레이너 회차가 섞여 와도 앱이 자기 회차만 그리는지 본다.
// 주 계산 공유 함수(packages/shared time, 일요일·월요일 경계, 연말 주)의 단위 테스트는 개발 몫(이슈 데이터 변경). 여기서는 화면으로 본다.
//
// 디자인(아트보드)이 아직 없다. 단정하는 글자는 이슈·문서에 있는 것과 아래 계약뿐이다.
// 지금 시각은 2026-11-23(월) 08:30 KST = 2026-11-22(일) 23:30 UTC. 기기 시간대는 UTC다 — 기기 시간대로 주를 계산하면
//   지난주(11/16~22)가 보여 실패한다.
//
// 화면을 찾는 방법(개발·디자인에게 드리는 계약. #63·#71·#178과 같은 것은 생략)
//   - 보기 전환: T-11 제목 아래 세그먼트 버튼 "목록"·"주간 캘린더"(accessibilityRole "button", 선택은 accessibilityState.selected,
//     지금 Chips SegmentedControl). 같은 탭 안에서 바꾼다. 캘린더일 때 목록 묶음 제목 "다가오는 레슨"·"지난 레슨"은 없다.
//     불러오기 실패·빈 주에서도 세그먼트는 보인다.
//   - 주 제목: "11월 23일 – 29일"처럼 시작 날짜와 끝 날(달이 바뀌면 "11월 30일 – 12월 6일", 해가 바뀌면 "12월 28일 – 1월 3일").
//     줄표는 –·~·- 중 하나, 앞뒤 공백·줄바꿈은 상관없다. 연도를 붙여도 된다.
//   - 주 이동: role "button", 이름(글자 또는 accessibilityLabel)이 정확히 "이전 주"·"다음 주"·"이번 주". 아이콘만 그려도 이름은 그것.
//     [이번 주]는 이번 주를 보고 있을 때 없거나 disabled(accessibilityState.disabled 또는 disabled prop)다.
//   - 날짜 머리: 그날의 role "header" 요소. 글이나 accessibilityLabel에 "11월 23일" 모양(M월 D일)이 든다(요일·"오늘"을 붙여도 됨).
//     오늘(서울) 날짜 머리의 글이나 accessibilityLabel에는 "오늘"이 든다(목록의 "오늘 · 11월 23일 (월)"과 같은 방식). 다른 주에는
//     "오늘"이 든 날짜 머리가 없다. 주 제목은 role "header"여도 되지만 줄표가 들어 날짜 머리로 보지 않는다.
//   - 회차 카드: role "button" 하나가 한 회차다. 카드의 글(또는 accessibilityLabel)에 시간 "오후 2:00 – 2:50"(design T-11, 시작과 끝이
//     같은 오전/오후면 끝의 오전/오후는 빼도 됨), 1:1이면 학생 닉네임·그룹이면 "반 이름 · n명", "1:1" 또는 "그룹", 보강이면 "보강",
//     취소 회차는 "취소됨", 끝났는데 출결 미체크면 "미체크"가 든다(T-11 목록 줄과 같은 배지 기준). 취소 회차의 시간 글은 흐리다:
//     카드 안의 시간 글까지 opacity < 1이거나, 시간 글 색이 다른 회차 카드의 시간 글 색과 다르다(목록처럼 ink-muted).
//   - 카드가 어느 날인지: 카드의 글·accessibilityLabel에 "M월 D일"이 있으면 그날, 없으면 트리 순서로 카드 앞에 있는 가장 가까운
//     날짜 머리의 날. 그래서 시간 격자로 그리더라도 카드 accessibilityLabel에 날짜를 넣거나, 요일별 세로 목록처럼 날짜 머리 뒤에
//     그날 카드를 둔다. 같은 날 카드는 트리 순서가 시작 시각 순이다.
//   - 한 주 카드는 모두 그린다. 가상 목록(FlatList 등)이면 첫 10개만 그려지므로 쓰지 않거나 initialNumToRender를 넉넉히 둔다
//     (이 테스트의 한 주 카드는 7개 이하).
//   - 회차가 없는 날: 카드가 없다(빈 칸 또는 "레슨 없음"). 그 글에 "없어요"는 쓰지 않는다. 그 주에 회차가 하나도 없으면 "없어요"가 든
//     안내 한 줄(예: "이 주에는 레슨이 없어요", 문구는 디자인).
//   - 불러오기 실패: "불러오지 못했어요"가 든 글과 role "button" "다시 시도". 당겨서 새로고침은 스크롤 요소의 refreshControl.onRefresh(#63).
//   - 회차 카드를 누르면 /session/<회차 id>(T-12, #71). 뒤로 가면 같은 주·주간 캘린더 보기 그대로다.
//   - 결정 T3: 다른 탭에 갔다가 [일정] 탭을 다시 누르면 목록 보기로 시작한다. T-12에서 뒤로 오는 것은 탭을 다시 여는 것이 아니다.
//   - T-12·T-08·T-14 계약(일정 변경 시트, 회차 취소 확인 창, 보강 만들기)은 178-app.test.tsx 머리말 그대로다.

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
// 시각: 2026-11-23(월) 08:30 KST = 2026-11-22(일) 23:30 UTC
// ---------------------------------------------------------------------------

const NOW = Date.parse("2026-11-22T23:30:00Z");
const TODAY = "2026-11-23";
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
// 데이터: 파일럿 트레이너(나)에게 RLS가 보여 주는 행
// ---------------------------------------------------------------------------

const ME = "0f181a0a-0000-4000-8000-0000000qa181";
const ME_NAME = "한소리";
const id = (n: number) => `00000000-0000-4181-8181-${String(n).padStart(12, "0")}`;

const S = {
  P: id(1), // 새싹 — 파일럿 무료 1:1 정기 10회, 남은 7, 회차 45분, 예정 미체크 5 → 보강 가능 2
  F: id(2), // 가득 — 1:1 정기 4회(60분), 남은 3
  G1: id(3), // 노을 — 저녁 그룹반
  G2: id(4), // 별빛 — 저녁 그룹반
} as const;
const NICK: Record<string, string> = {
  [S.P]: "새싹",
  [S.F]: "가득",
  [S.G1]: "노을",
  [S.G2]: "별빛",
};
const PRIVATE: Record<string, { legal_name: string; birth_date: string; phone: string }> = {
  [S.P]: { legal_name: "테스트새싹", birth_date: "2003-04-05", phone: "01000001811" },
  [S.F]: { legal_name: "테스트가득", birth_date: "2001-02-03", phone: "01000001812" },
  [S.G1]: { legal_name: "테스트노을", birth_date: "2002-03-04", phone: "01000001813" },
  [S.G2]: { legal_name: "테스트별빛", birth_date: "2002-05-06", phone: "01000001814" },
};
const E = { P: id(11), F: id(12), G1: id(13), G2: id(14) } as const;
const TK = { P: id(21), F: id(22), G1: id(23), G2: id(24) } as const;
const PR_F = id(31);
const PR_G = id(32);
const GC = id(33);
const GC_NAME = "저녁 그룹반";
const P_MINUTES = 45;

/** 회차(서울 시각) */
const SS = {
  PREV_SUN: id(101), // 11/22(일) 23:30–00:15 새싹 출석 — 지난주 일요일
  MON_0030: id(102), // 11/23(월) 00:30–01:15 새싹 미체크(끝남) — 이번 주 월요일
  TUE_GROUP: id(103), // 11/24(화) 19:00–20:00 그룹(노을·별빛)
  WED_CANCELED: id(104), // 11/25(수) 19:00–19:45 새싹 취소됨
  WED_F: id(105), // 11/25(수) 14:00–15:00 가득 (표에는 19:00 회차 뒤에 있다)
  SAT_NEXT: id(106), // 11/28(토) 09:30–10:15 새싹
  SAT_MAKEUP: id(107), // 11/28(토) 14:00–14:45 새싹 보강
  SUN_2330: id(108), // 11/29(일) 23:30–00:15 새싹 — 이번 주 일요일
  NEXT_MON_0030: id(109), // 11/30(월) 00:30–01:30 가득 — 다음 주 월요일
  NEXT_WED_F: id(110), // 12/02(수) 20:00–21:00 가득
  NEW_YEAR: id(111), // 2027-01-02(토) 10:00–10:45 새싹 — 연말 주(12/28~1/3)
} as const;
const OTHER_TRAINER = "0f181a0a-0000-4000-8000-0000000other1";
const OTHER_STUDENT = id(91);
const OTHER_SESSION = id(199);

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

function buildTrainerWorld(approval: "approved" | "suspended" = "approved"): Tables {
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
    link_slug: "qa181-me",
    approval_status: approval,
    is_pilot: true,
    listed: true,
    approved_at: kst("2026-10-01T10:00:00"),
    created_at: kst("2026-09-01T10:00:00"),
  };
  const product = (pid: string, lesson: string, minutes: number): Row => ({
    id: pid,
    trainer_id: ME,
    lesson_type: lesson,
    ticket_type: "regular",
    session_count: lesson === "group" ? 8 : 4,
    price: lesson === "group" ? 320_000 : 240_000,
    duration_min: minutes,
    active: true,
    created_at: kst("2026-10-01T10:00:00"),
  });
  const enrollment = (eid: string, sid: string, pilot: boolean): Row => ({
    id: eid,
    student_id: sid,
    trainer_id: ME,
    source: pilot ? "trainer_link" : "marketplace",
    pilot_free: pilot,
    created_at: kst("2026-11-01T10:00:00"),
  });
  const ticket = (
    tid: string,
    eid: string,
    v: {
      product: string | null;
      group: boolean;
      total: number;
      remaining: number;
      price: number;
    },
  ): Row => ({
    id: tid,
    enrollment_id: eid,
    product_id: v.product,
    payment_id: null,
    lesson_type: v.group ? "group" : "private",
    ticket_type: "regular",
    total_sessions: v.total,
    remaining_sessions: v.remaining,
    price_paid: v.price,
    fee_rate: v.price === 0 ? null : 0.08,
    valid_until: "2027-11-23",
    group_class_id: v.group ? GC : null,
    status: "active",
    end_reason: null,
    created_at: kst("2026-11-01T10:00:00"),
  });
  const session = (
    sid: string,
    start: string,
    minutes: number,
    v: { group?: boolean; makeup?: boolean; canceled?: boolean } = {},
  ): Row => ({
    id: sid,
    trainer_id: ME,
    group_class_id: v.group ? GC : null,
    fixed_schedule_id: null,
    kind: v.makeup ? "makeup" : "regular",
    mode: "offline",
    starts_at: kst(start),
    ends_at: new RealDate(new RealDate(kst(start)).getTime() + minutes * 60_000).toISOString(),
    status: v.canceled ? "canceled" : "scheduled",
    created_at: kst("2026-11-01T10:00:00"),
  });
  let seq = 300;
  const att = (
    sid: string,
    student: string,
    attendance: string,
    canceledBy: string | null = null,
  ): Row => {
    const deducted = attendance === "present" || attendance === "absent";
    const tid = student === S.P ? TK.P : student === S.F ? TK.F : student === S.G1 ? TK.G1 : TK.G2;
    return {
      id: id(seq++),
      session_id: sid,
      ticket_id: tid,
      student_id: student,
      attendance,
      canceled_by: canceledBy,
      deducted,
      session_amount: deducted ? 0 : null,
      checked_at: attendance === "none" ? null : kst("2026-11-22T20:00:00"),
      created_at: kst("2026-11-01T10:00:00"),
    };
  };
  return {
    users,
    user_private_profiles: Object.entries(PRIVATE).map(([uid, p]) => ({
      user_id: uid,
      ...p,
      created_at: kst("2026-10-01T10:00:00"),
    })),
    trainer_profiles: [profile],
    trainer_genres: [],
    genres: [],
    regions: [],
    lesson_products: [product(PR_F, "private", 60), product(PR_G, "group", 60)],
    group_classes: [
      {
        id: GC,
        trainer_id: ME,
        name: GC_NAME,
        capacity: 4,
        duration_min: 60,
        created_at: kst("2026-10-01T10:00:00"),
      },
    ],
    fixed_schedules: [],
    fixed_schedule_slots: [],
    enrollments: [
      enrollment(E.P, S.P, true),
      enrollment(E.F, S.F, false),
      enrollment(E.G1, S.G1, false),
      enrollment(E.G2, S.G2, false),
    ],
    tickets: [
      ticket(TK.P, E.P, { product: null, group: false, total: 10, remaining: 7, price: 0 }),
      ticket(TK.F, E.F, { product: PR_F, group: false, total: 4, remaining: 3, price: 240_000 }),
      ticket(TK.G1, E.G1, { product: PR_G, group: true, total: 8, remaining: 7, price: 320_000 }),
      ticket(TK.G2, E.G2, { product: PR_G, group: true, total: 8, remaining: 7, price: 320_000 }),
    ],
    payments: [],
    lesson_sessions: [
      session(SS.PREV_SUN, "2026-11-22T23:30:00", P_MINUTES),
      session(SS.MON_0030, "2026-11-23T00:30:00", P_MINUTES),
      session(SS.TUE_GROUP, "2026-11-24T19:00:00", 60, { group: true }),
      session(SS.WED_CANCELED, "2026-11-25T19:00:00", P_MINUTES, { canceled: true }),
      session(SS.WED_F, "2026-11-25T14:00:00", 60),
      session(SS.SAT_NEXT, "2026-11-28T09:30:00", P_MINUTES),
      session(SS.SAT_MAKEUP, "2026-11-28T14:00:00", P_MINUTES, { makeup: true }),
      session(SS.SUN_2330, "2026-11-29T23:30:00", P_MINUTES),
      session(SS.NEXT_MON_0030, "2026-11-30T00:30:00", 60),
      session(SS.NEXT_WED_F, "2026-12-02T20:00:00", 60),
      session(SS.NEW_YEAR, "2027-01-02T10:00:00", P_MINUTES),
    ],
    session_attendees: [
      att(SS.PREV_SUN, S.P, "present"),
      att(SS.MON_0030, S.P, "none"),
      att(SS.TUE_GROUP, S.G1, "none"),
      att(SS.TUE_GROUP, S.G2, "none"),
      att(SS.WED_CANCELED, S.P, "pre_canceled", "trainer"),
      att(SS.WED_F, S.F, "none"),
      att(SS.SAT_NEXT, S.P, "none"),
      att(SS.SAT_MAKEUP, S.P, "none"),
      att(SS.SUN_2330, S.P, "none"),
      att(SS.NEXT_MON_0030, S.F, "none"),
      att(SS.NEXT_WED_F, S.F, "none"),
      att(SS.NEW_YEAR, S.P, "none"),
    ],
    homeworks: [],
    homework_targets: [],
    homework_videos: [],
    submissions: [],
    feedback_comments: [],
    videos: [],
    notifications: [],
    reviews: [],
    review_replies: [],
    trainer_profile_videos: [],
    refund_requests: [],
  };
}

// ---------------------------------------------------------------------------
// 서버 함수 대역: 서버처럼 표를 바꾼다(실제 규칙의 판정은 178-manage-session.test.ts)
// ---------------------------------------------------------------------------

type ManageBody = {
  action?: string;
  session_id?: string;
  ticket_id?: string;
  starts_at?: unknown;
  duration_min?: unknown;
};
let mockSeq = 700;
const seoulDate = (iso: string) =>
  new RealDate(new RealDate(iso).getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
const TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function mockManage(t: Tables, body: unknown): string | { session_id: string } {
  const b = (body ?? {}) as ManageBody;
  const nowMs = Date.now();
  const sessions = (t.lesson_sessions ??= []);
  const attendees = (t.session_attendees ??= []);
  const now = new RealDate(nowMs).toISOString();
  const notify = (sessionId: string) => {
    for (const a of attendees.filter(
      (x) => x.session_id === sessionId && x.canceled_by !== "student",
    ))
      (t.notifications ??= []).push({
        id: id(mockSeq++),
        user_id: a.student_id,
        type: "schedule_changed",
        payload: { ticket_id: a.ticket_id },
        read_at: null,
        created_at: now,
      });
  };
  const startsAt =
    typeof b.starts_at === "string" && TIME_RE.test(b.starts_at) ? new RealDate(b.starts_at) : null;
  const ticketOf = (tid: unknown) => (t.tickets ?? []).find((x) => x.id === tid);
  const startError = (validUntil: string[]) => {
    if (!startsAt) return "invalid_request";
    if (startsAt.getTime() <= nowMs) return "starts_in_past";
    const day = seoulDate(startsAt.toISOString());
    if (validUntil.some((v) => day > v)) return "exceeds_valid_until";
    return null;
  };
  const changeable = (sid: unknown) => {
    const s = sessions.find((x) => x.id === sid && x.trainer_id === ME);
    if (!s) return "not_found";
    const deducted = attendees.some((a) => a.session_id === s.id && a.deducted === true);
    if (
      s.status !== "scheduled" ||
      new RealDate(s.starts_at as string).getTime() <= nowMs ||
      deducted
    )
      return "not_changeable";
    return s;
  };

  if (b.action === "reschedule") {
    const s = changeable(b.session_id);
    if (typeof s === "string") return s;
    const valid = attendees
      .filter((a) => a.session_id === s.id)
      .map((a) => String(ticketOf(a.ticket_id)?.valid_until));
    const err = startError(valid);
    if (err) return err;
    const length =
      new RealDate(s.ends_at as string).getTime() - new RealDate(s.starts_at as string).getTime();
    s.starts_at = (startsAt as Date).toISOString();
    s.ends_at = new RealDate((startsAt as Date).getTime() + length).toISOString();
    notify(s.id as string);
    return { session_id: s.id as string };
  }
  if (b.action === "cancel") {
    const s = changeable(b.session_id);
    if (typeof s === "string") return s;
    if ((t.homeworks ?? []).some((h) => h.session_id === s.id)) return "has_homework";
    notify(s.id as string);
    for (const a of attendees.filter((x) => x.session_id === s.id && x.attendance === "none")) {
      a.attendance = "pre_canceled";
      a.canceled_by = "trainer";
      a.checked_at = now;
    }
    s.status = "canceled";
    return { session_id: s.id as string };
  }
  if (b.action === "makeup") {
    const ticket = ticketOf(b.ticket_id);
    if (!ticket || ticket.status === "ended") return "not_found";
    const m = b.duration_min;
    if (typeof m !== "number" || !Number.isInteger(m) || m < 10 || m > 240)
      return "invalid_request";
    const unchecked = attendees.filter(
      (a) =>
        a.ticket_id === ticket.id &&
        a.attendance === "none" &&
        sessions.find((x) => x.id === a.session_id)?.status === "scheduled",
    ).length;
    if ((ticket.remaining_sessions as number) - unchecked < 1) return "no_makeup_left";
    const err = startError([ticket.valid_until as string]);
    if (err) return err;
    const enrollment = (t.enrollments ?? []).find((e) => e.id === ticket.enrollment_id);
    const sid = id(mockSeq++);
    sessions.push({
      id: sid,
      trainer_id: ME,
      group_class_id: null,
      fixed_schedule_id: null,
      kind: "makeup",
      mode: "offline",
      starts_at: (startsAt as Date).toISOString(),
      ends_at: new RealDate((startsAt as Date).getTime() + m * 60_000).toISOString(),
      status: "scheduled",
      created_at: now,
    });
    attendees.push({
      id: id(mockSeq++),
      session_id: sid,
      ticket_id: ticket.id,
      student_id: enrollment?.student_id,
      attendance: "none",
      canceled_by: null,
      deducted: false,
      session_amount: null,
      checked_at: null,
      created_at: now,
    });
    notify(sid);
    return { session_id: sid };
  }
  return "invalid_request";
}

// ---------------------------------------------------------------------------
// 테스트 대역 (#63·#71과 같은 구조, functions.invoke를 더함)
// ---------------------------------------------------------------------------

const TEST_SUPABASE_URL = "https://qa181testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa181_test_key";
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
    /** 서버 함수가 돌려줄 오류 코드(정하면 그 오류) */
    invokeError: null as string | null,
    secureStore: {} as Record<string, string>,
    asyncStore: {} as Record<string, string>,
    memoryStore: {} as Record<string, string>,
    listeners: new Set<AuthListener>(),
  };
}
type Doubles = ReturnType<typeof createDoubles>;
const DOUBLES_KEY = "__qa181_doubles__";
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
          access_token: "qa181-access-token",
          refresh_token: "qa181-refresh-token",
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
                  id: "qa181",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa181testref.supabase.co/auth/v1/authorize?provider=kakao",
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
          error: { message: "QA 대역: #181은 rpc를 쓰지 않는다", code: "PGRST202" },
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
            if (name !== "manage-session") return httpError(404, "not_found");
            if (s.invokeError)
              return httpError(s.invokeError === "invalid_request" ? 400 : 409, s.invokeError);
            const result = mockManage(s.tables, options?.body);
            if (typeof result === "string")
              return httpError(result === "invalid_request" ? 400 : 409, result);
            return { data: { ok: true, session_id: result.session_id }, error: null };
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
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa181-auth-code`,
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
function tab(app: App, label: string) {
  return app.screen.getByRole("tab", { name: label });
}
// ---------------------------------------------------------------------------
// #178 화면 읽기 도우미
// ---------------------------------------------------------------------------

const KAKAO_LABEL = "카카오로 시작하기";
const SAVE_NAME = /저장/;
const RESCHEDULE = "일정 변경";
const CANCEL = "회차 취소";
const MAKEUP = "보강 만들기";
const CONFIRM_TEXT = "차감되지 않";
const CONFIRM_ACTION = /회차 취소|취소하기/;

/** 요소 자신이 가진 글자 */
const own = (n: Node) =>
  n.children
    .filter((c): c is string => typeof c === "string")
    .join("")
    .trim();
function textNodes(app: App): Node[] {
  return allNodes(app).filter((n) => own(n).length > 0);
}
function exactText(app: App, label: string): Node[] {
  return textNodes(app).filter((n) => own(n) === label);
}
/** 스택에 가려지지 않은 요소인가 */
function visible(app: App, node: unknown): boolean {
  for (let n: Node | null = node as Node; n; n = n.parent) if (hidden(app, n)) return false;
  return true;
}
function isDisabledButton(node: unknown): boolean {
  for (let n: Node | null = node as Node; n; n = n.parent) {
    const st = n.props.accessibilityState as { disabled?: boolean; busy?: boolean } | undefined;
    if (st?.disabled || st?.busy) return true;
    if (n.props.disabled === true) return true;
  }
  return false;
}
const pathname = (app: App) => app.router.getPathname();
function contains(parent: Node, child: Node): boolean {
  for (let n: Node | null = child; n; n = n.parent) if (n === parent) return true;
  return false;
}

/** 입력 칸(TextInput): accessibilityLabel 또는 placeholder에 re가 든 것(보이는 것만, 트리 순서) */
function textInputs(app: App, re: RegExp): Node[] {
  const found = [
    ...app.screen.queryAllByLabelText(re, { includeHiddenElements: true }),
    ...app.screen.queryAllByPlaceholderText(re, { includeHiddenElements: true }),
  ] as unknown as Node[];
  const set = new Set(found.filter((n) => n.type === "TextInput" && visible(app, n)));
  return allNodes(app).filter((n) => set.has(n));
}
/** 고르는 칸(design 3장 PickerField): role "button", accessibilityLabel이 그 이름으로 시작 */
function pickers(app: App, re: RegExp): Node[] {
  const head = new RegExp(`^[^,]*(${re.source})`);
  return buttons(app, head).filter((b) => !/추가|삭제|지우|빼기/.test(labelOf(b as Node)));
}
const labelOf = (n: Node) => String(n.props.accessibilityLabel ?? "");
/** 이름이 re인 칸들: TextInput이 있으면 그것, 없으면 고르는 칸 */
function fields(app: App, re: RegExp): Node[] {
  const t = textInputs(app, re);
  return t.length ? t : (pickers(app, re) as Node[]);
}
function field(app: App, re: RegExp, index = 0): Node {
  const all = fields(app, re);
  const node = all[index];
  if (!node) throw new Error(`입력 칸 ${re}의 ${index + 1}번째가 없다(${all.length}개)`);
  return node;
}
const isDate = (v: unknown) => Object.prototype.toString.call(v) === "[object Date]";
/** 열린 날짜·시각 선택기: 실제 라이브러리의 호스트 RNDateTimePicker(date 숫자) 또는 값이 Date인 요소 */
const isHostPicker = (n: Node) =>
  typeof n.props.date === "number" && typeof n.props.onChange === "function";
const isDatePicker = (n: Node) =>
  isHostPicker(n) || (isDate(n.props.value) && typeof n.props.onChange === "function");
/** 칸에 값을 넣는다(#82와 같은 방법). TextInput은 글자로, 고르는 칸은 눌러 연 선택기에 값을 주고 [고르기]·[확인] */
async function setValue(app: App, re: RegExp, text: string, index = 0) {
  const node = field(app, re, index);
  if (node.type === "TextInput") {
    await app.lib.fireEvent.changeText(node as never, text);
    await flush(app);
    return;
  }
  await press(app, node);
  const picker = allNodes(app).filter(isDatePicker).pop();
  if (!picker) throw new Error(`${re} 칸을 눌러도 날짜·시각 선택기가 없다`);
  const isDay = /^\d{4}-\d{2}-\d{2}$/.test(text);
  const mode = String(picker.props.mode ?? "date");
  const modes = isDay ? ["date", "datetime"] : ["time", "datetime"];
  if (!modes.includes(mode))
    throw new Error(`${re} 칸의 선택기 mode가 "${mode}"다(${modes.join("·")} 중 하나여야 한다)`);
  const at = isDay
    ? new RealDate(`${text}T00:00:00+09:00`)
    : new RealDate(`${TODAY}T${text}:00+09:00`);
  await app.lib.act(async () => {
    if (isHostPicker(picker)) {
      (picker.props.onChange as (e: unknown) => void)({
        nativeEvent: { timestamp: at.getTime(), utcOffset: 540 },
      });
    } else {
      (picker.props.onChange as (e: unknown, d: Date) => void)(
        { type: "set", nativeEvent: { timestamp: at.getTime(), utcOffset: 540 } },
        at,
      );
    }
  });
  await flush(app);
  const confirm = buttons(app, /^(고르기|확인)$/).filter((b) => !isDisabledButton(b));
  if (confirm.length) await press(app, confirm[confirm.length - 1]);
}
function buttons(app: App, name: RegExp | string) {
  return app.screen
    .queryAllByRole("button", { name, includeHiddenElements: true })
    .filter((b) => visible(app, b));
}
async function pressSave(app: App) {
  const found = buttons(app, SAVE_NAME).filter((b) => !isDisabledButton(b));
  if (found.length) await press(app, found[0]);
  await flush(app);
}

async function login(tables: Tables) {
  d().tables = tables;
  d().memoryStore = {};
  d().asyncStore = {};
  d().secureStore = {};
  const app = await startApp();
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
  return app;
}
async function settle(app: App) {
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
async function loginToTrainerHome(tables: Tables = buildTrainerWorld()) {
  const app = await login(tables);
  await app.screen.findByText(new RegExp(ME_NAME), {}, { timeout: 3000 });
  await settle(app);
  return app;
}
function tabSelected(app: App, label: string): boolean {
  const node = tab(app, label) as unknown as Node;
  return Boolean((node.props.accessibilityState as { selected?: boolean } | undefined)?.selected);
}
/** T-07에서 학생 닉네임을 눌러 T-08 (#82와 같다) */
async function openStudent(app: App, studentId: string) {
  await press(app, tab(app, "학생"));
  await app.lib.waitFor(() => expect(tabSelected(app, "학생")).toBe(true), { timeout: 3000 });
  const name = NICK[studentId] as string;
  await app.lib.waitFor(() => expect(allText(app)).toContain(name), { timeout: 3000 });
  await settle(app);
  await press(app, exactText(app, name)[0]);
  await app.lib.waitFor(() => expect(pathname(app)).toContain(studentId), { timeout: 3000 });
  await settle(app);
  await app.lib.waitFor(
    () => expect(allText(app)).toContain(PRIVATE[studentId]?.legal_name ?? ""),
    {
      timeout: 3000,
    },
  );
  return pathname(app);
}
const sheetOpen = (app: App) => fields(app, /날짜/).length > 0 && fields(app, /시각/).length > 0;
async function openReschedule(app: App) {
  const node = exactText(app, RESCHEDULE)[0];
  if (!node) throw new Error(`T-12에 [${RESCHEDULE}]이 없다`);
  await press(app, node);
  await app.lib.waitFor(() => expect(sheetOpen(app)).toBe(true), { timeout: 3000 });
}
// --- 확인 창 ---------------------------------------------------------------

type AlertButton = { text?: string; onPress?: () => unknown; style?: string };
function alertCalls(): unknown[][] {
  return alertSpies.flatMap((spy) => spy.mock.calls as unknown[][]);
}
const alertMentions = (c: unknown[], re: RegExp) =>
  c.slice(0, 2).some((v) => typeof v === "string" && re.test(v));
function confirmAlerts(): unknown[][] {
  return alertCalls().filter((c) => alertMentions(c, new RegExp(CONFIRM_TEXT)));
}
/**
 * (나) 화면 안 확인 창: "차감되지 않"이 든 글과 실행 버튼·다른 버튼을 함께 담은 가장 가까운 요소.
 * T-12 회차 관리 묶음(설명 "사전 취소는 수강권이 차감되지 않아요"와 [일정 변경]·[회차 취소])은 창이 아니다:
 * [일정 변경] 글자를 담은 요소는 창으로 보지 않는다.
 */
function screenDialog(app: App): Node | null {
  const rescheduleRows = exactText(app, RESCHEDULE);
  for (const title of textNodes(app).filter((n) => own(n).includes(CONFIRM_TEXT))) {
    for (let n: Node | null = title; n; n = n.parent) {
      const node = n;
      if (rescheduleRows.some((r) => contains(node, r))) break;
      const inside = buttons(app, /.+/).filter((b) => contains(node, b as Node));
      const hasConfirm = inside.some(
        (b) => CONFIRM_ACTION.test(textOf(b as Node)) || CONFIRM_ACTION.test(labelOf(b as Node)),
      );
      if (hasConfirm && inside.length >= 2) return node;
    }
  }
  return null;
}
const confirmShownCount = (app: App) => confirmAlerts().length + (screenDialog(app) ? 1 : 0);
/** 확인 창이 떴는지 기다리고 그 창의 글과 버튼 누르기를 돌려준다 */
async function waitConfirm(app: App, before: number) {
  await app.lib.waitFor(() => expect(confirmShownCount(app)).toBeGreaterThan(before), {
    timeout: 3000,
  });
  const dialog = screenDialog(app);
  const alertCall = confirmAlerts().at(-1);
  const text = dialog
    ? textNodes(app)
        .filter((n) => contains(dialog, n))
        .map(own)
        .join("\n")
    : (alertCall
        ?.slice(0, 2)
        .filter((v) => typeof v === "string")
        .join("\n") ?? "");
  const pressIn = async (which: "confirm" | "dismiss") => {
    if (dialog) {
      const inside = buttons(app, /.+/).filter((b) => contains(dialog, b as Node));
      const target =
        which === "confirm"
          ? inside.find(
              (b) =>
                CONFIRM_ACTION.test(textOf(b as Node)) || CONFIRM_ACTION.test(labelOf(b as Node)),
            )
          : inside.find(
              (b) =>
                !CONFIRM_ACTION.test(textOf(b as Node)) && !CONFIRM_ACTION.test(labelOf(b as Node)),
            );
      if (!target) throw new Error(`확인 창 안에 ${which} 버튼이 없다`);
      await press(app, target);
      return;
    }
    const btns = (alertCall?.[2] ?? []) as AlertButton[];
    const isConfirm = (b: AlertButton) =>
      b.style === "destructive" || CONFIRM_ACTION.test(String(b.text ?? ""));
    const target = which === "confirm" ? btns.find(isConfirm) : btns.find((b) => !isConfirm(b));
    if (!target) throw new Error(`확인 창(Alert) 버튼에 ${which} 버튼이 없다`);
    await app.lib.act(async () => {
      await target.onPress?.();
    });
    await flush(app);
  };
  return { text, press: pressIn };
}
function textOf(n: Node): string {
  const parts: string[] = [];
  const walk = (x: Node | string) => {
    if (typeof x === "string") parts.push(x);
    else x.children.forEach(walk);
  };
  walk(n);
  return parts.join("");
}
async function pressCancel(app: App) {
  const node = exactText(app, CANCEL)[0];
  if (!node) throw new Error(`T-12에 [${CANCEL}]이 없다`);
  const before = confirmShownCount(app);
  await press(app, node);
  return before;
}

// ---------------------------------------------------------------------------
// #181 주간 캘린더 읽기 도우미
// ---------------------------------------------------------------------------

const LIST = "목록";
const CALENDAR = "주간 캘린더";
const PREV_WEEK = "이전 주";
const NEXT_WEEK = "다음 주";
const THIS_WEEK = "이번 주";
const RETRY = "다시 시도";
const LIST_SECTIONS = /다가오는 레슨|지난 레슨/;
const DATE_RE = /(\d{1,2})월 (\d{1,2})일/;
const TIME_TEXT = /오[전후] \d{1,2}:\d{2}/;
const WEEK = {
  THIS: /11월 23일\s*[–~-]\s*(11월\s*)?29일/,
  PREV: /11월 16일\s*[–~-]\s*(11월\s*)?22일/,
  NEXT: /11월 30일\s*[–~-]\s*12월\s*6일/,
  EMPTY: /12월 7일\s*[–~-]\s*(12월\s*)?13일/,
  NEW_YEAR: /12월 28일\s*[–~-]\s*(\d{4}년\s*)?1월\s*3일/,
} as const;

const fullText = (n: Node) => `${labelOf(n)}\n${textOf(n)}`;
function segment(app: App, label: string): Node {
  const found = buttons(app, label) as unknown as Node[];
  const node = found.find((b) => textOf(b).trim() === label || labelOf(b) === label);
  if (!node) throw new Error(`세그먼트 [${label}]이 없다`);
  return node;
}
function segmentSelected(app: App, label: string): boolean {
  const node = segment(app, label);
  return Boolean((node.props.accessibilityState as { selected?: boolean } | undefined)?.selected);
}
async function openSchedule(app: App) {
  await press(app, tab(app, "일정"));
  await app.lib.waitFor(() => expect(tabSelected(app, "일정")).toBe(true), { timeout: 3000 });
  await settle(app);
}
async function openCalendar(app: App) {
  await press(app, segment(app, CALENDAR));
  await app.lib.waitFor(() => expect(segmentSelected(app, CALENDAR)).toBe(true), {
    timeout: 3000,
  });
  await settle(app);
}
/** 로그인 → [일정] → [주간 캘린더], 이번 주 제목이 보일 때까지 */
async function loginToCalendar(tables?: Tables) {
  const app = await loginToTrainerHome(tables);
  await openSchedule(app);
  await openCalendar(app);
  await app.lib.waitFor(() => expect(allText(app)).toMatch(WEEK.THIS), { timeout: 3000 });
  return app;
}
function navButton(app: App, label: string): Node | null {
  return (
    (buttons(app, label) as unknown as Node[]).find(
      (b) => labelOf(b) === label || textOf(b).trim() === label,
    ) ?? null
  );
}
async function moveWeek(app: App, label: string, expected: RegExp) {
  const node = navButton(app, label);
  if (!node) throw new Error(`[${label}] 버튼이 없다`);
  await press(app, node);
  await app.lib.waitFor(() => expect(allText(app)).toMatch(expected), { timeout: 3000 });
  await settle(app);
}
const thisWeekUsable = (app: App) => {
  const node = navButton(app, THIS_WEEK);
  return Boolean(node) && !isDisabledButton(node);
};
/** 회차 카드: 글이나 이름에 시각이 든 role "button"(세그먼트·탭·주 이동 버튼은 시각이 없다) */
function cards(app: App): Node[] {
  return (app.screen.queryAllByRole("button", { includeHiddenElements: true }) as unknown as Node[])
    .filter((b) => visible(app, b))
    .filter((b) => TIME_TEXT.test(fullText(b)));
}
const dayKey = (m: RegExpExecArray) => `${Number(m[1])}/${Number(m[2])}`;
/** 카드의 날: 카드 글·이름의 "M월 D일", 없으면 트리 순서로 앞의 가장 가까운 날짜 머리 */
function dayOf(app: App, card: Node): string | null {
  const own = DATE_RE.exec(fullText(card));
  if (own) return dayKey(own);
  const nodes = allNodes(app);
  for (let i = nodes.indexOf(card) - 1; i >= 0; i--) {
    const n = nodes[i] as Node;
    if (n.props.accessibilityRole !== "header") continue;
    const t = fullText(n);
    if (/[–~]/.test(t)) continue;
    const m = DATE_RE.exec(t);
    if (m) return dayKey(m);
  }
  return null;
}
/** "09:30"·"10:15" → 카드 시간 글 정규식(오전/오후 12시간, 같은 반나절이면 끝의 오전/오후는 없어도 됨) */
function timeRe(start: string, end: string): RegExp {
  const part = (hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number) as [number, number];
    return {
      half: h < 12 ? "오전" : "오후",
      text: `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")}`,
    };
  };
  const a = part(start);
  const b = part(end);
  const endHalf = a.half === b.half ? `(${b.half} )?` : `${b.half} `;
  return new RegExp(`${a.half} ${a.text}\\s*[–~-]\\s*${endHalf}${b.text}(?!\\d)`);
}
function cardsAt(app: App, start: string, end: string): Node[] {
  const re = timeRe(start, end);
  return cards(app).filter((c) => re.test(fullText(c)));
}
function cardAt(app: App, start: string, end: string): Node {
  const found = cardsAt(app, start, end);
  if (found.length !== 1)
    throw new Error(`${start}–${end} 카드가 ${found.length}개다(1개여야 한다)`);
  return found[0] as Node;
}
/** 날짜 머리 중 "오늘"이 든 것들의 날 */
function todayHeaders(app: App): string[] {
  return allNodes(app)
    .filter((n) => n.props.accessibilityRole === "header" && /오늘/.test(fullText(n)))
    .map((n) => DATE_RE.exec(fullText(n)))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .map(dayKey);
}
/** 카드 안 시간 글이 흐린가: 시간 글까지 opacity < 1, 또는 색이 기준 카드의 시간 글 색과 다름 */
function timeStyle(app: App, card: Node): { opacity: number; color: unknown } {
  const timeNode = allNodes(app).find(
    (n) => contains(card, n) && own(n).length > 0 && TIME_TEXT.test(own(n)),
  );
  if (!timeNode) throw new Error("카드 안에 시간 글(Text)이 없다");
  let opacity = 1;
  let color: unknown;
  for (let n: Node | null = timeNode; n; n = n.parent) {
    const style = (app.rn.StyleSheet.flatten(n.props.style as never) ?? {}) as Record<
      string,
      unknown
    >;
    if (typeof style.opacity === "number") opacity *= style.opacity;
    if (color === undefined && style.color !== undefined) color = style.color;
    if (n === card) break;
  }
  return { opacity, color };
}
async function pressCard(app: App, start: string, end: string) {
  await press(app, cardAt(app, start, end));
}
async function goBack(app: App) {
  await app.lib.act(async () => {
    app.lib.testRouter.back();
  });
  await flush(app);
}
function preparingShown(app: App): boolean {
  return alertCalls().some((c) => alertMentions(c, /준비 중/)) || /준비 중/.test(allText(app));
}
async function pullToRefresh(app: App) {
  const refreshable = allNodes(app).find(
    (n) =>
      (n.props.refreshControl as { props?: { onRefresh?: unknown } } | undefined)?.props?.onRefresh,
  );
  if (!refreshable) throw new Error("당겨서 새로고침(refreshControl)이 없다");
  const onRefresh = (refreshable.props.refreshControl as { props: { onRefresh: () => unknown } })
    .props.onRefresh;
  await app.lib.act(async () => {
    await onRefresh();
  });
  await flush(app);
}

// ---------------------------------------------------------------------------

jest.setTimeout(30_000);

beforeEach(() => {
  (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
  installClock();
  process.env.EXPO_PUBLIC_SUPABASE_URL = TEST_SUPABASE_URL;
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = TEST_PUBLISHABLE_KEY;
  alertSpies = [];
  mockSeq = 700;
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
// 1 보기 전환
// ===========================================================================

describe("#181 완료 조건 1 [주간 캘린더]는 '준비 중' 없이 캘린더를, [목록]은 지금 목록을 연다 — SCH-09", () => {
  it("SCH-09: [주간 캘린더] → '준비 중' 안내 없이 캘린더(주 제목), 목록 묶음 제목은 없다", async () => {
    const app = await loginToTrainerHome();
    await openSchedule(app);
    expect(segmentSelected(app, LIST)).toBe(true);
    expect(allText(app)).toMatch(LIST_SECTIONS);
    await openCalendar(app);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(WEEK.THIS), { timeout: 3000 });
    expect(preparingShown(app)).toBe(false);
    expect(segmentSelected(app, LIST)).toBe(false);
    expect(allText(app)).not.toMatch(LIST_SECTIONS);
    expect(tabSelected(app, "일정")).toBe(true);
  });

  it("SCH-09: 캘린더에서 [목록] → 목록(다가오는 레슨)으로 돌아오고 주 제목은 없다", async () => {
    const app = await loginToCalendar();
    await press(app, segment(app, LIST));
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/다가오는 레슨/), { timeout: 3000 });
    expect(segmentSelected(app, LIST)).toBe(true);
    expect(allText(app)).not.toMatch(WEEK.THIS);
    expect(navButton(app, NEXT_WEEK)).toBeNull();
  });

  it("SCH-09 (결정 T3): 다른 탭에 갔다가 [일정] 탭을 다시 열면 목록 보기로 시작한다", async () => {
    const app = await loginToCalendar();
    await press(app, tab(app, "홈"));
    await app.lib.waitFor(() => expect(tabSelected(app, "홈")).toBe(true), { timeout: 3000 });
    await openSchedule(app);
    await app.lib.waitFor(() => expect(segmentSelected(app, LIST)).toBe(true), { timeout: 3000 });
    expect(allText(app)).toMatch(/다가오는 레슨/);
  });
});

// ===========================================================================
// 2·3 처음 주·주 이동
// ===========================================================================

describe("#181 완료 조건 2 처음엔 오늘(서울)이 든 월~일 주, 주 제목과 오늘 표시 — SCH-09 (결정 T1)", () => {
  it("SCH-09: 기기 시간대가 UTC(아직 일요일)여도 서울 월요일 11/23이 든 주 '11월 23일 – 29일'이 보인다", async () => {
    const app = await loginToCalendar();
    expect(allText(app)).toMatch(WEEK.THIS);
    expect(allText(app)).not.toMatch(WEEK.PREV);
  });

  it("SCH-09: 오늘 표시는 11/23 날짜 머리에만 있다", async () => {
    const app = await loginToCalendar();
    expect(todayHeaders(app)).toEqual(["11/23"]);
  });

  it("SCH-09: 다음 주에는 '오늘' 표시가 없다", async () => {
    const app = await loginToCalendar();
    await moveWeek(app, NEXT_WEEK, WEEK.NEXT);
    expect(todayHeaders(app)).toEqual([]);
  });
});

describe("#181 완료 조건 3 [이전 주]·[다음 주]·[이번 주], 주를 옮겨도 캘린더 보기 그대로 — SCH-09", () => {
  it("SCH-09: 이번 주에는 [이번 주]가 없거나 누를 수 없고, [다음 주] → 11/30–12/6(달이 바뀌는 제목), [이번 주]로 돌아온다", async () => {
    const app = await loginToCalendar();
    expect(thisWeekUsable(app)).toBe(false);
    await moveWeek(app, NEXT_WEEK, WEEK.NEXT);
    expect(segmentSelected(app, CALENDAR)).toBe(true);
    expect(allText(app)).not.toMatch(WEEK.THIS);
    expect(thisWeekUsable(app)).toBe(true);
    await moveWeek(app, THIS_WEEK, WEEK.THIS);
    expect(segmentSelected(app, CALENDAR)).toBe(true);
    expect(thisWeekUsable(app)).toBe(false);
  });

  it("SCH-09: [이전 주] → 11/16–22, 캘린더 보기 그대로, [이번 주]를 누를 수 있다", async () => {
    const app = await loginToCalendar();
    await moveWeek(app, PREV_WEEK, WEEK.PREV);
    expect(segmentSelected(app, CALENDAR)).toBe(true);
    expect(allText(app)).not.toMatch(LIST_SECTIONS);
    expect(thisWeekUsable(app)).toBe(true);
  });

  it("SCH-09: 연말 주 — [다음 주] 다섯 번 → '12월 28일 – 1월 3일', 2027-01-02(토) 회차가 1월 2일에 보인다", async () => {
    const app = await loginToCalendar();
    await moveWeek(app, NEXT_WEEK, WEEK.NEXT);
    await moveWeek(app, NEXT_WEEK, WEEK.EMPTY);
    await moveWeek(app, NEXT_WEEK, /12월 14일/);
    await moveWeek(app, NEXT_WEEK, /12월 21일/);
    await moveWeek(app, NEXT_WEEK, WEEK.NEW_YEAR);
    expect(segmentSelected(app, CALENDAR)).toBe(true);
    const card = cardAt(app, "10:00", "10:45");
    expect(dayOf(app, card)).toBe("1/2");
    expect(fullText(card)).toContain("새싹");
  });
});

// ===========================================================================
// 4 회차 카드
// ===========================================================================

describe("#181 완료 조건 4 그 주 자기 회차가 요일별 시작 순, 목록 줄과 같은 내용·배지 — SCH-09, ATT-03", () => {
  it("SCH-09: 이번 주 카드는 7개이고 각 카드는 그날에 있다", async () => {
    const app = await loginToCalendar();
    expect(cards(app)).toHaveLength(7);
    const expected: [string, string, string][] = [
      ["00:30", "01:15", "11/23"],
      ["19:00", "20:00", "11/24"],
      ["14:00", "15:00", "11/25"],
      ["19:00", "19:45", "11/25"],
      ["09:30", "10:15", "11/28"],
      ["14:00", "14:45", "11/28"],
      ["23:30", "00:15", "11/29"],
    ];
    for (const [start, end, day] of expected) expect(dayOf(app, cardAt(app, start, end))).toBe(day);
  });

  it("SCH-09: 요일 순, 같은 날은 시작 시각 순(수요일 14:00 → 19:00, 표 순서와 반대)", async () => {
    const app = await loginToCalendar();
    const order = cards(app);
    const idx = (start: string, end: string) => order.indexOf(cardAt(app, start, end));
    expect(idx("00:30", "01:15")).toBeLessThan(idx("19:00", "20:00"));
    expect(idx("19:00", "20:00")).toBeLessThan(idx("14:00", "15:00"));
    expect(idx("14:00", "15:00")).toBeLessThan(idx("19:00", "19:45"));
    expect(idx("19:00", "19:45")).toBeLessThan(idx("09:30", "10:15"));
    expect(idx("09:30", "10:15")).toBeLessThan(idx("14:00", "14:45"));
    expect(idx("14:00", "14:45")).toBeLessThan(idx("23:30", "00:15"));
  });

  it("SCH-09: 1:1 카드는 학생 닉네임과 '1:1', 그룹 카드는 '저녁 그룹반 · 2명'과 '그룹'", async () => {
    const app = await loginToCalendar();
    const one = fullText(cardAt(app, "14:00", "15:00"));
    expect(one).toContain("가득");
    expect(one).toMatch(/1:1/);
    expect(one).not.toMatch(/그룹/);
    const group = fullText(cardAt(app, "19:00", "20:00"));
    expect(group).toMatch(new RegExp(`${GC_NAME}\\s*·\\s*2명`));
    expect(group).toMatch(/그룹/);
    expect(group).not.toMatch(/1:1/);
  });

  it("SCH-08 SCH-09: 보강 회차만 '보강'", async () => {
    const app = await loginToCalendar();
    expect(fullText(cardAt(app, "14:00", "14:45"))).toMatch(/보강/);
    const others = cards(app).filter((c) => c !== cardAt(app, "14:00", "14:45"));
    for (const c of others) expect(fullText(c)).not.toMatch(/보강/);
  });

  it("SCH-06 SCH-09: 취소 회차만 '취소됨'이고 시간 글이 흐리다", async () => {
    const app = await loginToCalendar();
    const canceled = cardAt(app, "19:00", "19:45");
    expect(fullText(canceled)).toContain("취소됨");
    const others = cards(app).filter((c) => c !== canceled);
    for (const c of others) expect(fullText(c)).not.toContain("취소됨");
    const dim = timeStyle(app, canceled);
    const normal = timeStyle(app, cardAt(app, "14:00", "15:00"));
    expect(dim.opacity < 1 || JSON.stringify(dim.color) !== JSON.stringify(normal.color)).toBe(
      true,
    );
  });

  it("ATT-03 SCH-09: 끝났는데 출결 미체크인 회차(11/23 00:30)만 '미체크'", async () => {
    const app = await loginToCalendar();
    expect(fullText(cardAt(app, "00:30", "01:15"))).toContain("미체크");
    const others = cards(app).filter((c) => c !== cardAt(app, "00:30", "01:15"));
    for (const c of others) expect(fullText(c)).not.toContain("미체크");
  });
});

// ===========================================================================
// 5 회차 → T-12 → 뒤로
// ===========================================================================

describe("#181 완료 조건 5 카드를 누르면 T-12, 뒤로 가면 같은 주 캘린더 — SCH-09", () => {
  it("SCH-09: 다음 주 12/02 카드 → /session/<id>(T-12), 뒤로 → 주간 캘린더·11/30–12/6 그대로", async () => {
    const app = await loginToCalendar();
    await moveWeek(app, NEXT_WEEK, WEEK.NEXT);
    await pressCard(app, "20:00", "21:00");
    await app.lib.waitFor(() => expect(pathname(app)).toBe(`/session/${SS.NEXT_WED_F}`), {
      timeout: 3000,
    });
    await settle(app);
    await app.lib.waitFor(() => expect(allText(app)).toContain("가득"), { timeout: 3000 });
    await goBack(app);
    await app.lib.waitFor(() => expect(tabSelected(app, "일정")).toBe(true), { timeout: 3000 });
    await app.lib.waitFor(() => expect(allText(app)).toMatch(WEEK.NEXT), { timeout: 3000 });
    expect(segmentSelected(app, CALENDAR)).toBe(true);
    expect(cardsAt(app, "20:00", "21:00")).toHaveLength(1);
  });
});

// ===========================================================================
// 6 빈 날·빈 주·오류
// ===========================================================================

describe("#181 완료 조건 6 빈 날·빈 주 안내, 불러오기 실패는 [다시 시도]와 당겨서 새로고침 — SCH-09", () => {
  it("SCH-09: 회차 없는 날(목 11/26·금 11/27)에는 카드가 없고, 회차가 있는 주에는 '없어요' 안내가 없다", async () => {
    const app = await loginToCalendar();
    const days = cards(app).map((c) => dayOf(app, c));
    expect(days).not.toContain("11/26");
    expect(days).not.toContain("11/27");
    expect(allText(app)).not.toMatch(/없어요/);
  });

  it("SCH-09: 회차가 하나도 없는 주(12/7–13)는 카드 없이 '없어요'가 든 안내 한 줄", async () => {
    const app = await loginToCalendar();
    await moveWeek(app, NEXT_WEEK, WEEK.NEXT);
    await moveWeek(app, NEXT_WEEK, WEEK.EMPTY);
    expect(cards(app)).toHaveLength(0);
    expect(allText(app)).toMatch(/없어요/);
    expect(segmentSelected(app, CALENDAR)).toBe(true);
  });

  it("SCH-09: 불러오기 실패 → '불러오지 못했어요'·[다시 시도](세그먼트는 보임), 다시 시도하면 이번 주 캘린더", async () => {
    const app = await loginToTrainerHome();
    d().failing = (t) => t === "lesson_sessions";
    await openSchedule(app);
    await openCalendar(app);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/불러오지 못했어요/), {
      timeout: 3000,
    });
    expect(segmentSelected(app, CALENDAR)).toBe(true);
    const retry = await app.screen.findByRole("button", { name: RETRY }, { timeout: 3000 });
    d().failing = null;
    await press(app, retry);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(WEEK.THIS), { timeout: 3000 });
    await settle(app);
    expect(segmentSelected(app, CALENDAR)).toBe(true);
    expect(cards(app)).toHaveLength(7);
    expect(allText(app)).not.toMatch(/불러오지 못했어요/);
  });

  it("SCH-09: 캘린더에서 당겨서 새로고침하면 새 회차(목 11/26 15:00)가 그 주에 보인다", async () => {
    const app = await loginToCalendar();
    const t = d().tables;
    const sid = id(150);
    t.lesson_sessions?.push({
      id: sid,
      trainer_id: ME,
      group_class_id: null,
      fixed_schedule_id: null,
      kind: "regular",
      mode: "offline",
      starts_at: kst("2026-11-26T15:00:00"),
      ends_at: kst("2026-11-26T15:45:00"),
      status: "scheduled",
      created_at: kst("2026-11-23T08:00:00"),
    });
    t.session_attendees?.push({
      id: id(151),
      session_id: sid,
      ticket_id: TK.P,
      student_id: S.P,
      attendance: "none",
      canceled_by: null,
      deducted: false,
      session_amount: null,
      checked_at: null,
      created_at: kst("2026-11-23T08:00:00"),
    });
    await pullToRefresh(app);
    await app.lib.waitFor(() => expect(cardsAt(app, "15:00", "15:45")).toHaveLength(1), {
      timeout: 3000,
    });
    expect(dayOf(app, cardAt(app, "15:00", "15:45"))).toBe("11/26");
    expect(segmentSelected(app, CALENDAR)).toBe(true);
  });
});

// ===========================================================================
// 7 서울 날짜 경계
// ===========================================================================

describe("#181 완료 조건 7 날짜 경계는 Asia/Seoul — SCH-09", () => {
  it("SCH-09: 이번 주 — 일 11/29 23:30은 11/29, 월 11/23 00:30은 11/23에 있고, 지난 일 11/22 23:30·다음 월 11/30 00:30은 없다", async () => {
    const app = await loginToCalendar();
    expect(dayOf(app, cardAt(app, "23:30", "00:15"))).toBe("11/29");
    expect(dayOf(app, cardAt(app, "00:30", "01:15"))).toBe("11/23");
    expect(cardsAt(app, "00:30", "01:30")).toHaveLength(0);
    expect(cards(app).map((c) => dayOf(app, c))).not.toContain("11/22");
  });

  it("SCH-09: 다음 주 — 월 11/30 00:30이 11/30에 있고, 일 11/29 23:30은 없다", async () => {
    const app = await loginToCalendar();
    await moveWeek(app, NEXT_WEEK, WEEK.NEXT);
    expect(dayOf(app, cardAt(app, "00:30", "01:30"))).toBe("11/30");
    expect(cardsAt(app, "23:30", "00:15")).toHaveLength(0);
    expect(cards(app)).toHaveLength(2);
  });

  it("SCH-09: 지난주 — 일 11/22 23:30은 11/22에 있고, 월 11/23 00:30은 없다", async () => {
    const app = await loginToCalendar();
    await moveWeek(app, PREV_WEEK, WEEK.PREV);
    expect(dayOf(app, cardAt(app, "23:30", "00:15"))).toBe("11/22");
    expect(cardsAt(app, "00:30", "01:15")).toHaveLength(0);
    expect(cards(app)).toHaveLength(1);
  });
});

// ===========================================================================
// 8 다른 트레이너 회차·정지 트레이너
// ===========================================================================

describe("#181 완료 조건 8 자기 회차만, 정지된 트레이너도 자기 캘린더를 본다 — SCH-09", () => {
  it("SCH-09: 대역이 다른 트레이너의 회차(목 11/26 15:00)를 함께 돌려줘도 캘린더에 없다", async () => {
    const t = buildTrainerWorld();
    t.users?.push(
      user(OTHER_TRAINER, "trainer", "남의선생"),
      user(OTHER_STUDENT, "student", "남의학생"),
    );
    t.lesson_sessions?.push({
      id: OTHER_SESSION,
      trainer_id: OTHER_TRAINER,
      group_class_id: null,
      fixed_schedule_id: null,
      kind: "regular",
      mode: "offline",
      starts_at: kst("2026-11-26T15:00:00"),
      ends_at: kst("2026-11-26T15:50:00"),
      status: "scheduled",
      created_at: kst("2026-11-01T10:00:00"),
    });
    t.session_attendees?.push({
      id: id(198),
      session_id: OTHER_SESSION,
      ticket_id: id(197),
      student_id: OTHER_STUDENT,
      attendance: "none",
      canceled_by: null,
      deducted: false,
      session_amount: null,
      checked_at: null,
      created_at: kst("2026-11-01T10:00:00"),
    });
    const app = await loginToCalendar(t);
    expect(cards(app)).toHaveLength(7);
    expect(cardsAt(app, "15:00", "15:50")).toHaveLength(0);
    expect(allText(app)).not.toContain("남의학생");
  });

  it("SCH-09: 정지(suspended) 트레이너도 이번 주 캘린더에 자기 회차 7개", async () => {
    const app = await loginToCalendar(buildTrainerWorld("suspended"));
    expect(cards(app)).toHaveLength(7);
    expect(dayOf(app, cardAt(app, "09:30", "10:15"))).toBe("11/28");
  });
});

// ===========================================================================
// 9 #178 동작 뒤 캘린더
// ===========================================================================

describe("#181 완료 조건 9 일정 변경·회차 취소·보강 뒤 T-11 캘린더가 바뀐 값 — SCH-09, SCH-03, SCH-06, SCH-08", () => {
  it("SCH-03 SCH-09: 캘린더에서 11/28 09:30 → T-12 [일정 변경] 11/27 18:00 → 뒤로 → 11/27에 '오후 6:00 – 6:45', 11/28 09:30은 없다", async () => {
    const app = await loginToCalendar();
    await pressCard(app, "09:30", "10:15");
    await app.lib.waitFor(() => expect(pathname(app)).toBe(`/session/${SS.SAT_NEXT}`), {
      timeout: 3000,
    });
    await settle(app);
    await openReschedule(app);
    await setValue(app, /날짜/, "2026-11-27");
    await setValue(app, /시각/, "18:00");
    await pressSave(app);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1), { timeout: 3000 });
    await app.lib.waitFor(() => expect(sheetOpen(app)).toBe(false), { timeout: 3000 });
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/11월 27일/), { timeout: 3000 });
    await goBack(app);
    await app.lib.waitFor(() => expect(tabSelected(app, "일정")).toBe(true), { timeout: 3000 });
    expect(segmentSelected(app, CALENDAR)).toBe(true);
    await app.lib.waitFor(() => expect(cardsAt(app, "18:00", "18:45")).toHaveLength(1), {
      timeout: 3000,
    });
    expect(allText(app)).toMatch(WEEK.THIS);
    expect(dayOf(app, cardAt(app, "18:00", "18:45"))).toBe("11/27");
    expect(cardsAt(app, "09:30", "10:15")).toHaveLength(0);
  });

  it("SCH-06 SCH-09: 캘린더에서 11/28 14:00 보강 → T-12 [회차 취소] 확인 → 뒤로 → 그 카드가 '취소됨'", async () => {
    const app = await loginToCalendar();
    expect(fullText(cardAt(app, "14:00", "14:45"))).not.toContain("취소됨");
    await pressCard(app, "14:00", "14:45");
    await app.lib.waitFor(() => expect(pathname(app)).toBe(`/session/${SS.SAT_MAKEUP}`), {
      timeout: 3000,
    });
    await settle(app);
    const before = await pressCancel(app);
    const dialog = await waitConfirm(app, before);
    await dialog.press("confirm");
    await app.lib.waitFor(() => expect(exactText(app, "취소됨").length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    await goBack(app);
    await app.lib.waitFor(() => expect(tabSelected(app, "일정")).toBe(true), { timeout: 3000 });
    expect(segmentSelected(app, CALENDAR)).toBe(true);
    await app.lib.waitFor(
      () => expect(fullText(cardAt(app, "14:00", "14:45"))).toContain("취소됨"),
      { timeout: 3000 },
    );
    expect(dayOf(app, cardAt(app, "14:00", "14:45"))).toBe("11/28");
  });

  it("SCH-08 SCH-09: T-08 [보강 만들기] 11/27 19:00·45분 → [일정] 주간 캘린더 11/27에 '보강' 카드", async () => {
    const app = await loginToTrainerHome();
    await openStudent(app, S.P);
    await press(app, exactText(app, MAKEUP)[0]);
    await app.lib.waitFor(() => expect(fields(app, /레슨 길이/).length).toBe(1), { timeout: 3000 });
    await setValue(app, /날짜/, "2026-11-27");
    await setValue(app, /시각/, "19:00");
    await pressSave(app);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1), { timeout: 3000 });
    await app.lib.waitFor(() => expect(fields(app, /레슨 길이/)).toHaveLength(0), {
      timeout: 3000,
    });
    // T-08(스택)에서 뒤로 → T-07(학생 탭), 그다음 [일정] 탭
    await goBack(app);
    await app.lib.waitFor(() => expect(tabSelected(app, "학생")).toBe(true), { timeout: 3000 });
    await openSchedule(app);
    await openCalendar(app);
    await app.lib.waitFor(() => expect(cardsAt(app, "19:00", "19:45").length).toBe(2), {
      timeout: 3000,
    });
    const made = cardsAt(app, "19:00", "19:45").find((c) => dayOf(app, c) === "11/27");
    expect(made).toBeTruthy();
    expect(fullText(made as Node)).toMatch(/보강/);
    expect(fullText(made as Node)).toContain("새싹");
  });
});

// ===========================================================================
// QA 판정 때 더한 경계(#181 개발 뒤): 탭을 다시 열면 이번 주부터, 해를 넘는 주의 일·월 경계
// ===========================================================================

describe("#181 QA 추가 — 탭 다시 열기(결정 T3)·해 넘김 주 경계 — SCH-09", () => {
  it("SCH-09 (결정 T3, 완료 조건 2): 다음 주를 보다가 다른 탭에 갔다 오면 [주간 캘린더]는 다시 이번 주(11/23–29)로 연다", async () => {
    const app = await loginToCalendar();
    await moveWeek(app, NEXT_WEEK, WEEK.NEXT);
    await press(app, tab(app, "홈"));
    await app.lib.waitFor(() => expect(tabSelected(app, "홈")).toBe(true), { timeout: 3000 });
    await openSchedule(app);
    await app.lib.waitFor(() => expect(segmentSelected(app, LIST)).toBe(true), { timeout: 3000 });
    await openCalendar(app);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(WEEK.THIS), { timeout: 3000 });
    expect(allText(app)).not.toMatch(WEEK.NEXT);
    expect(thisWeekUsable(app)).toBe(false);
    expect(todayHeaders(app)).toEqual(["11/23"]);
  });

  it("SCH-09 (완료 조건 7·연말 주): 일 2027-01-03 23:30은 12/28–1/3 주의 1월 3일, 월 2027-01-04 00:30은 다음 주(1/4–10)의 1월 4일", async () => {
    const t = buildTrainerWorld();
    const SUN = id(121);
    const MON = id(122);
    const row = (sid: string, start: string, end: string): Row => ({
      id: sid,
      trainer_id: ME,
      group_class_id: null,
      fixed_schedule_id: null,
      kind: "regular",
      mode: "offline",
      starts_at: kst(start),
      ends_at: kst(end),
      status: "scheduled",
      created_at: kst("2026-11-01T10:00:00"),
    });
    t.lesson_sessions?.push(
      row(SUN, "2027-01-03T23:30:00", "2027-01-04T00:15:00"),
      row(MON, "2027-01-04T00:30:00", "2027-01-04T01:20:00"),
    );
    for (const [n, sid] of [
      [123, SUN],
      [124, MON],
    ] as const) {
      t.session_attendees?.push({
        id: id(n),
        session_id: sid,
        ticket_id: TK.F,
        student_id: S.F,
        attendance: "none",
        canceled_by: null,
        deducted: false,
        session_amount: null,
        checked_at: null,
        created_at: kst("2026-11-01T10:00:00"),
      });
    }
    const app = await loginToCalendar(t);
    await moveWeek(app, NEXT_WEEK, WEEK.NEXT);
    await moveWeek(app, NEXT_WEEK, WEEK.EMPTY);
    await moveWeek(app, NEXT_WEEK, /12월 14일/);
    await moveWeek(app, NEXT_WEEK, /12월 21일/);
    await moveWeek(app, NEXT_WEEK, WEEK.NEW_YEAR);
    expect(dayOf(app, cardAt(app, "23:30", "00:15"))).toBe("1/3");
    expect(cardsAt(app, "00:30", "01:20")).toHaveLength(0);
    expect(cards(app)).toHaveLength(2); // 1/2 새싹 + 1/3 23:30 가득
    await moveWeek(app, NEXT_WEEK, /1월 4일\s*[–~-]\s*(\d{4}년\s*)?(1월\s*)?10일/);
    expect(dayOf(app, cardAt(app, "00:30", "01:20"))).toBe("1/4");
    expect(cardsAt(app, "23:30", "00:15")).toHaveLength(0);
    expect(cards(app)).toHaveLength(1);
    // [이전 주]로 해를 거꾸로 넘어 연말 주로, [이번 주]로 11/23 주로
    await moveWeek(app, PREV_WEEK, WEEK.NEW_YEAR);
    expect(cards(app)).toHaveLength(2);
    await moveWeek(app, THIS_WEEK, WEEK.THIS);
    expect(cards(app)).toHaveLength(7);
    expect(segmentSelected(app, CALENDAR)).toBe(true);
  });
});
