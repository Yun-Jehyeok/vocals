// #82 고정 일정 입력과 파일럿 수강권 발급(T-09) 인수 테스트(QA) — 렌더 테스트. 완료 조건 16~20.
// 근거: 이슈 #82 완료 조건(기획 댓글), docs/screens.md T-06~T-09·S-04·6장, docs/decisions.md 2026-12-11 #82,
//   docs/design.md 3장 배지('일정 대기'), #73 C2·C3(T-07·T-08), #81 C20(S-04 '일정 대기' 카드).
//
// T-09는 디자인(아트보드)이 없다. 단정하는 글자는 문서·이슈에 있는 것뿐이다:
//   "일정 입력이 필요한 학생"(T-06), '일정 대기'·"수강권 발급 전"·"수강 중 n명"·"1:1 · 남은 n회"(T-07),
//   "아직 수강권이 없어요"·"1:1 정기권 n회"(T-08·S-04), "준비 중"(T-20·그룹·일회권 일정 자리, T-14는 #178부터 동작),
//   "무료로 발급되고 유효기간은 발급일부터 1년"(T-09 발급 모드), "적용일 이후 아직 하지 않은 회차만 바뀌어요"(T-09 수정 모드),
//   "유효기간 안에 회차를 다 만들 수 없어요"·"파일럿이 끝나 무료 수강권을 발급할 수 없어요"(T-09 오류), [다시 시도].
//
// 서버 함수: 앱은 supabase-js `functions.invoke("set-fixed-schedule", { body })`로 부른다.
//   계약은 supabase/tests/acceptance/82-fixture.ts 머리말과 같다(판정은 82-set-fixed-schedule.test.ts).
//   body (QA가 정한 이름)
//     발급(파일럿, 수강권 없음): { mode: "issue", enrollment_id, session_count, duration_min, effective_from, slots }
//     첫 일정(결제한 waiting_schedule): { mode: "first", ticket_id, effective_from, slots }
//     수정(active 1:1 정기권):          { mode: "change", ticket_id, effective_from, slots }
//     slots = [{ weekday: 0(일)~6(토), start_time: "HH:MM" }], effective_from = "YYYY-MM-DD"(발급·첫 일정은 시작일, 수정은 적용일)
//   성공 { ok: true, ticket_id }, 실패 { ok: false, error: 코드 }
//     코드: invalid_request · not_found · not_pilot · already_issued · exceeds_valid_until (· unauthenticated · not_trainer)
//   대역은 성공하면 서버처럼 표를 바꾼다(수강권·고정 일정·슬롯·회차·참여 행·알림 행). 이름이 다르면 실제처럼 404.
// 표에는 "로그인한 트레이너에게 RLS가 보여 주는 행"만 둔다(#63·#71·#73과 같다).
//
// 화면을 찾는 방법(개발에게 드리는 계약, #63·#71·#73과 같은 것은 생략)
//   - T-09는 T-06·T-08의 [일정 입력]/[일정 수정](글자가 정확히 그것인 요소)으로 연다. 주소는 정하지 않는다.
//   - T-09 입력 칸은 이름으로 찾는다: "횟수"(발급 모드만), "레슨 길이"(발급 모드만, 분) — TextInput(accessibilityLabel 또는 placeholder).
//     "시작일"(발급·첫 일정) 또는 "적용일"(수정), 요일·시각 줄마다 "시각" 칸 하나 — 둘 중 하나:
//       (가) TextInput(accessibilityLabel 또는 placeholder에 이름), 값은 "YYYY-MM-DD"·"HH:MM"(24시간), value(또는 defaultValue)로 읽는다
//       (나) design 3장 PickerField(src/components/DueDatePicker.tsx 모양): role "button", accessibilityLabel이 "이름, 보이는 값".
//            누르면 iOS 기기 선택기(@react-native-community/datetimepicker 9.2.1, mock 없이 실제 것)가 열리고 [고르기]나 [확인]으로 정한다.
//            테스트는 렌더 트리의 호스트 RNDateTimePicker(props.date 밀리초 숫자, props.mode, onChange)를 찾아
//            실기기처럼 onChange({ nativeEvent: { timestamp, utcOffset: 540 } })를 보낸다. 라이브러리가 이것을
//            onValueChange(e, Date) 또는 onChange({ type: "set", … }, Date)로 바꿔 화면에 넘긴다(둘 다 된다).
//            mode는 날짜 칸이 "date"·"datetime", 시각 칸이 "time"·"datetime". 날짜는 그날 00:00(서울), 시각은 오늘 그 시각(서울)을 보낸다.
//            Android의 DateTimePickerAndroid.open(명령형)은 테스트(jest-expo iOS)에서 보이지 않으니 iOS 경로가 있어야 한다.
//            보이는 값은 날짜 "2026-11-23"·"2026년 11월 23일"·"2026.11.23"·"11월 23일", 시각 "09:30"·"오전 9:30" 중 하나.
//     r번째 "시각" 칸이 r번째 줄이다. 수정 모드는 지금 값을 채워 보인다.
//   - 요일: 줄마다 글자가 정확히 "일"·"월"·"화"·"수"·"목"·"금"·"토"인 요소(칩). r번째 "월"이 r번째 줄의 월이다.
//     누르면 고른다(줄마다 요일 하나). 고른 값은 그 요소나 조상의 accessibilityState.selected/checked로 알린다.
//   - 줄 더하기: role "button", 이름에 "추가". 저장: role "button", 이름에 "저장"·"발급"·"완료" 중 하나.
//   - 입력값 오류는 서버를 부르지 않고 칸 아래 안내(횟수는 "100", 길이는 "240", 시작일·적용일은 "오늘", 같은 요일·시각은 "같은" 또는 "중복"이 든 글).
//   - 서버 오류: exceeds_valid_until·not_pilot은 T-09에 그대로 남아 안내 문구, already_issued·not_found는 T-08을 다시 불러온다.
//     네트워크 오류는 입력값을 지우지 않고 [다시 시도](role "button"). 누르면 같은 body로 다시 부른다.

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
// 시각: 2026-11-23(월) 12:00 KST (#73과 같은 방법)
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

const ME = "0f82a0a0-0000-4000-8000-0000000qa082";
const ME_NAME = "한소리";
const id = (n: number) => `00000000-0000-4082-8082-${String(n).padStart(12, "0")}`;

const S = {
  NEW: id(1), // 새싹 — 파일럿 링크(pilot_free), 수강권 없음, active → 발급 대상
  WD: id(2), // 탈퇴생 — pilot_free, 수강권 없음, 탈퇴(withdrawn) → 어디에도 없다
  ENDED: id(3), // 끝난생 — pilot_free, 끝난 파일럿 수강권만(다시 발급은 범위 밖) → T-07·T-06에 없다
  INQ: id(4), // 문의생 — marketplace(pilot_free 아님), 수강권 없음 → 어디에도 없다
  W1: id(5), // 가을하늘 — 결제한 waiting_schedule 1:1(상품 4회·60분)
  S1: id(6), // 민트초코 — active 1:1 정기권 8회, 고정 일정 토 09:30
  G1: id(7), // 새벽감성 — 그룹 active
  ONE: id(8), // 한번만 — 일회권 active
} as const;
const NICK: Record<string, string> = {
  [S.NEW]: "새싹",
  [S.WD]: "탈퇴생",
  [S.ENDED]: "끝난생",
  [S.INQ]: "문의생",
  [S.W1]: "가을하늘",
  [S.S1]: "민트초코",
  [S.G1]: "새벽감성",
  [S.ONE]: "한번만",
};
/** 가짜 본인인증 값(실제 사람 값이 아니다). 끝나지 않은 수강권이 있는 학생 것만 RLS가 보여 준다 */
const PRIVATE: Record<string, { legal_name: string; birth_date: string; phone: string }> = {
  [S.W1]: { legal_name: "테스트가을", birth_date: "2003-04-05", phone: "01000000821" },
  [S.S1]: { legal_name: "테스트민트", birth_date: "2001-02-03", phone: "01000000822" },
  [S.G1]: { legal_name: "테스트새벽", birth_date: "2002-03-04", phone: "01000000823" },
  [S.ONE]: { legal_name: "테스트한번", birth_date: "2002-05-06", phone: "01000000824" },
};
const GC = id(20);
const GC_NAME = "저녁 그룹반";
const E = {
  NEW: id(41),
  WD: id(42),
  ENDED: id(43),
  INQ: id(44),
  W1: id(45),
  S1: id(46),
  G1: id(47),
  ONE: id(48),
} as const;
const TK = { ENDED: id(31), W1: id(32), S1: id(33), G1: id(34), ONE: id(35) } as const;
const P = { PRIVATE8: id(51), GROUP8: id(52), PRIVATE4: id(53), SINGLE: id(54) } as const;
const FS_S1 = id(61);
const SS = {
  S1_PAST: id(101), // 11/21(토) 09:30 출석(차감)
  S1_NEXT: id(102), // 11/28(토) 09:30 none
  S1_NEXT2: id(103), // 12/05(토) 09:30 none
} as const;

interface WorldOptions {
  /** 내가 파일럿이 해제된 트레이너(기본 파일럿) */
  unpiloted?: boolean;
}

function user(uid: string, role: string, nickname: string, status = "active"): Row {
  return {
    id: uid,
    role,
    nickname,
    profile_image_url: null,
    status,
    created_at: kst("2026-09-01T10:00:00"),
  };
}

function buildTrainerWorld(o: WorldOptions = {}): Tables {
  const users: Row[] = [
    user(ME, "trainer", "한소리닉"),
    ...Object.entries(NICK).map(([uid, n]) =>
      user(uid, "student", n, uid === S.WD ? "withdrawn" : "active"),
    ),
  ];
  const profile: Row = {
    user_id: ME,
    display_name: ME_NAME,
    bio: null,
    career: null,
    lesson_place: null,
    region_id: null,
    link_slug: "qa82-me",
    approval_status: "approved",
    is_pilot: !o.unpiloted,
    listed: true,
    approved_at: kst("2026-10-01T10:00:00"),
    created_at: kst("2026-09-01T10:00:00"),
  };
  const product = (
    pid: string,
    lesson: string,
    ticketType: string,
    count: number,
    price: number,
    minutes: number,
  ): Row => ({
    id: pid,
    trainer_id: ME,
    lesson_type: lesson,
    ticket_type: ticketType,
    session_count: count,
    price,
    duration_min: minutes,
    active: true,
    created_at: kst("2026-10-01T10:00:00"),
  });
  const products = [
    product(P.PRIVATE8, "private", "regular", 8, 440_000, 50),
    product(P.GROUP8, "group", "regular", 8, 320_000, 60),
    product(P.PRIVATE4, "private", "regular", 4, 240_000, 60),
    product(P.SINGLE, "private", "single", 1, 60_000, 50),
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
  const enrollment = (eid: string, sid: string, pilot: boolean, source = "trainer_link"): Row => ({
    id: eid,
    student_id: sid,
    trainer_id: ME,
    source,
    pilot_free: pilot,
    created_at: kst("2026-11-20T10:00:00"),
  });
  const enrollments = [
    enrollment(E.NEW, S.NEW, true),
    enrollment(E.WD, S.WD, true),
    enrollment(E.ENDED, S.ENDED, true),
    enrollment(E.INQ, S.INQ, false, "marketplace"),
    enrollment(E.W1, S.W1, false),
    enrollment(E.S1, S.S1, false),
    enrollment(E.G1, S.G1, false),
    enrollment(E.ONE, S.ONE, false),
  ];
  const ticket = (
    tid: string,
    eid: string,
    v: {
      product: string | null;
      lesson: string;
      type: string;
      total: number;
      remaining: number;
      price: number;
      status: string;
      group?: string | null;
      end?: string | null;
    },
  ): Row => ({
    id: tid,
    enrollment_id: eid,
    product_id: v.product,
    payment_id: null,
    lesson_type: v.lesson,
    ticket_type: v.type,
    total_sessions: v.total,
    remaining_sessions: v.remaining,
    price_paid: v.price,
    fee_rate: v.price === 0 ? null : 0.08,
    valid_until: "2027-10-05",
    group_class_id: v.group ?? null,
    status: v.status,
    end_reason: v.end ?? null,
    created_at: kst("2026-10-05T10:00:00"),
  });
  const tickets = [
    ticket(TK.ENDED, E.ENDED, {
      product: null,
      lesson: "private",
      type: "regular",
      total: 2,
      remaining: 0,
      price: 0,
      status: "ended",
      end: "used_up",
    }),
    ticket(TK.W1, E.W1, {
      product: P.PRIVATE4,
      lesson: "private",
      type: "regular",
      total: 4,
      remaining: 4,
      price: 240_000,
      status: "waiting_schedule",
    }),
    ticket(TK.S1, E.S1, {
      product: P.PRIVATE8,
      lesson: "private",
      type: "regular",
      total: 8,
      remaining: 6,
      price: 440_000,
      status: "active",
    }),
    ticket(TK.G1, E.G1, {
      product: P.GROUP8,
      lesson: "group",
      type: "regular",
      total: 8,
      remaining: 6,
      price: 320_000,
      status: "active",
      group: GC,
    }),
    ticket(TK.ONE, E.ONE, {
      product: P.SINGLE,
      lesson: "private",
      type: "single",
      total: 1,
      remaining: 1,
      price: 60_000,
      status: "active",
    }),
  ];
  const session = (sid: string, start: string, minutes: number): Row => ({
    id: sid,
    trainer_id: ME,
    group_class_id: null,
    fixed_schedule_id: FS_S1,
    kind: "regular",
    mode: "offline",
    starts_at: kst(start),
    ends_at: new RealDate(new RealDate(kst(start)).getTime() + minutes * 60_000).toISOString(),
    status: "scheduled",
    created_at: kst("2026-10-05T10:00:00"),
  });
  const att = (aid: number, sid: string, attendance: string): Row => ({
    id: id(aid),
    session_id: sid,
    ticket_id: TK.S1,
    student_id: S.S1,
    attendance,
    canceled_by: null,
    deducted: attendance !== "none",
    session_amount: attendance !== "none" ? 55_000 : null,
    checked_at: attendance === "none" ? null : kst("2026-11-21T10:30:00"),
    created_at: kst("2026-10-05T10:00:00"),
  });
  const sessions = [
    session(SS.S1_PAST, "2026-11-21T09:30:00", 50),
    session(SS.S1_NEXT, "2026-11-28T09:30:00", 50),
    session(SS.S1_NEXT2, "2026-12-05T09:30:00", 50),
  ];
  const attendees = [
    att(111, SS.S1_PAST, "present"),
    att(112, SS.S1_NEXT, "none"),
    att(113, SS.S1_NEXT2, "none"),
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
  const privateProfiles: Row[] = Object.entries(PRIVATE).map(([uid, p]) => ({
    user_id: uid,
    ...p,
    created_at: kst("2026-10-01T10:00:00"),
  }));
  return {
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

/** 같은 표에서 학생(studentId)에게 RLS가 보여 주는 행만 남긴다(#73 C4와 같다) */
function studentView(t: Tables, studentId: string): Tables {
  const mine = (rows: Row[] | undefined, key: string) =>
    (rows ?? []).filter((r) => r[key] === studentId);
  const attendees = mine(t.session_attendees, "student_id");
  const sessionIds = new Set(attendees.map((r) => r.session_id));
  const enrollments = mine(t.enrollments, "student_id");
  const enrollmentIds = new Set(enrollments.map((r) => r.id));
  return {
    ...t,
    users: (t.users ?? []).filter((u) => u.id === studentId || u.id === ME),
    user_private_profiles: mine(t.user_private_profiles, "user_id"),
    session_attendees: attendees,
    lesson_sessions: (t.lesson_sessions ?? []).filter((x) => sessionIds.has(x.id)),
    enrollments,
    tickets: (t.tickets ?? []).filter((x) => enrollmentIds.has(x.enrollment_id)),
    fixed_schedules: [],
    fixed_schedule_slots: [],
    refund_requests: [],
    notifications: mine(t.notifications, "user_id"),
  };
}

// ---------------------------------------------------------------------------
// 서버 함수 대역: 서버처럼 표를 바꾼다(실제 규칙의 판정은 82-set-fixed-schedule.test.ts)
// ---------------------------------------------------------------------------

type Slot = { weekday: number; start_time: string };
type ScheduleBody = {
  mode?: string;
  enrollment_id?: string;
  ticket_id?: string;
  session_count?: number;
  duration_min?: number;
  effective_from?: string;
  slots?: Slot[];
};
let mockSeq = 700;
function addDays(date: string, n: number): string {
  const t = new RealDate(`${date}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
const seoulDate = (iso: string) =>
  new RealDate(new RealDate(iso).getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
const seoulToday = () => seoulDate(new Date().toISOString());
/** 시작일 이후 슬롯 시각 중 지금보다 뒤인 것을 이른 순으로 count개 */
function slotStarts(from: string, slots: Slot[], count: number): string[] {
  const out: string[] = [];
  const nowMs = Date.now();
  for (let i = 0; out.length < count && i < 2000; i++) {
    const day = addDays(from, i);
    const wd = new RealDate(`${day}T00:00:00Z`).getUTCDay();
    const today = slots
      .filter((s) => s.weekday === wd)
      .map((s) => new RealDate(`${day}T${s.start_time}:00+09:00`))
      .filter((at) => at.getTime() > nowMs)
      .sort((a, b) => a.getTime() - b.getTime());
    for (const at of today) if (out.length < count) out.push(at.toISOString());
  }
  return out;
}

function mockApplySchedule(t: Tables, body: unknown): string | { ticket_id: string } {
  const b = (body ?? {}) as ScheduleBody;
  const slots = b.slots;
  if (
    !Array.isArray(slots) ||
    slots.length === 0 ||
    typeof b.effective_from !== "string" ||
    b.effective_from < seoulToday()
  )
    return "invalid_request";
  const nid = () => id(mockSeq++);
  const now = new Date().toISOString();
  const tickets = (t.tickets ??= []);
  const enrollments = t.enrollments ?? [];
  const fixedSchedules = (t.fixed_schedules ??= []);

  /** 일정·슬롯·회차·참여 행을 만든다. 넘으면 아무것도 쓰지 않고 오류 */
  const build = (
    ticket: Row,
    studentId: string,
    count: number,
    minutes: number,
    from: string,
    before: () => void,
  ): string | null => {
    const starts = slotStarts(from, slots, count);
    if (starts.length < count) return "exceeds_valid_until";
    const last = starts[starts.length - 1];
    if (last && seoulDate(last) > (ticket.valid_until as string)) return "exceeds_valid_until";
    before();
    const fsId = nid();
    fixedSchedules.push({
      id: fsId,
      ticket_id: ticket.id,
      group_class_id: null,
      effective_from: from,
      effective_to: null,
      created_at: now,
    });
    for (const s of slots)
      (t.fixed_schedule_slots ??= []).push({
        id: nid(),
        fixed_schedule_id: fsId,
        weekday: s.weekday,
        start_time: `${s.start_time}:00`,
        created_at: now,
      });
    for (const at of starts) {
      const sid = nid();
      (t.lesson_sessions ??= []).push({
        id: sid,
        trainer_id: ME,
        group_class_id: null,
        fixed_schedule_id: fsId,
        kind: "regular",
        mode: "offline",
        starts_at: at,
        ends_at: new RealDate(new RealDate(at).getTime() + minutes * 60_000).toISOString(),
        status: "scheduled",
        created_at: now,
      });
      (t.session_attendees ??= []).push({
        id: nid(),
        session_id: sid,
        ticket_id: ticket.id,
        student_id: studentId,
        attendance: "none",
        canceled_by: null,
        deducted: false,
        session_amount: null,
        checked_at: null,
        created_at: now,
      });
    }
    return null;
  };
  const notify = (studentId: string, type: string, ticketId: string) =>
    (t.notifications ??= []).push({
      id: nid(),
      user_id: studentId,
      type,
      payload: { ticket_id: ticketId },
      read_at: null,
      created_at: now,
    });

  if (b.mode === "issue") {
    const enrollment = enrollments.find(
      (e) => e.id === b.enrollment_id && e.trainer_id === ME && e.pilot_free === true,
    );
    if (!enrollment) return "not_found";
    const profile = (t.trainer_profiles ?? []).find((p) => p.user_id === ME);
    if (!profile?.is_pilot) return "not_pilot";
    if (tickets.some((x) => x.enrollment_id === enrollment.id)) return "already_issued";
    const count = b.session_count;
    const minutes = b.duration_min;
    if (
      !Number.isInteger(count) ||
      (count as number) < 1 ||
      (count as number) > 100 ||
      !Number.isInteger(minutes) ||
      (minutes as number) < 10 ||
      (minutes as number) > 240
    )
      return "invalid_request";
    const today = seoulToday();
    const nextYear = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
    const ticket: Row = {
      id: nid(),
      enrollment_id: enrollment.id,
      product_id: null,
      payment_id: null,
      lesson_type: "private",
      ticket_type: "regular",
      total_sessions: count,
      remaining_sessions: count,
      price_paid: 0,
      fee_rate: null,
      valid_until: nextYear.endsWith("-02-29") ? nextYear.replace("-02-29", "-02-28") : nextYear,
      group_class_id: null,
      status: "active",
      end_reason: null,
      created_at: now,
    };
    const failure = build(
      ticket,
      enrollment.student_id as string,
      count as number,
      minutes as number,
      b.effective_from,
      () => tickets.push(ticket),
    );
    if (failure) return failure;
    notify(enrollment.student_id as string, "schedule_set", ticket.id as string);
    return { ticket_id: ticket.id as string };
  }

  const ticket = tickets.find((x) => x.id === b.ticket_id);
  const enrollment = enrollments.find((e) => e.id === ticket?.enrollment_id);
  if (
    !ticket ||
    !enrollment ||
    enrollment.trainer_id !== ME ||
    ticket.lesson_type !== "private" ||
    ticket.ticket_type !== "regular"
  )
    return "not_found";
  const studentId = enrollment.student_id as string;

  if (b.mode === "first") {
    if (ticket.status !== "waiting_schedule") return "not_found";
    const product = (t.lesson_products ?? []).find((p) => p.id === ticket.product_id);
    const failure = build(
      ticket,
      studentId,
      ticket.remaining_sessions as number,
      (product?.duration_min as number) ?? 50,
      b.effective_from,
      () => void (ticket.status = "active"),
    );
    if (failure) return failure;
    notify(studentId, "schedule_set", ticket.id as string);
    return { ticket_id: ticket.id as string };
  }

  if (b.mode === "change") {
    if (ticket.status !== "active") return "not_found";
    const from = Math.max(new RealDate(`${b.effective_from}T00:00:00+09:00`).getTime(), Date.now());
    const mineAttendees = (t.session_attendees ?? []).filter((a) => a.ticket_id === ticket.id);
    const deletable = (t.lesson_sessions ?? [])
      .filter((s) => {
        const a = mineAttendees.find((x) => x.session_id === s.id);
        return (
          a &&
          a.attendance === "none" &&
          a.deducted === false &&
          s.kind === "regular" &&
          s.status === "scheduled" &&
          new RealDate(s.starts_at as string).getTime() >= from
        );
      })
      .sort((x, y) => String(x.starts_at).localeCompare(String(y.starts_at)));
    const first = deletable[0];
    const minutes = first
      ? (new RealDate(first.ends_at as string).getTime() -
          new RealDate(first.starts_at as string).getTime()) /
        60_000
      : 50;
    const gone = new Set(deletable.map((s) => s.id));
    const failure = build(ticket, studentId, deletable.length, minutes, b.effective_from, () => {
      t.lesson_sessions = (t.lesson_sessions ?? []).filter((s) => !gone.has(s.id));
      t.session_attendees = (t.session_attendees ?? []).filter((a) => !gone.has(a.session_id));
      for (const fs of fixedSchedules)
        if (fs.ticket_id === ticket.id && fs.effective_to === null) {
          const dayBefore = addDays(b.effective_from as string, -1);
          fs.effective_to =
            dayBefore < (fs.effective_from as string) ? fs.effective_from : dayBefore;
        }
    });
    if (failure) return failure;
    notify(studentId, "schedule_changed", ticket.id as string);
    return { ticket_id: ticket.id as string };
  }
  return "invalid_request";
}

// ---------------------------------------------------------------------------
// 테스트 대역 (#63·#71과 같은 구조, functions.invoke를 더함)
// ---------------------------------------------------------------------------

const TEST_SUPABASE_URL = "https://qa82testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa82_test_key";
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
const DOUBLES_KEY = "__qa82_doubles__";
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
          access_token: "qa82-access-token",
          refresh_token: "qa82-refresh-token",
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
                  id: "qa82",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa82testref.supabase.co/auth/v1/authorize?provider=kakao",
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
          error: { message: "QA 대역: #82는 rpc를 쓰지 않는다", code: "PGRST202" },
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
            if (name !== "set-fixed-schedule") return httpError(404, "not_found");
            if (s.invokeError) {
              // 다른 기기에서 먼저 발급한 경우처럼: 표는 바뀌고 이 호출은 오류
              if (s.invokeError === "already_issued") mockApplySchedule(s.tables, options?.body);
              return httpError(s.invokeError === "invalid_request" ? 400 : 409, s.invokeError);
            }
            const result = mockApplySchedule(s.tables, options?.body);
            if (typeof result === "string") return httpError(409, result);
            return { data: { ok: true, ticket_id: result.ticket_id }, error: null };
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
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa82-auth-code`,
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
const LOADING_LABEL = "불러오는 중";
const loadingShown = (app: App) => app.screen.queryAllByLabelText(LOADING_LABEL).length > 0;
function tab(app: App, label: string) {
  return app.screen.getByRole("tab", { name: label });
}

// ---------------------------------------------------------------------------
// #82 화면 읽기 도우미
// ---------------------------------------------------------------------------

const RETRY = "다시 시도";
const KAKAO_LABEL = "카카오로 시작하기";
const T06 = {
  today: "오늘의 레슨",
  waiting: "일정 입력이 필요한 학생",
  next: "새 숙제 제출",
};
const T08_NO_TICKET = "아직 수강권이 없어요";
const T09 = {
  issueGuide: "무료로 발급되고 유효기간은 발급일부터 1년",
  changeGuide: "적용일 이후 아직 하지 않은 회차만 바뀌어요",
  exceeds: "유효기간 안에 회차를 다 만들 수 없어요",
  notPilot: "파일럿이 끝나 무료 수강권을 발급할 수 없어요",
};
const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"] as const;
const SAVE_NAME = /저장|발급|완료/;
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
/** 스택에 가려지지 않은 요소인가 */
function visible(app: App, node: unknown): boolean {
  for (let n: Node | null = node as Node; n; n = n.parent) if (hidden(app, n)) return false;
  return true;
}
/** 닉네임 요소 다음(다음 학생 닉네임 전까지)에 글자가 정확히 label인 요소 */
function afterName(app: App, name: string, label: string): Node {
  const nodes = textNodes(app);
  for (const [i, n] of nodes.entries()) {
    if (own(n) !== name) continue;
    for (const m of nodes.slice(i + 1)) {
      if (STUDENT_NAMES.includes(own(m))) break;
      if (own(m) === label) return m;
    }
  }
  throw new Error(`${name} 줄에 "${label}"이 없다`);
}
/** 선택 상태: 그 요소나 조상의 accessibilityState.checked/selected */
function selected(node: Node): boolean {
  for (let n: Node | null = node; n; n = n.parent) {
    const st = n.props.accessibilityState as { checked?: unknown; selected?: unknown } | undefined;
    if (st && (st.checked !== undefined || st.selected !== undefined))
      return st.checked === true || st.selected === true;
  }
  throw new Error(`"${own(node)}"에 선택 상태(accessibilityState.checked/selected)가 없다`);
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

/** T-09 입력 칸(TextInput): accessibilityLabel 또는 placeholder에 re가 든 것(보이는 것만, 트리 순서) */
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
  if (!node) throw new Error(`T-09 입력 칸 ${re}의 ${index + 1}번째가 없다(${all.length}개)`);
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
/** 칸에 값을 넣는다. TextInput은 글자로, 고르는 칸은 눌러 연 선택기에 값을 주고 [고르기]·[확인] */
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
      // 실기기 iOS가 보내는 이벤트 모양 그대로(라이브러리 datetimepicker.ios.js의 _onChange가 받는다)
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
/** r번째 줄의 요일 칩(글자가 정확히 그 요일) */
function weekdayChip(app: App, label: string, row = 0): Node {
  const chips = textNodes(app).filter((n) => own(n) === label);
  const chip = chips[row];
  if (!chip) throw new Error(`${row + 1}번째 줄 요일 "${label}"이 없다(${chips.length}개)`);
  return chip;
}
function buttons(app: App, name: RegExp | string) {
  return app.screen
    .queryAllByRole("button", { name, includeHiddenElements: true })
    .filter((b) => visible(app, b));
}
async function pressButton(app: App, name: RegExp | string) {
  const found = buttons(app, name).filter((b) => !isDisabledButton(b));
  if (!found.length) throw new Error(`누를 수 있는 버튼 ${name}이 없다`);
  await press(app, found[0]);
}
const t09Open = (app: App) => fields(app, /시각/).length > 0;
async function waitT09(app: App) {
  await app.lib.waitFor(() => expect(t09Open(app)).toBe(true), { timeout: 3000 });
}
/** 줄 r에 요일·시각을 넣는다(r이 지금 줄 수와 같으면 [추가]로 줄을 더한다) */
async function setSlot(app: App, row: number, weekday: number, time: string) {
  if (fields(app, /시각/).length <= row) {
    await pressButton(app, /추가/);
    await app.lib.waitFor(() => expect(fields(app, /시각/).length).toBeGreaterThan(row));
  }
  const chip = weekdayChip(app, WEEKDAY[weekday] as string, row);
  if (!selected(chip)) await press(app, chip);
  await setValue(app, /시각/, time, row);
}
async function fillIssue(
  app: App,
  v: { count: string; minutes: string; from: string; slots: [number, string][] },
) {
  await setValue(app, /횟수/, v.count);
  await setValue(app, /레슨 길이/, v.minutes);
  await setValue(app, /시작일/, v.from);
  for (const [i, [w, time]] of v.slots.entries()) await setSlot(app, i, w, time);
}
async function save(app: App) {
  await pressButton(app, SAVE_NAME);
}
/** body의 slots를 요일·시각 순으로 */
function normalized(body: unknown) {
  const b = body as ScheduleBody;
  return {
    ...b,
    slots: [...(b.slots ?? [])].sort(
      (x, y) => x.weekday - y.weekday || x.start_time.localeCompare(y.start_time),
    ),
  };
}
const ISSUE_INPUT = {
  count: "8",
  minutes: "50",
  from: TODAY,
  slots: [
    [1, "19:00"],
    [4, "20:00"],
  ] as [number, string][],
};
const ISSUE_BODY = {
  mode: "issue",
  enrollment_id: E.NEW,
  session_count: 8,
  duration_min: 50,
  effective_from: TODAY,
  slots: [
    { weekday: 1, start_time: "19:00" },
    { weekday: 4, start_time: "20:00" },
  ],
};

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
async function settle(app: App) {
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
async function loginToTrainerHome(tables: Tables = buildTrainerWorld()) {
  const app = await login(tables);
  await app.screen.findByText(new RegExp(ME_NAME), {}, { timeout: 3000 });
  await app.screen.findByText(T06.today, {}, { timeout: 3000 });
  await settle(app);
  return app;
}
/** 발급한 뒤의 표(서버 함수 대역을 그대로 부른다) */
function issuedWorld(): Tables {
  const t = buildTrainerWorld();
  const r = mockApplySchedule(t, ISSUE_BODY);
  if (typeof r === "string") throw new Error(`대역 발급 실패: ${r}`);
  return t;
}
function tabSelected(app: App, label: string): boolean {
  const node = tab(app, label) as unknown as Node;
  return Boolean((node.props.accessibilityState as { selected?: boolean } | undefined)?.selected);
}
async function openStudents(app: App) {
  await press(app, tab(app, "학생"));
  await app.lib.waitFor(() => expect(tabSelected(app, "학생")).toBe(true), { timeout: 3000 });
  await app.lib.waitFor(() => expect(allText(app)).toContain("민트초코"), { timeout: 3000 });
  await settle(app);
}
/** T-07에서 학생 닉네임을 눌러 T-08 */
async function openStudent(app: App, studentId: string) {
  await openStudents(app);
  const name = NICK[studentId] as string;
  const nodes = textNodes(app).filter((n) => own(n) === name);
  if (!nodes.length) throw new Error(`T-07에 ${name}이 없다`);
  await press(app, nodes[0]);
  await app.lib.waitFor(() => expect(pathname(app)).toContain(studentId), { timeout: 3000 });
  await settle(app);
  return pathname(app);
}
/** T-08의 일정 버튼(글자가 정확히 "일정 입력" 또는 "일정 수정") */
function scheduleButton(app: App, label: "일정 입력" | "일정 수정"): Node {
  const found = textNodes(app).filter((n) => own(n) === label);
  if (!found.length) throw new Error(`T-08에 [${label}]이 없다`);
  return found[0] as Node;
}
async function openIssueFromT08(app: App) {
  const url = await openStudent(app, S.NEW);
  await app.lib.waitFor(() => expect(allText(app)).toContain(T08_NO_TICKET), { timeout: 3000 });
  await press(app, scheduleButton(app, "일정 입력"));
  await waitT09(app);
  return url;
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
  await press(app, node);
  await app.lib.waitFor(() => expect(preparingCount(app)).toBeGreaterThan(before));
  expect(t09Open(app)).toBe(false);
  expect(app.screen.queryAllByText(stillVisible).length).toBeGreaterThan(0);
  expect(d().invokes).toEqual([]);
}
const invokeBody = (i: number) => d().invokes[i]?.body;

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
// 16 T-06·T-07 '일정 대기'
// ===========================================================================

describe("#82 완료 조건 16 T-06·T-07에 수강권 없는 파일럿 학생이 '일정 대기'로 — PLT-03, PAY-05 (결정 2026-12-11 (6))", () => {
  it("PLT-03 PAY-05 T-06 '일정 입력이 필요한 학생'에 새싹(수강권 없는 pilot_free·active)과 가을하늘(waiting_schedule)만", async () => {
    const app = await loginToTrainerHome();
    await app.lib.waitFor(() => expect(allText(app)).toContain(T06.waiting), { timeout: 3000 });
    const section = between(app, T06.waiting, T06.next);
    expect(section).toContain("새싹");
    expect(section).toContain("가을하늘");
    for (const n of ["탈퇴생", "끝난생", "문의생", "민트초코", "새벽감성", "한번만"])
      expect(section).not.toContain(n);
    // 학생마다 [일정 입력]
    expect(afterName(app, "새싹", "일정 입력")).toBeTruthy();
    expect(afterName(app, "가을하늘", "일정 입력")).toBeTruthy();
  });

  it("PLT-03 PAY-05 T-07: 새싹은 '수강권 발급 전'·'일정 대기'로 보이고 '수강 중 n명'에 센다(탈퇴·끝난·pilot_free 아닌 학생은 없다)", async () => {
    const app = await loginToTrainerHome();
    await openStudents(app);
    const text = allText(app);
    for (const n of ["새싹", "가을하늘", "민트초코", "새벽감성", "한번만"])
      expect(text).toContain(n);
    for (const n of ["탈퇴생", "끝난생", "문의생"]) expect(text).not.toContain(n);
    expect(text).toContain("수강 중 5명");
    expect(rowOf(app, "새싹")).toContain("수강권 발급 전");
    expect(rowOf(app, "새싹")).toContain("일정 대기");
    expect(rowOf(app, "새싹")).not.toMatch(/남은 \d+회/);
    expect(rowOf(app, "가을하늘")).toContain("일정 대기");
    expect(rowOf(app, "민트초코")).not.toContain("수강권 발급 전");
  });

  it("PLT-03 PAY-05 발급 뒤: T-07 새싹은 '1:1 · 남은 8회'이고 일정 대기·수강권 발급 전이 아니다, T-06 일정 입력 목록에서 빠진다", async () => {
    const app = await loginToTrainerHome(issuedWorld());
    await app.lib.waitFor(() => expect(allText(app)).toContain("가을하늘"), { timeout: 3000 });
    const section = between(app, T06.waiting, T06.next);
    expect(section).toContain("가을하늘");
    expect(section).not.toContain("새싹");
    await openStudents(app);
    expect(allText(app)).toContain("수강 중 5명");
    const row = rowOf(app, "새싹");
    expect(row).toContain("1:1 · 남은 8회");
    expect(row).not.toContain("일정 대기");
    expect(row).not.toContain("수강권 발급 전");
  });
});

// ===========================================================================
// 17 T-09로 가는 버튼
// ===========================================================================

describe("#82 완료 조건 17 T-06·T-08 [일정 입력]·[일정 수정]이 T-09를 연다, 나머지 자리는 '준비 중' — SCH-01, SCH-04, PLT-03", () => {
  it("SCH-01 PLT-03 T-06 새싹 [일정 입력] → T-09 발급 모드(횟수·레슨 길이 칸, 무료·1년 안내), '준비 중'이 아니다", async () => {
    const app = await loginToTrainerHome();
    await app.lib.waitFor(() => expect(allText(app)).toContain(T06.waiting), { timeout: 3000 });
    const before = preparingCount(app);
    await press(app, afterName(app, "새싹", "일정 입력"));
    await waitT09(app);
    expect(preparingCount(app)).toBe(before);
    expect(fields(app, /횟수/)).toHaveLength(1);
    expect(fields(app, /레슨 길이/)).toHaveLength(1);
    expect(fields(app, /시작일/)).toHaveLength(1);
    expect(allText(app)).toContain(T09.issueGuide);
    expect(d().invokes).toEqual([]);
  });

  it("SCH-01 T-06 가을하늘 [일정 입력] → T-09 첫 일정 모드(횟수·레슨 길이 칸 없음), 저장하면 mode first로 부른다", async () => {
    const app = await loginToTrainerHome();
    await app.lib.waitFor(() => expect(allText(app)).toContain(T06.waiting), { timeout: 3000 });
    await press(app, afterName(app, "가을하늘", "일정 입력"));
    await waitT09(app);
    expect(fields(app, /횟수/)).toHaveLength(0);
    expect(fields(app, /레슨 길이/)).toHaveLength(0);
    await setValue(app, /시작일/, "2026-11-24");
    await setSlot(app, 0, 2, "19:00");
    await save(app);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1), { timeout: 3000 });
    expect(d().invokes[0]?.name).toBe("set-fixed-schedule");
    expect(normalized(invokeBody(0))).toEqual({
      mode: "first",
      ticket_id: TK.W1,
      effective_from: "2026-11-24",
      slots: [{ weekday: 2, start_time: "19:00" }],
    });
    await app.lib.waitFor(() => expect(t09Open(app)).toBe(false), { timeout: 3000 });
  });

  it("PLT-03 수강권 없는 파일럿 학생의 T-08: 권한 없음이 아니고 '아직 수강권이 없어요'와 [일정 입력], 본인인증 칸 없음", async () => {
    const app = await loginToTrainerHome();
    await openStudent(app, S.NEW);
    await app.lib.waitFor(() => expect(allText(app)).toContain(T08_NO_TICKET), { timeout: 3000 });
    const text = allText(app);
    expect(text).toContain("새싹");
    expect(text).not.toMatch(/볼 수 없/);
    expect(text).not.toContain("본인인증 정보 없음");
    expect(scheduleButton(app, "일정 입력")).toBeTruthy();
  });

  it("SCH-01 PLT-03 T-08 새싹 [일정 입력] → T-09 발급 모드", async () => {
    const app = await loginToTrainerHome();
    await openIssueFromT08(app);
    expect(fields(app, /횟수/)).toHaveLength(1);
    expect(allText(app)).toContain(T09.issueGuide);
  });

  it("SCH-04 T-08 1:1 정기권(민트초코) [일정 수정] → T-09 수정 모드(적용일 칸, 수정 안내)", async () => {
    const app = await loginToTrainerHome();
    await openStudent(app, S.S1);
    await app.lib.waitFor(() => expect(allText(app)).toContain("테스트민트"), { timeout: 3000 });
    await press(app, scheduleButton(app, "일정 수정"));
    await waitT09(app);
    expect(fields(app, /적용일/)).toHaveLength(1);
    expect(fields(app, /횟수/)).toHaveLength(0);
    expect(allText(app)).toContain(T09.changeGuide);
  });

  it("SCH-01 그룹 수강권(새벽감성)·일회권(한번만)의 일정 버튼은 '준비 중' 그대로", async () => {
    const app = await loginToTrainerHome();
    await openStudent(app, S.G1);
    await app.lib.waitFor(() => expect(allText(app)).toContain("테스트새벽"), { timeout: 3000 });
    await expectPreparing(app, app.screen.getAllByText(/일정 (입력|수정)/)[0], "테스트새벽");
    await app.lib.act(async () => app.lib.testRouter.back());
    await flush(app);
    await openStudent(app, S.ONE);
    await app.lib.waitFor(() => expect(allText(app)).toContain("테스트한번"), { timeout: 3000 });
    const single = textNodes(app).filter((n) => /일정 (입력|수정)/.test(own(n)));
    for (const node of single) await expectPreparing(app, node, "테스트한번");
  });

  // [보강 만들기]는 #178에서 T-14로 연결된다(178-app.test.tsx).
  it("PAY-08 [환불 처리]는 '준비 중' 그대로", async () => {
    const app = await loginToTrainerHome();
    await openStudent(app, S.S1);
    await app.lib.waitFor(() => expect(allText(app)).toContain("테스트민트"), { timeout: 3000 });
    await expectPreparing(app, app.screen.getAllByText(/환불 처리/)[0], "테스트민트");
  });
});

// ===========================================================================
// 18 T-09 발급·수정
// ===========================================================================

describe("#82 완료 조건 18 T-09 발급 모드·수정 모드 — SCH-01, SCH-04, PLT-03", () => {
  it("SCH-01 PLT-03 발급: 횟수·레슨 길이·시작일·요일·시각 2줄로 저장하면 그 body로 부르고 T-08로 돌아가 '1:1 정기권 8회'와 고정 일정이 보인다", async () => {
    const app = await loginToTrainerHome();
    const url = await openIssueFromT08(app);
    await fillIssue(app, ISSUE_INPUT);
    expect(selected(weekdayChip(app, "월", 0))).toBe(true);
    expect(selected(weekdayChip(app, "목", 1))).toBe(true);
    await save(app);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1), { timeout: 3000 });
    expect(d().invokes[0]?.name).toBe("set-fixed-schedule");
    expect(normalized(invokeBody(0))).toEqual(ISSUE_BODY);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(url), { timeout: 3000 });
    await app.lib.waitFor(() => expect(allText(app)).toContain("1:1 정기권 8회"), {
      timeout: 3000,
    });
    const text = allText(app);
    expect(text).not.toContain(T08_NO_TICKET);
    expect(text).toMatch(/남은 8회/);
    // 고정 일정: 월 오후 7:00 · 목 오후 8:00(#73 T-08 고정 일정 표기와 같은 모양)
    expect(text).toMatch(/월(요일)?\s*(오후 7:00|19:00)/);
    expect(text).toMatch(/목(요일)?\s*(오후 8:00|20:00)/);
    expect(t09Open(app)).toBe(false);
  });

  it("SCH-01 PLT-03 클라이언트는 금액·수수료율·상태를 보내지 않는다(body에 그 키가 없다)", async () => {
    const app = await loginToTrainerHome();
    await openIssueFromT08(app);
    await fillIssue(app, ISSUE_INPUT);
    await save(app);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1), { timeout: 3000 });
    const keys = Object.keys(invokeBody(0) as object);
    for (const k of ["price_paid", "fee_rate", "status", "valid_until", "product_id", "payment_id"])
      expect(keys).not.toContain(k);
    expect(d().writes).toEqual([]);
  });

  it("SCH-04 수정 모드: 지금 요일·시각(토 09:30)과 적용일(오늘)이 채워져 있고 안내가 보인다", async () => {
    const app = await loginToTrainerHome();
    await openStudent(app, S.S1);
    await app.lib.waitFor(() => expect(allText(app)).toContain("테스트민트"), { timeout: 3000 });
    await press(app, scheduleButton(app, "일정 수정"));
    await waitT09(app);
    expect(fields(app, /시각/)).toHaveLength(1);
    expectValue(app, /시각/, "09:30");
    expect(selected(weekdayChip(app, "토", 0))).toBe(true);
    expect(selected(weekdayChip(app, "월", 0))).toBe(false);
    expectValue(app, /적용일/, TODAY);
    expect(allText(app)).toContain(T09.changeGuide);
  });

  it("SCH-04 수정 저장: 적용일·새 요일·시각으로 mode change를 부르고 T-08로 돌아가 새 고정 일정(목)이 보인다", async () => {
    const app = await loginToTrainerHome();
    const url = await openStudent(app, S.S1);
    await app.lib.waitFor(() => expect(allText(app)).toContain("테스트민트"), { timeout: 3000 });
    await press(app, scheduleButton(app, "일정 수정"));
    await waitT09(app);
    await press(app, weekdayChip(app, "목", 0));
    await setValue(app, /시각/, "20:00");
    await setValue(app, /적용일/, "2026-11-25");
    await save(app);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(1), { timeout: 3000 });
    expect(normalized(invokeBody(0))).toEqual({
      mode: "change",
      ticket_id: TK.S1,
      effective_from: "2026-11-25",
      slots: [{ weekday: 4, start_time: "20:00" }],
    });
    await app.lib.waitFor(() => expect(pathname(app)).toBe(url), { timeout: 3000 });
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/목(요일)?\s*(오후 8:00|20:00)/), {
      timeout: 3000,
    });
    // 남은 횟수는 그대로
    expect(allText(app)).toMatch(/남은 6회/);
  });
});

// ===========================================================================
// 19 T-09 오류
// ===========================================================================

describe("#82 완료 조건 19 T-09 오류: 칸 아래 안내·서버 오류 문구·네트워크 [다시 시도] — SCH-01, PLT-03", () => {
  const cases: [string, (app: App) => Promise<void>, RegExp][] = [
    ["횟수 101", (app) => setValue(app, /횟수/, "101"), /100/],
    ["횟수 0", (app) => setValue(app, /횟수/, "0"), /100/],
    ["레슨 길이 241분", (app) => setValue(app, /레슨 길이/, "241"), /240/],
    ["레슨 길이 9분", (app) => setValue(app, /레슨 길이/, "9"), /240/],
    ["시작일이 어제", (app) => setValue(app, /시작일/, "2026-11-22"), /오늘/],
    ["같은 요일·시각 두 줄", (app) => setSlot(app, 1, 1, "19:00"), /같은|중복/],
  ];
  for (const [name, breakIt, message] of cases) {
    it(`SCH-01 PLT-03 입력값 오류(${name})는 서버를 부르지 않고 안내를 보이며 입력값은 남는다`, async () => {
      const app = await loginToTrainerHome();
      await openIssueFromT08(app);
      await fillIssue(app, { ...ISSUE_INPUT, slots: [[1, "19:00"]] });
      await breakIt(app);
      const enabled = buttons(app, SAVE_NAME).filter((b) => !isDisabledButton(b));
      if (enabled.length) await press(app, enabled[0]);
      await flush(app);
      expect(d().invokes).toEqual([]);
      expect(t09Open(app)).toBe(true);
      // 저장을 누른 뒤(또는 막힌 상태에서) 안내 글이 보인다
      expect(allText(app)).toMatch(message);
      expectValue(app, /시각/, "19:00", 0);
    });
  }

  it("SCH-01 PLT-03 요일·시각을 하나도 고르지 않으면 서버를 부르지 않는다", async () => {
    const app = await loginToTrainerHome();
    await openIssueFromT08(app);
    await setValue(app, /횟수/, "8");
    await setValue(app, /레슨 길이/, "50");
    await setValue(app, /시작일/, TODAY);
    const enabled = buttons(app, SAVE_NAME).filter((b) => !isDisabledButton(b));
    if (enabled.length) await press(app, enabled[0]);
    await flush(app);
    expect(d().invokes).toEqual([]);
    expect(t09Open(app)).toBe(true);
  });

  it("PLT-04 유효기간 넘음(exceeds_valid_until): '유효기간 안에 회차를 다 만들 수 없어요', T-09에 남고 입력값 유지", async () => {
    const app = await loginToTrainerHome();
    await openIssueFromT08(app);
    await fillIssue(app, ISSUE_INPUT);
    d().invokeError = "exceeds_valid_until";
    await save(app);
    await app.lib.waitFor(() => expect(allText(app)).toContain(T09.exceeds), { timeout: 3000 });
    expect(t09Open(app)).toBe(true);
    expectValue(app, /횟수/, "8");
    expectValue(app, /시각/, "20:00", 1);
  });

  it("PLT-05 파일럿 아님(not_pilot): '파일럿이 끝나 무료 수강권을 발급할 수 없어요'", async () => {
    const app = await loginToTrainerHome();
    await openIssueFromT08(app);
    await fillIssue(app, ISSUE_INPUT);
    d().invokeError = "not_pilot";
    await save(app);
    await app.lib.waitFor(() => expect(allText(app)).toContain(T09.notPilot), { timeout: 3000 });
    expect(d().tables.tickets?.some((x) => x.enrollment_id === E.NEW)).toBe(false);
  });

  it("PLT-03 이미 발급됨(already_issued): T-08로 돌아가 다시 불러온 수강권이 보인다", async () => {
    const app = await loginToTrainerHome();
    const url = await openIssueFromT08(app);
    await fillIssue(app, ISSUE_INPUT);
    d().invokeError = "already_issued";
    await save(app);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(url), { timeout: 3000 });
    await app.lib.waitFor(() => expect(allText(app)).toContain("1:1 정기권 8회"), {
      timeout: 3000,
    });
    expect(allText(app)).not.toContain(T08_NO_TICKET);
    expect(t09Open(app)).toBe(false);
  });

  it("SCH-01 네트워크 오류: 입력값을 지우지 않고 [다시 시도], 누르면 같은 body로 다시 불러 저장된다", async () => {
    const app = await loginToTrainerHome();
    const url = await openIssueFromT08(app);
    await fillIssue(app, ISSUE_INPUT);
    d().invokeFail = true;
    await save(app);
    expect(
      await app.screen.findByRole("button", { name: RETRY }, { timeout: 3000 }),
    ).toBeOnTheScreen();
    expect(t09Open(app)).toBe(true);
    expectValue(app, /횟수/, "8");
    expectValue(app, /레슨 길이/, "50");
    expectValue(app, /시작일/, TODAY);
    expectValue(app, /시각/, "19:00", 0);
    expectValue(app, /시각/, "20:00", 1);
    d().invokeFail = false;
    await pressButton(app, RETRY);
    await app.lib.waitFor(() => expect(d().invokes).toHaveLength(2), { timeout: 3000 });
    expect(normalized(invokeBody(1))).toEqual(normalized(invokeBody(0)));
    await app.lib.waitFor(() => expect(pathname(app)).toBe(url), { timeout: 3000 });
    await app.lib.waitFor(() => expect(allText(app)).toContain("1:1 정기권 8회"), {
      timeout: 3000,
    });
  });
});

// ===========================================================================
// 20 학생 S-04
// ===========================================================================

describe("#82 완료 조건 20 학생 S-04: 발급 뒤 '일정 대기' 카드 대신 수강권과 다가오는 레슨 — SCH-09, PLT-03", () => {
  it("SCH-09 PLT-03 발급 전에는 '일정 대기'(#81), 발급 뒤에는 다가오는 레슨(오늘 오후 7:00부터)이 보이고 '일정 대기'가 없다", async () => {
    const before = await login(studentView(buildTrainerWorld(), S.NEW), S.NEW);
    await before.lib.waitFor(() => expect(allText(before)).toContain("일정 대기"), {
      timeout: 3000,
    });
    await stopApp();
    const app = await login(studentView(issuedWorld(), S.NEW), S.NEW);
    await app.lib.waitFor(() => expect(allText(app)).toContain("다가오는 레슨"), {
      timeout: 3000,
    });
    await settle(app);
    const text = allText(app);
    expect(text).not.toContain("일정 대기");
    expect(text).not.toContain("다가오는 레슨이 없어요");
    expect(text).toMatch(/11월 23일[^\n]*(오후 7:00|19:00)/);
    expect(text).toMatch(/11월 26일[^\n]*(오후 8:00|20:00)/);
  });

  it("PLT-03 상품 없는 파일럿 수강권도 S-04 수강권 카드에 '1:1 정기권 8회'로 보인다(다가오는 레슨이 없어 수강권 카드가 보이는 상태)", async () => {
    const t = issuedWorld();
    // 발급된 회차를 모두 빼서 세 섹션이 빈 상태(design S-04 빈 화면)로 만든다
    const issued = new Set(
      (t.session_attendees ?? []).filter((a) => a.student_id === S.NEW).map((a) => a.session_id),
    );
    t.lesson_sessions = (t.lesson_sessions ?? []).filter((x) => !issued.has(x.id));
    t.session_attendees = (t.session_attendees ?? []).filter((a) => !issued.has(a.session_id));
    const app = await login(studentView(t, S.NEW), S.NEW);
    await app.lib.waitFor(() => expect(allText(app)).toContain("1:1 정기권 8회"), {
      timeout: 3000,
    });
    expect(allText(app)).toContain(ME_NAME);
  });
});
