// #79 파일럿 가입 인수 테스트(QA) — 렌더 테스트. 완료 조건 C1~C7.
// 근거: 이슈 #79 완료 조건 C, docs/screens.md 1장·C-04·C-05·T-01·T-02·T-03·6장(문서 PR #90),
//   팀장 결정 2026-12-10 1·2·3·4·5·6, docs/tech-stack.md 3.12(EXPO_PUBLIC_SUPPORT_EMAIL).
//
// 화면 디자인(아트보드)은 아직 없다. 그래서 문구·배치는 단정하지 않고 상태·흐름·데이터·쓰기로 본다.
//   단정하는 글자는 문서·이슈에 있는 것뿐이다: C-04 "학생"·"트레이너로 가입 신청"(screens C-04),
//   C-05 닉네임 오류 "닉네임은 2~12자로 입력해 주세요."(이슈 C2), T-01 "개인"·"개인사업자"·"법인"(screens T-01),
//   T-02 "운영자 확인 중"·링크는 승인 뒤 열린다는 안내·"프로필 편집"(screens T-02, 이슈 범위),
//   T-02 거절 "가입 신청이 승인되지 않았어요"·문의처 이메일(팀장 결정 5), 로딩 '불러오는 중'(스켈레톤 라벨, #63부터), 오류 [다시 시도].
//   디자인 뒤 판정 때 아트보드 문구 검사를 더한다.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(화면을 찾는 방법·외부 경계). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// 서버 함수: supabase-js `functions.invoke("complete-signup", { body })` (계약은 supabase/tests/acceptance/79-fixture.ts 머리말).
//   body = { role, nickname, profile_image_url?, business_type?, business_registration_no? }. 학생은 사업자 키를 보내지 않는다.
//   대역은 성공하면 서버처럼 users(·트레이너면 trainer_profiles pending) 행을 표에 더한다. 앱은 성공 뒤 내 정보를 다시 읽어 B3 화면으로 간다.
// 사진(C-05·T-03, 팀장 결정 4)
//   - 고르기: expo-image-picker `launchImageLibraryAsync`(권한은 request/getMediaLibraryPermissionsAsync).
//   - 줄이기: expo-image-manipulator(`manipulateAsync` 또는 `ImageManipulator.manipulate(...).resize(...).renderAsync()` → `saveAsync`)로 JPEG.
//   - 파일 읽기: `fetch(uri)`(arrayBuffer·blob). 대역은 file: 주소에 답한다.
//   - 올리기: `supabase.storage.from("profile-images").upload("<내 user id>/<이름>.jpg", 내용, { contentType: "image/jpeg" })`,
//     주소는 `getPublicUrl(path).data.publicUrl`. 사진을 바꾸면 이전 파일을 `remove([이전 path])`로 지운다.
//   위 두 라이브러리는 아직 설치되지 않았다(개발이 설치한다, 마이너 버전 라이브러리). 테스트는 jest.mock(virtual)으로 대역을 둔다.
// 화면 요소
//   - C-04: 고를 것은 글자가 정확히 "학생"·"트레이너로 가입 신청"인 요소(누르면 고른다). [다음] = role button, 이름 "다음".
//     못 누를 때 accessibilityState.disabled(또는 disabled). [로그아웃] = role button "로그아웃".
//   - C-05: 닉네임 TextInput의 accessibilityLabel(또는 placeholder)에 "닉네임". 사진 = role button, 이름에 "사진".
//     마치는 버튼 = role button, 이름에 "완료"·"가입"·"시작"·"다음" 중 하나(트레이너는 T-01로 가는 [다음]).
//     업로드 중·저장 중에는 마치는 버튼이 disabled 또는 busy. 실패 안내는 accessibilityRole "alert" 요소.
//   - 링크 진입 C-05(#81이 부른다): app/ 아래 이름에 "signup"과 "profile"이 든 정적 라우트 파일의 주소에
//     `?entry=link&returnTo=<인코딩한 주소>`를 붙여 연다. C-04 없이 학생으로 가입하고 끝나면 returnTo로 간다.
//   - T-01: 사업자 유형 = 글자가 정확히 "개인"·"개인사업자"·"법인"인 요소. 등록번호 TextInput의 label(또는 placeholder)에 "사업자등록번호"
//     (사업자를 고르면 보인다). 신청 버튼 = role button, 이름에 "신청". 오류·실패 안내는 accessibilityRole "alert".
//   - T-02: [프로필 편집] = role button "프로필 편집". [로그아웃] = role button "로그아웃". 문의처 이메일은 EXPO_PUBLIC_SUPPORT_EMAIL 값 그대로.
//   - T-03: TextInput label(또는 placeholder)에 "이름"·"경력"·"소개"·"레슨 장소". 지역은 시·도 이름 요소를 누른 뒤 시·군·구 이름 요소를 누른다.
//     장르는 장르 이름 요소를 눌러 켜고 끈다. 목록 노출 = role "switch"(Switch의 value 또는 accessibilityState.checked).
//     저장 = role button, 이름에 "저장". 저장은 trainer_profiles update, trainer_genres insert/delete, users update(사진)로 한다.
//     update 뒤 돌려받은 행(.select())에 기대지 않는다(대역은 update 결과 행을 돌려주지 않는다).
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
jest.mock("expo-image-picker", () => mockImagePickerModule(), { virtual: true });
jest.mock("expo-image-manipulator", () => mockImageManipulatorModule(), { virtual: true });

process.env.TZ = "UTC";

// ---------------------------------------------------------------------------
// 데이터
// ---------------------------------------------------------------------------

const ME = "0f79a0a0-0000-4000-8000-0000000qa079";
const id = (n: number) => `00000000-0000-4079-8079-${String(n).padStart(12, "0")}`;
const OTHER_TRAINER = id(11);
const SUPPORT_EMAIL = "qa79-help@example.test";
const TEST_SUPABASE_URL = "https://qa79testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa79_test_key";
const EXPO_GO_REDIRECT = "exp://127.0.0.1:8081/--/auth/callback";
const publicUrlOf = (path: string) =>
  `${TEST_SUPABASE_URL}/storage/v1/object/public/profile-images/${path}`;

const REGIONS: Row[] = [
  [1, "서울특별시", "강남구"],
  [2, "서울특별시", "마포구"],
  [3, "경기도", "성남시"],
  [4, "경기도", "수원시"],
  [5, "부산광역시", "해운대구"],
].map(([rid, sido, sigungu]) => ({
  id: rid,
  sido,
  sigungu,
  created_at: "2026-11-01T00:00:00Z",
}));
const GENRE_NAMES = [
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
];
const GENRES: Row[] = GENRE_NAMES.map((name, i) => ({
  id: i + 1,
  name,
  created_at: "2026-11-01T00:00:00Z",
}));

type World = {
  /** null이면 users 행 없음(가입 중) */
  me: null | { role: "student" | "trainer" | "admin"; status?: "active" | "withdrawn" };
  approval?: "pending" | "approved" | "rejected" | "suspended";
  displayName?: string | null;
  photo?: string | null;
  genres?: number[];
};

const EMPTY_TABLES = [
  "user_private_profiles",
  "user_account_records",
  "trainer_business_profiles",
  "lesson_products",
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
];

function buildWorld(w: World): Tables {
  const tables: Tables = Object.fromEntries(EMPTY_TABLES.map((t) => [t, [] as Row[]]));
  tables.users = [];
  tables.trainer_profiles = [];
  tables.trainer_genres = [];
  tables.regions = REGIONS.map((r) => ({ ...r }));
  tables.genres = GENRES.map((g) => ({ ...g }));
  if (w.me) {
    tables.users.push({
      id: ME,
      role: w.me.role,
      nickname: "기존닉네임",
      profile_image_url: w.photo ?? null,
      status: w.me.status ?? "active",
      created_at: "2026-12-01T00:00:00Z",
    });
    if (w.me.role === "trainer" && w.approval) {
      tables.trainer_profiles.push({
        user_id: ME,
        display_name: w.displayName === undefined ? "한소리" : w.displayName,
        bio: null,
        career: null,
        lesson_place: null,
        region_id: null,
        link_slug: "qa79me000001",
        approval_status: w.approval,
        is_pilot: false,
        listed: true,
        approved_at: w.approval === "approved" ? "2026-12-02T00:00:00Z" : null,
        created_at: "2026-12-01T00:00:00Z",
      });
      for (const g of w.genres ?? [])
        tables.trainer_genres.push({
          id: id(500 + g),
          trainer_id: ME,
          genre_id: g,
          created_at: "2026-12-01T00:00:00Z",
        });
    }
  }
  // 다른 승인 트레이너(링크 진입의 돌아갈 화면)
  tables.users.push({
    id: OTHER_TRAINER,
    role: "trainer",
    nickname: "다른코치",
    profile_image_url: null,
    status: "active",
    created_at: "2026-11-01T00:00:00Z",
  });
  tables.trainer_profiles.push({
    user_id: OTHER_TRAINER,
    display_name: "다른 코치",
    bio: null,
    career: null,
    lesson_place: null,
    region_id: 1,
    link_slug: "qa79other001",
    approval_status: "approved",
    is_pilot: true,
    listed: true,
    approved_at: "2026-11-01T00:00:00Z",
    created_at: "2026-11-01T00:00:00Z",
  });
  return tables;
}

/** 가입 함수 대역: 서버처럼 검사하고(B1·B2) 표에 행을 더한다. 실제 판정은 supabase/tests/acceptance/79-signup-function.test.ts */
function mockApplySignup(t: Tables, body: unknown): string | null {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return "invalid_request";
  if ((t.users ?? []).some((u) => u.id === mockDoubles().userId)) return "already_registered";
  if (b.role !== "student" && b.role !== "trainer") return "invalid_role";
  const nick = typeof b.nickname === "string" ? b.nickname.trim() : "";
  if ([...nick].length < 2 || [...nick].length > 12) return "invalid_nickname";
  if (b.role === "student" && ("business_type" in b || "business_registration_no" in b))
    return "invalid_request";
  let no: string | null = null;
  if (b.role === "trainer") {
    const type = b.business_type;
    const raw = typeof b.business_registration_no === "string" ? b.business_registration_no : "";
    if (type === "individual") {
      if (raw.trim()) return "invalid_business";
    } else if (type === "sole_proprietor" || type === "corporation") {
      no = raw.trim().replace(/-/g, "");
      if (!/^[0-9]{10}$/.test(no)) return "invalid_business";
    } else return "invalid_business";
  }
  const uid = mockDoubles().userId;
  const photo = (b.profile_image_url as string | null | undefined) ?? null;
  if (photo !== null && !photo.startsWith(publicUrlOf(`${uid}/`))) return "invalid_profile_image";
  t.users = [
    ...(t.users ?? []),
    {
      id: uid,
      role: b.role,
      nickname: nick,
      profile_image_url: photo,
      status: "active",
      created_at: new Date().toISOString(),
    },
  ];
  if (b.role === "trainer") {
    t.trainer_profiles = [
      ...(t.trainer_profiles ?? []),
      {
        user_id: uid,
        display_name: null,
        bio: null,
        career: null,
        lesson_place: null,
        region_id: null,
        link_slug: "qa79new00001",
        approval_status: "pending",
        is_pilot: false,
        listed: true,
        approved_at: null,
        created_at: new Date().toISOString(),
      },
    ];
    t.trainer_business_profiles = [
      ...(t.trainer_business_profiles ?? []),
      {
        trainer_id: uid,
        business_type: b.business_type,
        business_registration_no: no,
        payout_seller_id: null,
        payout_account_masked: null,
        created_at: new Date().toISOString(),
      },
    ];
  }
  return null;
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
    tables: buildWorld({ me: null }) as Tables,
    userId: ME,
    hold: null as { match: (table: string) => boolean; gate: Deferred } | null,
    failing: null as ((table: string) => boolean) | null,
    failWrite: null as ((table: string, op: string) => string | null) | null,
    writes: [] as { table: string; op: string; payload: unknown }[],
    invokes: [] as { name: string; body: unknown }[],
    invokeHold: null as Deferred | null,
    invokeFail: false,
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
const DOUBLES_KEY = "__qa79_doubles__";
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
          access_token: "qa79-access-token",
          refresh_token: "qa79-refresh-token",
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
                  id: "qa79",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa79testref.supabase.co/auth/v1/authorize?provider=kakao",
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
        rpc: async () => ({
          data: null,
          error: { message: "QA 대역: #79는 rpc를 쓰지 않는다", code: "PGRST202" },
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
            uri: "file:///qa79/picked.heic",
            width: 3024,
            height: 4032,
            mimeType: "image/heic",
            fileName: "IMG_0079.HEIC",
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
  const saved = { uri: "file:///qa79/resized.jpg", width: 768, height: 1024 };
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
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa79-auth-code`,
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

async function startApp() {
  await stopApp();
  jest.resetModules();
  for (const [name, mod] of sharedLibs) jest.doMock(name, () => mod);
  const router = await routerTesting.renderRouter("./app", { initialUrl: "/" });
  // resetModules 뒤 앱이 "expo"를 다시 읽으면 expo/src/winter/runtime.native가 전역 fetch를
  // expo/fetch로 다시 설치해 대역을 덮는다(jest-expo의 expo/fetch 대역은 arrayBuffer가 없다).
  // 앱을 띄운 뒤 파일 읽기 대역을 다시 건다.
  installFileFetch();
  jest.spyOn(sharedRN.Alert, "alert").mockImplementation(() => undefined);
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
const valueOf = (node: Node | null) =>
  node ? ((node.props.value ?? node.props.defaultValue ?? "") as string) : null;
const alerts = (app: App) => app.screen.queryAllByRole("alert");
const pathname = (app: App) => app.router.getPathname();
const LOADING_LABEL = "불러오는 중";
const loadingShown = (app: App) => app.screen.queryAllByLabelText(LOADING_LABEL).length > 0;

// 문구(문서에 있는 것만)
const KAKAO_LABEL = "카카오로 시작하기";
const C04 = { student: "학생", trainer: "트레이너로 가입 신청" };
const NICK_ERROR = "닉네임은 2~12자로 입력해 주세요.";
const T01_TYPES = { individual: "개인", sole: "개인사업자", corporation: "법인" };
const T02 = {
  pending: /운영자 확인 중/,
  rejected: /가입 신청이 승인되지 않았어요/,
  edit: /^프로필 편집$/,
};
const S05_LEAD = "아직 수강 중인 트레이너가 없어요.";
const NICK = /닉네임/;
const REG_NO = /사업자등록번호/;
const FINISH = /완료|가입|시작|다음/;
const NEXT = /^다음$/;
const APPLY = /신청/;
const SAVE = /저장/;
const PHOTO = /사진/;
const RETRY = "다시 시도";
const LOGOUT = /^로그아웃$/;

async function login(world: World) {
  d().tables = buildWorld(world);
  d().userId = ME;
  d().memoryStore = {};
  d().asyncStore = {};
  d().secureStore = {};
  const app = await startApp();
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
  return app;
}
async function loginToC04() {
  const app = await login({ me: null });
  await app.screen.findByText(C04.trainer, {}, { timeout: 3000 });
  return app;
}
/** C-04에서 역할을 고르고 [다음]으로 C-05 */
async function toC05(app: App, role: "student" | "trainer") {
  await pressText(app, role === "student" ? C04.student : C04.trainer);
  await pressButton(app, NEXT);
  await findInput(app, NICK);
}
/** 트레이너: C-04 → C-05(닉네임) → T-01 */
async function toT01(app: App, nickname = "목소리코치") {
  await toC05(app, "trainer");
  await type(app, NICK, nickname);
  await pressButton(app, FINISH);
  await app.lib.waitFor(() => expect(exactText(app, T01_TYPES.sole).length).toBeGreaterThan(0), {
    timeout: 3000,
  });
}
async function loginToT02(world: Omit<World, "me"> & { approval: "pending" | "rejected" }) {
  const app = await login({ me: { role: "trainer" }, ...world });
  await app.screen.findAllByText(
    world.approval === "pending" ? T02.pending : T02.rejected,
    {},
    { timeout: 3000 },
  );
  return app;
}
async function toT03(app: App) {
  await pressButton(app, T02.edit);
  await findInput(app, /이름/);
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
/** app/ 아래 정적 라우트 파일 중 경로에 keywords가 모두 든 것 하나의 주소 */
function staticRoute(keywords: RegExp[]): string {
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
    .filter((p) => keywords.every((k) => k.test(p)) && !/\[/.test(p));
  if (candidates.length !== 1)
    throw new Error(
      `${keywords.join(" + ")} 정적 라우트 파일이 정확히 1개여야 한다: ${candidates.join(", ") || "없음"}`,
    );
  const path = (candidates[0] as string)
    .replace(/\.tsx?$/, "")
    .split("/")
    .filter((seg) => !/^\(.*\)$/.test(seg) && seg !== "index")
    .join("/");
  return `/${path}`;
}
async function openRoute(app: App, url: string) {
  await app.lib.act(async () => {
    app.lib.testRouter.push(url as never);
  });
  await flush(app);
}
const signupBodies = () =>
  d()
    .invokes.filter((i) => i.name === "complete-signup")
    .map((i) => i.body as Record<string, unknown>);
const switchNode = (app: App) =>
  app.screen.queryAllByRole("switch")[0] as unknown as Node | undefined;
function switchValue(node: Node): boolean {
  if (typeof node.props.value === "boolean") return node.props.value;
  const st = node.props.accessibilityState as { checked?: unknown } | undefined;
  if (typeof st?.checked === "boolean") return st.checked;
  throw new Error("목록 노출 switch의 값(value·accessibilityState.checked)을 읽을 수 없다");
}
async function toggleSwitch(app: App, node: Node) {
  const before = switchValue(node);
  if (typeof node.props.onValueChange === "function") {
    await app.lib.act(async () => {
      app.lib.fireEvent(node as never, "valueChange", !before);
    });
    await flush(app);
  } else await press(app, node);
}
const writesTo = (table: string, op?: string) =>
  d().writes.filter((w) => w.table === table && (!op || w.op === op));
const payloads = (table: string, op: string) =>
  writesTo(table, op).flatMap(
    (w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Record<string, unknown>[],
  );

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
  d().uploadHold?.resolve();
  await stopApp();
  jest.useRealTimers();
  globalThis.fetch = realFetch;
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.EXPO_PUBLIC_SUPPORT_EMAIL;
  jest.restoreAllMocks();
});

// ===========================================================================
// C1 C-04 역할 선택
// ===========================================================================

describe("#79 C1 C-04 역할 선택 — AUTH-02 (screens C-04, 팀장 결정 1)", () => {
  it("AUTH-02 users 행이 없으면 C-04: '학생'·'트레이너로 가입 신청', 고르기 전에는 [다음]이 꺼져 있다", async () => {
    const app = await loginToC04();
    expect(exactText(app, C04.student).length).toBeGreaterThan(0);
    expect(exactText(app, C04.trainer).length).toBeGreaterThan(0);
    expect(buttons(app, NEXT).length).toBeGreaterThan(0);
    expect(enabled(app, NEXT)).toHaveLength(0);
    // 누르지 못한다: 눌러도 화면이 그대로다
    await press(app, buttons(app, NEXT)[0]);
    expect(input(app, NICK)).toBeNull();
    expect(d().invokes).toHaveLength(0);
  });
  it("AUTH-02 학생을 고르면 [다음]이 켜지고 C-05(닉네임)로 간다. 서버 함수는 아직 부르지 않는다", async () => {
    const app = await loginToC04();
    await toC05(app, "student");
    expect(d().invokes).toHaveLength(0);
  });
  it("AUTH-02 트레이너를 고르면 C-05를 거쳐 T-01로 간다(팀장 결정 1). C-05에서는 서버 함수를 부르지 않는다", async () => {
    const app = await loginToC04();
    await toT01(app);
    expect(d().invokes).toHaveLength(0);
    expect(exactText(app, T01_TYPES.individual).length).toBeGreaterThan(0);
    expect(exactText(app, T01_TYPES.corporation).length).toBeGreaterThan(0);
  });
  it("AUTH-02 C-04에서 로그아웃하면 C-02", async () => {
    const app = await loginToC04();
    await pressButton(app, LOGOUT);
    expect(await app.screen.findByRole("button", { name: KAKAO_LABEL })).toBeOnTheScreen();
  });
});

// ===========================================================================
// C2 C-05 프로필 설정
// ===========================================================================

describe("#79 C2 C-05 프로필 설정 — AUTH-06 (screens C-05, 팀장 결정 2·4)", () => {
  it.each([
    ["1자", "가"],
    ["공백뿐", "    "],
    ["13자", "가나다라마바사아자차카타파"],
  ])(
    "AUTH-06 닉네임 %s → '닉네임은 2~12자로 입력해 주세요.', 서버 함수를 부르지 않는다",
    async (_n, nick) => {
      const app = await loginToC04();
      await toC05(app, "student");
      await type(app, NICK, nick);
      // [완료]가 꺼져 있거나, 눌렀을 때 오류 문구가 나온다
      const usable = enabled(app, FINISH);
      if (usable.length) {
        await press(app, usable[0]);
        expect(await app.screen.findByText(NICK_ERROR)).toBeOnTheScreen();
      }
      expect(signupBodies()).toHaveLength(0);
      expect(valueOf(input(app, NICK))).toBe(nick);
    },
  );
  it("AUTH-06 닉네임 1자: 입력하자마자 또는 [완료]를 누르면 오류 문구가 보인다(문구 확인)", async () => {
    const app = await loginToC04();
    await toC05(app, "student");
    await type(app, NICK, "가");
    // [완료]가 꺼져 있으면(disabled) 누르기는 아무 일도 하지 않으므로, 그때는 입력만으로 문구가 보여야 한다
    for (const b of buttons(app, FINISH)) await press(app, b);
    expect(await app.screen.findByText(NICK_ERROR)).toBeOnTheScreen();
    expect(signupBodies()).toHaveLength(0);
  });
  it("AUTH-02 AUTH-06 학생: 사진 없이 [완료] → complete-signup 한 번(role student, 닉네임, 사진 없음, 사업자 키 없음) → S-05", async () => {
    const app = await loginToC04();
    await toC05(app, "student");
    await type(app, NICK, "  노래고래  ");
    await pressButton(app, FINISH);
    await app.lib.waitFor(() => expect(signupBodies()).toHaveLength(1), { timeout: 3000 });
    const body = signupBodies()[0] as Record<string, unknown>;
    expect(body.role).toBe("student");
    expect(String(body.nickname).trim()).toBe("노래고래");
    expect(body.profile_image_url ?? null).toBeNull();
    expect("business_type" in body).toBe(false);
    expect("business_registration_no" in body).toBe(false);
    expect(await app.screen.findByText(S05_LEAD, {}, { timeout: 3000 })).toBeOnTheScreen();
    expect(app.screen.getByRole("tab", { name: "찾기" })).toBeOnTheScreen();
  });
  it("AUTH-06 사진을 고르면 profile-images 버킷의 '<내 id>/….jpg'에 JPEG로 올리고, 가입 body에 그 공개 주소를 보낸다(팀장 결정 4)", async () => {
    const app = await loginToC04();
    await toC05(app, "student");
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
    const up = d().uploads[0]!;
    expect(up.bucket).toBe("profile-images");
    expect(up.path).toMatch(new RegExp(`^${ME}/[^/]+\\.jpe?g$`));
    expect(up.contentType).toBe("image/jpeg");
    await type(app, NICK, "사진고래");
    await pressButton(app, FINISH);
    await app.lib.waitFor(() => expect(signupBodies()).toHaveLength(1), { timeout: 3000 });
    expect(signupBodies()[0]?.profile_image_url).toBe(publicUrlOf(up.path));
  });
  it("AUTH-06 업로드 중에는 [완료]를 누를 수 없고, 끝나면 누를 수 있다", async () => {
    const app = await loginToC04();
    await toC05(app, "student");
    await type(app, NICK, "사진고래");
    d().uploadHold = deferred();
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
    expect(buttons(app, FINISH).length).toBeGreaterThan(0);
    expect(enabled(app, FINISH)).toHaveLength(0);
    const gate = d().uploadHold!;
    await app.lib.act(async () => gate.resolve());
    await flush(app);
    await app.lib.waitFor(() => expect(enabled(app, FINISH).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
  });
  it("AUTH-06 업로드에 실패하면 안내(alert)가 보이고 입력한 닉네임이 그대로다. 가입은 부르지 않는다", async () => {
    const app = await loginToC04();
    await toC05(app, "student");
    await type(app, NICK, "사진고래");
    d().uploadFail = true;
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(alerts(app).length).toBeGreaterThan(0), { timeout: 3000 });
    expect(valueOf(input(app, NICK))).toBe("사진고래");
    expect(signupBodies()).toHaveLength(0);
  });
  it("AUTH-06 저장 중에는 [완료]를 다시 누를 수 없다(서버 함수 한 번)", async () => {
    const app = await loginToC04();
    await toC05(app, "student");
    await type(app, NICK, "노래고래");
    d().invokeHold = deferred();
    await pressButton(app, FINISH);
    await app.lib.waitFor(() => expect(signupBodies()).toHaveLength(1), { timeout: 3000 });
    expect(enabled(app, FINISH)).toHaveLength(0);
    for (const b of buttons(app, FINISH)) await press(app, b);
    expect(signupBodies()).toHaveLength(1);
    const gate = d().invokeHold!;
    await app.lib.act(async () => gate.resolve());
    expect(await app.screen.findByText(S05_LEAD, {}, { timeout: 3000 })).toBeOnTheScreen();
  });
  it("AUTH-06 저장에 실패하면 안내(alert)가 보이고 C-05에 남으며 닉네임이 그대로다. 다시 누르면 다시 부른다", async () => {
    const app = await loginToC04();
    await toC05(app, "student");
    await type(app, NICK, "노래고래");
    d().invokeFail = true;
    await pressButton(app, FINISH);
    await app.lib.waitFor(() => expect(alerts(app).length).toBeGreaterThan(0), { timeout: 3000 });
    expect(valueOf(input(app, NICK))).toBe("노래고래");
    expect(app.screen.queryByText(S05_LEAD)).toBeNull();
    d().invokeFail = false;
    await pressButton(app, FINISH);
    expect(await app.screen.findByText(S05_LEAD, {}, { timeout: 3000 })).toBeOnTheScreen();
    expect(signupBodies()).toHaveLength(2);
  });
  it("AUTH-02 링크 진입 C-05: C-04 없이 학생으로 가입하고 끝나면 부른 화면(returnTo)으로 돌아간다", async () => {
    const app = await loginToC04();
    const returnTo = `/trainer/${OTHER_TRAINER}`;
    await openRoute(
      app,
      `${staticRoute([/signup/, /profile/])}?entry=link&returnTo=${encodeURIComponent(returnTo)}`,
    );
    await findInput(app, NICK);
    expect(exactText(app, C04.trainer)).toHaveLength(0);
    await type(app, NICK, "링크고래");
    await pressButton(app, FINISH);
    await app.lib.waitFor(() => expect(signupBodies()).toHaveLength(1), { timeout: 3000 });
    expect(signupBodies()[0]?.role).toBe("student");
    await app.lib.waitFor(() => expect(pathname(app)).toBe(returnTo), { timeout: 3000 });
  });
  // QA 추가(판정): returnTo는 "부른 화면"(앱 안 경로, screens C-05·#81)만 받는다. 앱 밖 주소는 따르지 않고 학생 첫 화면(B3)으로 간다
  it.each(["https://evil.example/x", "//evil.example/x", "vocals://trainer/x", "javascript:void"])(
    "AUTH-02 링크 진입 C-05: returnTo가 앱 안 경로가 아니면(%s) 따르지 않고 S-05로 간다",
    async (returnTo) => {
      const app = await loginToC04();
      await openRoute(
        app,
        `${staticRoute([/signup/, /profile/])}?entry=link&returnTo=${encodeURIComponent(returnTo)}`,
      );
      await type(app, NICK, "링크고래");
      await pressButton(app, FINISH);
      await app.lib.waitFor(() => expect(signupBodies()).toHaveLength(1), { timeout: 3000 });
      expect(await app.screen.findByText(S05_LEAD, {}, { timeout: 3000 })).toBeOnTheScreen();
      expect(pathname(app)).not.toContain("evil");
      expect(pathname(app)).not.toContain(returnTo);
    },
  );
});

// ===========================================================================
// C3 T-01 가입 신청
// ===========================================================================

describe("#79 C3 T-01 가입 신청 — AUTH-04 파일럿 예외 (screens T-01, 팀장 결정 3)", () => {
  it("AUTH-04 사업자 유형 3개가 있고 정산 계좌 칸은 없다. 개인일 때는 등록번호 칸이 없다", async () => {
    const app = await loginToC04();
    await toT01(app);
    for (const t of Object.values(T01_TYPES)) expect(exactText(app, t).length).toBeGreaterThan(0);
    expect(allText(app)).not.toMatch(/계좌|은행|예금주/);
    await pressText(app, T01_TYPES.individual);
    expect(input(app, REG_NO)).toBeNull();
  });
  it.each([
    ["개인사업자", T01_TYPES.sole, "sole_proprietor"],
    ["법인", T01_TYPES.corporation, "corporation"],
  ])(
    "AUTH-04 %s를 고르면 등록번호 칸이 생기고, 하이픈 넣은 10자리로 신청하면 complete-signup(trainer) → T-02",
    async (_n, label, type_) => {
      const app = await loginToC04();
      await toT01(app, "목소리코치");
      await pressText(app, label);
      await type(app, REG_NO, "123-45-67890");
      await pressButton(app, APPLY);
      await app.lib.waitFor(() => expect(signupBodies()).toHaveLength(1), { timeout: 3000 });
      const body = signupBodies()[0] as Record<string, unknown>;
      expect(body.role).toBe("trainer");
      expect(String(body.nickname).trim()).toBe("목소리코치");
      expect(body.business_type).toBe(type_);
      expect(String(body.business_registration_no).replace(/-/g, "")).toBe("1234567890");
      expect(
        (await app.screen.findAllByText(T02.pending, {}, { timeout: 3000 })).length,
      ).toBeGreaterThan(0);
    },
  );
  it("AUTH-04 개인으로 신청하면 등록번호 없이 부른다 → T-02", async () => {
    const app = await loginToC04();
    await toT01(app);
    await pressText(app, T01_TYPES.individual);
    await pressButton(app, APPLY);
    await app.lib.waitFor(() => expect(signupBodies()).toHaveLength(1), { timeout: 3000 });
    const body = signupBodies()[0] as Record<string, unknown>;
    expect(body.business_type).toBe("individual");
    expect(body.business_registration_no ?? null).toBeNull();
    expect(
      (await app.screen.findAllByText(T02.pending, {}, { timeout: 3000 })).length,
    ).toBeGreaterThan(0);
  });
  it.each([
    ["9자리", "123-45-6789"],
    ["11자리", "123-45-678901"],
    ["글자", "123-45-6789O"],
  ])("AUTH-04 사업자 번호 %s → 오류 안내(alert), 부르지 않는다, 입력값 그대로", async (_n, raw) => {
    const app = await loginToC04();
    await toT01(app);
    await pressText(app, T01_TYPES.sole);
    await type(app, REG_NO, raw);
    const usable = enabled(app, APPLY);
    if (usable.length) {
      await press(app, usable[0]);
      await app.lib.waitFor(() => expect(alerts(app).length).toBeGreaterThan(0), {
        timeout: 3000,
      });
    }
    expect(signupBodies()).toHaveLength(0);
    expect(valueOf(input(app, REG_NO))).toBe(raw);
  });
  it("AUTH-04 신청 중에는 [신청]을 다시 누를 수 없다", async () => {
    const app = await loginToC04();
    await toT01(app);
    await pressText(app, T01_TYPES.individual);
    d().invokeHold = deferred();
    await pressButton(app, APPLY);
    await app.lib.waitFor(() => expect(signupBodies()).toHaveLength(1), { timeout: 3000 });
    expect(enabled(app, APPLY)).toHaveLength(0);
    for (const b of buttons(app, APPLY)) await press(app, b);
    expect(signupBodies()).toHaveLength(1);
  });
  it("AUTH-04 신청에 실패하면 안내(alert)가 보이고 T-01에 남으며 고른 유형·번호가 그대로다", async () => {
    const app = await loginToC04();
    await toT01(app);
    await pressText(app, T01_TYPES.sole);
    await type(app, REG_NO, "123-45-67890");
    d().invokeFail = true;
    await pressButton(app, APPLY);
    await app.lib.waitFor(() => expect(alerts(app).length).toBeGreaterThan(0), { timeout: 3000 });
    expect(valueOf(input(app, REG_NO))).toBe("123-45-67890");
    expect(app.screen.queryAllByText(T02.pending)).toHaveLength(0);
    d().invokeFail = false;
    await pressButton(app, APPLY);
    expect(
      (await app.screen.findAllByText(T02.pending, {}, { timeout: 3000 })).length,
    ).toBeGreaterThan(0);
  });
});

// ===========================================================================
// C4 T-02 승인 대기 홈·거절 상태
// ===========================================================================

describe("#79 C4 T-02 승인 대기 홈 — AUTH-05 (screens T-02, 팀장 결정 5)", () => {
  it("AUTH-05 pending: '운영자 확인 중', 링크는 승인 뒤 열린다는 안내, [프로필 편집]. 상품(T-04) 진입·탭은 없다", async () => {
    const app = await loginToT02({ approval: "pending" });
    const text = allText(app);
    expect(text.split("\n").some((l) => /링크/.test(l) && /승인/.test(l))).toBe(true);
    expect(buttons(app, T02.edit).length).toBeGreaterThan(0);
    expect(text).not.toMatch(/상품/);
    expect(app.screen.queryAllByRole("tab")).toHaveLength(0);
    expect(buttons(app, LOGOUT).length).toBeGreaterThan(0);
  });
  it("AUTH-05 pending: [프로필 편집]을 누르면 T-03(이름 칸에 지금 이름)", async () => {
    const app = await loginToT02({ approval: "pending" });
    await toT03(app);
    expect(valueOf(input(app, /이름/))).toBe("한소리");
  });
  it("AUTH-05 rejected: '가입 신청이 승인되지 않았어요', 문의처 이메일, [로그아웃]만(프로필 편집·다시 신청 없음)", async () => {
    const app = await loginToT02({ approval: "rejected" });
    expect(allText(app)).toContain(SUPPORT_EMAIL);
    expect(buttons(app, LOGOUT).length).toBeGreaterThan(0);
    expect(buttons(app, T02.edit)).toHaveLength(0);
    expect(buttons(app, /신청/)).toHaveLength(0);
    expect(app.screen.queryAllByText(T02.pending)).toHaveLength(0);
    expect(app.screen.queryAllByRole("tab")).toHaveLength(0);
  });
  it.each(["pending", "rejected"] as const)(
    "AUTH-05 %s에서 로그아웃하면 C-02",
    async (approval) => {
      const app = await loginToT02({ approval });
      await pressButton(app, LOGOUT);
      expect(await app.screen.findByRole("button", { name: KAKAO_LABEL })).toBeOnTheScreen();
    },
  );
  it("AUTH-05 내 승인 상태를 읽는 동안에는 T-02·C-04·T-06이 보이지 않고, 읽기에 실패하면 [다시 시도], 다시 시도하면 T-02", async () => {
    d().hold = { match: (t) => t === "trainer_profiles", gate: deferred() };
    const app = await login({ me: { role: "trainer" }, approval: "pending" });
    await flush(app);
    expect(app.screen.queryAllByText(T02.pending)).toHaveLength(0);
    expect(exactText(app, C04.trainer)).toHaveLength(0);
    d().failing = (t) => t === "trainer_profiles";
    const gate = d().hold!.gate;
    d().hold = null;
    await app.lib.act(async () => gate.resolve());
    expect(
      await app.screen.findByRole("button", { name: RETRY }, { timeout: 3000 }),
    ).toBeOnTheScreen();
    expect(app.screen.queryAllByText(T02.pending)).toHaveLength(0);
    d().failing = null;
    await press(app, app.screen.getByRole("button", { name: RETRY }));
    expect(
      (await app.screen.findAllByText(T02.pending, {}, { timeout: 3000 })).length,
    ).toBeGreaterThan(0);
  });
});

// ===========================================================================
// C5 T-03 프로필 편집
// ===========================================================================

describe("#79 C5 T-03 프로필 편집 — TRN-01, TRN-08, MKT-07 (screens T-03, 팀장 결정 6)", () => {
  it("TRN-01 TRN-08 MKT-07 칸: 이름·사진·지역(시·도)·장르 10개·경력·소개·레슨 장소·목록 노출(기본 켜짐). 소개 영상 칸은 없다", async () => {
    const app = await loginToT02({ approval: "pending" });
    await toT03(app);
    for (const l of [/이름/, /경력/, /소개/, /레슨 장소/]) expect(input(app, l)).not.toBeNull();
    expect(buttons(app, PHOTO).length).toBeGreaterThan(0);
    for (const sido of ["서울특별시", "경기도", "부산광역시"])
      expect(exactText(app, sido).length).toBeGreaterThan(0);
    for (const g of GENRE_NAMES) expect(exactText(app, g).length).toBeGreaterThan(0);
    const sw = switchNode(app);
    expect(sw).toBeDefined();
    expect(switchValue(sw as Node)).toBe(true);
    expect(allText(app)).not.toMatch(/영상/);
  });
  it("TRN-01 TRN-08 MKT-07 고쳐 저장: trainer_profiles update(이름·경력·소개·레슨 장소·지역 시·군·구 id·목록 노출), 새 장르 insert", async () => {
    const app = await loginToT02({ approval: "pending", genres: [3] });
    await toT03(app);
    await type(app, /이름/, "한소리 코치");
    await type(app, /경력/, "보컬 트레이너 7년");
    await type(app, /소개/, "호흡부터 차근차근 잡아 드려요.");
    await type(app, /레슨 장소/, "마포 연습실");
    await pressText(app, "서울특별시");
    await pressText(app, "마포구");
    await pressText(app, "발라드");
    await pressText(app, "재즈");
    await toggleSwitch(app, switchNode(app) as Node);
    await pressButton(app, SAVE);
    await app.lib.waitFor(
      () => expect(writesTo("trainer_profiles", "update").length).toBeGreaterThan(0),
      {
        timeout: 3000,
      },
    );
    const merged = Object.assign({}, ...payloads("trainer_profiles", "update")) as Record<
      string,
      unknown
    >;
    expect(merged).toMatchObject({
      display_name: "한소리 코치",
      career: "보컬 트레이너 7년",
      bio: "호흡부터 차근차근 잡아 드려요.",
      lesson_place: "마포 연습실",
      region_id: 2,
      listed: false,
    });
    for (const forbidden of ["approval_status", "is_pilot", "link_slug", "approved_at"])
      expect(forbidden in merged).toBe(false);
    const inserted = [
      ...payloads("trainer_genres", "insert"),
      ...payloads("trainer_genres", "upsert"),
    ].map((p) => p.genre_id);
    expect(inserted).toEqual(expect.arrayContaining([1, 6]));
    expect(inserted).not.toContain(3);
  });
  it("TRN-08 켜져 있던 장르를 끄면 그 장르 행을 지운다(delete)", async () => {
    const app = await loginToT02({ approval: "pending", genres: [3] });
    await toT03(app);
    await pressText(app, "팝");
    await pressButton(app, SAVE);
    await app.lib.waitFor(
      () => expect(writesTo("trainer_genres", "delete").length).toBeGreaterThan(0),
      {
        timeout: 3000,
      },
    );
  });
  it("TRN-01 지역·장르는 비워 둔 채 저장할 수 있다(팀장 결정 6)", async () => {
    const app = await loginToT02({ approval: "pending" });
    await toT03(app);
    await type(app, /이름/, "한소리");
    await pressButton(app, SAVE);
    await app.lib.waitFor(
      () => expect(writesTo("trainer_profiles", "update").length).toBeGreaterThan(0),
      {
        timeout: 3000,
      },
    );
    expect(alerts(app)).toHaveLength(0);
  });
  it.each([
    ["이름 비움", /이름/, ""],
    ["이름 공백뿐", /이름/, "   "],
    ["이름 21자", /이름/, "가".repeat(21)],
    ["소개 1,001자", /소개/, "가".repeat(1001)],
    ["경력 1,001자", /경력/, "가".repeat(1001)],
    ["레슨 장소 201자", /레슨 장소/, "가".repeat(201)],
  ])("TRN-01 %s → 입력 오류, 저장하지 않는다(팀장 결정 6)", async (_n, label, value) => {
    const app = await loginToT02({ approval: "pending" });
    await toT03(app);
    await type(app, label, value);
    const usable = enabled(app, SAVE);
    if (usable.length) {
      await press(app, usable[0]);
      await app.lib.waitFor(() => expect(alerts(app).length).toBeGreaterThan(0), {
        timeout: 3000,
      });
    }
    expect(writesTo("trainer_profiles")).toHaveLength(0);
    expect(valueOf(input(app, label))).toBe(value);
  });
  it("TRN-01 경계값: 이름 20자(앞뒤 공백 포함 입력)·소개 1,000자·경력 1,000자·레슨 장소 200자는 저장된다", async () => {
    const app = await loginToT02({ approval: "pending" });
    await toT03(app);
    await type(app, /이름/, ` ${"가".repeat(20)} `);
    await type(app, /소개/, "나".repeat(1000));
    await type(app, /경력/, "다".repeat(1000));
    await type(app, /레슨 장소/, "라".repeat(200));
    await pressButton(app, SAVE);
    await app.lib.waitFor(
      () => expect(writesTo("trainer_profiles", "update").length).toBeGreaterThan(0),
      {
        timeout: 3000,
      },
    );
    const merged = Object.assign({}, ...payloads("trainer_profiles", "update")) as Record<
      string,
      unknown
    >;
    expect(String(merged.display_name).trim()).toBe("가".repeat(20));
    expect(alerts(app)).toHaveLength(0);
  });
  it("TRN-01 저장 중에는 [저장]을 다시 누를 수 없다", async () => {
    const app = await loginToT02({ approval: "pending" });
    await toT03(app);
    await type(app, /이름/, "한소리 코치");
    d().hold = { match: (t) => t === "trainer_profiles", gate: deferred() };
    await pressButton(app, SAVE);
    await app.lib.waitFor(() => expect(writesTo("trainer_profiles", "update").length).toBe(1), {
      timeout: 3000,
    });
    expect(enabled(app, SAVE)).toHaveLength(0);
    for (const b of buttons(app, SAVE)) await press(app, b);
    expect(writesTo("trainer_profiles", "update")).toHaveLength(1);
  });
  it("TRN-01 저장에 실패하면 안내(alert)가 보이고 입력값이 그대로다", async () => {
    const app = await loginToT02({ approval: "pending" });
    await toT03(app);
    await type(app, /이름/, "한소리 코치");
    await type(app, /소개/, "바뀐 소개");
    d().failWrite = (t) => (t === "trainer_profiles" ? "QA 대역: 저장 실패" : null);
    await pressButton(app, SAVE);
    await app.lib.waitFor(() => expect(alerts(app).length).toBeGreaterThan(0), { timeout: 3000 });
    expect(valueOf(input(app, /이름/))).toBe("한소리 코치");
    expect(valueOf(input(app, /소개/))).toBe("바뀐 소개");
  });
  it("TRN-08 지역·장르 목록을 읽는 동안 로딩('불러오는 중'), 실패하면 [다시 시도], 다시 시도하면 칸이 보인다", async () => {
    const app = await loginToT02({ approval: "pending" });
    d().hold = { match: (t) => t === "regions" || t === "genres", gate: deferred() };
    await pressButton(app, T02.edit);
    await app.lib.waitFor(() => expect(loadingShown(app)).toBe(true), { timeout: 3000 });
    d().failing = (t) => t === "regions" || t === "genres";
    const gate = d().hold!.gate;
    d().hold = null;
    await app.lib.act(async () => gate.resolve());
    expect(
      await app.screen.findByRole("button", { name: RETRY }, { timeout: 3000 }),
    ).toBeOnTheScreen();
    d().failing = null;
    await press(app, app.screen.getByRole("button", { name: RETRY }));
    await findInput(app, /이름/);
    await app.lib.waitFor(() => expect(exactText(app, "발라드").length).toBeGreaterThan(0), {
      timeout: 3000,
    });
  });
  it("TRN-01 사진을 바꾸면 '<내 id>/….jpg'로 올리고 users.profile_image_url을 그 주소로 바꾸며, 이전 파일을 지운다(팀장 결정 4)", async () => {
    const oldPath = `${ME}/old-photo.jpg`;
    const app = await loginToT02({ approval: "pending", photo: publicUrlOf(oldPath) });
    await toT03(app);
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
    const up = d().uploads[0]!;
    expect(up.bucket).toBe("profile-images");
    expect(up.path).toMatch(new RegExp(`^${ME}/[^/]+\\.jpe?g$`));
    expect(up.path).not.toBe(oldPath);
    expect(up.contentType).toBe("image/jpeg");
    await pressButton(app, SAVE);
    await app.lib.waitFor(
      () =>
        expect(payloads("users", "update").map((p) => p.profile_image_url)).toContain(
          publicUrlOf(up.path),
        ),
      { timeout: 3000 },
    );
    await app.lib.waitFor(
      () =>
        expect(
          d().removes.flatMap((r) => (r.bucket === "profile-images" ? r.paths : [])),
        ).toContain(oldPath),
      { timeout: 3000 },
    );
    // users update는 사진 칸만(닉네임·역할·상태를 쓰지 않는다)
    for (const p of payloads("users", "update"))
      expect(Object.keys(p).filter((k) => k !== "profile_image_url")).toEqual([]);
  });
  // QA 추가(판정): 이전 파일은 새 주소가 저장된 뒤에만 지운다(팀장 결정 4 "사진을 바꾸면"). 저장이 실패하면 지금 쓰는 사진이 남아야 한다
  it("TRN-01 사진을 바꾼 뒤 users 저장이 실패하면 이전 파일을 지우지 않고, 안내가 보인다(팀장 결정 4)", async () => {
    const oldPath = `${ME}/old-photo.jpg`;
    const app = await loginToT02({ approval: "pending", photo: publicUrlOf(oldPath) });
    await toT03(app);
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
    d().failWrite = (t, op) => (t === "users" && op === "update" ? "QA 대역: 저장 실패" : null);
    await pressButton(app, SAVE);
    await app.lib.waitFor(() => expect(alerts(app).length).toBeGreaterThan(0), { timeout: 3000 });
    await flush(app);
    expect(
      d().removes.flatMap((r) => (r.bucket === "profile-images" ? r.paths : [])),
    ).not.toContain(oldPath);
  });
  it("TRN-01 저장하기 전에 사진을 두 번 고르면 처음 올린 파일만 지우고, 지금 쓰는 사진은 저장 전까지 지우지 않는다(팀장 결정 4)", async () => {
    const oldPath = `${ME}/old-photo.jpg`;
    const app = await loginToT02({ approval: "pending", photo: publicUrlOf(oldPath) });
    await toT03(app);
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(2), { timeout: 3000 });
    const [first, second] = d().uploads as unknown as [{ path: string }, { path: string }];
    const removed = () =>
      d().removes.flatMap((r) => (r.bucket === "profile-images" ? r.paths : []));
    await app.lib.waitFor(() => expect(removed()).toContain(first.path), { timeout: 3000 });
    expect(removed()).not.toContain(oldPath);
    expect(removed()).not.toContain(second.path);
    // 지우는 파일은 모두 내 폴더 안이다(저장소 정책: 본인 폴더만)
    for (const path of removed()) expect(path.startsWith(`${ME}/`)).toBe(true);
  });
});

// ===========================================================================
// C6 가입을 끝내지 않은 계정·앱 재시작
// ===========================================================================

describe("#79 C6 가입을 끝내지 않은 계정은 남은 단계로 — screens 1장 파일럿 예외 (팀장 결정 1)", () => {
  it("screens 1장 '가입 이어서 하기'·'본인인증은 준비 중' 자리 표시는 없다(C-04로 간다)", async () => {
    const app = await loginToC04();
    expect(allText(app)).not.toMatch(/가입 이어서 하기|본인인증은 준비 중/);
  });
  it("AUTH-02 C-05까지 가서 닉네임을 넣고 앱을 끄면, 다시 켰을 때 C-04부터이고 입력한 닉네임은 남지 않는다", async () => {
    const app = await loginToC04();
    await toC05(app, "student");
    await type(app, NICK, "중간고래");
    const again = await startApp();
    await again.screen.findByText(C04.trainer, {}, { timeout: 3000 });
    expect(input(again, NICK)).toBeNull();
    await toC05(again, "student");
    expect(valueOf(input(again, NICK)) ?? "").not.toBe("중간고래");
    expect(d().invokes).toHaveLength(0);
  });
  it("AUTH-02 트레이너가 T-01에서 앱을 끄면 다시 켰을 때 C-04부터다(users 행이 없으므로)", async () => {
    const app = await loginToC04();
    await toT01(app);
    const again = await startApp();
    expect(await again.screen.findByText(C04.trainer, {}, { timeout: 3000 })).toBeOnTheScreen();
    expect(exactText(again, T01_TYPES.sole)).toHaveLength(0);
  });
  it("AUTH-05 트레이너 가입을 마친 뒤 앱을 다시 켜면 T-02(pending)로 간다", async () => {
    const app = await loginToC04();
    await toT01(app);
    await pressText(app, T01_TYPES.individual);
    await pressButton(app, APPLY);
    await app.screen.findAllByText(T02.pending, {}, { timeout: 3000 });
    const again = await startApp();
    expect(
      (await again.screen.findAllByText(T02.pending, {}, { timeout: 3000 })).length,
    ).toBeGreaterThan(0);
  });
});

// ===========================================================================
// C7 기존 분기 회귀 (자세한 회귀는 #56·#63·#71·#73 인수 테스트)
// ===========================================================================

describe("#79 C7 기존 분기 회귀 — AUTH-02 (2026-12-08 결정 (3))", () => {
  it("AUTH-02 수강 관계 없는 학생 → S-05와 학생 탭", async () => {
    const app = await login({ me: { role: "student" } });
    expect(await app.screen.findByText(S05_LEAD, {}, { timeout: 3000 })).toBeOnTheScreen();
    expect(exactText(app, C04.trainer)).toHaveLength(0);
  });
  it.each(["approved", "suspended"] as const)(
    "AUTH-02 트레이너 %s → 트레이너 탭(T-06), T-02 아님",
    async (approval) => {
      const app = await login({ me: { role: "trainer" }, approval });
      expect(
        await app.screen.findByRole("tab", { name: "학생" }, { timeout: 3000 }),
      ).toBeOnTheScreen();
      expect(app.screen.queryAllByText(T02.pending)).toHaveLength(0);
      expect(app.screen.queryAllByText(T02.rejected)).toHaveLength(0);
    },
  );
  it("AUTH-02 운영자 → 지금처럼 '준비 중' 자리 표시(C-04·T-02 아님)", async () => {
    const app = await login({ me: { role: "admin" } });
    expect(
      await app.screen.findByRole("button", { name: LOGOUT }, { timeout: 3000 }),
    ).toBeOnTheScreen();
    expect(app.screen.getAllByText(/준비 중/).length).toBeGreaterThan(0);
    expect(exactText(app, C04.trainer)).toHaveLength(0);
    expect(app.screen.queryAllByText(T02.pending)).toHaveLength(0);
  });
  // #169부터 탈퇴 계정은 '준비 중' 자리 표시 대신 "탈퇴한 계정이에요" 화면(이슈 #169 완료 조건 4, 팀장 결정 T6,
  // docs/erd.md 2장 "탈퇴 처리"). 화면 내용(삭제 예정일·문의처)은 169-app 인수 테스트가 본다.
  it("AUTH-02 AUTH-07 탈퇴 학생 → '탈퇴한 계정이에요'와 [로그아웃](C-04·T-02·'준비 중' 아님)", async () => {
    const app = await login({ me: { role: "student", status: "withdrawn" } });
    expect(
      await app.screen.findByText("탈퇴한 계정이에요", {}, { timeout: 3000 }),
    ).toBeOnTheScreen();
    expect(
      await app.screen.findByRole("button", { name: LOGOUT }, { timeout: 3000 }),
    ).toBeOnTheScreen();
    expect(app.screen.queryAllByText(/준비 중/)).toHaveLength(0);
    expect(exactText(app, C04.trainer)).toHaveLength(0);
    expect(app.screen.queryAllByText(T02.pending)).toHaveLength(0);
  });
});
