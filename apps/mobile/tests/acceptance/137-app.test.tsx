// 버그 #137 재현(인수) 테스트(QA) — 렌더 테스트. S-05에 '-'가 든 트레이너 링크를 붙여 넣으면 링크 진입 S-01이 열린다.
// 근거: 이슈 #137 완료 조건 7(MKT-01, TRN-02), docs/screens.md S-05·docs/design.md "S-05 링크 붙여 넣기"(문서 PR #139),
//   팀장 결정 2026-12-15, 원래 이슈 #81(81-app.test.tsx 완료 조건 21).
// 재현: 테스트 트레이너 slug `dummy71-trainer`(supabase/test-project/trainer-mode.sql)의 링크 `vocals://t/dummy71-trainer`를
//   S-05에 붙여 넣고 [링크 열기] → '링크 오류'(실기기 2026-12-15 14:02 KST). 붙여 넣기가 `dummy71`만 읽어 trainer_profiles가 비었다.
// 링크 형식 규칙 자체는 supabase/tests/acceptance/137-shared-rules.test.ts.
//
// 앱 켜기·대역·화면 찾는 방법은 #81 계약과 같다(81-app.test.tsx 머리말). 그 파일에서 대역·도우미를 옮겨 왔다.
//   - S-05: 칸 placeholder(또는 label)에 "링크", [링크 열기] = role button "링크 열기", 링크 오류 = accessibilityRole "alert".
//   - S-01 링크 진입: 앱 경로 `/t/<link_slug>`, 트레이너 이름이 보이고, 파일럿이면 [시작하기].
//   - 합류: `functions.invoke("join-trainer-link", { body: { link_slug } })`.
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
  /** #137: 테스트 프로젝트의 고정 더미 트레이너(trainer-mode.sql). slug에 '-'가 있다 */
  HYPHEN: {
    id: id(17),
    slug: "dummy71-trainer",
    name: "더미 하이픈 코치",
    approval: "approved",
    pilot: true,
    price: 150000,
  },
} satisfies Record<string, TrainerDef>;
/** #137: '-' 앞에서 잘린 slug(`dummy71`)를 가진 다른 트레이너. 잘라 읽으면 이 트레이너가 열린다(가장 나쁜 경우) */
const TRUNCATED: TrainerDef = {
  id: id(18),
  slug: "dummy71",
  name: "잘린 slug 코치",
  approval: "approved",
  pilot: true,
  price: 140000,
};
const MY_SLUG = "qa81me000001";
const MY_TRAINER_NAME = "내이름 코치";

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
  /** #137: slug가 `dummy71`인 트레이너도 둔다 */
  truncated?: boolean;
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
  for (const t of [...(Object.values(T) as TrainerDef[]), ...(w.truncated ? [TRUNCATED] : [])]) {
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
const DOUBLES_KEY = "__qa137_doubles__";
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
const S01 = {
  products: "레슨 상품",
  choose: /^상품 고르기$/,
  unavailable: "지금은 볼 수 없는 프로필이에요",
  start: /^시작하기$/,
  ask: /^문의하기$/,
};
const S03_WAITING = "트레이너가 일정을 입력하면 알려 드려요";
const HOME = /^홈으로$/;
const S05 = {
  lead: "아직 수강 중인 트레이너가 없어요.",
  input: /링크/,
  open: /^링크 열기$/,
};
const linkOf = (slug: string) => `vocals://t/${slug}`;

const joinBodies = () =>
  d()
    .invokes.filter((i) => i.name === "join-trainer-link")
    .map((i) => i.body as Record<string, unknown>);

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
/** S-05 칸에 글을 넣고 [링크 열기] */
async function pasteAndOpen(app: App, text: string) {
  await type(app, S05.input, text);
  await pressButton(app, S05.open);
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
// #137 완료 조건 7 S-05에 '-'가 든 링크를 붙여 넣고 [링크 열기] → S-01 링크 진입('링크 오류' 아님)
// ===========================================================================

const HY = T.HYPHEN;
/** T-05 [공유하기] 글과 같은 모양(트레이너 이름·붙여 넣기 안내·링크, #81 완료 조건 10) */
const shareMessage = (t: TrainerDef) =>
  `${t.name} 트레이너의 보컬 레슨이에요.\n앱 홈의 링크 붙여 넣기 칸에 붙여 넣어 주세요.\n${linkOf(t.slug)}`;

/** S-05에서 연 S-01 링크 진입이 '-' 있는 slug의 트레이너다 */
async function expectHyphenLinkEntry(app: App) {
  await waitProfile(app, HY);
  expect(pathname(app)).toBe(`/t/${HY.slug}`);
  expect(alerts(app)).toHaveLength(0);
  expect(enabled(app, S01.start)).toHaveLength(1);
  const text = allText(app);
  expect(text).not.toContain(S01.unavailable);
  expect(text).not.toContain(S01.products);
  expect(text).not.toContain(TRUNCATED.name);
}

describe("#137 완료 조건 7 S-05에 vocals://t/dummy71-trainer가 든 글 → [링크 열기] → link_slug = dummy71-trainer의 S-01 링크 진입 — MKT-01, TRN-02", () => {
  it("TRN-02 링크만 붙여 넣으면 '링크 오류'가 아니라 그 트레이너의 S-01(파일럿 링크 진입)", async () => {
    const app = await loginStudent();
    await pasteAndOpen(app, linkOf(HY.slug));
    await expectHyphenLinkEntry(app);
  });
  it.each([
    ["T-05 공유 글 통째로(이름·안내·줄바꿈)", shareMessage(HY)],
    ["앞뒤 글", `여기요 ${linkOf(HY.slug)} 감사합니다`],
    ["끝에 마침표", `링크는 ${linkOf(HY.slug)}.`],
    ["끝에 한글이 바로 붙음", `${linkOf(HY.slug)}입니다`],
    ["끝의 '-'", `${linkOf(HY.slug)}-`],
  ])("MKT-01 %s → 같은 S-01 링크 진입", async (_n, text) => {
    const app = await loginStudent();
    await pasteAndOpen(app, text);
    await expectHyphenLinkEntry(app);
  });
  it("TRN-02 slug가 `dummy71`인 다른 트레이너가 있어도 잘라 읽지 않는다: dummy71-trainer의 S-01", async () => {
    const app = await loginStudent({ truncated: true });
    await pasteAndOpen(app, linkOf(HY.slug));
    await expectHyphenLinkEntry(app);
  });
  it("PLT-02 그 S-01에서 [시작하기] → join-trainer-link body { link_slug: 'dummy71-trainer' } 한 번 → S-03", async () => {
    const app = await loginStudent({ truncated: true });
    await pasteAndOpen(app, shareMessage(HY));
    await expectHyphenLinkEntry(app);
    await pressButton(app, S01.start);
    await waitS03(app);
    expect(joinBodies()).toEqual([{ link_slug: HY.slug }]);
    expect(
      (d().tables.enrollments ?? []).map((e) => [e.student_id, e.trainer_id, e.source]),
    ).toEqual([[ME, HY.id, "trainer_link"]]);
  });
  it("TRN-02 '-' 없는 slug(DB 16진수 12자 모양)는 기존과 같이 열린다(회귀)", async () => {
    const app = await loginStudent();
    await pasteAndOpen(app, `${linkOf(T.NORMAL.slug)}\n${linkOf(HY.slug)}`);
    await waitProfile(app, T.NORMAL);
    expect(pathname(app)).toBe(`/t/${T.NORMAL.slug}`);
    expect(allText(app)).not.toContain(HY.name);
  });
  it("TRN-02 '-'로 시작하는 slug는 여전히 링크 오류, S-05에 남고 서버 함수를 부르지 않는다", async () => {
    const app = await loginStudent();
    await pasteAndOpen(app, "vocals://t/-dummy71-trainer");
    await app.lib.waitFor(() => expect(alerts(app).length).toBeGreaterThan(0), { timeout: 3000 });
    expect(pathname(app)).toBe("/home");
    expect(app.screen.queryAllByText(S05.lead).length).toBeGreaterThan(0);
    expect(d().invokes).toEqual([]);
  });
});
