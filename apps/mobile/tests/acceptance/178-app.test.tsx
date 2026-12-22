// #178 트레이너 일정 변경·회차 취소·보강 만들기 인수 테스트(QA) — 렌더 테스트. 완료 조건 1·2·3·5·7·8·9·10·11(앱).
// 근거: 이슈 #178 완료 조건, 팀장 결정 T1~T5(추천안), docs/screens.md T-08·T-11·T-12·T-14 "#178 범위",
//   docs/erd.md 4장 "회차 시간 변경·회차 취소·보강", PRD SCH-03, SCH-06, SCH-08, ATT-01, ATT-02, NOTI-02
//   서버 규칙의 판정은 supabase/tests/acceptance/178-manage-session.test.ts. 완료 조건 12·13의 알림 이동(C-06)은 #85 기존 테스트가 본다.
//
// 디자인(아트보드)이 아직 없다. 단정하는 글자는 문서·이슈에 있는 것과 아래 계약뿐이다:
//   [일정 변경]·[회차 취소](T-12 회차 관리), [보강 만들기](T-08), "취소됨"·"보강"(배지), 확인 창 안내의 "차감되지 않"·"알림"
//   (이슈 완료 조건 5 문구 "사전 취소로 처리해 수강권이 차감되지 않아요. 학생에게 알림이 가요."의 일부).
//
// 서버 함수: 앱은 supabase-js `functions.invoke("manage-session", { body })`로 부른다(계약은 178-fixture.ts 머리말).
//   body: { action: "reschedule", session_id, starts_at } | { action: "cancel", session_id }
//       | { action: "makeup", ticket_id, starts_at, duration_min }
//   starts_at은 시간대가 든 ISO 시각 글자(서울 "+09:00"이든 "Z"든 같은 순간이면 된다). ends_at·status·kind는 보내지 않는다.
//   성공 { ok: true, session_id }, 실패 { ok: false, error } — not_changeable · has_homework · starts_in_past ·
//     exceeds_valid_until · no_makeup_left · not_found · invalid_request
//   대역은 성공하면 서버처럼 표를 바꾼다(회차·참여 행·알림 행). 이름이 다르면 실제처럼 404.
//   회차 시간·상태를 앱이 직접 쓰면(lesson_sessions·session_attendees update) 실제 서버는 거절한다(결정 T1, 178-rls.test.ts).
//   대역 표에 그런 쓰기가 있으면 실패로 본다.
// 표에는 "로그인한 트레이너에게 RLS가 보여 주는 행"만 둔다(#63·#71·#73·#82와 같다).
//
// 화면을 찾는 방법(개발·디자인에게 드리는 계약. #63·#71·#73·#82와 같은 것은 생략)
//   - T-12는 /session/<회차 id>로 연다(#71과 같다). [일정 변경]·[회차 취소]는 글자가 정확히 그것인 요소(누르면 동작).
//     보이지 않아야 할 때는 그 글자가 화면에 없다("준비 중"으로 남기지 않는다).
//   - [일정 변경]을 누르면 같은 화면의 시트(또는 새 화면)에 "날짜"·"시각" 칸(이름에 그 낱말)이 열린다. 칸 모양은 #82 T-09와 같다:
//       (가) TextInput(accessibilityLabel 또는 placeholder에 이름), 값 "YYYY-MM-DD"·"HH:MM"(24시간)
//       (나) design 3장 PickerField: role "button", accessibilityLabel "이름, 보이는 값". 누르면 iOS 선택기(실제 라이브러리)가 열린다.
//     처음 값은 지금 회차의 날짜·시작 시각(서울). 저장은 role "button", 이름에 "저장".
//   - 오류 안내(칸 아래 또는 화면 글): 지금 이전이면 "지난"·"이전"·"지금" 중 하나가 든 글, 유효기간을 넘으면 "유효기간"이 든 글.
//     앱이 먼저 검사해도(서버를 부르지 않음) 되고 서버 오류 코드로 안내해도 된다. 어느 쪽이든 입력값은 남는다.
//   - [회차 취소] → 확인 창: (가) Alert.alert(제목·본문에 "차감되지 않"과 "알림"이 든 글, 버튼 [닫는 버튼, 실행 버튼])
//     실행 버튼은 style "destructive"이거나 글자에 "회차 취소"·"취소하기"가 든다. 닫는 버튼은 style "cancel"이거나 다른 하나.
//     (나) 화면 안 창: "차감되지 않"이 든 글과 role button 둘(실행 버튼 이름에 "회차 취소"·"취소하기")을 함께 담은 요소.
//   - 숙제가 붙은 회차의 [회차 취소]: "숙제가 있"·"숙제가 붙"이 든 안내(Alert 또는 화면 글). 회차는 그대로다.
//     앱이 먼저 막아도 되고(서버를 부르지 않음) 확인 뒤 서버 has_homework로 안내해도 된다.
//   - T-08 수강권 카드의 [보강 만들기]: 글자가 정확히 그것인 요소. 보강할 수 있는 횟수(결정 T4)가 0이면 그 요소나 조상이
//     disabled(accessibilityState.disabled 또는 disabled prop)이고 카드에 "잡혀 있"이 든 이유가 보인다
//     (이슈 예시 "남은 횟수가 모두 일정에 잡혀 있어요", 문구는 디자인 — 다르게 정하면 `[질문] 받는 역할: QA`).
//   - T-14(보강 만들기): "날짜"·"시각"·"레슨 길이" 칸(레슨 길이는 TextInput, 분 숫자). 레슨 길이 처음 값 = 그 수강권 회차의 길이(이
//     준비 데이터에서는 모두 45분). 저장은 role "button" 이름에 "저장". 성공하면 T-08(같은 주소)로 돌아간다.
//     레슨 길이가 10~240 밖이면 서버를 부르지 않고 "240"이 든 안내.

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
// 시각: 2026-11-23(월) 12:00 KST (#73·#82와 같은 방법)
// ---------------------------------------------------------------------------

const NOW = Date.parse("2026-11-23T03:00:00Z");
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

const ME = "0f178a0a-0000-4000-8000-0000000qa178";
const ME_NAME = "한소리";
const id = (n: number) => `00000000-0000-4178-8178-${String(n).padStart(12, "0")}`;

const S = {
  P: id(1), // 새싹 — 파일럿 무료 1:1 정기 8회(상품 없음), 남은 6, 회차 45분, 보강 가능 2
  F: id(2), // 가득 — 1:1 정기 4회(60분), 남은 2, 유효기간 2026-12-10, 예정 미체크 2 → 보강 가능 0
} as const;
const NICK: Record<string, string> = { [S.P]: "새싹", [S.F]: "가득" };
const PRIVATE: Record<string, { legal_name: string; birth_date: string; phone: string }> = {
  [S.P]: { legal_name: "테스트새싹", birth_date: "2003-04-05", phone: "01000001781" },
  [S.F]: { legal_name: "테스트가득", birth_date: "2001-02-03", phone: "01000001782" },
};
const E = { P: id(11), F: id(12) } as const;
const TK = { P: id(21), F: id(22) } as const;
const PR_F = id(31);
const FS = { P: id(41), F: id(42) } as const;
const SS = {
  P_PAST: id(101), // 11/21(토) 09:30 출석(차감)
  P_TODAY: id(102), // 11/23(월) 10:00 none — 시작함
  P_CANCELED: id(103), // 11/25(수) 19:00 취소됨(사전 취소 trainer)
  P_NEXT: id(104), // 11/28(토) 09:30 none — 시작 전
  P_HW: id(105), // 12/05(토) 09:30 none, 숙제가 붙어 있다
  P_MK: id(106), // 11/30(월) 14:00 보강 none
  F1: id(111), // 11/25(수) 20:00 none
  F2: id(112), // 12/02(수) 20:00 none
} as const;
/** 다른 트레이너의 회차(RLS로 0행) */
const OTHER_SESSION = id(999);
const HW = id(201);
const HW_TITLE = "호흡 — 4초 들숨, 8초 날숨";
const P_MINUTES = 45;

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

function buildTrainerWorld(): Tables {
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
    link_slug: "qa178-me",
    approval_status: "approved",
    is_pilot: true,
    listed: true,
    approved_at: kst("2026-10-01T10:00:00"),
    created_at: kst("2026-09-01T10:00:00"),
  };
  const products: Row[] = [
    {
      id: PR_F,
      trainer_id: ME,
      lesson_type: "private",
      ticket_type: "regular",
      session_count: 4,
      price: 240_000,
      duration_min: 60,
      active: true,
      created_at: kst("2026-10-01T10:00:00"),
    },
  ];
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
      total: number;
      remaining: number;
      price: number;
      validUntil: string;
    },
  ): Row => ({
    id: tid,
    enrollment_id: eid,
    product_id: v.product,
    payment_id: null,
    lesson_type: "private",
    ticket_type: "regular",
    total_sessions: v.total,
    remaining_sessions: v.remaining,
    price_paid: v.price,
    fee_rate: v.price === 0 ? null : 0.08,
    valid_until: v.validUntil,
    group_class_id: null,
    status: "active",
    end_reason: null,
    created_at: kst("2026-11-01T10:00:00"),
  });
  const session = (
    sid: string,
    fs: string | null,
    kind: "regular" | "makeup",
    start: string,
    minutes: number,
    status = "scheduled",
  ): Row => ({
    id: sid,
    trainer_id: ME,
    group_class_id: null,
    fixed_schedule_id: fs,
    kind,
    mode: "offline",
    starts_at: kst(start),
    ends_at: new RealDate(new RealDate(kst(start)).getTime() + minutes * 60_000).toISOString(),
    status,
    created_at: kst("2026-11-01T10:00:00"),
  });
  const att = (
    aid: number,
    sid: string,
    tid: string,
    student: string,
    attendance: string,
    canceledBy: string | null = null,
  ): Row => {
    const deducted = attendance === "present" || attendance === "absent" || attendance === "makeup";
    return {
      id: id(aid),
      session_id: sid,
      ticket_id: tid,
      student_id: student,
      attendance,
      canceled_by: canceledBy,
      deducted,
      session_amount: deducted ? 0 : null,
      checked_at: attendance === "none" ? null : kst("2026-11-21T10:30:00"),
      created_at: kst("2026-11-01T10:00:00"),
    };
  };
  const fixed = (fid: string, tid: string): Row => ({
    id: fid,
    ticket_id: tid,
    group_class_id: null,
    effective_from: "2026-11-01",
    effective_to: null,
    created_at: kst("2026-11-01T10:00:00"),
  });
  const slot = (n: number, fid: string, weekday: number, time: string): Row => ({
    id: id(n),
    fixed_schedule_id: fid,
    weekday,
    start_time: `${time}:00`,
    created_at: kst("2026-11-01T10:00:00"),
  });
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
    lesson_products: products,
    group_classes: [],
    fixed_schedules: [fixed(FS.P, TK.P), fixed(FS.F, TK.F)],
    fixed_schedule_slots: [slot(51, FS.P, 6, "09:30"), slot(52, FS.F, 3, "20:00")],
    enrollments: [enrollment(E.P, S.P, true), enrollment(E.F, S.F, false)],
    tickets: [
      ticket(TK.P, E.P, {
        product: null,
        total: 8,
        remaining: 6,
        price: 0,
        validUntil: "2027-11-23",
      }),
      ticket(TK.F, E.F, {
        product: PR_F,
        total: 4,
        remaining: 2,
        price: 240_000,
        validUntil: "2026-12-10",
      }),
    ],
    payments: [],
    lesson_sessions: [
      session(SS.P_PAST, FS.P, "regular", "2026-11-21T09:30:00", P_MINUTES),
      session(SS.P_TODAY, FS.P, "regular", "2026-11-23T10:00:00", P_MINUTES),
      session(SS.P_CANCELED, FS.P, "regular", "2026-11-25T19:00:00", P_MINUTES, "canceled"),
      session(SS.P_NEXT, FS.P, "regular", "2026-11-28T09:30:00", P_MINUTES),
      session(SS.P_HW, FS.P, "regular", "2026-12-05T09:30:00", P_MINUTES),
      session(SS.P_MK, null, "makeup", "2026-11-30T14:00:00", P_MINUTES),
      session(SS.F1, FS.F, "regular", "2026-11-25T20:00:00", 60),
      session(SS.F2, FS.F, "regular", "2026-12-02T20:00:00", 60),
    ],
    session_attendees: [
      att(301, SS.P_PAST, TK.P, S.P, "present"),
      att(302, SS.P_TODAY, TK.P, S.P, "none"),
      att(303, SS.P_CANCELED, TK.P, S.P, "pre_canceled", "trainer"),
      att(304, SS.P_NEXT, TK.P, S.P, "none"),
      att(305, SS.P_HW, TK.P, S.P, "none"),
      att(306, SS.P_MK, TK.P, S.P, "none"),
      att(311, SS.F1, TK.F, S.F, "none"),
      att(312, SS.F2, TK.F, S.F, "none"),
    ],
    homeworks: [
      {
        id: HW,
        session_id: SS.P_HW,
        trainer_id: ME,
        description: `${HW_TITLE}\n하루 10분씩 연습해 주세요.`,
        due_at: kst("2026-12-11T23:59:00"),
        created_at: kst("2026-11-22T19:00:00"),
      },
    ],
    homework_targets: [
      { id: id(211), homework_id: HW, student_id: S.P, created_at: kst("2026-11-22T19:00:00") },
    ],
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

const TEST_SUPABASE_URL = "https://qa178testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa178_test_key";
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
const DOUBLES_KEY = "__qa178_doubles__";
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
          access_token: "qa178-access-token",
          refresh_token: "qa178-refresh-token",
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
                  id: "qa178",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa178testref.supabase.co/auth/v1/authorize?provider=kakao",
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
          error: { message: "QA 대역: #178은 rpc를 쓰지 않는다", code: "PGRST202" },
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
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa178-auth-code`,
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
const HOMEWORK_BLOCK = /숙제가 (있|붙)/;
const PAST_MESSAGE = /지난|이전|지금/;
const VALID_MESSAGE = /유효기간/;
const NO_MAKEUP_REASON = /잡혀 있/;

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
/** 칸에 보이는 값으로 받아 줄 모양: 날짜 "2026-11-23"·"2026년 11월 23일"·"2026.11.23"·"11월 23일", 시각 "09:30"·"오전 9:30" */
function valueForms(value: string): string[] {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (date) {
    const [, y, m, dd] = date;
    const md = `${Number(m)}월 ${Number(dd)}일`;
    return [value, `${y}년 ${md}`, `${y}.${m}.${dd}`, md];
  }
  const time = /^(\d{2}):(\d{2})$/.exec(value);
  if (time) {
    const h = Number(time[1]);
    const half = h < 12 ? "오전" : "오후";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return [value, `${half} ${h12}:${time[2]}`];
  }
  return [value];
}
/** 칸의 지금 값이 value인가(TextInput은 value/defaultValue 그대로, 고르는 칸은 보이는 값 모양 중 하나) */
function expectValue(app: App, re: RegExp, value: string, index = 0) {
  const node = field(app, re, index);
  if (node.type === "TextInput") {
    expect(String(node.props.value ?? node.props.defaultValue ?? "")).toBe(value);
    return;
  }
  const label = labelOf(node);
  expect(valueForms(value).some((f) => label.includes(f))).toBe(true);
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
async function openRoute(app: App, url: string) {
  await app.lib.act(async () => {
    app.lib.testRouter.push(url as never);
  });
  await flush(app);
}
/** T-12를 연다(/session/<id>, #71과 같은 주소) */
async function openSession(sessionId: string, tables?: Tables) {
  const app = await loginToTrainerHome(tables);
  await openRoute(app, `/session/${sessionId}`);
  await settle(app);
  await app.lib.waitFor(() => expect(allText(app)).toMatch(/새싹|가득|볼 수 없/), {
    timeout: 3000,
  });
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
const invokeBody = (i: number) => d().invokes[i]?.body as ManageBody | undefined;
const sessionOf = (sid: string) => d().tables.lesson_sessions?.find((s) => s.id === sid);
const directSessionWrites = () =>
  d().writes.filter((w) => w.table === "lesson_sessions" || w.table === "session_attendees");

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
/** 숙제 때문에 막혔다는 안내(Alert 또는 화면 글) */
const homeworkBlocked = (app: App) =>
  alertCalls().some((c) => alertMentions(c, HOMEWORK_BLOCK)) || HOMEWORK_BLOCK.test(allText(app));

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
// 1 [일정 변경]·[회차 취소]가 보이는 회차
// ===========================================================================

describe("#178 완료 조건 1 T-12 [일정 변경]·[회차 취소]는 시작 전·scheduled·미차감 회차에만 — SCH-03, SCH-06 (결정 T2)", () => {
  it("SCH-03 SCH-06: 시작 전 회차(11/28)에는 둘 다 있고 '준비 중'이 아니다", async () => {
    const app = await openSession(SS.P_NEXT);
    expect(exactText(app, RESCHEDULE)).toHaveLength(1);
    expect(exactText(app, CANCEL)).toHaveLength(1);
    await openReschedule(app);
    expect(alertCalls().some((c) => alertMentions(c, /준비 중/))).toBe(false);
  });

  it.each<[string, string]>([
    ["이미 시작한 회차(오늘 10:00)", SS.P_TODAY],
    ["지난 출석 회차", SS.P_PAST],
    ["취소된 회차", SS.P_CANCELED],
  ])("SCH-03 SCH-06: %s에는 둘 다 없다", async (_w, sid) => {
    const app = await openSession(sid);
    expect(exactText(app, RESCHEDULE)).toHaveLength(0);
    expect(exactText(app, CANCEL)).toHaveLength(0);
  });

  it("SCH-03: 다른 트레이너의 회차는 '볼 수 없' 상태이고 두 버튼이 없다", async () => {
    const app = await openSession(OTHER_SESSION);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/볼 수 없/), { timeout: 3000 });
    expect(exactText(app, RESCHEDULE)).toHaveLength(0);
    expect(exactText(app, CANCEL)).toHaveLength(0);
  });
});

// ===========================================================================
// 2·3 일정 변경
// ===========================================================================

describe("#178 완료 조건 2 [일정 변경]: 날짜·시작 시각, 처음 값은 지금 회차, 저장하면 서버 함수로 — SCH-03 (결정 T1)", () => {
  it("SCH-03: 처음 값은 11/28·09:30(서울)이다", async () => {
    const app = await openSession(SS.P_NEXT);
    await openReschedule(app);
    expectValue(app, /날짜/, "2026-11-28");
    expectValue(app, /시각/, "09:30");
  });

  it("SCH-03: 11/29 18:00으로 저장 → manage-session reschedule(starts_at만), 시트가 닫히고 T-12에 새 일시, 직접 쓰기 없음", async () => {
    const app = await openSession(SS.P_NEXT);
    await openReschedule(app);
    await setValue(app, /날짜/, "2026-11-29");
    await setValue(app, /시각/, "18:00");
    await pressSave(app);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1), { timeout: 3000 });
    expect(d().invokes[0]?.name).toBe("manage-session");
    const body = invokeBody(0) as ManageBody & Record<string, unknown>;
    expect(body.action).toBe("reschedule");
    expect(body.session_id).toBe(SS.P_NEXT);
    expect(typeof body.starts_at).toBe("string");
    expect(new RealDate(body.starts_at as string).getTime()).toBe(
      Date.parse("2026-11-29T18:00:00+09:00"),
    );
    for (const k of ["ends_at", "status", "kind", "trainer_id"])
      expect(Object.keys(body)).not.toContain(k);
    expect(directSessionWrites()).toEqual([]);
    await app.lib.waitFor(() => expect(sheetOpen(app)).toBe(false), { timeout: 3000 });
    expect(pathname(app)).toContain(SS.P_NEXT);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/11월 29일/), { timeout: 3000 });
    expect(allText(app)).toMatch(/오후 6:00|18:00/);
    // 끝은 원래 길이(45분)만큼: 서버(대역)가 정한다
    expect(sessionOf(SS.P_NEXT)?.ends_at).toBe(
      new RealDate("2026-11-29T18:45:00+09:00").toISOString(),
    );
  });
});

describe("#178 완료 조건 3 지금 이전·유효기간 뒤면 저장하지 않고 이유를 안내, 입력값은 남는다 — SCH-03", () => {
  it("SCH-03: 지난 시각(오늘 09:00) → 안내, 회차 그대로, 입력값 남음", async () => {
    const app = await openSession(SS.P_NEXT);
    await openReschedule(app);
    await setValue(app, /날짜/, TODAY);
    await setValue(app, /시각/, "09:00");
    const before = JSON.stringify(sessionOf(SS.P_NEXT));
    await pressSave(app);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(PAST_MESSAGE), { timeout: 3000 });
    expect(JSON.stringify(sessionOf(SS.P_NEXT))).toBe(before);
    expect(sheetOpen(app)).toBe(true);
    expectValue(app, /날짜/, TODAY);
    expectValue(app, /시각/, "09:00");
  });

  it("SCH-03: 수강권 유효기간(2026-12-10) 다음 날 → '유효기간' 안내, 회차 그대로, 입력값 남음", async () => {
    const app = await openSession(SS.F1);
    await openReschedule(app);
    await setValue(app, /날짜/, "2026-12-11");
    await setValue(app, /시각/, "20:00");
    const before = JSON.stringify(sessionOf(SS.F1));
    await pressSave(app);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(VALID_MESSAGE), { timeout: 3000 });
    expect(JSON.stringify(sessionOf(SS.F1))).toBe(before);
    expect(sheetOpen(app)).toBe(true);
    expectValue(app, /날짜/, "2026-12-11");
    expectValue(app, /시각/, "20:00");
  });
});

// ===========================================================================
// 5·6·7·8 회차 취소
// ===========================================================================

describe("#178 완료 조건 5·6·8 [회차 취소]: 확인 창 뒤에만, 취소되면 '취소됨'이고 버튼이 없다 — SCH-06, ATT-02", () => {
  it("SCH-06: [회차 취소]를 누르면 확인 창(차감되지 않음·알림 안내)만 뜨고 아직 부르지 않는다, 닫으면 그대로", async () => {
    const app = await openSession(SS.P_NEXT);
    const before = await pressCancel(app);
    const dialog = await waitConfirm(app, before);
    expect(dialog.text).toContain(CONFIRM_TEXT);
    expect(dialog.text).toContain("알림");
    expect(d().invokes).toEqual([]);
    await dialog.press("dismiss");
    await flush(app);
    expect(d().invokes).toEqual([]);
    expect(sessionOf(SS.P_NEXT)?.status).toBe("scheduled");
  });

  it("SCH-06 ATT-02: 확인하면 manage-session cancel, T-12가 '취소됨'이 되고 [일정 변경]·[회차 취소]·[출결 체크]·[숙제 등록]이 없다", async () => {
    const app = await openSession(SS.P_NEXT);
    const before = await pressCancel(app);
    const dialog = await waitConfirm(app, before);
    await dialog.press("confirm");
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1), { timeout: 3000 });
    expect(d().invokes[0]?.name).toBe("manage-session");
    expect(invokeBody(0)).toEqual({ action: "cancel", session_id: SS.P_NEXT });
    expect(directSessionWrites()).toEqual([]);
    await app.lib.waitFor(() => expect(exactText(app, "취소됨").length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    for (const label of [RESCHEDULE, CANCEL, "출결 체크", "숙제 등록"])
      expect(exactText(app, label)).toHaveLength(0);
  });

  it("SCH-06: 부르는 동안 다시 누를 수 없다(두 번째 호출이 없다)", async () => {
    const app = await openSession(SS.P_NEXT);
    let release: () => void = () => undefined;
    d().invokeHold = {
      promise: new Promise<void>((r) => (release = r)),
      resolve: () => release(),
    };
    const before = await pressCancel(app);
    const dialog = await waitConfirm(app, before);
    await dialog.press("confirm");
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1), { timeout: 3000 });
    const again = exactText(app, CANCEL)[0];
    if (again && !isDisabledButton(again)) {
      const count = confirmShownCount(app);
      await press(app, again);
      if (confirmShownCount(app) > count) {
        const second = await waitConfirm(app, count);
        await second.press("confirm").catch(() => undefined);
      }
    }
    await flush(app);
    expect(d().invokes).toHaveLength(1);
    d().invokeHold?.resolve();
    await flush(app);
  });

  it("SCH-06 SCH-09: 취소 뒤 T-11 일정 목록에 '취소됨'이 하나 더 보인다", async () => {
    const app = await loginToTrainerHome();
    await press(app, tab(app, "일정"));
    await app.lib.waitFor(() => expect(tabSelected(app, "일정")).toBe(true), { timeout: 3000 });
    await settle(app);
    const canceledBefore = exactText(app, "취소됨").length;
    await stopApp();
    const t = buildTrainerWorld();
    mockManage(t, { action: "cancel", session_id: SS.P_NEXT });
    const after = await loginToTrainerHome(t);
    await press(after, tab(after, "일정"));
    await after.lib.waitFor(() => expect(tabSelected(after, "일정")).toBe(true), { timeout: 3000 });
    await settle(after);
    await after.lib.waitFor(
      () => expect(exactText(after, "취소됨").length).toBe(canceledBefore + 1),
      { timeout: 3000 },
    );
  });
});

describe("#178 완료 조건 7 숙제가 붙은 회차는 취소하지 않고 이유를 안내 — SCH-06 (결정 T2)", () => {
  it("SCH-06: 12/05 회차(숙제 있음) [회차 취소] → '숙제가 있…' 안내, 회차·참여 행 그대로", async () => {
    const app = await openSession(SS.P_HW);
    const before = await pressCancel(app);
    await flush(app);
    // 앱이 먼저 막지 않았다면 확인 창 → 확인 → 서버 has_homework
    if (!homeworkBlocked(app) && confirmShownCount(app) > before) {
      const dialog = await waitConfirm(app, before);
      await dialog.press("confirm");
    }
    await app.lib.waitFor(() => expect(homeworkBlocked(app)).toBe(true), { timeout: 3000 });
    expect(sessionOf(SS.P_HW)?.status).toBe("scheduled");
    expect(d().tables.session_attendees?.find((a) => a.session_id === SS.P_HW)?.attendance).toBe(
      "none",
    );
    expect(directSessionWrites()).toEqual([]);
  });
});

// ===========================================================================
// 9·10 보강 만들기
// ===========================================================================

describe("#178 완료 조건 9 T-08 [보강 만들기]는 보강할 수 있는 횟수가 1 이상일 때만 — SCH-08 (결정 T4)", () => {
  it("SCH-08: 새싹(남은 6 − 예정 미체크 4 = 2) → 누를 수 있고 '준비 중'이 아니다(T-14가 열린다)", async () => {
    const app = await loginToTrainerHome();
    await openStudent(app, S.P);
    const node = exactText(app, MAKEUP)[0];
    expect(node).toBeTruthy();
    expect(isDisabledButton(node)).toBe(false);
    await press(app, node);
    await app.lib.waitFor(() => expect(fields(app, /레슨 길이/).length).toBe(1), { timeout: 3000 });
    expect(alertCalls().some((c) => alertMentions(c, /준비 중/))).toBe(false);
  });

  it("SCH-08: 가득(남은 2 − 예정 미체크 2 = 0) → 누를 수 없고 이유('잡혀 있')가 보인다, 눌러도 T-14가 열리지 않는다", async () => {
    const app = await loginToTrainerHome();
    const url = await openStudent(app, S.F);
    const node = exactText(app, MAKEUP)[0];
    expect(node).toBeTruthy();
    expect(isDisabledButton(node)).toBe(true);
    expect(allText(app)).toMatch(NO_MAKEUP_REASON);
    await app.lib.fireEvent.press(node as never).catch(() => undefined);
    await flush(app);
    expect(pathname(app)).toBe(url);
    expect(fields(app, /레슨 길이/)).toHaveLength(0);
    expect(d().invokes).toEqual([]);
  });
  // 팀장 결정(2026-12-22 QA 판정 때): [보강 만들기]는 끝나지 않은 수강권이면 유형과 상관없이 같은 규칙(erd 4장).
  // design.md의 "1:1" 표현은 디자인이 나중에 맞춘다. 서버는 178-manage-session "그룹 수강권 학생의 보강"에서 판정.
  it("SCH-08: 그룹 수강권(남은 6 − 예정 미체크 4 = 2)도 [보강 만들기]를 누를 수 있고 T-14가 열린다", async () => {
    const tables = buildTrainerWorld();
    const GC = id(61);
    tables.group_classes = [
      {
        id: GC,
        trainer_id: ME,
        name: "QA토요반",
        capacity: 4,
        duration_min: P_MINUTES,
        created_at: kst("2026-10-01T10:00:00"),
      },
    ];
    const tk = (tables.tickets ?? []).find((t) => t.id === TK.P) as Row;
    tk.lesson_type = "group";
    tk.group_class_id = GC;
    const app = await loginToTrainerHome(tables);
    await openStudent(app, S.P);
    const node = exactText(app, MAKEUP)[0];
    expect(node).toBeTruthy();
    expect(isDisabledButton(node)).toBe(false);
    expect(allText(app)).not.toMatch(NO_MAKEUP_REASON);
    await press(app, node);
    await app.lib.waitFor(() => expect(fields(app, /레슨 길이/).length).toBe(1), { timeout: 3000 });
    expect(alertCalls().some((c) => alertMentions(c, /준비 중/))).toBe(false);
  });
});

describe("#178 완료 조건 10 T-14 보강 만들기: 날짜·시각·레슨 길이 → makeup 회차, T-08로 돌아간다 — SCH-08 (결정 T3·T4)", () => {
  async function openT14() {
    const app = await loginToTrainerHome();
    const url = await openStudent(app, S.P);
    await press(app, exactText(app, MAKEUP)[0]);
    await app.lib.waitFor(() => expect(fields(app, /레슨 길이/).length).toBe(1), { timeout: 3000 });
    return { app, url };
  }

  it("SCH-08: 레슨 길이 처음 값은 그 수강권 회차의 길이(45분)", async () => {
    const { app } = await openT14();
    expectValue(app, /레슨 길이/, String(P_MINUTES));
    expect(fields(app, /날짜/).length).toBe(1);
    expect(fields(app, /시각/).length).toBe(1);
  });

  it("SCH-08: 11/26 19:00·45분 저장 → manage-session makeup, T-08(같은 주소)로 돌아가고 새 보강 회차가 생긴다", async () => {
    const { app, url } = await openT14();
    await setValue(app, /날짜/, "2026-11-26");
    await setValue(app, /시각/, "19:00");
    await pressSave(app);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1), { timeout: 3000 });
    expect(d().invokes[0]?.name).toBe("manage-session");
    const body = invokeBody(0) as ManageBody & Record<string, unknown>;
    expect(body.action).toBe("makeup");
    expect(body.ticket_id).toBe(TK.P);
    expect(body.duration_min).toBe(P_MINUTES);
    expect(new RealDate(body.starts_at as string).getTime()).toBe(
      Date.parse("2026-11-26T19:00:00+09:00"),
    );
    for (const k of ["kind", "student_id", "ends_at", "group_class_id"])
      expect(Object.keys(body)).not.toContain(k);
    expect(directSessionWrites()).toEqual([]);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(url), { timeout: 3000 });
    await app.lib.waitFor(() => expect(fields(app, /레슨 길이/)).toHaveLength(0), {
      timeout: 3000,
    });
    const made = d().tables.lesson_sessions?.filter((s) => s.kind === "makeup") ?? [];
    expect(made).toHaveLength(2);
  });

  it("SCH-08: 레슨 길이 241 → 서버를 부르지 않고 '240'이 든 안내, 입력값 남음", async () => {
    const { app } = await openT14();
    await setValue(app, /날짜/, "2026-11-26");
    await setValue(app, /시각/, "19:00");
    await setValue(app, /레슨 길이/, "241");
    await pressSave(app);
    await flush(app);
    expect(d().invokes).toEqual([]);
    expect(allText(app)).toMatch(/240/);
    expectValue(app, /레슨 길이/, "241");
  });

  it("SCH-08 SCH-03: 지난 시각(오늘 09:00) → 안내, 보강 회차가 생기지 않고 입력값 남음", async () => {
    const { app } = await openT14();
    await setValue(app, /날짜/, TODAY);
    await setValue(app, /시각/, "09:00");
    await pressSave(app);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(PAST_MESSAGE), { timeout: 3000 });
    expect(d().tables.lesson_sessions?.filter((s) => s.kind === "makeup")).toHaveLength(1);
    expectValue(app, /시각/, "09:00");
  });
});

// ===========================================================================
// 11 보강 회차
// ===========================================================================

describe("#178 완료 조건 11 보강 회차는 T-11·T-12에 '보강'으로 보이고 일정 변경·취소를 한다 — SCH-08, SCH-03, SCH-06", () => {
  it("SCH-08: 보강 회차 T-12에 '보강'이 보이고 [일정 변경]·[회차 취소]가 있다, 일반 회차 T-12에는 '보강'이 없다", async () => {
    const app = await openSession(SS.P_MK);
    expect(allText(app)).toMatch(/보강/);
    expect(exactText(app, RESCHEDULE)).toHaveLength(1);
    expect(exactText(app, CANCEL)).toHaveLength(1);
    await stopApp();
    const regular = await openSession(SS.P_NEXT);
    expect(allText(regular)).not.toMatch(/보강/);
  });

  it("SCH-08 SCH-09: T-11 일정 목록에 보강 회차가 '보강'으로 보인다", async () => {
    const app = await loginToTrainerHome();
    await press(app, tab(app, "일정"));
    await app.lib.waitFor(() => expect(tabSelected(app, "일정")).toBe(true), { timeout: 3000 });
    await settle(app);
    await app.lib.waitFor(() => expect(exactText(app, "보강").length).toBeGreaterThan(0), {
      timeout: 3000,
    });
  });

  it("SCH-03 SCH-08: 보강 회차 [일정 변경] → reschedule, 끝은 원래 길이만큼(대역)", async () => {
    const app = await openSession(SS.P_MK);
    await openReschedule(app);
    expectValue(app, /날짜/, "2026-11-30");
    expectValue(app, /시각/, "14:00");
    await setValue(app, /시각/, "16:00");
    await pressSave(app);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1), { timeout: 3000 });
    expect(invokeBody(0)?.action).toBe("reschedule");
    expect(invokeBody(0)?.session_id).toBe(SS.P_MK);
    expect(sessionOf(SS.P_MK)?.kind).toBe("makeup");
  });
});
