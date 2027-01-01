// #138 [버그] 프로필 사진 올리기가 서버에 닿기 전에 실패함(실패 단계 로그 없음) — 재현(인수) 테스트(QA).
// 근거: 이슈 #138 완료 조건, docs/decisions.md 2026-12-15 팀장 결정(PR #139), docs/design.md "#79 사진",
//   #126 로그 형식(값 없이 종류만). 요구사항 AUTH-06(사진), NFR-04(로그에 개인정보 없음). 화면 C-05·T-03.
//
// 대상: apps/mobile/src/signup/api.ts pickAndUploadProfilePhoto(client, userId, onUploadStart)와 그것을 부르는 두 화면
//   (screens/signup/ProfileSetupScreen = C-05, screens/signup/TrainerProfileEditScreen = T-03).
// 대역: expo-image-picker·expo-image-manipulator(jest.mock virtual), expo-file-system File(로컬 파일 읽기, #145),
//   전역 fetch(로컬 주소에는 실기기처럼 404 "File not found"를 준다 — 부르면 안 된다), storage(가짜 client).
//   화면 테스트는 화면이 쓰는 앱 문맥(useAuth·useAccount·useLinkJoin·expo-router·T-03 읽기/저장)만 대역으로 둔다.
//
// #145로 바뀐 전제(이슈 #145 범위·완료 조건): 로컬 파일은 fetch(uri).blob()이 아니라 expo-file-system File로 읽는다.
//   #138의 "응답 상태(ok)에 기대지 않는다"는 "로컬 파일 읽기에 fetch를 쓰지 않는다"로 바뀌었다(404 본문 14바이트가 올라간 원인).
//   C1·C2·C4·C6의 read/size 행은 File 대역(없음·new File throw·exists throw·bytes() throw·0바이트·size≠읽은 길이)으로 만든다.
//   C7 기준선에는 expo-file-system ~58.0.14만 더한다(#145 완료 조건). 그 밖의 의존성 고정은 그대로다.
//
// 판정 기준(완료 조건 그대로):
//   - 실패하면 console에 한 줄: `[photo] upload failed at <stage>: <오류 이름>`, stage ∈ manipulate·save·read·size·upload.
//     manipulate = renderAsync, save = saveAsync, read = 파일 읽기(File 없음·열기·bytes()), size = 0바이트·5MB 초과,
//     upload = storage 업로드 오류·throw. 함수는 지금처럼 throw한다(화면이 catch해 안내를 띄운다).
//   - <오류 이름>은 Error.name(storage 오류는 그 이름·코드, size는 고정 값). message 전문은 넣지 않는다.
//   - 로그에 사진 주소(publicUrl)·파일 경로(uri·<user_id>/…)·사용자 id·토큰·이메일이 없다. 대역은 이 값들을 오류 message에 일부러 넣는다.
//   - 고르기 취소: 로그 없이 null.
//   - 로컬 파일 읽기에 fetch를 쓰지 않는다(#145): 로컬 fetch가 0·404·500을 주더라도 fetch는 0회이고 File 바이트가 올라간다.
//   - 업로드: profile-images, "<user_id>/<무작위 32자>.jpg", contentType image/jpeg, upsert false, { path, url }.
//   - 화면 문구·흐름 그대로(C-05·T-03 InlineAlert 문구).
import type { SupabaseClient } from "@supabase/supabase-js";
import { PROFILE_IMAGE_MAX_BYTES } from "@vocals/shared";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { useLayoutEffect } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ProfileSetupScreen } from "../../src/screens/signup/ProfileSetupScreen";
import { TrainerProfileEditScreen } from "../../src/screens/signup/TrainerProfileEditScreen";
import { pickAndUploadProfilePhoto } from "../../src/signup/api";
import { SignupDraftProvider, useSignupDraft } from "../../src/signup/SignupDraft";

jest.mock("expo-file-system", () => mockFileSystemModule());
jest.mock("expo-image-picker", () => mockImagePickerModule(), { virtual: true });
jest.mock("expo-image-manipulator", () => mockImageManipulatorModule(), { virtual: true });
jest.mock("expo-router", () => ({
  useRouter: () => mockS().router,
  Redirect: () => null,
  useFocusEffect: () => undefined,
}));
jest.mock("../../src/auth/AuthProvider", () => ({
  useAuth: () => ({
    client: mockS().client,
    state: { status: "signedIn", userId: mockS().userId },
    signInWithKakao: async () => ({}),
    signInWithEmail: async () => ({}),
    signOut: async () => true,
  }),
}));
jest.mock("../../src/account/AccountProvider", () => ({
  useAccount: () => ({
    account: { status: "ready", landing: "C-04", me: null },
    reload: () => undefined,
  }),
}));
jest.mock("../../src/link/LinkJoin", () => ({
  useLinkJoin: () => ({ pending: null, setPending: () => undefined }),
}));
jest.mock("../../src/data/trainerProfile", () => ({
  loadProfileEditForm: async () => ({
    profile: {
      display_name: "큐에이트레이너",
      career: null,
      bio: null,
      lesson_place: null,
      region_id: null,
      listed: true,
    },
    genreIds: [],
    photoUrl: mockS().oldPhotoUrl,
    regions: [],
    genres: [],
  }),
  saveTrainerProfile: async () => {
    mockS().saves += 1;
  },
}));

// ---------------------------------------------------------------------------
// 대역 상태
// ---------------------------------------------------------------------------

const USER_ID = "8f0c1a2b-1380-4c38-9e13-138138138138";
const EMAIL = "qa138@example.com";
const TOKEN = "eyJhbGciOiJIUzI1NiJ9.qa138-access-token";
const SUPABASE_URL = "https://qa138proj.supabase.co";
const PICKED_URI = "file:///data/user/0/host.exp.exponent/cache/ImagePicker/qa138-picked.jpeg";
const SAVED_URI = "file:///data/user/0/host.exp.exponent/cache/ImageManipulator/qa138-saved.jpg";
const BUCKET = "profile-images";

type Stage = "manipulate" | "save" | "read" | "size" | "upload";
const STAGES: Stage[] = ["manipulate", "save", "read", "size", "upload"];

/**
 * 로컬 파일(expo-file-system File) 대역의 동작.
 * bytes: 있는 파일. size는 File.size(없으면 length), length는 bytes()가 주는 바이트 수, offset은 bytes()가 주는
 *   Uint8Array가 더 큰 버퍼 안에서 시작하는 위치(뒤에 남는 바이트가 함께 올라가면 안 된다).
 */
type ReadMode =
  | { kind: "bytes"; length: number; size?: number; offset?: number }
  | { kind: "missing" }
  | { kind: "ctor-throws" }
  | { kind: "exists-throws" }
  | { kind: "bytes-throws"; error?: unknown };

type UploadMode = "ok" | "error" | "throws";

interface UploadCall {
  bucket: string;
  path: string;
  body: unknown;
  options: Record<string, unknown> | undefined;
}

interface Doubles {
  userId: string;
  canceled: boolean;
  renderFails: boolean;
  saveFails: boolean;
  read: ReadMode;
  uploadMode: UploadMode;
  uploads: UploadCall[];
  removes: string[][];
  /** 전역 fetch로 간 모든 주소(로컬 파일 읽기에 fetch를 쓰면 여기 쌓인다) */
  fetchUrls: string[];
  /** 로컬 fetch 대역이 줄 상태(0·404·500). 본문은 늘 "File not found"(14바이트, 실기기) */
  localFetchStatus: number;
  /** new File(...)로 연 주소 */
  opened: string[];
  /** File.bytes()·bytesSync()·arrayBuffer()·open()으로 내용을 읽은 횟수 */
  contentReads: number;
  /** 마지막으로 읽힌 파일 바이트(올라간 본문과 비교) */
  lastBytes: Uint8Array | null;
  saves: number;
  oldPhotoUrl: string | null;
  client: SupabaseClient;
  router: Record<string, unknown>;
}

function mockS(): Doubles {
  const g = globalThis as unknown as { __qa138?: Doubles };
  if (!g.__qa138) g.__qa138 = freshDoubles();
  return g.__qa138;
}

function publicUrlOf(path: string) {
  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`;
}

/** 오류 message에 일부러 개인정보를 넣는다(로그에 message가 들어가면 걸린다) */
function leakyMessage(what: string) {
  return `${what} ${SAVED_URI} ${PICKED_URI} ${USER_ID}/abc.jpg ${EMAIL} ${TOKEN}`;
}

class ManipulatorRenderError extends Error {
  constructor() {
    super(leakyMessage("render failed"));
    this.name = "ManipulatorRenderError";
  }
}
class ManipulatorSaveError extends Error {
  constructor() {
    super(leakyMessage("save failed"));
    this.name = "ManipulatorSaveError";
  }
}

function freshDoubles(): Doubles {
  const s = {
    userId: USER_ID,
    canceled: false,
    renderFails: false,
    saveFails: false,
    read: { kind: "bytes", length: 8 },
    uploadMode: "ok",
    uploads: [],
    removes: [],
    fetchUrls: [],
    localFetchStatus: 404,
    opened: [],
    contentReads: 0,
    lastBytes: null,
    saves: 0,
    oldPhotoUrl: null,
    router: {
      push: () => undefined,
      replace: () => undefined,
      back: () => undefined,
      canGoBack: () => false,
      dismissTo: () => undefined,
    },
  } as unknown as Doubles;
  s.client = {
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, body: unknown, options?: Record<string, unknown>) => {
          s.uploads.push({ bucket, path, body, options });
          if (s.uploadMode === "throws")
            throw new TypeError(leakyMessage("Network request failed"));
          if (s.uploadMode === "error") {
            return {
              data: null,
              error: Object.assign(new Error(leakyMessage("new row violates row-level security")), {
                name: "StorageApiError",
                status: 403,
                statusCode: "403",
              }),
            };
          }
          return { data: { path, id: "obj-1", fullPath: `${bucket}/${path}` }, error: null };
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: publicUrlOf(path) } }),
        remove: async (paths: string[]) => {
          s.removes.push(paths);
          return { data: [], error: null };
        },
      }),
    },
    auth: {},
  } as unknown as SupabaseClient;
  return s;
}

function mockImagePickerModule() {
  const granted = { status: "granted", granted: true, canAskAgain: true, expires: "never" };
  return {
    requestMediaLibraryPermissionsAsync: async () => granted,
    getMediaLibraryPermissionsAsync: async () => granted,
    launchImageLibraryAsync: async () => {
      if (mockS().canceled) return { canceled: true, assets: null };
      return {
        canceled: false,
        assets: [
          {
            uri: PICKED_URI,
            width: 3024,
            height: 4032,
            mimeType: "image/jpeg",
            fileName: "IMG_0138.JPG",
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
  const saved = () => ({ uri: SAVED_URI, width: 768, height: 1024 });
  const render = async () => {
    if (mockS().renderFails) throw new ManipulatorRenderError();
    return {
      width: 768,
      height: 1024,
      saveAsync: async () => {
        if (mockS().saveFails) throw new ManipulatorSaveError();
        return saved();
      },
    };
  };
  const context = {
    resize: () => context,
    rotate: () => context,
    crop: () => context,
    reset: () => context,
    renderAsync: render,
  };
  return {
    SaveFormat: { JPEG: "jpeg", PNG: "png", WEBP: "webp" },
    ImageManipulator: { manipulate: () => context },
    useImageManipulator: () => context,
  };
}

/** 파일 바이트: JPEG 머리 + 위치마다 다른 값(내용이 바뀌거나 밀리면 드러난다) */
function fileBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) out[i] = (i * 37 + 11) & 0xff;
  if (length >= 4) out.set([0xff, 0xd8, 0xff, 0xe0]);
  return out;
}

/**
 * expo-file-system 대역(#145). File은 mockS().read를 보고 답한다.
 * 구현이 어떤 읽기를 쓰든 같은 바이트가 나오게 bytes()·bytesSync()·arrayBuffer()·open()을 둔다.
 */
function mockFileSystemModule() {
  const content = (): Uint8Array => {
    const s = mockS();
    const mode = s.read;
    s.contentReads += 1;
    if (mode.kind === "bytes-throws") {
      throw mode.error === undefined
        ? new TypeError(leakyMessage("Network request failed"))
        : mode.error;
    }
    if (mode.kind !== "bytes") throw new Error(leakyMessage("QA 대역: 파일이 없다"));
    const data = fileBytes(mode.length);
    const offset = mode.offset ?? 0;
    let view = data;
    if (offset > 0) {
      // 앞뒤에 다른 바이트가 붙은 큰 버퍼 안의 한 범위
      const big = new Uint8Array(offset + mode.length + 16).fill(0x5a);
      big.set(data, offset);
      view = big.subarray(offset, offset + mode.length);
    }
    s.lastBytes = data;
    return view;
  };
  class File {
    readonly uri: string;
    constructor(...parts: unknown[]) {
      const uri = parts
        .map((p) => (typeof p === "string" ? p : String((p as { uri?: string })?.uri ?? p)))
        .join("/");
      if (mockS().read.kind === "ctor-throws") throw new TypeError(leakyMessage("Invalid URI"));
      this.uri = uri;
      mockS().opened.push(uri);
    }
    get exists(): boolean {
      const mode = mockS().read;
      if (mode.kind === "exists-throws") throw new TypeError(leakyMessage("exists"));
      return mode.kind === "bytes" || mode.kind === "bytes-throws";
    }
    get size(): number {
      const mode = mockS().read;
      if (mode.kind === "bytes") return mode.size ?? mode.length;
      if (mode.kind === "bytes-throws") return 8;
      return 0;
    }
    get type(): string {
      return "image/jpeg";
    }
    async bytes(): Promise<Uint8Array> {
      return content();
    }
    bytesSync(): Uint8Array {
      return content();
    }
    async arrayBuffer(): Promise<ArrayBuffer> {
      const v = content();
      return v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) as ArrayBuffer;
    }
    open() {
      const data = content();
      const handle = {
        offset: 0 as number | null,
        size: data.byteLength as number | null,
        async readBytes(n: number) {
          const from = handle.offset ?? 0;
          const chunk = data.slice(from, Math.min(from + n, data.byteLength));
          handle.offset = from + chunk.byteLength;
          return chunk;
        },
        close() {
          handle.offset = null;
        },
      };
      return handle;
    }
  }
  return {
    File,
    Paths: { cache: { uri: "file:///qa138/cache" }, document: { uri: "file:///qa138/doc" } },
  };
}

/**
 * 전역 fetch 대역. 로컬 주소(file:·content:)에는 실기기(#145)처럼 상태 localFetchStatus + 본문 "File not found"(14바이트).
 * 로컬 파일 읽기에 fetch를 쓰면 fetchUrls에 남고, 그 14바이트가 올라가면 본문 비교에서 걸린다.
 */
function installFileFetch() {
  globalThis.fetch = (async (input: unknown) => {
    const url =
      typeof input === "string" ? input : String((input as { url?: string })?.url ?? input);
    const s = mockS();
    s.fetchUrls.push(url);
    if (!/^(file|content):/.test(url)) throw new TypeError("QA 대역: 외부 주소");
    const body = new TextEncoder().encode("File not found");
    const buffer = body.buffer.slice(0) as ArrayBuffer;
    const blob = {
      size: body.byteLength,
      type: "text/plain",
      arrayBuffer: async () => buffer,
      slice: () => blob,
    };
    const status = s.localFetchStatus;
    return {
      ok: status >= 200 && status < 300,
      status,
      url,
      headers: { get: () => null },
      arrayBuffer: async () => buffer,
      blob: async () => blob,
      text: async () => "File not found",
    } as unknown as Response;
  }) as typeof fetch;
}

/** 올린 본문이 파일 바이트와 같은지(길이·내용) */
function bodyBytes(body: unknown): Uint8Array | null {
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (ArrayBuffer.isView(body))
    return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
  return null;
}

// ---------------------------------------------------------------------------
// 실패 단계 만들기 · 로그 읽기
// ---------------------------------------------------------------------------

function failAt(stage: Stage) {
  const s = mockS();
  if (stage === "manipulate") s.renderFails = true;
  if (stage === "save") s.saveFails = true;
  if (stage === "read") s.read = { kind: "bytes-throws" };
  if (stage === "size") s.read = { kind: "bytes", length: 0 };
  if (stage === "upload") s.uploadMode = "error";
}

const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug"] as const;
let consoleSpies: jest.SpyInstance[] = [];

function allConsoleLines(): string[] {
  return consoleSpies.flatMap((spy) =>
    spy.mock.calls.map((args: unknown[]) =>
      args
        .map((a) =>
          typeof a === "string"
            ? a
            : a instanceof Error
              ? `${a.name}: ${a.message}`
              : JSON.stringify(a),
        )
        .join(" "),
    ),
  );
}
const photoLines = () => allConsoleLines().filter((l) => l.includes("[photo]"));

const LINE = /^\[photo\] upload failed at (manipulate|save|read|size|upload): (.+)$/;

/** 로그에 들어가면 안 되는 값(완료 조건 NFR-04) */
const FORBIDDEN = [
  USER_ID,
  `${USER_ID}/`,
  PICKED_URI,
  SAVED_URI,
  "file://",
  SUPABASE_URL,
  "/storage/v1/object/public/",
  EMAIL,
  TOKEN,
  "eyJ",
  "Network request failed",
  "row-level security",
  "render failed",
  "save failed",
];

function expectClean(lines: string[]) {
  for (const line of lines) {
    for (const bad of FORBIDDEN) expect(line).not.toContain(bad);
  }
}

async function runPick() {
  let started = 0;
  const outcome = await pickAndUploadProfilePhoto(mockS().client, USER_ID, () => {
    started += 1;
  }).then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  return { outcome, started };
}

const realFetch = globalThis.fetch;
beforeEach(() => {
  (globalThis as unknown as { __qa138?: Doubles }).__qa138 = freshDoubles();
  installFileFetch();
  consoleSpies = CONSOLE_METHODS.map((m) =>
    jest.spyOn(console, m).mockImplementation(() => undefined),
  );
});
afterEach(() => {
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

jest.setTimeout(30_000);

// ===========================================================================
// C1 실패 단계 로그 (함수)
// ===========================================================================

describe("#138 C1 실패 단계 한 줄 로그 — AUTH-06 NFR-04 (api.ts pickAndUploadProfilePhoto)", () => {
  it.each(STAGES)(
    "AUTH-06 %s 단계에서 실패하면 throw하고, console에 `[photo] upload failed at <그 단계>: …` 한 줄만 남는다",
    async (stage) => {
      failAt(stage);
      const { outcome } = await runPick();
      expect(outcome.ok).toBe(false);
      const lines = allConsoleLines();
      expect(lines).toHaveLength(1);
      expect(lines[0]).not.toContain("\n");
      const m = LINE.exec(lines[0] ?? "");
      expect(m).not.toBeNull();
      expect(m?.[1]).toBe(stage);
    },
  );

  it("AUTH-06 단계 구분: 줄이기(renderAsync)=manipulate, 저장(saveAsync)=save — 앞 단계가 실패하면 파일 읽기·업로드를 하지 않는다", async () => {
    failAt("manipulate");
    await runPick();
    expect(photoLines()[0]).toMatch(/^\[photo\] upload failed at manipulate: /);
    expect(mockS().fetchUrls).toHaveLength(0);
    expect(mockS().contentReads).toBe(0);
    expect(mockS().uploads).toHaveLength(0);

    (globalThis as unknown as { __qa138?: Doubles }).__qa138 = freshDoubles();
    installFileFetch();
    consoleSpies.forEach((s) => s.mockClear());
    failAt("save");
    await runPick();
    expect(photoLines()[0]).toMatch(/^\[photo\] upload failed at save: /);
    expect(mockS().fetchUrls).toHaveLength(0);
    expect(mockS().contentReads).toBe(0);
    expect(mockS().uploads).toHaveLength(0);
  });

  it.each([
    ["new File(uri)가 throw", { kind: "ctor-throws" } as ReadMode],
    ["파일 없음(exists false)", { kind: "missing" } as ReadMode],
    ["exists 확인이 throw", { kind: "exists-throws" } as ReadMode],
    ["내용 읽기(bytes())가 throw", { kind: "bytes-throws" } as ReadMode],
  ])(
    "AUTH-06 파일 읽기 실패(%s)는 read 단계이고 업로드하지 않는다(fetch로 대신 읽지 않는다)",
    async (_name, mode) => {
      mockS().read = mode;
      const { outcome } = await runPick();
      expect(outcome.ok).toBe(false);
      expect(photoLines()).toHaveLength(1);
      expect(photoLines()[0]).toMatch(/^\[photo\] upload failed at read: /);
      expect(mockS().uploads).toHaveLength(0);
      expect(mockS().fetchUrls).toHaveLength(0);
    },
  );

  it("AUTH-06 storage 업로드가 throw해도 upload 단계다", async () => {
    mockS().uploadMode = "throws";
    const { outcome } = await runPick();
    expect(outcome.ok).toBe(false);
    expect(photoLines()).toHaveLength(1);
    expect(photoLines()[0]).toMatch(/^\[photo\] upload failed at upload: /);
  });
});

// ===========================================================================
// C2 오류 이름 · 개인정보 없음
// ===========================================================================

describe("#138 C2 <오류 이름>은 종류만, 개인정보 없음 — NFR-04", () => {
  it.each([
    ["manipulate", "ManipulatorRenderError"],
    ["save", "ManipulatorSaveError"],
    ["read", "TypeError"],
  ] as const)(
    "NFR-04 %s 실패: <오류 이름>은 Error.name(%s)이고 message 전문이 없다",
    async (stage, name) => {
      failAt(stage);
      await runPick();
      const m = LINE.exec(photoLines()[0] ?? "");
      expect(m?.[1]).toBe(stage);
      expect(m?.[2]).toBe(name);
    },
  );

  it("NFR-04 storage 업로드 오류: <오류 이름>은 그 오류의 이름·코드(StorageApiError 또는 403)이고 message 전문이 없다", async () => {
    failAt("upload");
    await runPick();
    const m = LINE.exec(photoLines()[0] ?? "");
    expect(m?.[1]).toBe("upload");
    const kind = m?.[2] ?? "";
    expect(kind.includes("StorageApiError") || kind.includes("403")).toBe(true);
    expect(kind.length).toBeLessThanOrEqual(40);
  });

  it.each([
    ["0바이트", 0],
    ["5MB 초과(최대+1바이트)", PROFILE_IMAGE_MAX_BYTES + 1],
  ])("NFR-04 size 실패(%s): <오류 이름>은 고정 값(바이트 수 없음)이다", async (_name, length) => {
    mockS().read = { kind: "bytes", length };
    await runPick();
    const m = LINE.exec(photoLines()[0] ?? "");
    expect(m?.[1]).toBe("size");
    expect(m?.[2]).toMatch(/^[A-Za-z_]+$/);
  });

  it.each([...STAGES, "upload-throws" as const, "read-missing" as const, "read-ctor" as const])(
    "NFR-04 %s 실패 로그에 사진 주소·파일 경로·사용자 id·토큰·이메일·오류 message가 없다",
    async (stage) => {
      if (stage === "upload-throws") mockS().uploadMode = "throws";
      else if (stage === "read-missing") mockS().read = { kind: "missing" };
      else if (stage === "read-ctor") mockS().read = { kind: "ctor-throws" };
      else failAt(stage);
      await runPick();
      expect(photoLines()).toHaveLength(1);
      expectClean(allConsoleLines());
    },
  );
});

// ===========================================================================
// C3 취소
// ===========================================================================

describe("#138 C3 고르기 취소 — AUTH-06", () => {
  it("AUTH-06 사진 고르기를 취소하면 로그 없이 null이고, 업로드 시작을 알리지 않으며 파일을 읽거나 올리지 않는다", async () => {
    mockS().canceled = true;
    const { outcome, started } = await runPick();
    expect(outcome).toEqual({ ok: true, value: null });
    expect(started).toBe(0);
    expect(allConsoleLines()).toHaveLength(0);
    expect(mockS().fetchUrls).toHaveLength(0);
    expect(mockS().opened).toHaveLength(0);
    expect(mockS().uploads).toHaveLength(0);
  });
});

// ===========================================================================
// C4 로컬 파일 읽기 — #145: expo-file-system File로 읽고 fetch를 쓰지 않는다
// ===========================================================================

describe("#138 C4 로컬 파일 읽기 — AUTH-06 (#145: File로 읽고 로컬 fetch 없음)", () => {
  it.each([
    ["로컬 fetch가 상태 0(Android 로컬 파일)", 0],
    ["로컬 fetch가 404 File not found(실기기 #145)", 404],
    ["로컬 fetch가 500", 500],
  ])(
    "AUTH-06 %s이어도 fetch를 부르지 않고 File 바이트(길이·내용)를 올리고 { path, url }을 돌려준다(로그 없음)",
    async (_name, status) => {
      mockS().localFetchStatus = status;
      const { outcome } = await runPick();
      expect(outcome.ok).toBe(true);
      expect(mockS().fetchUrls).toHaveLength(0);
      expect(mockS().uploads).toHaveLength(1);
      expect(bodyBytes(mockS().uploads[0]!.body)).toEqual(fileBytes(8));
      expect(photoLines()).toHaveLength(0);
    },
  );

  it("AUTH-06 경계값: 1바이트 파일은 그 1바이트를 올린다", async () => {
    mockS().read = { kind: "bytes", length: 1 };
    const { outcome } = await runPick();
    expect(outcome.ok).toBe(true);
    expect(mockS().uploads).toHaveLength(1);
    expect(bodyBytes(mockS().uploads[0]!.body)).toEqual(fileBytes(1));
  });

  it("AUTH-06 읽는 주소는 줄여 저장한 파일(saveAsync의 uri)이다 — new File로 연 주소", async () => {
    await runPick();
    expect(mockS().opened.length).toBeGreaterThanOrEqual(1);
    for (const uri of mockS().opened) expect(uri).toBe(SAVED_URI);
    expect(mockS().opened).not.toContain(PICKED_URI);
  });

  it("AUTH-06 파일이 0바이트면 실패(stage size)이고 서버에 올리지 않는다", async () => {
    mockS().read = { kind: "bytes", length: 0 };
    const { outcome } = await runPick();
    expect(outcome.ok).toBe(false);
    expect(photoLines()).toHaveLength(1);
    expect(photoLines()[0]).toMatch(/^\[photo\] upload failed at size: /);
    expect(mockS().uploads).toHaveLength(0);
  });

  it("AUTH-06 경계값: 정확히 최대 크기(PROFILE_IMAGE_MAX_BYTES)는 올리고, 1바이트 넘으면 size 실패로 올리지 않는다", async () => {
    mockS().read = { kind: "bytes", length: PROFILE_IMAGE_MAX_BYTES };
    expect((await runPick()).outcome.ok).toBe(true);
    expect(mockS().uploads).toHaveLength(1);
    expect(bodyBytes(mockS().uploads[0]!.body)?.byteLength).toBe(PROFILE_IMAGE_MAX_BYTES);

    (globalThis as unknown as { __qa138?: Doubles }).__qa138 = freshDoubles();
    installFileFetch();
    mockS().read = { kind: "bytes", length: PROFILE_IMAGE_MAX_BYTES + 1 };
    expect((await runPick()).outcome.ok).toBe(false);
    expect(mockS().uploads).toHaveLength(0);
    expect(photoLines().at(-1)).toMatch(/^\[photo\] upload failed at size: /);
  });

  it('AUTH-06 "File not found"(14바이트) 같은 오류 글자가 올라가는 길이 없다: 업로드 본문에 그 글자가 없다', async () => {
    await runPick();
    const body = bodyBytes(mockS().uploads[0]!.body);
    expect(body).not.toBeNull();
    expect(Buffer.from(body!).toString("latin1")).not.toContain("File not found");
    expect(body!.byteLength).not.toBe(14);
  });
});

// ===========================================================================
// C5 업로드 계약 그대로
// ===========================================================================

function bodyLength(body: unknown): number {
  if (body instanceof ArrayBuffer) return body.byteLength;
  if (ArrayBuffer.isView(body)) return body.byteLength;
  const size = (body as { size?: unknown })?.size;
  return typeof size === "number" ? size : -1;
}

describe("#138 C5 업로드는 지금처럼 — AUTH-06", () => {
  it("AUTH-06 profile-images 버킷의 '<user_id>/<무작위 32자>.jpg'에 image/jpeg, upsert false로 한 번 올리고 { path, url(공개 주소) }을 돌려준다", async () => {
    const { outcome, started } = await runPick();
    expect(started).toBe(1);
    expect(outcome.ok).toBe(true);
    const ups = mockS().uploads;
    expect(ups).toHaveLength(1);
    const up = ups[0]!;
    expect(up.bucket).toBe(BUCKET);
    expect(up.path).toMatch(new RegExp(`^${USER_ID}/[0-9a-f]{32}\\.jpg$`));
    expect(up.options).toEqual(
      expect.objectContaining({ contentType: "image/jpeg", upsert: false }),
    );
    expect(bodyLength(up.body)).toBe(8);
    expect(bodyBytes(up.body)).toEqual(fileBytes(8));
    expect(outcome.ok && outcome.value).toEqual({ path: up.path, url: publicUrlOf(up.path) });
  });

  it("NFR-04 성공하면 실패 로그가 없고, 어떤 console 출력에도 사진 주소·경로·사용자 id가 없다", async () => {
    await runPick();
    expect(photoLines().filter((l) => l.includes("failed"))).toHaveLength(0);
    expectClean(allConsoleLines());
  });
});

// ===========================================================================
// C6 화면 문구·흐름 그대로 (C-05, T-03)
// ===========================================================================

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};
const C05_ALERT = "사진을 올리지 못했어요. 다시 고르거나 사진 없이 시작해 주세요.";
const T03_ALERT = "사진을 올리지 못했어요. 다시 골라 주세요. 지금 사진은 그대로예요.";

async function renderC05() {
  function Seed() {
    const { draft, update } = useSignupDraft();
    useLayoutEffect(() => {
      if (draft.role === null) update({ role: "student", nickname: "사진고래" });
    }, [draft.role, update]);
    return draft.role === null ? null : <ProfileSetupScreen />;
  }
  return await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <SignupDraftProvider>
        <Seed />
      </SignupDraftProvider>
    </SafeAreaProvider>,
  );
}

async function renderT03() {
  return await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <TrainerProfileEditScreen userId={USER_ID} />
    </SafeAreaProvider>,
  );
}

async function pressPhoto(label: RegExp) {
  const button = await screen.findByRole("button", { name: label });
  await act(async () => {
    fireEvent.press(button);
  });
}

describe("#138 C6 화면 문구·흐름 그대로 — AUTH-06 (screens C-05, T-03)", () => {
  it.each(STAGES)(
    "AUTH-06 C-05: %s 단계에서 실패하면 지금 문구의 안내가 보이고, 닉네임·[완료]가 그대로이며 사진은 비어 있다. 로그는 그 단계 한 줄",
    async (stage) => {
      failAt(stage);
      await renderC05();
      await pressPhoto(/프로필 사진 고르기/);
      expect(await screen.findByText(C05_ALERT)).toBeTruthy();
      expect(screen.getByDisplayValue("사진고래")).toBeTruthy();
      expect(screen.getByRole("button", { name: /완료/ })).toBeTruthy();
      // 사진이 없으므로 여전히 "고르기"(실패한 파일은 쓰지 않는다)
      expect(screen.getByRole("button", { name: /프로필 사진 고르기/ })).toBeTruthy();
      expect(mockS().removes).toHaveLength(0);
      const lines = photoLines();
      expect(lines).toHaveLength(1);
      expect(LINE.exec(lines[0] ?? "")?.[1]).toBe(stage);
      expectClean(lines);
    },
  );

  it("AUTH-06 C-05: 로컬 fetch가 404 File not found를 주는 기기에서도(#145 실기기 재현) File 바이트가 올라가 안내가 없고 사진이 들어간다", async () => {
    mockS().localFetchStatus = 404;
    await renderC05();
    await pressPhoto(/프로필 사진 고르기/);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /프로필 사진 바꾸기/ })).toBeTruthy(),
    );
    expect(screen.queryByText(C05_ALERT)).toBeNull();
    expect(mockS().uploads).toHaveLength(1);
    expect(bodyBytes(mockS().uploads[0]!.body)).toEqual(fileBytes(8));
    expect(mockS().fetchUrls).toHaveLength(0);
  });

  it("AUTH-06 C-05: 취소하면 안내도 로그도 없다", async () => {
    mockS().canceled = true;
    await renderC05();
    await pressPhoto(/프로필 사진 고르기/);
    expect(screen.queryByText(C05_ALERT)).toBeNull();
    expect(photoLines()).toHaveLength(0);
  });

  it.each(STAGES)(
    "AUTH-06 T-03: %s 단계에서 실패하면 지금 문구의 안내가 보이고 지금 사진이 그대로다(저장·지우기 없음). 로그는 그 단계 한 줄",
    async (stage) => {
      const oldPath = `${USER_ID}/old-photo.jpg`;
      mockS().oldPhotoUrl = publicUrlOf(oldPath);
      failAt(stage);
      await renderT03();
      await pressPhoto(/프로필 사진 바꾸기/);
      expect(await screen.findByText(T03_ALERT)).toBeTruthy();
      expect(screen.getByRole("button", { name: /프로필 사진 바꾸기/ })).toBeTruthy();
      expect(screen.getByDisplayValue("큐에이트레이너")).toBeTruthy();
      expect(mockS().removes).toHaveLength(0);
      expect(mockS().saves).toBe(0);
      const lines = photoLines();
      expect(lines).toHaveLength(1);
      expect(LINE.exec(lines[0] ?? "")?.[1]).toBe(stage);
      expectClean(lines);
    },
  );
});

// ===========================================================================
// C7 의존성 그대로
// ===========================================================================

describe("#138 C7 의존성 — AUTH-06", () => {
  it("AUTH-06 apps/mobile/package.json 의존성이 기준선과 같다: 추가·제거·메이저 변경 없음(#145의 expo-file-system ~58.0.14 하나만 더해짐, #150·#155 줄은 각 테스트가 봄)", () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, "..", "..", "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    // #150(2026-12-21 팀장 결정)으로 react-native-compressor 한 줄이 더해진다. 그 줄은 150-compress.test.ts가 본다(QA)
    const deps = { ...(pkg.dependencies ?? {}) };
    delete deps["react-native-compressor"];
    // #155(2026-12-21 팀장 결정 (3))으로 expo-dev-client 한 줄이 더해진다. 그 줄은 155-dev-build.test.ts가 본다(QA)
    delete deps["expo-dev-client"];
    // #164(2026-12-22 팀장 결정 T1 A)으로 expo-updates 한 줄이 더해진다. 그 줄은 164-pilot-build.test.ts가 본다(QA)
    delete deps["expo-updates"];
    // #192(2026-12-28, 이슈 #192 범위)으로 react-native-web 한 줄이 더해진다. 그 버전은 192-web-static.test.ts가 본다(QA)
    delete deps["react-native-web"];
    // #195(2027-01-01, 이슈 #195 범위: wrangler는 의존성이든 npx든 개발 판단)으로 devDependencies에 wrangler 한 줄이 더해질 수 있다. 그 줄은 195-web-deploy.test.ts가 본다(QA)
    const devDeps = { ...(pkg.devDependencies ?? {}) };
    delete devDeps["wrangler"];
    expect({ dependencies: deps, devDependencies: devDeps }).toEqual(BASELINE_DEPS);
  });
});

// 2026-12-15 origin/main(a4d8db4) apps/mobile/package.json 그대로(QA가 복사, 이 이슈에서 바뀌면 안 된다).
// 2026-12-19 #145 완료 조건에 따라 expo-file-system ~58.0.14 한 줄만 더했다(QA). 그 밖의 줄은 바꾸지 않는다.
// 2026-12-21 #150: react-native-compressor는 비교에서 빼고 150-compress.test.ts가 본다(QA). 이 표는 그대로.
const BASELINE_DEPS = {
  dependencies: {
    "@expo-google-fonts/noto-sans-kr": "^0.4.4",
    "@expo/log-box": "^58.0.15",
    "@expo/metro-runtime": "~58.0.17",
    "@expo/vector-icons": "^15.1.1",
    "@noble/ciphers": "^1.3.0",
    "@react-native-async-storage/async-storage": "2.2.0",
    "@react-native-community/datetimepicker": "9.2.1",
    "@supabase/supabase-js": "^2.119.2",
    "@vocals/shared": "workspace:*",
    expo: "~58.0.26",
    "expo-auth-session": "~58.0.19",
    "expo-clipboard": "~58.0.4",
    "expo-constants": "~58.0.16",
    "expo-crypto": "~58.0.8",
    "expo-device": "~58.0.5",
    "expo-file-system": "~58.0.14",
    "expo-font": "~58.0.12",
    "expo-image-manipulator": "~58.0.16",
    "expo-image-picker": "~58.0.10",
    "expo-linking": "~58.0.17",
    "expo-notifications": "~58.1.11",
    "expo-router": "~58.0.32",
    "expo-secure-store": "~58.0.3",
    "expo-splash-screen": "~58.0.14",
    "expo-status-bar": "~58.0.5",
    "expo-video": "~58.0.14",
    "expo-web-browser": "~58.1.0",
    react: "19.3.0",
    "react-dom": "19.3.0",
    "react-native": "0.88.1",
    "react-native-safe-area-context": "~5.11.1",
    "react-native-screens": "~4.30.1",
  },
  devDependencies: {
    "@expo/ngrok": "^4.1.0",
    "@testing-library/react-native": "^14.1.0",
    "@types/jest": "^30.0.0",
    "@types/react": "~19.3.0",
    jest: "^30.5.2",
    "jest-expo": "~58.0.15",
    "test-renderer": "^1.3.1",
    yaml: "^1.10.3",
  },
};

// ===========================================================================
// C8 QA 판정 보강(개발 뒤, #145로 갱신): File.size·읽은 바이트 수 이중 검사, bytes() 실패 종류, 단계 밖 throw
// ===========================================================================

function lineOf(): { stage: string; kind: string } | null {
  const m = LINE.exec(photoLines()[0] ?? "");
  return m ? { stage: m[1]!, kind: m[2]! } : null;
}

describe("#138 C8 크기는 File.size와 읽은 바이트 수로 두 번 검사한다 — AUTH-06 (#145)", () => {
  it("AUTH-06 경계값: File.size가 0이면 내용을 읽지 않고 size 실패, 올리지 않는다", async () => {
    mockS().read = { kind: "bytes", length: 8, size: 0 };
    const { outcome } = await runPick();
    expect(outcome.ok).toBe(false);
    expect(mockS().contentReads).toBe(0);
    expect(lineOf()?.stage).toBe("size");
    expect(mockS().uploads).toHaveLength(0);
  });

  it("AUTH-06 경계값: File.size가 최대+1이면 내용을 읽지 않고 size 실패", async () => {
    mockS().read = { kind: "bytes", length: 8, size: PROFILE_IMAGE_MAX_BYTES + 1 };
    const { outcome } = await runPick();
    expect(outcome.ok).toBe(false);
    expect(mockS().contentReads).toBe(0);
    expect(lineOf()?.stage).toBe("size");
    expect(mockS().uploads).toHaveLength(0);
  });

  it("AUTH-06 경계값: File.size는 1바이트 이상인데 읽은 바이트가 0이면 size 실패, 올리지 않는다", async () => {
    mockS().read = { kind: "bytes", length: 0, size: 8 };
    const { outcome } = await runPick();
    expect(outcome.ok).toBe(false);
    expect(lineOf()?.stage).toBe("size");
    expect(mockS().uploads).toHaveLength(0);
  });

  it("AUTH-06 경계값: File.size는 정상이어도 읽은 바이트가 최대+1이면 size 실패", async () => {
    mockS().read = { kind: "bytes", length: PROFILE_IMAGE_MAX_BYTES + 1, size: 8 };
    const { outcome } = await runPick();
    expect(outcome.ok).toBe(false);
    expect(lineOf()?.stage).toBe("size");
    expect(mockS().uploads).toHaveLength(0);
  });

  it("AUTH-06 경계값: File.size가 정확히 최대이고 읽은 바이트도 최대면 올린다", async () => {
    mockS().read = {
      kind: "bytes",
      length: PROFILE_IMAGE_MAX_BYTES,
      size: PROFILE_IMAGE_MAX_BYTES,
    };
    const { outcome } = await runPick();
    expect(outcome.ok).toBe(true);
    expect(mockS().uploads).toHaveLength(1);
  });

  it("AUTH-06 읽은 바이트가 큰 버퍼의 한 범위(Uint8Array view)여도 그 범위만 올린다(앞뒤 바이트가 섞이지 않는다)", async () => {
    mockS().read = { kind: "bytes", length: 8, offset: 5 };
    const { outcome } = await runPick();
    expect(outcome.ok).toBe(true);
    const body = bodyBytes(mockS().uploads[0]!.body);
    expect(body).toEqual(fileBytes(8));
    expect(mockS().uploads[0]!.body).toBeInstanceOf(ArrayBuffer);
    expect((mockS().uploads[0]!.body as ArrayBuffer).byteLength).toBe(8);
  });
});

describe("#138 C8 내용 읽기(bytes()) 실패는 read 단계, 오류 종류만 — AUTH-06 NFR-04 (#145)", () => {
  it.each([
    [
      "NotReadableError",
      Object.assign(new Error(leakyMessage("read")), { name: "NotReadableError" }),
      "NotReadableError",
    ],
    ["이름 없는 Error", new Error(leakyMessage("read")), "Error"],
    ["Error가 아닌 문자열(경로 포함)", `${SAVED_URI} ${USER_ID}`, "unknown"],
    ["TypeError", new TypeError(leakyMessage("read")), "TypeError"],
  ] as const)(
    "AUTH-06 NFR-04 bytes()가 %s로 reject하면 read 단계, 종류만 남고 올리지 않는다",
    async (_name, error, kind) => {
      mockS().read = { kind: "bytes-throws", error };
      const { outcome } = await runPick();
      expect(outcome.ok).toBe(false);
      expect(photoLines()).toHaveLength(1);
      expect(lineOf()).toEqual({ stage: "read", kind });
      expect(mockS().uploads).toHaveLength(0);
      expect(mockS().fetchUrls).toHaveLength(0);
      expectClean(allConsoleLines());
    },
  );

  it("AUTH-06 NFR-04 파일 없음(exists false)은 read 단계이고 종류는 고정 값(경로 없음)이다", async () => {
    mockS().read = { kind: "missing" };
    const { outcome } = await runPick();
    expect(outcome.ok).toBe(false);
    expect(lineOf()?.stage).toBe("read");
    expect(lineOf()?.kind).toMatch(/^[A-Za-z_]+$/);
    expect(mockS().contentReads).toBe(0);
    expectClean(allConsoleLines());
  });
});

describe("#138 C8 단계 밖 throw는 upload로 분류하고 오류 종류만 남긴다 — AUTH-06 NFR-04", () => {
  function withStorage(patch: Record<string, unknown>) {
    const s = mockS();
    const original = s.client.storage.from.bind(s.client.storage);
    (s.client.storage as unknown as { from: unknown }).from = (bucket: string) => ({
      ...original(bucket),
      ...patch,
    });
  }

  it("AUTH-06 NFR-04 공개 주소 만들기(getPublicUrl)가 throw하면 upload 단계 한 줄이고 throw한다(주소·경로 없음)", async () => {
    withStorage({
      getPublicUrl: () => {
        throw new Error(leakyMessage("public url"));
      },
    });
    const { outcome } = await runPick();
    expect(outcome.ok).toBe(false);
    expect(photoLines()).toHaveLength(1);
    expect(lineOf()).toEqual({ stage: "upload", kind: "Error" });
    expectClean(allConsoleLines());
  });

  it.each([
    [
      "이름이 Error이고 statusCode만 있는 storage 오류",
      Object.assign(new Error(leakyMessage("x")), { statusCode: "413" }),
      "413",
    ],
    ["Error가 아닌 문자열(경로 포함)", `${SAVED_URI} ${USER_ID}`, "unknown"],
    [
      "이름에 경로·공백·기호가 섞인 오류",
      Object.assign(new Error("x"), { name: "Storage/Api Error: file://x" }),
      "StorageApiErrorfilex",
    ],
    [
      "이름이 40자를 넘는 오류",
      Object.assign(new Error("x"), { name: "A".repeat(60) }),
      "A".repeat(40),
    ],
  ] as const)(
    "NFR-04 storage 업로드 오류(%s): <오류 이름>은 영문·숫자·_ 40자까지의 종류만이다",
    async (_name, error, kind) => {
      withStorage({
        upload: async (path: string, body: unknown, options?: Record<string, unknown>) => {
          mockS().uploads.push({ bucket: BUCKET, path, body, options });
          return { data: null, error };
        },
      });
      const { outcome } = await runPick();
      expect(outcome.ok).toBe(false);
      expect(photoLines()).toHaveLength(1);
      expect(lineOf()).toEqual({ stage: "upload", kind });
      expectClean(allConsoleLines());
    },
  );
});
