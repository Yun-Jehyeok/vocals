// #150 [기능] 숙제·예시 영상을 앱에서 720p로 줄여 올리기 — 인수 테스트(QA), 올리기 흐름(runVideoUpload)·의존성.
// 근거: 이슈 #150 완료 조건 2·3·5·9~13, 팀장 결정 2026-12-21 #150 (1)~(6)(docs/decisions.md), docs/tech-stack.md 3.3
//   "앱에서 영상 줄이기", docs/screens.md S-15·T-15 "720p 줄이기". PRD HW-08, HW-09, HW-12, NFR-03.
//   화면(진행 문구·[제출]·[등록]·나가기 확인·촬영/갤러리)은 150-app.test.tsx, 판정 함수는
//   supabase/tests/acceptance/150-video-720p-shared.test.ts.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약. 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// 줄이는 곳: apps/mobile/src/video/upload.ts runVideoUpload(지금 올리기 함수) 안. 입력에 영상 크기를 더한다.
//   runVideoUpload({ client, request, uri, width, height, token, onPhase, onCreated })
//     width·height: 고른 영상의 가로·세로 픽셀(expo-image-picker asset.width·height, pick.ts가 PickedVideo에 넣어 넘긴다).
//     빠졌거나 null이거나 양의 유한수가 아니면 크기를 모르는 것 → 줄이지 않고 원본(#145 테스트는 크기 없이 부른다).
//   판정은 @vocals/shared video720pTarget(width, height)(150-video-720p-shared). null이면 줄이기 모듈을 부르지 않는다.
//   해상도는 고른 결과의 width·height로만 안다(getVideoMetaData 등으로 다시 묻지 않아도 된다).
// 줄이기 모듈: react-native-compressor. 쓰는 곳에서 불러온다(require/import를 try 안에서, 파일 맨 위 정적 import 금지:
//   Expo Go에는 네이티브 모듈이 없어 불러오는 순간 throw할 수 있다). Constants 등으로 Expo Go를 미리 가려 건너뛰지 않는다:
//   "불러오기 실패·함수 없음·호출 실패(throw/reject)·결과 파일 없음" = 원본으로 올린다(오류 단계·안내 없음).
//   Video.compress(uri, options, onProgress) → Promise<결과 파일 주소>
//     options: compressionMethod "manual", maxSize = video720pTarget(...).maxSize, minimumFileSizeForCompress 0,
//              getCancellationId(id) 로 취소 id를 받는다(그 밖의 옵션은 더해도 된다).
//     onProgress(progress): 0~1. 화면 진행률 percent = progress × 100의 정수(내림·반올림 모두 받는다).
//   Video.cancelCompression(id): 취소.
// 단계: UploadPhase에 { kind: "compressing"; percent: number }를 더한다. 줄이는 동안 마지막으로 알린 단계는 compressing이다.
//   줄이기가 끝나야(또는 원본으로 정해야) create-video-upload를 부른다 → 줄이는 중 취소하면 videos 행이 생기지 않는다.
// 취소: 지금처럼 token.cancelled = true(테스트는 이것만 한다). 줄이는 중이면 1초 안에 Video.cancelCompression(받은 id)을 부르고,
//   create-video-upload를 부르지 않고, 더 알리지 않는다. 취소 뒤 compress가 결과를 늦게 돌려줘도 그 파일을 지운다.
// 임시 파일: 줄인 결과 파일은 expo-file-system File(결과 주소).delete()로 지운다. 업로드가 ready·failed·취소로 끝나면
//   runVideoUpload가 끝나기 전에. 원본(고른 파일)은 어떤 경우에도 지우지 않는다(결과 주소가 원본과 같아도).
//   지우기가 throw해도 흐름은 그대로 끝난다.
// 이어 올리기: 끊기면 줄인 파일로 지금처럼 같은 주소에 이어 보낸다. 다시 줄이지 않는다(compress 한 번).
// 로그: 줄이기 실패를 남기려면 오류 이름만(예: `[video] compress failed: Error`). 파일 경로·영상 id·사용자 id·오류 메시지 없음.
// 의존성: apps/mobile/package.json dependencies에 react-native-compressor 하나만 더한다(다른 줄 그대로).
//   app.json expo.plugins에 "react-native-compressor"(글자 또는 [이름, 설정])를 더하고 다른 항목은 그대로.
//
// 대역
//   - react-native-compressor: jest.doMock(virtual)로 테스트마다 바꾼다. 모드
//       present  : Video.compress가 붙잡혀 있다가 테스트가 끝내면(resolve/reject) 결과를 돌려준다. 결과 파일을 대역 파일 표에 만든다.
//       missing  : 불러오기 자체가 throw("Cannot find module …", Expo Go/설치 전)
//       noNative : 불러오기는 되지만 Video.compress가 throw(네이티브 모듈 없음, Expo Go)
//       noVideo  : 불러오기는 되지만 Video가 없다
//   - expo-file-system: File이 대역 파일 표를 읽는다(#145와 같은 모양: exists·size·open()·readBytes·close). delete()를 기록한다.
//   - 전역 fetch: 업로드 주소 PUT(조각, Content-Range). 로컬 주소 fetch는 #145처럼 404.
//   - client: create-video-upload·videos 읽기 대역.
import type { SupabaseClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as UploadModule from "../../src/video/upload";

jest.mock("expo-file-system", () => mockFileSystemModule(), { virtual: true });

// ---------------------------------------------------------------------------
// 대역 상태
// ---------------------------------------------------------------------------

const USER_ID = "8f0c1a2b-1500-4c38-9e13-150150150150";
const CACHE = "file:///data/user/0/com.qa150.vocals/cache";
const ORIGINAL = `${CACHE}/ImagePicker/qa150-original-take.mp4`;
const UPLOAD_URL = "https://storage.googleapis.com/video-storage-us-east1-uploads/qa150-upload-1";
const VIDEO_ID = "c0ffee00-0150-4000-8000-000000000150";
const LEAK = "qa150-secret-detail";

type Mode = "present" | "missing" | "noNative" | "noVideo";

interface CompressCall {
  uri: string;
  options: Record<string, unknown>;
  onProgress: ((p: number) => void) | undefined;
  cancelId: string;
  settle: (r: { ok: true; uri: string; size?: number } | { ok: false; error: Error }) => void;
}

interface Put {
  range: string;
  start: number | null;
  end: number | null;
  total: number | null;
}

interface Doubles {
  mode: Mode;
  files: Map<string, Uint8Array>;
  deleted: string[];
  deleteThrows: boolean;
  compressCalls: CompressCall[];
  /** compress를 부르면 바로 이 결과로 끝낸다(없으면 테스트가 settle할 때까지 붙잡힌다) */
  autoSettle: { ok: true; size: number; sameAsInput?: boolean } | { ok: false } | null;
  cancelled: string[];
  invokes: string[];
  invokeFails: boolean;
  puts: Put[];
  dropPutAt: Set<number>;
  dataPuts: number;
  /** 데이터 조각 PUT n번째(1부터)가 도착하면 부른다 */
  onDataPut: ((n: number) => void) | null;
  accepted: number;
  /** 다음 업로드 응답을 4xx로(업로드 실패) */
  rejectPuts: boolean;
  status: "ready" | "failed";
  localFetches: string[];
  client: SupabaseClient;
}

function mockS(): Doubles {
  const g = globalThis as unknown as { __qa150c?: Doubles };
  if (!g.__qa150c) g.__qa150c = freshDoubles();
  return g.__qa150c;
}

function bytes(length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) out[i] = (i * 13 + seed) & 0xff;
  return out;
}

function freshDoubles(): Doubles {
  const s = {
    mode: "present",
    files: new Map<string, Uint8Array>(),
    deleted: [],
    deleteThrows: false,
    compressCalls: [],
    autoSettle: null,
    cancelled: [],
    invokes: [],
    invokeFails: false,
    puts: [],
    dropPutAt: new Set<number>(),
    dataPuts: 0,
    onDataPut: null,
    accepted: -1,
    rejectPuts: false,
    status: "ready",
    localFetches: [],
  } as unknown as Doubles;
  s.client = {
    functions: {
      invoke: async (name: string) => {
        s.invokes.push(name);
        if (s.invokeFails)
          return {
            data: null,
            error: { name: "FunctionsHttpError", message: `500 ${USER_ID} ${LEAK}` },
          };
        return { data: { ok: true, video_id: VIDEO_ID, upload_url: UPLOAD_URL }, error: null };
      },
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { upload_status: mockS().status, duration_sec: 42 },
            error: null,
          }),
        }),
      }),
    }),
  } as unknown as SupabaseClient;
  return s;
}

// ---------------------------------------------------------------------------
// expo-file-system 대역
// ---------------------------------------------------------------------------

function mockFileSystemModule() {
  const uriOf = (parts: unknown[]): string =>
    parts
      .map((p) => (typeof p === "string" ? p : String((p as { uri?: string })?.uri ?? p)))
      .join("/")
      .replace(/([^:/])\/+/g, "$1/");
  const bare = (u: string) => u.replace(/^file:\/\//, "");
  const keyOf = (uri: string): string | undefined => {
    for (const k of mockS().files.keys()) if (bare(k) === bare(uri)) return k;
    return undefined;
  };
  class File {
    readonly uri: string;
    constructor(...parts: unknown[]) {
      this.uri = uriOf(parts);
    }
    private data(): Uint8Array {
      const k = keyOf(this.uri);
      if (k === undefined) throw new Error(`ERR_FILE_NOT_EXISTS ${this.uri} ${LEAK}`);
      return mockS().files.get(k) as Uint8Array;
    }
    get exists() {
      return keyOf(this.uri) !== undefined;
    }
    get size() {
      const k = keyOf(this.uri);
      return k === undefined ? 0 : (mockS().files.get(k)?.byteLength ?? 0);
    }
    get type() {
      return "video/mp4";
    }
    info() {
      const k = keyOf(this.uri);
      return k === undefined
        ? { exists: false, uri: this.uri }
        : { exists: true, uri: this.uri, size: this.size, modificationTime: 0 };
    }
    open() {
      const data = this.data();
      const handle = {
        offset: 0 as number | null,
        size: data.byteLength as number | null,
        readBytes(n: number) {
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
    async bytes() {
      throw new Error("QA 대역: 영상 전체를 한 번에 읽지 않는다");
    }
    delete() {
      const s = mockS();
      s.deleted.push(this.uri);
      if (s.deleteThrows) throw new Error(`ERR_FILE_DELETE ${this.uri} ${LEAK}`);
      const k = keyOf(this.uri);
      if (k !== undefined) s.files.delete(k);
    }
  }
  class Directory {
    readonly uri: string;
    constructor(...parts: unknown[]) {
      this.uri = uriOf(parts);
    }
    get exists() {
      return true;
    }
  }
  return {
    __esModule: true,
    File,
    Directory,
    Paths: { cache: new Directory(CACHE), document: new Directory("file:///qa150/doc") },
  };
}

// ---------------------------------------------------------------------------
// react-native-compressor 대역
// ---------------------------------------------------------------------------

let compressSeq = 0;
function compressorModule() {
  const s = mockS();
  if (s.mode === "missing")
    throw new Error("Cannot find module 'react-native-compressor' from 'src/video/upload.ts'");
  if (s.mode === "noVideo") return { __esModule: true, Image: {}, Audio: {} };
  const Video = {
    compress: (
      uri: string,
      options: Record<string, unknown> = {},
      onProgress?: (p: number) => void,
    ) => {
      const st = mockS();
      if (st.mode === "noNative")
        throw new Error(
          `The package 'react-native-compressor' doesn't seem to be linked. ${uri} ${LEAK}`,
        );
      const cancelId = `qa150-cancel-${++compressSeq}`;
      (options.getCancellationId as ((id: string) => void) | undefined)?.(cancelId);
      return new Promise<string>((resolve, reject) => {
        const call: CompressCall = {
          uri,
          options,
          onProgress,
          cancelId,
          settle: (r) => {
            if (r.ok) {
              if (r.size !== undefined) mockS().files.set(r.uri, bytes(r.size, 77));
              resolve(r.uri);
            } else reject(r.error);
          },
        };
        st.compressCalls.push(call);
        const auto = st.autoSettle;
        if (auto) {
          if (auto.ok)
            call.settle(
              auto.sameAsInput
                ? { ok: true, uri }
                : { ok: true, uri: `${CACHE}/qa150-compressed-${cancelId}.mp4`, size: auto.size },
            );
          else call.settle({ ok: false, error: new Error(`compress failed ${uri} ${LEAK}`) });
        }
      });
    },
    cancelCompression: (id: string) => {
      mockS().cancelled.push(id);
    },
    getVideoMetaData: async () => {
      throw new Error("QA 대역: 크기는 고른 결과의 width·height로 안다(계약)");
    },
    activateBackgroundTask: async () => undefined,
    deactivateBackgroundTask: async () => undefined,
  };
  return { __esModule: true, Video, default: { Video } };
}

// ---------------------------------------------------------------------------
// 전역 fetch 대역
// ---------------------------------------------------------------------------

function headerOf(init: { headers?: unknown } | undefined, name: string): string | null {
  const h = init?.headers as
    | { get?: (n: string) => string | null }
    | Record<string, string>
    | [string, string][]
    | undefined;
  if (!h) return null;
  if (typeof (h as { get?: unknown }).get === "function")
    return (h as { get: (n: string) => string | null }).get(name);
  const entries = Array.isArray(h) ? h : Object.entries(h);
  const hit = entries.find(([k]) => k.toLowerCase() === name.toLowerCase());
  return hit ? hit[1] : null;
}

function response(status: number, headers: Record<string, string> = {}) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (n: string) => lower[n.toLowerCase()] ?? null,
      has: (n: string) => n.toLowerCase() in lower,
    },
    json: async () => ({}),
    text: async () => "",
  };
}

function installFetch() {
  globalThis.fetch = (async (
    input: unknown,
    init?: { method?: string; headers?: unknown; body?: unknown },
  ) => {
    const url =
      typeof input === "string" ? input : String((input as { url?: string })?.url ?? input);
    const s = mockS();
    if (/^(file|content|ph):/i.test(url)) {
      s.localFetches.push(url);
      return response(404);
    }
    if (url !== UPLOAD_URL) throw new TypeError(`QA 대역: 모르는 주소 ${url}`);
    const range = headerOf(init, "content-range") ?? "";
    const m = range.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
    const q = range.match(/^bytes \*\/(\d+)$/);
    s.puts.push({
      range,
      start: m ? Number(m[1]) : null,
      end: m ? Number(m[2]) : null,
      total: m ? Number(m[3]) : q ? Number(q[1]) : null,
    });
    if (s.rejectPuts) return response(403);
    if (m) {
      s.dataPuts += 1;
      s.onDataPut?.(s.dataPuts);
      if (s.dropPutAt.has(s.dataPuts)) throw new TypeError("Network request failed");
      const start = Number(m[1]);
      const end = Number(m[2]);
      const total = Number(m[3]);
      if (start !== s.accepted + 1) return response(400);
      s.accepted = end;
      if (end === total - 1) return response(200);
      return response(308, { Range: `bytes=0-${s.accepted}` });
    }
    if (q) return response(308, s.accepted >= 0 ? { Range: `bytes=0-${s.accepted}` } : {});
    return response(400);
  }) as unknown as typeof fetch;
}

// ---------------------------------------------------------------------------
// console
// ---------------------------------------------------------------------------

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
              ? `${a.name}: ${a.message} ${a.stack ?? ""}`
              : JSON.stringify(a),
        )
        .join(" "),
    ),
  );
}
const FORBIDDEN = [
  "file://",
  "/data/user",
  "qa150-original",
  "qa150-compressed",
  "com.qa150",
  VIDEO_ID,
  USER_ID,
  UPLOAD_URL,
  LEAK,
  "linked",
  "ERR_FILE",
];
function expectCleanLogs() {
  for (const line of allConsoleLines())
    for (const bad of FORBIDDEN) expect(line).not.toContain(bad);
}

// ---------------------------------------------------------------------------
// 실행 도우미
// ---------------------------------------------------------------------------

let upload: typeof UploadModule;

function loadUpload() {
  jest.resetModules();
  jest.doMock("react-native-compressor", () => compressorModule(), { virtual: true });
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  upload = require("../../src/video/upload") as typeof UploadModule;
}

type Phase = { kind: string; percent?: number; reason?: string; durationSec?: number | null };

interface Run {
  phases: Phase[];
  created: string[];
  token: { cancelled: boolean };
  done: Promise<void>;
  finished: () => boolean;
}

function start(opts: { width?: number | null; height?: number | null; uri?: string } = {}): Run {
  const phases: Phase[] = [];
  const created: string[] = [];
  const token = { cancelled: false };
  let finished = false;
  const input: Record<string, unknown> = {
    client: mockS().client,
    request: { purpose: "practice", homework_id: "hw-150" },
    uri: opts.uri ?? ORIGINAL,
    token,
    onPhase: (p: Phase) => phases.push(p),
    onCreated: (id: string) => created.push(id),
  };
  if ("width" in opts) input.width = opts.width;
  if ("height" in opts) input.height = opts.height;
  const done = (upload.runVideoUpload as unknown as (i: unknown) => Promise<void>)(input).then(
    () => void (finished = true),
  );
  return { phases, created, token, done, finished: () => finished };
}

async function until(check: () => boolean, ms = 3000, what = "조건") {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`${ms}ms 안에 ${what}이(가) 되지 않았다`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

const ORIGINAL_SIZE = 3_000_001;
const SMALL_SIZE = 1_000_003;
const dataPuts = () => mockS().puts.filter((p) => p.start !== null);
const bare = (u: string) => u.replace(/^file:\/\//, "");
const originalDeleted = () => mockS().deleted.some((u) => bare(u) === bare(ORIGINAL));

const realFetch = globalThis.fetch;
beforeEach(() => {
  (globalThis as unknown as { __qa150c?: Doubles }).__qa150c = freshDoubles();
  mockS().files.set(ORIGINAL, bytes(ORIGINAL_SIZE, 5));
  installFetch();
  consoleSpies = CONSOLE_METHODS.map((m) =>
    jest.spyOn(console, m).mockImplementation(() => undefined),
  );
  loadUpload();
});
afterEach(() => {
  for (const c of mockS().compressCalls) c.settle({ ok: false, error: new Error("정리") });
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

jest.setTimeout(30_000);

// ===========================================================================
// 완료 조건 2: 720p보다 큰 영상은 줄인 파일을 올린다
// ===========================================================================

describe("#150 C2 720p보다 큰 영상은 줄인 파일로 create-video-upload·Mux 업로드 — HW-08, HW-09", () => {
  it.each([
    [1920, 1080, 1280],
    [1080, 1920, 1280],
    [3840, 2160, 1280],
    [1440, 1440, 720],
  ])(
    "HW-08 %i×%i: Video.compress를 고른 파일 주소로 한 번 부르고(manual, maxSize %i, minimumFileSizeForCompress 0) 줄인 파일만 올린다",
    async (width, height, maxSize) => {
      mockS().autoSettle = { ok: true, size: SMALL_SIZE };
      const run = start({ width, height });
      await run.done;
      const calls = mockS().compressCalls;
      expect(calls).toHaveLength(1);
      expect(bare(calls[0]!.uri)).toBe(bare(ORIGINAL));
      expect(calls[0]!.options).toEqual(
        expect.objectContaining({
          compressionMethod: "manual",
          maxSize,
          minimumFileSizeForCompress: 0,
        }),
      );
      const puts = dataPuts();
      expect(puts.length).toBeGreaterThan(0);
      expect(puts.every((p) => p.total === SMALL_SIZE)).toBe(true);
      expect(puts.some((p) => p.total === ORIGINAL_SIZE)).toBe(false);
      expect(mockS().invokes).toEqual(["create-video-upload"]);
      expect(run.created).toEqual([VIDEO_ID]);
      expect(run.phases.at(-1)).toEqual({ kind: "ready", durationSec: 42 });
      expect(mockS().localFetches).toEqual([]);
    },
  );

  it("HW-08 줄이는 동안 create-video-upload를 부르지 않고(videos 행 없음), 단계는 compressing이며 onProgress(0~1)가 percent(0~100)로 알려진다", async () => {
    const run = start({ width: 1920, height: 1080 });
    await until(() => mockS().compressCalls.length === 1, 3000, "compress 호출");
    const call = mockS().compressCalls[0]!;
    expect(typeof call.onProgress).toBe("function");
    call.onProgress?.(0.42);
    await until(() => run.phases.some((p) => p.kind === "compressing" && p.percent === 42));
    expect(run.phases.at(-1)).toEqual({ kind: "compressing", percent: 42 });
    call.onProgress?.(0.875);
    await until(() => {
      const last = run.phases.at(-1);
      return last?.kind === "compressing" && (last.percent === 87 || last.percent === 88);
    });
    expect(mockS().invokes).toEqual([]);
    expect(run.created).toEqual([]);
    expect(mockS().puts).toEqual([]);
    expect(run.phases.some((p) => p.kind === "uploading" && (p.percent ?? 0) > 0)).toBe(false);
    call.settle({ ok: true, uri: `${CACHE}/qa150-compressed-x.mp4`, size: SMALL_SIZE });
    await run.done;
    expect(mockS().invokes).toEqual(["create-video-upload"]);
    // 줄이기가 끝난 뒤에야 올리기 진행률로 넘어간다
    const firstUpload = run.phases.findIndex((p) => p.kind === "uploading" && (p.percent ?? 0) > 0);
    const lastCompress = run.phases.map((p) => p.kind).lastIndexOf("compressing");
    expect(lastCompress).toBeGreaterThanOrEqual(0);
    expect(firstUpload === -1 || firstUpload > lastCompress).toBe(true);
    expect(run.phases.at(-1)?.kind).toBe("ready");
  });

  it("HW-08 compressing 단계의 percent는 0~100 정수다", async () => {
    const run = start({ width: 1920, height: 1080 });
    await until(() => mockS().compressCalls.length === 1);
    const call = mockS().compressCalls[0]!;
    for (const p of [0, 0.004, 0.5, 0.999, 1]) call.onProgress?.(p);
    await until(() => run.phases.filter((p) => p.kind === "compressing").length >= 2);
    call.settle({ ok: true, uri: `${CACHE}/qa150-compressed-y.mp4`, size: SMALL_SIZE });
    await run.done;
    const percents = run.phases.filter((p) => p.kind === "compressing").map((p) => p.percent);
    for (const v of percents) {
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(100);
    }
  });
});

// ===========================================================================
// 완료 조건 3: 이미 720p 이하는 줄이지 않는다
// ===========================================================================

describe("#150 C3 이미 720p 이하인 영상은 줄이기 모듈을 부르지 않고 원본을 올린다 — HW-08", () => {
  it.each([
    [1280, 720],
    [720, 1280],
    [640, 480],
    [720, 720],
  ])(
    "HW-08 %i×%i: compress 0회, 원본 크기로 업로드, compressing 단계 없음",
    async (width, height) => {
      const run = start({ width, height });
      await run.done;
      expect(mockS().compressCalls).toHaveLength(0);
      expect(dataPuts().every((p) => p.total === ORIGINAL_SIZE)).toBe(true);
      expect(dataPuts().length).toBeGreaterThan(0);
      expect(run.phases.some((p) => p.kind === "compressing")).toBe(false);
      expect(run.phases.at(-1)?.kind).toBe("ready");
      expect(mockS().deleted).toEqual([]);
    },
  );

  it.each([
    ["크기 없음(#145처럼 width·height를 넘기지 않음)", {}],
    ["null", { width: null, height: null }],
    ["0", { width: 0, height: 0 }],
  ] as [string, { width?: number | null; height?: number | null }][])(
    "HW-08 크기를 모르면(%s) 줄이지 않고 원본을 올린다",
    async (_name, size) => {
      const run = start(size);
      await run.done;
      expect(mockS().compressCalls).toHaveLength(0);
      expect(dataPuts().every((p) => p.total === ORIGINAL_SIZE)).toBe(true);
      expect(run.phases.at(-1)?.kind).toBe("ready");
    },
  );

  it("HW-08 줄일 필요가 없으면 줄이기 모듈이 없는 환경(missing)이어도 그대로 올린다", async () => {
    mockS().mode = "missing";
    loadUpload();
    const run = start({ width: 1280, height: 720 });
    await run.done;
    expect(run.phases.at(-1)?.kind).toBe("ready");
  });
});

// ===========================================================================
// 완료 조건 9·10: 모듈 없음(Expo Go)·실패·결과 없음은 원본
// ===========================================================================

describe("#150 C9 줄이기 모듈이 없는 환경(Expo Go)에서는 오류 없이 원본을 올린다 — HW-09", () => {
  it.each([
    ["불러오기가 throw(missing)", "missing"],
    ["Video.compress가 throw(네이티브 모듈 없음)", "noNative"],
    ["Video가 없음", "noVideo"],
  ] as [string, Mode][])(
    "HW-09 %s: 1920×1080이어도 원본 크기로 올리고 ready, failed 단계 없음, 로그에 경로·id·메시지 없음",
    async (_name, mode) => {
      mockS().mode = mode;
      loadUpload();
      const run = start({ width: 1920, height: 1080 });
      await run.done;
      expect(mockS().compressCalls).toHaveLength(0);
      expect(dataPuts().length).toBeGreaterThan(0);
      expect(dataPuts().every((p) => p.total === ORIGINAL_SIZE)).toBe(true);
      expect(mockS().invokes).toEqual(["create-video-upload"]);
      expect(run.phases.some((p) => p.kind === "failed")).toBe(false);
      expect(run.phases.at(-1)).toEqual({ kind: "ready", durationSec: 42 });
      expect(originalDeleted()).toBe(false);
      expectCleanLogs();
    },
  );

  it("HW-09 upload.ts를 불러오는 것만으로는 줄이기 모듈을 불러오지 않는다(missing이어도 import가 throw하지 않는다)", () => {
    mockS().mode = "missing";
    expect(() => loadUpload()).not.toThrow();
    expect(typeof upload.runVideoUpload).toBe("function");
  });
});

describe("#150 C10 줄이기가 실패하거나 결과 파일이 없으면 안내 없이 원본을 올린다 — HW-09, NFR-03", () => {
  it("NFR-03 compress가 reject: 원본 크기로 올리고 ready, failed 없음, 원본은 지우지 않는다, 로그 깨끗", async () => {
    mockS().autoSettle = { ok: false };
    const run = start({ width: 1920, height: 1080 });
    await run.done;
    expect(mockS().compressCalls).toHaveLength(1);
    expect(dataPuts().every((p) => p.total === ORIGINAL_SIZE)).toBe(true);
    expect(dataPuts().length).toBeGreaterThan(0);
    expect(mockS().invokes).toEqual(["create-video-upload"]);
    expect(run.phases.some((p) => p.kind === "failed")).toBe(false);
    expect(run.phases.at(-1)?.kind).toBe("ready");
    expect(originalDeleted()).toBe(false);
    expectCleanLogs();
  });

  it("NFR-03 compress가 없는 파일 주소를 돌려줌(결과 파일 없음): 원본으로 올린다", async () => {
    const run = start({ width: 1920, height: 1080 });
    await until(() => mockS().compressCalls.length === 1);
    mockS().compressCalls[0]!.settle({ ok: true, uri: `${CACHE}/qa150-compressed-missing.mp4` });
    await run.done;
    expect(dataPuts().length).toBeGreaterThan(0);
    expect(dataPuts().every((p) => p.total === ORIGINAL_SIZE)).toBe(true);
    expect(run.phases.some((p) => p.kind === "failed")).toBe(false);
    expect(run.phases.at(-1)?.kind).toBe("ready");
    expectCleanLogs();
  });

  it("NFR-03 compress가 빈 값(빈 글자)을 돌려줌: 원본으로 올린다", async () => {
    const run = start({ width: 1920, height: 1080 });
    await until(() => mockS().compressCalls.length === 1);
    mockS().compressCalls[0]!.settle({ ok: true, uri: "" });
    await run.done;
    expect(dataPuts().every((p) => p.total === ORIGINAL_SIZE)).toBe(true);
    expect(run.phases.at(-1)?.kind).toBe("ready");
  });

  it("NFR-03 원본으로 바꿔 올린 뒤의 업로드 실패는 지금처럼 failed(reason upload)", async () => {
    mockS().autoSettle = { ok: false };
    mockS().rejectPuts = true;
    const run = start({ width: 1920, height: 1080 });
    await run.done;
    expect(run.phases.at(-1)).toEqual({ kind: "failed", reason: "upload" });
    expect(originalDeleted()).toBe(false);
  });
});

// ===========================================================================
// 완료 조건 8(흐름): 줄이는 중 취소
// ===========================================================================

describe("#150 C8 줄이는 중 취소하면 줄이기를 멈추고 videos 행을 만들지 않는다 — NFR-03", () => {
  it("NFR-03 token.cancelled = true → 1초 안에 Video.cancelCompression(받은 id), create-video-upload 0회, PUT 0회, 더 알리지 않는다", async () => {
    const run = start({ width: 1920, height: 1080 });
    await until(() => mockS().compressCalls.length === 1);
    const call = mockS().compressCalls[0]!;
    call.onProgress?.(0.3);
    await until(() => run.phases.some((p) => p.kind === "compressing"));
    const before = run.phases.length;
    run.token.cancelled = true;
    await until(() => mockS().cancelled.length > 0, 1000, "cancelCompression 호출");
    expect(mockS().cancelled).toEqual([call.cancelId]);
    call.onProgress?.(0.6);
    call.settle({ ok: false, error: new Error(`cancelled ${LEAK}`) });
    await run.done;
    expect(mockS().invokes).toEqual([]);
    expect(run.created).toEqual([]);
    expect(mockS().puts).toEqual([]);
    expect(run.phases.slice(before)).toEqual([]);
    expect(originalDeleted()).toBe(false);
    expectCleanLogs();
  });

  it("NFR-03 취소 뒤에 compress가 결과 파일을 늦게 돌려줘도 올리지 않고 그 파일을 지운다(원본은 그대로)", async () => {
    const run = start({ width: 1920, height: 1080 });
    await until(() => mockS().compressCalls.length === 1);
    const call = mockS().compressCalls[0]!;
    run.token.cancelled = true;
    await until(() => mockS().cancelled.length > 0, 1000, "cancelCompression 호출");
    const late = `${CACHE}/qa150-compressed-late.mp4`;
    call.settle({ ok: true, uri: late, size: SMALL_SIZE });
    await until(
      () => mockS().deleted.some((u) => bare(u) === bare(late)),
      2000,
      "늦은 결과 지우기",
    );
    await run.done;
    expect(mockS().invokes).toEqual([]);
    expect(mockS().puts).toEqual([]);
    expect(originalDeleted()).toBe(false);
  });
});

// ===========================================================================
// 완료 조건 11: 임시 파일 지우기
// ===========================================================================

describe("#150 C11 줄인 임시 파일은 업로드가 끝나면 지우고 원본은 지우지 않는다 — NFR-03", () => {
  async function compressedRun(setup: () => void = () => undefined) {
    setup();
    const run = start({ width: 1920, height: 1080 });
    await until(() => mockS().compressCalls.length === 1);
    const out = `${CACHE}/qa150-compressed-${mockS().compressCalls[0]!.cancelId}.mp4`;
    mockS().compressCalls[0]!.settle({ ok: true, uri: out, size: SMALL_SIZE });
    return { run, out };
  }

  it.each([
    ["ready로 끝남", () => undefined, "ready"],
    ["처리 실패(failed processing)", () => (mockS().status = "failed"), "failed"],
    ["업로드 실패(4xx)", () => (mockS().rejectPuts = true), "failed"],
    ["create-video-upload 실패", () => (mockS().invokeFails = true), "failed"],
  ] as [string, () => void, string][])(
    "NFR-03 %s: runVideoUpload가 끝날 때 줄인 파일을 지웠고 원본은 지우지 않았다",
    async (_name, setup, last) => {
      const { run, out } = await compressedRun(setup);
      await run.done;
      expect(run.phases.at(-1)?.kind).toBe(last);
      expect(mockS().deleted.map(bare)).toContain(bare(out));
      expect(originalDeleted()).toBe(false);
      expectCleanLogs();
    },
  );

  it("NFR-03 줄인 파일을 다 올리기 전(올리는 중)에는 지우지 않는다", async () => {
    const { run, out } = await compressedRun();
    await until(() => dataPuts().length >= 1);
    // 업로드가 시작된 시점에 아직 지워지지 않았어야 첫 조각이 그 파일에서 읽혔다
    expect(dataPuts()[0]?.total).toBe(SMALL_SIZE);
    await run.done;
    expect(mockS().deleted.map(bare)).toContain(bare(out));
  });

  it("NFR-03 올리는 중 취소: 끝나면 줄인 파일을 지운다", async () => {
    const big = upload.CHUNK_BYTES * 2 + 17;
    const run = start({ width: 1920, height: 1080 });
    await until(() => mockS().compressCalls.length === 1);
    const out = `${CACHE}/qa150-compressed-cancel-upload.mp4`;
    mockS().onDataPut = (n) => {
      if (n === 1) run.token.cancelled = true;
    };
    mockS().compressCalls[0]!.settle({ ok: true, uri: out, size: big });
    await run.done;
    expect(dataPuts()).toHaveLength(1);
    expect(mockS().deleted.map(bare)).toContain(bare(out));
    expect(originalDeleted()).toBe(false);
    expect(run.phases.some((p) => p.kind === "ready" || p.kind === "failed")).toBe(false);
  });

  it("NFR-03 compress가 원본과 같은 주소를 돌려주면 그것을 올리되 지우지 않는다(원본 보호)", async () => {
    mockS().autoSettle = { ok: true, size: 0, sameAsInput: true };
    const run = start({ width: 1920, height: 1080 });
    await run.done;
    expect(run.phases.at(-1)?.kind).toBe("ready");
    expect(originalDeleted()).toBe(false);
  });

  it("NFR-03 줄이지 않은 경우(작은 영상·모듈 없음·실패)에는 아무 파일도 지우지 않는다", async () => {
    let run = start({ width: 640, height: 480 });
    await run.done;
    mockS().autoSettle = { ok: false };
    run = start({ width: 1920, height: 1080 });
    await run.done;
    expect(mockS().deleted).toEqual([]);
  });

  it("NFR-03 지우기가 throw해도 흐름은 그대로 ready로 끝나고 로그에 경로가 없다", async () => {
    const { run } = await compressedRun(() => (mockS().deleteThrows = true));
    await run.done;
    expect(run.phases.at(-1)?.kind).toBe("ready");
    expectCleanLogs();
  });
});

// ===========================================================================
// 완료 조건 12: 이어 올리기는 줄인 파일로, 다시 줄이지 않는다
// ===========================================================================

describe("#150 C12 업로드가 끊기면 줄인 파일로 이어 올린다(다시 줄이지 않는다) — NFR-03", () => {
  it("NFR-03 둘째 조각에서 끊김 → bytes */전체 → 이어 보내기. compress 1회, create-video-upload 1회, 모든 Content-Range 전체 = 줄인 크기", async () => {
    const size = upload.CHUNK_BYTES * 2 + 4321;
    mockS().dropPutAt.add(2);
    const run = start({ width: 1920, height: 1080 });
    await until(() => mockS().compressCalls.length === 1);
    const out = `${CACHE}/qa150-compressed-resume.mp4`;
    mockS().compressCalls[0]!.settle({ ok: true, uri: out, size });
    await run.done;
    expect(mockS().compressCalls).toHaveLength(1);
    expect(mockS().invokes).toEqual(["create-video-upload"]);
    expect(mockS().puts.map((p) => p.range)).toEqual([
      `bytes 0-${upload.CHUNK_BYTES - 1}/${size}`,
      `bytes ${upload.CHUNK_BYTES}-${upload.CHUNK_BYTES * 2 - 1}/${size}`,
      `bytes */${size}`,
      `bytes ${upload.CHUNK_BYTES}-${upload.CHUNK_BYTES * 2 - 1}/${size}`,
      `bytes ${upload.CHUNK_BYTES * 2}-${size - 1}/${size}`,
    ]);
    expect(run.phases.some((p) => p.kind === "reconnecting")).toBe(true);
    expect(run.phases.at(-1)?.kind).toBe("ready");
    expect(mockS().deleted.map(bare)).toContain(bare(out));
  }, 60_000);
});

// ===========================================================================
// 완료 조건 13: 로그
// ===========================================================================

describe("#150 C13 로그에 파일 경로·영상 id·사용자 id를 남기지 않는다(오류 이름만) — HW-12", () => {
  it.each([
    ["missing", () => (mockS().mode = "missing")],
    ["noNative", () => (mockS().mode = "noNative")],
    ["reject", () => (mockS().autoSettle = { ok: false })],
    [
      "지우기 throw",
      () => {
        mockS().autoSettle = { ok: true, size: SMALL_SIZE };
        mockS().deleteThrows = true;
      },
    ],
    [
      "create-video-upload 실패",
      () => {
        mockS().autoSettle = { ok: true, size: SMALL_SIZE };
        mockS().invokeFails = true;
      },
    ],
  ] as [string, () => void][])(
    "HW-12 %s: console 어느 줄에도 경로·id·URL·오류 메시지가 없다",
    async (_n, setup) => {
      setup();
      loadUpload();
      const run = start({ width: 1920, height: 1080 });
      await run.done;
      expectCleanLogs();
    },
  );
});

// ===========================================================================
// 의존성·설정
// ===========================================================================

const APP_DIR = join(__dirname, "..", "..");
const pkg = () =>
  JSON.parse(readFileSync(join(APP_DIR, "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
const appJson = () =>
  JSON.parse(readFileSync(join(APP_DIR, "app.json"), "utf8")) as {
    expo?: { plugins?: unknown[] };
  };

describe("#150 의존성·설정 — HW-08 (팀장 결정 2026-12-21 (2))", () => {
  it("HW-08 apps/mobile/package.json dependencies에 react-native-compressor가 있다(버전 범위 글자)", () => {
    expect(pkg().dependencies?.["react-native-compressor"]).toMatch(/^[~^]?\d+\.\d+\.\d+/);
  });

  it("HW-08 react-native-compressor 말고는 의존성이 main(6b71482)과 같다: 다른 추가·제거·버전 변경 없음(#155 expo-dev-client는 155-dev-build가 본다)", () => {
    const p = pkg();
    const deps = { ...(p.dependencies ?? {}) };
    delete deps["react-native-compressor"];
    // #155(2026-12-21 팀장 결정 (3))으로 더해지는 한 줄. 그 버전·다른 줄 고정은 155-dev-build.test.ts(QA)
    delete deps["expo-dev-client"];
    // #164 T1 A(EAS Update)로 더해지는 한 줄. 그 버전은 164-pilot-build.test.ts(QA)
    delete deps["expo-updates"];
    // #192(2026-12-28, 이슈 #192 범위)으로 react-native-web 한 줄이 더해진다. 그 버전은 192-web-static.test.ts가 본다(QA)
    delete deps["react-native-web"];
    // #195(2027-01-01, 이슈 #195 범위: wrangler는 의존성이든 npx든 개발 판단)으로 devDependencies에 wrangler 한 줄이 더해질 수 있다. 그 줄은 195-web-deploy.test.ts가 본다(QA)
    const devDeps = { ...(p.devDependencies ?? {}) };
    delete devDeps["wrangler"];
    expect({ dependencies: deps, devDependencies: devDeps }).toEqual(BASELINE_DEPS);
  });

  it("HW-08 app.json expo.plugins에 react-native-compressor 설정 플러그인이 있다", () => {
    const names = (appJson().expo?.plugins ?? []).map((p) => (Array.isArray(p) ? p[0] : p));
    expect(names).toContain("react-native-compressor");
  });

  // expo-image-picker 권한 문구는 #164(HW-09 [새로 촬영])가 바꾼다 → 164-pilot-build.test.ts
  it("HW-08 app.json의 다른 plugins 항목은 main 그대로다(expo-image-picker는 이름만)", () => {
    const name = (p: unknown) => (Array.isArray(p) ? p[0] : p);
    const rest = (appJson().expo?.plugins ?? []).filter(
      (p) => name(p) !== "react-native-compressor",
    );
    expect(rest.map((p) => (name(p) === "expo-image-picker" ? name(p) : p))).toEqual(
      BASELINE_PLUGINS.map((p) => (name(p) === "expo-image-picker" ? name(p) : p)),
    );
  });
});

// 2026-12-21 origin/main(6b71482) apps/mobile/app.json expo.plugins 그대로(QA가 복사)
const BASELINE_PLUGINS = [
  "expo-router",
  [
    "expo-image-picker",
    {
      photosPermission: "프로필 사진을 고르려면 사진 보관함 접근이 필요해요.",
      cameraPermission: false,
      microphonePermission: false,
    },
  ],
  "expo-notifications",
];

// 2026-12-21 origin/main(6b71482) apps/mobile/package.json 그대로(QA가 복사)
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
