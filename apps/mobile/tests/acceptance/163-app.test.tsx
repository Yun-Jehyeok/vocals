// #163 애플 로그인(iOS, AUTH-01) 인수 테스트(QA) — 렌더 테스트 + 설정 파일 확인. 완료 조건 1~9.
// 근거: 이슈 #163 완료 조건 1~9·범위, docs/screens.md C-02(파일럿 #163), docs/tech-stack.md 3.12 "애플 로그인"·
//   3.9 "파일럿 배포 빌드"(docs PR #165), docs/design.md 3장 SocialLoginButton(Apple 변형)·2.1 `apple-bg`,
//   #56(카카오 C-02)·#124(테스트 전용 이메일 로그인)·#81(링크 진입 → C-05) 인수 테스트.
//
// 방법: #124 하네스(63-postgrest-fake·148-link-fake 대역, expo-router 렌더)를 그대로 복사하고, 애플 모듈·expo-crypto 대역과
//   Supabase signInWithIdToken 대역을 더했다. 플랫폼은 #120 하네스처럼 startApp 안에서 resetModules 뒤에 바꾼다.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(화면을 찾는 방법·외부 경계). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// - 애플 모듈: `expo-apple-authentication`의 isAvailableAsync·signInAsync·AppleAuthenticationScope를 쓴다. 대역은
//   실제 모듈처럼 Android에서 isAvailableAsync가 false다. 창을 닫으면 signInAsync가 code "ERR_REQUEST_CANCELED"인
//   오류를 던진다(실제 모듈과 같음). 공식 버튼 컴포넌트(AppleAuthenticationButton)가 아니라 SocialLoginButton
//   Apple 변형을 쓴다(완료 조건 9).
// - nonce: 무작위 원래 값 → expo-crypto의 SHA-256(16진수 소문자, digestStringAsync 기본 인코딩) → signInAsync의 nonce.
//   expo-crypto 대역은 node:crypto로 실제 값을 계산한다(getRandomBytes·getRandomBytesAsync·getRandomValues·randomUUID·
//   digestStringAsync·digest). Supabase 대역은 SHA-256(받은 nonce) ≠ Apple이 받은 해시면 오류를 돌려준다(실제와 같은 검사).
// - 버튼: role button. 카카오 버튼·Apple 버튼은 약관 줄보다 앞의 버튼이고 이 순서다(사이에 다른 글자·버튼 없음).
//   Apple 버튼 글자는 Apple 가이드 한국어 문구 "Apple로 계속하기"·"Apple로 로그인"·"Apple로 등록" 중 하나(디자인이 고름).
//   로딩 중 글자 "로그인하는 중…"과 스피너(ActivityIndicator)가 Apple 버튼 안에 있다.
// - 로고: Apple 버튼 안에 Image(공식 로고 파일) 하나, 20×20(design 3장 "로고 자리 20×20"), 글자보다 앞.
// - 오류 안내: 카카오와 같은 글자 "로그인하지 못했어요. 다시 시도해 주세요."
import { createHash, randomBytes, randomUUID as nodeRandomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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
// 아직 설치 전일 수 있어 virtual(설치 뒤에도 이 대역을 쓴다)
jest.mock("expo-apple-authentication", () => mockAppleModule(), { virtual: true });
jest.mock("expo-crypto", () => mockCryptoModule());

process.env.TZ = "UTC";

// ---------------------------------------------------------------------------
// 데이터
// ---------------------------------------------------------------------------

const ME = "0f163a0a-0000-4000-8000-0000000qa163";
const id = (n: number) => `00000000-0000-4163-8163-${String(n).padStart(12, "0")}`;
const TEST_SUPABASE_URL = "https://qa163testref.supabase.co";
const TEST_PUBLISHABLE_KEY = "sb_publishable_qa163_test_key";
const SUPPORT_EMAIL = "qa163-help@example.test";
const EXPO_GO_REDIRECT = "exp://127.0.0.1:8081/--/auth/callback";
const FLAG = "EXPO_PUBLIC_DEV_EMAIL_LOGIN";

/** 가짜 값(실제 계정·비밀번호가 아니다). 비밀번호는 앞뒤 공백까지 그대로 보내야 한다 */
const FAKE_EMAIL_RAW = "  qa163-dummy@example.test ";
const FAKE_EMAIL = "qa163-dummy@example.test";
const FAKE_PASSWORD = " qa163 Fake-pw!9 ";
/** Supabase 오류 원문(화면에 보이면 안 된다) */
const RAW_ERROR = "Invalid login credentials";

const PILOT = {
  id: id(11),
  slug: "qa163pilot01",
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

/** Apple이 주는 값(가짜). 앱은 이 값을 저장·로그·화면에 남기면 안 된다(완료 조건 7) */
const APPLE = {
  email: "qa163-hide@privaterelay.appleid.com",
  givenName: "큐에이애플",
  familyName: "백육십삼",
  user: "001163.qa163appleuser.0163",
  authorizationCode: "qa163-apple-authorization-code",
};
const ID_TOKEN_PREFIX = "qa163-apple-identity-token";
/** Supabase 오류 원문(화면에 보이면 안 된다) */
const RAW_APPLE_ERROR = "Nonces mismatch qa163";
const RAW_APPLE_NATIVE_ERROR = "The authorization attempt failed for an unknown reason qa163";

/** 테스트용 identityToken: Apple이 받은 해시 nonce를 담는다(대역 Supabase가 꺼내 검사) */
function mockMakeIdToken(hashedNonce: string): string {
  return `${ID_TOKEN_PREFIX}.${Buffer.from(JSON.stringify({ nonce: hashedNonce })).toString("base64url")}.sig`;
}
function mockAppleTokenNonce(token: string): string | null {
  if (!token.startsWith(`${ID_TOKEN_PREFIX}.`)) return null;
  try {
    const body = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"));
    return typeof body.nonce === "string" ? body.nonce : null;
  } catch {
    return null;
  }
}
function mockSha256Hex(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

// ---------------------------------------------------------------------------
// 테스트 대역 (#124와 같은 구조 + 애플·signInWithIdToken 기록)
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

type AppleMode = "ok" | "cancel" | "noToken" | "fail";
function createDoubles() {
  const storeWrites: { kind: string; key: string; value: string }[] = [];
  return {
    grantViolations: [] as string[],
    rpcCalls: [] as { fn: string; args: unknown }[],
    tables: buildWorld({ me: null }) as Tables,
    userId: ME,
    invokes: [] as { name: string; body: unknown }[],
    passwordCalls: [] as unknown[],
    passwordHold: null as Deferred | null,
    passwordMode: "ok" as "ok" | "error" | "throw",
    oauthCalls: [] as unknown[],
    kakaoHold: null as Deferred | null,
    /** isAvailableAsync 결과(iOS에서만 쓰인다. Android는 실제 모듈처럼 늘 false) */
    appleAvailable: true,
    availableCalls: 0,
    /** signInAsync 호출 인자 */
    appleCalls: [] as unknown[],
    appleHold: null as Deferred | null,
    appleMode: "ok" as AppleMode,
    /** signInWithIdToken 호출 인자 */
    idTokenCalls: [] as unknown[],
    idTokenHold: null as Deferred | null,
    idTokenMode: "ok" as "ok" | "error" | "throw",
    storeWrites,
    secureStore: recordingStore("SecureStore", storeWrites),
    asyncStore: recordingStore("AsyncStorage", storeWrites),
    memoryStore: {} as Record<string, string>,
    listeners: new Set<AuthListener>(),
  };
}
type Doubles = ReturnType<typeof createDoubles>;
const DOUBLES_KEY = "__qa163_doubles__";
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
      const session = (provider: "kakao" | "email" | "apple", email = "") => {
        const now = Math.floor(Date.now() / 1000);
        return {
          access_token: "qa163-access-token",
          refresh_token: "qa163-refresh-token",
          token_type: "bearer",
          expires_in: 3600,
          expires_at: now + 3600,
          user: {
            id: mockDoubles().userId,
            aud: "authenticated",
            role: "authenticated",
            email,
            app_metadata: { provider, providers: [provider] },
            user_metadata: provider === "kakao" ? {} : { email, email_verified: true },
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
                  id: "qa163",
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
                url: "https://qa163testref.supabase.co/auth/v1/authorize?provider=kakao",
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
          // #163 애플: 토큰의 nonce 주장(Apple이 받은 해시)과 SHA-256(받은 nonce, 16진수 소문자)이 같아야 세션을 준다(Supabase와 같은 검사)
          signInWithIdToken: async (args: unknown) => {
            const st = mockDoubles();
            st.idTokenCalls.push(args);
            if (st.idTokenHold) await st.idTokenHold.promise;
            if (st.idTokenMode === "throw")
              throw new Error(`AuthRetryableFetchError: ${RAW_APPLE_ERROR}`);
            const a = (args ?? {}) as { provider?: unknown; token?: unknown; nonce?: unknown };
            const claim = mockAppleTokenNonce(String(a.token ?? ""));
            const nonceOk =
              typeof a.nonce === "string" && claim !== null && mockSha256Hex(a.nonce) === claim;
            if (st.idTokenMode === "error" || a.provider !== "apple" || !nonceOk)
              return {
                data: { user: null, session: null },
                error: {
                  name: "AuthApiError",
                  message: RAW_APPLE_ERROR,
                  status: 400,
                  code: "bad_jwt",
                },
              };
            const v = session("apple", APPLE.email);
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
      return { type: "success", url: `${redirect ?? EXPO_GO_REDIRECT}?code=qa163-auth-code` };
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

/** expo-apple-authentication 대역(SDK 58 모양) */
function mockAppleModule() {
  const Scope = { FULL_NAME: 0, EMAIL: 1 };
  const coded = (code: string, message: string) => Object.assign(new Error(message), { code });
  return {
    AppleAuthenticationScope: Scope,
    AppleAuthenticationButtonType: { SIGN_IN: 0, CONTINUE: 1, SIGN_UP: 2 },
    AppleAuthenticationButtonStyle: { WHITE: 0, WHITE_OUTLINE: 1, BLACK: 2 },
    AppleAuthenticationCredentialState: { REVOKED: 0, AUTHORIZED: 1, NOT_FOUND: 2, TRANSFERRED: 3 },
    AppleAuthenticationUserDetectionStatus: { UNSUPPORTED: 0, UNKNOWN: 1, LIKELY_REAL: 2 },
    AppleAuthenticationButton: () => null,
    isAvailableAsync: async () => {
      const st = mockDoubles();
      st.availableCalls += 1;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const os = (require("react-native") as typeof ReactNativeModule).Platform.OS;
      return os === "ios" && st.appleAvailable;
    },
    signInAsync: async (options?: { requestedScopes?: number[]; nonce?: string }) => {
      const st = mockDoubles();
      st.appleCalls.push(options);
      if (st.appleHold) await st.appleHold.promise;
      if (st.appleMode === "cancel")
        throw coded("ERR_REQUEST_CANCELED", "The user canceled the authorization attempt");
      if (st.appleMode === "fail") throw coded("ERR_REQUEST_FAILED", RAW_APPLE_NATIVE_ERROR);
      return {
        user: APPLE.user,
        state: null,
        // 범위를 EMAIL만 청해도 대역은 이름을 준다(앱이 쓰지 않는지 보려고)
        fullName: {
          namePrefix: null,
          givenName: APPLE.givenName,
          middleName: null,
          familyName: APPLE.familyName,
          nameSuffix: null,
          nickname: null,
        },
        email: APPLE.email,
        realUserStatus: 2,
        identityToken:
          st.appleMode === "noToken" ? null : mockMakeIdToken(String(options?.nonce ?? "")),
        authorizationCode: APPLE.authorizationCode,
      };
    },
    getCredentialStateAsync: async () => 1,
    refreshAsync: async () => {
      throw new Error("QA 대역: refreshAsync 없음");
    },
    signOutAsync: async () => {
      throw new Error("QA 대역: signOutAsync 없음");
    },
    formatFullName: () => "",
    addRevokeListener: () => ({ remove: () => undefined }),
  };
}
/** expo-crypto 대역: node:crypto로 실제 값을 계산한다 */
function mockCryptoModule() {
  const algo = (a: string) => a.replace("-", "").toLowerCase();
  return {
    CryptoDigestAlgorithm: {
      SHA1: "SHA-1",
      SHA256: "SHA-256",
      SHA384: "SHA-384",
      SHA512: "SHA-512",
      MD2: "MD2",
      MD4: "MD4",
      MD5: "MD5",
    },
    CryptoEncoding: { HEX: "hex", BASE64: "base64" },
    getRandomBytes: (n: number) => new Uint8Array(randomBytes(n)),
    getRandomBytesAsync: async (n: number) => new Uint8Array(randomBytes(n)),
    getRandomValues: <T extends Uint8Array>(arr: T) => {
      const b = randomBytes(arr.byteLength);
      new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength).set(b);
      return arr;
    },
    randomUUID: () => nodeRandomUUID(),
    digestStringAsync: async (
      algorithm: string,
      data: string,
      options?: { encoding?: "hex" | "base64" },
    ) =>
      createHash(algo(algorithm))
        .update(data, "utf8")
        .digest(options?.encoding === "base64" ? "base64" : "hex"),
    digest: async (algorithm: string, data: ArrayBuffer | ArrayBufferView) => {
      const buf = ArrayBuffer.isView(data)
        ? Buffer.from(data.buffer, data.byteOffset, data.byteLength)
        : Buffer.from(data);
      const out = createHash(algo(algorithm)).update(buf).digest();
      return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
    },
  };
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
/** 다음 startApp이 앱을 켤 플랫폼 */
let appPlatform: "android" | "ios" = "ios";
function setPlatform(rn: ReactNative, os: "android" | "ios") {
  const platform = rn.Platform as unknown as Record<string, unknown>;
  platform.OS = os;
  platform.select = (spec: Record<string, unknown>) =>
    os in spec ? spec[os] : "native" in spec ? spec.native : spec.default;
}

async function startApp(initialUrl = "/") {
  await stopApp();
  jest.resetModules();
  for (const [name, mod] of sharedLibs) jest.doMock(name, () => mod);
  // 플랫폼은 resetModules 뒤, 앱 모듈을 읽기 전에 정한다(#120 하네스와 같은 방법)
  setPlatform(sharedRN, appPlatform);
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
/** 약관 줄("시작하면 …") 노드 */
function termsNode(app: App): Node | null {
  return allNodes(app).find((n) => own(n).startsWith("시작하면")) ?? null;
}
/** 약관 줄보다 앞의 버튼(카카오, 있으면 Apple) */
function socialButtons(app: App): Node[] {
  const order = allNodes(app);
  const terms = termsNode(app);
  const limit = terms ? order.indexOf(terms) : Number.MAX_SAFE_INTEGER;
  return allButtons(app).filter((b) => order.indexOf(b) >= 0 && order.indexOf(b) < limit);
}
/** 카카오 버튼(약관 줄 앞 첫 버튼) */
function kakaoButton(app: App): Node | null {
  const first = socialButtons(app)[0] ?? null;
  return first && /카카오로 시작하기|로그인하는 중/.test(nodeText(first)) ? first : null;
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

// ---------------------------------------------------------------------------
// Apple 버튼 찾기·C-02 열기
// ---------------------------------------------------------------------------

/** Apple 가이드가 허용하는 한국어 버튼 문구(디자인이 이 중 하나를 고른다, 이슈 #163 "디자인") */
const APPLE_LABEL = /^Apple로 (계속하기|로그인|등록)$/;
const APPLE_LOADING = "로그인하는 중…";
const SPINNER_LABEL = "불러오는 중";

/** Apple 버튼(약관 줄 앞 둘째 버튼, 글자가 Apple 문구이거나 로딩 문구) */
function appleButton(app: App): Node | null {
  const second = socialButtons(app)[1] ?? null;
  if (!second) return null;
  const t = nodeText(second);
  const label = String(second.props.accessibilityLabel ?? second.props["aria-label"] ?? "");
  return APPLE_LABEL.test(t) || t.includes(APPLE_LOADING) || /Apple/.test(label) ? second : null;
}
/** 화면 어디에도 Apple 버튼·글자가 없다 */
function expectNoApple(app: App) {
  expect(appleButton(app)).toBeNull();
  expect(socialButtons(app)).toHaveLength(1);
  expect(allText(app)).not.toMatch(/apple|애플/i);
  expect(
    allButtons(app).map((b) => String(b.props.accessibilityLabel ?? b.props["aria-label"] ?? "")),
  ).not.toEqual(expect.arrayContaining([expect.stringMatching(/apple|애플/i)]));
}

type OpenOptions = {
  os?: "ios" | "android";
  available?: boolean;
  flag?: string;
  world?: World;
  url?: string;
};
/** 플랫폼·애플 사용 가능 여부·개발 설정 값을 정하고 로그인하지 않은 채 C-02를 연다 */
async function openC02(o: OpenOptions = {}) {
  appPlatform = o.os ?? "ios";
  d().appleAvailable = o.available ?? true;
  const app = await openLogin(o.flag, { world: o.world, url: o.url });
  return app;
}
/** iOS + 사용 가능에서 C-02를 열고 Apple 버튼이 나올 때까지 기다린다 */
async function openAppleC02(o: Omit<OpenOptions, "os" | "available"> = {}) {
  const app = await openC02({ ...o, os: "ios", available: true });
  await app.lib.waitFor(() => expect(appleButton(app)).not.toBeNull(), { timeout: 3000 });
  return app;
}
/** 사용 가능 여부 확인이 끝나기를 기다린다(안 보이는 경우를 판정하기 전) */
async function settle(app: App) {
  for (let i = 0; i < 5; i++) await flush(app);
}
function errorAlertShown(app: App): boolean {
  return allText(app).includes(KAKAO_ERROR);
}
function spinnerInside(app: App, button: Node): boolean {
  return allNodes(app).some(
    (n) =>
      isInside(n, button) &&
      (n.props.accessibilityLabel === SPINNER_LABEL ||
        String(n.type).includes("ActivityIndicator")),
  );
}
function flatOf(app: App, n: Node): Record<string, unknown> {
  return (app.rn.StyleSheet.flatten(n.props.style as never) ?? {}) as Record<string, unknown>;
}
const hex = (v: unknown) => String(v ?? "").toUpperCase();
function selfAndDescendants(n: Node): Node[] {
  const out: Node[] = [];
  const walk = (x: Node | string) => {
    if (typeof x === "string") return;
    out.push(x);
    x.children.forEach(walk);
  };
  walk(n);
  return out;
}

/** Apple 로그인 한 번(성공) */
async function pressApple(app: App) {
  await press(app, appleButton(app));
}

/** 링크 진입(S-01 [시작하기] → C-02)에서 고른 수단으로 로그인 → C-05 → [완료] → S-03 */
async function linkSignup(provider: "apple" | "kakao", nickname: string) {
  const app = await openC02({ os: "ios", available: true, url: `/t/${PILOT.slug}` });
  await app.lib.waitFor(() => expect(allText(app)).toContain(PILOT.name), { timeout: 3000 });
  const start = await app.screen.findByRole("button", { name: S01_START }, { timeout: 3000 });
  await press(app, start);
  await app.lib.waitFor(() => expect(appleButton(app)).not.toBeNull(), { timeout: 3000 });
  expect(d().invokes).toEqual([]);
  await press(app, provider === "apple" ? appleButton(app) : kakaoButton(app));
  await app.lib.waitFor(() => expect(inputNamed(app, NICK)).not.toBeNull(), { timeout: 3000 });
  expect(exactText(app, C04_TRAINER)).toHaveLength(0);
  await typeInto(app, NICK, nickname);
  await pressFinish(app);
  await waitS03(app);
  return app;
}

/** 이번 실행에서 생긴 Apple 관련 값(원래 nonce·해시 nonce·토큰 포함) */
function appleSecrets(): string[] {
  const out = [
    APPLE.email,
    APPLE.givenName,
    APPLE.familyName,
    APPLE.user,
    APPLE.authorizationCode,
    ID_TOKEN_PREFIX,
  ];
  for (const c of d().appleCalls) {
    const n = (c as { nonce?: unknown } | undefined)?.nonce;
    if (typeof n === "string" && n) out.push(n);
  }
  for (const c of d().idTokenCalls) {
    const a = c as { nonce?: unknown; token?: unknown } | undefined;
    if (typeof a?.nonce === "string" && a.nonce) out.push(a.nonce);
    if (typeof a?.token === "string" && a.token) out.push(a.token);
  }
  return out;
}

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
  appPlatform = "ios";
  consoleSpies = CONSOLE_METHODS.map((m) => jest.spyOn(console, m));
});
afterEach(async () => {
  d().passwordHold?.resolve();
  d().kakaoHold?.resolve();
  d().appleHold?.resolve();
  d().idTokenHold?.resolve();
  await stopApp();
  appPlatform = "ios";
  setPlatform(sharedRN, "ios");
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
// 1. 보이는 조건
// ===========================================================================

describe("#163 완료 조건 1: Apple 버튼은 iOS + isAvailableAsync() true일 때만 카카오 버튼 바로 아래 — AUTH-01", () => {
  it("AUTH-01 iOS + 사용 가능이면 C-02에 Apple 버튼이 카카오 버튼 바로 아래(사이에 다른 글자·버튼 없음), 약관 줄은 그 아래", async () => {
    const app = await openAppleC02();
    expectKakaoAndTerms(app);
    const kakao = kakaoButton(app) as Node;
    const apple = appleButton(app) as Node;
    expect(kakao).not.toBeNull();
    expect(apple).not.toBeNull();
    expect(socialButtons(app)).toEqual([kakao, apple]);
    expect(APPLE_LABEL.test(nodeText(apple))).toBe(true);
    const order = allNodes(app);
    const between = order
      .slice(order.indexOf(kakao) + 1, order.indexOf(apple))
      .filter((n) => !isInside(n, kakao) && own(n).length > 0);
    expect(between).toEqual([]);
    expect(order.indexOf(termsNode(app) as Node)).toBeGreaterThan(order.indexOf(apple));
    expect(d().availableCalls).toBeGreaterThan(0);
  });

  it("AUTH-01 Android에서는 Apple 버튼·글자가 없다(카카오 버튼·약관 줄은 그대로)", async () => {
    const app = await openC02({ os: "android", available: true });
    await settle(app);
    expectNoApple(app);
    expectKakaoAndTerms(app);
  });

  it("AUTH-01 iOS에서 isAvailableAsync()가 false면 Apple 버튼이 없고 C-02는 Android와 같다(카카오 버튼·약관 줄)", async () => {
    const base = await openC02({ os: "android" });
    await settle(base);
    const baseline = shapeOf(base);
    await stopApp();

    const app = await openC02({ os: "ios", available: false });
    await app.lib.waitFor(() => expect(d().availableCalls).toBeGreaterThan(0), { timeout: 3000 });
    await settle(app);
    expectNoApple(app);
    expectKakaoAndTerms(app);
    expect(shapeOf(app)).toEqual(baseline);
  });

  it.each([
    ["Android", "android", true],
    ["isAvailableAsync false인 iOS", "ios", false],
  ] as const)(
    "AUTH-01 %s + 테스트 전용 로그인 켬: 테스트 전용 로그인 상자는 그대로 있고 Apple 버튼은 없다",
    async (_n, os, available) => {
      const app = await openC02({ os, available, flag: "true" });
      await app.lib.waitFor(() => expect(boxOf(app)).not.toBeNull(), { timeout: 3000 });
      await settle(app);
      expect(appleButton(app)).toBeNull();
      expect(app.screen.queryAllByRole("button", { name: EMAIL_BUTTON })).toHaveLength(1);
    },
  );

  it("AUTH-01 (짝) iOS + 사용 가능 + 테스트 전용 로그인 켬: 카카오 → Apple → 약관 줄 → 테스트 전용 상자 순서", async () => {
    const app = await openAppleC02({ flag: "true" });
    await app.lib.waitFor(() => expect(boxOf(app)).not.toBeNull(), { timeout: 3000 });
    const order = allNodes(app);
    const at = (n: Node | null) => (n ? order.indexOf(n) : -1);
    expect(at(kakaoButton(app))).toBeLessThan(at(appleButton(app)));
    expect(at(appleButton(app))).toBeLessThan(at(termsNode(app)));
    expect(at(termsNode(app))).toBeLessThan(at(boxOf(app)));
    expect(isInside(appleButton(app) as Node, boxOf(app) as Node)).toBe(false);
  });
});

// ===========================================================================
// 2. nonce·범위·signInWithIdToken
// ===========================================================================

describe("#163 완료 조건 2: nonce 해시는 Apple에, 원래 값은 Supabase에, 범위는 EMAIL만 — AUTH-01", () => {
  it("AUTH-01 Apple 버튼을 누르면 signInAsync({ requestedScopes: [EMAIL], nonce: SHA-256(원래 값) })를 한 번, signInWithIdToken({ provider: apple, token: identityToken, nonce: 원래 값 })을 한 번 부른다", async () => {
    const app = await openAppleC02();
    await pressApple(app);
    await app.lib.waitFor(() => expect(d().idTokenCalls).toHaveLength(1), { timeout: 3000 });
    expect(d().appleCalls).toHaveLength(1);
    const req = d().appleCalls[0] as { requestedScopes?: unknown; nonce?: unknown };
    // 범위는 EMAIL(1)만, FULL_NAME(0)은 없다
    expect(req.requestedScopes).toEqual([1]);
    expect(typeof req.nonce).toBe("string");
    const hashed = String(req.nonce);
    expect(hashed).toMatch(/^[0-9a-f]{64}$/);

    const call = d().idTokenCalls[0] as { provider?: unknown; token?: unknown; nonce?: unknown };
    expect(call.provider).toBe("apple");
    expect(call.token).toBe(mockMakeIdToken(hashed));
    expect(typeof call.nonce).toBe("string");
    const raw = String(call.nonce);
    expect(raw.length).toBeGreaterThanOrEqual(16);
    expect(raw).not.toBe(hashed);
    expect(mockSha256Hex(raw)).toBe(hashed);
    // 카카오(웹 OAuth)는 부르지 않는다
    expect(d().oauthCalls).toEqual([]);
  });

  it("AUTH-01 nonce는 누를 때마다 새 무작위 값이다(두 번 시도한 원래 값·해시가 서로 다르다)", async () => {
    const app = await openAppleC02();
    d().appleMode = "cancel";
    await pressApple(app);
    await app.lib.waitFor(() => expect(d().appleCalls).toHaveLength(1));
    await app.lib.waitFor(() => expect(isDisabled(appleButton(app))).toBe(false));
    await pressApple(app);
    await app.lib.waitFor(() => expect(d().appleCalls).toHaveLength(2));
    const [a, b] = d().appleCalls.map((c) => String((c as { nonce?: unknown }).nonce));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(b).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
  });
});

// ===========================================================================
// 3. 성공 뒤 분기
// ===========================================================================

describe("#163 완료 조건 3: Supabase 로그인 성공 뒤 카카오와 같은 첫 화면 분기 — AUTH-01", () => {
  it("AUTH-01 users 행이 없으면 C-04(역할 선택)로 간다", async () => {
    const app = await openAppleC02({ world: { me: null } });
    await pressApple(app);
    await app.screen.findByText(C04_TRAINER, {}, { timeout: 3000 });
    expect(app.screen.queryAllByRole("button", { name: KAKAO_LABEL })).toHaveLength(0);
    expect(d().idTokenCalls).toHaveLength(1);
  });

  it("AUTH-01 학생 users 행이 있으면 학생 홈으로 간다", async () => {
    const app = await openAppleC02({ world: { me: "student" } });
    await pressApple(app);
    await app.lib.waitFor(() => expect(pathname(app)).toBe("/home"), { timeout: 3000 });
    expect(app.screen.queryAllByRole("button", { name: KAKAO_LABEL })).toHaveLength(0);
  });

  it("AUTH-01 PLT-02 링크 진입(S-01 [시작하기] → C-02)에서 Apple 로그인 + users 행 없음이면 C-04 없이 C-05(학생), [완료] 뒤 complete-signup → join-trainer-link → S-03", async () => {
    await linkSignup("apple", "애플고래");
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
// 4. 창 닫기
// ===========================================================================

describe("#163 완료 조건 4: 애플 창을 닫으면(ERR_REQUEST_CANCELED) 안내 없이 C-02 기본 상태 — AUTH-01", () => {
  it("AUTH-01 창을 닫으면 오류 안내가 없고, Apple 버튼은 원래 글자로 돌아와 다시 누를 수 있고, signInWithIdToken은 부르지 않는다", async () => {
    const app = await openAppleC02();
    d().appleMode = "cancel";
    await pressApple(app);
    await app.lib.waitFor(() => expect(d().appleCalls).toHaveLength(1));
    await app.lib.waitFor(() => expect(isDisabled(appleButton(app))).toBe(false), {
      timeout: 3000,
    });
    const apple = appleButton(app) as Node;
    expect(APPLE_LABEL.test(nodeText(apple))).toBe(true);
    expect(allText(app)).not.toContain(APPLE_LOADING);
    expect(errorAlertShown(app)).toBe(false);
    expect(app.screen.queryAllByRole("alert")).toHaveLength(0);
    expect(d().idTokenCalls).toEqual([]);
    expect(isDisabled(kakaoButton(app))).toBe(false);
    // 다시 누를 수 있다
    d().appleMode = "ok";
    await pressApple(app);
    await app.lib.waitFor(() => expect(d().appleCalls).toHaveLength(2));
  });
});

// ===========================================================================
// 5. 실패
// ===========================================================================

describe("#163 완료 조건 5: identityToken 없음·Supabase 오류·그 밖의 예외는 카카오와 같은 오류 안내 — AUTH-01", () => {
  const cases = [
    ["identityToken이 null이면", () => void (d().appleMode = "noToken"), false],
    ["signInWithIdToken이 error를 돌려주면", () => void (d().idTokenMode = "error"), true],
    ["signInWithIdToken이 예외를 던지면", () => void (d().idTokenMode = "throw"), true],
    [
      "signInAsync가 취소 말고 다른 오류(ERR_REQUEST_FAILED)를 던지면",
      () => void (d().appleMode = "fail"),
      false,
    ],
  ] as const;

  it.each(cases)(
    "AUTH-01 %s '로그인하지 못했어요. 다시 시도해 주세요.'가 보이고 오류 원문은 없으며 다시 누를 수 있다",
    async (_n, arrange, reachesSupabase) => {
      const app = await openAppleC02();
      arrange();
      await pressApple(app);
      await app.lib.waitFor(() => expect(d().appleCalls).toHaveLength(1));
      await app.lib.waitFor(() => expect(errorAlertShown(app)).toBe(true), { timeout: 3000 });
      expect(d().idTokenCalls).toHaveLength(reachesSupabase ? 1 : 0);
      const text = allText(app);
      expect(text).not.toContain(RAW_APPLE_ERROR);
      expect(text).not.toContain(RAW_APPLE_NATIVE_ERROR);
      expect(text).not.toContain("ERR_REQUEST");
      expect(text).not.toContain("AuthApiError");
      // 오류 안내는 버튼 위(design C-02 "오류는 버튼 위 빨간 안내")
      const order = allNodes(app);
      const alertNode = order.find((n) => own(n) === KAKAO_ERROR) as Node;
      expect(order.indexOf(alertNode)).toBeLessThan(order.indexOf(appleButton(app) as Node));
      // 로그인 화면에 그대로, 두 버튼 모두 다시 누를 수 있다
      expect(isDisabled(appleButton(app))).toBe(false);
      expect(isDisabled(kakaoButton(app))).toBe(false);
      expect(nodeText(appleButton(app) as Node)).not.toContain(APPLE_LOADING);
      d().appleMode = "ok";
      d().idTokenMode = "ok";
      await pressApple(app);
      await app.lib.waitFor(() => expect(d().appleCalls).toHaveLength(2));
    },
  );
});

// ===========================================================================
// 6. 로그인 중 서로 막기
// ===========================================================================

describe("#163 완료 조건 6: 로그인 중에는 다른 로그인 버튼을 누를 수 없고, 두 번 눌러도 signInAsync는 한 번 — AUTH-01", () => {
  it.each([
    ["애플 창이 떠 있는 동안(signInAsync 응답 전)", "apple"],
    ["Supabase 응답을 기다리는 동안(signInWithIdToken 응답 전)", "supabase"],
  ] as const)(
    "AUTH-01 %s Apple 버튼은 '로그인하는 중…'+스피너·disabled이고, 카카오·[이메일로 로그인]은 disabled라 눌러도 부르지 않는다",
    async (_n, stage) => {
      const app = await openAppleC02({ flag: "true" });
      await app.lib.waitFor(() => expect(boxOf(app)).not.toBeNull(), { timeout: 3000 });
      await fill(app, FAKE_EMAIL_RAW, FAKE_PASSWORD);
      if (stage === "apple") d().appleHold = deferred();
      else d().idTokenHold = deferred();
      await pressNoWait(app, appleButton(app));
      if (stage === "apple") await app.lib.waitFor(() => expect(d().appleCalls).toHaveLength(1));
      else await app.lib.waitFor(() => expect(d().idTokenCalls).toHaveLength(1));
      const apple = appleButton(app) as Node;
      expect(apple).not.toBeNull();
      expect(nodeText(apple)).toContain(APPLE_LOADING);
      expect(spinnerInside(app, apple)).toBe(true);
      expect(isDisabled(apple)).toBe(true);
      // 카카오 버튼은 로딩이 아니고 disabled
      const kakao = kakaoButton(app) as Node;
      expect(nodeText(kakao)).toContain(KAKAO_LABEL);
      expect(isDisabled(kakao)).toBe(true);
      await pressNoWait(app, kakao);
      expect(d().oauthCalls).toEqual([]);
      // 테스트 전용 이메일 로그인 버튼도 disabled
      const email = emailButton(app);
      expect(email).not.toBeNull();
      expect(isDisabled(email)).toBe(true);
      await pressNoWait(app, email);
      expect(d().passwordCalls).toEqual([]);
    },
  );

  it("AUTH-01 카카오 로그인 중에는 Apple 버튼이 disabled이고 눌러도 signInAsync를 부르지 않는다", async () => {
    const app = await openAppleC02();
    d().kakaoHold = deferred();
    await pressNoWait(app, kakaoButton(app));
    await app.lib.waitFor(() => expect(d().oauthCalls).toHaveLength(1));
    const apple = appleButton(app);
    expect(apple).not.toBeNull();
    expect(isDisabled(apple)).toBe(true);
    expect(nodeText(apple as Node)).not.toContain(APPLE_LOADING);
    await pressNoWait(app, apple);
    expect(d().appleCalls).toEqual([]);
  });

  it("AUTH-01 테스트 전용 이메일 로그인 중에는 Apple 버튼이 disabled이고 눌러도 signInAsync를 부르지 않는다", async () => {
    const app = await openAppleC02({ flag: "true" });
    await app.lib.waitFor(() => expect(boxOf(app)).not.toBeNull(), { timeout: 3000 });
    await fill(app, FAKE_EMAIL_RAW, FAKE_PASSWORD);
    d().passwordHold = deferred();
    await pressNoWait(app, emailButton(app));
    await app.lib.waitFor(() => expect(d().passwordCalls).toHaveLength(1));
    const apple = appleButton(app);
    expect(apple).not.toBeNull();
    expect(isDisabled(apple)).toBe(true);
    await pressNoWait(app, apple);
    expect(d().appleCalls).toEqual([]);
  });

  it("AUTH-01 응답 전에 Apple 버튼을 빠르게 두 번 눌러도 signInAsync는 한 번이다", async () => {
    const app = await openAppleC02();
    d().appleHold = deferred();
    const button = appleButton(app);
    // #124와 같은 이유로 첫 누름의 act가 끝난 뒤(응답은 붙잡아 둔 채) 같은 노드와 다시 찾은 버튼을 누른다
    await pressNoWait(app, button);
    await pressNoWait(app, button);
    const again = appleButton(app);
    if (again) await pressNoWait(app, again);
    expect(d().appleCalls).toHaveLength(1);
    await app.lib.act(async () => d().appleHold?.resolve());
    await flush(app);
    expect(d().appleCalls).toHaveLength(1);
    expect(d().idTokenCalls.length).toBeLessThanOrEqual(1);
  });
});

// ===========================================================================
// 7. 남기지 않기
// ===========================================================================

describe("#163 완료 조건 7: Apple 이름·이메일·identityToken·nonce를 저장·로그에 남기지 않고 complete-signup 본문은 그대로 — AUTH-01", () => {
  async function succeedToC04() {
    const app = await openAppleC02({ world: { me: null } });
    await pressApple(app);
    await app.screen.findByText(C04_TRAINER, {}, { timeout: 3000 });
    return app;
  }
  async function supabaseFails() {
    const app = await openAppleC02();
    d().idTokenMode = "error";
    await pressApple(app);
    await app.lib.waitFor(() => expect(errorAlertShown(app)).toBe(true), { timeout: 3000 });
    return app;
  }
  async function signupViaLink() {
    return linkSignup("apple", "애플고래");
  }
  const cases = [
    ["성공(C-04)", succeedToC04],
    ["성공 → 링크 진입 가입 완료(S-03)", signupViaLink],
    ["Supabase 실패", supabaseFails],
  ] as const;

  it.each(cases)(
    "AUTH-01 %s: console.log·info·warn·error·debug 인자와 화면 글자·읽기 이름·안내에 Apple 이름·이메일·user·토큰·nonce가 없다",
    async (_n, run) => {
      const app = await run();
      expect(d().appleCalls.length).toBeGreaterThan(0);
      const secrets = appleSecrets();
      expect(consoleLeaks(secrets)).toEqual([]);
      expect(screenLeaks(app, secrets)).toEqual([]);
    },
  );

  it.each(cases)(
    "AUTH-01 %s: AsyncStorage·SecureStore에 쓴 값·키에 Apple 이름·이메일·user·토큰·nonce 평문이 없다(세션은 암호화 저장)",
    async (_n, run) => {
      await run();
      expect(d().appleCalls.length).toBeGreaterThan(0);
      expect(storeLeaks(appleSecrets())).toEqual([]);
    },
  );

  it("AUTH-01 가입까지 해도 서버 함수 본문·public 테이블(대역)에 Apple 이름·이메일·user·토큰·nonce가 없다", async () => {
    await signupViaLink();
    const secrets = appleSecrets();
    const invokes = JSON.stringify(d().invokes);
    const tables = JSON.stringify(d().tables);
    for (const s of secrets) {
      expect(invokes).not.toContain(s);
      expect(tables).not.toContain(s);
    }
  });

  it("AUTH-01 complete-signup 요청 본문은 카카오로 가입할 때와 같다(같은 닉네임·링크 진입 학생)", async () => {
    await linkSignup("kakao", "같은고래");
    const kakaoBody = d().invokes.find((i) => i.name === "complete-signup")?.body;
    expect(kakaoBody).toBeDefined();
    await stopApp();
    (globalThis as unknown as Record<string, Doubles | undefined>)[DOUBLES_KEY] = createDoubles();
    await linkSignup("apple", "같은고래");
    const appleBody = d().invokes.find((i) => i.name === "complete-signup")?.body;
    expect(appleBody).toEqual(kakaoBody);
  });
});

// ===========================================================================
// 8. 설정 파일
// ===========================================================================

describe("#163 완료 조건 8: app.json·package.json 설정 — AUTH-01", () => {
  const mobile = join(__dirname, "..", "..");
  const appJson = () =>
    JSON.parse(readFileSync(join(mobile, "app.json"), "utf8")) as {
      expo: { ios?: Record<string, unknown>; plugins?: unknown[] };
    };
  const pkg = () =>
    JSON.parse(readFileSync(join(mobile, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };

  it("AUTH-01 app.json에 ios.usesAppleSignIn: true가 있다", () => {
    expect(appJson().expo.ios?.usesAppleSignIn).toBe(true);
  });

  it("AUTH-01 app.json 플러그인에 expo-apple-authentication이 있다(문자열 또는 [이름, 옵션])", () => {
    const names = (appJson().expo.plugins ?? []).map((p) => (Array.isArray(p) ? p[0] : p));
    expect(names).toContain("expo-apple-authentication");
  });

  it("AUTH-01 package.json dependencies에 expo-apple-authentication ~58. 이 있다(SDK 58)", () => {
    const v = pkg().dependencies?.["expo-apple-authentication"];
    expect(v).toMatch(/^~58\./);
  });

  it("AUTH-01 (짝) 기존 iOS 설정(bundleIdentifier com.bbak.vocals)은 그대로다", () => {
    expect(appJson().expo.ios?.bundleIdentifier).toBe("com.bbak.vocals");
  });
});

// ===========================================================================
// 9. 모양(NFR-02)
// ===========================================================================

describe("#163 완료 조건 9: Apple 버튼은 SocialLoginButton Apple 변형 + 공식 로고 + Apple 가이드 문구 — NFR-02", () => {
  it("NFR-02 바탕 apple-bg #000000, 글자 흰색 #FFFFFF, 높이 52, 모서리 10 (design 3장 SocialLoginButton, 2.1 apple-bg)", async () => {
    const app = await openAppleC02();
    const button = appleButton(app) as Node;
    const nodes = selfAndDescendants(button);
    const styles = nodes.map((n) => flatOf(app, n));
    expect(styles.some((s) => hex(s.backgroundColor) === "#000000")).toBe(true);
    const label = nodes.find((n) => APPLE_LABEL.test(own(n))) as Node;
    expect(label).toBeDefined();
    expect(hex(flatOf(app, label).color)).toBe("#FFFFFF");
    const heights = styles.map((s) => Math.max(Number(s.minHeight ?? 0), Number(s.height ?? 0)));
    expect(Math.max(...heights)).toBe(52);
    const outer = styles.find((s) => hex(s.backgroundColor) === "#000000") as Record<
      string,
      unknown
    >;
    expect(outer.borderRadius).toBe(10);
    // 꽉 채움(카카오 버튼과 같은 너비)
    const kakaoStyles = selfAndDescendants(kakaoButton(app) as Node).map((n) => flatOf(app, n));
    const widthOf = (ss: Record<string, unknown>[]) =>
      ss.map((s) => s.width).find((w) => w !== undefined);
    expect(widthOf(styles)).toEqual(widthOf(kakaoStyles));
  });

  it("NFR-02 버튼 글자는 Apple 가이드 한국어 문구('Apple로 계속하기'·'Apple로 로그인'·'Apple로 등록') 중 하나이고 '애플로 시작하기'처럼 바꾼 문구가 아니다", async () => {
    const app = await openAppleC02();
    const t = nodeText(appleButton(app) as Node);
    expect(t).toMatch(APPLE_LABEL);
    expect(t).not.toMatch(/애플|시작하기/);
  });

  it("NFR-02 버튼 안 글자 앞에 공식 로고 이미지(Image) 하나가 20×20으로 있다(design 3장 로고 자리)", async () => {
    const app = await openAppleC02();
    const button = appleButton(app) as Node;
    const order = allNodes(app);
    const images = order.filter((n) => isInside(n, button) && String(n.type) === "Image");
    expect(images).toHaveLength(1);
    const img = images[0] as Node;
    const s = flatOf(app, img);
    expect(Number(s.width ?? img.props.width)).toBe(20);
    expect(Number(s.height ?? img.props.height)).toBe(20);
    expect(img.props.source).toBeTruthy();
    const label = order.find((n) => isInside(n, button) && APPLE_LABEL.test(own(n))) as Node;
    expect(order.indexOf(img)).toBeLessThan(order.indexOf(label));
  });
});
