// #63 첫 흐름 화면 인수 테스트(QA) — 렌더 테스트. 완료 조건 C1~C22.
// 근거: 이슈 #63 완료 조건 C, docs/screens.md 1장·S-01·S-04·S-05·S-13·S-14·S-20, docs/design.md 3·4·5장(#63 S-04 수강권 모두 끝남 포함),
//   docs/decisions.md 2026-11-22·2026-11-23·2026-11-30(#63 결정 후보 1~6), 화면 캔버스 아트보드 문구.
//
// 테스트 대역(제품 코드의 mock이 아니다): 앱이 밖과 만나는 라이브러리 경계만 바꾼다(apps/mobile/README.md "테스트").
//   @supabase/supabase-js createClient → auth는 #56과 같은 가짜, from()은 63-postgrest-fake.ts(메모리 표 위의 작은 PostgREST)
//   expo-web-browser, expo-auth-session, expo-secure-store, AsyncStorage(공식 대역)
// 표에는 "로그인한 학생(나)에게 RLS가 보여 주는 행"만 넣는다(RLS 판정은 supabase/tests/acceptance/63-read-rls.test.ts).
//   단, RLS가 보여 주지만 화면이 걸러야 하는 행은 넣는다: listed = false 승인 트레이너(MKT-07), 수강 관계가 있는
//   정지 트레이너(ADM-02, 찾기 목록에는 안 나온다), 내가 쓴 가린 후기(후기 수에서 뺀다, 결정 후보 3), 판매 중지 상품.
// 지금 시각은 2026-11-23 12:00 KST(03:00Z). 렌더 전에 Date를 그 시각으로 옮기면 renderRouter가 가짜 타이머 시계를
//   그 시각에 맞춘다. 기기 시간대는 UTC로 둔다(C22: Asia/Seoul로 보여야 한다).
//
// 화면을 찾는 방법(개발에게 드리는 계약)
//   - 문구는 화면 캔버스 아트보드의 문구(아래 상수). 날짜는 "11월 25일 (수)", 시각은 "23:59"·"오후 7:00" 모양.
//   - 하단 탭: accessibilityRole "tab" + accessibilityLabel(홈·찾기·레슨·채팅·내 정보), 선택은 accessibilityState.selected(#56 TabBar).
//   - 로딩 스켈레톤: accessibilityLabel "불러오는 중"(design 5장 "스크린 리더에는 '불러오는 중' 하나만").
//   - 영상 자리 카드: accessibilityRole "button"이고 accessibilityLabel에 "영상"이 든다(design S-01 "…재생" 카드, S-14 예시 영상).
//   - "준비 중" 안내: Alert.alert(제목이나 본문에 "준비 중") 또는 화면 글자 "준비 중이에요"(#56 약관 링크와 같은 방식).
//   - S-01·S-14를 id로 여는 주소: app/ 아래 동적 라우트 파일 중 경로에 `trainer/[…]` / `homework/[…]` 세그먼트가 있는 것 하나([id] 하나).
//     (#71부터 트레이너 화면 trainer-homework/[id]가 생겨 세그먼트 이름 그대로 찾는다)
//   - 당겨서 새로고침: 스크롤 요소의 refreshControl.onRefresh.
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

// 기기 시간대는 서울이 아니다(C22)
process.env.TZ = "UTC";

// ---------------------------------------------------------------------------
// 시각
// ---------------------------------------------------------------------------

/** 지금: 2026-11-23(월) 12:00 KST */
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
/** KST 문자열 → ISO(UTC) */
const kst = (local: string) => new RealDate(`${local}+09:00`).toISOString();

// ---------------------------------------------------------------------------
// 데이터(나에게 RLS가 보여 주는 행)
// ---------------------------------------------------------------------------

const ME = "0f63a0a0-0000-4000-8000-0000000qa063";
const ME_NICKNAME = "노래하는 고래";
const id = (n: number) => `00000000-0000-4000-8063-${String(n).padStart(12, "0")}`;
/** 어느 표에도 없는 id (RLS로 0행인 것과 같다) */
const MISSING = id(999);

const T = {
  A: id(1), // 한소리 — 성남, 발라드·R&B·입시, 후기 3(+내가 쓴 가린 1), 최저 1회 40,000(그룹), 내 수강 active(1회 남음)
  B: id(2), // 윤가람 — 성남, 발라드·뮤지컬, 후기 5, 정기 7회 200,000(28,571.4…), 내 수강 active
  C: id(3), // 서하람 — 서울 강남, 팝·R&B, 후기 0, 일회권 70,000
  D: id(4), // 최도윤 — 경기 수원, 록·인디, 후기 1, 정기 4회 200,000(50,000)
  E: id(5), // 강다온 — 서울 마포, 재즈, 후기 2, 상품·영상·소개 없음
  U: id(6), // 비노출(listed = false) — 성남, 후기 10
  S: id(7), // 정지(suspended) — 내 수강 관계 있음(끝난 수강권), 후기 9
} as const;
const NAME: Record<string, string> = {
  [T.A]: "한소리",
  [T.B]: "윤가람",
  [T.C]: "서하람",
  [T.D]: "최도윤",
  [T.E]: "강다온",
  [T.U]: "비노출트레이너",
  [T.S]: "정지트레이너",
};
const LISTED_DEFAULT_ORDER = ["윤가람", "한소리", "강다온", "최도윤", "서하람"]; // 후기 5·3·2·1·0
const BIO_A = "숨을 어떻게 쓰는지부터 같이 봐요. 매일 10분씩 할 수 있는 연습을 숙제로 드려요.";
const BIO_B = "뮤지컬 넘버로 발성을 다져요.";
const CAREER_A = "보컬 트레이너 경력 7년";
const PLACE_A = "경기 성남시 분당구 정자동 연습실";

const HW_TITLE = {
  OVER: "모음 공명 연습", // 윤가람, 11/22 23:59 마감, 미제출 → 마감 지남
  SOON: "고음 브릿지 구간 — 립트릴로 3회", // 한소리, 오늘 23:59, 미제출 → 마감 임박
  LATER: "호흡 — 4초 들숨, 8초 날숨", // 한소리, 11/25(수) 23:59, 미제출, 예시 영상 없음
  LATER2: "‘봄날’ 1절 가사 발음", // 윤가람, 11/27(금) 23:59, 미제출
  DONE: "스케일 1옥타브 — 느리게", // 한소리, 11/20(금) 23:59, 제출 2번, 피드백 3개, 읽지 않은 알림
  DONE2: "‘봄날’ 후렴 음정", // 윤가람, 제출 1번, 알림 읽음
} as const;
const HW_BODY = {
  OVER: "아·에·이를 천천히 이어서 불러 보세요.",
  SOON: "브릿지 구간을 립트릴로 3번 이어서 불러 보세요.",
  LATER: "하루 10분씩 연습하고 1분만 찍어 올려 주세요.",
  LATER2: "1절 가사를 또박또박 읽고 불러 보세요.",
  DONE: "메트로놈 60에 맞춰 1옥타브를 오르내려요.",
  DONE2: "후렴 음정을 피아노와 맞춰 보세요.",
} as const;

const HW = {
  OVER: id(101),
  SOON: id(102),
  LATER: id(103),
  LATER2: id(104),
  DONE: id(105),
  DONE2: id(106),
} as const;

function user(uid: string, role: string, nickname: string, extra: Partial<Row> = {}): Row {
  return {
    id: uid,
    role,
    nickname,
    profile_image_url: null,
    status: "active",
    created_at: kst("2026-09-01T10:00:00"),
    ...extra,
  };
}
function trainerProfile(uid: string, extra: Partial<Row>): Row {
  return {
    user_id: uid,
    display_name: NAME[uid],
    bio: null,
    career: null,
    lesson_place: null,
    region_id: null,
    link_slug: `slug-${uid.slice(-3)}`,
    approval_status: "approved",
    is_pilot: false,
    listed: true,
    approved_at: kst("2026-10-01T10:00:00"),
    created_at: kst("2026-09-01T10:00:00"),
    ...extra,
  };
}
let seq = 1000;
function product(
  trainer: string,
  lesson: string,
  ticket: string,
  count: number,
  price: number,
  extra: Partial<Row> = {},
): Row {
  return {
    id: id(seq++),
    trainer_id: trainer,
    lesson_type: lesson,
    ticket_type: ticket,
    session_count: count,
    price,
    duration_min: 50,
    active: true,
    created_at: kst("2026-10-01T10:00:00"),
    ...extra,
  };
}
function genreRow(trainer: string, genre: number): Row {
  return {
    id: id(seq++),
    trainer_id: trainer,
    genre_id: genre,
    created_at: kst("2026-10-01T10:00:00"),
  };
}
function review(
  trainer: string,
  author: string,
  body: string,
  created: string,
  extra: Partial<Row> = {},
): Row {
  return {
    id: id(seq++),
    trainer_id: trainer,
    student_id: author,
    ticket_id: id(seq++),
    body,
    hidden: false,
    updated_at: created,
    created_at: created,
    ...extra,
  };
}
function video(owner: string, purpose: string, extra: Partial<Row> = {}): Row {
  return {
    id: id(seq++),
    owner_id: owner,
    purpose,
    storage_key: `qa63-dummy-${seq}`,
    duration_sec: 72,
    upload_status: "ready",
    visibility: "private",
    hidden_in_library: false,
    ticket_id: null,
    purge_after: null,
    purge_notified_at: null,
    created_at: kst("2026-10-01T10:00:00"),
    ...extra,
  };
}

const GENRES: Row[] = [
  "발라드",
  "R&B",
  "팝",
  "록",
  "인디",
  "재즈",
  "뮤지컬",
  "트로트",
  "힙합",
  "입시·오디션",
].map((name, i) => ({ id: i + 1, name, created_at: kst("2026-09-01T00:00:00") }));
const REGIONS: Row[] = [
  [1, "서울특별시", "강남구"],
  [2, "서울특별시", "마포구"],
  [3, "경기도", "성남시"],
  [4, "경기도", "수원시"],
].map(([rid, sido, sigungu]) => ({
  id: rid,
  sido,
  sigungu,
  created_at: kst("2026-09-01T00:00:00"),
}));

interface WorldOptions {
  /** 내 users 행: 없음(null) · 학생 · 트레이너 등 */
  me?: Row | null;
  /** 나와 수강 관계를 만들지 않는다(S-05) */
  noEnrollment?: boolean;
  /** 숙제·제출·알림을 모두 비운다 */
  noHomework?: boolean;
  /** 다가오는·지난 회차를 비운다 */
  noSessions?: boolean;
  /** 수강권 상태 덮어쓰기: 'A-active' 등 */
  tickets?:
    | "default"
    | "waiting"
    | "allEnded"
    | "endedRemainingOne"
    | "remainingTwo"
    | "waitingRemainingOne";
  /** 목록에 나올 트레이너를 비운다(비노출·정지만 남김) */
  noListedTrainers?: boolean;
  /** 이 트레이너들의 후기를 비운다 */
  noReviewsFor?: string[];
  /** 탈퇴한 트레이너: 프로필이 RLS로 0행(#169 trainer_profiles_select)이라 읽히지 않는다(#180) */
  profileGoneFor?: string[];
  /** 프로필은 읽히지만 display_name이 null인 트레이너(#180) */
  nullNameFor?: string[];
}

function buildWorld(o: WorldOptions = {}): Tables {
  seq = 1000;
  const reviewers = Array.from({ length: 12 }, (_, i) =>
    user(id(500 + i), "student", `후기학생${i + 1}`),
  );
  const users: Row[] = [o.me === undefined ? user(ME, "student", ME_NICKNAME) : o.me, ...reviewers]
    .filter((r): r is Row => r !== null)
    .concat(Object.keys(NAME).map((uid) => user(uid, "trainer", `${NAME[uid]}닉`)));

  const profiles: Row[] = [
    trainerProfile(T.A, {
      bio: BIO_A,
      career: `${CAREER_A}\n실용음악과 졸업`,
      lesson_place: PLACE_A,
      region_id: 3,
      approved_at: kst("2026-10-01T10:00:00"),
    }),
    trainerProfile(T.B, {
      bio: BIO_B,
      career: "뮤지컬 배우 5년",
      lesson_place: "성남시 서현동 스튜디오",
      region_id: 3,
      approved_at: kst("2026-11-10T10:00:00"),
    }),
    trainerProfile(T.C, { bio: "팝 보컬", region_id: 1, approved_at: kst("2026-11-15T10:00:00") }),
    trainerProfile(T.D, { bio: "록 보컬", region_id: 4, approved_at: kst("2026-09-01T10:00:00") }),
    trainerProfile(T.E, { region_id: 2, approved_at: kst("2026-11-20T10:00:00") }),
    trainerProfile(T.U, {
      bio: "링크로만",
      region_id: 3,
      listed: false,
      approved_at: kst("2026-11-21T10:00:00"),
    }),
    trainerProfile(T.S, {
      bio: "정지",
      region_id: 3,
      approval_status: "suspended",
      approved_at: kst("2026-08-01T10:00:00"),
    }),
  ]
    .filter((p) => !o.noListedTrainers || p.user_id === T.U || p.user_id === T.S)
    .filter((p) => !o.profileGoneFor?.includes(p.user_id as string))
    .map((p) => (o.nullNameFor?.includes(p.user_id as string) ? { ...p, display_name: null } : p));

  const genres = [
    genreRow(T.A, 1),
    genreRow(T.A, 2),
    genreRow(T.A, 10),
    genreRow(T.B, 1),
    genreRow(T.B, 7),
    genreRow(T.C, 3),
    genreRow(T.C, 2),
    genreRow(T.D, 4),
    genreRow(T.D, 5),
    genreRow(T.E, 6),
    genreRow(T.U, 1),
    genreRow(T.S, 1),
  ];

  const P = {
    A4: product(T.A, "private", "regular", 4, 240_000),
    A8: product(T.A, "private", "regular", 8, 440_000),
    A1: product(T.A, "private", "single", 1, 65_000),
    AG: product(T.A, "group", "regular", 8, 320_000, { duration_min: 60 }),
    AOFF: product(T.A, "private", "single", 1, 20_000, { active: false }),
    B7: product(T.B, "private", "regular", 7, 200_000),
    C1: product(T.C, "private", "single", 1, 70_000),
    D4: product(T.D, "private", "regular", 4, 200_000),
    U1: product(T.U, "private", "single", 1, 10_000),
    S1: product(T.S, "private", "single", 1, 10_000),
  };
  const products = Object.values(P);

  const reviews: Row[] = [
    review(T.A, id(500), "가장 오래된 후기예요.", kst("2026-10-02T10:00:00")),
    review(T.A, id(501), "호흡 숙제가 짧아서 매일 할 수 있었어요.", kst("2026-11-09T10:00:00")),
    review(
      T.A,
      id(502),
      "시점마다 코멘트를 달아 주셔서 바로 알겠어요.",
      kst("2026-11-18T10:00:00"),
    ),
    review(T.A, ME, "내가 쓴 가린 후기", kst("2026-11-19T10:00:00"), { hidden: true }),
    ...Array.from({ length: 5 }, (_, i) =>
      review(T.B, id(503 + i), `윤가람 후기 ${i + 1}`, kst("2026-11-0" + (i + 1) + "T10:00:00")),
    ),
    review(T.D, id(508), "최도윤 후기", kst("2026-11-01T10:00:00")),
    review(T.E, id(509), "강다온 후기 1", kst("2026-11-01T10:00:00")),
    review(T.E, id(510), "강다온 후기 2", kst("2026-11-02T10:00:00")),
    ...Array.from({ length: 10 }, (_, i) =>
      review(T.U, id(500 + (i % 12)), `비노출 후기 ${i}`, kst("2026-11-01T10:00:00")),
    ),
    ...Array.from({ length: 9 }, (_, i) =>
      review(T.S, id(500 + (i % 12)), `정지 후기 ${i}`, kst("2026-11-01T10:00:00")),
    ),
  ]
    .filter((r) => profiles.some((p) => p.user_id === r.trainer_id))
    .filter((r) => !(o.noReviewsFor ?? []).includes(r.trainer_id as string));
  const newestA = reviews.find((r) => r.body === "시점마다 코멘트를 달아 주셔서 바로 알겠어요.");
  const replies: Row[] = newestA
    ? [
        {
          review_id: newestA.id,
          body: "꾸준히 올려 주셔서 저도 보기 좋아요.",
          created_at: kst("2026-11-18T12:00:00"),
        },
      ]
    : [];

  const profileVideos = o.noListedTrainers ? [] : [video(T.A, "profile"), video(T.A, "profile")];
  const tpv: Row[] = profileVideos.map((v, i) => ({
    id: id(seq++),
    trainer_id: T.A,
    video_id: v.id,
    sort_order: i + 1,
    created_at: kst("2026-10-01T10:00:00"),
  }));

  // 수강 관계·수강권
  const E = { A: id(201), B: id(202), S: id(203) };
  const enrollments: Row[] = o.noEnrollment
    ? []
    : [
        {
          id: E.A,
          student_id: ME,
          trainer_id: T.A,
          source: "marketplace",
          pilot_free: false,
          created_at: kst("2026-10-05T10:00:00"),
        },
        {
          id: E.B,
          student_id: ME,
          trainer_id: T.B,
          source: "trainer_link",
          pilot_free: false,
          created_at: kst("2026-11-10T10:00:00"),
        },
        {
          id: E.S,
          student_id: ME,
          trainer_id: T.S,
          source: "trainer_link",
          pilot_free: false,
          created_at: kst("2026-08-05T10:00:00"),
        },
      ];
  const ticket = (
    tid: string,
    enrollment: string,
    prod: Row,
    status: string,
    remaining: number,
    extra: Partial<Row> = {},
  ): Row => ({
    id: tid,
    enrollment_id: enrollment,
    product_id: prod.id,
    payment_id: null,
    lesson_type: prod.lesson_type,
    ticket_type: prod.ticket_type,
    total_sessions: prod.session_count,
    remaining_sessions: remaining,
    price_paid: prod.price,
    fee_rate: 0.08,
    valid_until: "2027-10-05",
    group_class_id: null,
    status,
    end_reason: status === "ended" ? "used_up" : null,
    created_at: kst("2026-10-05T10:00:00"),
    ...extra,
  });
  const TK = { A: id(211), A_OLD: id(212), B: id(213), S: id(214) };
  const mode = o.tickets ?? "default";
  const tA =
    mode === "allEnded" || mode === "endedRemainingOne"
      ? ticket(
          TK.A,
          E.A,
          P.A8,
          "ended",
          mode === "endedRemainingOne" ? 1 : 0,
          mode === "endedRemainingOne" ? { end_reason: "expired" } : {},
        )
      : mode === "waiting" || mode === "waitingRemainingOne"
        ? ticket(TK.A, E.A, P.A8, "waiting_schedule", mode === "waitingRemainingOne" ? 1 : 8)
        : ticket(TK.A, E.A, P.A8, "active", mode === "remainingTwo" ? 2 : 1);
  const tB =
    mode === "allEnded" || mode === "endedRemainingOne"
      ? ticket(TK.B, E.B, P.B7, "ended", 0)
      : mode === "waiting" || mode === "waitingRemainingOne"
        ? ticket(TK.B, E.B, P.B7, "waiting_schedule", 7)
        : ticket(TK.B, E.B, P.B7, "active", 5);
  const tickets: Row[] = o.noEnrollment
    ? []
    : [
        tA,
        tB,
        ticket(TK.A_OLD, E.A, P.A4, "ended", 0, { created_at: kst("2026-06-01T10:00:00") }),
        ticket(TK.S, E.S, P.S1, "ended", 0),
      ];

  // 회차
  const S = { PAST: id(301), A_NEXT: id(302), B_NEXT: id(303), A_CANCELED: id(304) };
  const session = (
    sid: string,
    trainer: string,
    start: string,
    minutes: number,
    status = "scheduled",
  ): Row => ({
    id: sid,
    trainer_id: trainer,
    group_class_id: null,
    fixed_schedule_id: null,
    kind: "regular",
    mode: "offline",
    starts_at: kst(start),
    ends_at: new RealDate(new RealDate(kst(start)).getTime() + minutes * 60_000).toISOString(),
    status,
    created_at: kst("2026-10-05T10:00:00"),
  });
  const attendee = (sid: string, tid: string, attendance = "none"): Row => ({
    id: id(seq++),
    session_id: sid,
    ticket_id: tid,
    student_id: ME,
    attendance,
    canceled_by: null,
    deducted: attendance === "present",
    session_amount: null,
    checked_at: null,
    created_at: kst("2026-10-05T10:00:00"),
  });
  const withSessions =
    !o.noEnrollment && !o.noSessions && (mode === "default" || mode === "remainingTwo");
  const sessions: Row[] = o.noEnrollment
    ? []
    : [
        session(S.PAST, T.A, "2026-11-16T18:00:00", 50), // 지난 회차(숙제가 붙은 회차)
        ...(withSessions
          ? [
              session(S.A_NEXT, T.A, "2026-11-24T19:00:00", 50),
              session(S.B_NEXT, T.B, "2026-11-26T20:00:00", 60),
              session(S.A_CANCELED, T.A, "2026-11-28T15:00:00", 50, "canceled"),
            ]
          : []),
      ];
  const attendees: Row[] = sessions.map((s) =>
    attendee(
      s.id as string,
      s.trainer_id === T.A ? TK.A : TK.B,
      s.id === S.PAST ? "present" : "none",
    ),
  );

  // 숙제
  const hw = (hid: string, trainer: string, title: string, body: string, due: string): Row => ({
    id: hid,
    session_id: S.PAST,
    trainer_id: trainer,
    description: `${title}\n${body}`,
    due_at: kst(due),
    created_at: kst("2026-11-16T19:00:00"),
  });
  const homeworks: Row[] =
    o.noHomework || o.noEnrollment
      ? []
      : [
          hw(HW.OVER, T.B, HW_TITLE.OVER, HW_BODY.OVER, "2026-11-22T23:59:00"),
          hw(HW.SOON, T.A, HW_TITLE.SOON, HW_BODY.SOON, "2026-11-23T23:59:00"),
          hw(HW.LATER, T.A, HW_TITLE.LATER, HW_BODY.LATER, "2026-11-25T23:59:00"),
          hw(HW.LATER2, T.B, HW_TITLE.LATER2, HW_BODY.LATER2, "2026-11-27T23:59:00"),
          hw(HW.DONE, T.A, HW_TITLE.DONE, HW_BODY.DONE, "2026-11-20T23:59:00"),
          hw(HW.DONE2, T.B, HW_TITLE.DONE2, HW_BODY.DONE2, "2026-11-19T23:59:00"),
        ];
  const targets: Row[] = homeworks.map((h) => ({
    id: id(seq++),
    homework_id: h.id,
    student_id: ME,
    created_at: kst("2026-11-16T19:00:00"),
  }));
  const exSoon = video(T.A, "example");
  const exDone = video(T.A, "example");
  const exDoneHidden = video(T.A, "example", { hidden_in_library: true });
  const homeworkVideos: Row[] = homeworks.length
    ? [
        {
          id: id(seq++),
          homework_id: HW.SOON,
          video_id: exSoon.id,
          created_at: kst("2026-11-16T19:00:00"),
        },
        {
          id: id(seq++),
          homework_id: HW.DONE,
          video_id: exDone.id,
          created_at: kst("2026-11-16T19:00:00"),
        },
        {
          id: id(seq++),
          homework_id: HW.DONE,
          video_id: exDoneHidden.id,
          created_at: kst("2026-11-16T19:00:00"),
        },
      ]
    : [];
  const practice1 = video(ME, "practice", { ticket_id: TK.A, duration_sec: 138 });
  const practice2 = video(ME, "practice", { ticket_id: TK.A, duration_sec: 151 });
  const practice3 = video(ME, "practice", { ticket_id: TK.B, duration_sec: 90 });
  const SUB = { D1: id(401), D2: id(402), D3: id(403) };
  const submissions: Row[] = homeworks.length
    ? [
        {
          id: SUB.D1,
          homework_id: HW.DONE,
          student_id: ME,
          video_id: practice1.id,
          question: null,
          submitted_at: kst("2026-11-18T22:05:00"),
          created_at: kst("2026-11-18T22:05:00"),
        },
        {
          id: SUB.D2,
          homework_id: HW.DONE,
          student_id: ME,
          video_id: practice2.id,
          question: "고음에서 목이 조여요",
          submitted_at: kst("2026-11-19T21:12:00"),
          created_at: kst("2026-11-19T21:12:00"),
        },
        {
          id: SUB.D3,
          homework_id: HW.DONE2,
          student_id: ME,
          video_id: practice3.id,
          question: null,
          submitted_at: kst("2026-11-18T20:00:00"),
          created_at: kst("2026-11-18T20:00:00"),
        },
      ]
    : [];
  const fb = (sub: string, body: string, atSec: number | null): Row => ({
    id: id(seq++),
    submission_id: sub,
    author_id: T.A,
    body,
    at_sec: atSec,
    created_at: kst("2026-11-22T10:00:00"),
  });
  const feedback: Row[] = homeworks.length
    ? [
        fb(SUB.D2, "전체적으로 좋아요", null),
        fb(SUB.D2, "여기서 숨", 12),
        fb(SUB.D2, "여기 음정", 40),
        fb(SUB.D3, "좋아요", null),
      ]
    : [];
  const notifications: Row[] = homeworks.length
    ? [
        {
          id: id(seq++),
          user_id: ME,
          type: "feedback_added",
          payload: { submission_id: SUB.D2 },
          read_at: null,
          created_at: kst("2026-11-23T10:00:00"),
        },
        {
          id: id(seq++),
          user_id: ME,
          type: "feedback_added",
          payload: { submission_id: SUB.D3 },
          read_at: kst("2026-11-22T12:00:00"),
          created_at: kst("2026-11-22T10:00:00"),
        },
      ]
    : [];

  return {
    users,
    trainer_profiles: profiles,
    trainer_genres: genres,
    genres: GENRES,
    regions: REGIONS,
    lesson_products: products,
    reviews,
    review_replies: replies,
    trainer_profile_videos: tpv,
    videos: [...profileVideos, exSoon, exDone, exDoneHidden, practice1, practice2, practice3],
    enrollments,
    tickets,
    payments: [],
    group_classes: [],
    lesson_sessions: sessions,
    session_attendees: attendees,
    homeworks,
    homework_targets: targets,
    homework_videos: homeworkVideos,
    submissions,
    feedback_comments: feedback,
    notifications,
  };
}

// ---------------------------------------------------------------------------
// 테스트 대역 (supabase-js·브라우저·저장소) — 구조는 #56 대역과 같다
// ---------------------------------------------------------------------------

const TEST_SUPABASE_URL = "https://qa63testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa63_test_key";
const EXPO_GO_REDIRECT = "exp://127.0.0.1:8081/--/auth/callback";

function fakeSession() {
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: "qa63-access-token",
    refresh_token: "qa63-refresh-token",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: now + 3600,
    user: {
      id: ME,
      aud: "authenticated",
      role: "authenticated",
      email: "",
      app_metadata: { provider: "kakao", providers: ["kakao"] },
      user_metadata: { name: "카카오실명", email: "qa63-kakao@example.com" },
      identities: [{ id: "6300000063", provider: "kakao", identity_data: {} }],
      created_at: "2026-11-23T00:00:00Z",
    },
  };
}
type FakeSession = ReturnType<typeof fakeSession>;
type AuthListener = (event: string, session: FakeSession | null) => void;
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

/** 어느 쿼리를 붙잡거나 실패시킬지 */
type TableSelector = (table: string) => boolean;

function createDoubles() {
  return {
    tables: buildWorld() as Tables,
    /** 붙잡을 표와 문 */
    hold: null as { match: TableSelector; gate: Deferred } | null,
    /** 실패시킬 표 */
    failing: null as TableSelector | null,
    queries: [] as { table: string; select: string }[],
    writes: [] as { table: string; op: string; payload: unknown }[],
    rpcCalls: [] as unknown[],
    sessionGate: null as Deferred | null,
    secureStore: {} as Record<string, string>,
    asyncStore: {} as Record<string, string>,
    memoryStore: {} as Record<string, string>,
    listeners: new Set<AuthListener>(),
  };
}
type Doubles = ReturnType<typeof createDoubles>;
const DOUBLES_KEY = "__qa63_doubles__";
function mockDoubles(): Doubles {
  const g = globalThis as unknown as Record<string, Doubles | undefined>;
  if (!g[DOUBLES_KEY]) g[DOUBLES_KEY] = createDoubles();
  return g[DOUBLES_KEY] as Doubles;
}
const d = mockDoubles;
function resetDoubles() {
  (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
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
      const gate = async () => {
        if (mockDoubles().sessionGate) await mockDoubles().sessionGate?.promise;
      };
      const read = async (): Promise<FakeSession | null> => {
        const raw = await storage.getItem(storageKey);
        return raw ? (JSON.parse(raw) as FakeSession) : null;
      };
      const emit = (event: string, session: FakeSession | null) => {
        for (const l of [...mockDoubles().listeners]) l(event, session);
      };
      const from = createFrom(() => mockDoubles().tables, {
        before: async (table) => {
          const hold = mockDoubles().hold;
          if (hold && hold.match(table)) await hold.gate.promise;
        },
        fail: (table) => Boolean(mockDoubles().failing?.(table)),
        onQuery: (table, select) => void mockDoubles().queries.push({ table, select }),
        onWrite: (table, op, payload) => void mockDoubles().writes.push({ table, op, payload }),
      });
      return {
        auth: {
          getSession: async () => {
            await gate();
            return { data: { session: await read() }, error: null };
          },
          getUser: async () => {
            await gate();
            const session = await read();
            return { data: { user: session?.user ?? null }, error: null };
          },
          onAuthStateChange: (cb: AuthListener) => {
            mockDoubles().listeners.add(cb);
            void (async () => {
              await gate();
              const session = await read();
              if (mockDoubles().listeners.has(cb)) cb("INITIAL_SESSION", session);
            })();
            return {
              data: {
                subscription: {
                  id: "qa63",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa63testref.supabase.co/auth/v1/authorize?provider=kakao",
            },
            error: null,
          }),
          exchangeCodeForSession: async () => {
            const session = fakeSession();
            await storage.setItem(storageKey, JSON.stringify(session));
            emit("SIGNED_IN", session);
            return { data: { session, user: session.user }, error: null };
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
        rpc: async (...args: unknown[]) => {
          mockDoubles().rpcCalls.push(args);
          return {
            data: null,
            error: { message: "QA 대역: #63은 rpc를 쓰지 않는다", code: "PGRST202" },
          };
        },
      };
    },
  };
}

function mockWebBrowserModule() {
  return {
    openAuthSessionAsync: async (_url: string, redirect?: string | null) => ({
      type: "success",
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa63-auth-code`,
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
// 앱 켜기·화면 읽기 (#56과 같은 방법)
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

async function startApp() {
  await stopApp();
  jest.resetModules();
  for (const [name, mod] of sharedLibs) jest.doMock(name, () => mod);
  await routerTesting.renderRouter("./app", { initialUrl: "/" });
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
/**
 * 시간을 흘려보낸다. renderRouter가 jest 가짜 타이머를 켜고 시계를 렌더 시각(NOW)에 맞춘다
 * (expo-router/testing-library). 그래서 타이머·Date는 이 함수나 waitFor가 흘려보낼 때만 간다.
 */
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
/**
 * 눈에 보이는 요소만 본다: 스택 아래로 가려진 화면(aria-hidden)과 display none은 뺀다.
 * 상세 화면을 탭 위 스택으로 열면 아래 탭 화면은 트리에 남지만 보이지 않는다.
 */
function hidden(app: App, n: Node): boolean {
  const p = n.props;
  // 스택에 가려진 화면(react-native-screens의 aria-hidden). 배지처럼 눈에는 보이고 스크린 리더에서만
  // 숨긴 요소(accessibilityElementsHidden 등)는 보이는 글자로 센다.
  if (p["aria-hidden"] === true) return true;
  const style = (app.rn.StyleSheet.flatten(p.style as never) ?? {}) as Record<string, unknown>;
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
function textOf(node: Node | string): string {
  if (typeof node === "string") return node;
  return node.children.map(textOf).join("");
}
/** 글자들이 화면(트리 순서)에서 이 순서로 나온다 */
function expectOrder(app: App, texts: string[]) {
  const text = allText(app);
  const idx = texts.map((t) => text.indexOf(t));
  idx.forEach((i, k) => {
    if (i < 0) throw new Error(`"${texts[k]}"가 화면에 없다`);
  });
  for (let k = 1; k < idx.length; k++) {
    if ((idx[k] as number) <= (idx[k - 1] as number)) {
      throw new Error(`"${texts[k - 1]}" 다음에 "${texts[k]}"가 와야 한다`);
    }
  }
}
/** 두 머리글 사이의 글자 */
function between(app: App, start: string, end: string | null): string {
  const text = allText(app);
  const s = text.indexOf(start);
  if (s < 0) throw new Error(`"${start}"가 화면에 없다`);
  const e = end ? text.indexOf(end, s + start.length) : -1;
  return text.slice(s + start.length, e >= 0 ? e : undefined);
}
const LOADING_LABEL = "불러오는 중";
function loadingShown(app: App): boolean {
  return app.screen.queryAllByLabelText(LOADING_LABEL).length > 0;
}
function videoCards(app: App): Node[] {
  return allNodes(app).filter(
    (n) =>
      n.props.accessibilityRole === "button" &&
      typeof n.props.accessibilityLabel === "string" &&
      /영상/.test(n.props.accessibilityLabel as string) &&
      typeof n.type === "string",
  );
}
/** 열린 시트 안의 글자를 누른다: 시트의 '적용'(또는 기준 글자)에서 위로 올라가며 그 글자가 든 가장 가까운 묶음을 찾는다 */
async function pressInSheet(app: App, target: string | RegExp, anchor: string | RegExp = "적용") {
  const anchors = app.screen.getAllByText(anchor) as unknown as Node[];
  const start = anchors[anchors.length - 1] as Node;
  const matches = (n: Node | string) =>
    typeof n !== "string" &&
    n.children.some((c) => typeof c === "string") &&
    (typeof target === "string" ? textOf(n) === target : target.test(textOf(n)));
  for (let node: Node | null = start; node; node = node.parent) {
    const found: Node[] = [];
    const walk = (n: Node | string) => {
      if (typeof n === "string") return;
      if (matches(n)) found.push(n);
      n.children.forEach(walk);
    };
    walk(node);
    if (found.length > 0) {
      await press(app, found[0]);
      return;
    }
  }
  throw new Error(`시트에서 "${String(target)}"를 찾지 못했다`);
}
function tab(app: App, label: string) {
  return app.screen.getByRole("tab", { name: label });
}
function tabSelected(app: App, label: string): boolean {
  const node = tab(app, label) as unknown as Node;
  return Boolean((node.props.accessibilityState as { selected?: boolean } | undefined)?.selected);
}

// "준비 중" 안내
// react-native의 Alert·ScrollView 등은 게터가 모듈 레지스트리에서 읽는다. jest.resetModules()(앱 재시작) 뒤에는
// 새 인스턴스라서 스파이는 앱을 켠 뒤에 건다(startApp 안).
let alertSpies: jest.SpyInstance[] = [];
function preparingCount(app: App): number {
  const fromAlert = alertSpies
    .flatMap((spy) => spy.mock.calls)
    .filter((c) =>
      c.slice(0, 2).some((v: unknown) => typeof v === "string" && v.includes("준비 중")),
    ).length;
  const fromScreen = app.screen.queryAllByText(/준비 중이에요/).length;
  return fromAlert + fromScreen;
}
async function expectPreparing(app: App, node: unknown, stillVisible: string | RegExp) {
  const before = preparingCount(app);
  const writes = d().writes.length;
  await press(app, node);
  await app.lib.waitFor(() => expect(preparingCount(app)).toBeGreaterThan(before));
  // 화면이 바뀌지 않는다
  expect(app.screen.queryAllByText(stillVisible).length).toBeGreaterThan(0);
  // 데이터를 쓰지 않는다
  expect(d().writes.slice(writes)).toEqual([]);
  // 다음 확인을 위해 화면 안내를 닫을 필요는 없다(Alert 대역은 아무것도 그리지 않는다)
}

/** app/ 아래 동적 라우트 파일로 주소를 만든다 */
function routeFor(keyword: RegExp, idValue: string): string {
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
    .filter((p) => keyword.test(p) && (p.match(/\[[^\]]+\]/g) ?? []).length === 1)
    .filter((p) => /\[[^\]]+\](\/index)?\.tsx?$/.test(p));
  if (candidates.length !== 1) {
    throw new Error(
      `${keyword} 동적 라우트 파일이 정확히 1개여야 한다: ${candidates.join(", ") || "없음"}`,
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
async function openRoute(app: App, url: string) {
  await app.lib.act(async () => {
    app.lib.testRouter.push(url as never);
  });
  await flush(app);
}

// 화면 문구(화면 캔버스 아트보드)
const KAKAO_LABEL = "카카오로 시작하기";
// #79 C6: "가입 이어서 하기" 자리 표시는 없어지고 users 행이 없으면 C-04(역할 선택)로 간다. C-04의 "트레이너로 가입 신청"으로 본다(#79 QA가 고침)
const SIGNUP_PENDING = "트레이너로 가입 신청";
const RETRY = "다시 시도";
const TABS = ["홈", "찾기", "레슨", "채팅", "내 정보"];
const S04 = {
  upcoming: "다가오는 레슨",
  todo: "해야 할 숙제",
  feedback: "새로 온 피드백",
  error: "홈을 불러오지 못했어요",
  sectionError: "이 부분을 불러오지 못했어요",
  waitingLead: "수강을 시작했어요.",
  waitingCard: "트레이너가 일정을 입력하면 알려 드려요",
  waitingTodo: "지금 해야 할 숙제가 없어요. 레슨이 끝나면 트레이너가 숙제를 올려요.",
  noFeedback: "아직 새 피드백이 없어요.",
  endedLead: "지금 듣고 있는 수강권이 없어요.",
  // #180(T3·P1 A): 파일럿에는 결제 문구가 없다. 문구 전체는 180-app.test.tsx 완료 조건 8이 본다
  endedCard: /수강권이 끝났어요/,
  endedTodo: "지금 해야 할 숙제가 없어요.",
  viewTickets: "수강권 보기",
  findOther: /다른 트레이너 찾기/,
};
const S05 = {
  lead: "아직 수강 중인 트레이너가 없어요.",
  find: "트레이너 찾기",
  linkPlaceholder: "링크를 붙여 넣어 주세요",
  openLink: "링크 열기",
  error: "홈을 불러오지 못했어요",
};
const S20 = {
  title: "트레이너 찾기",
  count: (n: number) => `트레이너 ${n}명`,
  reset: "초기화",
  apply: "적용",
  emptyFilter: "조건에 맞는 트레이너가 없어요",
  resetFilter: "필터 초기화",
  empty: "아직 등록된 트레이너가 없어요",
  error: "트레이너 목록을 불러오지 못했어요",
};
const S01 = {
  products: "레슨 상품",
  oneOnOne: "1:1 레슨",
  group: "그룹 레슨",
  ask: "문의하기",
  choose: "상품 고르기",
  noVideo: "아직 올린 영상이 없어요.",
  noProduct: "아직 등록된 레슨 상품이 없어요. 궁금한 점은 문의해 주세요.",
  noReview: "아직 후기가 없어요.",
  error: "프로필을 불러오지 못했어요",
  unavailable: "지금은 볼 수 없는 프로필이에요",
};
const S13 = {
  empty: "아직 받은 숙제가 없어요",
  error: "숙제를 불러오지 못했어요",
  pending: "미제출",
  done: "제출됨",
};
const S14 = {
  submit: "제출하기",
  noSubmission: "아직 제출한 영상이 없어요",
  forbidden: "이 숙제를 볼 수 없어요",
  error: "숙제를 불러오지 못했어요",
};

/** 로그인 흐름으로 들어간다(#56 카카오 로그인) */
async function login(world: WorldOptions = {}) {
  d().tables = buildWorld(world);
  const app = await startApp();
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
  return app;
}
/** 학생으로 로그인해 S-04가 다 그려질 때까지 */
async function loginToHome(world: WorldOptions = {}) {
  const app = await login(world);
  await app.screen.findByText(new RegExp(ME_NICKNAME), {}, { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  return app;
}
const isLanding = (t: string) => t === "users" || t === "enrollments";

async function goToFind(app: App) {
  await press(app, tab(app, "찾기"));
  return app.screen.findByText(/^트레이너 \d+명$/, {}, { timeout: 3000 });
}

// ---------------------------------------------------------------------------

jest.setTimeout(30_000);

beforeEach(() => {
  resetDoubles();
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
// 로그인 분기 C1~C4 (AUTH-02, screens 1장)
// ===========================================================================

describe("#63 로그인 분기 — AUTH-02 (screens 1장, 결정 후보 1)", () => {
  it("C1 AUTH-02 로그인했고 users 행이 없으면 C-04 역할 선택(#79)", async () => {
    const app = await login({ me: null });
    expect(await app.screen.findByText(SIGNUP_PENDING, { exact: false })).toBeOnTheScreen();
    expect(app.screen.queryByRole("tab", { name: "찾기" })).toBeNull();
  });

  it("C2 AUTH-02 학생이고 수강 관계가 있으면 하단 탭(홈·찾기·레슨·채팅·내 정보)과 S-04", async () => {
    const app = await loginToHome();
    expect(app.screen.getByText(S04.upcoming)).toBeOnTheScreen();
    for (const label of TABS) expect(tab(app, label)).toBeOnTheScreen();
    expect(tabSelected(app, "홈")).toBe(true);
    expect(app.screen.queryByText(S05.lead)).toBeNull();
    expect(app.screen.queryByText(SIGNUP_PENDING, { exact: false })).toBeNull();
  });

  it("C2 AUTH-02 학생이고 수강 관계가 없으면 S-05", async () => {
    const app = await login({ noEnrollment: true });
    expect(await app.screen.findByText(S05.lead)).toBeOnTheScreen();
    expect(app.screen.queryByText(S04.upcoming)).toBeNull();
    for (const label of TABS) expect(tab(app, label)).toBeOnTheScreen();
  });

  // #84부터 채팅 탭은 S-17 채팅 목록을 연다(84-app.test.tsx 완료 조건 20).
  // #134부터 내 정보 탭은 "준비 중" 안내 대신 S-19(최소)를 연다(134-app.test.tsx 완료 조건 1).
  // 옛 조건 "내 정보 탭은 '준비 중' 안내만"은 #134로 뒤집혔다. 여기서는 탭이 S-19로 이어지는지만 본다.
  it("C2 AUTH-07(#134) 내 정보 탭은 '준비 중' 안내 없이 S-19(닉네임·'학생')를 연다", async () => {
    const app = await loginToHome();
    const before = preparingCount(app);
    const writes = d().writes.length;
    await press(app, tab(app, "내 정보"));
    await app.lib.waitFor(() => expect(tabSelected(app, "내 정보")).toBe(true));
    expect(await app.screen.findByText(ME_NICKNAME)).toBeOnTheScreen();
    expect(app.screen.getAllByText("학생").length).toBeGreaterThan(0);
    expect(preparingCount(app)).toBe(before);
    expect(d().writes.slice(writes)).toEqual([]);
  });

  it("결정 후보 1 AUTH-02 트레이너 계정은 '준비 중' 자리 표시와 [로그아웃], 학생 탭은 없다", async () => {
    const app = await login({ me: user(ME, "trainer", "트레이너나") });
    expect(await app.screen.findByRole("button", { name: "로그아웃" })).toBeOnTheScreen();
    expect(app.screen.getAllByText(/준비 중/).length).toBeGreaterThan(0);
    expect(app.screen.queryByRole("tab", { name: "찾기" })).toBeNull();
    expect(app.screen.queryByText(SIGNUP_PENDING, { exact: false })).toBeNull();
  });

  it("결정 후보 1 AUTH-02 탈퇴(withdrawn) 학생 계정도 '준비 중' 자리 표시", async () => {
    const app = await login({ me: user(ME, "student", ME_NICKNAME, { status: "withdrawn" }) });
    expect(await app.screen.findByRole("button", { name: "로그아웃" })).toBeOnTheScreen();
    expect(app.screen.queryByRole("tab", { name: "찾기" })).toBeNull();
    expect(app.screen.queryByText(SIGNUP_PENDING, { exact: false })).toBeNull();
  });

  it("C3 AUTH-02 users 조회가 실패하면 '가입 이어서 하기'로 가지 않고 오류 + [다시 시도], 다시 시도하면 S-04", async () => {
    d().failing = (t) => t === "users";
    const app = await login();
    expect(await app.screen.findByRole("button", { name: RETRY })).toBeOnTheScreen();
    expect(app.screen.queryByText(SIGNUP_PENDING, { exact: false })).toBeNull();
    expect(app.screen.queryByText(S05.lead)).toBeNull();
    // 오류 코드·영문 메시지는 보이지 않는다(design 5장)
    expect(allText(app)).not.toContain("Network request failed");
    d().failing = null;
    await press(app, app.screen.getByRole("button", { name: RETRY }));
    expect(await app.screen.findByText(S04.upcoming)).toBeOnTheScreen();
  });

  it("C4 AUTH-02 앱을 다시 켜면(저장된 세션) 분기가 끝날 때까지 C-02·가입 이어서 하기가 보이지 않고 S-04로 간다", async () => {
    const first = await loginToHome();
    expect(first.screen.getByText(S04.upcoming)).toBeOnTheScreen();
    await stopApp();

    const gate = deferred();
    d().hold = { match: (t) => t === "users", gate };
    const app = await startApp();
    let sawWrong = false;
    const check = () => {
      if (
        app.screen.queryByText(KAKAO_LABEL) ||
        app.screen.queryByText(SIGNUP_PENDING, { exact: false })
      )
        sawWrong = true;
    };
    for (let i = 0; i < 5; i++) {
      await flush(app);
      check();
    }
    expect(app.screen.queryByText(S04.upcoming)).toBeNull();
    await app.lib.act(async () => gate.resolve());
    await app.lib.waitFor(() => {
      check();
      expect(app.screen.getByText(S04.upcoming)).toBeOnTheScreen();
    });
    expect(sawWrong).toBe(false);
  });
});

// ===========================================================================
// S-20 트레이너 찾기 C5~C9 (MKT-01~05, MKT-07, MKT-08)
// ===========================================================================

describe("#63 S-20 트레이너 찾기 — MKT-01, MKT-02, MKT-03, MKT-04, MKT-05, MKT-07, MKT-08", () => {
  it("C5 MKT-01 MKT-07 목록 트레이너만 보인다(listed = false·정지 트레이너는 안 보임), 기본 정렬은 후기 많은 순", async () => {
    const app = await loginToHome();
    await goToFind(app);
    expect(app.screen.getByText(S20.count(5))).toBeOnTheScreen();
    expect(app.screen.queryByText("비노출트레이너")).toBeNull();
    expect(app.screen.queryByText("정지트레이너")).toBeNull();
    expectOrder(app, LISTED_DEFAULT_ORDER);
    expect(app.screen.getAllByText(/후기 많은 순/).length).toBeGreaterThan(0);
  });

  it("C5 MKT-03 항목마다 이름·지역·장르·가장 싼 1회당 가격(원 미만 버림)·후기 수(가린 후기 제외), 상품 없으면 가격 줄 없음", async () => {
    const app = await loginToHome();
    await goToFind(app);
    const text = allText(app);
    // 한소리: 그룹 정기 8회 320,000 → 1회 40,000이 가장 쌈(판매 중지 20,000 제외), 후기 3(가린 1 제외)
    const a = between(app, "한소리", "강다온");
    expect(a).toMatch(/성남시/);
    expect(a).toMatch(/발라드/);
    expect(a).toMatch(/R&B/);
    expect(a).toMatch(/1회 40,000원부터/);
    expect(a).toMatch(/후기 3개/);
    // 윤가람: 200,000 ÷ 7 = 28,571.4… → 28,571원 (결정 후보 6)
    const b = between(app, "윤가람", "한소리");
    expect(b).toMatch(/1회 28,571원부터/);
    expect(b).toMatch(/후기 5개/);
    expect(b).toMatch(/뮤지컬/);
    // 강다온: 상품 없음 → 가격 줄 없음, 후기 2
    const e = between(app, "강다온", "최도윤");
    expect(e).not.toMatch(/원부터/);
    expect(e).toMatch(/후기 2개/);
    expect(e).toMatch(/마포구/);
    expect(text).toMatch(/후기 0개/);
    expect(text).not.toMatch(/20,000원부터/);
  });

  it("C6 MKT-04 정렬을 바꾸면 바로 바뀐다: 가격 낮은 순(값 없음 맨 뒤), 최근 가입순(approved_at)", async () => {
    const app = await loginToHome();
    await goToFind(app);
    await press(app, app.screen.getAllByText(/후기 많은 순/)[0]);
    await pressInSheet(app, "가격 낮은 순", "최근 가입순");
    await app.lib.waitFor(() =>
      expectOrder(app, ["윤가람", "한소리", "최도윤", "서하람", "강다온"]),
    );
    await press(app, app.screen.getAllByText(/가격 낮은 순/)[0]);
    await pressInSheet(app, "최근 가입순", "후기 많은 순");
    // approved_at: 강다온 11-20, 서하람 11-15, 윤가람 11-10, 한소리 10-01, 최도윤 09-01
    await app.lib.waitFor(() =>
      expectOrder(app, ["강다온", "서하람", "윤가람", "한소리", "최도윤"]),
    );
  });

  it("C6 MKT-02 지역(시·군·구 하나) 필터를 [적용]하면 목록·결과 수가 바뀌고 '초기화'가 보인다", async () => {
    const app = await loginToHome();
    await goToFind(app);
    expect(app.screen.queryByText(S20.reset)).toBeNull();
    await press(app, app.screen.getByText(/^지역/));
    await pressInSheet(app, /^경기(도)?$/);
    await pressInSheet(app, "성남시");
    await pressInSheet(app, S20.apply);
    expect(await app.screen.findByText(S20.count(2))).toBeOnTheScreen();
    expect(app.screen.getByText(S20.reset)).toBeOnTheScreen();
    expect(app.screen.queryByText("서하람")).toBeNull();
    expect(app.screen.queryByText("비노출트레이너")).toBeNull();
    expectOrder(app, ["윤가람", "한소리"]);
    // 초기화
    await press(app, app.screen.getByText(S20.reset));
    expect(await app.screen.findByText(S20.count(5))).toBeOnTheScreen();
  });

  it("C6 MKT-02 장르는 여러 개를 고르면 하나라도 맞으면(OR), 지역·장르를 함께 걸면 둘 다 맞아야 한다", async () => {
    const app = await loginToHome();
    await goToFind(app);
    await press(app, app.screen.getByText(/^장르/));
    await pressInSheet(app, "팝");
    await pressInSheet(app, "록");
    await pressInSheet(app, S20.apply);
    expect(await app.screen.findByText(S20.count(2))).toBeOnTheScreen();
    expectOrder(app, ["최도윤", "서하람"]); // 후기 1 > 0
    // 지역 성남 + 장르 R&B → 한소리만
    await press(app, app.screen.getByText(S20.reset));
    await app.screen.findByText(S20.count(5));
    await press(app, app.screen.getByText(/^지역/));
    await pressInSheet(app, /^경기(도)?$/);
    await pressInSheet(app, "성남시");
    await pressInSheet(app, S20.apply);
    await app.screen.findByText(S20.count(2));
    await press(app, app.screen.getByText(/^장르/));
    await pressInSheet(app, "R&B");
    await pressInSheet(app, S20.apply);
    expect(await app.screen.findByText(S20.count(1))).toBeOnTheScreen();
    expect(app.screen.getByText("한소리")).toBeOnTheScreen();
  });

  it("C6 MKT-02 가격대 필터는 정확한 1회당 가격으로 거른다(28,571.4…원은 3만 원 미만, 50,000원은 5만~7만 원, 70,000원은 7만 원 이상)", async () => {
    const app = await loginToHome();
    await goToFind(app);
    const pick = async (label: string) => {
      await press(app, app.screen.getByText(/^가격대/));
      await pressInSheet(app, label);
      await pressInSheet(app, S20.apply);
    };
    await pick("3만 원 미만");
    expect(await app.screen.findByText(S20.count(1))).toBeOnTheScreen();
    expect(app.screen.getByText("윤가람")).toBeOnTheScreen();
    await pick("5만~7만 원");
    expect(await app.screen.findByText(S20.count(1))).toBeOnTheScreen();
    expect(app.screen.getByText("최도윤")).toBeOnTheScreen();
    await pick("7만 원 이상");
    expect(await app.screen.findByText(S20.count(1))).toBeOnTheScreen();
    expect(app.screen.getByText("서하람")).toBeOnTheScreen();
    await pick("3만~5만 원");
    expect(await app.screen.findByText(S20.count(1))).toBeOnTheScreen();
    expect(app.screen.getByText("한소리")).toBeOnTheScreen();
  });

  it("C7 MKT-01 조건에 맞는 트레이너가 없으면 빈 화면 + [필터 초기화], 누르면 전체 목록", async () => {
    const app = await loginToHome();
    await goToFind(app);
    await press(app, app.screen.getByText(/^장르/));
    await pressInSheet(app, "트로트");
    await pressInSheet(app, S20.apply);
    expect(await app.screen.findByText(S20.emptyFilter)).toBeOnTheScreen();
    await press(app, app.screen.getByText(S20.resetFilter));
    expect(await app.screen.findByText(S20.count(5))).toBeOnTheScreen();
  });

  it("C7 MKT-01 등록된(목록) 트레이너가 없으면 '아직 등록된 트레이너가 없어요'", async () => {
    const app = await loginToHome({ noListedTrainers: true });
    await press(app, tab(app, "찾기"));
    expect(await app.screen.findByText(S20.empty)).toBeOnTheScreen();
    expect(app.screen.queryByText("비노출트레이너")).toBeNull();
  });

  it("C8 로딩: 300ms 안에 끝나면 스켈레톤이 보이지 않는다 (design 5장)", async () => {
    const app = await loginToHome();
    const gate = deferred();
    d().hold = { match: (t) => !isLanding(t), gate };
    await press(app, tab(app, "찾기"));
    let seen = false;
    for (let i = 0; i < 4; i++) {
      await sleep(app, 50);
      if (loadingShown(app)) seen = true;
    }
    await app.lib.act(async () => gate.resolve());
    await app.screen.findByText(S20.count(5));
    expect(seen).toBe(false);
  });

  it("C8 로딩: 300ms보다 길면 스켈레톤('불러오는 중'), 끝나면 목록", async () => {
    const app = await loginToHome();
    const gate = deferred();
    d().hold = { match: (t) => !isLanding(t), gate };
    await press(app, tab(app, "찾기"));
    await sleep(app, 500);
    expect(loadingShown(app)).toBe(true);
    await app.lib.act(async () => gate.resolve());
    expect(await app.screen.findByText(S20.count(5))).toBeOnTheScreen();
    expect(loadingShown(app)).toBe(false);
  });

  it("C8 오류: StateView + [다시 시도], 다시 시도하면 목록", async () => {
    const app = await loginToHome();
    d().failing = (t) => !isLanding(t);
    await press(app, tab(app, "찾기"));
    expect(await app.screen.findByText(S20.error)).toBeOnTheScreen();
    expect(allText(app)).not.toContain("Network request failed");
    d().failing = null;
    await press(app, app.screen.getByRole("button", { name: RETRY }));
    expect(await app.screen.findByText(S20.count(5))).toBeOnTheScreen();
  });

  it("C9 MKT-05 항목을 누르면 그 트레이너의 S-01", async () => {
    const app = await loginToHome();
    await goToFind(app);
    await press(app, app.screen.getByText("윤가람"));
    expect(await app.screen.findByText(BIO_B)).toBeOnTheScreen();
    expect(app.screen.queryByText(BIO_A)).toBeNull();
  });
});

// ===========================================================================
// S-01 트레이너 프로필 C10~C12
// ===========================================================================

async function openProfileA() {
  const app = await loginToHome();
  await goToFind(app);
  await press(app, app.screen.getByText("한소리"));
  await app.screen.findByText(BIO_A);
  return app;
}

describe("#63 S-01 트레이너 프로필 — TRN-01, TRN-03, TRN-05, TRN-06, TRN-07, TRN-08, TRN-09, REV-03, MKT-05, MKT-08", () => {
  it("C10 TRN-01 TRN-08 사진·이름·지역·장르·후기 수(가린 후기 제외), 소개글·경력·레슨 장소", async () => {
    const app = await openProfileA();
    const text = allText(app);
    expect(text).toContain("한소리");
    expect(text).toMatch(/성남시/);
    expect(text).toMatch(/발라드/);
    expect(text).toMatch(/입시·오디션/);
    expect(text).toMatch(/후기 3개/);
    expect(text).toContain(CAREER_A);
    expect(text).toContain(PLACE_A);
  });

  it("C10 디자인 답(2026-11-30): S-01에는 하단 탭바가 없고, 뒤로 가기로 찾기 탭(S-20)에 돌아간다", async () => {
    const app = await openProfileA();
    expect(app.screen.queryAllByRole("tab")).toHaveLength(0);
    await app.lib.act(async () => app.lib.testRouter.back());
    await flush(app);
    expect(await app.screen.findByText(S20.count(5))).toBeOnTheScreen();
    expect(tabSelected(app, "찾기")).toBe(true);
  });

  it("C10 TRN-07 영상 자리는 프로필 영상 수만큼(2개), 재생·썸네일 없음", async () => {
    const app = await openProfileA();
    expect(videoCards(app)).toHaveLength(2);
    expect(
      allNodes(app).some(
        (n) => n.type === "Image" && JSON.stringify(n.props.source ?? "").includes("qa63-dummy"),
      ),
    ).toBe(false);
  });

  it("C10 TRN-03 TRN-05 TRN-06 레슨 상품: 1:1 / 그룹 전환, 정기권 회차별 가격·회당 가격, 일회권 가격, 레슨 길이, 유효기간 1년. 판매 중지 상품은 안 보인다", async () => {
    const app = await openProfileA();
    let text = allText(app);
    expect(text).toContain(S01.oneOnOne);
    expect(text).toContain(S01.group);
    expect(text).toMatch(/정기권 4회/);
    expect(text).toMatch(/회당 60,000원/);
    expect(text).toContain("240,000원");
    expect(text).toMatch(/정기권 8회/);
    expect(text).toContain("440,000원");
    expect(text).toMatch(/일회권/);
    expect(text).toContain("65,000원");
    expect(text).toMatch(/50분/);
    expect(text).toMatch(/유효기간[^\n]*1년/);
    expect(text).not.toContain("20,000원");
    await press(app, app.screen.getByText(S01.group));
    await app.lib.waitFor(() => expect(allText(app)).toContain("320,000원"));
    text = allText(app);
    expect(text).toMatch(/회당 40,000원/);
    expect(text).toMatch(/60분/);
    expect(text).not.toContain("240,000원");
  });

  it("C10 TRN-09 REV-03 최신 후기 2개(작성자 닉네임·작성일·답글), 오래된 후기·가린 후기는 안 보인다", async () => {
    const app = await openProfileA();
    const text = allText(app);
    expectOrder(app, [
      "시점마다 코멘트를 달아 주셔서 바로 알겠어요.",
      "호흡 숙제가 짧아서 매일 할 수 있었어요.",
    ]);
    expect(text).toContain("후기학생3");
    expect(text).toContain("후기학생2");
    expect(text).toContain("2026.11.18");
    expect(text).toContain("꾸준히 올려 주셔서 저도 보기 좋아요.");
    expect(text).not.toContain("가장 오래된 후기예요.");
    expect(text).not.toContain("내가 쓴 가린 후기");
    expect(text).toMatch(/3개 모두 보기/);
  });

  it("C11 MKT-05 상품 줄·영상 카드·[문의하기]·'후기 n개 모두 보기'는 '준비 중' 안내만, 화면이 바뀌지 않는다", async () => {
    const app = await openProfileA();
    await expectPreparing(app, app.screen.getAllByText(/정기권 4회/)[0], BIO_A);
    await expectPreparing(app, videoCards(app)[0], BIO_A);
    await expectPreparing(app, app.screen.getByText(S01.ask), BIO_A);
    await expectPreparing(app, app.screen.getByText(/3개 모두 보기/), BIO_A);
  });

  it("C11 [상품 고르기]는 레슨 상품 섹션으로 스크롤만 한다('준비 중' 안내 없음, 화면 그대로)", async () => {
    const app = await openProfileA();
    const proto = (name: string) =>
      (sharedRN as unknown as Record<string, { prototype?: Record<string, unknown> }>)[name]
        ?.prototype;
    const spies: jest.SpyInstance[] = [];
    for (const [name, methods] of [
      ["ScrollView", ["scrollTo", "scrollToEnd"]],
      ["FlatList", ["scrollToOffset", "scrollToIndex", "scrollToItem", "scrollToEnd"]],
      ["SectionList", ["scrollToLocation"]],
    ] as const) {
      const p = proto(name);
      for (const m of methods) {
        if (p && typeof p[m] === "function") spies.push(jest.spyOn(p as never, m as never));
      }
    }
    const before = preparingCount(app);
    await press(app, app.screen.getByText(S01.choose));
    expect(preparingCount(app)).toBe(before);
    expect(app.screen.getByText(BIO_A)).toBeOnTheScreen();
    expect(spies.some((s) => s.mock.calls.length > 0)).toBe(true);
    expect(d().writes).toEqual([]);
  });

  it("C12 빈 프로필: 소개·영상·상품·후기가 없는 프로필의 각 섹션 빈 모양", async () => {
    // 강다온: 소개·경력·장소·영상·상품 없음. 이 테스트에서만 후기도 비운다(#63 판정 전 QA 수정: 처음 쓴 테스트는 후기 2개인 채로 빈 후기를 기대했다)
    const app = await loginToHome({ noReviewsFor: [T.E] });
    await goToFind(app);
    await press(app, app.screen.getByText("강다온"));
    expect(await app.screen.findByText(S01.noVideo)).toBeOnTheScreen();
    expect(app.screen.getByText(S01.noProduct)).toBeOnTheScreen();
    expect(app.screen.getByText(S01.noReview)).toBeOnTheScreen();
    expect(allText(app)).toMatch(/후기 0개/);
    expect(videoCards(app)).toHaveLength(0);
  });

  it("C12 후기 0개 프로필은 '아직 후기가 없어요.'", async () => {
    const app = await loginToHome();
    await goToFind(app);
    await press(app, app.screen.getByText("서하람"));
    expect(await app.screen.findByText(S01.noReview)).toBeOnTheScreen();
    expect(allText(app)).toMatch(/후기 0개/);
  });

  it("C12 ADM-02 볼 수 없음: 없는(또는 RLS로 안 보이는 정지) 트레이너 id로 열면 '지금은 볼 수 없는 프로필이에요'", async () => {
    const app = await loginToHome();
    await openRoute(app, routeFor(/(^|\/)trainer\/\[/, MISSING));
    expect(await app.screen.findByText(S01.unavailable)).toBeOnTheScreen();
  });

  it("C12 오류: '프로필을 불러오지 못했어요' + [다시 시도], 다시 시도하면 프로필", async () => {
    const app = await loginToHome();
    d().failing = (t) => !isLanding(t);
    await openRoute(app, routeFor(/(^|\/)trainer\/\[/, T.A));
    expect(await app.screen.findByText(S01.error)).toBeOnTheScreen();
    d().failing = null;
    await press(app, app.screen.getByRole("button", { name: RETRY }));
    expect(await app.screen.findByText(BIO_A)).toBeOnTheScreen();
  });

  it("C12 로딩: 300ms 넘게 걸리면 스켈레톤('불러오는 중')", async () => {
    const app = await loginToHome();
    const gate = deferred();
    d().hold = { match: (t) => !isLanding(t), gate };
    await openRoute(app, routeFor(/(^|\/)trainer\/\[/, T.A));
    await sleep(app, 500);
    expect(loadingShown(app)).toBe(true);
    await app.lib.act(async () => gate.resolve());
    expect(await app.screen.findByText(BIO_A)).toBeOnTheScreen();
  });
});

// ===========================================================================
// S-04 홈 / S-05 첫 홈 C13~C17
// ===========================================================================

describe("#63 S-04 홈 — SCH-09, HW-11, PAY-07, NOTI-02", () => {
  it("C13 SCH-09 다가오는 레슨: scheduled이고 시작 전인 자기 회차만, 가까운 순, 시각은 KST", async () => {
    const app = await loginToHome();
    const upcoming = between(app, S04.upcoming, S04.todo);
    expect(upcoming).toMatch(/11월 24일 \(화\)/);
    expect(upcoming).toMatch(/오후 7:00/);
    expect(upcoming).toMatch(/11월 26일 \(목\)/);
    expect(upcoming.indexOf("11월 24일")).toBeLessThan(upcoming.indexOf("11월 26일"));
    expect(upcoming).not.toMatch(/11월 28일/); // 취소된 회차
    expect(upcoming).not.toMatch(/11월 16일/); // 지난 회차
  });

  it("C13 HW-11 해야 할 숙제: 미제출만, 마감 지남 → 마감 임박 → 마감 가까운 순, 배지, 모든 트레이너 것", async () => {
    const app = await loginToHome();
    const todo = between(app, S04.todo, S04.feedback);
    const order = [HW_TITLE.OVER, HW_TITLE.SOON, HW_TITLE.LATER];
    order.forEach((t) => expect(todo).toContain(t));
    expect(todo.indexOf(HW_TITLE.OVER)).toBeLessThan(todo.indexOf(HW_TITLE.SOON));
    expect(todo.indexOf(HW_TITLE.SOON)).toBeLessThan(todo.indexOf(HW_TITLE.LATER));
    expect(todo).toContain("마감 지남");
    expect(todo).toContain("마감 임박");
    expect(todo).toContain("윤가람");
    expect(todo).toContain("한소리");
    expect(todo).not.toContain(HW_TITLE.DONE);
    expect(todo).not.toContain(HW_TITLE.DONE2);
  });

  it("C13 NOTI-02 새로 온 피드백: 읽지 않은 feedback_added 알림이 있는 제출만", async () => {
    const app = await loginToHome();
    const feedback = between(app, S04.feedback, null);
    expect(feedback).toContain(HW_TITLE.DONE);
    expect(feedback).toMatch(/피드백 3개/);
    expect(allText(app)).not.toContain(HW_TITLE.DONE2);
  });

  it("C14 PAY-07 끝나지 않은 수강권 중 remaining_sessions = 1이 있으면 재결제 배너", async () => {
    const app = await loginToHome();
    expect(allText(app)).toMatch(/1회 남았어요/);
  });

  it.each([
    ["남은 횟수 2", "remainingTwo"],
    ["1회 남았지만 끝난(ended) 수강권", "endedRemainingOne"],
  ] as const)("C14 PAY-07 %s이면 재결제 배너가 없다", async (_label, tickets) => {
    const app = await login({ tickets });
    await app.screen.findByText(new RegExp(ME_NICKNAME), {}, { timeout: 3000 });
    await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
    expect(allText(app)).not.toMatch(/1회 남았어요/);
  });

  it("C14 PAY-07 일정 대기(waiting_schedule) 수강권이 1회 남았어도 끝나지 않았으므로 배너가 보인다", async () => {
    const app = await login({ tickets: "waitingRemainingOne" });
    await app.screen.findByText(new RegExp(ME_NICKNAME), {}, { timeout: 3000 });
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/1회 남았어요/), { timeout: 3000 });
  });

  it("C15 HW-11 해야 할 숙제 줄을 누르면 S-14, '전체 보기'를 누르면 S-13", async () => {
    const app = await loginToHome();
    await press(app, app.screen.getAllByText(HW_TITLE.LATER)[0]);
    expect(await app.screen.findByText(new RegExp(HW_BODY.LATER))).toBeOnTheScreen();
    expect(app.screen.getByText(S14.submit)).toBeOnTheScreen();
    // S-14에는 탭바가 없다(디자인 답 2026-11-30). 뒤로 가기로 홈에 돌아가 '전체 보기'
    await app.lib.act(async () => app.lib.testRouter.back());
    await flush(app);
    await app.screen.findByText(S04.todo);
    await press(app, app.screen.getByText("전체 보기"));
    expect(await app.screen.findByText(S13.done)).toBeOnTheScreen();
    expect(tabSelected(app, "레슨")).toBe(true);
  });

  // 새로 온 피드백 줄은 #176부터 S-16을 연다(팀장 결정 2026-12-22) — 176-app.test.tsx가 본다.
  // 다가오는 레슨 줄(→ S-11)·'일정 전체 보기'(→ 레슨 탭 일정 보기)는 #179부터 '준비 중'이 아니다 — 179-app.test.tsx가 본다.
  // '1회 남음' 배너는 #180부터 '준비 중'이 아니라 그 수강권의 S-07을 연다 — 180-app.test.tsx 완료 조건 7·8이 본다.

  it("C16 빈 화면(일정 대기): 세 섹션이 모두 비었고 끝나지 않은 수강권이 있으면 '수강을 시작했어요.'·'일정 대기' 카드·빈 섹션 문구 (design S-04, #63)", async () => {
    const app = await login({ tickets: "waiting", noHomework: true });
    expect(await app.screen.findByText(S04.waitingLead, {}, { timeout: 3000 })).toBeOnTheScreen();
    const text = allText(app);
    expect(text).toContain("일정 대기");
    expect(text).toContain(S04.waitingCard);
    expect(text).toContain(S04.waitingTodo);
    expect(text).toContain(S04.noFeedback);
    expect(text).not.toContain(S04.endedLead);
  });

  it("C16 빈 화면(수강권 모두 끝남): 세 섹션이 모두 비었고 수강권이 모두 ended면 '지금 듣고 있는 수강권이 없어요.'·트레이너마다 '종료' 카드 하나 (design S-04, #63)", async () => {
    const app = await login({ tickets: "allEnded", noHomework: true });
    expect(await app.screen.findByText(S04.endedLead, {}, { timeout: 3000 })).toBeOnTheScreen();
    const text = allText(app);
    expect(text).not.toContain(S04.waitingLead);
    expect(text).not.toContain(S04.waitingCard);
    // 트레이너마다 카드 하나(한소리는 끝난 수강권이 2개여도 하나): 한소리·윤가람·정지트레이너
    const cards = app.screen.getAllByText(S04.endedCard);
    expect(cards).toHaveLength(3);
    expect(app.screen.getAllByText("종료").length).toBe(3);
    expect(text).toContain("한소리");
    expect(text).toContain("윤가람");
    // 해야 할 숙제는 첫 문장만
    expect(app.screen.getByText(S04.endedTodo)).toBeOnTheScreen();
    expect(text).not.toContain("레슨이 끝나면 트레이너가 숙제를 올려요.");
    expect(text).toContain(S04.noFeedback);
    // 끝난 이유(소진·만료·환불)는 홈에 쓰지 않는다
    expect(text).not.toMatch(/소진|만료|환불/);
  });

  it.each([
    ["프로필이 읽히지 않는(탈퇴, RLS 0행)", { profileGoneFor: [T.B] }],
    ["display_name이 null인", { nullNameFor: [T.B] }],
  ])(
    "C16 #180 PAY-03 AUTH-08 수강권 모두 끝남: %s 트레이너의 '종료' 카드 이름은 '탈퇴한 사용자'(빈 이름·' · 수강권'으로 시작하는 줄이 없다)",
    async (_label, extra) => {
      const app = await login({ tickets: "allEnded", noHomework: true, ...extra });
      await app.screen.findByText(S04.endedLead, {}, { timeout: 3000 });
      expect(app.screen.getAllByText(S04.endedCard)).toHaveLength(3);
      const text = allText(app);
      expect(text).toMatch(/(^|\n)탈퇴한 사용자 · /);
      expect(text).not.toContain("윤가람");
      expect(text).toContain("한소리");
      // allText는 글자 조각을 "\n"으로 잇는다. 이름이 비면 카드 제목 조각이 " · "로 시작한다.
      expect(text).not.toMatch(/(^|\n)[ \t]*· /);
    },
  );

  // [수강권 보기]는 #180부터 '준비 중'이 아니라 그 트레이너의 최근 수강권 S-07을 연다 — 180-app.test.tsx 완료 조건 7이 본다.
  it("C16 수강권 모두 끝남: [다른 트레이너 찾기]는 찾기 탭(S-20)", async () => {
    const app = await login({ tickets: "allEnded", noHomework: true });
    await app.screen.findByText(S04.endedLead, {}, { timeout: 3000 });
    expect(app.screen.getAllByText(S04.viewTickets).length).toBeGreaterThan(0);
    await press(app, app.screen.getByText(S04.findOther));
    expect(await app.screen.findByText(/^트레이너 \d+명$/)).toBeOnTheScreen();
    expect(tabSelected(app, "찾기")).toBe(true);
  });

  it("C16 섹션 중 하나라도 내용이 있으면 빈 화면이 아니다(숙제만 있고 다가오는 레슨이 없을 때)", async () => {
    const app = await login({ noSessions: true });
    await app.screen.findByText(new RegExp(ME_NICKNAME), {}, { timeout: 3000 });
    await app.lib.waitFor(() => expect(allText(app)).toContain(HW_TITLE.SOON), { timeout: 3000 });
    const text = allText(app);
    expect(text).not.toContain(S04.waitingLead);
    expect(text).not.toContain(S04.endedLead);
  });

  it("C16 로딩: 300ms 넘게 걸리면 스켈레톤('불러오는 중')", async () => {
    const gate = deferred();
    d().hold = { match: (t) => !isLanding(t), gate };
    const app = await login();
    await sleep(app, 500);
    expect(loadingShown(app)).toBe(true);
    await app.lib.act(async () => gate.resolve());
    expect(await app.screen.findByText(S04.upcoming)).toBeOnTheScreen();
  });

  it("C16 오류: '홈을 불러오지 못했어요' + [다시 시도], 당겨서 새로고침도 다시 불러온다", async () => {
    d().failing = (t) => !isLanding(t);
    const app = await login();
    expect(await app.screen.findByText(S04.error, {}, { timeout: 3000 })).toBeOnTheScreen();
    expect(app.screen.getByRole("button", { name: RETRY })).toBeOnTheScreen();
    expect(allText(app)).not.toContain("Network request failed");
    d().failing = null;
    const refreshable = allNodes(app).find(
      (n) =>
        (n.props.refreshControl as { props?: { onRefresh?: unknown } } | undefined)?.props
          ?.onRefresh,
    );
    if (!refreshable) throw new Error("당겨서 새로고침(refreshControl)이 없다");
    const onRefresh = (refreshable?.props.refreshControl as { props: { onRefresh: () => unknown } })
      .props.onRefresh;
    await app.lib.act(async () => {
      await onRefresh();
    });
    expect(await app.screen.findByText(S04.upcoming)).toBeOnTheScreen();
  });

  it("C16 일부 섹션만 실패하면 그 섹션 자리에 한 줄 오류, 다른 섹션은 보인다", async () => {
    d().failing = (t) => t === "notifications";
    const app = await login();
    expect(
      await app.screen.findByText(new RegExp(S04.sectionError), {}, { timeout: 3000 }),
    ).toBeOnTheScreen();
    const text = allText(app);
    expect(text).toContain(HW_TITLE.SOON);
    expect(text).toMatch(/11월 24일 \(화\)/);
    expect(text).not.toContain(S04.error);
  });
});

describe("#63 S-05 첫 홈 — MKT-01", () => {
  it("C17 MKT-01 [트레이너 찾기]를 누르면 찾기 탭(S-20)", async () => {
    const app = await login({ noEnrollment: true });
    await app.screen.findByText(S05.lead);
    await press(app, app.screen.getByRole("button", { name: S05.find }));
    expect(await app.screen.findByText(S20.count(5))).toBeOnTheScreen();
    expect(tabSelected(app, "찾기")).toBe(true);
  });

  // #81 QA가 고침: [링크 열기]는 #81에서 동작한다(팀장 결정 2026-12-11 (2), #81 완료 조건 21·22).
  // 형식이 맞지 않는 글은 '링크 오류'이고 화면이 바뀌지 않는다. 자세한 판정은 #81 인수 테스트(81-app.test.tsx).
  it("C17 MKT-01 [링크 열기]: 형식이 맞지 않는 글이면 '준비 중' 안내 없이 S-05에 남고 데이터를 쓰지 않는다(#81로 바뀜)", async () => {
    const app = await login({ noEnrollment: true });
    await app.screen.findByText(S05.lead);
    const input = app.screen.getByPlaceholderText(S05.linkPlaceholder);
    await app.lib.fireEvent.changeText(input, "https://vocals.example/t/slug-001");
    const before = preparingCount(app);
    const writes = d().writes.length;
    await press(app, app.screen.getByText(S05.openLink));
    await flush(app);
    expect(preparingCount(app)).toBe(before);
    expect(app.screen.queryAllByText(S05.lead).length).toBeGreaterThan(0);
    expect(d().writes.slice(writes)).toEqual([]);
  });
});

// ===========================================================================
// S-13 숙제 목록 / S-14 숙제 상세 C18~C22
// ===========================================================================

async function openHomeworkList(world: WorldOptions = {}) {
  const app = await loginToHome(world);
  await press(app, tab(app, "레슨"));
  return app;
}

describe("#63 S-13 숙제 목록 — HW-11", () => {
  it("C18 HW-11 미제출 / 제출됨 두 섹션, 미제출은 마감 지남 → 마감 임박 → 마감 가까운 순, 항목마다 마감일·트레이너·배지", async () => {
    const app = await openHomeworkList();
    await app.screen.findByText(HW_TITLE.LATER2);
    expectOrder(app, [
      HW_TITLE.OVER,
      HW_TITLE.SOON,
      HW_TITLE.LATER,
      HW_TITLE.LATER2,
      HW_TITLE.DONE,
      HW_TITLE.DONE2,
    ]);
    const pending = between(app, HW_TITLE.OVER, HW_TITLE.DONE);
    expect(pending).toContain("마감 지남");
    expect(pending).toContain("마감 임박");
    expect(pending).toMatch(/11월 25일 \(수\)/);
    expect(pending).toMatch(/11월 27일 \(금\)/);
    const done = between(app, HW_TITLE.DONE, null);
    expect(done).toContain(S13.done);
    expect(done).not.toContain("마감 지남");
    expect(allText(app)).toContain("윤가람");
  });

  it("C18 트레이너 칩(전체·트레이너 이름)으로 거른다", async () => {
    const app = await openHomeworkList();
    await app.screen.findByText(HW_TITLE.LATER2);
    await press(app, app.screen.getAllByText("윤가람")[0]);
    await app.lib.waitFor(() => expect(app.screen.queryByText(HW_TITLE.SOON)).toBeNull());
    const text = allText(app);
    expect(text).toContain(HW_TITLE.OVER);
    expect(text).toContain(HW_TITLE.LATER2);
    expect(text).toContain(HW_TITLE.DONE2);
    expect(text).not.toContain(HW_TITLE.DONE);
    await press(app, app.screen.getAllByText("전체")[0]);
    expect(await app.screen.findByText(HW_TITLE.SOON)).toBeOnTheScreen();
  });

  // '일정' 보기는 #179부터 '준비 중'이 아니라 S-10이다 — 179-app.test.tsx 완료 조건 1이 본다.
  it("C18 숙제를 누르면 S-14", async () => {
    const app = await openHomeworkList();
    await app.screen.findByText(HW_TITLE.LATER2);
    await press(app, app.screen.getByText(HW_TITLE.LATER2));
    expect(await app.screen.findByText(new RegExp(HW_BODY.LATER2))).toBeOnTheScreen();
  });

  it("C19 빈 화면: '아직 받은 숙제가 없어요'", async () => {
    const app = await openHomeworkList({ noHomework: true });
    expect(await app.screen.findByText(S13.empty)).toBeOnTheScreen();
  });

  it("C19 오류·로딩", async () => {
    const app = await loginToHome();
    d().failing = (t) => !isLanding(t);
    await press(app, tab(app, "레슨"));
    expect(await app.screen.findByText(S13.error)).toBeOnTheScreen();
    expect(app.screen.getByRole("button", { name: RETRY })).toBeOnTheScreen();
    const gate = deferred();
    d().failing = null;
    d().hold = { match: (t) => !isLanding(t), gate };
    await press(app, app.screen.getByRole("button", { name: RETRY }));
    await sleep(app, 500);
    expect(loadingShown(app)).toBe(true);
    await app.lib.act(async () => gate.resolve());
    expect(await app.screen.findByText(HW_TITLE.LATER2)).toBeOnTheScreen();
  });
});

async function openHomework(hid: string) {
  const app = await loginToHome();
  await openRoute(app, routeFor(/(^|\/)homework\/\[/, hid));
  return app;
}

describe("#63 S-14 숙제 상세 — HW-02, HW-07, HW-12", () => {
  it("C20 HW-02 HW-07 기본: 상태 배지, 제목(설명 첫 줄)·트레이너·레슨 회차 일시·마감일, 예시 영상 자리(숨긴 보관함 영상 포함), 설명, 내 제출 기록, 하단 [제출하기]", async () => {
    const app = await openHomework(HW.DONE);
    expect(await app.screen.findByText(HW_TITLE.DONE)).toBeOnTheScreen();
    const text = allText(app);
    expect(text).toContain(S13.done);
    expect(text).toContain("한소리");
    expect(text).toMatch(/11월 16일 \(월\)/); // 레슨 회차
    expect(text).toMatch(/11월 20일 \(금\)[^\n]*23:59|23:59[^\n]*11월 20일/);
    expect(text).toContain(HW_BODY.DONE);
    expect(videoCards(app)).toHaveLength(2);
    // 내 제출 기록: 2번 제출, 피드백 수, 질문 있음 표시, 제출 시각(KST)
    expect(text).toMatch(/피드백 3개/);
    expect(text).toMatch(/피드백 없음|피드백 0개/);
    expect(text).toMatch(/질문/);
    expect(text).toMatch(/11월 19일 \(목\)[^\n]*오후 9:12/);
    expect(text).not.toContain("고음에서 목이 조여요"); // 질문 내용 대신 '질문 있음' 표시
    expect(app.screen.getByText(S14.submit)).toBeOnTheScreen();
    expect(text).not.toContain("마감 지남"); // 제출됨에는 마감 배지가 없다
  });

  it("C20 디자인 답(2026-11-30): S-14에는 하단 탭바가 없고 아래 탭 화면의 글자도 보이지 않는다", async () => {
    const app = await openHomework(HW.DONE);
    await app.screen.findByText(HW_TITLE.DONE);
    expect(app.screen.queryAllByRole("tab")).toHaveLength(0);
    expect(app.screen.queryByText(S04.upcoming)).toBeNull();
  });

  // #76에서 바뀜: [제출하기](→ S-15)·제출 기록 줄(→ S-16)·예시 영상(재생)은 '준비 중'이 아니다.
  //   그 동작은 #76 C18·C21·C23(76-app.test.tsx)이 본다. 여기서는 S-14를 여는 것만으로 데이터를 쓰지 않음을 본다.
  it("C20 HW-07 S-14를 열기만 해서는 데이터를 쓰지 않는다", async () => {
    const app = await openHomework(HW.DONE);
    await app.screen.findByText(HW_TITLE.DONE);
    expect(d().writes).toEqual([]);
  });

  it("C20 HW-11 미제출·마감 임박 숙제는 두 배지가 함께 보인다", async () => {
    const app = await openHomework(HW.SOON);
    expect(await app.screen.findByText(HW_TITLE.SOON)).toBeOnTheScreen();
    const text = allText(app);
    expect(text).toContain("미제출");
    expect(text).toContain("마감 임박");
    expect(videoCards(app)).toHaveLength(1);
  });

  it("C21 빈 화면: 예시 영상이 없으면 영상 자리 없음, 제출이 없으면 '아직 제출한 영상이 없어요', [제출하기]는 보인다", async () => {
    const app = await openHomework(HW.LATER);
    expect(await app.screen.findByText(S14.noSubmission)).toBeOnTheScreen();
    expect(videoCards(app)).toHaveLength(0);
    expect(app.screen.getByText(S14.submit)).toBeOnTheScreen();
    expect(allText(app)).toContain("미제출");
  });

  it("C21 HW-12 권한 없음: 내가 대상이 아닌(RLS로 0행) 숙제 id로 열면 lock 상태 '이 숙제를 볼 수 없어요'", async () => {
    const app = await openHomework(MISSING);
    expect(await app.screen.findByText(S14.forbidden)).toBeOnTheScreen();
    expect(app.screen.queryByText(S14.submit)).toBeNull();
  });

  it("C21 오류: '숙제를 불러오지 못했어요' + [다시 시도]", async () => {
    const app = await loginToHome();
    d().failing = (t) => !isLanding(t);
    await openRoute(app, routeFor(/(^|\/)homework\/\[/, HW.DONE));
    expect(await app.screen.findByText(S14.error)).toBeOnTheScreen();
    d().failing = null;
    await press(app, app.screen.getByRole("button", { name: RETRY }));
    expect(await app.screen.findByText(HW_TITLE.DONE)).toBeOnTheScreen();
  });

  it("C21 로딩: 300ms 넘게 걸리면 스켈레톤('불러오는 중')", async () => {
    const app = await loginToHome();
    const gate = deferred();
    d().hold = { match: (t) => !isLanding(t), gate };
    await openRoute(app, routeFor(/(^|\/)homework\/\[/, HW.DONE));
    await sleep(app, 500);
    expect(loadingShown(app)).toBe(true);
    await app.lib.act(async () => gate.resolve());
    expect(await app.screen.findByText(HW_TITLE.DONE)).toBeOnTheScreen();
  });
});

describe("#63 시각은 Asia/Seoul — 2026-11-21 결정 #32", () => {
  it("C22 기기 시간대가 UTC여도 마감·회차 시각을 KST로 보여 준다", async () => {
    expect(new Date(NOW).getUTCHours()).toBe(3);
    const app = await loginToHome();
    const text = allText(app);
    // 다가오는 레슨 2026-11-24 10:00Z = 11월 24일 (화) 오후 7:00
    expect(text).toMatch(/오후 7:00/);
    expect(text).not.toMatch(/오전 10:00/);
    // 숙제 마감 2026-11-25 14:59Z = 11월 25일 (수) 23:59
    expect(text).toMatch(/23:59/);
    expect(text).not.toMatch(/14:59/);
    await press(app, tab(app, "레슨"));
    await app.screen.findByText(HW_TITLE.LATER2);
    expect(allText(app)).toMatch(/11월 25일 \(수\)/);
    expect(allText(app)).not.toMatch(/14:59/);
  });
});
