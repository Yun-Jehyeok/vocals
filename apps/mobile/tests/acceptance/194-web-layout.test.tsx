// #194 웹 앱 3 반응형 레이아웃 인수 테스트(QA) — 렌더 테스트: 웹 한 단 껍데기(최대 폭·가운데·바깥 바탕),
//   탭바·하단 고정 버튼·BottomSheet·토스트가 한 단 안, 안전 영역, 키보드·주소창 높이(visualViewport), 입력 글자 16 이상,
//   Tab 키로 갈 수 있는 버튼, iOS·Android 배치 그대로.
// 근거: 이슈 #194 범위·완료 조건 1~6·8·9, 팀장 결정 T1(docs/decisions.md 2026-12-28: 모바일 한 단 배치를 최대 폭 480~560,
//   값은 디자인이 docs/design.md에 정함, 가운데 정렬, 데스크톱 전용 배치 없음), docs/tech-stack.md 3.13, docs/screens.md "웹 앱",
//   docs/design.md 13장 safe area(하단 고정 영역에 안전 영역을 더한다), 2.2 body 16. PRD NFR-01, CHAT-05.
//   영상 폭(완료 조건 7, HW-09)은 194-web-video.test.tsx, HTML 틀·디자인 값 계약은 194-web-static.test.ts.
//
// 방법: #192 하네스(192-web-app.test.tsx: 63-postgrest-fake 대역, supabase-js 대역, Platform.OS 웹 모킹, 브라우저 전역 대역)를
//   그대로 복사해 쓰고 다음을 더했다.
//   - 창 크기: react-native Dimensions.set(window·screen)으로 375·390·430·768·1280 폭을 준다(useWindowDimensions도 따라간다).
//   - 아래쪽 안전 영역 34(홈 표시줄 있는 아이폰): react-native-safe-area-context의 SafeAreaProvider에 initialMetrics를 준다
//     (#116과 같은 방법. 웹 실제 동작은 CSS env(safe-area-inset-*)이고 #192의 viewport-fit=cover가 켠다).
//   - 브라우저 visualViewport·innerWidth·innerHeight·window resize 대역. 키보드는 visualViewport 높이만 줄이고(아이폰 사파리),
//     주소창은 visualViewport·innerHeight를 함께 바꾸고 window resize를 보낸다.
//   - 탐침 화면: 실제 app 폴더에 테스트 전용 경로(/qa194-sheet 등)를 더해(renderRouter overrides) 앱의 BottomSheet·토스트·
//     BottomActions·입력 부품·VideoPlayer를 실제 루트 레이아웃(app/_layout.tsx) 안에서 그린다. 데이터가 없어도 판정할 수 있다.
//   jest에는 레이아웃 계산이 없어 "보이는 폭"은 style(평탄화)로 판정한다. 실제 브라우저(아이폰 사파리·데스크톱 크롬)의
//   보이는 모양(완료 조건 3~6의 실기기, 8의 실제 포커스 테두리, 보낸 뒤 마지막 메시지)은 판정 때 따로 본다.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(문서에 없는 구체 사항). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// - 한 단 껍데기(웹만): 루트 레이아웃(app/_layout.tsx) 아래에서 모든 화면(Stack)을 감싸는 View 하나.
//   평탄화한 style에 숫자 maxWidth = M(480~560, docs/design.md 토큰 `web-max-width` 값. 194-web-static이 그 값을 요구한다),
//   width "100%"(또는 숫자 min(창 폭, M)), 가운데(자신 alignSelf "center" / 부모 alignItems "center" / 좌우 margin "auto").
//   껍데기 바깥(조상) 중 하나에 backgroundColor가 있다(투명 아님. design.md에 `web-backdrop`이 있으면 그 값).
//   화면에 보이는 글자는 모두 이 껍데기 안에 있다(창 폭 375~1280 모두).
// - 높이(웹만): 껍데기 또는 그 조상 하나의 숫자 height = window.visualViewport.height(없으면 window.innerHeight).
//   visualViewport resize(키보드)·window resize(주소창) 때 새 값으로 바뀐다. "100vh"(동적이 아닌 vh)는 쓰지 않는다.
// - 하단 탭바·BottomActions(하단 고정 버튼)·토스트는 껍데기 안(사이에 Modal 없음)이다.
//   BottomSheet는 Modal(웹에서는 body로 나간다)이라 시트 판(제목을 감싸는 View 중 하나)에 같은 maxWidth M과 가운데를 둔다.
//   뒤 sheet-scrim은 창 전체여도 된다.
// - 탭바·BottomActions·BottomSheet의 아래 여백에 안전 영역(insets.bottom)을 그대로 더한다(웹에서도).
// - 웹 입력칸(TextInput)은 평탄화한 style의 숫자 fontSize가 16 이상이다(아이폰 사파리 확대 방지).
// - C-02 로그인 버튼·탭바 탭: onPress가 있고, role button/tab, focusable false·tabIndex -1·disabled가 아니다
//   (react-native-web이 Tab 키 포커스와 Enter를 준다).
// - iOS·Android: 껍데기를 그리지 않는다(maxWidth 480~560인 View 없음), visualViewport 높이를 쓰지 않는다. 배치 그대로.
import * as fs from "node:fs";
import * as path from "node:path";
import * as routerTesting from "expo-router/testing-library";
import type * as ReactModule from "react";
import type * as ReactNativeModule from "react-native";
import type * as SafeAreaNs from "react-native-safe-area-context";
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

const ME = "0f92a0a0-0000-4000-8000-0000000qa194";
const TEST_SUPABASE_URL = "https://qa194testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa194_test_key";
const WEB_ORIGIN = "https://vocals-web.qa194.example";
const AUTH_CODE = "qa194-auth-code";
const KAKAO_AUTHORIZE_URL = `${TEST_SUPABASE_URL}/auth/v1/authorize?provider=kakao&code_challenge=qa194`;
const ACCESS_TOKEN = "qa194-access-token-SHOULD-NOT-LEAK";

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
        link_slug: "qa194me00001",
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
const DOUBLES_KEY = "__qa194_doubles__";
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
          refresh_token: "qa194-refresh-token",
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
                  id: "qa194",
                  callback: cb,
                  unsubscribe: () => void mockDoubles().listeners.delete(cb),
                },
              },
            };
          },
          signInWithOAuth: async (args: OAuthArgs) => {
            mockDoubles().oauthCalls.push(args);
            if (pkce) await storage.setItem(`${storageKey}-code-verifier`, "qa194-verifier");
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
          error: { message: "QA 대역: #194는 rpc를 쓰지 않는다", code: "PGRST202" },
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

// #194 창 크기·보이는 영역 대역 ------------------------------------------------
type Listener = (event?: unknown) => void;
/** 창(Dimensions window·innerWidth/innerHeight)과 보이는 영역(visualViewport) 높이 */
const view = { width: 390, height: 844, vvHeight: 844 };
const vvListeners = new Map<string, Set<Listener>>();
const winListeners = new Map<string, Set<Listener>>();
function resetView(width = 390, height = 844) {
  view.width = width;
  view.height = height;
  view.vvHeight = height;
  vvListeners.clear();
  winListeners.clear();
}
/** react-native Dimensions(useWindowDimensions가 따라간다)를 지금 창 크기로 */
function applyWindow() {
  const rn = sharedLibs.get("react-native") as ReactNative;
  const win = { width: view.width, height: view.height, scale: 2, fontScale: 1 };
  (rn.Dimensions as unknown as { set: (d: unknown) => void }).set({ window: win, screen: win });
}
function fire(map: Map<string, Set<Listener>>, type: string) {
  for (const fn of [...(map.get(type) ?? [])]) fn({ type });
}
/** 아이폰 사파리 키보드: 창(innerHeight)은 그대로, 보이는 영역만 줄거나 돌아온다 */
async function keyboard(app: App, visibleHeight: number) {
  await app.lib.act(async () => {
    view.vvHeight = visibleHeight;
    fire(vvListeners, "resize");
    fire(vvListeners, "scroll");
  });
  await flush(app);
}
/** 아이폰 사파리 주소창이 보이거나 숨음: 창·보이는 영역 높이가 함께 바뀌고 window resize가 온다 */
async function addressBar(app: App, height: number) {
  await app.lib.act(async () => {
    view.height = height;
    view.vvHeight = height;
    const g = globalThis as unknown as Record<string, unknown>;
    g.innerHeight = height;
    applyWindow();
    fire(vvListeners, "resize");
    fire(winListeners, "resize");
  });
  await flush(app);
}

const WEB_GLOBALS = [
  "location",
  "history",
  "localStorage",
  "sessionStorage",
  "document",
  "open",
  "visualViewport",
  "innerWidth",
  "innerHeight",
  "addEventListener",
  "removeEventListener",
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
    body: { style: {} },
  };
  g.open = (...args: unknown[]) => {
    mockDoubles().windowOpens.push(args);
    return null;
  };
  // #194: 창 크기·보이는 영역(visualViewport). 키보드는 visualViewport 높이만, 주소창은 innerHeight도 바꾼다
  const listeners = (map: Map<string, Set<Listener>>, type: string) => {
    if (!map.has(type)) map.set(type, new Set());
    return map.get(type) as Set<Listener>;
  };
  g.innerWidth = view.width;
  g.innerHeight = view.height;
  g.visualViewport = {
    get width() {
      return view.width;
    },
    get height() {
      return view.vvHeight;
    },
    offsetTop: 0,
    offsetLeft: 0,
    pageTop: 0,
    pageLeft: 0,
    scale: 1,
    addEventListener: (type: string, fn: Listener) => listeners(vvListeners, type).add(fn),
    removeEventListener: (type: string, fn: Listener) => listeners(vvListeners, type).delete(fn),
  };
  g.addEventListener = (type: string, fn: Listener) => listeners(winListeners, type).add(fn);
  g.removeEventListener = (type: string, fn: Listener) => listeners(winListeners, type).delete(fn);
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
// #194: 아래쪽 안전 영역 34(홈 표시줄 있는 아이폰)를 켠다(#116과 같은 방법)
type SafeAreaModule = typeof SafeAreaNs;
const INSETS = { top: 47, right: 0, bottom: 34, left: 0 } as const;
{
  const real = sharedLibs.get("react-native-safe-area-context") as SafeAreaModule;
  const react = sharedLibs.get("react") as typeof ReactModule;
  const metrics = () => ({
    frame: { x: 0, y: 0, width: view.width, height: view.height },
    insets: INSETS,
  });
  sharedLibs.set("react-native-safe-area-context", {
    ...real,
    get initialWindowMetrics() {
      return metrics();
    },
    SafeAreaProvider: (props: Parameters<SafeAreaModule["SafeAreaProvider"]>[0]) =>
      react.createElement(real.SafeAreaProvider, { ...props, initialMetrics: metrics() }),
  });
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

/**
 * 실제 app 폴더의 경로들(+html 제외: renderRouter의 메모리 경로는 '+'로 시작하는 파일을 받지 않는다) + 탐침 경로.
 * 앱 파일은 jest.resetModules 뒤에 읽어 앱과 같은 모듈 인스턴스를 쓴다.
 */
function appWith(overrides: Record<string, () => ReactModule.ReactElement | null>) {
  const root = path.resolve(__dirname, "../../app");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.tsx?$/.test(e.name) && !e.name.startsWith("+")) files.push(full);
    }
  };
  walk(root);
  const context: Record<string, unknown> = {};
  for (const file of files) {
    const key = path
      .relative(root, file)
      .replace(/\.tsx?$/, "")
      .split(path.sep)
      .join("/");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    context[key] = require(file) as unknown;
  }
  return { ...context, ...overrides } as Parameters<typeof routerTesting.renderRouter>[0];
}

/** os로 앱을 켠다. 웹이면 path를 브라우저 주소로 연다 */
async function startApp(
  os: "ios" | "android" | "web",
  path = "/",
  overrides?: Record<string, () => ReactModule.ReactElement | null>,
) {
  await stopApp();
  jest.resetModules();
  for (const [name, mod] of sharedLibs) jest.doMock(name, () => mod);
  d().platform = os;
  setPlatform(os);
  applyWindow();
  if (os === "web") installWeb(path);
  else uninstallWeb();
  const router = await routerTesting.renderRouter(overrides ? appWith(overrides) : "./app", {
    initialUrl: path,
  });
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
const pathname = (app: App) => app.router.getPathname();

// ---------------------------------------------------------------------------
// #194 판정 도우미
// ---------------------------------------------------------------------------

type Style = Record<string, unknown>;
type Os = "ios" | "android" | "web";

const KAKAO_LABEL = "카카오로 시작하기";
const S05_LEAD = "아직 수강 중인 트레이너가 없어요.";
const STUDENT_TABS = ["홈", "찾기", "레슨", "채팅", "내 정보"] as const;
const TRAINER_TABS = ["홈", "학생", "일정", "채팅", "내 정보"] as const;
const WIDE = [768, 1280] as const;
const NARROW = [375, 390, 430] as const;
/** T1: 최대 폭은 480~560 사이에서 디자인이 정한다 */
const MAX_MIN = 480;
const MAX_MAX = 560;
const SPACE3 = 12;
const SPACE4 = 16;

function styleOf(app: App, n: Node): Style {
  const st = n.props.style;
  const resolved =
    typeof st === "function"
      ? (st as (s: unknown) => unknown)({ pressed: false, hovered: false, focused: false })
      : st;
  return (app.rn.StyleSheet.flatten(resolved as never) ?? {}) as Style;
}
function ancestors(n: Node): Node[] {
  const out: Node[] = [];
  for (let p = n.parent; p; p = p.parent) out.push(p);
  return out;
}
function typeName(n: Node): string {
  const t = n.type as { displayName?: string; name?: string } | string;
  return typeof t === "string" ? t : (t?.displayName ?? t?.name ?? "");
}
const isModal = (n: Node) => /Modal/.test(typeName(n));
const inModal = (n: Node) => [n, ...ancestors(n)].some(isModal);
const isUnder = (n: Node, top: Node) => n === top || ancestors(n).includes(top);

/** docs/design.md 표에서 `name` 줄의 값(없으면 null) */
function designValue(name: string): string | null {
  const file = path.resolve(__dirname, "../../../../docs/design.md");
  const text = fs.readFileSync(file, "utf8");
  const m = new RegExp("\\|\\s*`" + name + "`\\s*\\|\\s*`?([^`|]+?)`?\\s*\\|").exec(text);
  return m?.[1]?.trim() ?? null;
}
/** design.md `web-max-width`(디자인이 정한 최대 폭). 아직 없으면 null — 그동안은 480~560 범위로 본다 */
function designMaxWidth(): number | null {
  const v = designValue("web-max-width");
  const n = v === null ? NaN : Number(v.replace(/px$/, ""));
  return Number.isFinite(n) ? n : null;
}
/** design.md `web-backdrop`(넓은 화면 바깥 바탕). 토큰 이름이면 theme 색으로 바꾼다. 없으면 null */
function designBackdrop(app: App): string | null {
  const v = designValue("web-backdrop");
  if (!v) return null;
  if (v.startsWith("#") || v.startsWith("rgb")) return v;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { colors } = require("../../src/theme") as { colors: Record<string, string> };
  const key = v.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());
  void app;
  return colors[key] ?? v;
}

const isMaxColumn = (app: App, n: Node) => {
  const mw = styleOf(app, n).maxWidth;
  return typeof mw === "number" && mw >= MAX_MIN && mw <= MAX_MAX;
};
/** 한 단 껍데기 후보(Modal 밖, maxWidth 480~560) 중 가장 바깥 것들 */
function columnNodes(app: App): Node[] {
  const all = allNodes(app).filter((n) => !inModal(n) && isMaxColumn(app, n));
  return all.filter((n) => !ancestors(n).some((a) => all.includes(a)));
}
function centered(app: App, n: Node): boolean {
  const s = styleOf(app, n);
  if (s.alignSelf === "center") return true;
  const auto = (v: unknown) => v === "auto";
  if (
    (auto(s.marginLeft) || auto(s.marginHorizontal) || auto(s.margin)) &&
    (auto(s.marginRight) || auto(s.marginHorizontal) || auto(s.margin))
  )
    return true;
  // 부모(스타일이 있는 가장 가까운 조상)가 가운데로 놓는다
  for (const a of ancestors(n)) {
    const ps = styleOf(app, a);
    if (Object.keys(ps).length === 0) continue;
    return ps.alignItems === "center";
  }
  return false;
}
function ownText(n: Node): string {
  return n.children
    .filter((c): c is string => typeof c === "string")
    .join("")
    .trim();
}
function textNodes(app: App): Node[] {
  return allNodes(app).filter((n) => ownText(n).length > 0);
}

/** 완료 조건 1·2: 웹 한 단 껍데기 판정. 껍데기와 최대 폭 M을 돌려준다 */
function expectColumn(app: App, windowWidth: number): { column: Node; max: number } {
  const cols = columnNodes(app);
  expect(cols.length).toBe(1);
  const column = cols[0] as Node;
  const s = styleOf(app, column);
  const max = s.maxWidth as number;
  const fromDesign = designMaxWidth();
  if (fromDesign !== null) expect(max).toBe(fromDesign);
  expect(max).toBeGreaterThanOrEqual(MAX_MIN);
  expect(max).toBeLessThanOrEqual(MAX_MAX);
  // 폭: 창이 좁으면 창을 꽉 채우고(완료 조건 1), 넓으면 M(완료 조건 2)
  expect(s.width === "100%" || s.width === Math.min(windowWidth, max)).toBe(true);
  expect(centered(app, column)).toBe(true);
  // 바깥 바탕색
  const outer = ancestors(column).find((a) => styleOf(app, a).backgroundColor !== undefined);
  const bg = outer ? styleOf(app, outer).backgroundColor : undefined;
  expect(typeof bg).toBe("string");
  expect(String(bg)).not.toMatch(/^(transparent|rgba\(.*,\s*0\))$/);
  const backdrop = designBackdrop(app);
  if (backdrop !== null) expect(String(bg).toLowerCase()).toBe(backdrop.toLowerCase());
  // 보이는 글자는 모두 한 단 안(Modal 밖)
  const outside = textNodes(app)
    .filter((n) => !inModal(n) && !isUnder(n, column))
    .map(ownText);
  expect(outside).toEqual([]);
  return { column, max };
}

/** 완료 조건 1: 가로 스크롤 없음 — 가로 ScrollView 밖에서 창보다 넓은 숫자 width·minWidth가 없다 */
function expectNoOverflow(app: App, windowWidth: number) {
  const wide = allNodes(app)
    .filter((n) => !inModal(n))
    .filter((n) => ![n, ...ancestors(n)].some((a) => a.props.horizontal === true))
    .map((n) => ({ n, s: styleOf(app, n) }))
    .filter(
      ({ s }) =>
        (typeof s.width === "number" && s.width > windowWidth) ||
        (typeof s.minWidth === "number" && s.minWidth > windowWidth),
    )
    .map(({ n, s }) => `${typeName(n)} width=${String(s.width)} minWidth=${String(s.minWidth)}`);
  expect(wide).toEqual([]);
}

function tablist(app: App): Node {
  const lists = allNodes(app).filter(
    (n) => !inModal(n) && (n.props.accessibilityRole === "tablist" || n.props.role === "tablist"),
  );
  expect(lists.length).toBeGreaterThan(0);
  return lists[lists.length - 1] as Node;
}
const tabs = (app: App) => app.screen.queryAllByRole("tab") as unknown as Node[];
async function pressTab(app: App, label: string) {
  await app.lib.waitFor(
    () => expect(app.screen.queryAllByRole("tab", { name: label }).length).toBeGreaterThan(0),
    { timeout: 3000 },
  );
  await press(app, app.screen.queryAllByRole("tab", { name: label })[0]);
  await app.lib.waitFor(
    () => {
      const t = app.screen.queryAllByRole("tab", { name: label })[0] as unknown as Node;
      expect((t.props.accessibilityState as { selected?: boolean })?.selected).toBe(true);
    },
    { timeout: 3000 },
  );
}

/** 웹 높이 계약: 껍데기 또는 조상 하나의 숫자 height가 보이는 영역 높이와 같다 */
function viewportSized(app: App, inside: Node): Node | undefined {
  return [inside, ...ancestors(inside)].find(
    (a) => !isModal(a) && styleOf(app, a).height === view.vvHeight,
  );
}
function expectFollowsViewport(app: App, inside: Node) {
  const sized = viewportSized(app, inside);
  expect(sized ? styleOf(app, sized).height : "없음").toBe(view.vvHeight);
}
/** "100vh" 같은 동적이 아닌 vh 높이가 없다(주소창이 있으면 실제 보이는 높이보다 크다) */
function expectNoStaticVh(app: App) {
  const bad = allNodes(app)
    .map((n) => styleOf(app, n))
    .flatMap((s) => [s.height, s.minHeight, s.maxHeight])
    .filter((v) => typeof v === "string" && /(^|[^dsl])vh$/.test(v.trim()));
  expect(bad).toEqual([]);
}

/** 판정 때 쓰는 로그인: 웹은 #192 흐름(같은 창 카카오 → /auth/callback), 네이티브는 웹 인증 세션 */
async function login(os: Os, role: "student" | "trainer"): Promise<App> {
  d().tables = buildWorld({ me: { role }, approval: "approved" });
  let app: App;
  if (os === "web") {
    const first = await startApp("web", "/");
    await first.lib.waitFor(
      () =>
        expect(first.screen.queryAllByRole("button", { name: KAKAO_LABEL }).length).toBeGreaterThan(
          0,
        ),
      { timeout: 3000 },
    );
    await press(first, first.screen.queryAllByRole("button", { name: KAKAO_LABEL })[0]);
    app = await startApp("web", `/auth/callback?code=${AUTH_CODE}`);
  } else {
    app = await startApp(os, "/");
    await app.lib.waitFor(
      () =>
        expect(app.screen.queryAllByRole("button", { name: KAKAO_LABEL }).length).toBeGreaterThan(
          0,
        ),
      { timeout: 3000 },
    );
    await press(app, app.screen.queryAllByRole("button", { name: KAKAO_LABEL })[0]);
  }
  if (role === "student") await app.screen.findByText(S05_LEAD, {}, { timeout: 3000 });
  else await app.lib.waitFor(() => expect(pathname(app)).toBe("/trainer-home"), { timeout: 3000 });
  await app.lib.waitFor(() => expect(tabs(app).length).toBe(5), { timeout: 3000 });
  return app;
}

// ---------------------------------------------------------------------------
// 탐침 화면(테스트 전용 경로). 앱 부품은 화면을 그릴 때 읽는다(앱과 같은 모듈 인스턴스)
// ---------------------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-require-imports */
const R = () => sharedLibs.get("react") as typeof ReactModule;
const h = (type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]) =>
  R().createElement(type as never, props as never, ...(children as never[]));
const RN = () => sharedLibs.get("react-native") as ReactNative;
const noop = () => undefined;

const SHEET_TITLE = "QA194 시트";
const TOAST_TEXT = "QA194 토스트";
const ACTION_LABEL = "QA194 확인";

function SheetProbe() {
  const { BottomSheet } = require("../../src/components/BottomSheet") as {
    BottomSheet: unknown;
  };
  return h(
    RN().View,
    { style: { flex: 1 } },
    h(RN().Text, null, "QA194 시트 뒤 화면"),
    h(
      BottomSheet,
      { visible: true, title: SHEET_TITLE, onClose: noop },
      h(RN().Text, null, "QA194 시트 내용"),
    ),
  );
}
function ToastProbe() {
  const { useToast } = require("../../src/components/Toast") as {
    useToast: () => { showToast: (t: string) => void };
  };
  const { showToast } = useToast();
  R().useEffect(() => showToast(TOAST_TEXT), [showToast]);
  return h(RN().View, { style: { flex: 1 } }, h(RN().Text, null, "QA194 토스트 화면"));
}
function ActionsProbe() {
  const { BottomActions } = require("../../src/components/Form") as { BottomActions: unknown };
  const { Button } = require("../../src/components/Button") as { Button: unknown };
  return h(
    RN().View,
    { style: { flex: 1 } },
    h(RN().ScrollView, { style: { flex: 1 } }, h(RN().Text, null, "QA194 하단 버튼 화면")),
    h(BottomActions, null, h(Button, { label: ACTION_LABEL, onPress: noop })),
  );
}
function ChatProbe() {
  const { ChatComposer } = require("../../src/components/Chat") as { ChatComposer: unknown };
  return h(
    RN().View,
    { style: { flex: 1 } },
    h(RN().ScrollView, { style: { flex: 1 } }, h(RN().Text, null, "QA194 마지막 메시지")),
    h(ChatComposer, {
      value: "",
      onChangeText: noop,
      canSend: false,
      sending: false,
      error: null,
      onSend: noop,
    }),
  );
}
function InputsProbe() {
  const { TextField } = require("../../src/components/Form") as { TextField: unknown };
  const { ChatComposer, ReportForm } = require("../../src/components/Chat") as {
    ChatComposer: unknown;
    ReportForm: unknown;
  };
  const { FeedbackComposer } = require("../../src/components/Feedback") as {
    FeedbackComposer: unknown;
  };
  return h(
    RN().ScrollView,
    null,
    h(TextField, { label: "QA194 한 줄", value: "", onChangeText: noop }),
    h(TextField, { label: "QA194 여러 줄", value: "", onChangeText: noop, multiline: true }),
    h(TextField, { label: "QA194 가림", value: "", onChangeText: noop, secureTextEntry: true }),
    h(TextField, {
      label: "QA194 단위",
      value: "",
      onChangeText: noop,
      unit: "원",
      keyboardType: "number-pad",
    }),
    h(ReportForm, {
      reason: "기타",
      other: "",
      sending: false,
      failed: false,
      onReason: noop,
      onOther: noop,
      onSubmit: noop,
    }),
    h(FeedbackComposer, {
      value: "",
      onChangeText: noop,
      time: { kind: "none" },
      onRemoveTime: noop,
      canSend: false,
      sending: false,
      failed: false,
      onSend: noop,
    }),
    h(ChatComposer, {
      value: "",
      onChangeText: noop,
      canSend: false,
      sending: false,
      error: null,
      onSend: noop,
    }),
  );
}
function PlayerProbe() {
  const { VideoPlayer } = require("../../src/components/Video") as { VideoPlayer: unknown };
  return h(
    RN().ScrollView,
    null,
    h(VideoPlayer, { videoId: "qa194-video" }),
    h(RN().Text, null, "QA194 영상 아래"),
  );
}
/* eslint-enable @typescript-eslint/no-require-imports */

const PROBES = {
  "qa194-sheet": SheetProbe,
  "qa194-toast": ToastProbe,
  "qa194-actions": ActionsProbe,
  "qa194-chat": ChatProbe,
  "qa194-inputs": InputsProbe,
  "qa194-player": PlayerProbe,
} as unknown as Record<string, () => ReactModule.ReactElement | null>;

async function probe(os: Os, name: keyof typeof PROBES & string, marker: string) {
  const app = await startApp(os, `/${name}`, PROBES);
  await app.screen.findByText(marker, {}, { timeout: 3000 });
  await flush(app);
  return app;
}
function nodeOfText(app: App, text: string): Node {
  const found = allNodes(app).filter((n) => ownText(n) === text);
  expect(found.length).toBeGreaterThan(0);
  return found[0] as Node;
}
function textInputs(app: App): Node[] {
  return allNodes(app).filter((n) => n.type === "TextInput");
}
/** 시트 판: 시트 제목을 감싸고 maxWidth를 가진 가장 가까운 조상(Modal 안) */
function sheetPanel(app: App): Node | undefined {
  const title = nodeOfText(app, SHEET_TITLE);
  return ancestors(title).find((a) => typeof styleOf(app, a).maxWidth === "number");
}
const paddingBottomOf = (app: App, n: Node) => {
  const s = styleOf(app, n);
  return Number(s.paddingBottom ?? s.paddingVertical ?? s.padding ?? 0);
};

beforeEach(() => {
  (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
  process.env.EXPO_PUBLIC_SUPABASE_URL = TEST_SUPABASE_URL;
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = TEST_PUBLISHABLE_KEY;
  resetView(390, 844);
});
afterEach(async () => {
  await stopApp();
  uninstallWeb();
  restorePlatform();
  resetView(390, 844);
  applyWindow();
  jest.useRealTimers();
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  jest.restoreAllMocks();
});

// 앱 전체를 띄워 로그인·탭 다섯 개를 도는 테스트라 전체 실행(병렬) 중에는 기본 5초를 넘는다(다른 앱 인수 테스트와 같게).
jest.setTimeout(60_000);

// ===========================================================================
// 완료 조건 1: 창 폭 375·390·430 — 모든 탭 화면이 가로 스크롤 없이, 390 아트보드와 같은 배치
// ===========================================================================

describe("#194 좁은 폭(모바일 브라우저) — NFR-01 (완료 조건 1)", () => {
  describe.each(NARROW)("창 폭 %d", (width) => {
    it.each([
      ["student", STUDENT_TABS],
      ["trainer", TRAINER_TABS],
    ] as const)(
      `NFR-01 웹 %s 탭 화면 다섯 개: 한 단이 창을 꽉 채우고(width 100%%·maxWidth M), 창보다 넓은 요소가 없다`,
      async (role, labels) => {
        resetView(width, 844);
        const app = await login("web", role);
        for (const label of labels) {
          await pressTab(app, label);
          expectColumn(app, width);
          expectNoOverflow(app, width);
        }
      },
    );
  });

  it.each([
    ["student", "S-05"],
    ["trainer", "T-06"],
  ] as const)(
    "NFR-01 창 폭 390: 웹 %s 첫 탭 화면(%s)의 글자·탭 순서가 iOS 390과 같다(한 단 껍데기만 더한다)",
    async (role, _screen) => {
      resetView(390, 844);
      const ios = await login("ios", role);
      const iosText = allText(ios);
      const iosTabs = tabs(ios).map((t) => String(t.props.accessibilityLabel));
      const web = await login("web", role);
      expect(tabs(web).map((t) => String(t.props.accessibilityLabel))).toEqual(iosTabs);
      expect(allText(web)).toBe(iosText);
    },
  );
});

// ===========================================================================
// 완료 조건 2: 창 폭 768·1280 — 내용·탭바·하단 고정 버튼이 최대 폭 안 가운데, 바깥은 바탕색
// ===========================================================================

describe("#194 넓은 폭(태블릿·데스크톱 브라우저) — NFR-01 (완료 조건 2, T1)", () => {
  describe.each(WIDE)("창 폭 %d", (width) => {
    it.each([
      ["student", STUDENT_TABS],
      ["trainer", TRAINER_TABS],
    ] as const)(
      "NFR-01 웹 %s 탭 화면 다섯 개: 한 단(maxWidth M 480~560)이 가운데, 바깥 바탕색, 글자·탭바가 모두 한 단 안",
      async (role, labels) => {
        resetView(width, 900);
        const app = await login("web", role);
        for (const label of labels) {
          await pressTab(app, label);
          const { column } = expectColumn(app, width);
          const bar = tablist(app);
          expect(isUnder(bar, column)).toBe(true);
          for (const t of tabs(app)) expect(isUnder(t, column)).toBe(true);
        }
      },
    );

    it("NFR-01 웹 하단 고정 버튼(BottomActions)이 한 단 안", async () => {
      resetView(width, 900);
      const app = await probe("web", "qa194-actions", "QA194 하단 버튼 화면");
      const { column } = expectColumn(app, width);
      const button = app.screen.getByRole("button", { name: ACTION_LABEL }) as unknown as Node;
      expect(isUnder(button, column)).toBe(true);
    });

    it("NFR-01 웹 토스트가 한 단 안(창 전체 폭으로 늘어나지 않는다)", async () => {
      resetView(width, 900);
      const app = await probe("web", "qa194-toast", "QA194 토스트 화면");
      await app.screen.findByText(TOAST_TEXT, {}, { timeout: 3000 });
      const { column } = expectColumn(app, width);
      expect(isUnder(nodeOfText(app, TOAST_TEXT), column)).toBe(true);
    });

    it("NFR-01 웹 BottomSheet 판이 최대 폭 M이고 가운데(Modal이라 판에 직접 둔다)", async () => {
      resetView(width, 900);
      const app = await probe("web", "qa194-sheet", SHEET_TITLE);
      const { max } = expectColumn(app, width);
      const panel = sheetPanel(app);
      expect(panel).toBeDefined();
      const s = styleOf(app, panel as Node);
      expect(s.maxWidth).toBe(max);
      expect(s.width === "100%" || s.width === Math.min(width, max)).toBe(true);
      expect(centered(app, panel as Node)).toBe(true);
      expect(isUnder(nodeOfText(app, "QA194 시트 내용"), panel as Node)).toBe(true);
    });

    it("HW-09 웹 영상 플레이어(S-16·T-18 VideoPlayer)는 한 단 안이고 M보다 넓은 숫자 폭이 없다", async () => {
      resetView(width, 900);
      const app = await probe("web", "qa194-player", "QA194 영상 아래");
      const { column, max } = expectColumn(app, width);
      const player = allNodes(app).find((n) => styleOf(app, n).aspectRatio !== undefined);
      expect(player).toBeDefined();
      expect(isUnder(player as Node, column)).toBe(true);
      const tooWide = [player as Node, ...ancestors(player as Node)]
        .map((n) => styleOf(app, n).width)
        .filter((w) => typeof w === "number" && w > max);
      expect(tooWide).toEqual([]);
    });
  });
});

// ===========================================================================
// 완료 조건 3: 홈 표시줄 있는 아이폰 — 탭바·하단 고정 버튼이 가리지 않는다(안전 영역)
// ===========================================================================

describe("#194 아이폰 사파리 안전 영역 — NFR-01 (완료 조건 3)", () => {
  it.each(["student", "trainer"] as const)(
    "NFR-01 웹 %s 탭바 아래 여백 ≥ insets.bottom(34)이고 탭바가 한 단 안",
    async (role) => {
      resetView(390, 844);
      const app = await login("web", role);
      const bar = tablist(app);
      expect(paddingBottomOf(app, bar)).toBeGreaterThanOrEqual(INSETS.bottom);
      const { column } = expectColumn(app, 390);
      expect(isUnder(bar, column)).toBe(true);
    },
  );

  it("NFR-01 웹 하단 고정 버튼(BottomActions) 아래 여백 = space3 + insets.bottom", async () => {
    const app = await probe("web", "qa194-actions", "QA194 하단 버튼 화면");
    const button = app.screen.getByRole("button", { name: ACTION_LABEL }) as unknown as Node;
    const bar = ancestors(button).find((a) => paddingBottomOf(app, a) > 0);
    expect(bar ? paddingBottomOf(app, bar) : 0).toBe(SPACE3 + INSETS.bottom);
  });

  it("NFR-01 웹 BottomSheet 아래 여백 = insets.bottom + space4", async () => {
    const app = await probe("web", "qa194-sheet", SHEET_TITLE);
    const title = nodeOfText(app, SHEET_TITLE);
    const sheet = ancestors(title).find((a) => paddingBottomOf(app, a) > 0);
    expect(sheet ? paddingBottomOf(app, sheet) : 0).toBe(INSETS.bottom + SPACE4);
  });

  it("CHAT-05 웹 채팅 입력(ChatComposer) 아래 여백 = space3 + insets.bottom(#105 그대로)", async () => {
    const app = await probe("web", "qa194-chat", "QA194 마지막 메시지");
    const input = textInputs(app)[0] as Node;
    const box = ancestors(input).find((a) => paddingBottomOf(app, a) > 0);
    expect(box ? paddingBottomOf(app, box) : 0).toBe(SPACE3 + INSETS.bottom);
  });
});

// ===========================================================================
// 완료 조건 4·5: 키보드·주소창 — 높이가 보이는 영역(visualViewport)을 따라간다
// ===========================================================================

describe("#194 아이폰 사파리 키보드 — CHAT-05 (완료 조건 4)", () => {
  it("CHAT-05 웹 채팅 입력 화면: 처음 높이 = 보이는 영역 844, 동적이 아닌 vh 높이가 없다", async () => {
    resetView(390, 844);
    const app = await probe("web", "qa194-chat", "QA194 마지막 메시지");
    const input = textInputs(app)[0] as Node;
    expectFollowsViewport(app, input);
    expectNoStaticVh(app);
  });

  it("CHAT-05 웹 키보드가 뜨면(보이는 영역 844 → 508) 입력을 감싼 높이가 508로 줄어 입력이 키보드 위에 있다", async () => {
    resetView(390, 844);
    const app = await probe("web", "qa194-chat", "QA194 마지막 메시지");
    await keyboard(app, 508);
    const input = textInputs(app)[0] as Node;
    expectFollowsViewport(app, input);
    expect(viewportSized(app, input)).toBeDefined();
    // 마지막 메시지(목록)도 같은 높이 안
    expect(isUnder(nodeOfText(app, "QA194 마지막 메시지"), viewportSized(app, input) as Node)).toBe(
      true,
    );
  });

  it("CHAT-05 웹 키보드가 내려가면(508 → 844) 높이가 844로 돌아온다", async () => {
    resetView(390, 844);
    const app = await probe("web", "qa194-chat", "QA194 마지막 메시지");
    await keyboard(app, 508);
    await keyboard(app, 844);
    expectFollowsViewport(app, textInputs(app)[0] as Node);
  });

  it("HW-10 웹 T-18 피드백 입력(FeedbackComposer)도 같은 높이 안이다(키보드 508)", async () => {
    resetView(390, 844);
    const app = await probe("web", "qa194-inputs", "QA194 한 줄");
    await keyboard(app, 508);
    const feedback = textInputs(app).find((n) => n.props.accessibilityLabel === "피드백 코멘트");
    expect(feedback).toBeDefined();
    expectFollowsViewport(app, feedback as Node);
  });
});

describe("#194 아이폰 사파리 주소창 — NFR-01 (완료 조건 5)", () => {
  it.each(["student", "trainer"] as const)(
    "NFR-01 웹 %s 탭 화면: 주소창이 보이면(664) 탭바를 감싼 높이 664, 숨으면(745) 745 — 탭바가 잘리지 않는다",
    async (role) => {
      resetView(390, 664);
      const app = await login("web", role);
      expectFollowsViewport(app, tablist(app));
      await addressBar(app, 745);
      expectFollowsViewport(app, tablist(app));
      await addressBar(app, 664);
      expectFollowsViewport(app, tablist(app));
      expectNoStaticVh(app);
    },
  );
});

// ===========================================================================
// 완료 조건 6: 어떤 입력창을 눌러도 확대되지 않는다(입력 글자 16 이상)
// ===========================================================================

describe("#194 아이폰 사파리 입력 확대 없음 — NFR-01 (완료 조건 6)", () => {
  it("NFR-01 웹 입력 부품(TextField 한 줄·여러 줄·가림·단위, 신고 기타, 피드백, 채팅): 모든 TextInput fontSize ≥ 16", async () => {
    const app = await probe("web", "qa194-inputs", "QA194 한 줄");
    const inputs = textInputs(app);
    expect(inputs.length).toBeGreaterThanOrEqual(7);
    const small = inputs
      .map((n) => ({
        label: String(n.props.accessibilityLabel ?? n.props.placeholder ?? ""),
        size: styleOf(app, n).fontSize,
      }))
      .filter((x) => !(typeof x.size === "number" && x.size >= 16));
    expect(small).toEqual([]);
  });

  it("NFR-01 웹 S-05 트레이너 링크 입력: fontSize ≥ 16", async () => {
    const app = await login("web", "student");
    const inputs = textInputs(app);
    expect(inputs.length).toBeGreaterThan(0);
    for (const n of inputs) expect(Number(styleOf(app, n).fontSize)).toBeGreaterThanOrEqual(16);
  });
});

// ===========================================================================
// 완료 조건 8: 데스크톱 크롬 Tab 키로 C-02 로그인 버튼·탭바 탭에 가고 Enter로 누른다
// ===========================================================================

function expectKeyboardReachable(n: Node) {
  // 누를 수 있는 요소(Pressable)까지 올라가 본다
  const pressable = [n, ...ancestors(n)].find((a) =>
    ["onPress", "onClick", "onResponderRelease"].some((k) => typeof a.props[k] === "function"),
  );
  expect(pressable).toBeDefined();
  const p = (pressable as Node).props;
  expect(p.focusable).not.toBe(false);
  expect(p.accessible).not.toBe(false);
  expect(p.tabIndex).not.toBe(-1);
  expect(p.disabled === true || p["aria-disabled"] === true).toBe(false);
}

describe("#194 키보드 조작(Tab·Enter) — NFR-01 (완료 조건 8)", () => {
  it("NFR-01 웹 창 폭 1280 C-02: [카카오로 시작하기]가 role button이고 Tab으로 갈 수 있다. 한 단 안이다", async () => {
    resetView(1280, 900);
    const app = await startApp("web", "/");
    await app.lib.waitFor(
      () =>
        expect(app.screen.queryAllByRole("button", { name: KAKAO_LABEL }).length).toBeGreaterThan(
          0,
        ),
      { timeout: 3000 },
    );
    const kakao = app.screen.queryAllByRole("button", { name: KAKAO_LABEL })[0] as unknown as Node;
    expectKeyboardReachable(kakao);
    const { column } = expectColumn(app, 1280);
    expect(isUnder(kakao, column)).toBe(true);
  });

  it.each(["student", "trainer"] as const)(
    "NFR-01 웹 창 폭 1280 %s 탭바: 탭 다섯 개가 role tab이고 Tab으로 갈 수 있으며 누르면 그 탭이 선택된다",
    async (role) => {
      resetView(1280, 900);
      const app = await login("web", role);
      expect(tabs(app)).toHaveLength(5);
      for (const t of tabs(app)) expectKeyboardReachable(t);
      const labels = role === "student" ? STUDENT_TABS : TRAINER_TABS;
      await pressTab(app, labels[4]);
      await pressTab(app, labels[0]);
    },
  );
});

// ===========================================================================
// 완료 조건 9: iOS·Android 앱의 배치는 바뀌지 않는다(한 단 껍데기는 웹에서만)
// ===========================================================================

describe.each(["ios", "android"] as const)(
  "#194 네이티브(%s) 회귀 없음 — NFR-01 (완료 조건 9)",
  (os) => {
    it.each([390, 1280])(
      `NFR-01 ${os} 창 폭 %d: 학생·트레이너 탭 화면에 한 단 껍데기(maxWidth 480~560)가 없고 탭바 조상에 maxWidth가 없다`,
      async (width) => {
        for (const role of ["student", "trainer"] as const) {
          resetView(width, 844);
          await stopApp();
          (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] =
            createDoubles();
          const app = await login(os, role);
          expect(columnNodes(app)).toEqual([]);
          const bar = tablist(app);
          const capped = [bar, ...ancestors(bar)].filter(
            (a) => typeof styleOf(app, a).maxWidth === "number",
          );
          expect(capped).toEqual([]);
          // 탭바 아래 여백은 지금처럼 insets.bottom
          expect(paddingBottomOf(app, bar)).toBe(INSETS.bottom);
        }
      },
    );

    it(`NFR-01 ${os} 창 폭 1280: BottomSheet 판에 최대 폭이 없다(지금처럼 창 폭)`, async () => {
      resetView(1280, 900);
      const app = await probe(os, "qa194-sheet", SHEET_TITLE);
      expect(columnNodes(app)).toEqual([]);
      const title = nodeOfText(app, SHEET_TITLE);
      const capped = ancestors(title).filter((a) => isMaxColumn(app, a));
      expect(capped).toEqual([]);
    });

    it(`NFR-01 ${os}: 채팅 입력 화면에 보이는 영역 높이(숫자 height 844)를 주지 않는다`, async () => {
      resetView(390, 844);
      const app = await probe(os, "qa194-chat", "QA194 마지막 메시지");
      expect(viewportSized(app, textInputs(app)[0] as Node)).toBeUndefined();
      expect(columnNodes(app)).toEqual([]);
    });
  },
);
