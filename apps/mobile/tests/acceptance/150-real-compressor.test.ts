// #150 영상 720p 줄여 올리기 — 설치된 실제 react-native-compressor(1.19.4)와의 경계 (QA 판정 때 더함)
//
// 150-compress.test.ts는 react-native-compressor를 가짜 모듈(virtual)로 바꿔 흐름을 본다. 이 파일은 가짜 모듈 없이
// node_modules에 설치된 실제 패키지를 쓴다.
//   A) 네이티브 모듈이 없는 환경(jest = Expo Go와 같음): 실제 패키지를 불러오면 "not linked"로 실패한다 →
//      안내·오류 없이 원본을 올리고, 로그에 경로·패키지 오류 글자가 없다 — HW-09, HW-12
//   B) 실제 패키지의 JS(Video.compress 감싸개)는 그대로 두고 네이티브 Compressor만 대역으로 바꾼다:
//      네이티브가 받는 옵션(compressionMethod manual, maxSize = 긴 변 1280, minimumFileSizeForCompress 0),
//      취소 id가 네이티브 cancelCompression까지 같은 값으로 가는지, 네이티브가 file:// 없는 경로를 돌려줘도
//      줄인 파일을 올리고 지우는지 — HW-08, NFR-03
//   C) 설치된 1.19.4의 타입 선언이 upload.ts가 쓰는 계약(API)과 맞는지, 추가 의존성이 없는지 — HW-08
import type { SupabaseClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type * as UploadModule from "../../src/video/upload";

jest.mock("expo-file-system", () => mockFileSystemModule(), { virtual: true });

const USER_ID = "8f0c1a2b-1500-4c38-9e13-15015015real";
const VIDEO_ID = "c0ffee00-0150-4000-8000-0000000real";
const CACHE = "file:///data/user/0/com.qa150r.vocals/cache";
const ORIGINAL = `${CACHE}/ImagePicker/qa150r-original.mp4`;
const NATIVE_OUT = "/data/user/0/com.qa150r.vocals/cache/qa150r-compressed.mp4";
const UPLOAD_URL = "https://storage.googleapis.com/video-storage-us-east1-uploads/qa150r-upload";
const ORIGINAL_SIZE = 2_000_003;
const SMALL_SIZE = 700_001;

const PKG_DIR = dirname(require.resolve("react-native-compressor/package.json"));
const MAIN_PATH = join(PKG_DIR, "lib", "commonjs", "Main.js");

interface NativeCall {
  uri: string;
  options: Record<string, unknown>;
  settle: (r: { ok: true; path: string; size: number } | { ok: false }) => void;
}

interface State {
  files: Map<string, Uint8Array>;
  deleted: string[];
  invokes: string[];
  dataTotals: number[];
  accepted: number;
  nativeCalls: NativeCall[];
  nativeCancelled: string[];
  autoResult: { ok: true; path: string; size: number } | null;
  client: SupabaseClient;
}

function st(): State {
  const g = globalThis as unknown as { __qa150r?: State };
  if (!g.__qa150r) g.__qa150r = fresh();
  return g.__qa150r;
}

function bytes(n: number, seed: number) {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) out[i] = (i * 7 + seed) & 0xff;
  return out;
}

function fresh(): State {
  const s = {
    files: new Map<string, Uint8Array>(),
    deleted: [],
    invokes: [],
    dataTotals: [],
    accepted: -1,
    nativeCalls: [],
    nativeCancelled: [],
    autoResult: null,
  } as unknown as State;
  s.client = {
    functions: {
      invoke: async (name: string) => {
        s.invokes.push(name);
        return { data: { ok: true, video_id: VIDEO_ID, upload_url: UPLOAD_URL }, error: null };
      },
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { upload_status: "ready", duration_sec: 30 },
            error: null,
          }),
        }),
      }),
    }),
  } as unknown as SupabaseClient;
  return s;
}

const bare = (u: string) => u.replace(/^file:\/\//, "");

function mockFileSystemModule() {
  const bareUri = (u: string) => u.replace(/^file:\/\//, "");
  const keyOf = (uri: string) => {
    for (const k of st().files.keys()) if (bareUri(k) === bareUri(uri)) return k;
    return undefined;
  };
  class File {
    readonly uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    get exists() {
      return keyOf(this.uri) !== undefined;
    }
    get size() {
      const k = keyOf(this.uri);
      return k === undefined ? 0 : (st().files.get(k)?.byteLength ?? 0);
    }
    get type() {
      return "video/mp4";
    }
    info() {
      return { exists: this.exists, uri: this.uri, size: this.size };
    }
    open() {
      const k = keyOf(this.uri);
      if (k === undefined) throw new Error("ERR_FILE_NOT_EXISTS");
      const data = st().files.get(k) as Uint8Array;
      const h = {
        offset: 0 as number | null,
        size: data.byteLength as number | null,
        readBytes(n: number) {
          const from = h.offset ?? 0;
          const chunk = data.slice(from, Math.min(from + n, data.byteLength));
          h.offset = from + chunk.byteLength;
          return chunk;
        },
        close() {
          h.offset = null;
        },
      };
      return h;
    }
    async bytes() {
      throw new Error("QA 대역: 한 번에 읽지 않는다");
    }
    delete() {
      st().deleted.push(this.uri);
      const k = keyOf(this.uri);
      if (k !== undefined) st().files.delete(k);
    }
  }
  class Directory {
    readonly uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    get exists() {
      return true;
    }
  }
  return {
    __esModule: true,
    File,
    Directory,
    Paths: { cache: new Directory(CACHE), document: new Directory("file:///qa150r/doc") },
  };
}

/** 실제 패키지의 lib/commonjs/Main.js(네이티브 Compressor)만 바꾼다. Video.compress 감싸개는 실제 코드 */
function fakeNativeMain() {
  const Compressor = {
    compress: (uri: string, options: Record<string, unknown>) =>
      new Promise<string>((resolve, reject) => {
        const call: NativeCall = {
          uri,
          options,
          settle: (r) => {
            if (r.ok) {
              st().files.set(r.path, bytes(r.size, 31));
              resolve(r.path);
            } else reject(new Error(`native failed ${uri}`));
          },
        };
        st().nativeCalls.push(call);
        if (st().autoResult)
          call.settle(st().autoResult as { ok: true; path: string; size: number });
      }),
    cancelCompression: (id: string) => {
      st().nativeCancelled.push(id);
    },
    addListener: () => undefined,
    removeListeners: () => undefined,
    activateBackgroundTask: async () => undefined,
    deactivateBackgroundTask: async () => undefined,
  };
  return { __esModule: true, Compressor };
}

function installFetch() {
  globalThis.fetch = (async (input: unknown, init?: { headers?: Record<string, string> }) => {
    const url = typeof input === "string" ? input : String(input);
    if (/^(file|content|ph):/i.test(url) || url.startsWith("/"))
      return { ok: false, status: 404, headers: { get: () => null } };
    if (url !== UPLOAD_URL) throw new TypeError("QA 대역: 모르는 주소");
    const h = init?.headers ?? {};
    const range =
      typeof (h as { get?: unknown }).get === "function"
        ? ((h as unknown as { get: (n: string) => string | null }).get("Content-Range") ?? "")
        : (Object.entries(h).find(([k]) => k.toLowerCase() === "content-range")?.[1] ?? "");
    const m = range.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
    const resp = (status: number, headers: Record<string, string> = {}) => ({
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
      json: async () => ({}),
      text: async () => "",
    });
    if (m) {
      const s = st();
      s.dataTotals.push(Number(m[3]));
      if (Number(m[1]) !== s.accepted + 1) return resp(400);
      s.accepted = Number(m[2]);
      if (s.accepted === Number(m[3]) - 1) return resp(200);
      return resp(308, { range: `bytes=0-${s.accepted}` });
    }
    return resp(308, st().accepted >= 0 ? { range: `bytes=0-${st().accepted}` } : {});
  }) as unknown as typeof fetch;
}

type Phase = { kind: string; percent?: number };

function firstCall(): NativeCall {
  const call = st().nativeCalls[0];
  if (!call) throw new Error("네이티브 compress가 불리지 않았다");
  return call;
}

function run(upload: typeof UploadModule, width: number, height: number) {
  const phases: Phase[] = [];
  const token = { cancelled: false };
  const done = upload.runVideoUpload({
    client: st().client,
    request: { purpose: "practice", homework_id: "hw-150r" } as never,
    uri: ORIGINAL,
    width,
    height,
    token,
    onPhase: (p) => phases.push(p as Phase),
    onCreated: () => undefined,
  });
  return { phases, token, done };
}

async function until(check: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`${ms}ms 안에 조건이 되지 않았다`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

let consoleSpies: jest.SpyInstance[] = [];
const consoleText = () =>
  consoleSpies
    .flatMap((s) => s.mock.calls.map((a: unknown[]) => a.map((x) => String(x)).join(" ")))
    .join("\n");

const realFetch = globalThis.fetch;
beforeEach(() => {
  (globalThis as unknown as { __qa150r?: State }).__qa150r = fresh();
  st().files.set(ORIGINAL, bytes(ORIGINAL_SIZE, 3));
  installFetch();
  consoleSpies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
    jest.spyOn(console, m).mockImplementation(() => undefined),
  );
});
afterEach(() => {
  for (const c of st().nativeCalls) c.settle({ ok: false });
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});
jest.setTimeout(30_000);

function expectCleanLogs() {
  const text = consoleText();
  for (const bad of ["file://", "/data/user", "qa150r", VIDEO_ID, USER_ID, UPLOAD_URL, "linked"])
    expect(text).not.toContain(bad);
}

// ===========================================================================
// A) 네이티브 모듈이 없는 환경(Expo Go와 같음)
// ===========================================================================

describe("#150 C9 실제 react-native-compressor가 설치되어 있고 네이티브 모듈이 없는 환경(Expo Go)에서는 원본을 올린다 — HW-09", () => {
  it("HW-09 (전제) jest에서 실제 패키지를 바로 불러오면 네이티브가 없어 실패한다(= Expo Go와 같은 조건)", () => {
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    expect(() => require("react-native-compressor")).toThrow();
  });

  it("HW-09 1920×1080을 골라도 안내·오류 없이 원본을 그대로 올리고 ready, 원본을 지우지 않고 로그에 경로·패키지 오류 글자가 없다", async () => {
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const upload = require("../../src/video/upload") as typeof UploadModule;
    const r = run(upload, 1920, 1080);
    await r.done;
    expect(st().invokes).toEqual(["create-video-upload"]);
    expect(st().dataTotals.length).toBeGreaterThan(0);
    expect(st().dataTotals.every((t) => t === ORIGINAL_SIZE)).toBe(true);
    expect(r.phases.some((p) => p.kind === "failed")).toBe(false);
    expect(r.phases.at(-1)?.kind).toBe("ready");
    expect(st().deleted).toEqual([]);
    expectCleanLogs();
  });
});

// ===========================================================================
// B) 실제 패키지 JS + 네이티브 대역
// ===========================================================================

function loadWithFakeNative(): typeof UploadModule {
  jest.resetModules();
  jest.doMock(MAIN_PATH, () => fakeNativeMain());
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("../../src/video/upload") as typeof UploadModule;
}

describe("#150 실제 react-native-compressor(1.19.4) Video.compress 감싸개를 거쳐 네이티브에 가는 값 — HW-08, NFR-03", () => {
  it("HW-08 1920×1080: 네이티브 compress가 원본 주소와 { compressionMethod: manual, maxSize: 1280, minimumFileSizeForCompress: 0 }을 한 번 받는다", async () => {
    st().autoResult = { ok: true, path: NATIVE_OUT, size: SMALL_SIZE };
    const upload = loadWithFakeNative();
    const r = run(upload, 1920, 1080);
    await r.done;
    expect(st().nativeCalls).toHaveLength(1);
    const call = firstCall();
    expect(call.uri).toBe(ORIGINAL);
    expect(call.options).toMatchObject({
      compressionMethod: "manual",
      maxSize: 1280,
      minimumFileSizeForCompress: 0,
    });
    expect(call.options.stripAudio).toBeUndefined();
    expectCleanLogs();
  });

  it("HW-08 1080×1920(세로): maxSize는 긴 변 1280", async () => {
    st().autoResult = { ok: true, path: NATIVE_OUT, size: SMALL_SIZE };
    const upload = loadWithFakeNative();
    await run(upload, 1080, 1920).done;
    expect(firstCall().options.maxSize).toBe(1280);
  });

  it("NFR-03 네이티브가 file:// 없는 경로를 돌려줘도 줄인 파일(크기)로 올리고, 다 올린 뒤 그 파일을 지우며 원본은 지우지 않는다", async () => {
    st().autoResult = { ok: true, path: NATIVE_OUT, size: SMALL_SIZE };
    const upload = loadWithFakeNative();
    const r = run(upload, 3840, 2160);
    await r.done;
    expect(st().dataTotals.length).toBeGreaterThan(0);
    expect(st().dataTotals.every((t) => t === SMALL_SIZE)).toBe(true);
    expect(r.phases.at(-1)?.kind).toBe("ready");
    expect(st().deleted.map(bare)).toEqual([NATIVE_OUT]);
    expect(st().deleted.some((u) => bare(u) === bare(ORIGINAL))).toBe(false);
    expectCleanLogs();
  });

  it("NFR-03 줄이는 중 멈추면 실제 감싸개가 알려 준 취소 id(네이티브 options.uuid)로 네이티브 cancelCompression을 부르고 videos 행을 만들지 않는다", async () => {
    const upload = loadWithFakeNative();
    const r = run(upload, 1920, 1080);
    await until(() => st().nativeCalls.length === 1);
    const uuid = firstCall().options.uuid;
    expect(typeof uuid).toBe("string");
    r.token.cancelled = true;
    await until(() => st().nativeCancelled.length > 0, 1500);
    expect(st().nativeCancelled).toEqual([uuid]);
    await r.done;
    expect(st().invokes).toEqual([]);
    expect(st().dataTotals).toEqual([]);
    // 취소 뒤 네이티브가 늦게 결과를 줘도 올리지 않고 지운다
    firstCall().settle({ ok: true, path: NATIVE_OUT, size: SMALL_SIZE });
    await until(() => st().deleted.length > 0);
    expect(st().deleted.map(bare)).toEqual([NATIVE_OUT]);
    expect(st().invokes).toEqual([]);
  });

  it("HW-09 네이티브 compress가 실패하면 원본을 올리고 ready, 로그에 경로가 없다", async () => {
    const upload = loadWithFakeNative();
    const r = run(upload, 1920, 1080);
    await until(() => st().nativeCalls.length === 1);
    firstCall().settle({ ok: false });
    await r.done;
    expect(st().dataTotals.every((t) => t === ORIGINAL_SIZE)).toBe(true);
    expect(r.phases.some((p) => p.kind === "failed")).toBe(false);
    expect(r.phases.at(-1)?.kind).toBe("ready");
    expect(st().deleted).toEqual([]);
    expectCleanLogs();
  });

  it("HW-08 1280×720이면 실제 패키지가 있어도 네이티브 compress를 부르지 않는다", async () => {
    const upload = loadWithFakeNative();
    await run(upload, 1280, 720).done;
    expect(st().nativeCalls).toHaveLength(0);
    expect(st().dataTotals.every((t) => t === ORIGINAL_SIZE)).toBe(true);
  });
});

// ===========================================================================
// C) 설치된 1.19.4의 계약
// ===========================================================================

describe("#150 설치된 react-native-compressor 1.19.4가 upload.ts의 계약과 맞다 — HW-08", () => {
  const pkg = JSON.parse(readFileSync(join(PKG_DIR, "package.json"), "utf8")) as {
    version: string;
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    codegenConfig?: unknown;
  };
  const videoDts = readFileSync(
    join(PKG_DIR, "lib", "typescript", "src", "Video", "index.d.ts"),
    "utf8",
  );
  const indexDts = readFileSync(join(PKG_DIR, "lib", "typescript", "src", "index.d.ts"), "utf8");

  it("HW-08 설치 버전은 정확히 1.19.4이고, 추가로 끌어오는 의존성이 없으며 peer는 react·react-native뿐이다", () => {
    expect(pkg.version).toBe("1.19.4");
    expect(pkg.dependencies ?? {}).toEqual({});
    expect(Object.keys(pkg.peerDependencies ?? {}).sort()).toEqual(["react", "react-native"]);
    expect(pkg.codegenConfig).toBeTruthy();
  });

  it("HW-08 Video 타입에 compress(fileUrl, options, onProgress)·cancelCompression(id)과 upload.ts가 쓰는 옵션 이름이 있다", () => {
    expect(videoDts).toMatch(
      /compress\(fileUrl: string, options\?: videoCompresssionType, onProgress\?: \(progress: number\) => void\): Promise<string>/,
    );
    expect(videoDts).toMatch(/cancelCompression\(cancellationId: string\): void/);
    for (const key of [
      "maxSize?: number",
      "compressionMethod?: compressionMethod",
      "minimumFileSizeForCompress?: number",
      "getCancellationId?: (cancellationId: string) => void",
    ])
      expect(videoDts).toContain(key);
    expect(videoDts).toMatch(/compressionMethod = 'auto' \| 'manual'/);
    expect(indexDts).toMatch(/export \{ Video,/);
  });

  it("HW-08 app.json에 넣은 설정 플러그인 파일(app.plugin.js)이 패키지에 있다", () => {
    expect(readFileSync(join(PKG_DIR, "app.plugin.js"), "utf8")).toContain("expo-plugin");
  });
});
