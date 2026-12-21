// #124 C-02 테스트 전용 이메일 로그인 인수 테스트(QA) — 렌더 테스트. 완료 조건 "앱 — C-02 테스트 전용 로그인" 11줄(렌더).
// 근거: 이슈 #124 정한 것 1~6, docs/screens.md C-02(docs PR #125), docs/tech-stack.md 3.12, docs/design.md 3장
//   (TextField·Button secondary·InlineAlert), #56(카카오 로그인 C-02)·#81(링크 진입 → C-02 → C-05 → 합류) 인수 테스트.
//
// "개발 모드"는 jest의 __DEV__ = true(기본), "출시 빌드"는 앱을 켜기 전에 globalThis.__DEV__ = false로 바꾼 렌더다.
// 설정 값은 앱을 켜기 전에 process.env.EXPO_PUBLIC_DEV_EMAIL_LOGIN에 넣는다(앱을 켤 때마다 모듈을 새로 읽는다).
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(화면을 찾는 방법·외부 경계). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// - 영역: 글자가 정확히 "테스트 전용 로그인(개발 모드)"인 caption. 이 caption과 "비밀번호" 칸을 함께 담은 가장 가까운
//   요소를 "상자"로 본다. [이메일로 로그인]과 실패 안내(alert)는 상자 안에 있다. 카카오 버튼·약관 줄은 상자 밖, 상자보다 앞.
// - 칸: TextInput. 읽기 이름(accessibilityLabel·aria-label) 또는 placeholder가 정확히 "이메일"·"비밀번호"
//   (design 3장 TextField가 label을 accessibilityLabel로 쓴다). 비밀번호 칸은 secureTextEntry = true.
// - 버튼: role button. 평소 이름 "이메일로 로그인". 로그인 중에는 상자 안 버튼에 "로그인하는 중" 글자가 보이고 disabled(또는 busy).
//   카카오 버튼은 상자 밖 role button(이름 "카카오로 시작하기", 카카오 로그인 중 "로그인하는 중…").
// - 실패 안내: 상자 안 accessibilityRole "alert" 요소, 글자 "이메일 로그인에 실패했어요. 이메일과 비밀번호를 확인해 주세요."
// - Supabase: auth.signInWithPassword({ email, password }) 한 번. 대역은 성공하면 이메일 세션(app_metadata.provider "email",
//   user.email = 넣은 이메일)을 저장소 어댑터에 쓰고 SIGNED_IN을 보낸다(supabase-js와 같은 모양).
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
jest.mock("expo-clipboard", () => mockClipboardModule(), { virtual: true });

process.env.TZ = "UTC";

// ---------------------------------------------------------------------------
// 데이터
// ---------------------------------------------------------------------------

const ME = "0f124a0a-0000-4000-8000-0000000qa124";
const id = (n: number) => `00000000-0000-4124-8124-${String(n).padStart(12, "0")}`;
const TEST_SUPABASE_URL = "https://qa124testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa124_test_key";
const SUPPORT_EMAIL = "qa124-help@example.test";
const EXPO_GO_REDIRECT = "exp://127.0.0.1:8081/--/auth/callback";
const FLAG = "EXPO_PUBLIC_DEV_EMAIL_LOGIN";

/** 가짜 값(실제 계정·비밀번호가 아니다). 비밀번호는 앞뒤 공백까지 그대로 보내야 한다 */
const FAKE_EMAIL_RAW = "  qa124-dummy@example.test ";
const FAKE_EMAIL = "qa124-dummy@example.test";
const FAKE_PASSWORD = " qa124 Fake-pw!9 ";
/** Supabase 오류 원문(화면에 보이면 안 된다) */
const RAW_ERROR = "Invalid login credentials";

const PILOT = {
  id: id(11),
  slug: "qa124pilot01",
  name: "파일럿 한소리",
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
  "lesson_products",
];

type World = { me: null | "student" };
function buildWorld(w: World): Tables {
  const tables: Tables = Object.fromEntries(EMPTY_TABLES.map((t) => [t, [] as Row[]]));
  tables.regions = [
    { id: 3, sido: "경기도", sigungu: "성남시", created_at: "2026-11-01T00:00:00Z" },
  ];
  tables.genres = [{ id: 1, name: "발라드", created_at: "2026-11-01T00:00:00Z" }];
  tables.users = [
    {
      id: PILOT.id,
      role: "trainer",
      nickname: "파일럿한소리",
      profile_image_url: null,
      status: "active",
      created_at: "2026-11-01T00:00:00Z",
    },
  ];
  tables.trainer_profiles = [
    {
      user_id: PILOT.id,
      display_name: PILOT.name,
      bio: `${PILOT.name} 소개글`,
      career: null,
      lesson_place: null,
      region_id: 3,
      link_slug: PILOT.slug,
      approval_status: "approved",
      is_pilot: true,
      listed: true,
      approved_at: "2026-11-01T00:00:00Z",
      created_at: "2026-11-01T00:00:00Z",
    },
  ];
  if (w.me === "student")
    tables.users.push({
      id: ME,
      role: "student",
      nickname: "이메일학생",
      profile_image_url: null,
      status: "active",
      created_at: "2026-12-01T00:00:00Z",
    });
  return tables;
}

/** 가입 함수 대역(학생만). 실제 판정은 supabase/tests/acceptance/79-signup-function.test.ts */
function mockApplySignup(t: Tables, body: unknown): string | null {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return "invalid_request";
  const uid = mockDoubles().userId;
  if ((t.users ?? []).some((u) => u.id === uid)) return "already_registered";
  if (b.role !== "student") return "invalid_role";
  const nick = typeof b.nickname === "string" ? b.nickname.trim() : "";
  if ([...nick].length < 2 || [...nick].length > 12) return "invalid_nickname";
  t.users = [
    ...(t.users ?? []),
    {
      id: uid,
      role: "student",
      nickname: nick,
      profile_image_url: null,
      status: "active",
      created_at: new Date().toISOString(),
    },
  ];
  return null;
}
/** 합류 함수 대역. 실제 판정은 supabase/tests/acceptance/81-join-function.test.ts */
function mockApplyJoin(t: Tables, body: unknown): { status: number; payload: Row } {
  const uid = mockDoubles().userId;
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b.link_slug !== "string")
    return { status: 400, payload: { ok: false, error: "invalid_request" } };
  const me = (t.users ?? []).find((u) => u.id === uid);
  if (!me || me.role !== "student")
    return { status: 403, payload: { ok: false, error: "not_student" } };
  const profile = (t.trainer_profiles ?? []).find((p) => p.link_slug === b.link_slug);
  if (!profile) return { status: 404, payload: { ok: false, error: "link_unavailable" } };
  if ((t.enrollments ?? []).some((e) => e.student_id === uid && e.trainer_id === profile.user_id))
    return { status: 200, payload: { ok: true, result: "already_enrolled" } };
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
// 테스트 대역 (#81과 같은 구조 + signInWithPassword·저장소 쓰기 기록)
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

/** 쓰기를 기록하는 저장소(기기 저장소 대역) */
function recordingStore(kind: string, writes: { kind: string; key: string; value: string }[]) {
  return new Proxy({} as Record<string, string>, {
    set(target, key, value) {
      writes.push({ kind, key: String(key), value: String(value) });
      target[String(key)] = String(value);
      return true;
    },
  });
}

function createDoubles() {
  const storeWrites: { kind: string; key: string; value: string }[] = [];
  return {
    /** #148: 컬럼 읽기 권한(link_slug)으로 실패한 쿼리 */
    grantViolations: [] as string[],
    /** #148: rpc 호출 */
    rpcCalls: [] as { fn: string; args: unknown }[],
    tables: buildWorld({ me: null }) as Tables,
    userId: ME,
    invokes: [] as { name: string; body: unknown }[],
    /** signInWithPassword 호출 인자 */
    passwordCalls: [] as unknown[],
    passwordHold: null as Deferred | null,
    /** ok: 세션 저장 · error: { error } 돌려줌 · throw: 예외 */
    passwordMode: "ok" as "ok" | "error" | "throw",
    oauthCalls: [] as unknown[],
    kakaoHold: null as Deferred | null,
    storeWrites,
    secureStore: recordingStore("SecureStore", storeWrites),
    asyncStore: recordingStore("AsyncStorage", storeWrites),
    memoryStore: {} as Record<string, string>,
    listeners: new Set<AuthListener>(),
  };
}
type Doubles = ReturnType<typeof createDoubles>;
const DOUBLES_KEY = "__qa124_doubles__";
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
      const storageKey =
        options?.auth?.storageKey ?? `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
      const storage: StorageAdapter = options?.auth?.storage ?? {
        getItem: (k) => mockDoubles().memoryStore[k] ?? null,
        setItem: (k, v) => void (mockDoubles().memoryStore[k] = v),
        removeItem: (k) => void delete mockDoubles().memoryStore[k],
      };
      const session = (provider: "kakao" | "email", email = "") => {
        const now = Math.floor(Date.now() / 1000);
        return {
          access_token: "qa124-access-token",
          refresh_token: "qa124-refresh-token",
          token_type: "bearer",
          expires_in: 3600,
          expires_at: now + 3600,
          user: {
            id: mockDoubles().userId,
            aud: "authenticated",
            role: "authenticated",
            email,
            app_metadata: { provider, providers: [provider] },
            user_metadata: provider === "email" ? { email, email_verified: true } : {},
            identities: [],
            created_at: "2026-12-14T00:00:00Z",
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
        createFrom(() => mockDoubles().tables, { applyWrites: true }),
        () => mockDoubles().tables,
        (v) => void mockDoubles().grantViolations.push(v),
      );
      const httpError = (status: number, code: string) => ({
        data: null,
        error: {
          name: "FunctionsHttpError",
          message: "Edge Function returned a non-2xx status code",
          context: { status, json: async () => ({ ok: false, error: code }) },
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
                  id: "qa124",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async (args: unknown) => {
            mockDoubles().oauthCalls.push(args);
            return {
              data: {
                provider: "kakao",
                url: "https://qa124testref.supabase.co/auth/v1/authorize?provider=kakao",
              },
              error: null,
            };
          },
          signInWithPassword: async (args: unknown) => {
            const st = mockDoubles();
            st.passwordCalls.push(args);
            if (st.passwordHold) await st.passwordHold.promise;
            if (st.passwordMode === "throw")
              throw new Error(`AuthRetryableFetchError: ${RAW_ERROR}`);
            if (st.passwordMode === "error")
              return {
                data: { user: null, session: null },
                error: {
                  name: "AuthApiError",
                  message: RAW_ERROR,
                  status: 400,
                  code: "invalid_credentials",
                },
              };
            const email = String((args as { email?: unknown })?.email ?? "");
            const v = session("email", email);
            await storage.setItem(storageKey, JSON.stringify(v));
            emit("SIGNED_IN", v);
            return { data: { session: v, user: v.user }, error: null };
          },
          exchangeCodeForSession: async () => {
            const v = session("kakao");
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
        storage: {
          from: () => ({
            upload: async () => ({ data: null, error: { message: "QA 대역: 업로드 없음" } }),
            getPublicUrl: (path: string) => ({ data: { publicUrl: `${url}/${path}` } }),
            remove: async () => ({ data: [], error: null }),
          }),
        },
        // #148: link_slug는 DB 함수로만 읽는다(find_trainer_by_link_slug·my_trainer_link_slug). 그 밖의 rpc는 PGRST202
        rpc: linkRpc({
          tables: () => mockDoubles().tables,
          caller: async () =>
            ((await read()) as { user?: { id?: string } } | null)?.user?.id ?? null,
          onCall: (c) => void mockDoubles().rpcCalls.push(c),
        }),
        functions: {
          invoke: async (name: string, opts?: { body?: unknown }) => {
            const st = mockDoubles();
            st.invokes.push({ name, body: opts?.body });
            if (name === "join-trainer-link") {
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
function mockWebBrowserModule() {
  return {
    openAuthSessionAsync: async (_url: string, redirect?: string | null) => {
      const hold = mockDoubles().kakaoHold;
      if (hold) await hold.promise;
      return { type: "success", url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa124-auth-code` };
    },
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
function mockImagePickerModule() {
  const granted = { status: "granted", granted: true, canAskAgain: true, expires: "never" };
  return {
    requestMediaLibraryPermissionsAsync: async () => granted,
    getMediaLibraryPermissionsAsync: async () => granted,
    launchImageLibraryAsync: async () => ({ canceled: true, assets: null }),
    MediaTypeOptions: { Images: "Images", All: "All", Videos: "Videos" },
  };
}
function mockClipboardModule() {
  return { setStringAsync: async () => true, getStringAsync: async () => "" };
}

// ---------------------------------------------------------------------------
// 앱 켜기·화면 읽기 (#81과 같은 방법)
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
  installNoFetch();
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
/** 누르기만 하고 핸들러 끝을 기다리지 않는다(대역이 응답을 붙잡아 둔 로딩 상태용, #56) */
async function pressNoWait(app: App, node: unknown) {
  void app.lib.fireEvent.press(node as never);
  for (let i = 0; i < 20; i++) await Promise.resolve();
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
function exactText(app: App, text: string): Node[] {
  return allNodes(app).filter((n) => own(n) === text);
}
function nodeText(n: Node): string {
  const parts: string[] = [];
  const walk = (x: Node | string) => {
    if (typeof x === "string") parts.push(x);
    else x.children.forEach(walk);
  };
  walk(n);
  return parts.join("").trim();
}
function isDisabled(node: unknown): boolean {
  for (let n: Node | null = node as Node; n; n = n.parent) {
    const st = n.props.accessibilityState as { disabled?: boolean; busy?: boolean } | undefined;
    if (st?.disabled || st?.busy) return true;
    if (n.props.disabled === true || n.props["aria-disabled"] === true) return true;
  }
  return false;
}
function isInside(node: Node, box: Node): boolean {
  for (let n: Node | null = node; n; n = n.parent) if (n === box) return true;
  return false;
}
const pathname = (app: App) => app.router.getPathname();

// ---------------------------------------------------------------------------
// C-02 테스트 영역 찾기
// ---------------------------------------------------------------------------

const CAPTION = "테스트 전용 로그인(개발 모드)";
const EMAIL_LABEL = /^이메일$/;
const PASSWORD_LABEL = /^비밀번호$/;
const EMAIL_BUTTON = /^이메일로 로그인$/;
const LOADING_TEXT = "로그인하는 중";
const FAILURE = "이메일 로그인에 실패했어요. 이메일과 비밀번호를 확인해 주세요.";
const KAKAO_LABEL = "카카오로 시작하기";
const KAKAO_ERROR = "로그인하지 못했어요. 다시 시도해 주세요.";
const C04_TRAINER = "트레이너로 가입 신청";
const NICK = /닉네임/;
const FINISH = /완료|가입|시작|다음/;
const S01_START = /^시작하기$/;
const S03_WAITING = "트레이너가 일정을 입력하면 알려 드려요";
const HOME = /^홈으로$/;

function textInputs(app: App): Node[] {
  return allNodes(app).filter((n) => n.type === "TextInput");
}
function inputNamed(app: App, label: RegExp): Node | null {
  return (
    textInputs(app).find(
      (n) =>
        label.test(String(n.props.accessibilityLabel ?? "")) ||
        label.test(String(n.props["aria-label"] ?? "")) ||
        label.test(String(n.props.placeholder ?? "")),
    ) ?? null
  );
}
/** caption과 비밀번호 칸을 함께 담은 가장 가까운 요소 */
function boxOf(app: App): Node | null {
  const caption = exactText(app, CAPTION)[0];
  const password = inputNamed(app, PASSWORD_LABEL);
  if (!caption || !password) return null;
  for (let n: Node | null = caption.parent; n; n = n.parent) if (isInside(password, n)) return n;
  return null;
}
function allButtons(app: App): Node[] {
  return app.screen.queryAllByRole("button") as unknown as Node[];
}
/** 상자 안 버튼([이메일로 로그인]) */
function emailButton(app: App): Node | null {
  const box = boxOf(app);
  if (!box) return null;
  return allButtons(app).filter((b) => isInside(b, box))[0] ?? null;
}
/** 상자 밖 카카오 버튼 */
function kakaoButton(app: App): Node | null {
  const box = boxOf(app);
  return (
    allButtons(app).find(
      (b) => (!box || !isInside(b, box)) && /카카오로 시작하기|로그인하는 중/.test(nodeText(b)),
    ) ?? null
  );
}
/** 테스트 영역이 하나도 없다(글자·칸·버튼) */
function expectNoDevArea(app: App) {
  expect(allText(app)).not.toContain("테스트 전용 로그인");
  expect(inputNamed(app, EMAIL_LABEL)).toBeNull();
  expect(inputNamed(app, PASSWORD_LABEL)).toBeNull();
  expect(app.screen.queryAllByRole("button", { name: EMAIL_BUTTON })).toHaveLength(0);
  expect(allText(app)).not.toContain("이메일로 로그인");
}
/** 카카오 버튼·약관 줄이 있다(#56 C-02) */
function expectKakaoAndTerms(app: App) {
  expect(app.screen.queryAllByRole("button", { name: KAKAO_LABEL })).toHaveLength(1);
  const text = allText(app);
  expect(text).toContain("이용약관");
  expect(text).toContain("개인정보 처리방침");
}

/** 개발 모드(__DEV__)·설정 값을 정하고 로그인하지 않은 채 C-02를 연다 */
async function openLogin(
  flag: string | undefined,
  options: { dev?: boolean; world?: World; url?: string } = {},
) {
  if (flag === undefined) delete process.env[FLAG];
  else process.env[FLAG] = flag;
  (globalThis as unknown as { __DEV__: boolean }).__DEV__ = options.dev ?? true;
  d().tables = buildWorld(options.world ?? { me: null });
  d().userId = ME;
  const app = await startApp(options.url ?? "/");
  if (!options.url) await app.screen.findByRole("button", { name: KAKAO_LABEL }, { timeout: 3000 });
  return app;
}
async function openDevLogin(options: { world?: World } = {}) {
  const app = await openLogin("true", options);
  await app.lib.waitFor(() => expect(boxOf(app)).not.toBeNull(), { timeout: 3000 });
  return app;
}
async function typeInto(app: App, label: RegExp, value: string) {
  const node = inputNamed(app, label);
  expect(node).not.toBeNull();
  await app.lib.fireEvent.changeText(node as never, value);
  await flush(app);
}
async function fill(app: App, email: string, password: string) {
  await typeInto(app, EMAIL_LABEL, email);
  await typeInto(app, PASSWORD_LABEL, password);
}
/** 화면에 보이는 C-02의 모양 요약(글자·칸·버튼 이름) */
function shapeOf(app: App) {
  return {
    text: allText(app),
    inputs: textInputs(app).length,
    buttons: allButtons(app).map((b) => nodeText(b)),
  };
}
async function pressFinish(app: App) {
  const pick = () => {
    const all = (app.screen.queryAllByRole("button", { name: FINISH }) as unknown as Node[]).filter(
      (b) => !isDisabled(b),
    );
    const notStart = all.filter((b) => !S01_START.test(nodeText(b)));
    return notStart[notStart.length - 1] ?? all[all.length - 1];
  };
  await app.lib.waitFor(() => expect(pick()).toBeTruthy(), { timeout: 3000 });
  await press(app, pick());
}
async function waitS03(app: App) {
  await app.lib.waitFor(
    () => expect(app.screen.queryAllByRole("button", { name: HOME }).length).toBeGreaterThan(0),
    { timeout: 3000 },
  );
  expect(allText(app)).toContain(S03_WAITING);
}

// ---------------------------------------------------------------------------
// 로그·저장소·화면에 남은 값 찾기
// ---------------------------------------------------------------------------

const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug"] as const;
let consoleSpies: jest.SpyInstance[] = [];
function stringify(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Error) return `${value.name} ${value.message} ${value.stack ?? ""}`;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
/** console 5단계 호출 인자 중 secrets가 든 것 */
function consoleLeaks(secrets: string[]): string[] {
  const out: string[] = [];
  for (const spy of consoleSpies)
    for (const call of spy.mock.calls)
      for (const arg of call as unknown[]) {
        const s = stringify(arg);
        for (const secret of secrets) if (s.includes(secret)) out.push(`${secret} in console`);
      }
  return out;
}
/** 입력 칸 값(value·defaultValue)을 뺀 화면 글자·읽기 이름·안내 중 secrets가 든 것 */
function screenLeaks(app: App, secrets: string[]): string[] {
  const out: string[] = [];
  const keys = [
    "accessibilityLabel",
    "aria-label",
    "accessibilityHint",
    "placeholder",
    "accessibilityValue",
    "aria-valuetext",
    "testID",
  ];
  const walk = (n: Node | string) => {
    if (typeof n === "string") {
      for (const s of secrets) if (n.includes(s)) out.push(`글자: ${s}`);
      return;
    }
    for (const k of keys) {
      const v = stringify(n.props[k] ?? "");
      for (const s of secrets) if (v.includes(s)) out.push(`${k}: ${s}`);
    }
    n.children.forEach(walk);
  };
  walk(rootOf(app));
  for (const call of ((sharedRN.Alert.alert as unknown as jest.Mock).mock?.calls ??
    []) as unknown[][])
    for (const s of secrets) if (stringify(call).includes(s)) out.push(`Alert: ${s}`);
  return out;
}
/** 기기 저장소(AsyncStorage·SecureStore)에 쓴 값 중 secrets가 든 것 */
function storeLeaks(secrets: string[]): string[] {
  const out: string[] = [];
  for (const w of d().storeWrites)
    for (const s of secrets)
      if (w.value.includes(s) || w.key.includes(s)) out.push(`${w.kind}.${w.key}: ${s}`);
  return out;
}
const SECRETS = [FAKE_EMAIL, FAKE_PASSWORD, FAKE_PASSWORD.trim()];

// ---------------------------------------------------------------------------

jest.setTimeout(30_000);

function installNoFetch() {
  globalThis.fetch = (async (input: unknown) => {
    throw new TypeError(`QA 대역: 외부 주소 ${String(input)}`);
  }) as typeof fetch;
}

const realFetch = globalThis.fetch;
const realDev = (globalThis as unknown as { __DEV__: boolean }).__DEV__;
beforeEach(() => {
  (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
  process.env.EXPO_PUBLIC_SUPABASE_URL = TEST_SUPABASE_URL;
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = TEST_PUBLISHABLE_KEY;
  process.env.EXPO_PUBLIC_SUPPORT_EMAIL = SUPPORT_EMAIL;
  consoleSpies = CONSOLE_METHODS.map((m) => jest.spyOn(console, m));
});
afterEach(async () => {
  d().passwordHold?.resolve();
  d().kakaoHold?.resolve();
  await stopApp();
  jest.useRealTimers();
  globalThis.fetch = realFetch;
  (globalThis as unknown as { __DEV__: boolean }).__DEV__ = realDev;
  delete process.env[FLAG];
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.EXPO_PUBLIC_SUPPORT_EMAIL;
  jest.restoreAllMocks();
});

// ===========================================================================
// 보이는 조건
// ===========================================================================

describe("#124 C-02 테스트 전용 로그인이 보이는 조건 — AUTH-01 (정한 것 1·2)", () => {
  it.each([
    ['""', ""],
    ['"false"', "false"],
    ['"TRUE"', "TRUE"],
    ['"1"', "1"],
  ])(
    "AUTH-01 개발 모드에서 값이 %s이면 테스트 영역이 없고 C-02는 값이 없을 때와 같다(카카오 버튼·약관 줄)",
    async (_n, value) => {
      const base = await openLogin(undefined);
      expectNoDevArea(base);
      expectKakaoAndTerms(base);
      const baseline = shapeOf(base);
      await stopApp();

      const app = await openLogin(value);
      expectNoDevArea(app);
      expectKakaoAndTerms(app);
      expect(shapeOf(app)).toEqual(baseline);
    },
  );

  it("AUTH-01 개발 모드에서 값이 없으면 테스트 영역이 없고 카카오 버튼·약관 줄은 그대로다", async () => {
    const app = await openLogin(undefined);
    expectNoDevArea(app);
    expectKakaoAndTerms(app);
  });

  it.each([
    ['"true"', "true"],
    ['" true "', " true "],
  ])(
    "AUTH-01 출시 빌드(__DEV__ = false)에서는 값이 %s여도 테스트 영역이 없다",
    async (_n, value) => {
      const app = await openLogin(value, { dev: false });
      expectNoDevArea(app);
      expectKakaoAndTerms(app);
    },
  );

  it.each([
    ['"true"', "true"],
    ['" true "', " true "],
  ])(
    "AUTH-01 개발 모드 + 값 %s이면 카카오 버튼·약관 줄 아래에 caption·'이메일' 칸·'비밀번호' 칸(가림 입력)·[이메일로 로그인]이 보인다",
    async (_n, value) => {
      const app = await openLogin(value);
      await app.lib.waitFor(() => expect(exactText(app, CAPTION)).toHaveLength(1), {
        timeout: 3000,
      });
      expectKakaoAndTerms(app);
      const email = inputNamed(app, EMAIL_LABEL);
      const password = inputNamed(app, PASSWORD_LABEL);
      expect(email).not.toBeNull();
      expect(password).not.toBeNull();
      expect(password?.props.secureTextEntry).toBe(true);
      expect(email?.props.secureTextEntry ?? false).toBe(false);
      expect(app.screen.queryAllByRole("button", { name: EMAIL_BUTTON })).toHaveLength(1);
      // 상자 안에 칸 둘·버튼, 카카오 버튼은 상자 밖
      const box = boxOf(app) as Node;
      expect(box).not.toBeNull();
      expect(isInside(email as Node, box)).toBe(true);
      expect(isInside(emailButton(app) as Node, box)).toBe(true);
      expect(nodeText(emailButton(app) as Node)).toContain("이메일로 로그인");
      const kakao = kakaoButton(app);
      expect(kakao).not.toBeNull();
      expect(isInside(kakao as Node, box)).toBe(false);
      // 순서: 카카오 버튼 → 약관 줄 → 상자(caption → 이메일 → 비밀번호 → 버튼)
      const order = allNodes(app);
      const at = (n: Node | null | undefined) => (n ? order.indexOf(n) : -1);
      const terms = order.find((n) => own(n).startsWith("시작하면")) ?? null;
      expect(at(kakao)).toBeGreaterThanOrEqual(0);
      expect(at(terms)).toBeGreaterThan(at(kakao));
      expect(at(box)).toBeGreaterThan(at(terms));
      expect(at(exactText(app, CAPTION)[0])).toBeLessThan(at(email));
      expect(at(email)).toBeLessThan(at(password));
      expect(at(password)).toBeLessThan(at(emailButton(app)));
    },
  );

  it("AUTH-01 (screens C-02) 이메일 칸은 이메일 키보드, 자동 대문자·자동 수정을 끈다", async () => {
    const app = await openDevLogin();
    const email = inputNamed(app, EMAIL_LABEL) as Node;
    expect(email.props.keyboardType).toBe("email-address");
    expect(email.props.autoCapitalize).toBe("none");
    expect(email.props.autoCorrect).toBe(false);
  });
});

// ===========================================================================
// 버튼 활성·호출
// ===========================================================================

describe("#124 [이메일로 로그인] 활성 조건과 signInWithPassword 호출 — AUTH-01 (정한 것 4)", () => {
  it.each([
    ["둘 다 빔", "", ""],
    ["이메일이 공백뿐", "   ", FAKE_PASSWORD],
    ["이메일 빔", "", FAKE_PASSWORD],
    ["비밀번호 빔", FAKE_EMAIL_RAW, ""],
  ])(
    "AUTH-01 %s이면 [이메일로 로그인]은 disabled이고 눌러도 signInWithPassword를 부르지 않는다",
    async (_n, email, password) => {
      const app = await openDevLogin();
      await fill(app, email, password);
      const button = emailButton(app);
      expect(button).not.toBeNull();
      expect(isDisabled(button)).toBe(true);
      await press(app, button);
      expect(d().passwordCalls).toEqual([]);
    },
  );

  it("AUTH-01 (짝) 이메일·비밀번호가 다 있으면 [이메일로 로그인]을 누를 수 있다", async () => {
    const app = await openDevLogin();
    await fill(app, FAKE_EMAIL_RAW, FAKE_PASSWORD);
    expect(isDisabled(emailButton(app))).toBe(false);
  });

  it('AUTH-01 이메일 "  dummy@example.com "·비밀번호를 넣고 누르면 signInWithPassword({ email: "dummy@example.com", password: 입력값 그대로 })를 한 번, signInWithOAuth는 부르지 않는다', async () => {
    const app = await openDevLogin();
    await fill(app, "  dummy@example.com ", FAKE_PASSWORD);
    await press(app, emailButton(app));
    await app.lib.waitFor(() => expect(d().passwordCalls).toHaveLength(1), { timeout: 3000 });
    expect(d().passwordCalls[0]).toEqual({ email: "dummy@example.com", password: FAKE_PASSWORD });
    expect(d().oauthCalls).toEqual([]);
  });

  it("AUTH-01 응답 전에 두 번 눌러도 signInWithPassword는 한 번이다", async () => {
    const app = await openDevLogin();
    await fill(app, FAKE_EMAIL_RAW, FAKE_PASSWORD);
    d().passwordHold = deferred();
    const button = emailButton(app);
    // RNTL 14의 fireEvent는 async act라 두 번을 동시에 띄우면 act가 겹쳐 같은 파일 뒤 테스트가 깨진다.
    // 첫 누름의 act가 끝난 뒤(응답은 붙잡아 둔 채) 같은 노드를 다시 누르고, 다시 찾은 버튼도 누른다.
    await pressNoWait(app, button);
    await pressNoWait(app, button);
    const again = emailButton(app);
    if (again) await pressNoWait(app, again);
    expect(d().passwordCalls).toHaveLength(1);
    await app.lib.act(async () => d().passwordHold?.resolve());
    await flush(app);
    expect(d().passwordCalls).toHaveLength(1);
  });
});

describe("#124 로그인 중에는 두 로그인이 서로 막힌다 — AUTH-01 (정한 것 4, screens C-02)", () => {
  it("AUTH-01 이메일 로그인 응답을 기다리는 동안 버튼은 '로그인하는 중'·disabled이고 카카오 버튼도 disabled다", async () => {
    const app = await openDevLogin();
    await fill(app, FAKE_EMAIL_RAW, FAKE_PASSWORD);
    d().passwordHold = deferred();
    await pressNoWait(app, emailButton(app));
    await app.lib.waitFor(() => expect(d().passwordCalls).toHaveLength(1));
    const button = emailButton(app);
    expect(button).not.toBeNull();
    expect(nodeText(button as Node)).toContain(LOADING_TEXT);
    expect(isDisabled(button)).toBe(true);
    const kakao = kakaoButton(app);
    expect(kakao).not.toBeNull();
    expect(isDisabled(kakao)).toBe(true);
    await pressNoWait(app, kakao);
    expect(d().oauthCalls).toEqual([]);
  });

  it("AUTH-01 카카오 로그인 중에는 [이메일로 로그인]이 disabled다", async () => {
    const app = await openDevLogin();
    await fill(app, FAKE_EMAIL_RAW, FAKE_PASSWORD);
    expect(isDisabled(emailButton(app))).toBe(false);
    d().kakaoHold = deferred();
    await pressNoWait(app, kakaoButton(app));
    await app.lib.waitFor(() => expect(d().oauthCalls).toHaveLength(1));
    const button = emailButton(app);
    expect(button).not.toBeNull();
    expect(isDisabled(button)).toBe(true);
    await pressNoWait(app, button);
    expect(d().passwordCalls).toEqual([]);
  });
});

// ===========================================================================
// 성공 뒤 분기
// ===========================================================================

describe("#124 이메일 로그인 성공 뒤는 카카오 성공과 같다 — AUTH-02 (정한 것 4)", () => {
  it("AUTH-02 users 행이 없으면 가입 이어서 하기(C-04)로 간다", async () => {
    const app = await openDevLogin({ world: { me: null } });
    await fill(app, FAKE_EMAIL_RAW, FAKE_PASSWORD);
    await press(app, emailButton(app));
    await app.screen.findByText(C04_TRAINER, {}, { timeout: 3000 });
    expect(app.screen.queryAllByRole("button", { name: KAKAO_LABEL })).toHaveLength(0);
  });

  it("AUTH-02 학생 users 행이 있으면 학생 홈으로 간다", async () => {
    const app = await openDevLogin({ world: { me: "student" } });
    await fill(app, FAKE_EMAIL_RAW, FAKE_PASSWORD);
    await press(app, emailButton(app));
    await app.lib.waitFor(() => expect(pathname(app)).toBe("/home"), { timeout: 3000 });
    expect(app.screen.queryAllByRole("button", { name: KAKAO_LABEL })).toHaveLength(0);
  });

  it("AUTH-02 PLT-02 링크 진입(S-01 [시작하기] → C-02)에서 이메일 로그인 성공 + users 행 없음이면 C-05(학생), [완료] 뒤 다시 누르지 않아도 join-trainer-link를 불러 S-03", async () => {
    const app = await openLogin("true", { url: `/t/${PILOT.slug}` });
    await app.lib.waitFor(() => expect(allText(app)).toContain(PILOT.name), { timeout: 3000 });
    const start = await app.screen.findByRole("button", { name: S01_START }, { timeout: 3000 });
    await press(app, start);
    await app.lib.waitFor(() => expect(boxOf(app)).not.toBeNull(), { timeout: 3000 });
    expect(d().invokes).toEqual([]);
    await fill(app, FAKE_EMAIL_RAW, FAKE_PASSWORD);
    await press(app, emailButton(app));
    // C-05(C-04 없이)
    await app.lib.waitFor(() => expect(inputNamed(app, NICK)).not.toBeNull(), { timeout: 3000 });
    expect(exactText(app, C04_TRAINER)).toHaveLength(0);
    await typeInto(app, NICK, "이메일고래");
    await pressFinish(app);
    await waitS03(app);
    const signup = d().invokes.filter((i) => i.name === "complete-signup");
    expect(signup).toHaveLength(1);
    expect((signup[0]?.body as Record<string, unknown>).role).toBe("student");
    expect(
      d()
        .invokes.filter((i) => i.name === "join-trainer-link")
        .map((i) => i.body),
    ).toEqual([{ link_slug: PILOT.slug }]);
    const names = d().invokes.map((i) => i.name);
    expect(names.indexOf("complete-signup")).toBeLessThan(names.indexOf("join-trainer-link"));
  });
});

// ===========================================================================
// 실패
// ===========================================================================

describe("#124 이메일 로그인 실패: 상자 안 InlineAlert, 입력값 그대로, 다시 누를 수 있다 — AUTH-01 (정한 것 5)", () => {
  it.each([
    ["error를 돌려주면", "error"],
    ["예외를 던지면", "throw"],
  ] as const)(
    "AUTH-01 signInWithPassword가 %s 상자 안에 실패 안내, 두 칸 값 그대로, 버튼 다시 누름, 오류 원문·카카오 오류 문구 없음",
    async (_n, mode) => {
      const app = await openDevLogin();
      await fill(app, FAKE_EMAIL_RAW, FAKE_PASSWORD);
      d().passwordMode = mode;
      await press(app, emailButton(app));
      await app.lib.waitFor(() => expect(d().passwordCalls).toHaveLength(1));
      await app.lib.waitFor(
        () =>
          expect(
            (app.screen.queryAllByRole("alert") as unknown as Node[]).map((a) => nodeText(a)),
          ).toContain(FAILURE),
        { timeout: 3000 },
      );
      const box = boxOf(app) as Node;
      const alert = (app.screen.queryAllByRole("alert") as unknown as Node[]).find(
        (a) => nodeText(a) === FAILURE,
      ) as Node;
      expect(isInside(alert, box)).toBe(true);
      // 상자 안 맨 위(caption·칸·버튼보다 앞)
      const order = allNodes(app);
      expect(order.indexOf(alert)).toBeLessThan(
        order.indexOf(inputNamed(app, EMAIL_LABEL) as Node),
      );
      expect(order.indexOf(alert)).toBeLessThan(order.indexOf(emailButton(app) as Node));
      // 입력값 그대로
      expect(inputNamed(app, EMAIL_LABEL)?.props.value).toBe(FAKE_EMAIL_RAW);
      expect(inputNamed(app, PASSWORD_LABEL)?.props.value).toBe(FAKE_PASSWORD);
      // 오류 원문·카카오 오류 문구 없음
      expect(allText(app)).not.toContain(RAW_ERROR);
      expect(allText(app)).not.toContain(KAKAO_ERROR);
      // 다시 누를 수 있다
      expect(isDisabled(emailButton(app))).toBe(false);
      expect(isDisabled(kakaoButton(app))).toBe(false);
      d().passwordMode = "ok";
      await press(app, emailButton(app));
      await app.lib.waitFor(() => expect(d().passwordCalls).toHaveLength(2));
    },
  );
});

// ===========================================================================
// 남기지 않기
// ===========================================================================

describe("#124 이메일·비밀번호를 로그·화면·기기 저장소에 남기지 않는다 — AUTH-01 (정한 것 6, CLAUDE.md 보안)", () => {
  async function failOnce() {
    const app = await openDevLogin();
    await fill(app, FAKE_EMAIL_RAW, FAKE_PASSWORD);
    d().passwordMode = "error";
    await press(app, emailButton(app));
    await app.lib.waitFor(() => expect(allText(app)).toContain(FAILURE), { timeout: 3000 });
    return app;
  }
  async function succeedOnce() {
    const app = await openDevLogin({ world: { me: null } });
    await fill(app, FAKE_EMAIL_RAW, FAKE_PASSWORD);
    await press(app, emailButton(app));
    await app.screen.findByText(C04_TRAINER, {}, { timeout: 3000 });
    return app;
  }
  async function throwOnce() {
    const app = await openDevLogin();
    await fill(app, FAKE_EMAIL_RAW, FAKE_PASSWORD);
    d().passwordMode = "throw";
    await press(app, emailButton(app));
    await app.lib.waitFor(() => expect(allText(app)).toContain(FAILURE), { timeout: 3000 });
    return app;
  }
  const cases = [
    ["성공", succeedOnce],
    ["실패(error)", failOnce],
    ["실패(예외)", throwOnce],
  ] as const;

  it.each(cases)(
    "AUTH-01 %s: console.log·info·warn·error·debug 인자에 이메일·비밀번호가 없고, 입력 칸 값 말고 화면 글자·읽기 이름·안내에도 없다",
    async (_n, run) => {
      const app = await run();
      expect(d().passwordCalls).toHaveLength(1);
      expect(consoleLeaks(SECRETS)).toEqual([]);
      expect(screenLeaks(app, SECRETS)).toEqual([]);
    },
  );

  it.each(cases)(
    "AUTH-01 %s: AsyncStorage·SecureStore에 쓴 값에 이메일·비밀번호 평문이 없다(세션은 암호화 저장)",
    async (_n, run) => {
      await run();
      expect(d().passwordCalls).toHaveLength(1);
      expect(storeLeaks(SECRETS)).toEqual([]);
    },
  );

  it("AUTH-01 (짝) 성공하면 세션이 기기 저장소에 저장된다(대역 세션에 이메일이 들어 있어도 평문으로 쓰지 않는다)", async () => {
    await succeedOnce();
    expect(d().storeWrites.filter((w) => w.kind === "AsyncStorage").length).toBeGreaterThan(0);
  });
});
