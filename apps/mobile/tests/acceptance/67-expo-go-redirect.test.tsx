// #67 Expo Go에서 카카오 로그인 뒤 앱으로 돌아오지 않음 — 재현·인수 테스트(QA). 렌더 테스트.
// 근거: 이슈 #67 완료 조건 1~3, docs/tech-stack.md 3.12, docs/decisions.md 2026-11-23(#56 결정 5·6), apps/mobile/README.md 4단계.
//
// #56 인수 테스트는 expo-auth-session의 makeRedirectUri를 대역으로 바꿔 exp:// 주소를 돌려줬다. 그래서 "어느 실행 환경에서
// 어느 주소가 나오는가"를 확인하지 못했다(이슈 #67 escaped). 이 파일은 makeRedirectUri·expo-linking을 실제 코드로 두고,
// 실행 환경을 알려 주는 값만 대역으로 바꾼다.
//
// 실행 환경을 알려 주는 값(expo 58.0.26·expo-constants 58.0.16·expo-linking 58.0.17 소스 기준)
//   - expo `isRunningInExpoGo()`: 네이티브 모듈 `ExpoGo`가 있으면 true(expo/build/environment/ExpoGo.js). Expo Go 앱에만 있다.
//   - expo-constants `Constants.appOwnership`: Expo Go가 "expo"로 넣고, 그 밖에서는 null(Constants.js "Ensure this is null in bare").
//   - expo-constants `Constants.executionEnvironment`: "storeClient"는 Expo Go와 개발용 빌드(expo-dev-client)를 함께 뜻한다
//     (Constants.types.js). 그래서 이 값 하나로는 Expo Go를 가릴 수 없다.
//   - expo-linking `resolveScheme`(Schemes.js)은 executionEnvironment === "storeClient"일 때만 "exp"를 쓰고,
//     그 밖에서는 넘긴 scheme("vocals")을 쓴다. PM 기기에서 vocals://auth/callback이 나온 경로다.
//   - expo-linking `createURL`은 개발 서버 주소를 `Constants.expoGoConfig.developer` + 번들 주소(expo/internal/bundle-origin)
//     또는 `Constants.expoConfig.hostUri`에서 얻고, Expo Go면 경로 앞에 "/--/"를 붙인다.
//
// 대역(제품 코드의 mock이 아니다): 실행 환경 값만 장면마다 바꾼다.
//   expo-constants(기본 내보내기·enum), expo-modules-core의 requireNativeModule("ExpoGo") 있음/없음, expo/internal/bundle-origin,
//   그리고 #56과 같은 라이브러리 경계(@supabase/supabase-js, expo-web-browser, expo-secure-store, AsyncStorage).
//   expo-auth-session·expo-linking은 실제 코드다(expo-router/testing-library의 expo-linking 전역 대역을 장면마다 실제 코드로 되돌린다).
import * as routerTesting from "expo-router/testing-library";

jest.mock("@supabase/supabase-js", () => mockSupabaseModule());
jest.mock("expo-web-browser", () => mockWebBrowserModule());
jest.mock("expo-secure-store", () => mockSecureStoreModule());
jest.mock("@react-native-async-storage/async-storage", () => mockAsyncStorageModule());

// ---------------------------------------------------------------------------
// 실행 환경 장면
// ---------------------------------------------------------------------------

const DEV_SERVER = "192.168.0.10:8081";

interface Scene {
  name: string;
  /** Expo Go로 실행 중인가(기대값) */
  expoGo: boolean;
  executionEnvironment: string | null;
  appOwnership: string | null;
  /** 네이티브 모듈 ExpoGo가 있는가(isRunningInExpoGo) */
  expoGoModule: boolean;
}

/** Expo Go 장면: 개발 서버에서 번들을 받는다(expoGoConfig.developer, hostUri, 번들 주소) */
const EXPO_GO_SCENES: Scene[] = [
  {
    name: "Expo Go — executionEnvironment storeClient(문서대로의 값)",
    expoGo: true,
    executionEnvironment: "storeClient",
    appOwnership: "expo",
    expoGoModule: true,
  },
  {
    name: "Expo Go — executionEnvironment가 bare로 나옴(PM 기기 재현, 이슈 #67)",
    expoGo: true,
    executionEnvironment: "bare",
    appOwnership: "expo",
    expoGoModule: true,
  },
  {
    name: "Expo Go — executionEnvironment가 비어 있음",
    expoGo: true,
    executionEnvironment: null,
    appOwnership: "expo",
    expoGoModule: true,
  },
];

/** Expo Go가 아닌 장면: 앱 scheme으로 돌아온다 */
const NATIVE_SCENES: Scene[] = [
  {
    name: "standalone(스토어 빌드)",
    expoGo: false,
    executionEnvironment: "standalone",
    appOwnership: null,
    expoGoModule: false,
  },
  {
    name: "bare",
    expoGo: false,
    executionEnvironment: "bare",
    appOwnership: null,
    expoGoModule: false,
  },
  {
    name: "개발용 빌드(expo-dev-client) — executionEnvironment storeClient지만 Expo Go가 아님",
    expoGo: false,
    executionEnvironment: "storeClient",
    appOwnership: null,
    expoGoModule: false,
  },
];

function fakeConstantsModule(scene: Scene) {
  const ExecutionEnvironment = {
    Bare: "bare",
    Standalone: "standalone",
    StoreClient: "storeClient",
  } as const;
  const AppOwnership = { Expo: "expo" } as const;
  const expoConfig = {
    name: "vocals",
    slug: "vocals",
    scheme: "vocals",
    ...(scene.expoGo ? { hostUri: DEV_SERVER } : {}),
  };
  const constants = {
    executionEnvironment: scene.executionEnvironment,
    appOwnership: scene.appOwnership,
    expoConfig,
    manifest: expoConfig,
    manifest2: null,
    expoGoConfig: scene.expoGo
      ? { developer: { tool: "expo-cli" }, debuggerHost: DEV_SERVER }
      : null,
    easConfig: null,
    linkingUri: scene.expoGo ? `exp://${DEV_SERVER}/--/` : "vocals://",
    sessionId: "qa67",
    statusBarHeight: 0,
    systemFonts: [],
    isHeadless: false,
    platform: {},
    getWebViewUserAgentAsync: async () => null,
  };
  return {
    __esModule: true,
    default: constants,
    ExecutionEnvironment,
    AppOwnership,
    UserInterfaceIdiom: { Handset: "handset", Tablet: "tablet", Unsupported: "unsupported" },
  };
}

// ---------------------------------------------------------------------------
// 라이브러리 경계 대역(#56과 같은 모양, 기록만)
// ---------------------------------------------------------------------------

type StorageAdapter = {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
  removeItem: (key: string) => Promise<void> | void;
};
type ClientOptions = { auth?: { storage?: StorageAdapter; storageKey?: string } };
type AuthListener = (event: string, session: unknown) => void;

function createDoubles() {
  return {
    signInCalls: [] as { provider?: string; options?: { redirectTo?: string } }[],
    openAuthCalls: [] as [string, string | null | undefined][],
    secureStore: {} as Record<string, string>,
    asyncStore: {} as Record<string, string>,
    listeners: new Set<AuthListener>(),
  };
}
type Doubles = ReturnType<typeof createDoubles>;
const DOUBLES_KEY = "__qa67_doubles__";
function mockDoubles(): Doubles {
  const g = globalThis as unknown as Record<string, Doubles | undefined>;
  if (!g[DOUBLES_KEY]) g[DOUBLES_KEY] = createDoubles();
  return g[DOUBLES_KEY] as Doubles;
}
const d = mockDoubles;

function mockSupabaseModule() {
  return {
    createClient: (_url: string, _key: string, options?: ClientOptions) => {
      const storage = options?.auth?.storage;
      const storageKey = options?.auth?.storageKey ?? "sb-qa67testref-auth-token";
      const read = async () => {
        const raw = storage ? await storage.getItem(storageKey) : null;
        return raw ? (JSON.parse(raw) as unknown) : null;
      };
      return {
        auth: {
          getSession: async () => ({ data: { session: await read() }, error: null }),
          getUser: async () => ({ data: { user: null }, error: null }),
          onAuthStateChange: (cb: AuthListener) => {
            mockDoubles().listeners.add(cb);
            void (async () => cb("INITIAL_SESSION", await read()))();
            return {
              data: { subscription: { id: "qa67", callback: cb, unsubscribe: () => undefined } },
            };
          },
          signInWithOAuth: async (args: {
            provider?: string;
            options?: { redirectTo?: string };
          }) => {
            mockDoubles().signInCalls.push(args);
            return {
              data: {
                provider: "kakao",
                url: "https://qa67testref.supabase.co/auth/v1/authorize?provider=kakao",
              },
              error: null,
            };
          },
          exchangeCodeForSession: async () => ({
            data: { session: null, user: null },
            error: { message: "QA 대역" },
          }),
          signOut: async () => ({ error: null }),
          startAutoRefresh: async () => undefined,
          stopAutoRefresh: async () => undefined,
        },
        from: () => {
          throw new Error("QA 대역: #67은 DB를 읽지 않는다");
        },
        rpc: () => {
          throw new Error("QA 대역: #67은 rpc를 쓰지 않는다");
        },
      };
    },
  };
}

function mockWebBrowserModule() {
  return {
    // 창을 닫은 것으로 끝낸다: 돌아올 주소만 본다
    openAuthSessionAsync: async (url: string, redirect?: string | null) => {
      mockDoubles().openAuthCalls.push([url, redirect]);
      return { type: "cancel" };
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
// 앱 켜기: 장면의 실행 환경으로 앱 모듈을 새로 읽는다(#56 재시작 방법)
// ---------------------------------------------------------------------------

// 테스트 도구와 같은 인스턴스를 써야 하는 라이브러리. expo-constants·expo-linking·expo-modules-core·expo는 장면마다
// 새로 읽어야 하므로 넣지 않는다(실행 환경 값을 모듈을 읽을 때 정하는 코드가 있다: isRunningInExpoGo 등).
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
];
const sharedLibs = new Map<string, unknown>();
for (const name of SHARED_LIBRARIES) {
  try {
    sharedLibs.set(name, jest.requireActual(name));
  } catch {
    // 설치되지 않은 하위 경로는 건너뛴다
  }
}
// jest-expo 프리셋이 대역을 넣은 expo-modules-core 인스턴스(네이티브 모듈 대역). ExpoGo 모듈 있음/없음만 장면마다 바꾼다
const presetModulesCore = jest.requireMock("expo-modules-core") as Record<string, unknown> & {
  requireNativeModule: (name: string) => unknown;
  requireOptionalNativeModule: (name: string) => unknown;
};

let started = false;

async function startApp(scene: Scene) {
  if (started) await routerTesting.cleanup();
  jest.resetModules();
  for (const [name, mod] of sharedLibs) jest.doMock(name, () => mod);
  jest.doMock("expo-modules-core", () => ({
    ...presetModulesCore,
    requireNativeModule: (name: string) => {
      if (name === "ExpoGo" && !scene.expoGoModule)
        throw new Error("Cannot find native module 'ExpoGo'");
      return presetModulesCore.requireNativeModule(name);
    },
    requireOptionalNativeModule: (name: string) => {
      if (name === "ExpoGo" && !scene.expoGoModule) return null;
      return presetModulesCore.requireOptionalNativeModule(name);
    },
  }));
  jest.doMock("expo-constants", () => fakeConstantsModule(scene));
  // expo-router/testing-library는 expo-linking을 전역 대역(createURL → "yourscheme://…")으로 바꾼다(build/testing-library/mocks.js).
  // 앱이 쓰는 expo-linking은 실제 코드로 되돌린다. 그래야 실행 환경 값에서 주소가 만들어진다.
  jest.doMock("expo-linking", () => jest.requireActual("expo-linking"));
  jest.doMock("expo/internal/bundle-origin", () => ({
    getBundleOrigin: () => (scene.expoGo ? `http://${DEV_SERVER}` : null),
  }));
  await routerTesting.renderRouter("./app", { initialUrl: "/" });
  started = true;
  return routerTesting.screen;
}

const KAKAO_LABEL = "카카오로 시작하기";

/** 카카오 버튼을 눌러 돌아올 주소 두 개(redirectTo, openAuthSessionAsync 두 번째 인자)를 얻는다 */
async function redirectsFor(scene: Scene) {
  const screen = await startApp(scene);
  const button = await screen.findByRole("button", { name: KAKAO_LABEL });
  await routerTesting.fireEvent.press(button);
  await routerTesting.waitFor(() => expect(d().openAuthCalls.length).toBe(1));
  expect(d().signInCalls).toHaveLength(1);
  const call = d().signInCalls[0];
  expect(call?.provider).toBe("kakao");
  return {
    redirectTo: call?.options?.redirectTo,
    browserRedirect: d().openAuthCalls[0]?.[1],
  };
}

// ---------------------------------------------------------------------------

jest.setTimeout(30_000);

beforeEach(() => {
  (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
  process.env.EXPO_PUBLIC_SUPABASE_URL = "https://qa67testref.supabase.co";
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_qa67_test_key";
});

afterEach(async () => {
  if (started) await routerTesting.cleanup();
  started = false;
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  jest.useRealTimers();
});

describe("#67 Expo Go에서는 돌아올 주소가 exp://…/--/auth/callback — AUTH-01 (완료 조건 1·3)", () => {
  it.each(EXPO_GO_SCENES.map((s) => [s.name, s] as const))(
    "AUTH-01 %s: redirectTo와 openAuthSessionAsync 두 번째 인자가 exp://<개발 서버>/--/auth/callback",
    async (_name, scene) => {
      const { redirectTo, browserRedirect } = await redirectsFor(scene);
      expect(redirectTo).toMatch(/^exps?:\/\/[^/]+\/--\/auth\/callback$/);
      expect(redirectTo).toContain(DEV_SERVER);
      expect(browserRedirect).toBe(redirectTo);
    },
  );
});

describe("#67 Expo Go가 아니면(standalone·bare·개발용 빌드) vocals://auth/callback — AUTH-01 (완료 조건 2·3)", () => {
  it.each(NATIVE_SCENES.map((s) => [s.name, s] as const))(
    "AUTH-01 %s: redirectTo와 openAuthSessionAsync 두 번째 인자가 vocals://auth/callback",
    async (_name, scene) => {
      const { redirectTo, browserRedirect } = await redirectsFor(scene);
      expect(redirectTo).toBe("vocals://auth/callback");
      expect(browserRedirect).toBe("vocals://auth/callback");
    },
  );
});
