// #192 웹 앱 1 인수 테스트(QA) — 렌더 테스트: 웹 세션 저장·웹 카카오 로그인·웹 가입, 네이티브 회귀 없음.
// 근거: 이슈 #192 조사·범위·완료 조건 3·4·5·8·9, docs/tech-stack.md 3.12·3.13(문서 PR #196 초안),
//   PM 질문 추천안(답 대기): P1 A(웹 추가, 앱 유지 → 네이티브 동작 그대로), P4 A(웹 세션은 localStorage), P6 A(웹은 카카오만).
//   답이 다르면 QA가 고친다. PRD AUTH-01, NFR-01.
//
// 방법: #79 하네스(79-app.test.tsx: 63-postgrest-fake 대역, functions.invoke(complete-signup) 대역)를 그대로 복사해 쓰고,
//   "웹"은 jest.resetModules 뒤 앱 모듈을 읽기 전에 react-native Platform.OS = "web"(select는 web → default)으로 두고
//   브라우저 전역(location·history·localStorage·sessionStorage·document·open)을 대역으로 둔다(#120과 같은 방법).
//   새로고침·탭 다시 열기는 jest.resetModules 뒤 앱을 다시 렌더해 흉내 낸다. 대역 상태(localStorage 등)는 globalThis에 둔다.
//   실제 브라우저 번들(react-native-web)·콘솔 오류(완료 조건 1·2)는 판정 때 `expo export -p web` + 정적 서버 + 브라우저로 따로 본다.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(문서에 없는 구체 사항). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// - 웹 분기는 실행 때 react-native `Platform.OS === "web"`으로 한다. `.web.ts` 파일 분기는 이 하네스(jest-expo 기본 프리셋,
//   ios 해석)에서 고를 수 없어 테스트가 웹 경로를 보지 못한다(쓰려면 질문).
// - supabase-js 대역(createClient)은 실제처럼 동작한다:
//   · auth.storage를 넘기지 않으면 globalThis.localStorage(있으면)를 쓴다(supabase-js 기본).
//   · flowType "pkce"면 signInWithOAuth가 `<storageKey>-code-verifier`를 그 저장소에 쓴다. exchangeCodeForSession(code)은
//     같은 저장소에 그 값이 있어야 성공한다(없으면 flow_state_not_found 오류). 성공하면 세션을 `<storageKey>`에 쓴다.
//   · skipBrowserRedirect가 거짓이고 브라우저(location·document)면 signInWithOAuth가 location.assign(주소)로 이동한다.
//   · detectSessionInUrl(기본 true)이 켜져 있고 브라우저 주소에 ?code가 있으면 클라이언트가 스스로 한 번 교환한다.
//     교환은 앱·클라이언트 합쳐 한 번이어야 한다(두 번 하면 두 번째가 실패하는 실제 동작 때문).
// - 웹 카카오 로그인(이슈 #192 범위): 같은 창 이동. location.assign·location.href·location.replace 중 하나로 카카오(인가 주소)로 간다.
//   expo-web-browser(openAuthSessionAsync·openBrowserAsync)와 window.open(팝업)을 쓰지 않는다.
//   돌아올 주소 = `${window.location.origin}/auth/callback`. 콜백 화면(app/auth/callback.tsx)이 주소의 ?code로 교환하고
//   첫 화면 분기로 간다(가입 전 C-04, 학생 S-05/S-04, 트레이너 T-06). ?error…로 돌아오면 교환하지 않고 C-02.
//   code는 라우트 값(useLocalSearchParams) 또는 window.location 어느 쪽에서 읽어도 된다(둘 다 같은 주소로 둔다).
// - 웹 세션(P4 A): localStorage. sessionStorage·expo-secure-store는 쓰지 않는다(웹에서 SecureStore 대역은 부르면 예외).
//   네이티브는 지금 방식(암호문은 AsyncStorage, 키는 SecureStore) 그대로.
// - 웹 C-02에는 애플 로그인 버튼이 없다(P6 A). 이름에 "Apple"·"애플"이 든 버튼이 없어야 한다.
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
// 데이터
// ---------------------------------------------------------------------------

const ME = "0f92a0a0-0000-4000-8000-0000000qa192";
const TEST_SUPABASE_URL = "https://qa192testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa192_test_key";
const STORAGE_KEY = "sb-qa192testref-auth-token";
const VERIFIER_KEY = `${STORAGE_KEY}-code-verifier`;
const WEB_ORIGIN = "https://vocals-web.qa192.example";
const AUTH_CODE = "qa192-auth-code";
const KAKAO_AUTHORIZE_URL = `${TEST_SUPABASE_URL}/auth/v1/authorize?provider=kakao&code_challenge=qa192`;
const ACCESS_TOKEN = "qa192-access-token-SHOULD-NOT-LEAK";
/** 화면에 보이면 안 되는 오류 내용 */
const RAW_ERRORS = [
  "access_denied",
  "User denied access",
  "server_error",
  "Unable to exchange external code",
  "flow_state_not_found",
  "invalid flow state",
];

type World = {
  me: null | { role: "student" | "trainer" };
  approval?: "approved" | "pending";
};

const EMPTY_TABLES = [
  "user_private_profiles",
  "user_account_records",
  "trainer_business_profiles",
  "trainer_genres",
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
  "chat_rooms",
  "chat_room_members",
  "messages",
  "regions",
  "genres",
];

function buildWorld(w: World): Tables {
  const tables: Tables = Object.fromEntries(EMPTY_TABLES.map((t) => [t, [] as Row[]]));
  tables.users = [];
  tables.trainer_profiles = [];
  if (w.me) {
    tables.users.push({
      id: ME,
      role: w.me.role,
      nickname: "웹닉네임",
      profile_image_url: null,
      status: "active",
      created_at: "2026-12-01T00:00:00Z",
    });
    if (w.me.role === "trainer")
      tables.trainer_profiles.push({
        user_id: ME,
        display_name: "웹코치",
        bio: null,
        career: null,
        lesson_place: null,
        region_id: null,
        link_slug: "qa192me00001",
        approval_status: w.approval ?? "approved",
        is_pilot: false,
        listed: true,
        approved_at: "2026-12-02T00:00:00Z",
        created_at: "2026-12-01T00:00:00Z",
      });
  }
  return tables;
}

/** 가입 함수 대역(학생만): 서버처럼 users 행을 더한다. 실제 판정은 supabase/tests/acceptance/79·192 */
function mockApplySignup(t: Tables, body: unknown): string | null {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return "invalid_request";
  if ((t.users ?? []).some((u) => u.id === ME)) return "already_registered";
  // 트레이너(T-01)는 QA 판정 때 더함(2026-12-28): users 행과 승인 대기 trainer_profiles 행을 만든다
  if (b.role !== "student" && b.role !== "trainer") return "invalid_role";
  const nick = typeof b.nickname === "string" ? b.nickname.trim() : "";
  if ([...nick].length < 2 || [...nick].length > 12) return "invalid_nickname";
  if (b.role === "trainer") {
    if (typeof b.business_type !== "string") return "invalid_business";
    t.trainer_profiles = [
      ...(t.trainer_profiles ?? []),
      {
        user_id: ME,
        approval_status: "pending",
        display_name: nick,
        created_at: new Date().toISOString(),
      },
    ];
  }
  t.users = [
    ...(t.users ?? []),
    {
      id: ME,
      role: b.role,
      nickname: nick,
      profile_image_url: null,
      status: "active",
      created_at: new Date().toISOString(),
    },
  ];
  return null;
}

// ---------------------------------------------------------------------------
// 테스트 대역
// ---------------------------------------------------------------------------

type AuthListener = (event: string, session: unknown) => void;
/** 브라우저 location 중 대역이 쓰는 부분(앱 tsconfig에 DOM 타입이 없다) */
type WebLocation = {
  href: string;
  readonly origin: string;
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
  assign: (url: string | URL) => void;
  replace: (url: string | URL) => void;
};
type StorageAdapter = {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
  removeItem: (key: string) => Promise<void> | void;
};
type ClientOptions = {
  auth?: {
    storage?: StorageAdapter;
    storageKey?: string;
    detectSessionInUrl?: boolean;
    flowType?: string;
  };
};
type OAuthArgs = {
  provider: string;
  options?: { redirectTo?: string; skipBrowserRedirect?: boolean };
};

function createDoubles() {
  return {
    tables: buildWorld({ me: null }) as Tables,
    /** 브라우저 저장소(새로고침·탭 다시 열기 뒤에도 남는다. sessionStorage는 탭을 닫으면 지운다) */
    localStore: {} as Record<string, string>,
    sessionStore: {} as Record<string, string>,
    secureStore: {} as Record<string, string>,
    asyncStore: {} as Record<string, string>,
    memoryStore: {} as Record<string, string>,
    /** 지금 플랫폼(대역이 웹·네이티브 동작을 고른다) */
    platform: "ios" as "ios" | "android" | "web",
    secureCalls: [] as string[],
    oauthCalls: [] as OAuthArgs[],
    exchanges: [] as string[],
    authSessionCalls: [] as { url: string; redirect: string | null | undefined }[],
    browserOpens: [] as string[],
    windowOpens: [] as unknown[],
    navigations: [] as string[],
    invokes: [] as { name: string; body: unknown }[],
    listeners: new Set<AuthListener>(),
  };
}
type Doubles = ReturnType<typeof createDoubles>;
const DOUBLES_KEY = "__qa192_doubles__";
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
      const g = globalThis as unknown as Record<string, unknown>;
      const storageKey =
        options?.auth?.storageKey ?? `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
      const ls = g.localStorage as Storage | undefined;
      // supabase-js 기본: 저장소를 넘기지 않으면 localStorage(있으면), 없으면 메모리
      const storage: StorageAdapter =
        options?.auth?.storage ??
        (ls
          ? {
              getItem: (k) => ls.getItem(k),
              setItem: (k, v) => ls.setItem(k, v),
              removeItem: (k) => ls.removeItem(k),
            }
          : {
              getItem: (k) => mockDoubles().memoryStore[k] ?? null,
              setItem: (k, v) => void (mockDoubles().memoryStore[k] = v),
              removeItem: (k) => void delete mockDoubles().memoryStore[k],
            });
      const isBrowser = () => Boolean(g.location) && Boolean(g.document);
      const pkce = options?.auth?.flowType === "pkce";
      const session = () => {
        const now = Math.floor(Date.now() / 1000);
        return {
          access_token: ACCESS_TOKEN,
          refresh_token: "qa192-refresh-token",
          token_type: "bearer",
          expires_in: 3600,
          expires_at: now + 3600,
          user: {
            id: ME,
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
      // supabase-js는 세션 읽기·교환·로그아웃을 한 잠금으로 줄 세운다(초기화가 먼저). 대역도 같은 순서를 지킨다
      let chain: Promise<unknown> = Promise.resolve();
      const locked = <T,>(fn: () => Promise<T>): Promise<T> => {
        const next = chain.then(async () => {
          await init();
          return fn();
        });
        chain = next.catch(() => undefined);
        return next;
      };
      const readNow = async () => {
        const raw = await storage.getItem(storageKey);
        return raw ? (JSON.parse(raw) as unknown) : null;
      };
      const read = () => locked(readNow);
      const emit = (event: string, value: unknown) => {
        for (const l of [...mockDoubles().listeners]) l(event, value);
      };
      const exchangeNow = async (code: string) => {
        mockDoubles().exchanges.push(code);
        const verifier = await storage.getItem(`${storageKey}-code-verifier`);
        if (!verifier || code !== AUTH_CODE)
          return {
            data: { session: null, user: null },
            error: {
              name: "AuthApiError",
              status: 404,
              code: "flow_state_not_found",
              message: "invalid flow state, no valid flow state found",
            },
          };
        await storage.removeItem(`${storageKey}-code-verifier`);
        const v = session();
        await storage.setItem(storageKey, JSON.stringify(v));
        emit("SIGNED_IN", v);
        return { data: { session: v, user: v.user }, error: null };
      };
      // detectSessionInUrl(기본 true): 브라우저 주소에 ?code가 있으면 처음 한 번 스스로 교환한다(supabase-js _initialize)
      let initPromise: Promise<void> | null = null;
      const init = () =>
        (initPromise ??= (async () => {
          if ((options?.auth?.detectSessionInUrl ?? true) === false || !isBrowser()) return;
          const loc = g.location as WebLocation;
          const code = new URL(loc.href).searchParams.get("code");
          if (code && pkce) await exchangeNow(code);
        })());
      const from = createFrom(() => mockDoubles().tables, {
        applyWrites: true,
      });
      return {
        auth: {
          initialize: async () => {
            await init();
            return { error: null };
          },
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
                  id: "qa192",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async (args: OAuthArgs) => {
            mockDoubles().oauthCalls.push(args);
            if (pkce) await storage.setItem(`${storageKey}-code-verifier`, "qa192-verifier");
            if (!args.options?.skipBrowserRedirect && isBrowser())
              (g.location as WebLocation).assign(KAKAO_AUTHORIZE_URL);
            return { data: { provider: "kakao", url: KAKAO_AUTHORIZE_URL }, error: null };
          },
          exchangeCodeForSession: (code: string) => locked(() => exchangeNow(code)),
          signOut: () =>
            locked(async () => {
              await storage.removeItem(storageKey);
              emit("SIGNED_OUT", null);
              return { error: null };
            }),
          startAutoRefresh: async () => undefined,
          stopAutoRefresh: async () => undefined,
        },
        from,
        storage: {
          from: () => ({
            upload: async () => ({ data: null, error: { message: "QA 대역: 쓰지 않는다" } }),
            getPublicUrl: (path: string) => ({ data: { publicUrl: `${url}/${path}` } }),
            remove: async () => ({ data: [], error: null }),
          }),
        },
        rpc: async () => ({
          data: null,
          error: { message: "QA 대역: #192는 rpc를 쓰지 않는다", code: "PGRST202" },
        }),
        channel: () => {
          const ch = {
            on: () => ch,
            subscribe: () => ch,
            unsubscribe: async () => "ok",
          };
          return ch;
        },
        removeChannel: async () => "ok",
        functions: {
          invoke: async (name: string, opts?: { body?: unknown }) => {
            const st = mockDoubles();
            st.invokes.push({ name, body: opts?.body });
            const httpError = (status: number, code: string) => ({
              data: null,
              error: {
                name: "FunctionsHttpError",
                message: "Edge Function returned a non-2xx status code",
                context: { status, json: async () => ({ ok: false, error: code }) },
              },
            });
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
    openAuthSessionAsync: async (url: string, redirect?: string | null) => {
      mockDoubles().authSessionCalls.push({ url, redirect });
      return { type: "success", url: `${redirect ?? "vocals://auth/callback"}?code=${AUTH_CODE}` };
    },
    maybeCompleteAuthSession: () => ({ type: "failed", message: "QA 대역" }),
    warmUpAsync: async () => ({}),
    coolDownAsync: async () => ({}),
    dismissAuthSession: () => undefined,
    dismissBrowser: () => undefined,
    openBrowserAsync: async (url: string) => {
      mockDoubles().browserOpens.push(url);
      return { type: "opened" };
    },
    WebBrowserResultType: {
      CANCEL: "cancel",
      DISMISS: "dismiss",
      OPENED: "opened",
      LOCKED: "locked",
    },
  };
}
function mockAuthSessionModule() {
  return {
    ...jest.requireActual("expo-auth-session"),
    makeRedirectUri: () => "vocals://auth/callback",
  };
}
/** 웹에서는 부르면 예외(expo-secure-store는 웹을 지원하지 않는다). 네이티브에서는 기기 보안 저장소 */
function mockSecureStoreModule() {
  const store = () => mockDoubles().secureStore;
  const guard = (name: string) => {
    mockDoubles().secureCalls.push(name);
    if (mockDoubles().platform === "web")
      throw new Error(`QA 대역: expo-secure-store ${name}는 웹에서 동작하지 않는다`);
  };
  return {
    isAvailableAsync: async () => mockDoubles().platform !== "web",
    getItemAsync: async (k: string) => (guard("getItemAsync"), store()[k] ?? null),
    setItemAsync: async (k: string, v: string) => (guard("setItemAsync"), void (store()[k] = v)),
    deleteItemAsync: async (k: string) => (guard("deleteItemAsync"), void delete store()[k]),
    getItem: (k: string) => (guard("getItem"), store()[k] ?? null),
    setItem: (k: string, v: string) => (guard("setItem"), void (store()[k] = v)),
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
// 브라우저 전역 대역
// ---------------------------------------------------------------------------

const WEB_GLOBALS = [
  "location",
  "history",
  "localStorage",
  "sessionStorage",
  "document",
  "open",
] as const;

function storageOf(get: () => Record<string, string>): Storage {
  return {
    get length() {
      return Object.keys(get()).length;
    },
    key: (i: number) => Object.keys(get())[i] ?? null,
    getItem: (k: string) => (k in get() ? (get()[k] as string) : null),
    setItem: (k: string, v: string) => void (get()[k] = String(v)),
    removeItem: (k: string) => void delete get()[k],
    clear: () => {
      for (const k of Object.keys(get())) delete get()[k];
    },
  } as Storage;
}

function makeLocation(href: string): WebLocation {
  let url = new URL(href);
  const go = (v: string | URL) => {
    const next = new URL(String(v), url);
    mockDoubles().navigations.push(next.href);
    url = next;
  };
  const loc = {
    get href() {
      return url.href;
    },
    set href(v: string) {
      go(v);
    },
    get origin() {
      return url.origin;
    },
    get protocol() {
      return url.protocol;
    },
    get host() {
      return url.host;
    },
    get hostname() {
      return url.hostname;
    },
    get port() {
      return url.port;
    },
    get pathname() {
      return url.pathname;
    },
    get search() {
      return url.search;
    },
    get hash() {
      return url.hash;
    },
    assign: (v: string | URL) => go(v),
    replace: (v: string | URL) => go(v),
    reload: () => undefined,
    toString: () => url.href,
    /** history.replaceState·pushState(주소만 바꾸고 이동하지 않는다) */
    __set: (v: string | URL) => {
      url = new URL(String(v), url);
    },
  };
  return loc as unknown as WebLocation;
}

/** 브라우저에서 path(예: "/auth/callback?code=…")를 연 상태 */
function installWeb(path: string) {
  const g = globalThis as unknown as Record<string, unknown>;
  const location = makeLocation(`${WEB_ORIGIN}${path}`);
  const setUrl = (u?: string | URL | null) => {
    if (u !== undefined && u !== null)
      (location as unknown as { __set: (v: string | URL) => void }).__set(u);
  };
  g.location = location;
  g.history = {
    length: 1,
    state: null,
    scrollRestoration: "auto",
    pushState: (_s: unknown, _t: string, u?: string | URL | null) => setUrl(u),
    replaceState: (_s: unknown, _t: string, u?: string | URL | null) => setUrl(u),
    back: () => undefined,
    forward: () => undefined,
    go: () => undefined,
  };
  g.localStorage = storageOf(() => mockDoubles().localStore);
  g.sessionStorage = storageOf(() => mockDoubles().sessionStore);
  g.document = {
    title: "",
    visibilityState: "visible",
    hidden: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    documentElement: { lang: "ko", style: {} },
  };
  g.open = (...args: unknown[]) => {
    mockDoubles().windowOpens.push(args);
    return null;
  };
}
function uninstallWeb() {
  const g = globalThis as unknown as Record<string, unknown>;
  for (const k of WEB_GLOBALS) delete g[k];
}

// ---------------------------------------------------------------------------
// 앱 켜기·화면 읽기 (#79와 같은 방법 + 플랫폼)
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
const realPlatform = { OS: sharedRN.Platform.OS, select: sharedRN.Platform.select };
let current: App | null = null;

function setPlatform(os: "ios" | "android" | "web") {
  const platform = sharedRN.Platform as unknown as Record<string, unknown>;
  platform.OS = os;
  platform.select = (spec: Record<string, unknown>) =>
    os in spec ? spec[os] : os !== "web" && "native" in spec ? spec.native : spec.default;
}
function restorePlatform() {
  const platform = sharedRN.Platform as unknown as Record<string, unknown>;
  platform.OS = realPlatform.OS;
  platform.select = realPlatform.select;
}

/** os로 앱을 켠다. 웹이면 path를 브라우저 주소로 연다 */
async function startApp(os: "ios" | "android" | "web", path = "/") {
  await stopApp();
  jest.resetModules();
  for (const [name, mod] of sharedLibs) jest.doMock(name, () => mod);
  d().platform = os;
  setPlatform(os);
  if (os === "web") installWeb(path);
  else uninstallWeb();
  const router = await routerTesting.renderRouter("./app", { initialUrl: path });
  if (sharedRN.Platform.OS !== os) throw new Error(`하네스: Platform.OS가 ${os}가 아니다`);
  jest.spyOn(sharedRN.Alert, "alert").mockImplementation(() => undefined);
  current = { lib: routerTesting, rn: sharedRN, screen: routerTesting.screen, router };
  await flush(current);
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
async function type(app: App, label: RegExp, value: string) {
  await app.lib.waitFor(() => expect(input(app, label)).not.toBeNull(), { timeout: 3000 });
  await app.lib.fireEvent.changeText(input(app, label) as never, value);
  await flush(app);
}
const pathname = (app: App) => app.router.getPathname();

// 문구(문서에 있는 것만, #56·#79와 같다)
const KAKAO_LABEL = "카카오로 시작하기";
const C04 = { student: "학생", trainer: "트레이너로 가입 신청" };
const S05_LEAD = "아직 수강 중인 트레이너가 없어요.";
const NICK = /닉네임/;
const FINISH = /완료|가입|시작|다음/;
const NEXT = /^다음$/;
const LOGOUT = /^로그아웃$/;
const APPLE = /apple|애플/i;

const kakaoButton = (app: App) => app.screen.queryAllByRole("button", { name: KAKAO_LABEL });
async function expectC02(app: App) {
  await app.lib.waitFor(() => expect(kakaoButton(app).length).toBeGreaterThan(0), {
    timeout: 3000,
  });
}
async function expectC04(app: App) {
  await app.screen.findByText(C04.trainer, {}, { timeout: 3000 });
  expect(exactText(app, C04.student).length).toBeGreaterThan(0);
}
async function expectS05(app: App) {
  await app.screen.findByText(S05_LEAD, {}, { timeout: 3000 });
}
function expectNoRawError(app: App) {
  const text = allText(app);
  for (const raw of RAW_ERRORS) expect(text).not.toContain(raw);
}
/** 웹: C-02에서 [카카오로 시작하기]를 누른다(같은 창 이동까지) */
async function webPressKakao() {
  const app = await startApp("web", "/");
  await expectC02(app);
  await press(app, kakaoButton(app)[0]);
  await app.lib.waitFor(
    () => expect(d().navigations.some((u) => u.startsWith(KAKAO_AUTHORIZE_URL))).toBe(true),
    { timeout: 3000 },
  );
  return app;
}
/** 웹: 카카오 로그인 뒤 /auth/callback?code=로 돌아온 새 페이지 */
async function webReturnWithCode(code = AUTH_CODE) {
  return startApp("web", `/auth/callback?code=${encodeURIComponent(code)}`);
}
/** 웹: C-02 → 카카오 → 돌아옴 */
async function webLogin(world: World) {
  d().tables = buildWorld(world);
  await webPressKakao();
  return webReturnWithCode();
}
const sessionInLocalStorage = () => {
  const raw = d().localStore[STORAGE_KEY];
  return raw ? (JSON.parse(raw) as { access_token?: string }).access_token === ACCESS_TOKEN : false;
};

beforeEach(() => {
  (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
  process.env.EXPO_PUBLIC_SUPABASE_URL = TEST_SUPABASE_URL;
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = TEST_PUBLISHABLE_KEY;
});
afterEach(async () => {
  await stopApp();
  uninstallWeb();
  restorePlatform();
  jest.useRealTimers();
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  jest.restoreAllMocks();
});

// ===========================================================================
// 완료 조건 3: 웹 카카오 로그인(같은 창 이동, /auth/callback에서 코드 교환, 첫 화면 분기)
// ===========================================================================

describe("#192 웹 카카오 로그인 — AUTH-01 (완료 조건 3, tech-stack 3.13)", () => {
  it("AUTH-01 웹 C-02가 열리고 [카카오로 시작하기]가 있다. 애플 로그인 버튼은 없다(P6 A)", async () => {
    const app = await startApp("web", "/");
    await expectC02(app);
    expect(app.screen.queryAllByRole("button", { name: APPLE })).toHaveLength(0);
  });

  it("AUTH-01 [카카오로 시작하기]: 같은 창에서 카카오로 간다. 돌아올 주소는 <웹 주소>/auth/callback, 팝업·웹 인증 세션을 쓰지 않는다", async () => {
    await webPressKakao();
    expect(d().oauthCalls).toHaveLength(1);
    const call = d().oauthCalls[0];
    expect(call?.provider).toBe("kakao");
    expect(call?.options?.redirectTo).toBe(`${WEB_ORIGIN}/auth/callback`);
    expect(d().authSessionCalls).toEqual([]);
    expect(d().browserOpens).toEqual([]);
    expect(d().windowOpens).toEqual([]);
  });

  it("AUTH-01 카카오로 가기 전에 PKCE 확인 값이 localStorage에 남는다(돌아온 새 페이지에서 교환할 수 있게, P4 A)", async () => {
    await webPressKakao();
    expect(d().localStore[VERIFIER_KEY]).toBeTruthy();
    expect(d().sessionStore[VERIFIER_KEY]).toBeUndefined();
    expect(d().secureCalls).toEqual([]);
  });

  it("AUTH-01 가입 전 계정: /auth/callback?code=로 돌아오면 코드를 한 번 교환해 세션이 생기고 C-04로 간다", async () => {
    const app = await webLogin({ me: null });
    await expectC04(app);
    expect(d().exchanges).toEqual([AUTH_CODE]);
    expect(sessionInLocalStorage()).toBe(true);
    expect(allText(app)).not.toContain(ACCESS_TOKEN);
  });

  it("AUTH-01 가입한 학생: 돌아오면 학생 홈(수강 없음 S-05)으로 간다", async () => {
    const app = await webLogin({ me: { role: "student" } });
    await expectS05(app);
    expect(d().exchanges).toEqual([AUTH_CODE]);
  });

  it("AUTH-01 승인된 트레이너: 돌아오면 트레이너 홈(T-06)으로 간다", async () => {
    const app = await webLogin({ me: { role: "trainer" }, approval: "approved" });
    await app.lib.waitFor(() => expect(pathname(app)).toBe("/trainer-home"), { timeout: 3000 });
    expect(d().exchanges).toEqual([AUTH_CODE]);
  });

  it("AUTH-01 /auth/callback이 C-02로 돌아간 뒤 같은 주소(코드)를 다시 교환하지 않는다(새로 그려도 교환은 한 번)", async () => {
    const app = await webLogin({ me: null });
    await expectC04(app);
    await flush(app);
    expect(d().exchanges).toEqual([AUTH_CODE]);
  });
});

// ===========================================================================
// 완료 조건 5: 취소·오류로 돌아오면 C-02, 오류 내용은 보이지 않는다
// ===========================================================================

describe("#192 웹 카카오 취소·오류 — AUTH-01 (완료 조건 5)", () => {
  it("AUTH-01 카카오에서 취소하고 돌아오면(?error=access_denied) 교환하지 않고 C-02, 오류 내용이 보이지 않는다", async () => {
    await webPressKakao();
    const app = await startApp(
      "web",
      "/auth/callback?error=access_denied&error_code=access_denied&error_description=User+denied+access",
    );
    await expectC02(app);
    expect(d().exchanges).toEqual([]);
    expect(sessionInLocalStorage()).toBe(false);
    expectNoRawError(app);
  });

  it("AUTH-01 서버 오류로 돌아오면(?error=server_error) C-02, 오류 내용이 보이지 않는다", async () => {
    await webPressKakao();
    const app = await startApp(
      "web",
      "/auth/callback?error=server_error&error_description=Unable+to+exchange+external+code",
    );
    await expectC02(app);
    expect(d().exchanges).toEqual([]);
    expectNoRawError(app);
  });

  it("AUTH-01 코드 교환이 실패하면(확인 값 없음) C-02, 세션 없음, 오류 내용이 보이지 않는다", async () => {
    // 카카오로 가지 않고(확인 값 없음) 코드만 들고 온 경우
    const app = await webReturnWithCode();
    await expectC02(app);
    expect(sessionInLocalStorage()).toBe(false);
    expectNoRawError(app);
  });

  it("AUTH-01 코드도 오류도 없이 /auth/callback을 열면 C-02(로그인 안 됨)", async () => {
    const app = await startApp("web", "/auth/callback");
    await expectC02(app);
    expect(d().exchanges).toEqual([]);
  });
});

// ===========================================================================
// 완료 조건 4: 새로고침·탭 다시 열기(P4 A: localStorage, 로그인 유지)
// ===========================================================================

describe("#192 웹 세션 저장 — AUTH-01 (완료 조건 4, P4 A localStorage)", () => {
  it("AUTH-01 웹 세션은 localStorage에 있고 sessionStorage·expo-secure-store를 쓰지 않는다", async () => {
    const app = await webLogin({ me: { role: "student" } });
    await expectS05(app);
    expect(sessionInLocalStorage()).toBe(true);
    expect(Object.keys(d().sessionStore)).toEqual([]);
    expect(d().secureCalls).toEqual([]);
  });

  it("AUTH-01 로그인한 뒤 새로고침하면(같은 탭, 주소 /) 다시 로그인하지 않고 학생 홈", async () => {
    const first = await webLogin({ me: { role: "student" } });
    await expectS05(first);
    const app = await startApp("web", "/");
    await expectS05(app);
    expect(kakaoButton(app)).toHaveLength(0);
    expect(d().oauthCalls).toHaveLength(1);
  });

  it("AUTH-01 탭을 닫았다 다시 열면(sessionStorage 비움) 로그인이 유지된다", async () => {
    const first = await webLogin({ me: { role: "student" } });
    await expectS05(first);
    d().sessionStore = {};
    const app = await startApp("web", "/home");
    await expectS05(app);
    expect(kakaoButton(app)).toHaveLength(0);
  });

  it("AUTH-01 웹에서 로그아웃하면 localStorage의 세션이 지워지고 C-02", async () => {
    const app = await webLogin({ me: null });
    await expectC04(app);
    await pressButton(app, LOGOUT);
    await expectC02(app);
    expect(d().localStore[STORAGE_KEY]).toBeUndefined();
  });
});

// ===========================================================================
// 완료 조건 8: 웹 가입이 complete-signup으로 끝난다(학생 C-05)
// ===========================================================================

describe("#192 웹 가입 — AUTH-01 (완료 조건 8)", () => {
  it("AUTH-01 웹: C-04 학생 → C-05 닉네임 → 마치면 complete-signup 한 번(role student) → S-05", async () => {
    const app = await webLogin({ me: null });
    await expectC04(app);
    await pressText(app, C04.student);
    await pressButton(app, NEXT);
    await type(app, NICK, "웹학생");
    await pressButton(app, FINISH);
    await expectS05(app);
    const signups = d().invokes.filter((c) => c.name === "complete-signup");
    expect(signups).toHaveLength(1);
    expect(signups[0]?.body).toMatchObject({ role: "student", nickname: "웹학생" });
  });

  // QA 판정 때 더함(2026-12-28): 완료 조건 8의 트레이너(T-01) 쪽
  it("AUTH-01 웹: C-04 트레이너 → C-05 닉네임 → T-01 개인 → [신청하기]에 complete-signup 한 번(role trainer) → 가입 신청 받음", async () => {
    const app = await webLogin({ me: null });
    await expectC04(app);
    await pressText(app, C04.trainer);
    await pressButton(app, NEXT);
    await type(app, NICK, "웹트레이너");
    await pressButton(app, NEXT);
    await pressText(app, "개인");
    await pressButton(app, /^신청하기$/);
    await app.screen.findByText("가입 신청을 받았어요", {}, { timeout: 3000 });
    const signups = d().invokes.filter((c) => c.name === "complete-signup");
    expect(signups).toHaveLength(1);
    expect(signups[0]?.body).toMatchObject({
      role: "trainer",
      nickname: "웹트레이너",
      business_type: "individual",
    });
  });
});

// ===========================================================================
// 완료 조건 9: iOS·Android 개발용 빌드의 카카오 로그인·세션 저장은 지금과 같다(P1 A)
// ===========================================================================

describe.each(["ios", "android"] as const)(
  "#192 네이티브(%s) 회귀 없음 — NFR-01 (완료 조건 9)",
  (os) => {
    it(`NFR-01 ${os}: 카카오 로그인은 웹 인증 세션(openAuthSessionAsync)으로, 앱 주소로 돌아와 교환한다. 같은 창 이동은 없다`, async () => {
      d().tables = buildWorld({ me: { role: "student" } });
      const app = await startApp(os, "/");
      await expectC02(app);
      await press(app, kakaoButton(app)[0]);
      await expectS05(app);
      expect(d().authSessionCalls).toHaveLength(1);
      const redirect = d().authSessionCalls[0]?.redirect ?? "";
      expect(redirect).toMatch(/^(vocals|exps?):\/\//);
      expect(d().oauthCalls[0]?.options?.skipBrowserRedirect).toBe(true);
      expect(d().oauthCalls[0]?.options?.redirectTo).toBe(redirect);
      expect(d().navigations).toEqual([]);
      expect(d().exchanges).toEqual([AUTH_CODE]);
    });

    it(`NFR-01 ${os}: 세션은 기기 보안 저장소의 키로 암호화해 AsyncStorage에 둔다(평문 없음, localStorage 없음)`, async () => {
      d().tables = buildWorld({ me: { role: "student" } });
      const app = await startApp(os, "/");
      await press(app, kakaoButton(app)[0]);
      await expectS05(app);
      const stored = d().asyncStore[STORAGE_KEY];
      expect(stored).toBeTruthy();
      expect(stored).not.toContain(ACCESS_TOKEN);
      expect(Object.keys(d().secureStore).length).toBeGreaterThan(0);
      expect(d().secureCalls).toContain("setItemAsync");
      expect(Object.keys(d().localStore)).toEqual([]);
    });

    it(`NFR-01 ${os}: 앱을 다시 켜도 로그인이 유지된다`, async () => {
      d().tables = buildWorld({ me: { role: "student" } });
      const first = await startApp(os, "/");
      await press(first, kakaoButton(first)[0]);
      await expectS05(first);
      const app = await startApp(os, "/");
      await expectS05(app);
      expect(d().oauthCalls).toHaveLength(1);
    });

    it(`NFR-01 ${os}: C-02 첫 화면이 그대로 열린다`, async () => {
      const app = await startApp(os, "/");
      await expectC02(app);
      expect(d().navigations).toEqual([]);
    });
  },
);
