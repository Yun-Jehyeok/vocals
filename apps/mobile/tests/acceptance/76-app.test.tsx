// #76 영상 업로드·재생(Mux) 인수 테스트(QA) — 렌더 테스트. 완료 조건 18~26(앱).
// 근거: 이슈 #76 완료 조건 18~26, 팀장 결정 2026-12-11 #76 (4)~(8)(docs/decisions.md #76 줄), docs/screens.md S-14·S-15·S-16·T-15·T-16과
//   "#76 범위", docs/erd.md 5장 "업로드·재생", docs/tech-stack.md 3.3 "Mux 연결 방식", PRD HW-02, HW-04~HW-09, HW-12, HW-13, NFR-03, NFR-04.
//
// S-15·S-16·T-16과 #76 부분의 화면 디자인(아트보드)은 아직 없다. 그래서 문구는 문서·이슈에 있는 것만 단정한다:
//   "영상 준비 중"(S-14·S-15·T-15), "다시 연결하는 중"(S-15), [제출]·[다른 영상 고르기](S-15), [새로 촬영]·[갤러리]·[영상 보관함](T-15),
//   [숨기기](T-16), [등록](T-15), 길이 안내에는 "5분"이 든다(screens S-15 "5분 제한 안내"). 나머지는 상태·흐름·데이터·서버 함수 호출로 본다.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(화면을 찾는 방법·외부 경계). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// 서버 함수(supabase-js functions.invoke). 계약은 supabase/tests/acceptance/76-fixture.ts 머리말.
//   create-video-upload  body { purpose: "example" } | { purpose: "practice", homework_id } → { ok: true, video_id, upload_url }
//                        대역은 서버처럼 videos 표에 uploading 행을 더한다.
//   video-playback       body { video_id } → { ok: true, url, token }. 대역은 그 사람이 볼 수 있는 ready 영상에만 준다.
// 영상 고르기: expo-image-picker(설치됨). 촬영 launchCameraAsync, 갤러리 launchImageLibraryAsync. 권한 요청 함수는 모두 허용으로 답한다.
//   촬영 옵션 videoMaxDuration = 300(초), mediaTypes는 영상("videos" 또는 ["videos"] 또는 MediaTypeOptions.Videos).
//   결과 asset.duration은 expo-image-picker 문서대로 밀리초다(312000 = 5분 12초). 길이 판정은 @vocals/shared allowedVideoDurationSec(초).
// 업로드(NFR-03, tech-stack 3.3 "앱이 받은 업로드 주소로 파일을 나눠 보내고 … 마지막으로 받아들여진 곳부터"): 전역 fetch로 보낸다.
//   - 파일 읽기(#145로 바뀜): expo-file-system File(asset.uri)로 연다. 대역(jest.mock)은 file:///qa76/* 를 FILE_SIZE 바이트 파일로 두고
//     open()의 readBytes(n)이 offset부터 n바이트(끝에서 잘림)를 준다. 로컬 fetch는 실기기(#145)처럼 404 "File not found"이고
//     부르면 localFetches에 남는다(0회여야 한다). 조각 본문 길이는 Content-Range 길이와 같아야 한다(bodyViolations).
//   - 조각 보내기: PUT <upload_url>, 헤더 Content-Range "bytes <첫>-<끝>/<전체>". 조각은 32 MiB 이하(이 테스트 파일은 100 MiB라 여러 조각).
//     받는 쪽(Mux direct upload = GCS 재개 업로드)은 덜 받았으면 308 + 헤더 Range "bytes=0-<받은 끝>", 다 받으면 200으로 답한다.
//   - 끊김(fetch가 TypeError로 실패): "다시 연결하는 중"을 보이고, 같은 upload_url로 이어 보낸다. 받은 곳을 먼저 물어도 된다
//     (PUT, 빈 본문, Content-Range "bytes */<전체>" → 308 + Range). 다음 조각은 받은 끝 + 1부터다. create-video-upload를 다시 부르지 않는다.
//   - 진행률: 화면 글자 "<n>%" 또는 accessibilityRole "progressbar" 요소의 accessibilityValue.now(0~100).
// 처리 상태: 업로드가 끝나면 videos 행(upload_status)을 다시 읽어(polling) "영상 준비 중" → ready/failed를 안다(대역이 표를 바꾼다).
// 재생: expo-video(아직 설치되지 않았다. 개발이 설치한다, tech-stack 3.3). 테스트는 jest.mock(virtual)로 대역을 둔다:
//   useVideoPlayer(source) — source는 주소 글자 또는 { uri }. 대역은 받은 source를 기록한다. VideoView는 testID "qa76-video-view" 요소.
// 화면 요소
//   - S-14: 예시 영상 카드 = role button, accessibilityLabel에 "영상"(#63과 같음). ready가 아닌 카드에는 글자 "영상 준비 중".
//     [제출하기] → S-15. 제출 기록 줄(글자 "피드백 …")을 누르면 S-16.
//   - S-15: [촬영]·[갤러리] = role button, 이름에 "촬영"·"갤러리". 질문 칸 = TextInput(label 또는 placeholder에 "질문").
//     [제출] = role button 이름이 정확히 "제출". 못 누르면 accessibilityState.disabled(또는 disabled). 실패 [다른 영상 고르기] = role button.
//     뒤로 가기 = AppBar "뒤로 가기"(role button). 올리는 중·준비 중이면 Alert.alert(제목, 본문, 버튼 둘 이상)로 확인을 받는다.
//   - T-15: [새로 촬영]·[갤러리]·[영상 보관함] = role button(이름에 그 글자). 화면에 바로 없으면 "예시 영상 붙이기"를 눌러 연다.
//     붙인 영상 줄마다 빼기 = role button(이름에 "빼기"·"삭제"·"제거" 중 하나). [등록]은 #71과 같다.
//   - T-16: 줄마다 길이("m:ss")가 보이고, 그 줄 안에 재생(role button, 이름에 "재생")·[숨기기]·고르기(이름에 "고르기"·"선택"·"붙이기") 버튼.
//     고르면 T-15로 돌아가 붙는다. 숨기기에 확인(Alert)을 받으면 테스트는 취소가 아닌 버튼을 누른다.
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import * as routerTesting from "expo-router/testing-library";
import type * as ReactModule from "react";
import type * as ReactNativeModule from "react-native";
import type * as FakeModuleNs from "./63-postgrest-fake";
import type { Row, Tables } from "./63-postgrest-fake";

type FakeModule = typeof FakeModuleNs;

jest.mock("@supabase/supabase-js", () => mockSupabaseModule());
jest.mock("expo-web-browser", () => mockWebBrowserModule());
jest.mock("expo-auth-session", () => mockAuthSessionModule());
jest.mock("expo-secure-store", () => mockSecureStoreModule());
jest.mock("@react-native-async-storage/async-storage", () => mockAsyncStorageModule());
jest.mock("expo-image-picker", () => mockImagePickerModule());
jest.mock("expo-video", () => mockExpoVideoModule(), { virtual: true });
jest.mock("expo-file-system", () => mockFileSystemModule());

process.env.TZ = "UTC";

// ---------------------------------------------------------------------------
// 시각: 2026-11-23(월) 12:00 KST (#71과 같다)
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

const TRAINER = "0f76a0a0-0000-4000-8000-0000000qa076";
const TRAINER_NAME = "한소리";
const id = (n: number) => `00000000-0000-4076-8076-${String(n).padStart(12, "0")}`;
const S = { S1: id(1), G1: id(2), G2: id(3) } as const;
const NICK: Record<string, string> = {
  [S.S1]: "민트초코",
  [S.G1]: "새벽감성",
  [S.G2]: "봄바람",
};
const GC = id(20);
const TK = { S1: id(31), G1: id(32), G2: id(33) } as const;
const E = { S1: id(41), G1: id(42), G2: id(43) } as const;
const P = { PRIVATE8: id(51), GROUP8: id(52) } as const;
const SS = {
  PAST_S1: id(101), // 민트초코 1:1 11/16(월) 18:00 출석 — HW_A
  PAST_GROUP: id(102), // 그룹 11/21(토) 19:00 — HW_B
  TODAY_GROUP: id(103), // 그룹 오늘 19:00 — T-15 등록에 쓴다
  NEXT_S1: id(104), // 민트초코 11/26(목) 19:00
  NEXT_GROUP: id(105), // 그룹 11/30(월) 19:00
} as const;
const HW = { A: id(201), B: id(202) } as const;
const HW_TITLE = { A: "호흡 — 4초 들숨, 8초 날숨", B: "‘봄날’ 1절 가사 발음" } as const;
/** videos */
const VID = {
  /** 트레이너 예시, ready 0:41, HW_A에 붙음, 11/20 올림 */
  EX_READY: id(301),
  /** 트레이너 예시, uploading, HW_A에 붙음(옛 행) */
  EX_PREP: id(302),
  /** 트레이너 예시, ready 1:12, 보관함에서 숨김, HW_B에 붙음, 11/18 */
  EX_HIDDEN: id(303),
  /** 트레이너 예시, ready 2:05, 11/10 */
  EX_OLD: id(304),
  /** 트레이너 예시, ready 0:33, 11/22 (가장 최근) */
  EX_NEW: id(305),
  /** 트레이너 예시, ready 1:05, 11/21 */
  EX_MID: id(306),
  /** 트레이너 예시, failed, 11/22 */
  EX_FAILED: id(307),
  /** 민트초코 연습, ready 1:30, 제출 SUB_A1 */
  PV1: id(311),
} as const;
const SUB_A1 = id(401);
const DUR: Record<string, number> = {
  [VID.EX_READY]: 41,
  [VID.EX_HIDDEN]: 72,
  [VID.EX_OLD]: 125,
  [VID.EX_NEW]: 33,
  [VID.EX_MID]: 65,
  [VID.PV1]: 90,
};
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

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

function videoRow(
  vid: string,
  owner: string,
  purpose: string,
  status: string,
  created: string,
  o: { hidden?: boolean; ticket?: string | null } = {},
): Row {
  const ready = status === "ready";
  return {
    id: vid,
    owner_id: owner,
    purpose,
    storage_key: ready ? `qa76pb-${vid.slice(-6)}` : null,
    duration_sec: ready ? (DUR[vid] ?? 60) : null,
    upload_status: status,
    visibility: "private",
    hidden_in_library: Boolean(o.hidden),
    ticket_id: o.ticket ?? null,
    purge_after: null,
    purge_notified_at: null,
    created_at: kst(created),
  };
}

/** 트레이너에게 RLS가 보여 주는 행(전체) */
function buildWorld(): Tables {
  const users: Row[] = [
    user(TRAINER, "trainer", "한소리닉"),
    ...Object.entries(NICK).map(([uid, n]) => user(uid, "student", n)),
  ];
  const profile: Row = {
    user_id: TRAINER,
    display_name: TRAINER_NAME,
    bio: null,
    career: null,
    lesson_place: null,
    region_id: null,
    link_slug: "qa76me000001",
    approval_status: "approved",
    is_pilot: false,
    listed: true,
    approved_at: kst("2026-10-01T10:00:00"),
    created_at: kst("2026-09-01T10:00:00"),
  };
  const product = (pid: string, lesson: string, price: number): Row => ({
    id: pid,
    trainer_id: TRAINER,
    lesson_type: lesson,
    ticket_type: "regular",
    session_count: 8,
    price,
    duration_min: lesson === "group" ? 60 : 50,
    active: true,
    created_at: kst("2026-10-01T10:00:00"),
  });
  const enrollment = (eid: string, sid: string): Row => ({
    id: eid,
    student_id: sid,
    trainer_id: TRAINER,
    source: "trainer_link",
    pilot_free: false,
    created_at: kst("2026-10-05T10:00:00"),
  });
  const ticket = (tid: string, eid: string, group: boolean): Row => ({
    id: tid,
    enrollment_id: eid,
    product_id: group ? P.GROUP8 : P.PRIVATE8,
    payment_id: null,
    lesson_type: group ? "group" : "private",
    ticket_type: "regular",
    total_sessions: 8,
    remaining_sessions: 6,
    price_paid: group ? 320_000 : 440_000,
    fee_rate: 0.08,
    valid_until: "2027-10-05",
    group_class_id: group ? GC : null,
    status: "active",
    end_reason: null,
    created_at: kst("2026-10-05T10:00:00"),
  });
  const session = (sid: string, start: string, minutes: number, group: boolean): Row => ({
    id: sid,
    trainer_id: TRAINER,
    group_class_id: group ? GC : null,
    fixed_schedule_id: null,
    kind: "regular",
    mode: "offline",
    starts_at: kst(start),
    ends_at: new RealDate(new RealDate(kst(start)).getTime() + minutes * 60_000).toISOString(),
    status: "scheduled",
    created_at: kst("2026-10-05T10:00:00"),
  });
  let seq = 600;
  const ticketOf = (sid: string) => (sid === S.S1 ? TK.S1 : sid === S.G1 ? TK.G1 : TK.G2);
  const att = (sessionId: string, student: string, attendance = "none"): Row => ({
    id: id(seq++),
    session_id: sessionId,
    ticket_id: ticketOf(student),
    student_id: student,
    attendance,
    canceled_by: null,
    deducted: attendance === "present" || attendance === "absent",
    session_amount: null,
    checked_at: attendance === "none" ? null : kst("2026-11-21T21:00:00"),
    created_at: kst("2026-10-05T10:00:00"),
  });
  const homework = (hid: string, sid: string, title: string, due: string): Row => ({
    id: hid,
    session_id: sid,
    trainer_id: TRAINER,
    description: `${title}\n하루 10분씩 연습하고 찍어 올려 주세요.`,
    due_at: kst(due),
    created_at: kst("2026-11-16T19:00:00"),
  });
  const link = (hid: string, vid: string): Row => ({
    id: id(seq++),
    homework_id: hid,
    video_id: vid,
    created_at: kst("2026-11-16T19:00:00"),
  });
  return {
    users,
    trainer_profiles: [profile],
    trainer_genres: [],
    genres: [],
    regions: [],
    lesson_products: [product(P.PRIVATE8, "private", 440_000), product(P.GROUP8, "group", 320_000)],
    group_classes: [
      {
        id: GC,
        trainer_id: TRAINER,
        name: "저녁 그룹반",
        capacity: 4,
        duration_min: 60,
        created_at: kst("2026-10-01T10:00:00"),
      },
    ],
    fixed_schedules: [],
    enrollments: [enrollment(E.S1, S.S1), enrollment(E.G1, S.G1), enrollment(E.G2, S.G2)],
    tickets: [ticket(TK.S1, E.S1, false), ticket(TK.G1, E.G1, true), ticket(TK.G2, E.G2, true)],
    payments: [],
    lesson_sessions: [
      session(SS.PAST_S1, "2026-11-16T18:00:00", 50, false),
      session(SS.PAST_GROUP, "2026-11-21T19:00:00", 60, true),
      session(SS.TODAY_GROUP, "2026-11-23T19:00:00", 60, true),
      session(SS.NEXT_S1, "2026-11-26T19:00:00", 50, false),
      session(SS.NEXT_GROUP, "2026-11-30T19:00:00", 60, true),
    ],
    session_attendees: [
      att(SS.PAST_S1, S.S1, "present"),
      att(SS.PAST_GROUP, S.G1, "present"),
      att(SS.PAST_GROUP, S.G2, "present"),
      att(SS.TODAY_GROUP, S.G1),
      att(SS.TODAY_GROUP, S.G2),
      att(SS.NEXT_S1, S.S1),
      att(SS.NEXT_GROUP, S.G1),
      att(SS.NEXT_GROUP, S.G2),
    ],
    homeworks: [
      homework(HW.A, SS.PAST_S1, HW_TITLE.A, "2026-11-25T23:59:00"),
      homework(HW.B, SS.PAST_GROUP, HW_TITLE.B, "2026-11-28T23:59:00"),
    ],
    homework_targets: [
      {
        id: id(seq++),
        homework_id: HW.A,
        student_id: S.S1,
        created_at: kst("2026-11-16T19:00:00"),
      },
      {
        id: id(seq++),
        homework_id: HW.B,
        student_id: S.G1,
        created_at: kst("2026-11-21T20:00:00"),
      },
      {
        id: id(seq++),
        homework_id: HW.B,
        student_id: S.G2,
        created_at: kst("2026-11-21T20:00:00"),
      },
    ],
    homework_videos: [link(HW.A, VID.EX_READY), link(HW.A, VID.EX_PREP), link(HW.B, VID.EX_HIDDEN)],
    videos: [
      videoRow(VID.EX_READY, TRAINER, "example", "ready", "2026-11-20T10:00:00"),
      videoRow(VID.EX_PREP, TRAINER, "example", "uploading", "2026-11-16T18:55:00"),
      videoRow(VID.EX_HIDDEN, TRAINER, "example", "ready", "2026-11-18T10:00:00", { hidden: true }),
      videoRow(VID.EX_OLD, TRAINER, "example", "ready", "2026-11-10T10:00:00"),
      videoRow(VID.EX_NEW, TRAINER, "example", "ready", "2026-11-22T10:00:00"),
      videoRow(VID.EX_MID, TRAINER, "example", "ready", "2026-11-21T10:00:00"),
      videoRow(VID.EX_FAILED, TRAINER, "example", "failed", "2026-11-22T11:00:00"),
      videoRow(VID.PV1, S.S1, "practice", "ready", "2026-11-19T21:00:00", { ticket: TK.S1 }),
    ],
    submissions: [
      {
        id: SUB_A1,
        homework_id: HW.A,
        student_id: S.S1,
        video_id: VID.PV1,
        question: null,
        submitted_at: kst("2026-11-19T21:12:00"),
        created_at: kst("2026-11-19T21:12:00"),
      },
    ],
    feedback_comments: [],
    notifications: [],
    reviews: [],
    review_replies: [],
    trainer_profile_videos: [],
    refund_requests: [],
  };
}

/** 같은 표에서 학생에게 RLS가 보여 주는 행만(#71 studentView + 대상 숙제의 예시 영상) */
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
  const links = (t.homework_videos ?? []).filter((l) => hwIds.has(l.homework_id));
  const exampleIds = new Set(links.map((l) => l.video_id));
  return {
    ...t,
    homeworks: (t.homeworks ?? []).filter((h) => hwIds.has(h.id)),
    homework_targets: targets,
    homework_videos: links,
    session_attendees: attendees,
    lesson_sessions: (t.lesson_sessions ?? []).filter((x) => sessionIds.has(x.id)),
    enrollments,
    tickets: (t.tickets ?? []).filter((x) => enrollmentIds.has(x.enrollment_id)),
    submissions,
    feedback_comments: (t.feedback_comments ?? []).filter((f) => subIds.has(f.submission_id)),
    videos: (t.videos ?? []).filter((v) => v.owner_id === studentId || exampleIds.has(v.id)),
    refund_requests: [],
    notifications: [],
  };
}

// ---------------------------------------------------------------------------
// 테스트 대역
// ---------------------------------------------------------------------------

const TEST_SUPABASE_URL = "https://qa76testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa76_test_key";
const EXPO_GO_REDIRECT = "exp://127.0.0.1:8081/--/auth/callback";
const MIB = 1024 * 1024;
const FILE_SIZE = 100 * MIB;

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

type Put = { url: string; range: string; start: number | null; end: number | null; total: number };
type PutHold = { arrived: boolean; gate: Deferred };
type PickerAsset = { uri: string; duration: number | null; fileSize?: number; type?: string };

function createDoubles() {
  return {
    tables: buildWorld() as Tables,
    userId: TRAINER,
    hold: null as { match: (table: string) => boolean; gate: Deferred } | null,
    failing: null as ((table: string) => boolean) | null,
    failWrite: null as ((table: string, op: string) => string | null) | null,
    writes: [] as { table: string; op: string; payload: unknown }[],
    invokes: [] as { name: string; body: unknown }[],
    invokeHold: null as Deferred | null,
    invokeFail: false,
    invokeError: null as string | null,
    secureStore: {} as Record<string, string>,
    asyncStore: {} as Record<string, string>,
    memoryStore: {} as Record<string, string>,
    listeners: new Set<AuthListener>(),
    // 영상 고르기(expo-image-picker)
    pickerCalls: [] as { kind: "camera" | "library"; options: Record<string, unknown> }[],
    /** 다음에 돌려줄 영상(없으면 취소) */
    nextAsset: null as PickerAsset | null,
    // 업로드 받는 쪽
    uploads: {} as Record<string, { accepted: number; total: number | null; done: boolean }>,
    puts: [] as Put[],
    /** 다음 데이터 조각 n개를 네트워크 오류로 끊는다 */
    failPuts: 0,
    /** 데이터 조각(PUT, 1부터 센다)을 붙잡는다(올리는 중 상태 보기) */
    putHolds: new Map<number, PutHold>(),
    dataPutCount: 0,
    /** Content-Range가 받은 끝 + 1에서 시작하지 않은 조각 */
    rangeViolations: [] as string[],
    /** 본문 길이가 Content-Range 길이와 다른 조각(#145) */
    bodyViolations: [] as string[],
    /** 로컬 주소로 간 fetch(#145: 0회여야 한다) */
    localFetches: [] as string[],
    /** new File(...)로 연 주소(#145) */
    filesOpened: [] as string[],
    // 재생(expo-video)
    videoSources: [] as string[],
    newVideoSeq: 900,
  };
}
type Doubles = ReturnType<typeof createDoubles>;
const DOUBLES_KEY = "__qa76_doubles__";
function mockDoubles(): Doubles {
  const g = globalThis as unknown as Record<string, Doubles | undefined>;
  if (!g[DOUBLES_KEY]) g[DOUBLES_KEY] = createDoubles();
  return g[DOUBLES_KEY] as Doubles;
}
const d = mockDoubles;

/** 서버 함수 대역: create-video-upload·video-playback (계약: supabase/tests/acceptance/76-fixture.ts) */
function mockInvoke(
  s: Doubles,
  name: string,
  body: unknown,
  httpError: (status: number, code: string) => unknown,
): unknown {
  const b = (body ?? {}) as Record<string, unknown>;
  const me = s.tables.users?.find((u) => u.id === s.userId);
  if (name === "create-video-upload") {
    let ticketId: string | null = null;
    if (b.purpose === "example") {
      if (me?.role !== "trainer") return httpError(403, "forbidden");
    } else if (b.purpose === "practice") {
      const target = s.tables.homework_targets?.find(
        (t) => t.homework_id === b.homework_id && t.student_id === s.userId,
      );
      if (!target) return httpError(404, "not_found");
      const hw = s.tables.homeworks?.find((h) => h.id === b.homework_id);
      const att = s.tables.session_attendees?.find(
        (a) => a.session_id === hw?.session_id && a.student_id === s.userId,
      );
      ticketId = (att?.ticket_id as string | undefined) ?? null;
    } else return httpError(400, "invalid_request");
    const vid = `00000000-0000-4076-8fff-${String(++s.newVideoSeq).padStart(12, "0")}`;
    (s.tables.videos ??= []).push({
      id: vid,
      owner_id: s.userId,
      purpose: b.purpose,
      storage_key: null,
      duration_sec: null,
      upload_status: "uploading",
      visibility: "private",
      hidden_in_library: false,
      ticket_id: ticketId,
      purge_after: null,
      purge_notified_at: null,
      created_at: new Date().toISOString(),
    });
    const uploadUrl = `https://storage.googleapis.com/qa76-mux-uploads/${vid}?upload_id=qa76`;
    s.uploads[uploadUrl] = { accepted: -1, total: null, done: false };
    return { data: { ok: true, video_id: vid, upload_url: uploadUrl }, error: null };
  }
  if (name === "video-playback") {
    const v = s.tables.videos?.find((x) => x.id === b.video_id);
    if (!v || v.upload_status !== "ready") return httpError(404, "not_found");
    const token = `qa76tok-${String(v.id).slice(-6)}`;
    return {
      data: {
        ok: true,
        url: `https://stream.mux.com/${String(v.storage_key)}.m3u8?token=${token}`,
        token,
      },
      error: null,
    };
  }
  return httpError(404, "not_found");
}
const playUrlOf = (vid: string) =>
  `https://stream.mux.com/qa76pb-${vid.slice(-6)}.m3u8?token=qa76tok-${vid.slice(-6)}`;

/** 대역 Blob: size·slice만 */
class FakeBlob {
  constructor(
    readonly size: number,
    readonly type = "video/mp4",
  ) {}
  slice(start = 0, end = this.size) {
    const a = Math.max(0, Math.min(start, this.size));
    const b = Math.max(a, Math.min(end, this.size));
    return new FakeBlob(b - a, this.type);
  }
}
type FakeResponse = {
  ok: boolean;
  status: number;
  headers: { get: (name: string) => string | null; has: (name: string) => boolean };
  json: () => Promise<unknown>;
  text: () => Promise<string>;
  blob: () => Promise<unknown>;
  arrayBuffer: () => Promise<ArrayBuffer>;
};
function response(status: number, headers: Record<string, string> = {}, size = 0): FakeResponse {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (n) => lower[n.toLowerCase()] ?? null,
      has: (n) => n.toLowerCase() in lower,
    },
    json: async () => ({}),
    text: async () => "",
    blob: async () => new FakeBlob(size),
    arrayBuffer: async () => new ArrayBuffer(0),
  };
}
function headerOf(init: { headers?: unknown } | undefined, name: string): string | null {
  const h = init?.headers as
    | { get?: (n: string) => string | null }
    | Record<string, string>
    | [string, string][]
    | undefined;
  if (!h) return null;
  if (typeof (h as { get?: unknown }).get === "function")
    return (h as { get: (n: string) => string | null }).get(name);
  const entries = Array.isArray(h) ? h : Object.entries(h);
  const hit = entries.find(([k]) => k.toLowerCase() === name.toLowerCase());
  return hit ? hit[1] : null;
}
/** expo-file-system 대역(#145): file:///qa76/* 는 FILE_SIZE 바이트 파일, 그 밖은 없는 파일 */
function mockFileSystemModule() {
  const sizeOf = (uri: string) => (uri.startsWith("file:///qa76/") ? FILE_SIZE : 0);
  class File {
    readonly uri: string;
    constructor(...parts: unknown[]) {
      this.uri = parts
        .map((p) => (typeof p === "string" ? p : String((p as { uri?: string })?.uri ?? p)))
        .join("/");
      mockDoubles().filesOpened.push(this.uri);
    }
    get exists() {
      return sizeOf(this.uri) > 0;
    }
    get size() {
      return sizeOf(this.uri);
    }
    get type() {
      return "video/mp4";
    }
    open() {
      const size = sizeOf(this.uri);
      if (!size) throw new Error("QA 대역: 파일이 없다");
      const handle = {
        offset: 0 as number | null,
        size: size as number | null,
        async readBytes(n: number) {
          const from = handle.offset ?? 0;
          const len = Math.max(0, Math.min(n, size - from));
          handle.offset = from + len;
          return new Uint8Array(len);
        },
        readBytesSync(n: number) {
          const from = handle.offset ?? 0;
          const len = Math.max(0, Math.min(n, size - from));
          handle.offset = from + len;
          return new Uint8Array(len);
        },
        close() {
          handle.offset = null;
        },
      };
      return handle;
    }
    async bytes(): Promise<Uint8Array> {
      throw new Error("QA 대역: 영상 전체를 한 번에 읽지 않는다");
    }
  }
  return { File };
}
function bodyLengthOf(body: unknown): number {
  if (body instanceof ArrayBuffer) return body.byteLength;
  if (ArrayBuffer.isView(body)) return body.byteLength;
  const size = (body as { size?: unknown } | null | undefined)?.size;
  return typeof size === "number" ? size : 0;
}
/** 전역 fetch 대역: 업로드 주소 PUT. 로컬 주소(file://)는 실기기(#145)처럼 404 "File not found" */
async function fakeFetch(
  input: unknown,
  init?: { method?: string; headers?: unknown; body?: unknown },
) {
  const s = mockDoubles();
  const url = typeof input === "string" ? input : String((input as { url?: string }).url ?? input);
  if (url.startsWith("file://") || url.startsWith("ph://") || url.startsWith("content://")) {
    s.localFetches.push(url);
    const r = response(404, { "content-type": "text/plain" }, 14);
    return { ...r, text: async () => "File not found" };
  }
  const upload = s.uploads[url];
  if (!upload) throw new TypeError(`QA 대역: 모르는 주소 ${url}`);
  const method = (init?.method ?? "GET").toUpperCase();
  if (method !== "PUT") return response(405);
  const range = headerOf(init, "content-range") ?? "";
  const m = range.match(/^bytes (\d+)-(\d+)\/(\d+|\*)$/);
  const q = range.match(/^bytes \*\/(\d+|\*)$/);
  const put: Put = {
    url,
    range,
    start: m ? Number(m[1]) : null,
    end: m ? Number(m[2]) : null,
    total: Number((m?.[3] ?? q?.[1] ?? "0").replace("*", "0")),
  };
  s.puts.push(put);
  if (m) {
    if (bodyLengthOf(init?.body) !== Number(m[2]) - Number(m[1]) + 1) s.bodyViolations.push(range);
    s.dataPutCount += 1;
    const hold = s.putHolds.get(s.dataPutCount);
    if (hold) {
      hold.arrived = true;
      await hold.gate.promise;
    }
    if (s.failPuts > 0) {
      s.failPuts -= 1;
      throw new TypeError("Network request failed");
    }
    if (put.start !== upload.accepted + 1) {
      s.rangeViolations.push(range);
      return response(400);
    }
    upload.accepted = put.end as number;
    upload.total = put.total;
    if (put.end === put.total - 1) {
      upload.done = true;
      return response(200);
    }
    return response(308, { Range: `bytes=0-${upload.accepted}` });
  }
  if (q || range === "") {
    if (upload.done) return response(200);
    return response(308, upload.accepted >= 0 ? { Range: `bytes=0-${upload.accepted}` } : {});
  }
  return response(400);
}

function mockImagePickerModule() {
  const pick = async (kind: "camera" | "library", options: Record<string, unknown> = {}) => {
    const s = mockDoubles();
    s.pickerCalls.push({ kind, options });
    const asset = s.nextAsset;
    if (!asset) return { canceled: true, assets: null };
    return {
      canceled: false,
      assets: [
        {
          assetId: null,
          // #150: 720p 이하(줄이지 않음)라 이 파일의 업로드는 고른 원본 그대로다. 줄이기 흐름은 150-app·150-compress(QA)
          width: 720,
          height: 1280,
          type: "video",
          mimeType: "video/mp4",
          fileName: "qa76.mp4",
          fileSize: FILE_SIZE,
          exif: null,
          base64: null,
          ...asset,
        },
      ],
    };
  };
  const granted = async () => ({
    status: "granted",
    granted: true,
    canAskAgain: true,
    expires: "never",
    accessPrivileges: "all",
  });
  return {
    launchCameraAsync: (o?: Record<string, unknown>) => pick("camera", o),
    launchImageLibraryAsync: (o?: Record<string, unknown>) => pick("library", o),
    requestCameraPermissionsAsync: granted,
    getCameraPermissionsAsync: granted,
    requestMediaLibraryPermissionsAsync: granted,
    getMediaLibraryPermissionsAsync: granted,
    requestMicrophonePermissionsAsync: granted,
    useCameraPermissions: () => [{ status: "granted", granted: true }, granted, granted],
    useMediaLibraryPermissions: () => [{ status: "granted", granted: true }, granted, granted],
    getPendingResultAsync: async () => [],
    MediaTypeOptions: { All: "All", Videos: "Videos", Images: "Images" },
    UIImagePickerControllerQualityType: { High: 0, Medium: 1, Low: 2 },
    UIImagePickerPresentationStyle: {},
    VideoExportPreset: {},
    CameraType: { back: "back", front: "front" },
    PermissionStatus: { GRANTED: "granted", DENIED: "denied", UNDETERMINED: "undetermined" },
  };
}

function mockExpoVideoModule() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require("react") as typeof ReactModule;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require("react-native") as typeof ReactNativeModule;
  const record = (source: unknown) => {
    const uri =
      typeof source === "string" ? source : ((source as { uri?: unknown } | null)?.uri ?? null);
    if (typeof uri === "string" && uri) mockDoubles().videoSources.push(uri);
  };
  const makePlayer = (source: unknown) => {
    record(source);
    return {
      play: () => undefined,
      pause: () => undefined,
      replace: (next: unknown) => record(next),
      replaceAsync: async (next: unknown) => record(next),
      release: () => undefined,
      seekBy: () => undefined,
      addListener: () => ({ remove: () => undefined }),
      currentTime: 0,
      duration: 0,
      playing: false,
      loop: false,
      muted: false,
      status: "readyToPlay",
    };
  };
  return {
    useVideoPlayer: (source: unknown, setup?: (p: unknown) => void) => {
      const key = typeof source === "string" ? source : JSON.stringify(source ?? null);
      const player = React.useMemo(() => {
        const p = makePlayer(source);
        setup?.(p);
        return p;
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [key]);
      return player;
    },
    createVideoPlayer: (source: unknown) => makePlayer(source),
    VideoView: (props: Record<string, unknown>) =>
      React.createElement(
        View,
        { testID: "qa76-video-view", accessibilityLabel: "영상 재생기" },
        props.children as never,
      ),
    isPictureInPictureSupported: () => false,
    useEvent: () => ({}),
    useEventListener: () => undefined,
  };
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
      const session = () => {
        const now = Math.floor(Date.now() / 1000);
        return {
          access_token: "qa76-access-token",
          refresh_token: "qa76-refresh-token",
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
        applyUpdates: true,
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
                  id: "qa76",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa76testref.supabase.co/auth/v1/authorize?provider=kakao",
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
          error: { message: "QA 대역: #76은 rpc를 쓰지 않는다", code: "PGRST202" },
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
            if (s.invokeError) return httpError(500, s.invokeError);
            return mockInvoke(s, name, options?.body, httpError);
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
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa76-auth-code`,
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
  // expo 기본 모듈을 다시 읽으면 winter 런타임이 전역 fetch를 expo/fetch로 바꿔 끼워 업로드 대역(전역 fetch)이 가려진다.
  // 앱은 전역 fetch를 그대로 쓰므로(실기기에서는 그 자리가 expo/fetch) 한 번 읽은 expo를 나눠 써서 대역을 유지한다.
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

// ---------------------------------------------------------------------------
// #76 화면 읽기 도우미
// ---------------------------------------------------------------------------

const KAKAO_LABEL = "카카오로 시작하기";
const BACK = "뒤로 가기";
const PREPARING = "영상 준비 중";
const RECONNECTING = "다시 연결하는 중";
const PICK_OTHER = "다른 영상 고르기";
const RECORD_ROW = /피드백 없음|피드백 0개|피드백 \d+개/;

async function sleep(app: App, ms: number) {
  await app.lib.act(async () => {
    jest.advanceTimersByTime(ms);
  });
  await flush(app);
}
function visible(app: App, node: unknown): boolean {
  for (let n: Node | null = node as Node; n; n = n.parent) if (hidden(app, n)) return false;
  return true;
}
function buttons(app: App, name: RegExp | string): Node[] {
  return (
    app.screen.queryAllByRole("button", { name, includeHiddenElements: true }) as unknown as Node[]
  ).filter((b) => visible(app, b));
}
function isDisabled(node: unknown): boolean {
  for (let n: Node | null = node as Node; n; n = n.parent) {
    const st = n.props.accessibilityState as { disabled?: boolean; busy?: boolean } | undefined;
    if (st?.disabled || st?.busy) return true;
    if (n.props.disabled === true) return true;
  }
  return false;
}
async function pressButton(app: App, name: RegExp | string) {
  const found = buttons(app, name).filter((b) => !isDisabled(b));
  if (!found.length) throw new Error(`누를 수 있는 버튼 ${name}이 없다`);
  await press(app, found[0]);
}
/** 요소와 그 아래의 글자·accessibilityLabel을 모두 모은다 */
function textOf(n: Node | string): string {
  if (typeof n === "string") return n;
  const label = typeof n.props.accessibilityLabel === "string" ? n.props.accessibilityLabel : "";
  return [label, ...n.children.map(textOf)].join(" ");
}
/** 영상 자리 카드(#63): role button, accessibilityLabel에 "영상" */
function videoCards(app: App): Node[] {
  return allNodes(app).filter(
    (n) =>
      n.props.accessibilityRole === "button" &&
      typeof n.props.accessibilityLabel === "string" &&
      /영상/.test(n.props.accessibilityLabel as string) &&
      typeof n.type === "string",
  );
}
function cardWith(app: App, re: RegExp): Node {
  const card = videoCards(app).find((c) => re.test(textOf(c)));
  if (!card) throw new Error(`${re}가 든 영상 카드가 없다`);
  return card;
}
/** app/ 아래 동적 라우트 파일 중 경로가 re에 맞는 것 하나로 주소를 만든다(#63·#71) */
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
async function openRoute(app: App, url: string) {
  await app.lib.act(async () => {
    app.lib.testRouter.push(url as never);
  });
  await flush(app);
}
const pathname = (app: App) => app.router.getPathname();
/** 입력 칸(TextInput): accessibilityLabel 또는 placeholder에 re가 든 것 */
function textInputs(app: App, re?: RegExp): Node[] {
  const all = allNodes(app).filter((n) => n.type === "TextInput");
  if (!re) return all;
  return all.filter(
    (n) =>
      re.test(String(n.props.accessibilityLabel ?? "")) ||
      re.test(String(n.props.placeholder ?? "")),
  );
}
async function typeInto(app: App, input: Node | undefined, value: string) {
  if (!input) throw new Error("입력 칸이 없다");
  await app.lib.fireEvent.changeText(input as never, value);
  await flush(app);
}
/** 진행률: 글자 "<n>%" 또는 role progressbar의 accessibilityValue.now */
function progressValues(app: App): number[] {
  const fromText = [...allText(app).matchAll(/(\d{1,3})\s*%/g)].map((m) => Number(m[1]));
  const fromBar = allNodes(app)
    .filter((n) => n.props.accessibilityRole === "progressbar" || n.props.role === "progressbar")
    .map((n) => (n.props.accessibilityValue as { now?: number } | undefined)?.now)
    .filter((v): v is number => typeof v === "number");
  return [...fromText, ...fromBar];
}

const invokesOf = (name: string) => d().invokes.filter((i) => i.name === name);
const uploadInvokes = () => invokesOf("create-video-upload");
const playbackInvokes = () => invokesOf("video-playback");
const playedIds = () => playbackInvokes().map((i) => (i.body as { video_id?: string }).video_id);
const writesTo = (table: string, op = "insert") =>
  d()
    .writes.filter((w) => w.table === table && w.op === op)
    .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Row[]);
/** 대역이 만든 새 videos 행(create-video-upload가 돌려준 것) */
function newVideos(): Row[] {
  return (d().tables.videos ?? []).filter((v) => String(v.id).includes("-8fff-"));
}
function lastNewVideo(): Row {
  const v = newVideos().at(-1);
  if (!v) throw new Error("create-video-upload로 만든 videos 행이 없다");
  return v;
}
/** Mux 웹훅이 처리한 것처럼 표를 바꾼다(앱은 다시 읽어서 안다) */
function processVideo(vid: string, status: "ready" | "failed", durationSec = 90) {
  const row = (d().tables.videos ?? []).find((v) => v.id === vid);
  if (!row) throw new Error(`videos ${vid}가 없다`);
  row.upload_status = status;
  if (status === "ready") {
    row.storage_key = `qa76pb-${vid.slice(-6)}`;
    row.duration_sec = durationSec;
  }
}
function holdPut(n: number): PutHold {
  const h: PutHold = { arrived: false, gate: deferred() };
  d().putHolds.set(n, h);
  return h;
}
async function waitArrived(app: App, h: PutHold) {
  await app.lib.waitFor(() => expect(h.arrived).toBe(true), { timeout: 5000 });
}
const uploadDone = () => Object.values(d().uploads).some((u) => u.done);
async function waitUploadDone(app: App) {
  await app.lib.waitFor(() => expect(uploadDone()).toBe(true), { timeout: 8000 });
  await flush(app);
}
const lastAlert = () => alertSpies.flatMap((s) => s.mock.calls).at(-1);

async function login(userId: string) {
  const world = buildWorld();
  d().tables = userId === TRAINER ? world : studentView(world, userId);
  d().userId = userId;
  const app = await startApp();
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  return app;
}
/** 학생 민트초코로 S-14(HW_A)를 연다 */
async function openHomework(hid: string = HW.A, studentId: string = S.S1, keepTables = false) {
  let app: App;
  if (keepTables) {
    d().userId = studentId;
    app = await startApp();
    await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
  } else app = await login(studentId);
  await app.screen.findByText(NICK[studentId] as string, { exact: false }, { timeout: 3000 });
  await openRoute(app, routeFor(/(^|\/)homework\/\[/, hid));
  await app.screen.findAllByText(hid === HW.A ? HW_TITLE.A : HW_TITLE.B, {}, { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  return app;
}
/** S-14 → [제출하기] → S-15 */
async function openSubmit() {
  const app = await openHomework();
  const before = pathname(app);
  await press(app, app.screen.getByText("제출하기"));
  await app.lib.waitFor(() => expect(pathname(app)).not.toBe(before), { timeout: 3000 });
  await app.lib.waitFor(() => expect(buttons(app, /갤러리/).length).toBeGreaterThan(0), {
    timeout: 3000,
  });
  return app;
}
async function pick(app: App, kind: RegExp, asset: PickerAsset | null) {
  d().nextAsset = asset;
  await pressButton(app, kind);
}
const asset = (durationMs: number | null, name = "take"): PickerAsset => ({
  uri: `file:///qa76/${name}.mp4`,
  duration: durationMs,
  fileSize: FILE_SIZE,
  type: "video",
});
function submitBtn(app: App): Node | undefined {
  return buttons(app, "제출")[0];
}

/** 트레이너로 T-15(오늘 그룹 회차 숙제 등록)를 연다 */
async function openRegister() {
  const app = await login(TRAINER);
  await app.screen.findByText("오늘의 레슨", {}, { timeout: 3000 });
  await openRoute(app, routeFor(/session\/\[id\]\/index/, SS.TODAY_GROUP));
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  await press(app, await app.screen.findByText("숙제 등록"));
  await app.lib.waitFor(() => expect(textInputs(app).length).toBeGreaterThan(0), { timeout: 3000 });
  return app;
}
const ATTACH = { camera: /새로 촬영/, gallery: /갤러리/, library: /영상 보관함/ } as const;
/** T-15의 붙이기 버튼들. 바로 없으면 "예시 영상 붙이기"를 눌러 연다 */
const OPENER = /예시 영상 (붙이기|추가)/;
/** 세 버튼(여는 줄 "예시 영상 붙이기 · 새로 촬영, 갤러리, 영상 보관함"은 빼고) */
const attachButtons = (app: App, which: keyof typeof ATTACH) =>
  buttons(app, ATTACH[which]).filter((b) => !OPENER.test(textOf(b)));
async function attachButton(app: App, which: keyof typeof ATTACH): Promise<Node | undefined> {
  if (!attachButtons(app, which).length) {
    const opener = app.screen.queryAllByText(OPENER);
    if (opener.length) await press(app, opener[0]);
  }
  return attachButtons(app, which)[0];
}
async function pressAttach(app: App, which: keyof typeof ATTACH, a: PickerAsset | null = null) {
  const btn = await attachButton(app, which);
  if (!btn || isDisabled(btn)) throw new Error(`T-15 ${ATTACH[which]} 버튼을 누를 수 없다`);
  d().nextAsset = a;
  await press(app, btn);
}
const registerBtn = (app: App) => app.screen.getByRole("button", { name: "등록" });
async function typeDescription(app: App, value: string) {
  await typeInto(app, textInputs(app)[0], value);
}
const removeButtons = (app: App) => buttons(app, /빼기|삭제|제거/);

/** T-15 → [영상 보관함] → T-16 */
async function openLibrary() {
  const app = await openRegister();
  await pressAttach(app, "library");
  await app.screen.findByText(new RegExp(mmss(DUR[VID.EX_NEW] as number)), {}, { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  return app;
}
/** T-16의 한 줄: 길이 글자에서 위로 올라가 [숨기기] 버튼이 든 가장 가까운 묶음 */
function libraryRow(app: App, vid: string): Node {
  const dur = mmss(DUR[vid] as number);
  const starts = allNodes(app).filter(
    (n) =>
      n.children.some((c) => typeof c === "string" && c.includes(dur)) ||
      String(n.props.accessibilityLabel ?? "").includes(dur),
  );
  for (const start of starts) {
    for (let n: Node | null = start; n; n = n.parent) {
      const hide = app.lib.within(n as never).queryAllByRole("button", { name: /숨기기/ });
      if (hide.length === 1) return n;
      if (hide.length > 1) break;
    }
  }
  throw new Error(`T-16에 ${dur} 줄([숨기기] 포함)이 없다`);
}
function rowButton(app: App, row: Node, name: RegExp): Node {
  const found = app.lib
    .within(row as never)
    .queryAllByRole("button", { name }) as unknown as Node[];
  if (!found[0]) throw new Error(`줄 안에 ${name} 버튼이 없다`);
  return found[0];
}
/** 확인(Alert)이 떴으면 취소가 아닌 버튼을 누른다 */
async function confirmAlertIfAny(app: App, countBefore: number) {
  const calls = alertSpies.flatMap((s) => s.mock.calls);
  if (calls.length <= countBefore) return;
  const btns = (calls.at(-1)?.[2] ?? []) as {
    text?: string;
    style?: string;
    onPress?: () => void;
  }[];
  const ok = btns.find((b) => b.style !== "cancel" && !/취소|아니/.test(b.text ?? ""));
  await app.lib.act(async () => ok?.onPress?.());
  await flush(app);
}

// ---------------------------------------------------------------------------

jest.setTimeout(60_000);

const realFetch = globalThis.fetch;
beforeEach(() => {
  (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
  installClock();
  process.env.EXPO_PUBLIC_SUPABASE_URL = TEST_SUPABASE_URL;
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = TEST_PUBLISHABLE_KEY;
  globalThis.fetch = fakeFetch as unknown as typeof fetch;
  alertSpies = [];
});
afterEach(async () => {
  d().hold?.gate.resolve();
  d().invokeHold?.resolve();
  for (const h of d().putHolds.values()) h.gate.resolve();
  await stopApp();
  jest.useRealTimers();
  restoreClock();
  globalThis.fetch = realFetch;
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  jest.restoreAllMocks();
});

// ===========================================================================
// S-14 예시 영상 재생 C18
// ===========================================================================

describe("#76 S-14 예시 영상 — HW-02, NFR-04", () => {
  it("C18 HW-02 NFR-04 ready 예시 영상을 누르면 video-playback이 준 주소로 재생한다", async () => {
    const app = await openHomework();
    await press(app, cardWith(app, /0:41/));
    await app.lib.waitFor(() => expect(playedIds()).toContain(VID.EX_READY), { timeout: 3000 });
    await app.lib.waitFor(() => expect(d().videoSources).toContain(playUrlOf(VID.EX_READY)), {
      timeout: 3000,
    });
    expect(d().writes).toEqual([]);
  });

  it("C18 ready가 아닌 예시 영상은 '영상 준비 중'으로 보이고 누르면 재생 요청을 하지 않는다", async () => {
    const app = await openHomework();
    const preparing = app.screen.getAllByText(new RegExp(PREPARING));
    expect(preparing.length).toBeGreaterThan(0);
    await press(app, preparing[0]);
    await sleep(app, 500);
    expect(playedIds()).not.toContain(VID.EX_PREP);
    expect(d().videoSources).toEqual([]);
  });

  it("C18 HW-05 보관함에서 숨긴 ready 예시 영상도 대상 학생은 재생한다(HW_B, 새벽감성)", async () => {
    const app = await openHomework(HW.B, S.G1);
    await press(app, cardWith(app, /1:12/));
    await app.lib.waitFor(() => expect(playedIds()).toContain(VID.EX_HIDDEN), { timeout: 3000 });
    await app.lib.waitFor(() => expect(d().videoSources).toContain(playUrlOf(VID.EX_HIDDEN)), {
      timeout: 3000,
    });
  });
});

// ===========================================================================
// S-15 숙제 제출 C19~C22
// ===========================================================================

describe("#76 S-15 길이 제한 — HW-08, HW-09", () => {
  it("C19 HW-08 촬영은 5분(videoMaxDuration 300초) 제한, 영상만으로 열린다", async () => {
    const app = await openSubmit();
    await pick(app, /촬영/, null);
    const call = d().pickerCalls.find((c) => c.kind === "camera");
    expect(call).toBeDefined();
    expect(call?.options.videoMaxDuration).toBe(300);
    expect(JSON.stringify(call?.options.mediaTypes ?? "")).toMatch(/video/i);
    expect(uploadInvokes()).toHaveLength(0);
  });

  it("C19 HW-09 갤러리에서 5분 12초(312000ms) 영상을 고르면 '5분' 안내, create-video-upload를 부르지 않는다", async () => {
    const app = await openSubmit();
    await pick(app, /갤러리/, asset(312_000, "long"));
    expect(d().pickerCalls.some((c) => c.kind === "library")).toBe(true);
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/5분/), { timeout: 3000 });
    await sleep(app, 500);
    expect(uploadInvokes()).toHaveLength(0);
    expect(d().puts).toHaveLength(0);
  });

  it("C19 HW-09 경계: 300.5초(300500ms)는 반올림하면 301초라 안내, 300.4초(300400ms)는 300초라 올린다(규칙 함수 allowedVideoDurationSec)", async () => {
    const app = await openSubmit();
    await pick(app, /갤러리/, asset(300_500, "over"));
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/5분/), { timeout: 3000 });
    expect(uploadInvokes()).toHaveLength(0);
    await pick(app, /갤러리/, asset(300_400, "edge"));
    await app.lib.waitFor(() => expect(uploadInvokes()).toHaveLength(1), { timeout: 3000 });
    expect(uploadInvokes()[0]?.body).toEqual({ purpose: "practice", homework_id: HW.A });
  });
});

describe("#76 S-15 업로드 — NFR-03", () => {
  it("C20 NFR-03 영상을 고르면 create-video-upload 한 번 뒤 업로드 주소로 조각을 보내고 진행률(0~100 사이)이 보인다", async () => {
    const app = await openSubmit();
    const second = holdPut(2);
    await pick(app, /갤러리/, asset(90_000));
    await waitArrived(app, second);
    await flush(app);
    expect(uploadInvokes()).toHaveLength(1);
    expect(uploadInvokes()[0]?.body).toEqual({ purpose: "practice", homework_id: HW.A });
    const url = d().puts[0]?.url;
    expect(url).toMatch(/^https:\/\/storage\.googleapis\.com\/qa76-mux-uploads\//);
    const first = d().puts.find((p) => p.start !== null);
    expect(first?.start).toBe(0);
    expect((first?.end ?? 0) - (first?.start ?? 0) + 1).toBeLessThanOrEqual(32 * MIB);
    expect(first?.total).toBe(FILE_SIZE);
    const values = progressValues(app);
    expect(values.some((v) => v > 0 && v < 100)).toBe(true);
    second.gate.resolve();
    await waitUploadDone(app);
    expect(d().rangeViolations).toEqual([]);
    expect(d().bodyViolations).toEqual([]);
    expect(d().localFetches).toEqual([]);
    expect(d().filesOpened).toContain("file:///qa76/take.mp4");
  });

  it("C20 NFR-03 전송이 끊기면 '다시 연결하는 중'을 보이고 같은 주소로 받은 곳 다음부터 이어 보낸다(create-video-upload 다시 부르지 않음)", async () => {
    const app = await openSubmit();
    const second = holdPut(2);
    await pick(app, /갤러리/, asset(90_000));
    await waitArrived(app, second);
    const url = d().puts[0]?.url;
    const acceptedBefore = d().uploads[url as string]?.accepted as number;
    expect(acceptedBefore).toBeGreaterThan(0);
    d().failPuts = 1; // 붙잡힌 두 번째 조각이 네트워크 오류로 끊긴다
    const retry = holdPut(3); // 이어 보내는 조각을 붙잡아 안내를 본다
    second.gate.resolve();
    await waitArrived(app, retry);
    await flush(app);
    expect(allText(app)).toContain(RECONNECTING);
    retry.gate.resolve();
    await waitUploadDone(app);
    expect(uploadInvokes()).toHaveLength(1);
    expect(new Set(d().puts.map((p) => p.url))).toEqual(new Set([url]));
    expect(d().rangeViolations).toEqual([]); // 매 조각이 받은 끝 + 1부터
    expect(d().bodyViolations).toEqual([]); // 이어 보낸 조각 본문도 범위 길이(#145)
    expect(d().localFetches).toEqual([]);
    const dataPuts = d().puts.filter((p) => p.start !== null);
    expect(dataPuts.filter((p) => p.start === 0)).toHaveLength(1); // 처음부터 다시 보내지 않는다
    expect(dataPuts[2]?.start).toBe(acceptedBefore + 1);
  });
});

describe("#76 S-15 제출 — HW-06, HW-13", () => {
  it("C21 HW-06 [제출]은 ready 전에는 눌리지 않고('영상 준비 중'), ready가 되면 눌린다. 누르면 submissions 한 줄(질문 앞뒤 공백 지움) → S-14에 새 제출 기록", async () => {
    const app = await openSubmit();
    await pick(app, /갤러리/, asset(90_000));
    await waitUploadDone(app);
    const vid = String(lastNewVideo().id);
    await typeInto(app, textInputs(app, /질문/)[0], "  고음에서 목이 조여요  ");
    expect(submitBtn(app)).toBeDefined();
    expect(isDisabled(submitBtn(app))).toBe(true);
    await app.lib.waitFor(() => expect(allText(app)).toContain(PREPARING), { timeout: 3000 });
    await sleep(app, 3000);
    expect(isDisabled(submitBtn(app))).toBe(true);
    processVideo(vid, "ready", 90);
    await app.lib.waitFor(() => expect(isDisabled(submitBtn(app))).toBe(false), {
      timeout: 15_000,
    });
    const recordsBefore = (allText(app).match(new RegExp(RECORD_ROW, "g")) ?? []).length;
    await press(app, submitBtn(app));
    await app.lib.waitFor(() => expect(writesTo("submissions")).toHaveLength(1), { timeout: 3000 });
    const row = writesTo("submissions")[0] as Row;
    expect(row.homework_id).toBe(HW.A);
    expect(row.student_id).toBe(S.S1);
    expect(row.video_id).toBe(vid);
    expect(row.question).toBe("고음에서 목이 조여요");
    expect(row.submitted_at).toBeUndefined(); // DB가 넣는 시각
    // S-14로 돌아가 새 제출 기록이 보인다
    await app.lib.waitFor(() => expect(pathname(app)).toBe(routeFor(/(^|\/)homework\/\[/, HW.A)), {
      timeout: 3000,
    });
    await app.lib.waitFor(
      () => expect(allText(app).match(/피드백 없음|피드백 0개/g)?.length ?? 0).toBe(2),
      { timeout: 3000 },
    );
    expect(recordsBefore).toBe(0); // S-15에는 제출 기록 줄이 없다
  });

  it("C21 HW-13 질문을 비우거나 공백만 쓰면 질문 없음(null)으로 제출한다", async () => {
    const app = await openSubmit();
    await pick(app, /갤러리/, asset(60_000));
    await waitUploadDone(app);
    await typeInto(app, textInputs(app, /질문/)[0], "   ");
    processVideo(String(lastNewVideo().id), "ready", 60);
    await app.lib.waitFor(() => expect(isDisabled(submitBtn(app))).toBe(false), {
      timeout: 15_000,
    });
    await press(app, submitBtn(app));
    await app.lib.waitFor(() => expect(writesTo("submissions")).toHaveLength(1), { timeout: 3000 });
    expect(writesTo("submissions")[0]?.question ?? null).toBeNull();
  });

  it("C22 HW-06 처리가 실패하면(길이 초과 포함) 이유 한 줄과 [다른 영상 고르기], 제출은 생기지 않는다", async () => {
    const app = await openSubmit();
    await pick(app, /갤러리/, asset(90_000));
    await waitUploadDone(app);
    processVideo(String(lastNewVideo().id), "failed");
    const other = await app.screen.findByRole(
      "button",
      { name: new RegExp(PICK_OTHER) },
      {
        timeout: 15_000,
      },
    );
    expect(other).toBeOnTheScreen();
    const btn = submitBtn(app);
    if (btn) expect(isDisabled(btn)).toBe(true);
    // [다른 영상 고르기] → 다시 고르면 새 업로드를 만든다
    d().nextAsset = asset(60_000, "second");
    await press(app, other);
    if (!d().pickerCalls.slice(1).length) await pick(app, /갤러리/, asset(60_000, "second"));
    await app.lib.waitFor(() => expect(uploadInvokes()).toHaveLength(2), { timeout: 3000 });
    expect(writesTo("submissions")).toHaveLength(0);
  });

  it("C22 HW-06 업로드가 끊긴 채 다시 이어지지 않아도 제출은 생기지 않고 [다른 영상 고르기]로 돌아갈 수 있다", async () => {
    const app = await openSubmit();
    d().failPuts = 1000;
    await pick(app, /갤러리/, asset(90_000));
    await app.lib.waitFor(() => expect(allText(app)).toContain(RECONNECTING), { timeout: 5000 });
    expect(writesTo("submissions")).toHaveLength(0);
    const btn = submitBtn(app);
    if (btn) expect(isDisabled(btn)).toBe(true);
  });

  it.each(["올리는 중", "준비 중"] as const)(
    "C22 %s에 뒤로 가면 확인을 받는다(화면에 남는다)",
    async (phase) => {
      const app = await openSubmit();
      const hold = phase === "올리는 중" ? holdPut(2) : null;
      await pick(app, /갤러리/, asset(90_000));
      if (hold) await waitArrived(app, hold);
      else await waitUploadDone(app);
      const here = pathname(app);
      const before = alertSpies.flatMap((s) => s.mock.calls).length;
      await pressButton(app, BACK);
      await flush(app);
      const calls = alertSpies.flatMap((s) => s.mock.calls);
      expect(calls.length).toBeGreaterThan(before);
      expect(((lastAlert()?.[2] ?? []) as unknown[]).length).toBeGreaterThanOrEqual(2);
      expect(pathname(app)).toBe(here);
    },
  );
});

// ===========================================================================
// S-16 제출 상세 C23
// ===========================================================================

describe("#76 S-16 제출 상세 — HW-12", () => {
  it("C23 HW-12 S-14의 제출 기록 줄을 누르면 S-16이 열리고 그 제출의 연습 영상을 재생한다", async () => {
    const app = await openHomework();
    const before = pathname(app);
    await press(app, app.screen.getAllByText(RECORD_ROW)[0]);
    await app.lib.waitFor(() => expect(pathname(app)).not.toBe(before), { timeout: 3000 });
    await app.lib.waitFor(() => expect(playedIds()).toContain(VID.PV1), { timeout: 3000 });
    await app.lib.waitFor(() => expect(d().videoSources).toContain(playUrlOf(VID.PV1)), {
      timeout: 3000,
    });
    // #83부터 S-16을 열면 그 제출의 feedback_added 알림을 읽음으로 한다(notifications update read_at, 83-app C10). 그 밖의 쓰기는 없다
    expect(d().writes.filter((w) => !(w.table === "notifications" && w.op === "update"))).toEqual(
      [],
    );
  });
});

// ===========================================================================
// T-15 예시 영상 붙이기 C24
// ===========================================================================

describe("#76 T-15 예시 영상 — HW-04, HW-02", () => {
  it("C24 HW-04 [새로 촬영]·[갤러리]·[영상 보관함]이 있고, 촬영은 5분 제한으로 열린다", async () => {
    const app = await openRegister();
    expect(await attachButton(app, "camera")).toBeDefined();
    expect(await attachButton(app, "gallery")).toBeDefined();
    expect(await attachButton(app, "library")).toBeDefined();
    await pressAttach(app, "camera", null);
    const call = d().pickerCalls.find((c) => c.kind === "camera");
    expect(call?.options.videoMaxDuration).toBe(300);
    expect(uploadInvokes()).toHaveLength(0);
  });

  it("C24 HW-09 갤러리의 5분 12초 영상은 안내만, create-video-upload를 부르지 않는다", async () => {
    const app = await openRegister();
    await pressAttach(app, "gallery", asset(312_000, "long"));
    await app.lib.waitFor(() => expect(allText(app)).toMatch(/5분/), { timeout: 3000 });
    await sleep(app, 500);
    expect(uploadInvokes()).toHaveLength(0);
  });

  it("C24 HW-04 갤러리 영상은 purpose example로 올리고, 모두 ready일 때만 [등록]이 눌린다. 등록하면 homework_videos 한 줄", async () => {
    const app = await openRegister();
    await typeDescription(app, "예시 영상 숙제\n둘째 줄");
    await pressAttach(app, "gallery", asset(60_000));
    await app.lib.waitFor(() => expect(uploadInvokes()).toHaveLength(1), { timeout: 3000 });
    expect(uploadInvokes()[0]?.body).toEqual({ purpose: "example" });
    await waitUploadDone(app);
    const vid = String(lastNewVideo().id);
    await app.lib.waitFor(() => expect(allText(app)).toContain(PREPARING), { timeout: 3000 });
    expect(isDisabled(registerBtn(app))).toBe(true);
    processVideo(vid, "ready", 60);
    await app.lib.waitFor(() => expect(isDisabled(registerBtn(app))).toBe(false), {
      timeout: 15_000,
    });
    await press(app, registerBtn(app));
    await app.lib.waitFor(() => expect(writesTo("homework_videos")).toHaveLength(1), {
      timeout: 3000,
    });
    const created = (d().tables.homeworks ?? []).find(
      (h) => h.description === "예시 영상 숙제\n둘째 줄",
    );
    expect(created).toBeDefined();
    expect(writesTo("homework_videos")[0]?.homework_id).toBe(created?.id);
    expect(writesTo("homework_videos")[0]?.video_id).toBe(vid);
  });

  it("C24 NFR-03 T-15도 끊기면 '다시 연결하는 중'을 보이고 같은 주소로 이어 보낸다", async () => {
    const app = await openRegister();
    const second = holdPut(2);
    await pressAttach(app, "gallery", asset(60_000));
    await waitArrived(app, second);
    expect(progressValues(app).some((v) => v > 0 && v < 100)).toBe(true);
    d().failPuts = 1;
    const retry = holdPut(3);
    second.gate.resolve();
    await waitArrived(app, retry);
    await flush(app);
    expect(allText(app)).toContain(RECONNECTING);
    retry.gate.resolve();
    await waitUploadDone(app);
    expect(uploadInvokes()).toHaveLength(1);
    expect(d().rangeViolations).toEqual([]);
    expect(d().bodyViolations).toEqual([]); // 이어 보낸 조각 본문도 범위 길이(#145)
    expect(d().localFetches).toEqual([]);
  });

  it("C24 HW-06 붙인 영상 처리가 실패하면 [등록]은 눌리지 않고 실패 안내(다른 영상 고르기 또는 빼기)가 보인다", async () => {
    const app = await openRegister();
    await typeDescription(app, "실패 숙제\n설명");
    await pressAttach(app, "gallery", asset(60_000));
    await waitUploadDone(app);
    processVideo(String(lastNewVideo().id), "failed");
    await app.lib.waitFor(
      () =>
        expect(buttons(app, new RegExp(`${PICK_OTHER}|빼기|삭제|제거`)).length).toBeGreaterThan(0),
      { timeout: 15_000 },
    );
    expect(isDisabled(registerBtn(app))).toBe(true);
  });

  it("C24 HW-04 한 숙제에 3개까지: 셋을 붙이면 더 붙일 수 없고, 하나를 빼면 다시 붙일 수 있다. 등록하면 남은 둘만 homework_videos", async () => {
    const app = await openRegister();
    await typeDescription(app, "세 개 숙제\n설명");
    for (const vid of [VID.EX_NEW, VID.EX_MID, VID.EX_OLD]) {
      await pressAttach(app, "library");
      await app.screen.findByText(new RegExp(mmss(DUR[vid] as number)), {}, { timeout: 3000 });
      await press(app, rowButton(app, libraryRow(app, vid), /고르기|선택|붙이기/));
      await app.lib.waitFor(() => expect(buttons(app, /숨기기/)).toHaveLength(0), {
        timeout: 3000,
      });
    }
    expect(removeButtons(app)).toHaveLength(3);
    for (const which of ["camera", "gallery", "library"] as const) {
      const btn = await attachButton(app, which);
      if (btn) expect(isDisabled(btn)).toBe(true);
    }
    await press(app, removeButtons(app)[2]); // 마지막(2:05)을 뺀다
    await confirmAlertIfAny(app, 0);
    await app.lib.waitFor(() => expect(removeButtons(app)).toHaveLength(2), { timeout: 3000 });
    const again = await attachButton(app, "gallery");
    expect(again && !isDisabled(again)).toBe(true);
    await press(app, registerBtn(app));
    await app.lib.waitFor(() => expect(writesTo("homework_videos")).toHaveLength(2), {
      timeout: 3000,
    });
    expect(
      writesTo("homework_videos")
        .map((r) => r.video_id)
        .sort(),
    ).toEqual([VID.EX_NEW, VID.EX_MID].sort());
  });

  it("C24 HW-04 예시 영상 없이도 등록된다(homework_videos 없음)", async () => {
    const app = await openRegister();
    await typeDescription(app, "영상 없는 숙제\n설명");
    expect(isDisabled(registerBtn(app))).toBe(false);
    await press(app, registerBtn(app));
    await app.lib.waitFor(() => expect(writesTo("homeworks")).toHaveLength(1), { timeout: 3000 });
    await sleep(app, 500);
    expect(writesTo("homework_videos")).toHaveLength(0);
  });
});

// ===========================================================================
// T-16 영상 보관함 C25·C26
// ===========================================================================

describe("#76 T-16 영상 보관함 — HW-05", () => {
  it("C25 HW-05 내 예시 영상 중 숨기지 않은 ready만 최근 올린 순(0:33 → 1:05 → 0:41 → 2:05)", async () => {
    const app = await openLibrary();
    const text = allText(app);
    const order = [VID.EX_NEW, VID.EX_MID, VID.EX_READY, VID.EX_OLD].map((v) =>
      text.indexOf(mmss(DUR[v] as number)),
    );
    for (const i of order) expect(i).toBeGreaterThanOrEqual(0);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(text).not.toContain(mmss(DUR[VID.EX_HIDDEN] as number)); // 숨김 1:12
    expect(text).not.toContain(mmss(DUR[VID.PV1] as number)); // 학생 연습 영상 1:30
    expect(buttons(app, /숨기기/)).toHaveLength(4); // uploading·failed 줄 없음
  });

  it("C25 HW-05 줄마다 재생할 수 있다(video-playback 주소로)", async () => {
    const app = await openLibrary();
    await press(app, rowButton(app, libraryRow(app, VID.EX_MID), /재생/));
    await app.lib.waitFor(() => expect(playedIds()).toContain(VID.EX_MID), { timeout: 3000 });
    await app.lib.waitFor(() => expect(d().videoSources).toContain(playUrlOf(VID.EX_MID)), {
      timeout: 3000,
    });
  });

  it("C25 HW-05 고르면 T-15에 붙고, 등록하면 그 영상으로 homework_videos 한 줄", async () => {
    const app = await openLibrary();
    await press(app, rowButton(app, libraryRow(app, VID.EX_MID), /고르기|선택|붙이기/));
    await app.lib.waitFor(() => expect(buttons(app, /숨기기/)).toHaveLength(0), { timeout: 3000 });
    expect(textInputs(app).length).toBeGreaterThan(0); // T-15
    expect(removeButtons(app)).toHaveLength(1);
    expect(allText(app)).toContain(mmss(DUR[VID.EX_MID] as number));
    await typeDescription(app, "보관함 숙제\n설명");
    expect(isDisabled(registerBtn(app))).toBe(false);
    await press(app, registerBtn(app));
    await app.lib.waitFor(() => expect(writesTo("homework_videos")).toHaveLength(1), {
      timeout: 3000,
    });
    expect(writesTo("homework_videos")[0]?.video_id).toBe(VID.EX_MID);
  });

  it("C26 HW-05 [숨기기]를 누르면 hidden_in_library = true로 바뀌고 목록에서 빠진다", async () => {
    const app = await openLibrary();
    const before = alertSpies.flatMap((s) => s.mock.calls).length;
    await press(app, rowButton(app, libraryRow(app, VID.EX_NEW), /숨기기/));
    await confirmAlertIfAny(app, before);
    await app.lib.waitFor(() => expect(writesTo("videos", "update").length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    expect(writesTo("videos", "update").every((p) => p.hidden_in_library === true)).toBe(true);
    expect(Object.keys(writesTo("videos", "update")[0] ?? {})).toEqual(["hidden_in_library"]);
    const row = (d().tables.videos ?? []).find((v) => v.id === VID.EX_NEW);
    expect(row?.hidden_in_library).toBe(true);
    expect((d().tables.videos ?? []).filter((v) => v.hidden_in_library === true)).toHaveLength(2);
    await app.lib.waitFor(
      () => expect(allText(app)).not.toContain(mmss(DUR[VID.EX_NEW] as number)),
      { timeout: 3000 },
    );
    expect(buttons(app, /숨기기/)).toHaveLength(3);
  });

  it("C26 HW-05 이미 숙제에 붙은 영상(0:41)을 숨겨도 그 숙제의 대상 학생은 S-14에서 계속 재생한다", async () => {
    const app = await openLibrary();
    const before = alertSpies.flatMap((s) => s.mock.calls).length;
    await press(app, rowButton(app, libraryRow(app, VID.EX_READY), /숨기기/));
    await confirmAlertIfAny(app, before);
    await app.lib.waitFor(
      () =>
        expect(
          (d().tables.videos ?? []).find((v) => v.id === VID.EX_READY)?.hidden_in_library,
        ).toBe(true),
      { timeout: 3000 },
    );
    await stopApp();
    // 숨긴 뒤의 표에서 민트초코에게 보이는 행으로 S-14를 연다
    d().tables = studentView(d().tables, S.S1);
    d().memoryStore = {};
    d().asyncStore = {};
    d().secureStore = {};
    d().invokes = [];
    const student = await openHomework(HW.A, S.S1, true);
    await press(student, cardWith(student, /0:41/));
    await student.lib.waitFor(() => expect(playedIds()).toContain(VID.EX_READY), { timeout: 3000 });
    await student.lib.waitFor(() => expect(d().videoSources).toContain(playUrlOf(VID.EX_READY)), {
      timeout: 3000,
    });
  });
});
