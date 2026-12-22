// #142 파일럿 프로필 수정 인수 테스트(QA) — 렌더 테스트. 완료 조건 1~17(학생 1~9, 트레이너 10~17).
// 근거: 이슈 #142 완료 조건(기획), docs/screens.md S-19·T-03·T-23 #142 줄·docs/decisions.md 2026-12-15 #142(문서 PR #143, 아직 main 밖),
//   C-05·T-03 입력 검사·안내 문구(#79 팀장 결정 2·4·6, docs/screens.md C-05·T-03), #138 사진 올리기(pickAndUploadProfilePhoto).
//   PRD AUTH-06, AUTH-07, TRN-01, TRN-08, MKT-07, ADM-02. DB 쪽(RLS로 저장되는지)은 supabase/tests/acceptance/142-profile-edit-rls.test.ts.
// 대역(Supabase·사진 고르기·줄이기·파일 읽기·저장소)은 79-app.test.tsx와 같다. 다른 점: update를 표에 덮어쓴다(applyUpdates,
//   저장한 값을 다시 읽는 S-19·T-23 머리·S-01·S-20 판정), Alert.alert 호출을 모은다("준비 중이에요"·확인 창 없음 판정).
//
// 학생 프로필 수정 화면 디자인(아트보드)은 아직 없다(이슈 #142 디자인 "필요(작음)"). 그래서 배치는 단정하지 않고
//   완료 조건과 문서에 있는 문구·흐름·쓰기만 본다. 단정하는 글자: "준비 중이에요"(#134), "저장했어요"(T-03·screens S-19 #142),
//   "저장하지 못했어요. 입력한 내용은 그대로 있어요. 다시 시도해 주세요."(이슈 완료 조건 7), 닉네임 오류 "닉네임은 2~12자로 입력해 주세요."(C-05),
//   사진 실패 안내의 앞부분 "사진을 올리지 못했어요"(C-05·T-03 공통, 뒤 문장은 디자인이 다듬는다).
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(화면을 찾는 방법·외부 경계). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// - S-19·T-23 줄: #134·#81 그대로 role button, 이름에 "프로필 수정"(S-19)·"프로필 편집"(T-23). 주소(라우트)는 개발이 정한다.
// - 학생 프로필 수정 화면: 닉네임 TextInput의 accessibilityLabel(또는 placeholder)에 "닉네임"(C-05와 같다),
//   사진 = role button, 이름에 "사진"(C-05 AvatarPicker와 같다), 저장 = role button, 이름 "저장".
//   지금 사진은 그 화면(닉네임 칸과 [저장]을 함께 담은 가장 가까운 요소) 안 Image의 source.uri로 본다(없으면 profile-images 주소 Image 없음).
//   뒤로 가기 = role button "뒤로 가기"(AppBar). 저장 성공 안내 "저장했어요"는 화면 글(토스트)이다.
//   오류·실패 안내는 화면 글. 사진 실패 안내는 accessibilityRole "alert"(InlineAlert, C-05·T-03과 같다).
//   저장은 users update 하나(nickname·profile_image_url만, 내 id 행). 가입 함수(complete-signup)를 다시 부르지 않는다.
//   사진을 바꿔 저장하면 앞 사진 파일을 저장소 remove([<내 id>/<파일>])로 지운다(T-03과 같다).
// - T-03: #79 계약 그대로(TextInput label "이름"·"경력"·"소개"·"레슨 장소", 지역·장르 칩 accessibilityState.selected,
//   목록 노출 role "switch", 저장 role button "저장", 뒤로 가기 role button "뒤로 가기").
// - 머리(S-19·T-23): 이름(닉네임·트레이너 이름) 글자와 caption("학생"·"트레이너")을 함께 담은 가장 가까운 요소에서
//   줄(role button)을 담기 직전까지 넓힌 영역의 Image source.uri로 사진을 본다(#134와 같다).
// - 돌아오면 내 정보를 다시 읽는다(AccountProvider reload 등 방법은 개발이 정한다). 대역은 update를 표에 덮어쓴다.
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

const ME = "0f142a0a-0000-4000-8000-0000000qa142";
const id = (n: number) => `00000000-0000-4142-8142-${String(n).padStart(12, "0")}`;
/** 다른 학생(완료 조건 9: 내 저장이 남의 행을 바꾸지 않는다) */
const OTHER_STUDENT = id(21);
/** 트레이너가 저장한 값을 S-20·S-01에서 볼 학생(수강 관계 없음) */
const VIEWER = id(22);
const OTHER_TRAINER = id(11);
const TEST_SUPABASE_URL = "https://qa142testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa142_test_key";
const SUPPORT_EMAIL = "qa142-help@example.test";
const EXPO_GO_REDIRECT = "exp://127.0.0.1:8081/--/auth/callback";
const publicUrlOf = (path: string) =>
  `${TEST_SUPABASE_URL}/storage/v1/object/public/profile-images/${path}`;
const OLD_PATH = `${ME}/old-photo-142.jpg`;
const OLD_PHOTO = publicUrlOf(OLD_PATH);

const REGIONS: Row[] = [
  [1, "서울특별시", "강남구"],
  [2, "서울특별시", "마포구"],
  [3, "경기도", "성남시"],
  [4, "경기도", "수원시"],
  [5, "부산광역시", "해운대구"],
].map(([rid, sido, sigungu]) => ({ id: rid, sido, sigungu, created_at: "2026-11-01T00:00:00Z" }));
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

/** 트레이너의 저장된 T-03 값(완료 조건 10: 채워져 있다) */
const SAVED = {
  display_name: "한소리",
  career: "보컬 트레이너 5년",
  bio: "호흡부터 차근차근 잡아 드려요.",
  lesson_place: "성남 연습실",
  region_id: 3, // 경기도 성남시
  genres: [1, 6], // 발라드, 재즈
} as const;
const MY_NICK = "기존닉네임";

type Approval = "pending" | "approved" | "rejected" | "suspended";
type World = {
  role: "student" | "trainer";
  approval?: Approval;
  photo?: string | null;
  listed?: boolean;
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

const userRow = (
  uid: string,
  role: string,
  nickname: string,
  photo: string | null = null,
): Row => ({
  id: uid,
  role,
  nickname,
  profile_image_url: photo,
  status: "active",
  created_at: "2026-12-01T00:00:00Z",
});

function buildWorld(w: World): Tables {
  const tables: Tables = Object.fromEntries(EMPTY_TABLES.map((t) => [t, [] as Row[]]));
  tables.regions = REGIONS.map((r) => ({ ...r }));
  tables.genres = GENRES.map((g) => ({ ...g }));
  tables.users = [
    userRow(ME, w.role, MY_NICK, w.photo ?? null),
    userRow(OTHER_STUDENT, "student", "다른학생"),
    userRow(VIEWER, "student", "보는학생"),
    userRow(OTHER_TRAINER, "trainer", "다른코치닉"),
  ];
  tables.trainer_profiles = [
    {
      user_id: OTHER_TRAINER,
      display_name: "다른 코치",
      bio: null,
      career: null,
      lesson_place: null,
      region_id: 1,
      link_slug: "qa142other01",
      approval_status: "approved",
      is_pilot: true,
      listed: true,
      approved_at: "2026-11-01T00:00:00Z",
      created_at: "2026-11-01T00:00:00Z",
    },
  ];
  tables.trainer_genres = [];
  if (w.role === "trainer") {
    const approval = w.approval ?? "approved";
    tables.trainer_profiles.unshift({
      user_id: ME,
      display_name: SAVED.display_name,
      bio: SAVED.bio,
      career: SAVED.career,
      lesson_place: SAVED.lesson_place,
      region_id: SAVED.region_id,
      link_slug: "qa142me00001",
      approval_status: approval,
      is_pilot: false,
      listed: w.listed ?? true,
      approved_at:
        approval === "approved" || approval === "suspended" ? "2026-12-02T00:00:00Z" : null,
      created_at: "2026-12-01T00:00:00Z",
    });
    for (const g of SAVED.genres)
      tables.trainer_genres.push({
        id: id(500 + g),
        trainer_id: ME,
        genre_id: g,
        created_at: "2026-12-01T00:00:00Z",
      });
  }
  return tables;
}

/** #142는 가입 함수를 부르지 않는다. 불리면 이미 가입한 사람이므로 서버처럼 already_registered */
function mockApplySignup(_t: Tables, _body: unknown): string | null {
  return "already_registered";
}

// ---------------------------------------------------------------------------
// 테스트 대역 (79-app.test.tsx와 같다 + update 덮어쓰기)
// ---------------------------------------------------------------------------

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
    tables: buildWorld({ role: "student" }) as Tables,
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
const DOUBLES_KEY = "__qa142_doubles__";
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
          access_token: "qa142-access-token",
          refresh_token: "qa142-refresh-token",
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
        applyUpdates: true,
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
                  id: "qa142",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async () => ({
            data: {
              provider: "kakao",
              url: "https://qa142testref.supabase.co/auth/v1/authorize?provider=kakao",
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
          error: { message: "QA 대역: #142는 rpc를 쓰지 않는다", code: "PGRST202" },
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
            uri: "file:///qa142/picked.heic",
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
  const saved = { uri: "file:///qa142/resized.jpg", width: 768, height: 1024 };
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
      url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa142-auth-code`,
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
// 앱 켜기·화면 읽기 (#79·#134와 같은 방법)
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
let alertSpies: jest.SpyInstance[] = [];

async function startApp() {
  await stopApp();
  jest.resetModules();
  for (const [name, mod] of sharedLibs) jest.doMock(name, () => mod);
  const router = await routerTesting.renderRouter("./app", { initialUrl: "/" });
  // #79와 같다: 앱이 "expo"를 다시 읽으면 전역 fetch가 바뀐다. 앱을 띄운 뒤 파일 읽기 대역을 다시 건다.
  installFileFetch();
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
function visible(app: App, node: unknown): boolean {
  for (let n: Node | null = node as Node; n; n = n.parent) if (hidden(app, n)) return false;
  return true;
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
function isTab(node: unknown): boolean {
  return (node as Node).props.accessibilityRole === "tab" || (node as Node).props.role === "tab";
}
function buttons(app: App, name: RegExp | string): Node[] {
  return (
    app.screen.queryAllByRole("button", { name, includeHiddenElements: true }) as unknown as Node[]
  ).filter((b) => visible(app, b) && !isTab(b));
}
const enabled = (app: App, name: RegExp | string) =>
  buttons(app, name).filter((b) => !isDisabled(b));
async function pressButton(app: App, name: RegExp | string) {
  await app.lib.waitFor(() => expect(enabled(app, name).length).toBeGreaterThan(0), {
    timeout: 3000,
  });
  await press(app, enabled(app, name)[0]);
}
function tab(app: App, label: string): Node | undefined {
  return (
    app.screen.queryAllByRole("tab", {
      name: label,
      includeHiddenElements: true,
    }) as unknown as Node[]
  ).find((t) => visible(app, t));
}
/** label(accessibilityLabel) 또는 placeholder로 찾은 보이는 TextInput */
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
const alertNodes = (app: App) =>
  (app.screen.queryAllByRole("alert", { includeHiddenElements: true }) as unknown as Node[]).filter(
    (n) => visible(app, n),
  );
/** 요소와 그 아래의 글자·accessibilityLabel을 모두 모은다 */
function textOf(n: Node | string): string {
  if (typeof n === "string") return n;
  const label = typeof n.props.accessibilityLabel === "string" ? n.props.accessibilityLabel : "";
  return [label, ...n.children.map(textOf)].join(" ");
}
const pathname = (app: App) => app.router.getPathname();
const LOADING_LABEL = "불러오는 중";
const loadingShown = (app: App) => app.screen.queryAllByLabelText(LOADING_LABEL).length > 0;
const alertCalls = (): unknown[][] => alertSpies.flatMap((s) => s.mock.calls as unknown[][]);
const alertTexts = () =>
  alertCalls().map((c) =>
    c
      .slice(0, 2)
      .filter((v: unknown) => typeof v === "string")
      .join(" "),
  );
const preparingCount = (app: App) =>
  alertTexts().filter((s) => s.includes(PREPARING)).length +
  (allText(app).match(/준비 중이에요/g) ?? []).length;

function contains(ancestor: Node, node: Node): boolean {
  for (let n: Node | null = node; n; n = n.parent) if (n === ancestor) return true;
  return false;
}
function commonAncestor(a: Node, b: Node): Node | null {
  for (let n: Node | null = a; n; n = n.parent) if (contains(n, b)) return n;
  return null;
}
function insideTab(node: Node): boolean {
  for (let n: Node | null = node; n; n = n.parent) if (isTab(n)) return true;
  return false;
}
/** 화면 글 노드 중 글자가 정확히 text인 것(탭바 글자는 뺀다) */
function textNodes(app: App, text: string): Node[] {
  return allNodes(app).filter(
    (n) => !insideTab(n) && n.children.some((c) => typeof c === "string" && c.trim() === text),
  );
}
function hasButton(root: Node): boolean {
  const isButton = (x: Node) => x.props.accessibilityRole === "button" || x.props.role === "button";
  const walk = (x: Node | string): boolean =>
    typeof x !== "string" && (isButton(x) || x.children.some(walk));
  return walk(root);
}
/** 내 정보 머리: 이름과 caption을 함께 담은 가장 가까운 요소에서 줄(role button)을 담기 직전까지 넓힌 영역(#134) */
function meHeader(app: App, name: string, caption: string): Node | null {
  for (const a of textNodes(app, name))
    for (const b of textNodes(app, caption)) {
      const c = commonAncestor(a, b);
      if (!c) continue;
      let cur = c;
      while (cur.parent && !hasButton(cur.parent)) cur = cur.parent;
      return cur;
    }
  return null;
}
function imageUris(root: Node): string[] {
  const out: string[] = [];
  const walk = (n: Node | string) => {
    if (typeof n === "string") return;
    const src = n.props.source as { uri?: unknown } | { uri?: unknown }[] | undefined;
    const list = Array.isArray(src) ? src : src && typeof src === "object" ? [src] : [];
    for (const s of list) if (typeof s?.uri === "string" && !out.includes(s.uri)) out.push(s.uri);
    n.children.forEach(walk);
  };
  walk(root);
  return out;
}
/** 프로필 사진 주소(profile-images)만 */
const photoUris = (root: Node) => imageUris(root).filter((u) => u.includes("/profile-images/"));

// 문구(문서·이슈에 있는 것만)
const KAKAO_LABEL = "카카오로 시작하기";
const ME_TAB = "내 정보";
const PREPARING = "준비 중이에요";
const SAVED_TEXT = "저장했어요";
const SAVE_FAIL = "저장하지 못했어요. 입력한 내용은 그대로 있어요. 다시 시도해 주세요.";
const NICK_ERROR = "닉네임은 2~12자로 입력해 주세요.";
const PHOTO_FAIL = /사진을 올리지 못했어요/;
const T02 = { pending: /운영자 확인 중/, rejected: /가입 신청이 승인되지 않았어요/ };
const NICK = /닉네임/;
const NAME = /^이름$/;
const SAVE = /^저장$/;
const PHOTO = /사진/;
const BACK = /^뒤로 가기$/;
const S19_EDIT = /프로필 수정/;
const T23_EDIT = /프로필 편집/;
const T23_SHARE = /링크 공유/;
const LOGOUT = /^로그아웃$/;
/** S-19에서 계속 "준비 중"인 줄(완료 조건 1). #182: "설정"은 C-07을 연다(182-settings-app 완료 조건 1) */
const S19_PREPARING: [string, RegExp][] = [
  ["수강권", /수강권/],
  ["결제 내역", /결제 내역/],
];
/** T-23에서 계속 "준비 중"인 줄(완료 조건 16). #182: "설정"은 C-07을 연다(182-settings-app 완료 조건 1) */
const T23_PREPARING: [string, RegExp][] = [
  ["레슨 상품", /상품/],
  ["받은 후기", /후기/],
  ["정산 계좌", /정산 계좌/],
  ["정산 내역", /정산 내역/],
];

/** 줄(role button, 탭·[로그아웃]·[링크 공유] 제외) */
function rowButtons(app: App, re: RegExp): Node[] {
  return buttons(app, re).filter(
    (b) => !LOGOUT.test(textOf(b).trim()) && !(re !== T23_SHARE && T23_SHARE.test(textOf(b))),
  );
}
const writesTo = (table: string, op?: string) =>
  d().writes.filter((w) => w.table === table && (!op || w.op === op));
const payloads = (table: string, op: string) =>
  writesTo(table, op).flatMap(
    (w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Record<string, unknown>[],
  );
const userRowOf = (uid: string) => (d().tables.users ?? []).find((u) => u.id === uid) as Row;
const profileOf = (uid: string) =>
  (d().tables.trainer_profiles ?? []).find((p) => p.user_id === uid) as Row;
const removedPaths = () =>
  d().removes.flatMap((r) => (r.bucket === "profile-images" ? r.paths : []));
const switchNode = (app: App) =>
  (app.screen.queryAllByRole("switch", { includeHiddenElements: true }) as unknown as Node[]).find(
    (n) => visible(app, n),
  );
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
/** 칩(지역·장르)이 골라져 있는가: 그 글자 요소나 조상의 accessibilityState.selected·checked */
function chipSelected(app: App, label: string): boolean {
  return exactText(app, label).some((n) => {
    for (let c: Node | null = n; c; c = c.parent) {
      const st = c.props.accessibilityState as
        { selected?: boolean; checked?: boolean } | undefined;
      if (st && (st.selected === true || st.checked === true)) return true;
      if (c.props.accessibilityRole === "button") return false;
    }
    return false;
  });
}
/** app/ 아래 정적 라우트 파일 중 경로가 re에 맞는 것들의 주소(#79 staticRoute와 같은 규칙) */
function staticRoutes(re: RegExp): string[] {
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
  return files
    .map((p) => relative(appDir, p).replace(/\\/g, "/"))
    .filter((p) => re.test(p) && !/\[/.test(p))
    .map(
      (p) =>
        "/" +
        p
          .replace(/\.tsx?$/, "")
          .split("/")
          .filter((seg) => !/^\(.*\)$/.test(seg) && seg !== "index")
          .join("/"),
    );
}
/** 주소를 직접 연다. testRouter.push는 도착 주소까지 단정하므로(Redirect면 실패) expo-router의 router.push를 쓴다 */
async function openRoute(app: App, url: string) {
  const { router } = sharedLibs.get("expo-router") as { router: { push: (href: never) => void } };
  await app.lib.act(async () => {
    router.push(url as never);
  });
  await flush(app);
}

// --- 로그인·화면 열기 --------------------------------------------------------

/** 표는 그대로 두고 uid로 새로 로그인한다(앱을 새로 켠다) */
async function loginAs(uid: string) {
  d().userId = uid;
  d().memoryStore = {};
  d().asyncStore = {};
  d().secureStore = {};
  const app = await startApp();
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
  return app;
}
async function login(world: World) {
  d().tables = buildWorld(world);
  return loginAs(ME);
}
/** 탭바 [내 정보]를 누르고 그 화면의 줄 re가 보일 때까지 기다린다 */
async function openMeTab(app: App, row: RegExp) {
  await app.lib.waitFor(() => expect(tab(app, ME_TAB)).toBeTruthy(), { timeout: 3000 });
  await press(app, tab(app, ME_TAB));
  await app.lib.waitFor(() => expect(rowButtons(app, row).length).toBeGreaterThan(0), {
    timeout: 3000,
  });
}
/** 학생 S-19 */
async function loginToS19(opts: { photo?: string | null } = {}) {
  const app = await login({ role: "student", photo: opts.photo ?? null });
  await openMeTab(app, S19_EDIT);
  return app;
}
/** 학생 프로필 수정 화면이 열렸는가(닉네임 칸과 [저장]) */
async function waitStudentEdit(app: App) {
  await findInput(app, NICK);
  await app.lib.waitFor(() => expect(buttons(app, SAVE).length).toBeGreaterThan(0), {
    timeout: 3000,
  });
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
}
/** S-19 [프로필 수정] → 학생 프로필 수정 화면 */
async function openStudentEdit(app: App) {
  const row = rowButtons(app, S19_EDIT)[0];
  if (!row) throw new Error('S-19에 "프로필 수정" 줄(role button)이 없다');
  await press(app, row);
  await waitStudentEdit(app);
}
async function loginToStudentEdit(opts: { photo?: string | null } = {}) {
  const app = await loginToS19(opts);
  await openStudentEdit(app);
  return app;
}
/** 학생 프로필 수정 화면 영역: 닉네임 칸과 [저장]을 함께 담은 가장 가까운 요소 */
function editRegion(app: App): Node {
  const nick = input(app, NICK);
  const save = buttons(app, SAVE)[0];
  if (!nick || !save) throw new Error("학생 프로필 수정 화면(닉네임 칸·[저장])이 보이지 않는다");
  return commonAncestor(nick, save) as Node;
}
/** 트레이너 T-23 */
async function loginToT23(world: Omit<World, "role"> = {}) {
  const app = await login({ role: "trainer", approval: "approved", ...world });
  await openMeTab(app, T23_SHARE);
  return app;
}
async function waitT03(app: App) {
  await findInput(app, NAME);
  await app.lib.waitFor(() => expect(loadingShown(app)).toBe(false), { timeout: 3000 });
  await app.lib.waitFor(() => expect(exactText(app, "발라드").length).toBeGreaterThan(0), {
    timeout: 3000,
  });
}
/** T-23 [프로필 편집] → T-03 */
async function openT03FromT23(app: App) {
  const row = rowButtons(app, T23_EDIT)[0];
  if (!row) throw new Error('T-23에 "프로필 편집" 줄(role button)이 없다');
  await press(app, row);
  await waitT03(app);
}
async function loginToT03(world: Omit<World, "role"> = {}) {
  const app = await loginToT23(world);
  await openT03FromT23(app);
  return app;
}
async function pressBack(app: App) {
  await pressButton(app, BACK);
}
/** 다른 학생(VIEWER)으로 로그인해 찾기 탭(S-20) 목록을 연다 */
async function viewerOnS20() {
  const app = await loginAs(VIEWER);
  await app.lib.waitFor(() => expect(tab(app, "찾기")).toBeTruthy(), { timeout: 3000 });
  await press(app, tab(app, "찾기"));
  await app.screen.findByText(/^트레이너 \d+명$/, {}, { timeout: 3000 });
  // 같은 목록의 다른 트레이너가 보이는지(목록을 다 읽었는지)
  await app.screen.findByText("다른 코치", {}, { timeout: 3000 });
  return app;
}

// ---------------------------------------------------------------------------

jest.setTimeout(60_000);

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
  alertSpies = [];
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
// 학생: S-19 → 프로필 수정 (완료 조건 1~9)
// ===========================================================================

describe("#142 완료 조건 1 S-19 [프로필 수정]은 '준비 중' 대신 프로필 수정 화면을 연다 — AUTH-06", () => {
  it("AUTH-06 [프로필 수정]을 누르면 '준비 중이에요' 안내 없이 닉네임 칸·[저장]이 있는 프로필 수정 화면이 열린다", async () => {
    const app = await loginToS19();
    const before = preparingCount(app);
    await openStudentEdit(app);
    expect(preparingCount(app)).toBe(before);
    expect(buttons(app, PHOTO).length).toBeGreaterThan(0);
  });
  it.each(S19_PREPARING)(
    "AUTH-07 S-19 '%s' 줄은 여전히 '준비 중이에요' 안내만 띄우고 S-19에 남는다",
    async (name, re) => {
      const app = await loginToS19();
      const row = rowButtons(app, re)[0];
      if (!row) throw new Error(`S-19에 "${name}" 줄이 없다`);
      const before = preparingCount(app);
      const path = pathname(app);
      const writes = d().writes.length;
      await press(app, row);
      await app.lib.waitFor(() => expect(preparingCount(app)).toBeGreaterThan(before));
      expect(pathname(app)).toBe(path);
      expect(input(app, NICK)).toBeNull();
      expect(d().writes.length).toBe(writes);
    },
  );
});

describe("#142 완료 조건 2 프로필 수정 화면을 열면 저장된 닉네임·사진이 채워져 있다 — AUTH-06", () => {
  it("AUTH-06 닉네임 칸에 지금 닉네임, 사진이 없으면 기본 모양(사진 주소 Image 없음)", async () => {
    const app = await loginToStudentEdit();
    expect(valueOf(input(app, NICK))).toBe(MY_NICK);
    expect(photoUris(editRegion(app))).toEqual([]);
  });
  it("AUTH-06 사진이 있으면 그 사진(users.profile_image_url)이 보인다", async () => {
    const app = await loginToStudentEdit({ photo: OLD_PHOTO });
    expect(valueOf(input(app, NICK))).toBe(MY_NICK);
    expect(photoUris(editRegion(app))).toEqual([OLD_PHOTO]);
  });
});

describe("#142 완료 조건 3 닉네임을 바꿔 [저장]하면 앞뒤 공백을 지운 값이 저장되고 화면에 남아 '저장했어요' — AUTH-06", () => {
  it.each([
    ["앞뒤 공백 포함", "  노래하는고래  ", "노래하는고래"],
    ["경계값 2자(앞뒤 공백)", " 가나 ", "가나"],
    ["경계값 12자", "가나다라마바사아자차카타", "가나다라마바사아자차카타"],
    ["가운데 공백은 그대로", "노래 하는 고래", "노래 하는 고래"],
  ])("AUTH-06 %s: '%s' → users.nickname '%s'", async (_n, typed, stored) => {
    const app = await loginToStudentEdit();
    await type(app, NICK, typed);
    await pressButton(app, SAVE);
    await app.lib.waitFor(() => expect(userRowOf(ME).nickname).toBe(stored), { timeout: 3000 });
    expect(payloads("users", "update").map((p) => p.nickname)).toContain(stored);
    expect(await app.screen.findByText(SAVED_TEXT, {}, { timeout: 3000 })).toBeOnTheScreen();
    // 화면에 남는다(S-19로 돌아가지 않는다)
    expect(input(app, NICK)).not.toBeNull();
    expect(rowButtons(app, S19_EDIT)).toHaveLength(0);
  });
});

describe("#142 완료 조건 4 닉네임이 2자 미만·12자 초과면 저장하지 않고 C-05와 같은 오류 안내 — AUTH-06", () => {
  it.each([
    ["1자(앞뒤 공백을 지우면)", " 가 "],
    ["공백뿐", "    "],
    ["13자", "가나다라마바사아자차카타파"],
  ])("AUTH-06 %s → '닉네임은 2~12자로 입력해 주세요.', users를 쓰지 않는다", async (_n, nick) => {
    const app = await loginToStudentEdit();
    await type(app, NICK, nick);
    // C-05처럼 칸을 벗어나면(blur) 또는 [저장]을 누르면 오류 문구가 보여야 한다([저장]이 꺼져 있으면 누르지 않는다)
    await app.lib.act(async () => {
      app.lib.fireEvent(input(app, NICK) as never, "blur");
    });
    for (const b of enabled(app, SAVE)) await press(app, b);
    expect(await app.screen.findByText(NICK_ERROR, {}, { timeout: 3000 })).toBeOnTheScreen();
    expect(writesTo("users")).toHaveLength(0);
    expect(userRowOf(ME).nickname).toBe(MY_NICK);
    expect(valueOf(input(app, NICK))).toBe(nick);
  });
  // 빈 칸은 C-05처럼 [저장]을 꺼 두는 것(오류 문구 없음)도 받는다. 어느 쪽이든 저장하지 않는다
  it("AUTH-06 빈 값: [저장]이 꺼져 있거나, 누르면 닉네임 오류 문구. users를 쓰지 않는다", async () => {
    const app = await loginToStudentEdit();
    await type(app, NICK, "");
    for (const b of enabled(app, SAVE)) await press(app, b);
    await flush(app);
    const errorShown = app.screen.queryAllByText(NICK_ERROR).length > 0;
    expect(errorShown || enabled(app, SAVE).length === 0).toBe(true);
    expect(writesTo("users")).toHaveLength(0);
    expect(userRowOf(ME).nickname).toBe(MY_NICK);
  });
});

describe("#142 완료 조건 5 사진을 올린 뒤 [저장]하면 내 profile_image_url이 새 사진 주소, 앞 사진 파일은 지운다 — AUTH-06", () => {
  it("AUTH-06 profile-images '<내 id>/….jpg'(JPEG)로 올리고 저장하면 users.profile_image_url이 그 공개 주소, 앞 파일 remove", async () => {
    const app = await loginToStudentEdit({ photo: OLD_PHOTO });
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
    const up = d().uploads[0]!;
    expect(up.bucket).toBe("profile-images");
    expect(up.path).toMatch(new RegExp(`^${ME}/[^/]+\\.jpe?g$`));
    expect(up.path).not.toBe(OLD_PATH);
    expect(up.contentType).toBe("image/jpeg");
    // 저장 전에는 지금 사진 파일을 지우지 않는다
    expect(removedPaths()).not.toContain(OLD_PATH);
    await pressButton(app, SAVE);
    await app.lib.waitFor(
      () => expect(userRowOf(ME).profile_image_url).toBe(publicUrlOf(up.path)),
      { timeout: 3000 },
    );
    await app.lib.waitFor(() => expect(removedPaths()).toContain(OLD_PATH), { timeout: 3000 });
    // 지우는 파일은 모두 내 폴더 안이고, 새 사진은 지우지 않는다
    for (const path of removedPaths()) expect(path.startsWith(`${ME}/`)).toBe(true);
    expect(removedPaths()).not.toContain(up.path);
    expect(await app.screen.findByText(SAVED_TEXT, {}, { timeout: 3000 })).toBeOnTheScreen();
  });
  it("AUTH-06 사진이 없던 학생이 사진을 올려 저장하면 새 주소가 저장되고 지울 파일은 없다", async () => {
    const app = await loginToStudentEdit();
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
    const up = d().uploads[0]!;
    await pressButton(app, SAVE);
    await app.lib.waitFor(
      () => expect(userRowOf(ME).profile_image_url).toBe(publicUrlOf(up.path)),
      { timeout: 3000 },
    );
    await flush(app);
    expect(removedPaths()).toEqual([]);
  });
});

describe("#142 완료 조건 6 사진 올리기가 실패하면 C-05와 같은 실패 안내, 지금 사진은 그대로 — AUTH-06", () => {
  it("AUTH-06 업로드 실패 → '사진을 올리지 못했어요' 안내(alert), 화면 사진·저장된 주소 그대로, 지우기 없음", async () => {
    const app = await loginToStudentEdit({ photo: OLD_PHOTO });
    await type(app, NICK, "사진실패고래");
    d().uploadFail = true;
    await pressButton(app, PHOTO);
    await app.lib.waitFor(
      () => expect(alertNodes(app).some((n) => PHOTO_FAIL.test(textOf(n)))).toBe(true),
      { timeout: 3000 },
    );
    expect(photoUris(editRegion(app))).toEqual([OLD_PHOTO]);
    expect(userRowOf(ME).profile_image_url).toBe(OLD_PHOTO);
    expect(removedPaths()).toEqual([]);
    expect(writesTo("users")).toHaveLength(0);
    // 입력한 닉네임도 그대로다
    expect(valueOf(input(app, NICK))).toBe("사진실패고래");
  });
});

describe("#142 완료 조건 7 저장이 실패하면 안내가 보이고 입력값이 그대로 — AUTH-06", () => {
  it("AUTH-06 users 저장 실패 → '저장하지 못했어요. 입력한 내용은 그대로 있어요. 다시 시도해 주세요.', 닉네임 칸 그대로", async () => {
    const app = await loginToStudentEdit();
    await type(app, NICK, "실패고래");
    d().failWrite = (t, op) => (t === "users" && op === "update" ? "QA 대역: 저장 실패" : null);
    await pressButton(app, SAVE);
    expect(await app.screen.findByText(SAVE_FAIL, {}, { timeout: 3000 })).toBeOnTheScreen();
    expect(valueOf(input(app, NICK))).toBe("실패고래");
    expect(app.screen.queryByText(SAVED_TEXT)).toBeNull();
    expect(userRowOf(ME).nickname).toBe(MY_NICK);
  });
  it("AUTH-06 사진을 바꾼 뒤 저장이 실패하면 앞 사진 파일을 지우지 않고, 고른 사진은 화면에 남는다", async () => {
    const app = await loginToStudentEdit({ photo: OLD_PHOTO });
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
    const up = d().uploads[0]!;
    d().failWrite = (t, op) => (t === "users" && op === "update" ? "QA 대역: 저장 실패" : null);
    await pressButton(app, SAVE);
    expect(await app.screen.findByText(SAVE_FAIL, {}, { timeout: 3000 })).toBeOnTheScreen();
    await flush(app);
    expect(removedPaths()).not.toContain(OLD_PATH);
    expect(photoUris(editRegion(app))).toEqual([publicUrlOf(up.path)]);
    expect(userRowOf(ME).profile_image_url).toBe(OLD_PHOTO);
  });
  it("AUTH-06 실패 뒤 다시 [저장]하면 다시 저장한다", async () => {
    const app = await loginToStudentEdit();
    await type(app, NICK, "다시고래");
    d().failWrite = (t, op) => (t === "users" && op === "update" ? "QA 대역: 저장 실패" : null);
    await pressButton(app, SAVE);
    await app.screen.findByText(SAVE_FAIL, {}, { timeout: 3000 });
    d().failWrite = null;
    await pressButton(app, SAVE);
    await app.lib.waitFor(() => expect(userRowOf(ME).nickname).toBe("다시고래"), {
      timeout: 3000,
    });
  });
});

describe("#142 완료 조건 8 뒤로 가면 S-19, 저장한 값이 머리에 보이고 저장하지 않은 입력은 확인 창 없이 버린다 — AUTH-06", () => {
  it("AUTH-06 닉네임·사진을 저장하고 뒤로 가면 S-19 머리에 새 닉네임·새 사진이 보인다", async () => {
    const app = await loginToStudentEdit({ photo: OLD_PHOTO });
    await type(app, NICK, "새닉네임");
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
    const newUrl = publicUrlOf(d().uploads[0]!.path);
    await pressButton(app, SAVE);
    await app.screen.findByText(SAVED_TEXT, {}, { timeout: 3000 });
    await pressBack(app);
    await app.lib.waitFor(() => expect(rowButtons(app, S19_EDIT).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    expect(input(app, NICK)).toBeNull();
    await app.lib.waitFor(() => expect(meHeader(app, "새닉네임", "학생")).not.toBeNull(), {
      timeout: 3000,
    });
    expect(photoUris(meHeader(app, "새닉네임", "학생") as Node)).toEqual([newUrl]);
    expect(textNodes(app, MY_NICK)).toHaveLength(0);
  });
  it("AUTH-06 저장하지 않고 뒤로 가면 확인 창 없이 S-19로 가고, 쓰기가 없으며 머리는 그대로, 다시 열면 저장된 값", async () => {
    const app = await loginToStudentEdit();
    await type(app, NICK, "버릴닉네임");
    const alertsBefore = alertCalls().length;
    await pressBack(app);
    await app.lib.waitFor(() => expect(rowButtons(app, S19_EDIT).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    expect(alertCalls().length).toBe(alertsBefore);
    expect(writesTo("users")).toHaveLength(0);
    expect(meHeader(app, MY_NICK, "학생")).not.toBeNull();
    await openStudentEdit(app);
    expect(valueOf(input(app, NICK))).toBe(MY_NICK);
  });
  it("AUTH-06 사진을 올렸지만 저장하지 않고 뒤로 가면 저장된 사진은 그대로이고 확인 창이 없다", async () => {
    const app = await loginToStudentEdit({ photo: OLD_PHOTO });
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
    const alertsBefore = alertCalls().length;
    await pressBack(app);
    await app.lib.waitFor(() => expect(rowButtons(app, S19_EDIT).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    expect(alertCalls().length).toBe(alertsBefore);
    expect(userRowOf(ME).profile_image_url).toBe(OLD_PHOTO);
    expect(removedPaths()).not.toContain(OLD_PATH);
    expect(photoUris(meHeader(app, MY_NICK, "학생") as Node)).toEqual([OLD_PHOTO]);
  });
});

describe("#142 완료 조건 9 학생 프로필 저장은 내 users 행의 nickname·profile_image_url만 바꾼다 — AUTH-07", () => {
  it("AUTH-07 닉네임·사진 저장: users update만(다른 표 쓰기·가입 함수 없음), 칸은 nickname·profile_image_url뿐, 역할·상태·남의 행 그대로", async () => {
    const app = await loginToStudentEdit({ photo: OLD_PHOTO });
    const others = (d().tables.users ?? []).filter((u) => u.id !== ME).map((u) => ({ ...u }));
    await type(app, NICK, "범위고래");
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
    await pressButton(app, SAVE);
    await app.lib.waitFor(() => expect(userRowOf(ME).nickname).toBe("범위고래"), {
      timeout: 3000,
    });
    await flush(app);
    expect(d().writes.length).toBeGreaterThan(0);
    for (const w of d().writes) expect(`${w.op} ${w.table}`).toBe("update users");
    for (const p of payloads("users", "update"))
      for (const key of Object.keys(p)) expect(["nickname", "profile_image_url"]).toContain(key);
    expect(userRowOf(ME)).toMatchObject({ role: "student", status: "active" });
    expect((d().tables.users ?? []).filter((u) => u.id !== ME)).toEqual(others);
    expect(d().invokes.filter((i) => i.name === "complete-signup")).toHaveLength(0);
  });
});

// ===========================================================================
// 트레이너: T-23 → T-03 (완료 조건 10~17)
// ===========================================================================

describe("#142 완료 조건 10 approved 트레이너: T-23 [프로필 편집] → T-03(Redirect 없음), 저장된 값이 채워져 있다 — TRN-01", () => {
  it("TRN-01 '준비 중' 안내 없이 T-03이 열리고 이름·경력·소개글·레슨 장소 칸에 저장된 값", async () => {
    const app = await loginToT23();
    const before = preparingCount(app);
    await openT03FromT23(app);
    expect(preparingCount(app)).toBe(before);
    expect(valueOf(input(app, NAME))).toBe(SAVED.display_name);
    expect(valueOf(input(app, /경력/))).toBe(SAVED.career);
    expect(valueOf(input(app, /소개/))).toBe(SAVED.bio);
    expect(valueOf(input(app, /레슨 장소/))).toBe(SAVED.lesson_place);
    // Redirect되지 않았다: 잠시 뒤에도 T-03에 남아 있다
    await flush(app);
    expect(input(app, NAME)).not.toBeNull();
    expect(tab(app, ME_TAB)).toBeUndefined();
  });
  it("TRN-01 TRN-08 MKT-07 지역(경기도 성남시)·장르(발라드·재즈)가 골라져 있고 목록 노출이 켜져 있으며 사진이 보인다", async () => {
    const app = await loginToT03({ photo: OLD_PHOTO });
    expect(chipSelected(app, "성남시")).toBe(true);
    expect(chipSelected(app, "발라드")).toBe(true);
    expect(chipSelected(app, "재즈")).toBe(true);
    expect(chipSelected(app, "팝")).toBe(false);
    const sw = switchNode(app);
    if (!sw) throw new Error("T-03에 목록 노출 switch가 없다");
    expect(switchValue(sw)).toBe(true);
    const region = commonAncestor(input(app, NAME) as Node, buttons(app, SAVE)[0] as Node);
    expect(photoUris(region as Node)).toContain(OLD_PHOTO);
  });
  it("MKT-07 목록 노출을 꺼 둔 트레이너는 꺼진 채로 채워져 있다", async () => {
    const app = await loginToT03({ listed: false });
    const sw = switchNode(app);
    if (!sw) throw new Error("T-03에 목록 노출 switch가 없다");
    expect(switchValue(sw)).toBe(false);
  });
});

describe("#142 완료 조건 11 suspended 트레이너도 T-23 [프로필 편집]으로 T-03을 열고 저장한다 — ADM-02", () => {
  it("ADM-02 정지 트레이너: T-03이 열리고(저장된 이름) 소개글을 바꿔 저장하면 trainer_profiles가 바뀌고 '저장했어요'", async () => {
    const app = await loginToT03({ approval: "suspended" });
    expect(valueOf(input(app, NAME))).toBe(SAVED.display_name);
    await type(app, /소개/, "정지 중에도 고친 소개");
    await pressButton(app, SAVE);
    await app.lib.waitFor(() => expect(profileOf(ME).bio).toBe("정지 중에도 고친 소개"), {
      timeout: 3000,
    });
    expect(await app.screen.findByText(SAVED_TEXT, {}, { timeout: 3000 })).toBeOnTheScreen();
    expect(profileOf(ME).approval_status).toBe("suspended");
  });
});

describe("#142 완료 조건 12 approved 트레이너가 T-03에서 바꿔 저장하면 '저장했어요', 공개 프로필(S-01)에 보인다 — TRN-08", () => {
  it("TRN-08 이름·지역·장르·경력·소개글·레슨 장소를 바꿔 저장 → '저장했어요' → 학생이 연 S-01에 바뀐 값", async () => {
    const app = await loginToT03();
    await type(app, NAME, "한소리 코치");
    await type(app, /경력/, "보컬 트레이너 7년");
    await type(app, /소개/, "고음을 편하게 내도록 도와 드려요.");
    await type(app, /레슨 장소/, "마포 연습실");
    await pressText(app, "서울특별시");
    await pressText(app, "마포구");
    await pressText(app, "뮤지컬");
    await pressButton(app, SAVE);
    expect(await app.screen.findByText(SAVED_TEXT, {}, { timeout: 3000 })).toBeOnTheScreen();
    await app.lib.waitFor(
      () =>
        expect(profileOf(ME)).toMatchObject({
          display_name: "한소리 코치",
          career: "보컬 트레이너 7년",
          bio: "고음을 편하게 내도록 도와 드려요.",
          lesson_place: "마포 연습실",
          region_id: 2,
        }),
      { timeout: 3000 },
    );
    expect(
      [...payloads("trainer_genres", "insert"), ...payloads("trainer_genres", "upsert")].map(
        (p) => p.genre_id,
      ),
    ).toContain(7);
    // 학생(수강 관계 없음)이 찾기 탭에서 그 트레이너를 연다
    const viewer = await viewerOnS20();
    await press(viewer, await viewer.screen.findByText("한소리 코치", {}, { timeout: 3000 }));
    expect(
      await viewer.screen.findByText("고음을 편하게 내도록 도와 드려요.", {}, { timeout: 3000 }),
    ).toBeOnTheScreen();
    const text = allText(viewer);
    expect(text).toContain("보컬 트레이너 7년");
    expect(text).toContain("마포 연습실");
    expect(text).toMatch(/마포구/);
    expect(text).toMatch(/뮤지컬/);
    expect(text).not.toContain(SAVED.bio);
  });
});

describe("#142 완료 조건 13 approved 트레이너가 T-03에서 사진을 바꿔 저장하면 users.profile_image_url과 T-23 머리 사진이 바뀐다 — TRN-01", () => {
  it("TRN-01 사진 바꾸기 → 저장 → users.profile_image_url 새 주소(내 폴더), 앞 파일 지움 → 뒤로 가면 T-23 머리에 새 사진", async () => {
    const app = await loginToT03({ photo: OLD_PHOTO });
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
    const up = d().uploads[0]!;
    expect(up.path).toMatch(new RegExp(`^${ME}/[^/]+\\.jpe?g$`));
    await pressButton(app, SAVE);
    await app.lib.waitFor(
      () => expect(userRowOf(ME).profile_image_url).toBe(publicUrlOf(up.path)),
      { timeout: 3000 },
    );
    await app.lib.waitFor(() => expect(removedPaths()).toContain(OLD_PATH), { timeout: 3000 });
    await pressBack(app);
    await app.lib.waitFor(() => expect(rowButtons(app, T23_SHARE).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    await app.lib.waitFor(
      () =>
        expect(photoUris(meHeader(app, SAVED.display_name, "트레이너") as Node)).toEqual([
          publicUrlOf(up.path),
        ]),
      { timeout: 3000 },
    );
  });
  // QA 추가(판정): docs/screens.md T-03 #142 줄 "T-23으로 돌아오면 머리의 사진·이름이 저장한 값으로 보인다"
  it("TRN-01 이름을 바꿔 저장하고 뒤로 가면 T-23 머리 이름이 저장한 값이다(screens T-03 #142)", async () => {
    const app = await loginToT03();
    await type(app, NAME, "바뀐 이름");
    await pressButton(app, SAVE);
    await app.screen.findByText(SAVED_TEXT, {}, { timeout: 3000 });
    await pressBack(app);
    await app.lib.waitFor(() => expect(meHeader(app, "바뀐 이름", "트레이너")).not.toBeNull(), {
      timeout: 3000,
    });
  });
});

describe("#142 완료 조건 14 approved 트레이너가 목록 노출을 끄면 트레이너 찾기(S-20)에서 빠지고, 켜면 나온다 — MKT-07", () => {
  it("MKT-07 목록 노출 끄고 저장 → 학생의 S-20 목록에 없다(다른 트레이너는 있다)", async () => {
    const app = await loginToT03();
    await toggleSwitch(app, switchNode(app) as Node);
    await pressButton(app, SAVE);
    await app.lib.waitFor(() => expect(profileOf(ME).listed).toBe(false), { timeout: 3000 });
    await app.screen.findByText(SAVED_TEXT, {}, { timeout: 3000 });
    const viewer = await viewerOnS20();
    expect(viewer.screen.queryByText(SAVED.display_name)).toBeNull();
  });
  it("MKT-07 꺼져 있던 목록 노출을 켜고 저장 → 학생의 S-20 목록에 나온다", async () => {
    const app = await loginToT03({ listed: false });
    await toggleSwitch(app, switchNode(app) as Node);
    await pressButton(app, SAVE);
    await app.lib.waitFor(() => expect(profileOf(ME).listed).toBe(true), { timeout: 3000 });
    await app.screen.findByText(SAVED_TEXT, {}, { timeout: 3000 });
    const viewer = await viewerOnS20();
    expect(
      await viewer.screen.findByText(SAVED.display_name, {}, { timeout: 3000 }),
    ).toBeOnTheScreen();
  });
});

describe("#142 완료 조건 15 T-03에서 뒤로 가면 연 화면으로: T-23, T-02(승인 대기)에서 여는 흐름은 그대로 — TRN-01", () => {
  it("TRN-01 T-23 → T-03 → 뒤로 가기 → T-23(탭바 '내 정보', [링크 공유])", async () => {
    const app = await loginToT03();
    await pressBack(app);
    await app.lib.waitFor(() => expect(rowButtons(app, T23_SHARE).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    expect(tab(app, ME_TAB)).toBeTruthy();
    expect(input(app, NAME)).toBeNull();
  });
  it("TRN-01 AUTH-05 pending: T-02 [프로필 편집] → T-03(저장된 이름) → 뒤로 가기 → T-02", async () => {
    const app = await login({ role: "trainer", approval: "pending" });
    await app.screen.findAllByText(T02.pending, {}, { timeout: 3000 });
    await pressButton(app, /^프로필 편집$/);
    await waitT03(app);
    expect(valueOf(input(app, NAME))).toBe(SAVED.display_name);
    await pressBack(app);
    expect(
      (await app.screen.findAllByText(T02.pending, {}, { timeout: 3000 })).length,
    ).toBeGreaterThan(0);
    expect(input(app, NAME)).toBeNull();
  });
});

describe("#142 완료 조건 16 T-03에 소개·노래 영상 칸과 닉네임 칸이 없고, T-23의 다른 줄은 '준비 중' 그대로 — TRN-01", () => {
  it("TRN-01 T-23에서 연 T-03: '영상' 글자·닉네임 칸이 없다(#79 그대로)", async () => {
    const app = await loginToT03();
    expect(allText(app)).not.toMatch(/영상/);
    expect(input(app, NICK)).toBeNull();
  });
  it.each(T23_PREPARING)(
    "TRN-02 T-23 '%s' 줄은 '준비 중이에요' 안내만, T-23에 남는다",
    async (name, re) => {
      const app = await loginToT23();
      const row = rowButtons(app, re)[0];
      if (!row) throw new Error(`T-23에 "${name}" 줄이 없다`);
      const before = preparingCount(app);
      const path = pathname(app);
      await press(app, row);
      await app.lib.waitFor(() => expect(preparingCount(app)).toBeGreaterThan(before));
      expect(pathname(app)).toBe(path);
      expect(input(app, NAME)).toBeNull();
      expect(rowButtons(app, T23_SHARE).length).toBeGreaterThan(0);
    },
  );
});

describe("#142 완료 조건 17 rejected 트레이너는 지금처럼 T-03을 열 수 없다 — ADM-02", () => {
  it("ADM-02 AUTH-05 rejected T-02에는 [프로필 편집]이 없다", async () => {
    const app = await login({ role: "trainer", approval: "rejected" });
    await app.screen.findAllByText(T02.rejected, {}, { timeout: 3000 });
    expect(buttons(app, /프로필 편집/)).toHaveLength(0);
    expect(input(app, NAME)).toBeNull();
  });
  it("ADM-02 rejected 트레이너가 프로필 편집 라우트(app/ 아래 이름에 'profile'이 든 정적 라우트 모두)를 직접 열어도 T-03(이름 칸)이 보이지 않는다", async () => {
    const routes = staticRoutes(/profile/i);
    expect(routes.length).toBeGreaterThan(0);
    for (const route of routes) {
      const app = await login({ role: "trainer", approval: "rejected" });
      await app.screen.findAllByText(T02.rejected, {}, { timeout: 3000 });
      await openRoute(app, route);
      await flush(app);
      expect({ route, t03: input(app, NAME) !== null }).toEqual({ route, t03: false });
      expect(writesTo("trainer_profiles")).toHaveLength(0);
    }
  });
});

// ===========================================================================
// QA 추가(판정, 개발 뒤): 돌아올 때 다시 읽기 실패, 앞 사진 지우기의 경로 안전
// ===========================================================================

const LANDING_ERROR = "가입 상태를 불러오지 못했어요";

// 근거: docs/design.md S-19 "오류(내 정보를 못 읽음): 머리 자리에만 한 줄 … 화면 전체 StateView로 바꾸지 않는다
// (못 읽어도 로그아웃은 할 수 있어야 한다). 줄·[로그아웃]은 그대로." + design 5장 #142 흐름 "S-19·T-23은 포커스를 받을 때
// 내 정보를 다시 읽어 머리 사진·이름을 바꾼다". 다시 읽기가 실패해도 내 정보 화면(탭·줄·[로그아웃])에 남아야 한다.
// 머리는 앞 값을 두거나 머리 자리 오류 한 줄 중 어느 쪽도 받는다.
describe("#142 완료 조건 8·15 (QA 추가) 돌아올 때 내 정보 다시 읽기가 실패해도 S-19·T-23에 남는다 — AUTH-06, TRN-01", () => {
  it("AUTH-06 학생: 저장 → users 읽기 실패 중 뒤로 가기 → S-19(줄·[로그아웃]·탭바)에 남고 첫 화면 오류로 가지 않는다", async () => {
    const app = await loginToStudentEdit();
    await type(app, NICK, "새닉네임");
    await pressButton(app, SAVE);
    await app.screen.findByText(SAVED_TEXT, {}, { timeout: 3000 });
    d().failing = (table) => table === "users";
    await pressBack(app);
    await flush(app);
    await flush(app);
    expect(app.screen.queryAllByText(LANDING_ERROR)).toHaveLength(0);
    expect(rowButtons(app, S19_EDIT).length).toBeGreaterThan(0);
    expect(buttons(app, LOGOUT).length).toBeGreaterThan(0);
    expect(tab(app, ME_TAB)).toBeTruthy();
  });
  it("TRN-01 트레이너: T-03 저장 → 읽기 실패 중 뒤로 가기 → T-23(줄·[로그아웃])에 남고 첫 화면 오류로 가지 않는다", async () => {
    const app = await loginToT03();
    await type(app, NAME, "바뀐 이름");
    await pressButton(app, SAVE);
    await app.screen.findByText(SAVED_TEXT, {}, { timeout: 3000 });
    d().failing = (table) => table === "users" || table === "trainer_profiles";
    await pressBack(app);
    await flush(app);
    await flush(app);
    expect(app.screen.queryAllByText(LANDING_ERROR)).toHaveLength(0);
    expect(rowButtons(app, T23_SHARE).length).toBeGreaterThan(0);
    expect(buttons(app, LOGOUT).length).toBeGreaterThan(0);
  });
});

// 근거: 이슈 #142 완료 조건 5·13 "앞의 사진 파일은 지워진다", packages/shared profileImagePathFromUrl 주석
// "내 폴더의 주소가 아니면 null(남의 파일·바깥 주소는 지우지 않는다)", docs/decisions.md 팀장 결정 4(#79).
// 저장된 앞 주소가 내 폴더 밖(남의 폴더·'..'·다른 호스트)이면 저장은 되고 지우기는 하지 않는다.
const UNSAFE_PREVIOUS: [string, string][] = [
  ["다른 학생 폴더", publicUrlOf(`${OTHER_STUDENT}/their-photo.jpg`)],
  ["내 폴더에서 '..'로 남의 폴더", publicUrlOf(`${ME}/../${OTHER_STUDENT}/their-photo.jpg`)],
  ["내 폴더 '..' 파일 이름", publicUrlOf(`${ME}/..`)],
  [
    "닮은 호스트",
    `https://qa142testref.supabase.co.evil.example/storage/v1/object/public/profile-images/${ME}/a.jpg`,
  ],
  ["버킷 밖 주소", `${TEST_SUPABASE_URL}/storage/v1/object/public/other-bucket/${ME}/a.jpg`],
];
describe("#142 완료 조건 5·13 (QA 추가) 앞 사진 지우기는 내 폴더 안 파일만 — AUTH-06, AUTH-07, TRN-01", () => {
  it.each(UNSAFE_PREVIOUS)(
    "AUTH-07 학생: 앞 주소가 %s이면 새 사진은 저장되고 지우기는 없다",
    async (_n, previous) => {
      const app = await loginToStudentEdit({ photo: previous });
      await pressButton(app, PHOTO);
      await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
      const up = d().uploads[0]!;
      await pressButton(app, SAVE);
      await app.lib.waitFor(
        () => expect(userRowOf(ME).profile_image_url).toBe(publicUrlOf(up.path)),
        { timeout: 3000 },
      );
      await app.screen.findByText(SAVED_TEXT, {}, { timeout: 3000 });
      await flush(app);
      expect(removedPaths()).toEqual([]);
    },
  );
  it.each(UNSAFE_PREVIOUS)(
    "TRN-01 트레이너 T-03: 앞 주소가 %s이면 새 사진은 저장되고 지우기는 없다",
    async (_n, previous) => {
      const app = await loginToT03({ photo: previous });
      await pressButton(app, PHOTO);
      await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
      const up = d().uploads[0]!;
      await pressButton(app, SAVE);
      await app.lib.waitFor(
        () => expect(userRowOf(ME).profile_image_url).toBe(publicUrlOf(up.path)),
        { timeout: 3000 },
      );
      await app.screen.findByText(SAVED_TEXT, {}, { timeout: 3000 });
      await flush(app);
      expect(removedPaths()).toEqual([]);
    },
  );
  it("AUTH-06 학생: 저장 전에 사진을 두 번 고르면 첫 사진(내 폴더)만 지우고 저장된 앞 사진은 저장 뒤에 지운다", async () => {
    const app = await loginToStudentEdit({ photo: OLD_PHOTO });
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(2), { timeout: 3000 });
    const first = d().uploads[0]!;
    const second = d().uploads[1]!;
    await app.lib.waitFor(() => expect(removedPaths()).toContain(first.path), { timeout: 3000 });
    expect(removedPaths()).not.toContain(OLD_PATH);
    await pressButton(app, SAVE);
    await app.lib.waitFor(
      () => expect(userRowOf(ME).profile_image_url).toBe(publicUrlOf(second.path)),
      { timeout: 3000 },
    );
    await app.lib.waitFor(() => expect(removedPaths()).toContain(OLD_PATH), { timeout: 3000 });
    expect(removedPaths()).not.toContain(second.path);
    for (const path of removedPaths()) expect(path).toMatch(new RegExp(`^${ME}/[^/]+$`));
  });
});

// 근거: docs/design.md S-19 오류 "머리 자리에만 한 줄 '이 부분을 불러오지 못했어요' + [다시 시도]"(T-23도 같다),
// 이슈 #142 완료 조건 8 "저장한 뒤라면 S-19 머리의 사진·닉네임이 저장한 값으로 보인다", 완료 조건 13 "T-23 머리 사진도 바뀐다",
// AccountProvider 주석 "다른 사용자로 바뀌면 이전 결과를 쓰지 않는다"(AUTH-02 C3: 못 읽으면 첫 화면 오류).
// 머리 오류 줄의 [다시 시도]가 성공하면 머리가 저장한 값으로 돌아오고, 로그아웃·다른 사용자 로그인 뒤에는
// 앞 다시 읽기 실패 표시나 앞 사용자의 값이 남지 않는다.
const HEADER_ERROR = "이 부분을 불러오지 못했어요";
const RETRY = /^다시 시도$/;

/** [로그아웃] → 확인 창(Alert.alert) [로그아웃] → 첫 화면(C-02, 카카오 버튼) */
async function logoutToC02(app: App) {
  const before = alertCalls().length;
  await pressButton(app, LOGOUT);
  await app.lib.waitFor(() => expect(alertCalls().length).toBeGreaterThan(before), {
    timeout: 3000,
  });
  const call = alertCalls()[alertCalls().length - 1]!;
  const btns = (call.find((v) => Array.isArray(v)) ?? []) as {
    text?: string;
    onPress?: () => void;
  }[];
  const ok = btns.find((b) => b.text === "로그아웃");
  if (!ok?.onPress) throw new Error("로그아웃 확인 창에 [로그아웃]이 없다");
  await app.lib.act(async () => {
    ok.onPress?.();
  });
  await flush(app);
  await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 });
}
/** 같은 앱에서 uid로 다시 로그인 */
async function loginAgainAs(app: App, uid: string) {
  d().userId = uid;
  await press(app, await app.screen.findByRole("button", { name: KAKAO_LABEL }));
}
/** 학생: 닉네임(·사진)을 저장하고 users 읽기 실패 중 뒤로 가서 머리 오류 줄이 보이는 S-19 */
async function studentHeaderErrorAfterSave(opts: { photo?: boolean } = {}) {
  const app = await loginToStudentEdit({ photo: OLD_PHOTO });
  await type(app, NICK, "새닉네임");
  let newUrl: string | null = null;
  if (opts.photo) {
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
    newUrl = publicUrlOf(d().uploads[0]!.path);
  }
  await pressButton(app, SAVE);
  await app.screen.findByText(SAVED_TEXT, {}, { timeout: 3000 });
  d().failing = (table) => table === "users";
  await pressBack(app);
  await app.lib.waitFor(() => expect(textNodes(app, HEADER_ERROR).length).toBeGreaterThan(0), {
    timeout: 3000,
  });
  expect(rowButtons(app, S19_EDIT).length).toBeGreaterThan(0);
  return { app, newUrl };
}

describe("#142 완료 조건 8·13 (QA 추가) 머리 오류 줄 [다시 시도]·로그아웃·다른 사용자 경계 — AUTH-06, AUTH-07, TRN-01", () => {
  it("AUTH-06 학생: 머리 오류 줄 [다시 시도]가 성공하면 오류 줄이 사라지고 머리에 저장한 닉네임·사진", async () => {
    const { app, newUrl } = await studentHeaderErrorAfterSave({ photo: true });
    d().failing = null;
    await pressButton(app, RETRY);
    await app.lib.waitFor(() => expect(meHeader(app, "새닉네임", "학생")).not.toBeNull(), {
      timeout: 3000,
    });
    expect(textNodes(app, HEADER_ERROR)).toHaveLength(0);
    expect(photoUris(meHeader(app, "새닉네임", "학생") as Node)).toEqual([newUrl]);
    expect(textNodes(app, MY_NICK)).toHaveLength(0);
    expect(app.screen.queryAllByText(LANDING_ERROR)).toHaveLength(0);
  });
  it("AUTH-06 학생: [다시 시도]가 또 실패하면 첫 화면 오류로 가지 않고 S-19에 오류 줄·줄·[로그아웃]이 남는다", async () => {
    const { app } = await studentHeaderErrorAfterSave();
    await pressButton(app, RETRY);
    await flush(app);
    await flush(app);
    expect(app.screen.queryAllByText(LANDING_ERROR)).toHaveLength(0);
    expect(textNodes(app, HEADER_ERROR).length).toBeGreaterThan(0);
    expect(rowButtons(app, S19_EDIT).length).toBeGreaterThan(0);
    expect(buttons(app, LOGOUT).length).toBeGreaterThan(0);
    // 다음에 성공하면 돌아온다
    d().failing = null;
    await pressButton(app, RETRY);
    await app.lib.waitFor(() => expect(meHeader(app, "새닉네임", "학생")).not.toBeNull(), {
      timeout: 3000,
    });
    expect(textNodes(app, HEADER_ERROR)).toHaveLength(0);
  });
  it("TRN-01 트레이너: T-23 머리 오류 줄 [다시 시도]가 성공하면 머리에 저장한 이름·사진", async () => {
    const app = await loginToT03({ photo: OLD_PHOTO });
    await type(app, NAME, "바뀐 이름");
    await pressButton(app, PHOTO);
    await app.lib.waitFor(() => expect(d().uploads).toHaveLength(1), { timeout: 3000 });
    const newUrl = publicUrlOf(d().uploads[0]!.path);
    await pressButton(app, SAVE);
    await app.screen.findByText(SAVED_TEXT, {}, { timeout: 3000 });
    d().failing = (table) => table === "users" || table === "trainer_profiles";
    await pressBack(app);
    await app.lib.waitFor(() => expect(textNodes(app, HEADER_ERROR).length).toBeGreaterThan(0), {
      timeout: 3000,
    });
    expect(rowButtons(app, T23_SHARE).length).toBeGreaterThan(0);
    d().failing = null;
    await pressButton(app, RETRY);
    await app.lib.waitFor(() => expect(meHeader(app, "바뀐 이름", "트레이너")).not.toBeNull(), {
      timeout: 3000,
    });
    expect(textNodes(app, HEADER_ERROR)).toHaveLength(0);
    expect(photoUris(meHeader(app, "바뀐 이름", "트레이너") as Node)).toEqual([newUrl]);
  });
  it("AUTH-07 머리 오류 줄이 뜬 채 로그아웃하고 같은 사람으로 다시 로그인하면 오류 줄 없이 저장된 값", async () => {
    const { app } = await studentHeaderErrorAfterSave();
    d().failing = null;
    await logoutToC02(app);
    expect(textNodes(app, HEADER_ERROR)).toHaveLength(0);
    await loginAgainAs(app, ME);
    await openMeTab(app, S19_EDIT);
    await app.lib.waitFor(() => expect(meHeader(app, "새닉네임", "학생")).not.toBeNull(), {
      timeout: 3000,
    });
    expect(textNodes(app, HEADER_ERROR)).toHaveLength(0);
  });
  it("AUTH-07 머리 오류 줄이 뜬 채 로그아웃하고 다른 학생으로 로그인하면 앞 사용자의 닉네임·사진·오류 줄이 남지 않는다", async () => {
    const { app } = await studentHeaderErrorAfterSave({ photo: true });
    d().failing = null;
    await logoutToC02(app);
    await loginAgainAs(app, OTHER_STUDENT);
    await openMeTab(app, S19_EDIT);
    await app.lib.waitFor(() => expect(meHeader(app, "다른학생", "학생")).not.toBeNull(), {
      timeout: 3000,
    });
    expect(textNodes(app, HEADER_ERROR)).toHaveLength(0);
    expect(textNodes(app, "새닉네임")).toHaveLength(0);
    expect(textNodes(app, MY_NICK)).toHaveLength(0);
    expect(photoUris(meHeader(app, "다른학생", "학생") as Node)).toEqual([]);
  });
  it("AUTH-07 AUTH-02 앞 사용자의 다시 읽기 실패 뒤 다른 학생의 첫 읽기가 실패하면 앞 값이 아니라 첫 화면 오류, 다시 시도하면 그 학생의 S-19", async () => {
    const { app } = await studentHeaderErrorAfterSave();
    await logoutToC02(app);
    // users 읽기는 계속 실패한다
    await loginAgainAs(app, OTHER_STUDENT);
    await app.screen.findByText(LANDING_ERROR, {}, { timeout: 3000 });
    expect(textNodes(app, "새닉네임")).toHaveLength(0);
    expect(textNodes(app, MY_NICK)).toHaveLength(0);
    expect(rowButtons(app, S19_EDIT)).toHaveLength(0);
    d().failing = null;
    await pressButton(app, RETRY);
    await openMeTab(app, S19_EDIT);
    await app.lib.waitFor(() => expect(meHeader(app, "다른학생", "학생")).not.toBeNull(), {
      timeout: 3000,
    });
    expect(textNodes(app, HEADER_ERROR)).toHaveLength(0);
    expect(textNodes(app, "새닉네임")).toHaveLength(0);
  });
});
