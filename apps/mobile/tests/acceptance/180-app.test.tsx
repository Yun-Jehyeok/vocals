// #180 학생 수강권 보기(S-06·S-07) 인수 테스트(QA) — 렌더 테스트. 완료 조건 1~11.
// 근거: 이슈 #180 완료 조건, docs/screens.md S-04·S-06·S-07·S-19·C-06(#183 파일럿 범위), docs/erd.md 3장(수강권 상태·end_reason,
//   `withdrawn` #169)·4장(고정 일정 effective_from·effective_to, 출결과 차감)·8장(ticket_one_left·schedule_set·schedule_changed
//   payload { ticket_id } → S-07), docs/design.md S-04(수강권 모두 끝남 카드 [수강권 보기] → S-07), PRD PAY-03·PAY-05·PAY-07·
//   ATT-05·SCH-01·NOTI-02·PLT-03.
// 결정(되돌릴 수 있음, 팀장 추천안): T1 C-06·푸시의 수강권 알림은 S-04 대체를 끝내고 S-07로 간다. T2 S-06 정렬은 진행 중 → 일정 대기
//   → 종료(최근 종료순), 끝난 수강권도 남는다. T3 파일럿 동안 결제 버튼·문구를 없앤다("준비 중"으로 두지 않음). T4 S-19 [결제 내역]은
//   파일럿에서 숨긴다.
// PM P1(다 쓴 파일럿 학생에게 새 무료 수강권 재발급)은 이 테스트를 쓸 때 답이 없어 추천안 A(T-08 발급 모드로 다시 발급, 후속 이슈)로
//   썼다: 1회 남음·종료 안내 문구는 "트레이너가 새 수강권을 발급하면 이어서 배울 수 있어요"(문구는 디자인, /새 수강권/만 본다).
//   B(한 번만)·C(횟수 늘림)로 정해지면 완료 조건 8의 문구 판정을 이 파일에서 바꾼다.
// 서버·RLS: 새 서버 함수·테이블·정책이 없다(이슈 데이터 변경 "없음", 읽기만). 완료 조건 10의 RLS 부분(학생은 자기 수강권·고정 일정·
//   참여 행만, 끝난 수강권 포함)은 기존 supabase/tests/acceptance/28-enrollments-payments-tickets.test.ts·
//   32-schedules-attendance-rls.test.ts가 판정한다(회귀). 이 파일은 표에 로그인한 학생에게 RLS가 보여 주는 행만 넣는다.
// #179(S-11 /lesson/<id>, PR #185) 계약을 따른다: S-07 출결 내역 줄을 누르면 그 회차의 S-11로 간다.
//
// 테스트 대역·화면 읽기 도우미는 179-app.test.tsx(#179 계약)와 같다. 지금 시각은 2026-11-23(월) 12:00 KST. 기기 시간대는 UTC.
//
// 화면을 찾는 방법(개발에게 드리는 계약). 다르게 하려면 `[질문] 받는 역할: QA`
//   - S-19 [수강권]: 이름(라벨 또는 안의 글)에 "수강권"이 든 role button(탭 아님). 누르면 S-06(스택 화면, 주소는 정하지 않음).
//     "준비 중" 안내(Alert·화면 글 "준비 중이에요")가 뜨지 않는다. [결제 내역] 줄·글은 S-19에 없다.
//   - S-06 줄: accessibilityRole "button" 하나가 수강권 하나다. 그 안의 글에 트레이너 이름, 수강권 이름(상품 없는 수강권은
//     ticketName 규칙 "1:1 정기권 n회"), 상태 배지 "진행 중"·"일정 대기"·"종료", "남은 n회 / 총 n회"(구분 "/" 또는 "·", "총"은
//     있어도 없어도 됨), 끝나지 않은 수강권이면 유효기간 valid_until("2027년 9월 15일" 또는 "2027.09.15" 모양).
//     줄은 스크롤 요소 안에 바로 그린다(가상 목록이 일부만 그리지 않게).
//   - 트레이너 칩: S-13과 같은 FilterChip(버튼 이름 정확히 "전체"·트레이너 이름, 선택은 accessibilityState.selected). 트레이너가
//     하나면 칩이 없다.
//   - 빈 안내(수강권 없음): /일정을 입력하면/과 /수강권/이 든 글.
//   - S-07 주소: app/ 아래 (student)/ticket/[id] 또는 (student)/tickets/[id] 동적 라우트 하나 → /ticket(s)/<tickets.id>.
//     S-07 글: 트레이너 이름, 수강권 이름, 상태 배지, 남은/총, 유효기간, 종료면 종료 이유(used_up /다 썼|다 씀|소진/,
//     expired /만료/, refunded /환불/, withdrawn /탈퇴/), "고정 일정" 묶음("매주 화 오후 7:00" 모양, 예정된 변경이 있으면
//     "12월 1일부터 매주 목 오후 8:00" 모양, 일정 대기면 /일정을 입력하면/), "출결 내역" 묶음.
//     볼 수 없는 수강권(남의 것·없음)은 "볼 수 없는 수강권이에요".
//   - S-07 출결 내역 줄: accessibilityRole "button" 하나가 이 수강권의 회차 하나(최근 순 = starts_at 내림차순, 예정 회차 포함).
//     그 안의 글에 날짜 "11월 24일"(요일 함께 가능), 시각("오후 7:00" 또는 "19:00", Asia/Seoul), 출결 배지(출석·결석·보강·
//     사전 취소·출결 전(끝났는데 미체크)·예정(시작 전 미체크)). 누르면 /lesson/<lesson_sessions.id>(S-11, #179).
//   - S-04 "1회 남음" 배너: /1회 남았어요/가 든 role button. 그 안의 행동 줄은 "수강권 보기"이고 /결제/가 없다. 누르면 그 수강권 S-07.
//   - S-04 수강권 모두 끝남 카드: [수강권 보기](글자 정확히 그것인 role button)가 트레이너마다 하나, 누르면 그 트레이너의 가장 최근에
//     끝난 수강권 S-07. 카드 글에 /결제/가 없고 /새 수강권/(P1 A)이 든다.
//   - 결제: S-04 배너·종료 카드·S-07에 /결제/·/환불 요청/ 글과 버튼이 없다. 학생 수강권 화면은 payments 표를 읽지 않는다
//     (from("payments")도, select 안의 payments(...) 관계도 없음). 결제 금액이 화면에 없다.
//   - C-06(#85 계약): S-04 종 버튼(이름에 "알림") → accessibilityLabel "알림 목록" 안의 role button 줄(최신순).
//     ticket_one_left·schedule_set·schedule_changed 줄을 누르면 읽음 표시 뒤 payload.ticket_id의 S-07. 그 수강권을 볼 수 없으면
//     이동하지 않고 "볼 수 없는 알림이에요"(Alert 또는 화면 글).
//   - 학생 수강권 화면(S-06·S-07)은 읽기만 한다: 데이터 쓰기·rpc·서버 함수 호출이 없다.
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

const TRAINER = "0f83a0a0-0000-4000-8000-0000000qa181";
const TRAINER2 = "0f83a0a0-0000-4000-8000-0000000qa182";
const TRAINER_NAME = "한소리";
const TRAINER2_NAME = "윤가람";
const id = (n: number) => `00000000-0000-4180-8180-${String(n).padStart(12, "0")}`;
/** ME = 나(민트초코). STRANGER = 한소리의 다른 학생 */
const ME = id(1);
const STRANGER = id(3);
const NICK: Record<string, string> = { [ME]: "민트초코", [STRANGER]: "봄바람" };
const E = { H: id(41), Y: id(42), STRANGER: id(44) } as const;
const PRODUCT = { Y4: id(51), Y6: id(52) } as const;
const PAYMENT = { WAIT: id(61), Y_ENDED: id(62) } as const;
/** 결제 금액 — 화면에 보이면 안 된다(완료 조건 10) */
const PAID = { WAIT: 320000, Y_ENDED: 300000 } as const;
const TK = {
  /** 한소리 파일럿(상품 없음) 1:1 정기권 8회, 진행 중, 남은 1회, 유효기간 2027-09-15 */
  ONE_LEFT: id(31),
  /** 윤가람 상품 4회(결제), 일정 대기, 남은 4회, 유효기간 2027-11-20 */
  WAIT: id(32),
  /** 한소리 파일럿 1:1 정기권 4회, 종료(used_up), 남은 0회. 2026-08 생성·8월 회차 4개 모두 출석 */
  H_ENDED: id(33),
  /** 윤가람 상품 6회(결제), 종료(expired), 남은 2회. 2025-10 생성, 유효기간 2026-10-01 */
  Y_ENDED: id(34),
  /** 한소리 파일럿 1:1 정기권 4회, 종료(used_up), 2026-03 생성 — H_ENDED보다 먼저 끝남(allEnded에서만) */
  H_OLDER: id(35),
  /** STRANGER의 한소리 수강권 — 나에게는 RLS로 보이지 않는다 */
  STRANGER: id(36),
} as const;
const FS = { CUR: id(71), NEXT: id(72), H: id(73), STRANGER: id(74) } as const;
/** ONE_LEFT 회차(매주 화 19:00 50분). 차감 7 = 출석 5 + 결석 1 + 보강 1 = 8 − 1 */
const SS = {
  S0922: id(101),
  S0929: id(102),
  S1006: id(103),
  S1013: id(104),
  S1020: id(105),
  /** 보강(attendance makeup) */
  S1027: id(106),
  /** 결석 */
  S1103: id(107),
  /** 학생 사전 취소 */
  S1110: id(108),
  /** 끝났는데 미체크 → 출결 전 */
  S1117: id(109),
  /** 시작 전 → 예정 */
  S1124: id(110),
  /** H_ENDED 8월 회차 */
  H0804: id(121),
  H0811: id(122),
  H0818: id(123),
  H0825: id(124),
  /** STRANGER 회차 */
  X1124: id(131),
} as const;
/** ONE_LEFT 출결 내역(최근 순): [회차, 날짜 글, 배지] */
const ONE_LEFT_HISTORY: [string, string, RegExp][] = [
  [SS.S1124, "11월 24일", /예정/],
  [SS.S1117, "11월 17일", /출결 전/],
  [SS.S1110, "11월 10일", /사전 취소/],
  [SS.S1103, "11월 3일", /결석/],
  [SS.S1027, "10월 27일", /보강/],
  [SS.S1020, "10월 20일", /출석/],
  [SS.S1013, "10월 13일", /출석/],
  [SS.S1006, "10월 6일", /출석/],
  [SS.S0929, "9월 29일", /출석/],
  [SS.S0922, "9월 22일", /출석/],
];
const N = { ONE: id(701), CHG: id(702), SET: id(703), HIDDEN: id(704) } as const;
const SET_READ_AT = "2026-11-22T00:30:00.000Z";

type EndReason = "used_up" | "expired" | "refunded" | "withdrawn";
type WorldOptions = {
  /** 한소리 수강권만(ONE_LEFT·H_ENDED) — 트레이너 칩 없음 */
  oneTrainer?: boolean;
  /** 파일럿 링크로 합류만 함: 한소리 수강 관계만, 수강권 없음 */
  noTickets?: boolean;
  /** 수강권이 모두 끝남: H_ENDED·H_OLDER(한소리)·Y_ENDED(윤가람), 시작 전 회차 없음 */
  allEnded?: boolean;
  /** H_ENDED의 종료 이유 덮어쓰기 */
  hEndReason?: EndReason;
  /**
   * 윤가람 트레이너가 탈퇴(#169, QA 추가): users.status = withdrawn, 끝나지 않은 윤가람 수강권은 ended·withdrawn(erd 3장).
   * 학생에게 그 트레이너 프로필은 RLS로 보이지 않는다(trainer_profiles_select, trainer_profile_is_public).
   */
  trainer2Withdrawn?: boolean;
};

function user(uid: string, role: string, nickname: string): Row {
  return {
    id: uid,
    role,
    nickname,
    profile_image_url: null,
    status: "active",
    created_at: kst("2026-03-01T10:00:00"),
  };
}
function profileRow(uid: string, name: string, slug: string, pilot: boolean): Row {
  return {
    user_id: uid,
    display_name: name,
    bio: null,
    career: null,
    lesson_place: null,
    region_id: null,
    link_slug: slug,
    approval_status: "approved",
    is_pilot: pilot,
    listed: true,
    approved_at: kst("2026-02-01T10:00:00"),
    created_at: kst("2026-02-01T10:00:00"),
  };
}

/** 모든 사람의 행(서버에 있는 것). 학생에게 보이는 행은 studentView로 거른다 */
function buildWorld(opts: WorldOptions = {}): Tables {
  const users: Row[] = [
    user(TRAINER, "trainer", "한소리닉"),
    {
      ...user(TRAINER2, "trainer", "윤가람닉"),
      status: opts.trainer2Withdrawn ? "withdrawn" : "active",
    },
    ...Object.entries(NICK).map(([uid, n]) => user(uid, "student", n)),
  ];
  const enrollment = (eid: string, sid: string, trainer: string, pilot: boolean): Row => ({
    id: eid,
    student_id: sid,
    trainer_id: trainer,
    source: pilot ? "trainer_link" : "marketplace",
    pilot_free: pilot,
    created_at: kst("2026-03-01T10:00:00"),
  });
  const ticket = (
    tid: string,
    eid: string,
    o: {
      product?: string | null;
      payment?: string | null;
      total: number;
      remaining: number;
      price?: number;
      validUntil: string;
      status: string;
      endReason?: string | null;
      createdAt: string;
    },
  ): Row => ({
    id: tid,
    enrollment_id: eid,
    product_id: o.product ?? null,
    payment_id: o.payment ?? null,
    lesson_type: "private",
    ticket_type: "regular",
    total_sessions: o.total,
    remaining_sessions: o.remaining,
    price_paid: o.price ?? 0,
    fee_rate: o.product ? 0.08 : null,
    valid_until: o.validUntil,
    group_class_id: null,
    status: o.status,
    end_reason: o.endReason ?? null,
    created_at: kst(o.createdAt),
  });
  const fixed = (fid: string, tid: string, from: string, to: string | null): Row => ({
    id: fid,
    ticket_id: tid,
    group_class_id: null,
    effective_from: from,
    effective_to: to,
    created_at: kst(`${from}T09:00:00`),
  });
  let seq = 600;
  const slot = (fid: string, weekday: number, start: string): Row => ({
    id: id(seq++),
    fixed_schedule_id: fid,
    weekday,
    start_time: `${start}:00`,
    created_at: kst("2026-03-01T10:00:00"),
  });
  const session = (sid: string, trainer: string, fid: string, start: string): Row => ({
    id: sid,
    trainer_id: trainer,
    group_class_id: null,
    fixed_schedule_id: fid,
    kind: "regular",
    mode: "offline",
    starts_at: kst(start),
    ends_at: new RealDate(new RealDate(kst(start)).getTime() + 50 * 60_000).toISOString(),
    status: "scheduled",
    created_at: kst("2026-03-01T10:00:00"),
  });
  const att = (
    sessionId: string,
    student: string,
    ticketId: string,
    attendance: string,
    canceledBy: string | null = null,
  ): Row => ({
    id: id(seq++),
    session_id: sessionId,
    ticket_id: ticketId,
    student_id: student,
    attendance,
    canceled_by: canceledBy,
    deducted: ["present", "absent", "makeup"].includes(attendance),
    session_amount: null,
    checked_at:
      attendance === "none" || attendance === "pre_canceled" ? null : kst("2026-11-20T21:00:00"),
    created_at: kst("2026-03-01T10:00:00"),
  });
  const noti = (nid: string, type: string, payload: Row, at: string, readAt: string | null) => ({
    id: nid,
    user_id: ME,
    type,
    payload,
    read_at: readAt,
    created_at: kst(at),
  });

  const tickets: Row[] = [];
  const fixedSchedules: Row[] = [];
  const slots: Row[] = [];
  const sessions: Row[] = [];
  const attendees: Row[] = [];
  const hEnded = () =>
    ticket(TK.H_ENDED, E.H, {
      total: 4,
      remaining: 0,
      validUntil: "2027-08-01",
      status: "ended",
      endReason: opts.hEndReason ?? "used_up",
      createdAt: "2026-08-01T10:00:00",
    });
  const yEnded = () =>
    ticket(TK.Y_ENDED, E.Y, {
      product: PRODUCT.Y6,
      payment: PAYMENT.Y_ENDED,
      price: PAID.Y_ENDED,
      total: 6,
      remaining: 2,
      validUntil: "2026-10-01",
      status: "ended",
      endReason: "expired",
      createdAt: "2025-10-01T10:00:00",
    });

  if (!opts.noTickets) {
    if (!opts.allEnded) {
      tickets.push(
        ticket(TK.ONE_LEFT, E.H, {
          total: 8,
          remaining: 1,
          validUntil: "2027-09-15",
          status: "active",
          createdAt: "2026-09-15T10:00:00",
        }),
      );
      // 지금 일정(매주 화 19:00, 9/22~11/30)과 예정된 변경(12/1부터 매주 목 20:00)
      fixedSchedules.push(fixed(FS.CUR, TK.ONE_LEFT, "2026-09-22", "2026-11-30"));
      fixedSchedules.push(fixed(FS.NEXT, TK.ONE_LEFT, "2026-12-01", null));
      slots.push(slot(FS.CUR, 2, "19:00"), slot(FS.NEXT, 4, "20:00"));
      const history: [string, string, string, string | null][] = [
        [SS.S0922, "2026-09-22", "present", null],
        [SS.S0929, "2026-09-29", "present", null],
        [SS.S1006, "2026-10-06", "present", null],
        [SS.S1013, "2026-10-13", "present", null],
        [SS.S1020, "2026-10-20", "present", null],
        [SS.S1027, "2026-10-27", "makeup", null],
        [SS.S1103, "2026-11-03", "absent", null],
        [SS.S1110, "2026-11-10", "pre_canceled", "student"],
        [SS.S1117, "2026-11-17", "none", null],
        [SS.S1124, "2026-11-24", "none", null],
      ];
      for (const [sid, day, attendance, by] of history) {
        sessions.push(session(sid, TRAINER, FS.CUR, `${day}T19:00:00`));
        attendees.push(att(sid, ME, TK.ONE_LEFT, attendance, by));
      }
    }
    tickets.push(hEnded());
    fixedSchedules.push(fixed(FS.H, TK.H_ENDED, "2026-08-04", null));
    slots.push(slot(FS.H, 2, "19:00"));
    for (const [sid, day] of [
      [SS.H0804, "2026-08-04"],
      [SS.H0811, "2026-08-11"],
      [SS.H0818, "2026-08-18"],
      [SS.H0825, "2026-08-25"],
    ] as const) {
      sessions.push(session(sid, TRAINER, FS.H, `${day}T19:00:00`));
      attendees.push(att(sid, ME, TK.H_ENDED, "present"));
    }
    if (opts.allEnded) {
      tickets.push(
        ticket(TK.H_OLDER, E.H, {
          total: 4,
          remaining: 0,
          validUntil: "2027-03-01",
          status: "ended",
          endReason: "used_up",
          createdAt: "2026-03-01T10:00:00",
        }),
      );
    }
    if (!opts.oneTrainer) {
      if (!opts.allEnded)
        tickets.push(
          ticket(TK.WAIT, E.Y, {
            product: PRODUCT.Y4,
            payment: PAYMENT.WAIT,
            price: PAID.WAIT,
            total: 4,
            remaining: 4,
            validUntil: "2027-11-20",
            status: "waiting_schedule",
            createdAt: "2026-11-20T10:00:00",
          }),
        );
      tickets.push(yEnded());
    }
  }
  // 다른 학생의 수강권·일정·회차(나에게는 RLS로 보이지 않는다)
  tickets.push(
    ticket(TK.STRANGER, E.STRANGER, {
      total: 8,
      remaining: 1,
      validUntil: "2027-09-01",
      status: "active",
      createdAt: "2026-09-01T10:00:00",
    }),
  );
  fixedSchedules.push(fixed(FS.STRANGER, TK.STRANGER, "2026-09-01", null));
  slots.push(slot(FS.STRANGER, 2, "15:00"));
  sessions.push(session(SS.X1124, TRAINER, FS.STRANGER, "2026-11-24T15:00:00"));
  attendees.push(att(SS.X1124, STRANGER, TK.STRANGER, "none"));

  const enrollments: Row[] = [enrollment(E.H, ME, TRAINER, true)];
  if (!opts.noTickets && !opts.oneTrainer) enrollments.push(enrollment(E.Y, ME, TRAINER2, false));
  if (opts.trainer2Withdrawn)
    for (const t of tickets)
      if (t.enrollment_id === E.Y && t.status !== "ended") {
        t.status = "ended";
        t.end_reason = "withdrawn";
      }
  enrollments.push(enrollment(E.STRANGER, STRANGER, TRAINER, true));

  const notifications: Row[] =
    opts.noTickets || opts.allEnded || opts.oneTrainer
      ? []
      : [
          noti(N.ONE, "ticket_one_left", { ticket_id: TK.ONE_LEFT }, "2026-11-23T09:00:00", null),
          noti(N.CHG, "schedule_changed", { ticket_id: TK.ONE_LEFT }, "2026-11-23T08:00:00", null),
          noti(
            N.SET,
            "schedule_set",
            { ticket_id: TK.H_ENDED },
            "2026-11-22T08:00:00",
            SET_READ_AT,
          ),
          noti(
            N.HIDDEN,
            "ticket_one_left",
            { ticket_id: TK.STRANGER },
            "2026-11-21T08:00:00",
            null,
          ),
        ];

  const product = (pid: string, count: number, price: number): Row => ({
    id: pid,
    trainer_id: TRAINER2,
    lesson_type: "private",
    ticket_type: "regular",
    session_count: count,
    price,
    duration_min: 50,
    active: true,
    created_at: kst("2025-09-01T10:00:00"),
  });
  const payment = (pid: string, product: string, amount: number, at: string): Row => ({
    id: pid,
    student_id: ME,
    product_id: product,
    amount,
    method: "card",
    pg_transaction_id: `qa180-${pid.slice(-4)}`,
    status: "paid",
    paid_at: kst(at),
    created_at: kst(at),
  });

  return {
    users,
    trainer_profiles: [
      profileRow(TRAINER, TRAINER_NAME, "qa180me00001", true),
      profileRow(TRAINER2, TRAINER2_NAME, "qa180me00002", false),
    ],
    trainer_genres: [],
    genres: [],
    regions: [],
    lesson_products: [product(PRODUCT.Y4, 4, PAID.WAIT), product(PRODUCT.Y6, 6, PAID.Y_ENDED)],
    group_classes: [],
    fixed_schedules: fixedSchedules,
    fixed_schedule_slots: slots,
    enrollments,
    tickets,
    payments: [
      payment(PAYMENT.WAIT, PRODUCT.Y4, PAID.WAIT, "2026-11-20T10:00:00"),
      payment(PAYMENT.Y_ENDED, PRODUCT.Y6, PAID.Y_ENDED, "2025-10-01T10:00:00"),
    ],
    lesson_sessions: sessions,
    session_attendees: attendees,
    homeworks: [],
    homework_targets: [],
    homework_videos: [],
    videos: [],
    submissions: [],
    feedback_comments: [],
    notifications,
    reviews: [],
    review_replies: [],
    trainer_profile_videos: [],
    refund_requests: [],
  };
}

/**
 * 같은 표에서 학생에게 RLS가 보여 주는 행만(#179 studentView에 수강권 쪽을 더함): 자기 수강 관계·수강권(끝난 것 포함, ATT-05),
 * 자기 수강권의 고정 일정·요일, 자기 참여 행과 그 회차, 자기 결제, 자기 알림.
 */
function studentView(t: Tables, studentId: string): Tables {
  const mine = (rows: Row[] | undefined, key: string) =>
    (rows ?? []).filter((r) => r[key] === studentId);
  const attendees = mine(t.session_attendees, "student_id");
  const sessionIds = new Set(attendees.map((r) => r.session_id));
  const enrollments = mine(t.enrollments, "student_id");
  const enrollmentIds = new Set(enrollments.map((r) => r.id));
  const tickets = (t.tickets ?? []).filter((x) => enrollmentIds.has(x.enrollment_id));
  const ticketIds = new Set(tickets.map((r) => r.id));
  const fixedSchedules = (t.fixed_schedules ?? []).filter((f) => ticketIds.has(f.ticket_id));
  const fixedIds = new Set(fixedSchedules.map((r) => r.id));
  return {
    ...t,
    users: (t.users ?? []).filter((u) => u.id === studentId || u.role === "trainer"),
    // trainer_profiles_select(#169): 탈퇴한 트레이너의 프로필은 수강 관계가 있는 학생에게도 보이지 않는다
    trainer_profiles: (t.trainer_profiles ?? []).filter((p) =>
      (t.users ?? []).some((u) => u.id === p.user_id && u.status === "active"),
    ),
    session_attendees: attendees,
    lesson_sessions: (t.lesson_sessions ?? []).filter((x) => sessionIds.has(x.id)),
    enrollments,
    tickets,
    fixed_schedules: fixedSchedules,
    fixed_schedule_slots: (t.fixed_schedule_slots ?? []).filter((s) =>
      fixedIds.has(s.fixed_schedule_id),
    ),
    payments: mine(t.payments, "student_id"),
    submissions: mine(t.submissions, "student_id"),
    videos: [],
    refund_requests: [],
    notifications: mine(t.notifications, "user_id"),
  };
}

// ---------------------------------------------------------------------------
// 테스트 대역
// ---------------------------------------------------------------------------

const TEST_SUPABASE_URL = "https://qa180testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa180_test_key";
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
    queries: [] as { table: string; select: string }[],
    rpcCalls: [] as { name: string; args: unknown }[],
    invokes: [] as { name: string; body: unknown }[],
    secureStore: {} as Record<string, string>,
    asyncStore: {} as Record<string, string>,
    memoryStore: {} as Record<string, string>,
    listeners: new Set<AuthListener>(),
  };
}
type Doubles = ReturnType<typeof createDoubles>;
const DOUBLES_KEY = "__qa180_doubles__";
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
          access_token: "qa180-access-token",
          refresh_token: "qa180-refresh-token",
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
        onQuery: (table, select) => void mockDoubles().queries.push({ table, select }),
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
                  id: "qa180",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa180testref.supabase.co/auth/v1/authorize?provider=kakao",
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
            error: { message: "QA 대역: 학생 수강권 화면은 rpc를 쓰지 않는다", code: "PGRST202" },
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
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa180-auth-code`,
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
// #180 화면 읽기 도우미
// ---------------------------------------------------------------------------

const KAKAO_LABEL = "카카오로 시작하기";
const S07_ROUTE = /^\(student\)\/tickets?\/\[/;
const S11_ROUTE = /^\(student\)\/lesson\/\[/;
const S07 = {
  forbidden: /볼 수 없는 수강권이에요/,
  waitingSchedule: /일정을 입력하면/,
  /** P1 A: "트레이너가 새 수강권을 발급하면 이어서 배울 수 있어요"(문구는 디자인) */
  reissue: /새 수강권/,
} as const;
const NOT_VIEWABLE = "볼 수 없는 알림이에요";
const PAYMENT_TEXT = /결제|환불 요청/;
const END_REASON: Record<EndReason, RegExp> = {
  used_up: /다 썼|다 씀|소진/,
  expired: /만료/,
  refunded: /환불/,
  withdrawn: /탈퇴/,
};
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** 시각: 12시간("오후 7:00") 또는 24시간("19:00") 표기 */
const time = (h24: number, m: number) => {
  const mm = String(m).padStart(2, "0");
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return new RegExp(
    `(${h24 < 12 ? "오전" : "오후"} ${h12}:${mm}|(^|[^0-9])${String(h24).padStart(2, "0")}:${mm})`,
  );
};
/** 날짜(연도 포함): "2027년 9월 15일" 또는 "2027.09.15"·"2027-09-15"·"2027. 9. 15" */
const fullDate = (y: number, m: number, d: number) =>
  new RegExp(`${y}년 ${m}월 ${d}일|${y}[.-] ?0?${m}[.-] ?0?${d}(?![0-9])`);
/** "남은 n회 / 총 n회"(구분 "/" 또는 "·", "총"은 있어도 없어도 됨) */
const counts = (remaining: number, total: number) =>
  new RegExp(`남은 ${remaining}회\\s*[/·]\\s*(총\\s*)?${total}회`);
/** S-06 줄을 가리는 글: 남은/총이 수강권마다 다르다 */
const LINE = {
  ONE_LEFT: counts(1, 8),
  WAIT: counts(4, 4),
  H_ENDED: counts(0, 4),
  Y_ENDED: counts(2, 6),
} as const;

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
function textOf(app: App, node: Node): string {
  const parts: string[] = [];
  const walk = (x: Node | string) => {
    if (typeof x === "string") parts.push(x);
    else if (!hidden(app, x)) x.children.forEach(walk);
  };
  walk(node);
  return parts.join(" ");
}
function nameAndText(app: App, node: Node): string {
  const label = node.props.accessibilityLabel ?? node.props["aria-label"];
  return [typeof label === "string" ? label : "", textOf(app, node)].join(" ");
}
/** 이름이 정확히 label인 버튼(칩) */
function exactButtons(app: App, label: string): Node[] {
  return buttons(app, new RegExp(`^${esc(label)}$`));
}
/** 보이는 role button 중 안의 글이 re에 맞는 것(가장 안쪽 버튼만) */
function rowButtons(app: App, re: RegExp): Node[] {
  const all = (
    app.screen.queryAllByRole("button", { includeHiddenElements: true }) as unknown as Node[]
  ).filter((b) => visible(app, b) && b.props.accessibilityRole !== "tab" && b.props.role !== "tab");
  // 이름(accessibilityLabel)이나 안의 글 어느 쪽이든 맞으면 된다
  const hits = all.filter((b) => re.test(nameAndText(app, b)));
  return hits.filter((b) => !hits.some((o) => o !== b && isInside(o, b)));
}
function isInside(inner: Node, outer: Node): boolean {
  for (let p = inner.parent; p; p = p.parent) if (p === outer) return true;
  return false;
}
function oneRow(app: App, re: RegExp): Node {
  const found = rowButtons(app, re);
  if (found.length !== 1)
    throw new Error(
      `${re} 줄(role button)이 하나여야 한다(${found.length}개): ${found.map((b) => textOf(app, b)).join(" | ")}`,
    );
  return found[0] as Node;
}
const rowText = (app: App, re: RegExp) => textOf(app, oneRow(app, re));
function expectOrder(text: string, items: (string | RegExp)[]) {
  const at = items.map((s) => (typeof s === "string" ? text.indexOf(s) : text.search(s)));
  items.forEach((s, i) => expect([String(s), at[i]]).not.toEqual([String(s), -1]));
  for (let i = 1; i < at.length; i++)
    expect([
      String(items[i - 1]),
      String(items[i]),
      (at[i - 1] as number) < (at[i] as number),
    ]).toEqual([String(items[i - 1]), String(items[i]), true]);
}
const ticketPath = (ticketId: string) => routeFor(S07_ROUTE, ticketId);
const lessonPath = (sessionId: string) => routeFor(S11_ROUTE, sessionId);

/** S-19 [수강권] → S-06 */
async function openS06(app: App, waitFor: RegExp = LINE.H_ENDED) {
  await press(app, tab(app, "내 정보"));
  await app.screen.findByText("학생", {}, { timeout: 3000 });
  const row = rowButtons(app, /수강권/)[0];
  if (!row) throw new Error("S-19에 [수강권] 줄(role button)이 없다");
  await press(app, row);
  await app.lib.waitFor(() => expect(allText(app)).toMatch(waitFor), { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
async function openTicket(app: App, ticketId: string) {
  // testRouter.push는 안쪽 act 직후 주소를 단정한다. 바깥 act 안에서 그 Promise를 기다리면
  // 이동이 아직 반영되지 않아 실패하므로 돌려주지 않는다(63·105·116·120·149·179와 같은 방식).
  // 도착 주소는 아래 waitFor로 본다.
  await app.lib.act(async () => {
    app.lib.testRouter.push(ticketPath(ticketId) as never);
  });
  await flush(app);
  await app.lib.waitFor(() => expect(pathname(app)).toBe(ticketPath(ticketId)), {
    timeout: 3000,
  });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
/** S-07이 그려질 때까지(출결 내역 묶음) */
async function waitS07(app: App, re: RegExp = /출결 내역/) {
  await app.screen.findByText(re, {}, { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
/** S-07 출결 내역 줄: 이 수강권의 회차 줄(날짜 "n월 n일"이 든 가장 안쪽 버튼) */
function historyRows(app: App): string[] {
  return rowButtons(app, /\d{1,2}월 \d{1,2}일/)
    .map((b) => textOf(app, b))
    .filter((t) => !/20\d\d년/.test(t));
}
function historyRow(app: App, date: string): string {
  const found = historyRows(app).filter((t) => new RegExp(`(^|[^0-9])${esc(date)}`).test(t));
  if (found.length !== 1)
    throw new Error(`${date} 출결 줄이 하나여야 한다(${found.length}개): ${found.join(" | ")}`);
  return found[0] as string;
}
async function pressHistoryRow(app: App, date: string) {
  const node = rowButtons(app, new RegExp(`(^|[^0-9])${esc(date)}`)).find(
    (b) => !/20\d\d년/.test(textOf(app, b)),
  );
  if (!node) throw new Error(`${date} 출결 줄을 찾지 못했다`);
  await press(app, node);
}
function bells(app: App): Node[] {
  return buttons(app, /알림/);
}
function allNodes(app: App): Node[] {
  const out: Node[] = [];
  const walk = (x: Node | string) => {
    if (typeof x === "string" || hidden(app, x)) return;
    out.push(x);
    x.children.forEach(walk);
  };
  walk(rootOf(app));
  return out;
}
function notiList(app: App): Node | undefined {
  return allNodes(app).find((x) => x.props.accessibilityLabel === "알림 목록");
}
/** C-06 목록 안의 줄(role button, 바깥쪽 것만, 화면 차례) */
function notiRows(app: App): Node[] {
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
async function openC06(app: App) {
  const bell = bells(app)[0];
  if (!bell) throw new Error('S-04 종 버튼(role button, 이름에 "알림")이 없다');
  await press(app, bell);
  await app.lib.waitFor(() => expect(notiList(app)).toBeDefined(), { timeout: 3000 });
  await app.lib.waitFor(() => expect(notiRows(app).length).toBeGreaterThanOrEqual(4), {
    timeout: 3000,
  });
}
const notiRow = (nid: string) => (d().tables.notifications ?? []).find((x) => x.id === nid);
const notice = (app: App) => [allText(app), ...lastAlertText()].join("\n");
function expectReadOnly() {
  expect(d().writes).toEqual([]);
  expect(d().rpcCalls).toEqual([]);
  expect(d().invokes).toEqual([]);
}
/** payments 표를 읽지 않았다(from("payments")도, select 안의 payments 관계도 없음) */
function expectNoPaymentReads() {
  const touched = d().queries.filter(
    (q) => q.table === "payments" || /(^|[\s,(:!])payments\b/.test(q.select),
  );
  expect(touched).toEqual([]);
}
const PAID_TEXT = new RegExp(
  [PAID.WAIT, PAID.Y_ENDED].map((v) => `${v.toLocaleString("en-US")}|${v}`).join("|"),
);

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
// S-19 → S-06 (완료 조건 1·11)
// ===========================================================================

describe("#180 완료 조건 1·11 S-19 [수강권]은 S-06을 열고 [결제 내역]은 없다 — PAY-03", () => {
  it("C1 PAY-03 S-19 [수강권]을 누르면 S-06(내 수강권 줄)이 열리고 '준비 중' 안내가 뜨지 않는다", async () => {
    const app = await login(ME);
    await openS06(app);
    for (const re of Object.values(LINE)) expect(rowButtons(app, re)).toHaveLength(1);
    expect(preparingShown(app)).toBe(false);
    expectReadOnly();
  });

  it("C11 PAY-03 S-19에 [결제 내역] 줄·글이 없고 '레슨과 결제' 묶음에는 [수강권]만 남는다", async () => {
    const app = await login(ME);
    await press(app, tab(app, "내 정보"));
    await app.screen.findByText("학생", {}, { timeout: 3000 });
    expect(rowButtons(app, /수강권/)).toHaveLength(1);
    expect(rowButtons(app, /결제 내역/)).toEqual([]);
    expect(allText(app)).not.toMatch(/결제 내역/);
  });
});

// ===========================================================================
// S-06 목록 (완료 조건 2·3)
// ===========================================================================

describe("#180 완료 조건 2 S-06 줄·정렬·트레이너 칩 — PAY-03, PAY-05", () => {
  it("C2 PAY-03 PAY-05 정렬: 진행 중 → 일정 대기 → 종료(최근 종료순: 한소리 2026-08 수강권 → 윤가람 2025-10 수강권)", async () => {
    const app = await login(ME);
    await openS06(app);
    expectOrder(allText(app), [LINE.ONE_LEFT, LINE.WAIT, LINE.H_ENDED, LINE.Y_ENDED]);
  });

  it("C2 PAY-03 진행 중 줄: 트레이너 이름, '1:1 정기권 8회'(상품 없는 파일럿 수강권), '진행 중', 남은 1회 / 총 8회, 유효기간 2027-09-15", async () => {
    const app = await login(ME);
    await openS06(app);
    const text = rowText(app, LINE.ONE_LEFT);
    expect(text).toContain(TRAINER_NAME);
    expect(text).toContain("1:1 정기권 8회");
    expect(text).toMatch(/진행 중/);
    expect(text).toMatch(fullDate(2027, 9, 15));
    expect(text).not.toMatch(/일정 대기|종료/);
  });

  it("C2 PAY-05 일정 대기 줄: 트레이너 이름, '일정 대기', 남은 4회 / 총 4회, 유효기간 2027-11-20", async () => {
    const app = await login(ME);
    await openS06(app);
    const text = rowText(app, LINE.WAIT);
    expect(text).toContain(TRAINER2_NAME);
    expect(text).toMatch(/일정 대기/);
    expect(text).toMatch(fullDate(2027, 11, 20));
  });

  it("C2 PAY-03 끝난 수강권도 목록에 남는다: '종료' 배지, 트레이너 이름, 남은/총(파일럿 '1:1 정기권 4회')", async () => {
    const app = await login(ME);
    await openS06(app);
    const h = rowText(app, LINE.H_ENDED);
    expect(h).toContain(TRAINER_NAME);
    expect(h).toContain("1:1 정기권 4회");
    expect(h).toMatch(/종료/);
    const y = rowText(app, LINE.Y_ENDED);
    expect(y).toContain(TRAINER2_NAME);
    expect(y).toMatch(/종료/);
  });

  it("C2 PAY-03 트레이너가 둘이면 칩 '전체'·'한소리'·'윤가람', '윤가람'을 누르면 윤가람 수강권만", async () => {
    const app = await login(ME);
    await openS06(app);
    for (const label of ["전체", TRAINER_NAME, TRAINER2_NAME])
      expect(exactButtons(app, label)).toHaveLength(1);
    expect(selected(exactButtons(app, "전체")[0])).toBe(true);
    await press(app, exactButtons(app, TRAINER2_NAME)[0]);
    await app.lib.waitFor(() => expect(rowButtons(app, LINE.ONE_LEFT)).toEqual([]), {
      timeout: 3000,
    });
    expect(selected(exactButtons(app, TRAINER2_NAME)[0])).toBe(true);
    expect(rowButtons(app, LINE.H_ENDED)).toEqual([]);
    expect(rowButtons(app, LINE.WAIT)).toHaveLength(1);
    expect(rowButtons(app, LINE.Y_ENDED)).toHaveLength(1);
    await press(app, exactButtons(app, "전체")[0]);
    await app.lib.waitFor(() => expect(rowButtons(app, LINE.ONE_LEFT)).toHaveLength(1), {
      timeout: 3000,
    });
  });

  it("C2 PAY-03 트레이너가 하나면 트레이너 칩이 없다", async () => {
    const app = await login(ME, { oneTrainer: true });
    await openS06(app);
    expect(rowButtons(app, LINE.ONE_LEFT)).toHaveLength(1);
    expect(exactButtons(app, "전체")).toEqual([]);
    expect(exactButtons(app, TRAINER_NAME)).toEqual([]);
  });
});

describe("#180 완료 조건 3 수강권이 없으면 빈 안내 — PAY-03", () => {
  it("C3 PAY-03 파일럿 링크로 합류만 했으면(수강권 없음) '트레이너가 일정을 입력하면 수강권이 생겨요' 안내", async () => {
    const app = await login(ME, { noTickets: true });
    await openS06(app, S07.waitingSchedule);
    const text = allText(app);
    expect(text).toMatch(/일정을 입력하면[^\n]*수강권|수강권[^\n]*일정을 입력하면/);
    expect(rowButtons(app, /남은 \d+회/)).toEqual([]);
    expect(preparingShown(app)).toBe(false);
  });
});

// ===========================================================================
// S-07 상세 (완료 조건 4·5·6)
// ===========================================================================

describe("#180 완료 조건 4 S-07 수강권 상세 — PAY-03, ATT-05", () => {
  it("C4 PAY-03 S-06 줄을 누르면 그 수강권의 S-07이 열린다", async () => {
    const app = await login(ME);
    await openS06(app);
    await press(app, oneRow(app, LINE.ONE_LEFT));
    await app.lib.waitFor(() => expect(pathname(app)).toBe(ticketPath(TK.ONE_LEFT)), {
      timeout: 3000,
    });
    await waitS07(app);
    expect(preparingShown(app)).toBe(false);
  });

  it("C4 PAY-03 진행 중 S-07: 트레이너 이름, 수강권 이름, '진행 중', 남은 1회 / 총 8회, 유효기간, 종료 이유 없음", async () => {
    const app = await login(ME);
    await openTicket(app, TK.ONE_LEFT);
    await waitS07(app);
    const text = allText(app);
    expect(text).toContain(TRAINER_NAME);
    expect(text).toContain("1:1 정기권 8회");
    expect(text).toMatch(/진행 중/);
    expect(text).toMatch(LINE.ONE_LEFT);
    expect(text).toMatch(fullDate(2027, 9, 15));
    // 유효기간 줄에 "만료"가 들 수 있어 만료는 보지 않는다
    for (const re of [END_REASON.used_up, END_REASON.withdrawn]) expect(text).not.toMatch(re);
    expectReadOnly();
  });

  it("C4 PAY-03 일정 대기 S-07: '일정 대기', 남은 4회 / 총 4회, 유효기간 2027-11-20", async () => {
    const app = await login(ME);
    await openTicket(app, TK.WAIT);
    await waitS07(app);
    const text = allText(app);
    expect(text).toContain(TRAINER2_NAME);
    expect(text).toMatch(/일정 대기/);
    expect(text).toMatch(LINE.WAIT);
    expect(text).toMatch(fullDate(2027, 11, 20));
  });

  it.each<[EndReason, string]>([
    ["used_up", "다 씀"],
    ["expired", "기간 만료"],
    ["refunded", "환불"],
    ["withdrawn", "탈퇴"],
  ])("C4 ATT-05 종료 S-07: end_reason %s → '%s'와 '종료', 남은/총", async (reason) => {
    const app = await login(ME, { hEndReason: reason });
    await openTicket(app, TK.H_ENDED);
    await waitS07(app);
    const text = allText(app);
    expect(text).toContain(TRAINER_NAME);
    expect(text).toContain("1:1 정기권 4회");
    expect(text).toMatch(/종료/);
    expect(text).toMatch(LINE.H_ENDED);
    expect(text).toMatch(END_REASON[reason]);
    // 다른 종료 이유가 함께 보이지 않는다(유효기간 줄에 "만료"가 들 수 있어 만료는 빼고 본다)
    for (const other of ["used_up", "refunded", "withdrawn"] as EndReason[])
      if (other !== reason) expect([other, END_REASON[other].test(text)]).toEqual([other, false]);
  });
});

describe("#180 완료 조건 5 S-07 고정 일정 — SCH-01, ATT-05", () => {
  it("C5 SCH-01 지금 요일·시각 '매주 화 오후 7:00'과 예정된 변경 '12월 1일부터 매주 목 오후 8:00'", async () => {
    const app = await login(ME);
    await openTicket(app, TK.ONE_LEFT);
    await waitS07(app);
    const text = allText(app);
    expect(text).toMatch(/고정 일정/);
    const at = text.search(/12월 1일부터/);
    expect(at).toBeGreaterThan(-1);
    const current = text.slice(text.search(/고정 일정/), at);
    expect(current).toMatch(/매주 화/);
    expect(current).toMatch(time(19, 0));
    const change = text.slice(at, at + 60);
    expect(change).toMatch(/매주 목/);
    expect(change).toMatch(time(20, 0));
  });

  it("C5 SCH-01 일정 대기면 '트레이너가 일정을 입력하면 보여요'", async () => {
    const app = await login(ME);
    await openTicket(app, TK.WAIT);
    await waitS07(app);
    const text = allText(app);
    expect(text).toMatch(/고정 일정/);
    expect(text).toMatch(S07.waitingSchedule);
    expect(text).not.toMatch(/매주/);
  });
});

describe("#180 완료 조건 6 S-07 출결 내역 — ATT-05", () => {
  it("C6 ATT-05 이 수강권의 회차만 최근 순(예정 회차 포함), 다른 수강권(8월)·다른 학생 회차는 없다", async () => {
    const app = await login(ME);
    await openTicket(app, TK.ONE_LEFT);
    await waitS07(app);
    const rows = historyRows(app);
    expect(rows).toHaveLength(ONE_LEFT_HISTORY.length);
    expectOrder(
      rows.join("\n"),
      ONE_LEFT_HISTORY.map(([, date]) => new RegExp(`(^|[^0-9])${esc(date)}`)),
    );
    expect(allText(app)).not.toMatch(/8월 4일|8월 11일|8월 18일|8월 25일/);
  });

  it.each(ONE_LEFT_HISTORY.map(([sid, date, badge]) => [date, badge.source, sid]))(
    "C6 ATT-05 %s 줄: 시각 오후 7:00과 출결 배지 '%s'",
    async (date, badge) => {
      const app = await login(ME);
      await openTicket(app, TK.ONE_LEFT);
      await waitS07(app);
      const text = historyRow(app, date);
      expect(text).toMatch(time(19, 0));
      expect(text).toMatch(new RegExp(badge));
    },
  );

  it("C6 ATT-05 차감된 회차(출석·결석·보강) 수 = total_sessions − remaining_sessions (진행 중 8 − 1 = 7, 종료 4 − 0 = 4)", async () => {
    const app = await login(ME);
    await openTicket(app, TK.ONE_LEFT);
    await waitS07(app);
    const deducted = (rows: string[]) =>
      rows.filter((t) => /출석|결석|보강/.test(t) && !/사전 취소|출결 전|예정/.test(t)).length;
    expect(deducted(historyRows(app))).toBe(8 - 1);
    await openTicket(app, TK.H_ENDED);
    await waitS07(app, /8월 25일/);
    expect(historyRows(app)).toHaveLength(4);
    expect(deducted(historyRows(app))).toBe(4 - 0);
  });

  it.each([
    ["지난 회차(출석) 10월 20일", "10월 20일", SS.S1020],
    ["예정 회차 11월 24일", "11월 24일", SS.S1124],
  ])("C6 ATT-05 %s 줄을 누르면 그 회차의 S-11(#179)로 간다", async (_n, date, sid) => {
    const app = await login(ME);
    await openTicket(app, TK.ONE_LEFT);
    await waitS07(app);
    await pressHistoryRow(app, date);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(lessonPath(sid)), { timeout: 3000 });
    expect(preparingShown(app)).toBe(false);
  });
});

// ===========================================================================
// S-04 진입과 파일럿 문구 (완료 조건 7·8)
// ===========================================================================

describe("#180 완료 조건 7·8 S-04 '1회 남음' 배너 → S-07, 결제 문구 없음 — PAY-07, PLT-03", () => {
  it("C7 PAY-07 배너를 누르면 그 수강권(1회 남은 한소리 수강권)의 S-07이 열린다", async () => {
    const app = await login(ME);
    await press(app, oneRow(app, /1회 남았어요/));
    await app.lib.waitFor(() => expect(pathname(app)).toBe(ticketPath(TK.ONE_LEFT)), {
      timeout: 3000,
    });
    await waitS07(app);
    expect(allText(app)).toMatch(LINE.ONE_LEFT);
    expect(preparingShown(app)).toBe(false);
  });

  it("C8 PLT-03 배너 행동 줄은 '수강권 보기'이고 '다시 결제하기' 같은 결제 문구가 없다", async () => {
    const app = await login(ME);
    const banner = rowText(app, /1회 남았어요/);
    expect(banner).toMatch(/수강권 보기/);
    expect(banner).not.toMatch(PAYMENT_TEXT);
    expect(allText(app)).not.toMatch(/다시 결제|재결제/);
  });

  it("C8 PLT-03 PAY-07 1회 남은 S-07: [재결제]·[환불 요청] 같은 결제 버튼·문구가 없고, P1 A 안내(새 수강권 발급)가 있다", async () => {
    const app = await login(ME);
    await openTicket(app, TK.ONE_LEFT);
    await waitS07(app);
    expect(allText(app)).not.toMatch(PAYMENT_TEXT);
    expect(buttons(app, /결제|환불/)).toEqual([]);
    expect(allText(app)).toMatch(S07.reissue);
  });

  it("C8 PLT-03 다 쓴(used_up) S-07: 결제 버튼·문구가 없고, P1 A 안내(새 수강권 발급)가 있다", async () => {
    const app = await login(ME);
    await openTicket(app, TK.H_ENDED);
    await waitS07(app);
    expect(allText(app)).not.toMatch(PAYMENT_TEXT);
    expect(buttons(app, /결제|환불/)).toEqual([]);
    expect(allText(app)).toMatch(S07.reissue);
  });
});

describe("#180 완료 조건 7·8 S-04 수강권 모두 끝남 카드 [수강권 보기] → 그 트레이너의 최근 수강권 S-07 — PAY-07, PLT-03", () => {
  /** [수강권 보기] 버튼 중 그 트레이너 이름이 든 가장 가까운 카드 안의 것 */
  function viewButtonFor(app: App, trainerName: string): Node {
    const all = exactButtons(app, "수강권 보기");
    for (const b of all) {
      for (let p = b.parent; p; p = p.parent) {
        const text = textOf(app, p);
        const names = [TRAINER_NAME, TRAINER2_NAME].filter((n) => text.includes(n));
        if (names.length === 0) continue;
        if (names.length === 1 && names[0] === trainerName) return b;
        break;
      }
    }
    throw new Error(`${trainerName} 카드의 [수강권 보기]를 찾지 못했다(${all.length}개)`);
  }

  it.each([
    [TRAINER_NAME, TK.H_ENDED, LINE.H_ENDED],
    [TRAINER2_NAME, TK.Y_ENDED, LINE.Y_ENDED],
  ])(
    "C7 PAY-07 %s 카드 [수강권 보기] → 가장 최근에 끝난 그 수강권의 S-07",
    async (name, tid, line) => {
      const app = await login(ME, { allEnded: true });
      await app.screen.findByText(/지금 듣고 있는 수강권이 없어요/, {}, { timeout: 3000 });
      await press(app, viewButtonFor(app, name));
      await app.lib.waitFor(() => expect(pathname(app)).toBe(ticketPath(tid)), { timeout: 3000 });
      await waitS07(app);
      expect(allText(app)).toMatch(line);
      expect(preparingShown(app)).toBe(false);
    },
  );

  it("C8 PLT-03 종료 카드에 '수강권에서 다시 결제할 수 있어요' 같은 결제 문구가 없고 P1 A 안내(새 수강권 발급)가 있다", async () => {
    const app = await login(ME, { allEnded: true });
    await app.screen.findByText(/지금 듣고 있는 수강권이 없어요/, {}, { timeout: 3000 });
    const text = allText(app);
    expect(text).toMatch(/수강권이 끝났어요/);
    expect(text).not.toMatch(/결제/);
    expect(text).toMatch(S07.reissue);
  });
});

// ===========================================================================
// C-06 → S-07 (완료 조건 9)
// ===========================================================================

describe("#180 완료 조건 9 C-06 수강권 알림은 payload.ticket_id의 S-07로 — NOTI-02", () => {
  it.each<[string, number, string, string]>([
    ["ticket_one_left(읽지 않음)", 0, N.ONE, TK.ONE_LEFT],
    ["schedule_changed(읽지 않음)", 1, N.CHG, TK.ONE_LEFT],
  ])("C9 NOTI-02 %s 줄 → 읽음 표시 뒤 그 수강권 S-07", async (_n, index, nid, tid) => {
    const app = await login(ME);
    await openC06(app);
    await press(app, notiRows(app)[index]);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(ticketPath(tid)), { timeout: 3000 });
    expect(notiRow(nid)?.read_at).toBeTruthy();
    expect(lastAlertText().some((t) => t.includes(NOT_VIEWABLE))).toBe(false);
  });

  it("C9 NOTI-02 ATT-05 schedule_set(이미 읽음, 끝난 수강권) 줄 → 그 수강권 S-07, read_at은 바뀌지 않는다", async () => {
    const app = await login(ME);
    await openC06(app);
    await press(app, notiRows(app)[2]);
    await app.lib.waitFor(() => expect(pathname(app)).toBe(ticketPath(TK.H_ENDED)), {
      timeout: 3000,
    });
    expect(notiRow(N.SET)?.read_at).toBe(SET_READ_AT);
  });

  it("C9 NOTI-02 볼 수 없는 수강권(다른 학생 것)의 알림 → 이동하지 않고 '볼 수 없는 알림이에요', 읽음 표시", async () => {
    const app = await login(ME);
    await openC06(app);
    const before = pathname(app);
    await press(app, notiRows(app)[3]);
    await app.lib.waitFor(() => expect(notice(app)).toContain(NOT_VIEWABLE), { timeout: 3000 });
    expect(pathname(app)).toBe(before);
    await app.lib.waitFor(() => expect(notiRow(N.HIDDEN)?.read_at).toBeTruthy(), {
      timeout: 3000,
    });
  });
});

// ===========================================================================
// 자기 수강권만·결제 기록 없음 (완료 조건 10)
// ===========================================================================

describe("#180 완료 조건 10 학생은 자기 수강권만, 결제 기록은 없다 — PAY-03", () => {
  it.each([
    ["다른 학생의 수강권 id", TK.STRANGER],
    ["없는 수강권 id", id(9999)],
  ])(
    "C10 PAY-03 %s로 S-07을 열면 '볼 수 없는 수강권이에요'(그 수강권의 회차·일정이 보이지 않는다)",
    async (_n, tid) => {
      const app = await login(ME);
      await openTicket(app, tid);
      await app.screen.findByText(S07.forbidden, {}, { timeout: 3000 });
      const text = allText(app);
      expect(text).not.toMatch(/출결 내역/);
      expect(text).not.toMatch(/매주/);
      expectReadOnly();
    },
  );

  it("C10 PAY-03 S-06·S-07(결제한 수강권 포함)은 payments를 읽지 않고 결제 금액을 보이지 않는다", async () => {
    const app = await login(ME);
    await openS06(app);
    expect(allText(app)).not.toMatch(PAID_TEXT);
    await press(app, oneRow(app, LINE.WAIT));
    await app.lib.waitFor(() => expect(pathname(app)).toBe(ticketPath(TK.WAIT)), {
      timeout: 3000,
    });
    await waitS07(app);
    expect(allText(app)).not.toMatch(PAID_TEXT);
    await openTicket(app, TK.Y_ENDED);
    await waitS07(app);
    expect(allText(app)).not.toMatch(PAID_TEXT);
    expect(allText(app)).not.toMatch(PAYMENT_TEXT);
    expectNoPaymentReads();
    expectReadOnly();
  });
});

// ===========================================================================
// QA 추가: 트레이너가 탈퇴한 수강권(완료 조건 2·4, end_reason withdrawn)
// ===========================================================================

describe("#180 완료 조건 2·4 트레이너가 탈퇴한 수강권 — PAY-03, ATT-05, AUTH-08", () => {
  // 학생이 S-07에서 end_reason = withdrawn을 보는 경우는 트레이너가 탈퇴했을 때뿐이다(학생 본인이 탈퇴하면 로그인하지 못한다).
  // 그때 trainer_profiles는 RLS로 0행이라(#169 trainer_profile_is_public) 프로필 이름을 읽을 수 없다.
  // 기대: erd 2장(#169) "보관 중 다른 사람에게는 '탈퇴한 사용자'로 보인다" — 트레이너 이름 자리가 비지 않는다.
  const WITHDRAWN_NAME = "탈퇴한 사용자";

  it("C4 ATT-05 AUTH-08 탈퇴한 트레이너 수강권 S-07: 트레이너 이름 자리에 '탈퇴한 사용자', 종료 이유 탈퇴", async () => {
    const app = await login(ME, { trainer2Withdrawn: true });
    await openTicket(app, TK.WAIT);
    await waitS07(app);
    const text = allText(app);
    expect(text).toMatch(END_REASON.withdrawn);
    expect(text).toContain(WITHDRAWN_NAME);
  });

  it("C2 PAY-03 AUTH-08 탈퇴한 트레이너 수강권 S-06 줄: '탈퇴한 사용자 · 남은/총'(이름이 빈 ' · 남은'이 아니다), 빈 이름 칩이 없다", async () => {
    const app = await login(ME, { trainer2Withdrawn: true });
    await openS06(app);
    const y = rowText(app, LINE.Y_ENDED);
    expect(y).toContain(WITHDRAWN_NAME);
    expect(exactButtons(app, "").length).toBe(0);
    // allText는 글자 조각을 "\n"으로 잇고, 줄 메타는 `${이름} · ${횟수}` 한 조각이다. 이름이 비면 조각이 " · 남은"으로 시작한다.
    // 조각(줄) 처음에서만 본다: 정상 줄 "한소리 · 남은"의 가운데 " · 남은"은 잡지 않는다.
    expect(allText(app)).not.toMatch(/(^|\n)[ \t]*·\s*남은/);
  });
});
