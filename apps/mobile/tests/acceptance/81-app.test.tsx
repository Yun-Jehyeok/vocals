// #81 트레이너 링크로 학생 합류 인수 테스트(QA) — 렌더 테스트. 완료 조건 9~22(앱).
// 근거: 이슈 #81 완료 조건 9~22, 팀장 결정 2026-12-11 (1)~(7)(docs/decisions.md #81 줄),
//   docs/screens.md C-01·S-01·S-03·S-04·S-05·T-05·T-23·6장(문서 PR #93), docs/design.md S-01·S-04 일정 대기·S-05 링크 붙여 넣기,
//   docs/erd.md 3장 "파일럿 링크 합류".
//
// 화면 디자인(아트보드)은 S-01(파일럿 링크·볼 수 없음)·S-04(일정 대기)·S-05(링크 확인 중·링크 오류) 외에는 아직 없다.
// 그래서 문구는 문서·이슈·기존 인수 테스트(#63)에 있는 것만 단정하고, 나머지는 상태·흐름·데이터·서버 함수 호출로 본다.
//   단정하는 글자: S-01 '볼 수 없음' "지금은 볼 수 없는 프로필이에요"·"레슨 상품"(#63), [문의하기]·[시작하기](screens S-01·design S-01),
//   S-03 "트레이너가 일정을 입력하면 알려 드려요"·[홈으로](이슈 19), S-04 '일정 대기' 배지·"수강을 시작했어요."(design S-04),
//   S-05 "아직 수강 중인 트레이너가 없어요."·[링크 열기]·칸 "링크를 붙여 넣어 주세요"(#63),
//   T-05 "정지 중에는 링크로 프로필이 열리지 않아요"(이슈 11), 안내 "학생 계정에서만 열 수 있어요"(이슈 15), "준비 중이에요"(이슈 9).
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(화면을 찾는 방법·외부 경계). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// 링크 주소(C-01, 팀장 결정 (2)): `vocals://t/<link_slug>`는 expo-router가 앱 경로 `/t/<link_slug>`로 연다
//   (Expo Go `exps://<터널 주소>/--/t/<link_slug>`도 같은 경로). 앱은 `/t/[slug]` 라우트를 둔다(로그인과 관계없이 열린다).
//   테스트는 처음 켜기를 `initialUrl: "/t/<slug>"`, 앱이 켜진 뒤 열기를 `router.push("/t/<slug>")`로 흉내 낸다.
// 링크 형식 규칙: @vocals/shared `trainerLinkUrl`·`findTrainerLinkSlug`(supabase/tests/acceptance/81-shared-rules.test.ts).
// 서버 함수: supabase-js `functions.invoke("join-trainer-link", { body: { link_slug } })`. body에는 link_slug만 넣는다
//   (트레이너 id·source·pilot_free를 보내지 않는다, erd 3장). 계약은 supabase/tests/acceptance/81-fixture.ts 머리말.
//   응답: 200 { ok: true, result: "created" | "already_enrolled" } / 4xx { ok: false, error: <코드> }.
//   대역은 서버처럼 판정하고 created면 enrollments 표에 한 줄을 더한다. 앱은 성공 뒤 내 수강 관계를 다시 읽는다(S-03 → S-04).
// 가입(링크 진입 C-05): #79 계약대로 `/signup-profile?entry=link&returnTo=…`(79-app.test.tsx) — C-04 없이 학생으로 가입.
// 화면 요소
//   - S-01 링크 진입: [시작하기] = role button, 이름 "시작하기". [문의하기] = role button(또는 글자) "문의하기".
//     수강 관계 만들기 실패 안내 = accessibilityRole "alert" 요소, [다시 시도] = role button "다시 시도".
//   - "학생 계정에서만 열 수 있어요" 안내는 Alert.alert(제목·본문) 또는 화면 글자.
//   - S-03: [홈으로] = role button, 이름 "홈으로".
//   - S-05: 칸은 placeholder(또는 label)에 "링크". [링크 열기] = role button "링크 열기".
//     링크 확인 중: [링크 열기]가 disabled·busy이거나 화면에 "확인 중" 글자 또는 로딩('불러오는 중' 라벨).
//     링크 오류: accessibilityRole "alert" 요소(글자는 디자인 아트보드 'S05-link-error'). 경우와 관계없이 같은 글자다.
//   - T-23(트레이너 탭바 "내 정보"): 줄마다 role button. 이름에 "링크 공유"인 줄이 T-05를 연다.
//     다른 줄(screens T-23: 상품·받은 후기·정산 계좌·정산 내역)은 이름에 그 낱말이 든 role button이고 누르면 "준비 중" 안내만.
//     #182부터 [설정]은 "준비 중"이 아니라 C-07을 연다 — 그 판정은 182-settings-app 완료 조건 1이 한다.
//     #142부터 [프로필 편집]은 "준비 중"이 아니라 T-03을 연다 — 그 판정은 142-app 완료 조건 10·15가 한다.
//   - T-05: 링크 글자 `vocals://t/<내 link_slug>`가 화면에 그대로 보인다. [링크 복사] = role button "링크 복사",
//     [공유하기] = role button "공유하기".
//     복사: expo-clipboard `setStringAsync(링크)`. 아직 설치되지 않았다(개발이 설치한다, 마이너 버전 라이브러리). 테스트는 jest.mock(virtual)으로 대역을 둔다.
//     공유: react-native `Share.share({ message })`. message에 트레이너 이름(trainer_profiles.display_name)·붙여 넣기 안내·링크가 든다.
import * as routerTesting from "expo-router/testing-library";
import type * as ReactNativeModule from "react-native";
import type * as FakeModuleNs from "./63-postgrest-fake";
import type * as LinkFakeModuleNs from "./148-link-fake";
import type { Row, Tables } from "./63-postgrest-fake";

type FakeModule = typeof FakeModuleNs;
type LinkFakeModule = typeof LinkFakeModuleNs;

jest.mock("@supabase/supabase-js", () => mockSupabaseModule());
jest.mock("expo-web-browser", () => mockWebBrowserModule());
jest.mock("expo-auth-session", () => mockAuthSessionModule());
jest.mock("expo-secure-store", () => mockSecureStoreModule());
jest.mock("@react-native-async-storage/async-storage", () => mockAsyncStorageModule());
jest.mock("expo-image-picker", () => mockImagePickerModule(), { virtual: true });
jest.mock("expo-image-manipulator", () => mockImageManipulatorModule(), { virtual: true });
jest.mock("expo-clipboard", () => mockClipboardModule(), { virtual: true });

process.env.TZ = "UTC";

// ---------------------------------------------------------------------------
// 데이터
// ---------------------------------------------------------------------------

const ME = "0f81a0a0-0000-4000-8000-0000000qa081";
const id = (n: number) => `00000000-0000-4081-8081-${String(n).padStart(12, "0")}`;
const SUPPORT_EMAIL = "qa81-help@example.test";
const TEST_SUPABASE_URL = "https://qa81testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa81_test_key";
const EXPO_GO_REDIRECT = "exp://127.0.0.1:8081/--/auth/callback";
const publicUrlOf = (path: string) =>
  `${TEST_SUPABASE_URL}/storage/v1/object/public/profile-images/${path}`;

type Approval = "pending" | "approved" | "rejected" | "suspended";
type TrainerDef = {
  id: string;
  slug: string;
  name: string;
  approval: Approval;
  pilot: boolean;
  /** users.status */
  withdrawn?: boolean;
  /** 1:1 정기권 4회 가격(active 상품 하나) */
  price: number;
};
/** 링크의 트레이너들(link_slug는 generate_link_slug와 같은 모양: 영문 소문자·숫자 12자) */
const T = {
  PILOT: {
    id: id(11),
    slug: "qa81pilot001",
    name: "파일럿 한소리",
    approval: "approved",
    pilot: true,
    price: 160000,
  },
  NORMAL: {
    id: id(12),
    slug: "qa81normal01",
    name: "일반 김코치",
    approval: "approved",
    pilot: false,
    price: 200000,
  },
  PENDING: {
    id: id(13),
    slug: "qa81pending1",
    name: "대기 박코치",
    approval: "pending",
    pilot: true,
    price: 170000,
  },
  REJECTED: {
    id: id(14),
    slug: "qa81reject01",
    name: "거절 최코치",
    approval: "rejected",
    pilot: true,
    price: 180000,
  },
  SUSPENDED: {
    id: id(15),
    slug: "qa81suspend1",
    name: "정지 정코치",
    approval: "suspended",
    pilot: true,
    price: 190000,
  },
  WITHDRAWN: {
    id: id(16),
    slug: "qa81wdtrain1",
    name: "탈퇴 윤코치",
    approval: "approved",
    pilot: true,
    withdrawn: true,
    price: 210000,
  },
} satisfies Record<string, TrainerDef>;
const MISSING_SLUG = "qa81nosuch00";
const MY_SLUG = "qa81me000001";
const MY_TRAINER_NAME = "내이름 코치";
const won = (n: number) => `${n.toLocaleString("en-US")}원`;

const REGIONS: Row[] = [
  [1, "서울특별시", "강남구"],
  [3, "경기도", "성남시"],
].map(([rid, sido, sigungu]) => ({ id: rid, sido, sigungu, created_at: "2026-11-01T00:00:00Z" }));
const GENRES: Row[] = ["발라드", "R&B", "팝"].map((name, i) => ({
  id: i + 1,
  name,
  created_at: "2026-11-01T00:00:00Z",
}));

type World = {
  /** null이면 users 행 없음(가입 전) */
  me: null | { role: "student" | "trainer" | "admin"; status?: "active" | "withdrawn" };
  /** 트레이너 me의 승인 상태 */
  approval?: "approved" | "suspended";
  /** 학생 me의 수강 관계(수강권 없음) */
  enrolled?: { trainer: TrainerDef; source: "marketplace" | "trainer_link"; pilot_free: boolean }[];
};

const EMPTY_TABLES = [
  "user_private_profiles",
  "user_account_records",
  "trainer_business_profiles",
  "group_classes",
  "fixed_schedules",
  "fixed_schedule_slots",
  "enrollments",
  "tickets",
  "payments",
  "lesson_sessions",
  "session_attendees",
  "homeworks",
  "homework_targets",
  "homework_videos",
  "submissions",
  "feedback_comments",
  "videos",
  "notifications",
  "reviews",
  "review_replies",
  "trainer_profile_videos",
  "refund_requests",
  "trainer_genres",
];

function trainerRows(t: TrainerDef) {
  return {
    user: {
      id: t.id,
      role: "trainer",
      nickname: t.name.replace(/\s/g, ""),
      profile_image_url: null,
      status: t.withdrawn ? "withdrawn" : "active",
      created_at: "2026-11-01T00:00:00Z",
    },
    profile: {
      user_id: t.id,
      display_name: t.name,
      bio: `${t.name} 소개글`,
      career: null,
      lesson_place: null,
      region_id: 3,
      link_slug: t.slug,
      approval_status: t.approval,
      is_pilot: t.pilot,
      listed: true,
      approved_at:
        t.approval === "approved" || t.approval === "suspended" ? "2026-11-01T00:00:00Z" : null,
      created_at: "2026-11-01T00:00:00Z",
    },
    product: {
      id: id(100 + Number(t.id.slice(-2))),
      trainer_id: t.id,
      lesson_type: "private",
      ticket_type: "regular",
      session_count: 4,
      price: t.price,
      duration_min: 50,
      active: true,
      created_at: "2026-11-01T00:00:00Z",
    },
  };
}

// RLS는 흉내 내지 않는다(63-postgrest-fake). 볼 수 없는 트레이너의 행도 표에 넣어 둔다:
// 앱이 RLS에만 기대지 않고 승인 상태·탈퇴를 직접 보는지까지 본다(가장 나쁜 경우).
function buildWorld(w: World): Tables {
  const tables: Tables = Object.fromEntries(EMPTY_TABLES.map((t) => [t, [] as Row[]]));
  tables.users = [];
  tables.trainer_profiles = [];
  tables.lesson_products = [];
  tables.regions = REGIONS.map((r) => ({ ...r }));
  tables.genres = GENRES.map((g) => ({ ...g }));
  for (const t of Object.values(T) as TrainerDef[]) {
    const rows = trainerRows(t);
    tables.users.push(rows.user);
    tables.trainer_profiles.push(rows.profile);
    tables.lesson_products.push(rows.product);
  }
  if (w.me) {
    tables.users.push({
      id: ME,
      role: w.me.role,
      nickname: "나의닉네임",
      profile_image_url: null,
      status: w.me.status ?? "active",
      created_at: "2026-12-01T00:00:00Z",
    });
    if (w.me.role === "trainer") {
      tables.trainer_profiles.push({
        user_id: ME,
        display_name: MY_TRAINER_NAME,
        bio: null,
        career: null,
        lesson_place: null,
        region_id: null,
        link_slug: MY_SLUG,
        approval_status: w.approval ?? "approved",
        is_pilot: true,
        listed: true,
        approved_at: "2026-12-02T00:00:00Z",
        created_at: "2026-12-01T00:00:00Z",
      });
    }
    for (const [i, e] of (w.enrolled ?? []).entries())
      (tables.enrollments as Row[]).push({
        id: id(300 + i),
        student_id: ME,
        trainer_id: e.trainer.id,
        source: e.source,
        pilot_free: e.pilot_free,
        created_at: "2026-12-05T00:00:00Z",
      });
  }
  return tables;
}

/** 가입 함수 대역(학생만, 링크 진입 C-05). 실제 판정은 supabase/tests/acceptance/79-signup-function.test.ts */
function mockApplySignup(t: Tables, body: unknown): string | null {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return "invalid_request";
  const uid = mockDoubles().userId;
  if ((t.users ?? []).some((u) => u.id === uid)) return "already_registered";
  if (b.role !== "student") return "invalid_role";
  const nick = typeof b.nickname === "string" ? b.nickname.trim() : "";
  if ([...nick].length < 2 || [...nick].length > 12) return "invalid_nickname";
  const photo = (b.profile_image_url as string | null | undefined) ?? null;
  if (photo !== null && !photo.startsWith(publicUrlOf(`${uid}/`))) return "invalid_profile_image";
  t.users = [
    ...(t.users ?? []),
    {
      id: uid,
      role: "student",
      nickname: nick,
      profile_image_url: photo,
      status: "active",
      created_at: new Date().toISOString(),
    },
  ];
  return null;
}

/** 합류 함수 대역: 서버처럼 판정한다. 실제 판정은 supabase/tests/acceptance/81-join-function.test.ts */
function mockApplyJoin(
  t: Tables,
  body: unknown,
): { status: number; payload: Record<string, unknown> } {
  const fail = (status: number, error: string) => ({ status, payload: { ok: false, error } });
  const uid = mockDoubles().userId;
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== "object" || typeof b.link_slug !== "string")
    return fail(400, "invalid_request");
  const me = (t.users ?? []).find((u) => u.id === uid);
  if (!me || me.role !== "student" || me.status !== "active") return fail(403, "not_student");
  const profile = (t.trainer_profiles ?? []).find((p) => p.link_slug === b.link_slug);
  const owner = profile && (t.users ?? []).find((u) => u.id === profile.user_id);
  if (!profile || profile.approval_status !== "approved" || owner?.status !== "active")
    return fail(404, "link_unavailable");
  if (profile.is_pilot !== true) return fail(400, "not_pilot");
  const exists = (t.enrollments ?? []).some(
    (e) => e.student_id === uid && e.trainer_id === profile.user_id,
  );
  if (exists) return { status: 200, payload: { ok: true, result: "already_enrolled" } };
  t.enrollments = [
    ...(t.enrollments ?? []),
    {
      id: id(400 + (t.enrollments ?? []).length),
      student_id: uid,
      trainer_id: profile.user_id,
      source: "trainer_link",
      pilot_free: true,
      created_at: new Date().toISOString(),
    },
  ];
  return { status: 200, payload: { ok: true, result: "created" } };
}

// ---------------------------------------------------------------------------
// 테스트 대역 (#63·#71·#73과 같은 구조 + functions.invoke(complete-signup)·storage·사진 고르기)
// ---------------------------------------------------------------------------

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
    /** #148: 컬럼 읽기 권한(link_slug)으로 실패한 쿼리 */
    grantViolations: [] as string[],
    /** #148: rpc 호출 */
    rpcCalls: [] as { fn: string; args: unknown }[],
    tables: buildWorld({ me: null }) as Tables,
    userId: ME,
    hold: null as { match: (table: string) => boolean; gate: Deferred } | null,
    failing: null as ((table: string) => boolean) | null,
    failWrite: null as ((table: string, op: string) => string | null) | null,
    writes: [] as { table: string; op: string; payload: unknown }[],
    invokes: [] as { name: string; body: unknown }[],
    invokeHold: null as Deferred | null,
    invokeFail: false,
    /** 다음 join-trainer-link 호출 n번을 연결 오류로 */
    joinFail: 0,
    /** 다음 join-trainer-link 호출 n번을 500(internal)으로 */
    joinServerError: 0,
    clipboard: [] as string[],
    shares: [] as unknown[],
    uploads: [] as { bucket: string; path: string; contentType: string | undefined }[],
    removes: [] as { bucket: string; paths: string[] }[],
    uploadHold: null as Deferred | null,
    uploadFail: false,
    picks: 0,
    secureStore: {} as Record<string, string>,
    asyncStore: {} as Record<string, string>,
    memoryStore: {} as Record<string, string>,
    listeners: new Set<AuthListener>(),
  };
}
type Doubles = ReturnType<typeof createDoubles>;
const DOUBLES_KEY = "__qa81_doubles__";
function mockDoubles(): Doubles {
  const g = globalThis as unknown as Record<string, Doubles | undefined>;
  if (!g[DOUBLES_KEY]) g[DOUBLES_KEY] = createDoubles();
  return g[DOUBLES_KEY] as Doubles;
}
const d = mockDoubles;

function mockSupabaseModule() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createFrom } = require("./63-postgrest-fake") as FakeModule;
  // #148: link_slug 컬럼 읽기 권한·DB 함수 대역(148-link-fake.ts)
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { withColumnGrants, linkRpc } = require("./148-link-fake") as LinkFakeModule;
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
          access_token: "qa81-access-token",
          refresh_token: "qa81-refresh-token",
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
            created_at: "2026-12-10T00:00:00Z",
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
      const from = withColumnGrants(
        createFrom(() => mockDoubles().tables, {
          before: async (table) => {
            const hold = mockDoubles().hold;
            if (hold && hold.match(table)) await hold.gate.promise;
          },
          fail: (table) => Boolean(mockDoubles().failing?.(table)),
          onWrite: (table, op, payload) => void mockDoubles().writes.push({ table, op, payload }),
          applyWrites: true,
          failWrite: (table, op) => mockDoubles().failWrite?.(table, op) ?? null,
        }),
        () => mockDoubles().tables,
        (v) => void mockDoubles().grantViolations.push(v),
      );
      const bucketApi = (bucket: string) => ({
        upload: async (path: string, _body: unknown, opts?: { contentType?: string }) => {
          const st = mockDoubles();
          st.uploads.push({ bucket, path, contentType: opts?.contentType });
          if (st.uploadHold) await st.uploadHold.promise;
          if (st.uploadFail)
            return {
              data: null,
              error: {
                name: "StorageApiError",
                message: "QA 대역: 업로드 실패",
                statusCode: "500",
              },
            };
          return { data: { path, id: id(900), fullPath: `${bucket}/${path}` }, error: null };
        },
        getPublicUrl: (path: string) => ({
          data: { publicUrl: `${url}/storage/v1/object/public/${bucket}/${path}` },
        }),
        remove: async (paths: string[]) => {
          mockDoubles().removes.push({ bucket, paths });
          return { data: paths.map((name) => ({ name })), error: null };
        },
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
                  id: "qa81",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa81testref.supabase.co/auth/v1/authorize?provider=kakao",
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
        storage: { from: bucketApi },
        // #148: link_slug는 DB 함수로만 읽는다(find_trainer_by_link_slug·my_trainer_link_slug). 그 밖의 rpc는 PGRST202
        rpc: linkRpc({
          tables: () => mockDoubles().tables,
          caller: async () =>
            ((await read()) as { user?: { id?: string } } | null)?.user?.id ?? null,
          onCall: (c) => void mockDoubles().rpcCalls.push(c),
          before: async () => {
            const hold = mockDoubles().hold;
            // 트레이너 찾기를 붙잡는 기존 판정(trainer_profiles 읽기)은 함수 호출에도 그대로 건다
            if (hold && hold.match("trainer_profiles")) await hold.gate.promise;
          },
          fail: () => Boolean(mockDoubles().failing?.("trainer_profiles")),
        }),
        functions: {
          invoke: async (name: string, opts?: { body?: unknown }) => {
            const st = mockDoubles();
            st.invokes.push({ name, body: opts?.body });
            if (st.invokeHold) await st.invokeHold.promise;
            const httpError = (status: number, code: string) => ({
              data: null,
              error: {
                name: "FunctionsHttpError",
                message: "Edge Function returned a non-2xx status code",
                context: { status, json: async () => ({ ok: false, error: code }) },
              },
            });
            if (st.invokeFail)
              return {
                data: null,
                error: {
                  name: "FunctionsFetchError",
                  message: "Failed to send a request to the Edge Function",
                },
              };
            if (name === "join-trainer-link") {
              if (st.joinFail > 0) {
                st.joinFail -= 1;
                return {
                  data: null,
                  error: {
                    name: "FunctionsFetchError",
                    message: "Failed to send a request to the Edge Function",
                  },
                };
              }
              if (st.joinServerError > 0) {
                st.joinServerError -= 1;
                return httpError(500, "internal");
              }
              const r = mockApplyJoin(st.tables, opts?.body);
              if (r.status !== 200) return httpError(r.status, String(r.payload.error));
              return { data: r.payload, error: null };
            }
            if (name !== "complete-signup") return httpError(404, "not_found");
            const failure = mockApplySignup(st.tables, opts?.body);
            if (failure) return httpError(failure === "already_registered" ? 409 : 400, failure);
            return { data: { ok: true }, error: null };
          },
        },
      };
    },
  };
}
function mockImagePickerModule() {
  const granted = { status: "granted", granted: true, canAskAgain: true, expires: "never" };
  return {
    requestMediaLibraryPermissionsAsync: async () => granted,
    getMediaLibraryPermissionsAsync: async () => granted,
    useMediaLibraryPermissions: () => [granted, async () => granted, async () => granted],
    launchImageLibraryAsync: async () => {
      mockDoubles().picks += 1;
      return {
        canceled: false,
        assets: [
          {
            uri: "file:///qa81/picked.heic",
            width: 3024,
            height: 4032,
            mimeType: "image/heic",
            fileName: "IMG_0081.HEIC",
            fileSize: 3_100_000,
            type: "image",
          },
        ],
      };
    },
    MediaTypeOptions: { Images: "Images", All: "All", Videos: "Videos" },
    PermissionStatus: { GRANTED: "granted", DENIED: "denied", UNDETERMINED: "undetermined" },
  };
}
function mockImageManipulatorModule() {
  const saved = { uri: "file:///qa81/resized.jpg", width: 768, height: 1024 };
  const context = {
    resize: () => context,
    rotate: () => context,
    crop: () => context,
    renderAsync: async () => ({
      saveAsync: async () => saved,
      width: saved.width,
      height: saved.height,
    }),
  };
  return {
    manipulateAsync: async () => saved,
    SaveFormat: { JPEG: "jpeg", PNG: "png", WEBP: "webp" },
    ImageManipulator: { manipulate: () => context },
    useImageManipulator: () => context,
  };
}
function mockWebBrowserModule() {
  return {
    openAuthSessionAsync: async (_url: string, redirect?: string | null) => ({
      type: "success",
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa81-auth-code`,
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
// 앱 켜기·화면 읽기 (#63·#73과 같은 방법)
// ---------------------------------------------------------------------------
function mockClipboardModule() {
  return {
    setStringAsync: async (text: string) => {
      mockDoubles().clipboard.push(text);
      return true;
    },
    setString: (text: string) => void mockDoubles().clipboard.push(text),
    getStringAsync: async () => mockDoubles().clipboard[mockDoubles().clipboard.length - 1] ?? "",
    hasStringAsync: async () => mockDoubles().clipboard.length > 0,
  };
}

// 앱 켜기·화면 읽기 (#63·#73과 같은 방법)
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

async function startApp(initialUrl = "/") {
  await stopApp();
  jest.resetModules();
  for (const [name, mod] of sharedLibs) jest.doMock(name, () => mod);
  const router = await routerTesting.renderRouter("./app", { initialUrl });
  // resetModules 뒤 앱이 "expo"를 다시 읽으면 expo/src/winter/runtime.native가 전역 fetch를
  // expo/fetch로 다시 설치해 대역을 덮는다(jest-expo의 expo/fetch 대역은 arrayBuffer가 없다).
  // 앱을 띄운 뒤 파일 읽기 대역을 다시 건다.
  installFileFetch();
  jest.spyOn(sharedRN.Alert, "alert").mockImplementation(() => undefined);
  jest.spyOn(sharedRN.Share, "share").mockImplementation(async (content) => {
    mockDoubles().shares.push(content);
    return { action: "sharedAction", activityType: undefined };
  });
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
const own = (n: Node) =>
  n.children
    .filter((c): c is string => typeof c === "string")
    .join("")
    .trim();
/** 글자가 정확히 text인 보이는 요소 */
function exactText(app: App, text: string): Node[] {
  return allNodes(app).filter((n) => own(n) === text);
}
async function pressText(app: App, text: string) {
  await app.lib.waitFor(() => expect(exactText(app, text).length).toBeGreaterThan(0), {
    timeout: 3000,
  });
  const nodes = exactText(app, text);
  await press(app, nodes[nodes.length - 1]);
}
function isDisabled(node: unknown): boolean {
  for (let n: Node | null = node as Node; n; n = n.parent) {
    const st = n.props.accessibilityState as { disabled?: boolean; busy?: boolean } | undefined;
    if (st?.disabled || st?.busy) return true;
    if (n.props.disabled === true || n.props["aria-disabled"] === true) return true;
  }
  return false;
}
const buttons = (app: App, name: RegExp) => app.screen.queryAllByRole("button", { name });
const enabled = (app: App, name: RegExp) => buttons(app, name).filter((b) => !isDisabled(b));
async function pressButton(app: App, name: RegExp) {
  await app.lib.waitFor(() => expect(enabled(app, name).length).toBeGreaterThan(0), {
    timeout: 3000,
  });
  await press(app, enabled(app, name)[0]);
}
/** label(accessibilityLabel) 또는 placeholder로 찾은 TextInput */
function input(app: App, label: RegExp): Node | null {
  const found = allNodes(app).filter(
    (n) =>
      n.type === "TextInput" &&
      (label.test(String(n.props.accessibilityLabel ?? "")) ||
        label.test(String(n.props["aria-label"] ?? "")) ||
        label.test(String(n.props.placeholder ?? ""))),
  );
  return found[0] ?? null;
}
async function findInput(app: App, label: RegExp): Promise<Node> {
  await app.lib.waitFor(() => expect(input(app, label)).not.toBeNull(), { timeout: 3000 });
  return input(app, label) as Node;
}
async function type(app: App, label: RegExp, value: string) {
  const node = await findInput(app, label);
  await app.lib.fireEvent.changeText(node as never, value);
  await flush(app);
}
const alerts = (app: App) => app.screen.queryAllByRole("alert");
const pathname = (app: App) => app.router.getPathname();
const LOADING_LABEL = "불러오는 중";
const loadingShown = (app: App) => app.screen.queryAllByLabelText(LOADING_LABEL).length > 0;

// 문구(문서·기존 인수 테스트에 있는 것만)
const KAKAO_LABEL = "카카오로 시작하기";
const C04_TRAINER = "트레이너로 가입 신청";
const NICK = /닉네임/;
const FINISH = /완료|가입|시작|다음/;
const S01 = {
  products: "레슨 상품",
  choose: /^상품 고르기$/,
  unavailable: "지금은 볼 수 없는 프로필이에요",
  start: /^시작하기$/,
  ask: /^문의하기$/,
};
const S03_WAITING = "트레이너가 일정을 입력하면 알려 드려요";
const HOME = /^홈으로$/;
const S04 = { waitingLead: "수강을 시작했어요.", badge: "일정 대기" };
const S05 = {
  lead: "아직 수강 중인 트레이너가 없어요.",
  input: /링크/,
  open: /^링크 열기$/,
};
const STUDENT_ONLY = "학생 계정에서만 열 수 있어요";
const T05_SUSPENDED = "정지 중에는 링크로 프로필이 열리지 않아요";
const T23_SHARE = /링크 공유/;
// #142: /프로필/(프로필 편집)은 T-03을 열므로 "준비 중" 줄에서 뺀다(142-app 완료 조건 10).
// #182: /설정/은 C-07을 열므로 뺀다(182-settings-app 완료 조건 1).
const T23_OTHERS = [/상품/, /후기/, /정산 계좌/, /정산 내역/];
const COPY = /^링크 복사$/;
const SHARE = /^공유하기$/;
const RETRY = /^다시 시도$/;
const LOGOUT = /^로그아웃$/;
const linkOf = (slug: string) => `vocals://t/${slug}`;

const alertCalls = () =>
  ((sharedRN.Alert.alert as unknown as jest.Mock).mock?.calls ?? []).map((c: unknown[]) =>
    c.filter((x) => typeof x === "string").join("\n"),
  );
const preparingCount = (app: App) =>
  alertCalls().filter((s: string) => /준비 중/.test(s)).length +
  (allText(app).match(/준비 중이에요/g) ?? []).length;
const studentOnlyShown = (app: App) =>
  alertCalls().some((s: string) => s.includes(STUDENT_ONLY)) || allText(app).includes(STUDENT_ONLY);
const tab = (app: App, label: string) => app.screen.queryAllByRole("tab", { name: label })[0];
const joinBodies = () =>
  d()
    .invokes.filter((i) => i.name === "join-trainer-link")
    .map((i) => i.body as Record<string, unknown>);
const signupBodies = () =>
  d()
    .invokes.filter((i) => i.name === "complete-signup")
    .map((i) => i.body as Record<string, unknown>);
function nodeText(n: Node): string {
  const parts: string[] = [];
  const walk = (x: Node | string) => {
    if (typeof x === "string") parts.push(x);
    else x.children.forEach(walk);
  };
  walk(n);
  return parts.join("").trim();
}
const alertTexts = (app: App) => alerts(app).map((a) => nodeText(a as unknown as Node));

/** 로그인하지 않은 채로 앱을 켠다(주소 initialUrl) */
async function openLoggedOut(initialUrl: string, world: World = { me: null }) {
  d().tables = buildWorld(world);
  d().userId = ME;
  return startApp(initialUrl);
}
/** C-02에서 카카오로 로그인한다(world의 me가 그 계정) */
async function login(world: World) {
  d().tables = buildWorld(world);
  d().userId = ME;
  const app = await startApp("/");
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
  return app;
}
async function loginStudent(world: Omit<World, "me"> = {}) {
  const app = await login({ me: { role: "student" }, ...world });
  // 학생 홈 탭(S-04·S-05). 수강 관계가 없으면 S-05가 보일 때까지 기다린다(링크 붙여 넣기 칸)
  await app.lib.waitFor(() => expect(pathname(app)).toBe("/home"), { timeout: 3000 });
  if (!world.enrolled?.length) await app.screen.findByText(S05.lead, {}, { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  return app;
}
async function loginTrainer(approval: "approved" | "suspended" = "approved") {
  const app = await login({ me: { role: "trainer" }, approval });
  await app.screen.findByRole("tab", { name: "학생" }, { timeout: 3000 });
  return app;
}
/** 앱이 켜진 뒤 주소를 연다. testRouter.push와 달리 도착한 주소를 단정하지 않는다(앱이 다른 화면으로 보낼 수 있다) */
async function openRoute(app: App, url: string) {
  const { router } = sharedLibs.get("expo-router") as { router: { push: (href: string) => void } };
  await app.lib.act(async () => {
    router.push(url);
  });
  await flush(app);
}
/** S-01 링크 진입이 보일 때까지(트레이너 이름) */
async function waitProfile(app: App, t: TrainerDef) {
  await app.lib.waitFor(() => expect(allText(app)).toContain(t.name), { timeout: 3000 });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
async function waitS03(app: App) {
  await app.lib.waitFor(() => expect(buttons(app, HOME).length).toBeGreaterThan(0), {
    timeout: 3000,
  });
  expect(allText(app)).toContain(S03_WAITING);
}
function expectPilotLinkEntry(app: App) {
  expect(enabled(app, S01.start)).toHaveLength(1);
  expect(buttons(app, S01.ask).length + exactText(app, "문의하기").length).toBeGreaterThan(0);
  const text = allText(app);
  expect(text).not.toContain(S01.products);
  expect(text).not.toContain(won(T.PILOT.price));
  expect(buttons(app, S01.choose)).toHaveLength(0);
}
async function expectUnavailable(app: App, t?: TrainerDef) {
  await app.lib.waitFor(() => expect(allText(app)).toContain(S01.unavailable), { timeout: 3000 });
  expect(buttons(app, S01.start)).toHaveLength(0);
  if (t) {
    expect(allText(app)).not.toContain(t.name);
    expect(allText(app)).not.toContain(won(t.price));
  }
}
/** C-05 마치는 버튼(#79 계약: 이름에 완료·가입·시작·다음). 뒤에 깔린 S-01 [시작하기]는 고르지 않는다 */
async function pressFinish(app: App) {
  const pick = () => {
    const all = enabled(app, FINISH);
    const notStart = all.filter((b) => !S01.start.test(nodeText(b as unknown as Node)));
    return notStart[notStart.length - 1] ?? all[all.length - 1];
  };
  await app.lib.waitFor(() => expect(pick()).toBeTruthy(), { timeout: 3000 });
  await press(app, pick());
}
/** S-05 칸에 글을 넣고 [링크 열기] */
async function pasteAndOpen(app: App, text: string) {
  await type(app, S05.input, text);
  await pressButton(app, S05.open);
}
/** 트레이너: 내 정보 탭 → T-23 */
async function toT23(app: App) {
  await press(app, tab(app, "내 정보"));
  await app.lib.waitFor(() => expect(buttons(app, T23_SHARE).length).toBeGreaterThan(0), {
    timeout: 3000,
  });
}
async function toT05(app: App) {
  await toT23(app);
  await pressButton(app, T23_SHARE);
}

// ---------------------------------------------------------------------------

jest.setTimeout(30_000);

function installFileFetch() {
  // 사진 파일 읽기(file: 주소)만 답한다. 그 밖의 주소는 실패(외부 연결 없음)
  globalThis.fetch = (async (input: unknown) => {
    const url =
      typeof input === "string" ? input : String((input as { url?: string })?.url ?? input);
    if (!url.startsWith("file:")) throw new TypeError(`QA 대역: 외부 주소 ${url}`);
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => bytes.buffer,
      blob: async () => ({
        size: bytes.length,
        type: "image/jpeg",
        arrayBuffer: async () => bytes.buffer,
      }),
    } as unknown as Response;
  }) as typeof fetch;
}

const realFetch = globalThis.fetch;
beforeEach(() => {
  (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
  process.env.EXPO_PUBLIC_SUPABASE_URL = TEST_SUPABASE_URL;
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = TEST_PUBLISHABLE_KEY;
  process.env.EXPO_PUBLIC_SUPPORT_EMAIL = SUPPORT_EMAIL;
  installFileFetch();
});
afterEach(async () => {
  d().hold?.gate.resolve();
  d().invokeHold?.resolve();
  await stopApp();
  jest.useRealTimers();
  globalThis.fetch = realFetch;
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.EXPO_PUBLIC_SUPPORT_EMAIL;
  jest.restoreAllMocks();
});

// ===========================================================================
// 9 T-23 내 정보(최소)
// ===========================================================================

describe("#81 완료 조건 9 T-23 내 정보: [링크 공유]만 동작하고 다른 줄은 '준비 중' — TRN-02 (팀장 결정 (7))", () => {
  it("TRN-02 트레이너 탭바 '내 정보'를 누르면 T-23이 열리고 [링크 공유]가 있다", async () => {
    const app = await loginTrainer();
    await toT23(app);
    expect(tab(app, "내 정보")).toBeTruthy();
  });
  it.each(T23_OTHERS.map((r) => [r.source, r] as const))(
    "TRN-02 T-23 '%s' 줄을 누르면 '준비 중이에요' 안내만, T-23에 남는다",
    async (_n, row) => {
      const app = await loginTrainer();
      await toT23(app);
      const candidates = buttons(app, row).filter(
        (b) => !T23_SHARE.test(nodeText(b as unknown as Node)) && !isTab(b),
      );
      expect(candidates.length).toBeGreaterThan(0);
      const before = preparingCount(app);
      await press(app, candidates[0]);
      await app.lib.waitFor(() => expect(preparingCount(app)).toBeGreaterThan(before));
      expect(buttons(app, T23_SHARE).length).toBeGreaterThan(0);
      expect(allText(app)).not.toContain(linkOf(MY_SLUG));
    },
  );
  it("TRN-02 [링크 공유]를 누르면 T-05(내 링크)가 열린다. '준비 중' 안내는 없다", async () => {
    const app = await loginTrainer();
    await toT23(app);
    const before = preparingCount(app);
    await pressButton(app, T23_SHARE);
    await app.lib.waitFor(() => expect(allText(app)).toContain(linkOf(MY_SLUG)), {
      timeout: 3000,
    });
    expect(preparingCount(app)).toBe(before);
  });
});
function isTab(node: unknown): boolean {
  return (node as Node).props.accessibilityRole === "tab" || (node as Node).props.role === "tab";
}

// ===========================================================================
// 10·11 T-05 링크 공유
// ===========================================================================

describe("#81 완료 조건 10 approved 트레이너의 T-05: 링크·[링크 복사]·[공유하기] — TRN-02 (팀장 결정 (1)(2))", () => {
  it("TRN-02 링크 vocals://t/<내 link_slug>가 보인다", async () => {
    const app = await loginTrainer();
    await toT05(app);
    await app.lib.waitFor(() => expect(allText(app)).toContain(linkOf(MY_SLUG)), {
      timeout: 3000,
    });
  });
  it("TRN-02 [링크 복사]는 그 링크를 클립보드에 넣는다(expo-clipboard setStringAsync)", async () => {
    const app = await loginTrainer();
    await toT05(app);
    await pressButton(app, COPY);
    await app.lib.waitFor(() => expect(d().clipboard).toEqual([linkOf(MY_SLUG)]), {
      timeout: 3000,
    });
  });
  it("TRN-02 [공유하기]는 기기 공유 시트(Share.share)를 트레이너 이름·붙여 넣기 안내·링크가 담긴 글로 연다", async () => {
    const app = await loginTrainer();
    await toT05(app);
    await pressButton(app, SHARE);
    await app.lib.waitFor(() => expect(d().shares).toHaveLength(1), { timeout: 3000 });
    const shared = d().shares[0] as { message?: unknown; url?: unknown };
    const message = String(shared.message ?? "");
    expect(message).toContain(MY_TRAINER_NAME);
    expect(message).toContain(linkOf(MY_SLUG));
    expect(message).toMatch(/붙여\s?넣/);
    expect(d().clipboard).toEqual([]);
  });
});

describe("#81 완료 조건 11 suspended 트레이너의 T-05: 링크·복사·공유 없이 안내만 — ADM-02 (팀장 결정 (7))", () => {
  it("ADM-02 '정지 중에는 링크로 프로필이 열리지 않아요'가 보이고, 링크 글자·[링크 복사]·[공유하기]가 없다", async () => {
    const app = await loginTrainer("suspended");
    await toT05(app);
    await app.lib.waitFor(() => expect(allText(app)).toContain(T05_SUSPENDED), { timeout: 3000 });
    expect(allText(app)).not.toContain("vocals://t/");
    expect(buttons(app, COPY)).toHaveLength(0);
    expect(buttons(app, SHARE)).toHaveLength(0);
    expect(d().shares).toEqual([]);
    expect(d().clipboard).toEqual([]);
  });
});

// ===========================================================================
// 12 C-01 링크 진입
// ===========================================================================

describe("#81 완료 조건 12 링크를 열면 로그인 여부와 관계없이 그 트레이너의 S-01(링크 진입) — TRN-02, NFR-05 파일럿 예외", () => {
  it("NFR-05 링크 주소 vocals://t/<slug>와 Expo Go exps://…/--/t/<slug>는 expo-router가 같은 앱 경로 t/<slug>로 연다", () => {
    const { extractExpoPathFromURL, parsePathFromExpoGoLink } = jest.requireActual(
      "expo-router/build/fork/extractPathFromURL",
    ) as {
      extractExpoPathFromURL: (prefixes: string[], url: string) => string;
      parsePathFromExpoGoLink: (url: string) => string;
    };
    const norm = (p: string) => p.replace(/^\/+/, "").replace(/[?#].*$/, "");
    // 앱(scheme vocals)으로 설치된 경우
    expect(norm(extractExpoPathFromURL(["vocals://"], linkOf(T.PILOT.slug)))).toBe(
      `t/${T.PILOT.slug}`,
    );
    // Expo Go(개발 중): expo-router가 Expo Go 링크에서 경로를 꺼내는 방법
    expect(
      norm(parsePathFromExpoGoLink(`exps://qa81-anon-8081.exp.direct/--/t/${T.PILOT.slug}`)),
    ).toBe(`t/${T.PILOT.slug}`);
  });
  it("TRN-02 로그인하지 않은 채 /t/<파일럿 slug>로 켜면 C-02가 아니라 그 트레이너의 S-01", async () => {
    const app = await openLoggedOut(`/t/${T.PILOT.slug}`);
    await waitProfile(app, T.PILOT);
    expect(app.screen.queryAllByRole("button", { name: KAKAO_LABEL })).toHaveLength(0);
    expectPilotLinkEntry(app);
  });
  it("TRN-02 로그인한 학생(S-05)이 링크를 열면 그 트레이너의 S-01 링크 진입", async () => {
    const app = await loginStudent();
    await openRoute(app, `/t/${T.PILOT.slug}`);
    await waitProfile(app, T.PILOT);
    expectPilotLinkEntry(app);
  });
  it("TRN-02 로그인했지만 가입을 끝내지 않은 계정(users 행 없음)이 링크를 열어도 S-01(C-04가 아님)", async () => {
    const app = await login({ me: null });
    await app.screen.findByText(C04_TRAINER, {}, { timeout: 3000 });
    await openRoute(app, `/t/${T.PILOT.slug}`);
    await waitProfile(app, T.PILOT);
    expectPilotLinkEntry(app);
  });
});

// ===========================================================================
// 13 링크 진입 S-01의 모양
// ===========================================================================

describe("#81 완료 조건 13 링크 진입 S-01: 파일럿이면 상품 대신 [문의하기][시작하기], 아니면 일반 S-01 — PLT-02, PLT-07", () => {
  it("PLT-02 파일럿(approved·is_pilot) 링크: 레슨 상품 섹션·가격·[상품 고르기]가 없고 [문의하기][시작하기]가 있다", async () => {
    const app = await openLoggedOut(`/t/${T.PILOT.slug}`);
    await waitProfile(app, T.PILOT);
    expectPilotLinkEntry(app);
  });
  it("PLT-02 파일럿 링크 S-01의 [문의하기]는 '준비 중' 안내만(서버 함수를 부르지 않는다)", async () => {
    const app = await openLoggedOut(`/t/${T.PILOT.slug}`);
    await waitProfile(app, T.PILOT);
    const before = preparingCount(app);
    const ask = buttons(app, S01.ask)[0] ?? exactText(app, "문의하기")[0];
    await press(app, ask);
    await app.lib.waitFor(() => expect(preparingCount(app)).toBeGreaterThan(before));
    expect(d().invokes).toEqual([]);
    expect(allText(app)).toContain(T.PILOT.name);
  });
  it("PLT-07 파일럿이 아닌 트레이너의 링크: 일반 S-01(레슨 상품·가격), [시작하기] 없음", async () => {
    const app = await openLoggedOut(`/t/${T.NORMAL.slug}`);
    await waitProfile(app, T.NORMAL);
    const text = allText(app);
    expect(text).toContain(S01.products);
    expect(text).toContain(won(T.NORMAL.price));
    expect(buttons(app, S01.start)).toHaveLength(0);
  });
  it("PLT-07 트레이너 찾기(S-20)로 연 파일럿 트레이너의 S-01에는 [시작하기]가 없고 레슨 상품이 있다", async () => {
    const app = await loginStudent();
    await press(app, tab(app, "찾기"));
    await pressText(app, T.PILOT.name);
    await waitProfile(app, T.PILOT);
    const text = allText(app);
    expect(text).toContain(S01.products);
    expect(text).toContain(won(T.PILOT.price));
    expect(buttons(app, S01.start)).toHaveLength(0);
  });
});

// ===========================================================================
// 14 볼 수 없는 트레이너
// ===========================================================================

describe("#81 완료 조건 14 볼 수 없는 트레이너의 링크는 S-01 '볼 수 없음' — TRN-02, ADM-02", () => {
  it.each([
    ["없는 slug", MISSING_SLUG, undefined],
    ["승인 전(pending)", T.PENDING.slug, T.PENDING],
    ["거절(rejected)", T.REJECTED.slug, T.REJECTED],
    ["정지(suspended)", T.SUSPENDED.slug, T.SUSPENDED],
    ["탈퇴(users withdrawn, 프로필은 approved·파일럿)", T.WITHDRAWN.slug, T.WITHDRAWN],
  ] as [string, string, TrainerDef | undefined][])(
    "ADM-02 %s → '지금은 볼 수 없는 프로필이에요', 이름·상품·[시작하기] 없음",
    async (_n, slug, t) => {
      const app = await openLoggedOut(`/t/${slug}`);
      await expectUnavailable(app, t);
    },
  );
  it("ADM-02 로그인한 학생이 정지 트레이너의 링크를 열어도 '볼 수 없음'", async () => {
    const app = await loginStudent();
    await openRoute(app, `/t/${T.SUSPENDED.slug}`);
    await expectUnavailable(app, T.SUSPENDED);
  });
});

// ===========================================================================
// 15 트레이너·운영자 계정으로 링크
// ===========================================================================

describe("#81 완료 조건 15 트레이너·운영자 계정으로 링크를 열면 안내 뒤 그 역할의 첫 화면 — AUTH-02", () => {
  it("AUTH-02 트레이너: '학생 계정에서만 열 수 있어요' 안내 → T-06(트레이너 탭), S-01·[시작하기] 없음", async () => {
    const app = await loginTrainer();
    await openRoute(app, `/t/${T.PILOT.slug}`);
    await app.lib.waitFor(() => expect(studentOnlyShown(app)).toBe(true), { timeout: 3000 });
    await app.lib.waitFor(() => expect(tab(app, "학생")).toBeTruthy(), { timeout: 3000 });
    expect(buttons(app, S01.start)).toHaveLength(0);
    expect(allText(app)).not.toContain(T.PILOT.name);
    expect(joinBodies()).toEqual([]);
  });
  it("AUTH-02 운영자: 안내 → 운영자 첫 화면('준비 중' 자리 표시, [로그아웃]), S-01 없음", async () => {
    const app = await login({ me: { role: "admin" } });
    await app.screen.findByRole("button", { name: LOGOUT }, { timeout: 3000 });
    await openRoute(app, `/t/${T.PILOT.slug}`);
    await app.lib.waitFor(() => expect(studentOnlyShown(app)).toBe(true), { timeout: 3000 });
    await app.lib.waitFor(
      () => expect(app.screen.queryAllByRole("button", { name: LOGOUT }).length).toBeGreaterThan(0),
      { timeout: 3000 },
    );
    expect(buttons(app, S01.start)).toHaveLength(0);
    expect(allText(app)).not.toContain(T.PILOT.name);
    expect(joinBodies()).toEqual([]);
  });
});

// ===========================================================================
// 16 로그인한 학생의 [시작하기]
// ===========================================================================

describe("#81 완료 조건 16 로그인한 학생이 [시작하기] → 수강 관계 → S-03, 이미 있으면 S-04 — PLT-02", () => {
  it("PLT-02 join-trainer-link를 한 번, body는 { link_slug }뿐이다 → S-03", async () => {
    const app = await loginStudent();
    await openRoute(app, `/t/${T.PILOT.slug}`);
    await waitProfile(app, T.PILOT);
    await pressButton(app, S01.start);
    await waitS03(app);
    expect(joinBodies()).toEqual([{ link_slug: T.PILOT.slug }]);
    expect(signupBodies()).toEqual([]);
    expect(d().tables.enrollments).toHaveLength(1);
  });
  it("PLT-02 수강 관계 쓰기는 서버 함수로만 한다(앱이 enrollments·tickets에 직접 쓰지 않는다)", async () => {
    const app = await loginStudent();
    await openRoute(app, `/t/${T.PILOT.slug}`);
    await waitProfile(app, T.PILOT);
    await pressButton(app, S01.start);
    await waitS03(app);
    expect(d().writes.filter((w) => ["enrollments", "tickets"].includes(w.table))).toEqual([]);
  });
  it("PLT-02 이미 그 트레이너와 수강 관계가 있으면(marketplace) S-03이 아니라 S-04(홈)로 간다", async () => {
    const app = await loginStudent({
      enrolled: [{ trainer: T.PILOT, source: "marketplace", pilot_free: false }],
    });
    await openRoute(app, `/t/${T.PILOT.slug}`);
    await waitProfile(app, T.PILOT);
    await pressButton(app, S01.start);
    await app.lib.waitFor(() => expect(pathname(app)).toBe("/home"), { timeout: 3000 });
    expect(buttons(app, HOME)).toHaveLength(0);
    expect(app.screen.queryAllByText(S05.lead)).toHaveLength(0);
    expect(d().tables.enrollments).toEqual([
      expect.objectContaining({ trainer_id: T.PILOT.id, source: "marketplace", pilot_free: false }),
    ]);
  });
});

// ===========================================================================
// 17·18 로그인하지 않은 사람의 [시작하기]
// ===========================================================================

describe("#81 완료 조건 17 로그인하지 않았으면 C-02 → (가입 전이면 C-05) → 다시 누르지 않아도 수강 관계·S-03 — AUTH-02, PLT-02", () => {
  async function startLoggedOut(world: World) {
    const app = await openLoggedOut(`/t/${T.PILOT.slug}`, world);
    await waitProfile(app, T.PILOT);
    await pressButton(app, S01.start);
    // C-02
    const kakao = await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 });
    expect(joinBodies()).toEqual([]);
    return { app, kakao };
  }
  it("AUTH-02 [시작하기]를 누르면 C-02로 가고, 서버 함수는 아직 부르지 않는다", async () => {
    await startLoggedOut({ me: null });
  });
  it("AUTH-02 PLT-02 가입 전 계정: 로그인 → C-05(C-04 없이, 학생 가입) → 가입이 끝나면 합류를 한 번 부르고 S-03", async () => {
    const { app, kakao } = await startLoggedOut({ me: null });
    await press(app, kakao);
    await findInput(app, NICK);
    expect(exactText(app, C04_TRAINER)).toHaveLength(0);
    await type(app, NICK, "링크고래");
    await pressFinish(app);
    await waitS03(app);
    expect(signupBodies()).toHaveLength(1);
    expect(signupBodies()[0]?.role).toBe("student");
    expect(joinBodies()).toEqual([{ link_slug: T.PILOT.slug }]);
    // 가입 다음에 합류(순서)
    const names = d().invokes.map((i) => i.name);
    expect(names.indexOf("complete-signup")).toBeLessThan(names.indexOf("join-trainer-link"));
    expect(allText(app)).toContain(T.PILOT.name);
  });
  it("AUTH-02 PLT-02 이미 가입한 학생: 로그인 → C-05 없이(가입 함수 없음) 바로 합류 → S-03", async () => {
    const { app, kakao } = await startLoggedOut({ me: { role: "student" } });
    await press(app, kakao);
    await waitS03(app);
    expect(signupBodies()).toEqual([]);
    expect(input(app, NICK)).toBeNull();
    expect(joinBodies()).toEqual([{ link_slug: T.PILOT.slug }]);
  });
  it("AUTH-02 트레이너 계정으로 로그인하면 합류하지 않고 '학생 계정에서만 열 수 있어요' 안내 → T-06", async () => {
    const { app, kakao } = await startLoggedOut({ me: { role: "trainer" }, approval: "approved" });
    await press(app, kakao);
    await app.lib.waitFor(() => expect(studentOnlyShown(app)).toBe(true), { timeout: 3000 });
    await app.lib.waitFor(() => expect(tab(app, "학생")).toBeTruthy(), { timeout: 3000 });
    expect(joinBodies()).toEqual([]);
    expect(buttons(app, HOME)).toHaveLength(0);
  });
});

describe("#81 완료 조건 18 가입은 됐는데 수강 관계 만들기가 실패하면 S-01에 오류와 [다시 시도] — PLT-02", () => {
  it("PLT-02 합류 실패(연결 오류) → S-01에 alert·[다시 시도], 가입은 남는다 → [다시 시도]로 S-03", async () => {
    const app = await openLoggedOut(`/t/${T.PILOT.slug}`, { me: null });
    await waitProfile(app, T.PILOT);
    await pressButton(app, S01.start);
    await press(
      app,
      await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 }),
    );
    await findInput(app, NICK);
    await type(app, NICK, "링크고래");
    d().joinFail = 1;
    await pressFinish(app);
    await app.lib.waitFor(() => expect(alerts(app).length).toBeGreaterThan(0), { timeout: 3000 });
    expect(enabled(app, RETRY).length).toBeGreaterThan(0);
    expect(allText(app)).toContain(T.PILOT.name);
    expect(buttons(app, HOME)).toHaveLength(0);
    // 가입은 끝난 상태로 남는다
    expect(signupBodies()).toHaveLength(1);
    expect((d().tables.users ?? []).some((u) => u.id === ME && u.role === "student")).toBe(true);
    expect(d().tables.enrollments).toEqual([]);
    await pressButton(app, RETRY);
    await waitS03(app);
    expect(joinBodies()).toHaveLength(2);
    expect(signupBodies()).toHaveLength(1);
    expect(d().tables.enrollments).toHaveLength(1);
  });
  it("PLT-02 서버가 거절해도(500) 같은 오류 안내·[다시 시도]이고, 다시 시도로 S-03", async () => {
    const app = await loginStudent();
    await openRoute(app, `/t/${T.PILOT.slug}`);
    await waitProfile(app, T.PILOT);
    d().joinServerError = 1;
    await pressButton(app, S01.start);
    await app.lib.waitFor(() => expect(alerts(app).length).toBeGreaterThan(0), { timeout: 3000 });
    expect(buttons(app, HOME)).toHaveLength(0);
    await pressButton(app, RETRY);
    await waitS03(app);
  });
});

// ===========================================================================
// 19 S-03 파일럿 시작 완료
// ===========================================================================

describe("#81 완료 조건 19 S-03(파일럿): 트레이너 이름·일정 대기 안내·[홈으로]만 — PAY-05, PLT-03", () => {
  async function toS03() {
    const app = await loginStudent();
    await openRoute(app, `/t/${T.PILOT.slug}`);
    await waitProfile(app, T.PILOT);
    await pressButton(app, S01.start);
    await waitS03(app);
    return app;
  }
  it("PAY-05 트레이너 이름, '트레이너가 일정을 입력하면 알려 드려요', [홈으로]가 있다", async () => {
    const app = await toS03();
    const text = allText(app);
    expect(text).toContain(T.PILOT.name);
    expect(text).toContain(S03_WAITING);
    expect(enabled(app, HOME)).toHaveLength(1);
  });
  it("PLT-03 수강권 요약(정기권·일회권·횟수·가격·유효기간)이 없다", async () => {
    const app = await toS03();
    const text = allText(app);
    expect(text).not.toMatch(/정기권|일회권|유효기간|남은\s?\d|\d+회/);
    expect(text).not.toContain(won(T.PILOT.price));
  });
  // #84 완료 조건 31(CHAT-03): 파일럿 S-03에 "일정이 정해지면 단체 채팅방에도 들어가요" 안내(문구는 디자인).
  // 디자인 문구가 정해지지 않아 "단체 채팅방"이 든 안내 한 줄로 본다. (#81 때는 "단체 채팅방 안내가 없다"였다)
  it("#84 31 CHAT-03 일정이 정해지면 단체 채팅방에 들어간다는 안내가 보인다", async () => {
    const app = await toS03();
    const text = allText(app);
    expect(text).toMatch(/단체 채팅방/);
    expect(text).toMatch(/일정/);
  });
  it("PAY-05 [홈으로]를 누르면 S-04(홈, S-05 아님)", async () => {
    const app = await toS03();
    await pressButton(app, HOME);
    await app.lib.waitFor(() => expect(pathname(app)).toBe("/home"), { timeout: 3000 });
    await app.lib.waitFor(() => expect(exactText(app, S04.badge).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    expect(app.screen.queryAllByText(S05.lead)).toHaveLength(0);
    expect(allText(app)).toContain(T.PILOT.name);
  });
});

// ===========================================================================
// 20 S-04 '일정 대기'(수강권 없는 수강 관계)
// ===========================================================================

describe("#81 완료 조건 20 수강권 없는 수강 관계만 있는 학생의 홈은 S-04 '일정 대기' — PAY-05 (팀장 결정 (6))", () => {
  it("PAY-05 로그인하면 S-04: '수강을 시작했어요.', 카드에 트레이너 이름과 '일정 대기' 배지, 수강권 이름 없음", async () => {
    const app = await login({
      me: { role: "student" },
      enrolled: [{ trainer: T.PILOT, source: "trainer_link", pilot_free: true }],
    });
    await app.lib.waitFor(() => expect(exactText(app, S04.badge).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    const text = allText(app);
    expect(text).toContain(S04.waitingLead);
    expect(text).toContain(T.PILOT.name);
    expect(text).not.toMatch(/정기권|일회권/);
    expect(app.screen.queryAllByText(S05.lead)).toHaveLength(0);
    expect(app.screen.queryAllByText(/홈을 불러오지 못했어요/)).toHaveLength(0);
  });
  it("PAY-05 수강권 없는 수강 관계가 둘이면 카드도 둘(트레이너마다 이름·'일정 대기')", async () => {
    const app = await login({
      me: { role: "student" },
      enrolled: [
        { trainer: T.PILOT, source: "trainer_link", pilot_free: true },
        { trainer: T.NORMAL, source: "marketplace", pilot_free: false },
      ],
    });
    await app.lib.waitFor(() => expect(exactText(app, S04.badge).length).toBe(2), {
      timeout: 3000,
    });
    const text = allText(app);
    expect(text).toContain(T.PILOT.name);
    expect(text).toContain(T.NORMAL.name);
  });
});

// ===========================================================================
// 21·22 S-05 링크 붙여 넣기
// ===========================================================================

describe("#81 완료 조건 21 S-05에 링크가 든 글을 넣고 [링크 열기] → 링크 확인 중 → S-01 링크 진입 — TRN-02, MKT-01", () => {
  it("MKT-01 앞뒤에 다른 글이 있어도: 확인 중에는 [링크 열기]를 누를 수 없고(또는 '확인 중'), 끝나면 파일럿 S-01 링크 진입", async () => {
    const app = await loginStudent();
    const gate = deferred();
    d().hold = { match: (table) => table === "trainer_profiles" || table === "users", gate };
    await pasteAndOpen(
      app,
      `${T.PILOT.name} 트레이너의 보컬 레슨이에요.\n앱 홈의 링크 붙여 넣기 칸에 붙여 넣어 주세요.\n${linkOf(T.PILOT.slug)} 감사합니다`,
    );
    const checking =
      /확인 중/.test(allText(app)) ||
      loadingShown(app) ||
      (buttons(app, S05.open).length > 0 && buttons(app, S05.open).every((b) => isDisabled(b)));
    expect(checking).toBe(true);
    gate.resolve();
    d().hold = null;
    await waitProfile(app, T.PILOT);
    expectPilotLinkEntry(app);
  });
  it("MKT-01 링크가 여럿이면 처음 것: 일반 트레이너 링크가 먼저면 일반 S-01", async () => {
    const app = await loginStudent();
    await pasteAndOpen(app, `${linkOf(T.NORMAL.slug)}\n${linkOf(T.PILOT.slug)}`);
    await waitProfile(app, T.NORMAL);
    expect(allText(app)).not.toContain(T.PILOT.name);
    expect(buttons(app, S01.start)).toHaveLength(0);
  });
  it("TRN-02 S-05로 연 파일럿 S-01에서 [시작하기] → S-03(13·16과 같음)", async () => {
    const app = await loginStudent();
    await pasteAndOpen(app, `${linkOf(T.PILOT.slug)} ${linkOf(T.NORMAL.slug)}`);
    await waitProfile(app, T.PILOT);
    await pressButton(app, S01.start);
    await waitS03(app);
    expect(joinBodies()).toEqual([{ link_slug: T.PILOT.slug }]);
  });
});

describe("#81 완료 조건 22 형식이 맞지 않는 글·볼 수 없는 트레이너의 링크는 같은 '링크 오류', 화면이 바뀌지 않는다 — TRN-02", () => {
  const CASES: [string, string][] = [
    ["링크 없는 글", "트레이너 한소리예요"],
    ["다른 주소", "https://vocals.example/t/qa81pilot001"],
    ["다른 경로", "vocals://trainer/qa81pilot001"],
    ["없는 slug", linkOf(MISSING_SLUG)],
    ["승인 전", linkOf(T.PENDING.slug)],
    ["거절", linkOf(T.REJECTED.slug)],
    ["정지", linkOf(T.SUSPENDED.slug)],
    ["탈퇴", linkOf(T.WITHDRAWN.slug)],
  ];
  it.each(CASES)(
    "TRN-02 %s → 링크 오류(alert), S-05에 남고 서버 함수를 부르지 않는다",
    async (_n, text) => {
      const app = await loginStudent();
      await pasteAndOpen(app, text);
      await app.lib.waitFor(() => expect(alerts(app).length).toBeGreaterThan(0), { timeout: 3000 });
      expect(pathname(app)).toBe("/home");
      expect(app.screen.queryAllByText(S05.lead).length).toBeGreaterThan(0);
      expect(buttons(app, S01.start)).toHaveLength(0);
      expect(allText(app)).not.toContain(S01.unavailable);
      expect(d().invokes).toEqual([]);
    },
  );
  it("TRN-02 모든 경우의 링크 오류 글자가 같다(형식 오류와 볼 수 없는 트레이너를 구분하지 않는다)", async () => {
    const seen: string[] = [];
    for (const [, text] of CASES) {
      // 한 it 안에서 여러 번 로그인한다. 대역(세션 저장소 포함)은 beforeEach에서만 새로 만들어지므로
      // 반복마다 앱을 내리고 대역을 새로 만든다(이전 세션이 남으면 앱이 바로 S-05로 열린다)
      await stopApp();
      (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
      const app = await loginStudent();
      await pasteAndOpen(app, text);
      await app.lib.waitFor(() => expect(alerts(app).length).toBeGreaterThan(0), {
        timeout: 3000,
      });
      seen.push(alertTexts(app).join("\n"));
    }
    expect(seen[0]?.length).toBeGreaterThan(0);
    expect(new Set(seen).size).toBe(1);
  });
});

// ===========================================================================
// 판정 보강(개발 뒤 QA): 화면 스택·역할 안내·합류 뒤 다시 읽기
// 근거: docs/design.md 5장 "#81 합류 흐름 전환"(S-03은 스택 reset, C-01 학생 계정 전용은 역할 첫 화면으로 replace),
//   팀장 결정 2026-12-11 (4)(가입 뒤 자동 합류), 완료 조건 15·17·19
// ===========================================================================

type NavState = { index?: number; routes: { name: string; state?: NavState }[] };
/** 지금 화면 스택에 쌓인 모든 화면 이름(중첩 포함) */
function stackNames(app: App): string[] {
  const out: string[] = [];
  const walk = (s: NavState | undefined) => {
    if (!s) return;
    for (const r of s.routes) {
      out.push(r.name);
      walk(r.state);
    }
  };
  walk(
    (app.screen as unknown as { getRouterState: () => unknown }).getRouterState() as
      NavState | undefined,
  );
  return out;
}
const S01_ROUTE = "t/[slug]";
const countS01 = (app: App) => stackNames(app).filter((n) => n === S01_ROUTE).length;
const canGoBack = () =>
  (sharedLibs.get("expo-router") as { router: { canGoBack: () => boolean } }).router.canGoBack();

describe("#81 판정 보강 로그인 전 [시작하기] → C-02 → (C-05) → 자동 합류: S-01이 스택에 겹쳐 쌓이지 않는다 — PLT-02, AUTH-02", () => {
  it("PLT-02 가입 전 계정: 합류 실패로 S-01에 머물 때 스택의 S-01은 하나, [다시 시도] → S-03 뒤에는 S-01·C-05가 스택에 없고 뒤로 갈 곳이 없다", async () => {
    const app = await openLoggedOut(`/t/${T.PILOT.slug}`, { me: null });
    await waitProfile(app, T.PILOT);
    await pressButton(app, S01.start);
    await press(
      app,
      await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 }),
    );
    await findInput(app, NICK);
    await type(app, NICK, "링크고래");
    d().joinFail = 1;
    await pressFinish(app);
    await app.lib.waitFor(() => expect(alerts(app).length).toBeGreaterThan(0), { timeout: 3000 });
    expect(countS01(app)).toBe(1);
    expect(stackNames(app)).not.toContain("signup-profile");
    await pressButton(app, RETRY);
    await waitS03(app);
    expect(countS01(app)).toBe(0);
    expect(stackNames(app)).not.toContain("signup-profile");
    expect(canGoBack()).toBe(false);
    expect(joinBodies()).toHaveLength(2);
  });
  it("PLT-02 이미 가입한 학생: 로그인 → 자동 합류 → S-03, 스택에 S-01이 없고 뒤로 갈 곳이 없다(합류는 한 번)", async () => {
    const app = await openLoggedOut(`/t/${T.PILOT.slug}`, { me: { role: "student" } });
    await waitProfile(app, T.PILOT);
    await pressButton(app, S01.start);
    await press(
      app,
      await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 }),
    );
    await waitS03(app);
    expect(countS01(app)).toBe(0);
    expect(canGoBack()).toBe(false);
    expect(joinBodies()).toEqual([{ link_slug: T.PILOT.slug }]);
  });
  it("PLT-02 이미 가입한 학생: 합류 실패로 S-01에 머물면 스택의 S-01은 하나(C-02에서 돌아온 S-01만)", async () => {
    const app = await openLoggedOut(`/t/${T.PILOT.slug}`, { me: { role: "student" } });
    await waitProfile(app, T.PILOT);
    await pressButton(app, S01.start);
    d().joinFail = 1;
    await press(
      app,
      await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 }),
    );
    await app.lib.waitFor(() => expect(alerts(app).length).toBeGreaterThan(0), { timeout: 3000 });
    expect(countS01(app)).toBe(1);
    expect(joinBodies()).toHaveLength(1);
  });
});

describe("#81 판정 보강 학생이 아닌 계정으로 링크를 열면 역할 첫 화면으로 바꿔 넣고 안내는 한 번 — AUTH-02 (design C-01)", () => {
  it.each([["approved"], ["suspended"]] as const)(
    "AUTH-02 %s 트레이너: S-01이 스택에 남지 않고(뒤로 가기로 S-01에 못 감) 안내는 한 번, 합류하지 않는다",
    async (approval) => {
      const app = await loginTrainer(approval);
      await openRoute(app, `/t/${T.PILOT.slug}`);
      await app.lib.waitFor(() => expect(studentOnlyShown(app)).toBe(true), { timeout: 3000 });
      await app.lib.waitFor(() => expect(tab(app, "학생")).toBeTruthy(), { timeout: 3000 });
      await flush(app);
      // design C-01은 replace다(스택 reset이 아님): S-01만 빠지면 되고, 그 아래 화면은 남을 수 있다
      expect(countS01(app)).toBe(0);
      expect(alertCalls().filter((s) => s.includes(STUDENT_ONLY))).toHaveLength(1);
      expect(allText(app)).not.toContain(T.PILOT.name);
      expect(joinBodies()).toEqual([]);
    },
  );
  it("AUTH-02 운영자: S-01이 스택에 남지 않고 안내는 한 번", async () => {
    const app = await login({ me: { role: "admin" } });
    await app.screen.findByRole("button", { name: LOGOUT }, { timeout: 3000 });
    await openRoute(app, `/t/${T.PILOT.slug}`);
    await app.lib.waitFor(() => expect(studentOnlyShown(app)).toBe(true), { timeout: 3000 });
    await flush(app);
    expect(countS01(app)).toBe(0);
    expect(alertCalls().filter((s) => s.includes(STUDENT_ONLY))).toHaveLength(1);
    expect(joinBodies()).toEqual([]);
  });
});

describe("#81 판정 보강 합류 뒤 내 정보 다시 읽기는 화면을 비우지 않는다 — PAY-05, PLT-02 (완료 조건 19·20)", () => {
  it("PAY-05 다시 읽기(enrollments)가 끝나기 전에도 S-03이 그대로 보이고, 끝나면 [홈으로] → S-04 '일정 대기'(S-05 아님)", async () => {
    const app = await loginStudent();
    await openRoute(app, `/t/${T.PILOT.slug}`);
    await waitProfile(app, T.PILOT);
    const gate = deferred();
    d().hold = { match: (table) => table === "enrollments", gate };
    await pressButton(app, S01.start);
    await waitS03(app);
    for (let i = 0; i < 3; i++) {
      await flush(app);
      expect(loadingShown(app)).toBe(false);
      expect(buttons(app, HOME).length).toBeGreaterThan(0);
      expect(allText(app)).toContain(T.PILOT.name);
    }
    gate.resolve();
    d().hold = null;
    await flush(app);
    expect(buttons(app, HOME).length).toBeGreaterThan(0);
    await pressButton(app, HOME);
    await app.lib.waitFor(() => expect(exactText(app, S04.badge).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    expect(app.screen.queryAllByText(S05.lead)).toHaveLength(0);
    expect(countS01(app)).toBe(0);
  });
  it("PAY-05 S-05에서 링크로 합류: S-03 → [홈으로] → S-04, 그동안 '불러오는 중'으로 내려가지 않는다", async () => {
    const app = await loginStudent();
    await pasteAndOpen(app, linkOf(T.PILOT.slug));
    await waitProfile(app, T.PILOT);
    await pressButton(app, S01.start);
    await waitS03(app);
    expect(loadingShown(app)).toBe(false);
    await pressButton(app, HOME);
    await app.lib.waitFor(() => expect(exactText(app, S04.badge).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    expect(app.screen.queryAllByText(S05.lead)).toHaveLength(0);
    expect(canGoBack()).toBe(false);
  });
});

describe("#81 판정 보강 S-05 트레이너 확인 중 연결 실패: 다시 시도할 수 있는 안내, 화면은 그대로 — TRN-02, MKT-01 (팀장 수용 2026-12-11)", () => {
  const CHECK_FAILED = "링크를 확인하지 못했어요. 연결을 확인하고 다시 시도해 주세요.";
  it("TRN-02 확인이 실패하면 S-05에 연결 실패 안내(링크 오류 문구가 아님), 서버 함수를 부르지 않고, 연결이 돌아오면 같은 글로 S-01", async () => {
    const app = await loginStudent();
    d().failing = (table) => table === "trainer_profiles" || table === "users";
    await pasteAndOpen(app, linkOf(T.PILOT.slug));
    await app.lib.waitFor(() => expect(allText(app)).toContain(CHECK_FAILED), { timeout: 3000 });
    expect(pathname(app)).toBe("/home");
    expect(app.screen.queryAllByText(S05.lead).length).toBeGreaterThan(0);
    expect(allText(app)).not.toContain(T.PILOT.name);
    expect(d().invokes).toEqual([]);
    d().failing = null;
    await pressButton(app, S05.open);
    await waitProfile(app, T.PILOT);
    expectPilotLinkEntry(app);
  });
});
