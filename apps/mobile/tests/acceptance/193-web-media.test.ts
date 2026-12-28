// #193 웹 앱 2 인수 테스트(QA) — 모듈 테스트: 웹 영상 고르기·올리기(이어 올리기·줄이기 없음)·프로필 사진, 네이티브 회귀 없음.
// 근거: 이슈 #193 조사·범위·완료 조건 1~5·8·16, docs/tech-stack.md 3.3("모듈이 없으면 원본")·3.13(영상 업로드·720p·촬영·
//   프로필 사진 줄), docs/decisions.md 2026-12-28(T6 "웹 촬영 길이는 고른 뒤 판정, 길이를 모르면 서버 웹훅 판정").
//   PRD HW-04, HW-08, HW-09, NFR-01, NFR-03, AUTH-06.
//
// 대상: apps/mobile/src/video/pick.ts pickVideo, src/video/upload.ts runVideoUpload, src/signup/api.ts pickAndUploadProfilePhoto.
// 방법(#145·#192와 같은 방법): jest.resetModules 뒤 앱 모듈을 읽기 전에 react-native Platform.OS를 "web"(또는 "ios")으로 둔다.
//   - expo-file-system(대역): 웹에서 `new File(...)`을 부르면 예외(웹 미지원, 이슈 조사표). 네이티브는 대역 파일 표를 읽는다.
//   - 웹에서 고른 파일: expo-image-picker 웹처럼 asset.uri = `blob:<웹 주소>/<id>`, asset.file = 같은 내용의 Blob(File 모양).
//     전역 fetch는 그 blob: 주소에 그 Blob을 돌려준다(Response.blob()·arrayBuffer()).
//     Blob은 전역 Blob을 이은 대역이라 slice(start, end)·arrayBuffer()·bytes()·text()·stream()을 부른 것을 센다.
//   - 업로드 주소(Mux direct upload): 조각 PUT의 Content-Range·본문 바이트를 기록하고, 덜 받았으면 308 + Range(#145와 같다).
//   - react-native-compressor(대역, virtual): Video.compress를 부르면 기록한다.
//   - 프로필 사진: expo-image-manipulator 웹처럼 saveAsync가 `blob:` 주소를 돌려주고, fetch가 그 JPEG 바이트를 준다.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(문서에 없는 구체 사항). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// - 웹 분기는 실행 때 react-native `Platform.OS === "web"`으로 한다(#192와 같다. `.web.ts` 파일은 이 하네스가 고르지 못한다).
// - 웹 영상 읽기: expo-file-system을 부르지 않는다. 고른 파일을 Blob으로 얻어(asset.file 또는 fetch(asset.uri).blob()) 조각마다
//   `Blob.slice(start, end)`로 자른 것(또는 그 바이트)을 같은 업로드 주소에 PUT한다. 파일 전체를 한 번에 메모리로 읽지 않는다
//   (전체 Blob의 arrayBuffer()·bytes()·text()·stream()과 fetch 응답의 arrayBuffer()를 부르지 않는다. 300MB 영상이 메모리에 다 올라간다).
//   Content-Range·조각 크기(CHUNK_BYTES)·이어 올리기(끊김 → `bytes */전체` → 308 Range 다음부터, 같은 주소, 업로드를 새로 만들지 않음)는
//   네이티브와 같다(NFR-03).
// - pickVideo가 웹에서 돌려주는 picked.video를 그대로 runVideoUpload 입력에 펼쳐 넣으면 올라가야 한다
//   (`runVideoUpload({ ...picked.video, client, request, token, onPhase, onCreated })`). 웹에서 Blob이 더 필요하면
//   PickedVideo에 필드를 더해도 된다(useVideoUploads가 그 필드를 넘긴다).
// - 웹 720p 줄이기: react-native-compressor를 부르지 않고 원본을 올린다. "compressing" 단계를 알리지 않는다(HW-08, 3.3).
// - 웹 길이 판정(T6): asset.duration(밀리초)이 있으면 지금처럼 고른 직후 판정(5분 넘으면 tooLong, 올리지 않음).
//   없으면 durationSec null로 올리고, 서버(mux-webhook)가 videos.upload_status를 failed로 바꾸면 failed(reason "processing").
//   새로 촬영(camera)도 같다(사파리는 videoMaxDuration을 지키지 않는다).
// - 웹 프로필 사진: expo-file-system을 부르지 않고 saveAsync 결과 주소를 fetch로 읽어 올린다. 올린 바이트 = 줄여 저장한 이미지 바이트.
//   올리기 계약(profile-images, `<user_id>/<32자>.jpg`, image/jpeg, upsert false)과 실패 로그(`[photo] upload failed at <단계>: <종류>`,
//   0바이트·최대 초과는 size, 읽기 실패는 read)는 #138·#145 그대로. 본문은 ArrayBuffer·Uint8Array·Blob 무엇이든 된다.
// - 네이티브(iOS·Android)는 지금처럼 expo-file-system으로 읽고 720p보다 크면 줄인다(#145·#150 판정 그대로).
import type { SupabaseClient } from "@supabase/supabase-js";
import { PROFILE_IMAGE_MAX_BYTES } from "@vocals/shared";
import type * as ReactNativeModule from "react-native";
import type * as PickModule from "../../src/video/pick";
import type * as UploadModule from "../../src/video/upload";
import type * as SignupApiModule from "../../src/signup/api";

jest.mock("expo-file-system", () => mockFileSystemModule(), { virtual: true });
jest.mock("expo-file-system/next", () => mockFileSystemModule(), { virtual: true });
jest.mock("expo-image-picker", () => mockImagePickerModule(), { virtual: true });
jest.mock("expo-image-manipulator", () => mockImageManipulatorModule(), { virtual: true });
jest.mock("react-native-compressor", () => mockCompressorModule(), { virtual: true });

// ---------------------------------------------------------------------------
// 데이터
// ---------------------------------------------------------------------------

const USER_ID = "8f0c1a2b-1930-4c38-9e13-193193193193";
const WEB_ORIGIN = "https://vocals-web.qa193.example";
const VIDEO_BLOB_URI = `${WEB_ORIGIN.replace("https://", "blob:https://")}/0d9a7c1e-qa193-video`;
const PHOTO_PICKED_URI = `${WEB_ORIGIN.replace("https://", "blob:https://")}/1e2b3c4d-qa193-picked`;
const PHOTO_SAVED_URI = `${WEB_ORIGIN.replace("https://", "blob:https://")}/2f3a4b5c-qa193-saved`;
const NATIVE_VIDEO_URI = "file:///data/user/0/com.bbak.vocals/cache/ImagePicker/qa193.mp4";
const NATIVE_COMPRESSED_URI = "file:///data/user/0/com.bbak.vocals/cache/qa193-compressed.mp4";
const UPLOAD_URL = "https://storage.googleapis.com/video-storage-us-east1-uploads/qa193-upload-1";
const VIDEO_ID = "c0ffee00-0193-4000-8000-000000000193";

type Os = "ios" | "android" | "web";

interface Put {
  range: string;
  start: number | null;
  end: number | null;
  total: number | null;
  body: unknown;
}

interface Doubles {
  platform: Os;
  /** 웹 blob:·data: 주소 → 그 Blob(뿌리) */
  blobs: Map<string, Uint8Array>;
  /** 뿌리 Blob 전체 읽기(arrayBuffer·bytes·text·stream, fetch 응답 arrayBuffer·bytes·text) */
  fullReads: string[];
  /** 뿌리 Blob slice 호출 */
  slices: { start: number; end: number }[];
  /** blob:·data: 주소로 간 fetch */
  localFetches: string[];
  /** 웹에서 expo-file-system을 부른 기록 */
  fileSystemOnWeb: string[];
  /** 네이티브 파일 표 */
  nativeFiles: Map<string, Uint8Array>;
  nativeOpened: string[];
  compressCalls: string[];
  /** 다음 고르기 결과(assets[0]) */
  nextAsset: Record<string, unknown> | null;
  cameraCalls: unknown[];
  libraryCalls: unknown[];
  /** 저장한 사진 주소(saveAsync uri) */
  savedUri: string;
  photoUploads: { bucket: string; path: string; body: unknown; options: unknown }[];
  puts: Put[];
  dropPutAt: Set<number>;
  dataPuts: number;
  accepted: number;
  invokes: { name: string; body: unknown }[];
  /** videos 행 upload_status(웹훅이 바꾼 값) */
  videoStatus: "ready" | "failed" | "uploading";
  videoDuration: number | null;
}

function mockS(): Doubles {
  const g = globalThis as unknown as { __qa193m?: Doubles };
  if (!g.__qa193m) g.__qa193m = freshDoubles();
  return g.__qa193m;
}

function freshDoubles(): Doubles {
  return {
    platform: "web",
    blobs: new Map(),
    fullReads: [],
    slices: [],
    localFetches: [],
    fileSystemOnWeb: [],
    nativeFiles: new Map(),
    nativeOpened: [],
    compressCalls: [],
    nextAsset: null,
    cameraCalls: [],
    libraryCalls: [],
    savedUri: PHOTO_SAVED_URI,
    photoUploads: [],
    puts: [],
    dropPutAt: new Set(),
    dataPuts: 0,
    accepted: -1,
    invokes: [],
    videoStatus: "ready",
    videoDuration: 42,
  };
}

/** 내용이 위치마다 다른 바이트(조각 범위가 어긋나면 드러난다) */
function patternBytes(length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) out[i] = (i * 31 + seed + (i >> 8) * 7) & 0xff;
  if (length >= 4) out.set([0xff, 0xd8, 0xff, 0xe0]);
  return out;
}

// ---------------------------------------------------------------------------
// 웹 Blob 대역(전역 Blob을 잇는다: new Blob([조각])·instanceof Blob도 된다)
// ---------------------------------------------------------------------------

const BYTES = Symbol("qa193-bytes");

function makeTrackedBlob(data: Uint8Array, type: string, name: string, root: string | null): Blob {
  const Base = globalThis.Blob;
  class QaBlob extends Base {
    readonly [BYTES]: Uint8Array;
    readonly name = name;
    readonly lastModified = 1_766_900_000_000;
    constructor() {
      super([data as never], { type } as never);
      this[BYTES] = data;
    }
    override slice(start?: number, end?: number, contentType?: string): Blob {
      const size = data.byteLength;
      const norm = (v: number | undefined, d: number) =>
        v === undefined ? d : v < 0 ? Math.max(size + v, 0) : Math.min(v, size);
      const s = norm(start, 0);
      const e = Math.max(norm(end, size), s);
      if (root) mockS().slices.push({ start: s, end: e });
      return makeTrackedBlob(data.subarray(s, e), contentType ?? "", name, null);
    }
    override async arrayBuffer(): Promise<ArrayBuffer> {
      if (root) mockS().fullReads.push(`${root} blob.arrayBuffer()`);
      return data.slice().buffer as ArrayBuffer;
    }
    override async bytes(): Promise<Uint8Array<ArrayBuffer>> {
      if (root) mockS().fullReads.push(`${root} blob.bytes()`);
      return data.slice();
    }
    override async text(): Promise<string> {
      if (root) mockS().fullReads.push(`${root} blob.text()`);
      return Buffer.from(data).toString("latin1");
    }
    override stream(): ReturnType<Blob["stream"]> {
      if (root) mockS().fullReads.push(`${root} blob.stream()`);
      return super.stream();
    }
  }
  return new QaBlob();
}

/** 웹에서 고른 파일(blob: 주소)을 등록한다 */
function registerWebFile(uri: string, data: Uint8Array) {
  mockS().blobs.set(uri, data);
}
function webBlobOf(uri: string, type: string, name: string): Blob {
  const data = mockS().blobs.get(uri);
  if (!data) throw new Error(`QA 대역: 모르는 blob 주소 ${uri}`);
  return makeTrackedBlob(data, type, name, uri);
}

// ---------------------------------------------------------------------------
// expo-file-system 대역: 웹에서는 예외, 네이티브는 파일 표
// ---------------------------------------------------------------------------

function mockFileSystemModule() {
  const lookup = (uri: string) => {
    const bare = (u: string) => u.replace(/^file:\/\//, "");
    for (const [k, v] of mockS().nativeFiles) if (bare(k) === bare(uri)) return v;
    return undefined;
  };
  class File {
    readonly uri: string;
    constructor(...parts: unknown[]) {
      this.uri = parts.map((p) => String((p as { uri?: string })?.uri ?? p)).join("/");
      if (mockS().platform === "web") {
        mockS().fileSystemOnWeb.push(this.uri);
        throw new Error("QA 대역: expo-file-system File은 웹에서 동작하지 않는다");
      }
      mockS().nativeOpened.push(this.uri);
    }
    get exists() {
      return lookup(this.uri) !== undefined;
    }
    get size() {
      return lookup(this.uri)?.byteLength ?? 0;
    }
    async bytes() {
      const d = lookup(this.uri);
      if (!d) throw new Error("QA 대역: 파일 없음");
      return d.slice();
    }
    async arrayBuffer() {
      return (await this.bytes()).buffer;
    }
    open() {
      const data = lookup(this.uri);
      if (!data) throw new Error("QA 대역: 파일 없음");
      const handle = {
        offset: 0 as number | null,
        size: data.byteLength,
        readBytes(length: number) {
          const from = handle.offset ?? 0;
          const chunk = data.slice(from, Math.min(from + length, data.byteLength));
          handle.offset = from + chunk.byteLength;
          return chunk;
        },
        close() {
          handle.offset = null;
        },
      };
      return handle;
    }
    delete() {
      // 임시 파일 정리(아무 일도 하지 않음)
    }
  }
  class Directory {
    readonly uri: string;
    constructor(...parts: unknown[]) {
      this.uri = parts.map(String).join("/");
    }
  }
  return { __esModule: true, File, Directory, Paths: { cache: new Directory("file:///cache") } };
}

// ---------------------------------------------------------------------------
// 고르기·줄이기 대역
// ---------------------------------------------------------------------------

function mockImagePickerModule() {
  const granted = { status: "granted", granted: true, canAskAgain: true, expires: "never" };
  const result = () => {
    const asset = mockS().nextAsset;
    return asset ? { canceled: false, assets: [asset] } : { canceled: true, assets: null };
  };
  return {
    requestCameraPermissionsAsync: async () => granted,
    getCameraPermissionsAsync: async () => granted,
    requestMediaLibraryPermissionsAsync: async () => granted,
    getMediaLibraryPermissionsAsync: async () => granted,
    launchCameraAsync: async (options?: unknown) => {
      mockS().cameraCalls.push(options ?? null);
      return result();
    },
    launchImageLibraryAsync: async (options?: unknown) => {
      mockS().libraryCalls.push(options ?? null);
      return result();
    },
    MediaTypeOptions: { Images: "Images", All: "All", Videos: "Videos" },
    PermissionStatus: { GRANTED: "granted", DENIED: "denied", UNDETERMINED: "undetermined" },
  };
}

function mockImageManipulatorModule() {
  const context = {
    resize: () => context,
    rotate: () => context,
    crop: () => context,
    reset: () => context,
    renderAsync: async () => ({
      width: 768,
      height: 1024,
      saveAsync: async () => ({ uri: mockS().savedUri, width: 768, height: 1024 }),
    }),
  };
  return {
    SaveFormat: { JPEG: "jpeg", PNG: "png", WEBP: "webp" },
    ImageManipulator: { manipulate: () => context },
    useImageManipulator: () => context,
  };
}

function mockCompressorModule() {
  const Video = {
    compress: async (uri: string) => {
      mockS().compressCalls.push(uri);
      mockS().nativeFiles.set(NATIVE_COMPRESSED_URI, patternBytes(1000, 77));
      return NATIVE_COMPRESSED_URI;
    },
    cancelCompression: () => undefined,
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
    blob: async () => new Blob([]),
    arrayBuffer: async () => new ArrayBuffer(0),
  };
}

/** blob: 주소 응답. blob()은 그 Blob, 그 밖의 읽기는 전체 읽기로 센다 */
function blobResponse(uri: string, data: Uint8Array, type: string) {
  return {
    ok: true,
    status: 200,
    url: uri,
    headers: {
      get: (n: string) =>
        n.toLowerCase() === "content-type"
          ? type
          : n.toLowerCase() === "content-length"
            ? String(data.byteLength)
            : null,
      has: (n: string) => ["content-type", "content-length"].includes(n.toLowerCase()),
    },
    blob: async () => makeTrackedBlob(data, type, "picked", uri),
    arrayBuffer: async () => {
      mockS().fullReads.push(`${uri} response.arrayBuffer()`);
      return data.slice().buffer as ArrayBuffer;
    },
    bytes: async () => {
      mockS().fullReads.push(`${uri} response.bytes()`);
      return data.slice();
    },
    text: async () => {
      mockS().fullReads.push(`${uri} response.text()`);
      return Buffer.from(data).toString("latin1");
    },
    json: async () => ({}),
  };
}

let onDataPut: ((n: number) => void) | null = null;

function installFetch() {
  globalThis.fetch = (async (
    input: unknown,
    init?: { method?: string; headers?: unknown; body?: unknown },
  ) => {
    const url =
      typeof input === "string" ? input : String((input as { url?: string })?.url ?? input);
    const s = mockS();
    if (/^(blob|data):/i.test(url)) {
      s.localFetches.push(url);
      const data = s.blobs.get(url);
      if (!data) throw new TypeError("Failed to fetch");
      return blobResponse(url, data, url === VIDEO_BLOB_URI ? "video/mp4" : "image/jpeg");
    }
    if (url !== UPLOAD_URL) throw new TypeError(`QA 대역: 모르는 주소 ${url}`);
    const method = (init?.method ?? "GET").toUpperCase();
    if (method !== "PUT") return response(405);
    const range = headerOf(init, "content-range") ?? "";
    const m = range.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
    const q = range.match(/^bytes \*\/(\d+)$/);
    s.puts.push({
      range,
      start: m ? Number(m[1]) : null,
      end: m ? Number(m[2]) : null,
      total: m ? Number(m[3]) : q ? Number(q[1]) : null,
      body: init?.body,
    });
    if (m) {
      s.dataPuts += 1;
      onDataPut?.(s.dataPuts);
      if (s.dropPutAt.has(s.dataPuts)) throw new TypeError("Failed to fetch");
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

/** 본문 → 바이트. ArrayBuffer·Uint8Array·Blob(대역·진짜) 무엇이든 */
async function bytesOfBody(body: unknown): Promise<Uint8Array | null> {
  if (body === undefined || body === null) return new Uint8Array(0);
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (ArrayBuffer.isView(body))
    return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
  const tracked = (body as { [BYTES]?: Uint8Array })[BYTES];
  if (tracked) return tracked;
  if (body instanceof Blob) return new Uint8Array(await Blob.prototype.arrayBuffer.call(body));
  return null;
}

function sameBytes(a: Uint8Array | null, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.byteLength) return false;
  return Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
}

// ---------------------------------------------------------------------------
// 가짜 client
// ---------------------------------------------------------------------------

function videoClient(): SupabaseClient {
  return {
    functions: {
      invoke: async (name: string, options?: { body?: unknown }) => {
        mockS().invokes.push({ name, body: options?.body });
        return { data: { ok: true, video_id: VIDEO_ID, upload_url: UPLOAD_URL }, error: null };
      },
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { upload_status: mockS().videoStatus, duration_sec: mockS().videoDuration },
            error: null,
          }),
        }),
      }),
    }),
  } as unknown as SupabaseClient;
}

function photoClient(): SupabaseClient {
  return {
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, body: unknown, options?: unknown) => {
          mockS().photoUploads.push({ bucket, path, body, options });
          return { data: { path, id: "obj-193", fullPath: `${bucket}/${path}` }, error: null };
        },
        getPublicUrl: (path: string) => ({
          data: {
            publicUrl: `https://qa193proj.supabase.co/storage/v1/object/public/${bucket}/${path}`,
          },
        }),
        remove: async () => ({ data: [], error: null }),
      }),
    },
    auth: {},
  } as unknown as SupabaseClient;
}

// ---------------------------------------------------------------------------
// 플랫폼별로 앱 모듈 읽기(#192와 같은 방법)
// ---------------------------------------------------------------------------

const sharedRN = jest.requireActual("react-native") as typeof ReactNativeModule;
const realPlatform = { OS: sharedRN.Platform.OS, select: sharedRN.Platform.select };

function setPlatform(os: Os) {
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

type Modules = {
  pick: typeof PickModule;
  upload: typeof UploadModule;
  api: typeof SignupApiModule;
};
function load(os: Os): Modules {
  jest.resetModules();
  jest.doMock("react-native", () => sharedRN);
  mockS().platform = os;
  setPlatform(os);
  const modules = {
    /* eslint-disable @typescript-eslint/no-require-imports */
    pick: require("../../src/video/pick") as typeof PickModule,
    upload: require("../../src/video/upload") as typeof UploadModule,
    api: require("../../src/signup/api") as typeof SignupApiModule,
    /* eslint-enable @typescript-eslint/no-require-imports */
  };
  // expo 모듈을 다시 읽으면 winter 런타임이 전역 fetch를 바꿔 끼운다(#76·#182). 읽은 뒤에 대역을 건다
  installFetch();
  return modules;
}

/** 웹에서 고른 영상 asset(expo-image-picker 웹 모양) */
function webVideoAsset(data: Uint8Array, extra: Record<string, unknown> = {}) {
  registerWebFile(VIDEO_BLOB_URI, data);
  return {
    uri: VIDEO_BLOB_URI,
    width: 1280,
    height: 720,
    duration: 95_000,
    type: "video",
    mimeType: "video/mp4",
    fileName: "qa193-practice.mp4",
    fileSize: data.byteLength,
    file: webBlobOf(VIDEO_BLOB_URI, "video/mp4", "qa193-practice.mp4"),
    ...extra,
  };
}

type Phase = UploadModule.UploadPhase;

/** pickVideo → (골랐으면) runVideoUpload. 웹이 돌려준 picked.video를 그대로 펼쳐 넣는다 */
async function pickAndUpload(
  m: Modules,
  source: "camera" | "gallery",
  request: UploadModule.UploadRequest,
  opts: { cancelAtPut?: number } = {},
) {
  const picked = await m.pick.pickVideo(source);
  const phases: Phase[] = [];
  const created: string[] = [];
  if (picked.kind !== "picked") return { picked, phases, created };
  const token = { cancelled: false };
  if (opts.cancelAtPut) {
    const at = opts.cancelAtPut;
    onDataPut = (n) => {
      if (n === at) token.cancelled = true;
    };
  }
  await m.upload.runVideoUpload({
    ...picked.video,
    client: videoClient(),
    request,
    token,
    onPhase: (p) => phases.push(p),
    onCreated: (id) => created.push(id),
  });
  return { picked, phases, created };
}

/** 데이터 조각 PUT마다: Content-Range 범위와 본문 바이트가 파일의 그 범위와 같은지 */
async function chunkReport(file: Uint8Array) {
  const data = mockS().puts.filter((p) => p.start !== null);
  const report: string[] = [];
  for (const p of data) {
    const got = await bytesOfBody(p.body);
    const want = file.subarray(p.start ?? 0, (p.end ?? -1) + 1);
    const ok = p.total === file.byteLength && sameBytes(got, want);
    report.push(`${p.range} ${ok ? "맞음" : `다름(본문 ${got ? got.byteLength : "?"}바이트)`}`);
  }
  return report;
}

// ---------------------------------------------------------------------------

const realFetch = globalThis.fetch;
const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug"] as const;
let consoleSpies: jest.SpyInstance[] = [];
const photoLines = () =>
  consoleSpies
    .flatMap((s) => s.mock.calls.map((a: unknown[]) => a.map(String).join(" ")))
    .filter((l) => l.includes("[photo]"));
const PHOTO_LINE = /^\[photo\] upload failed at (manipulate|save|read|size|upload): (.+)$/;

beforeEach(() => {
  (globalThis as unknown as { __qa193m?: Doubles }).__qa193m = freshDoubles();
  onDataPut = null;
  installFetch();
  consoleSpies = CONSOLE_METHODS.map((m) =>
    jest.spyOn(console, m).mockImplementation(() => undefined),
  );
});
afterEach(() => {
  globalThis.fetch = realFetch;
  restorePlatform();
  jest.restoreAllMocks();
});

jest.setTimeout(120_000);

const REQUESTS: [string, UploadModule.UploadRequest][] = [
  ["S-15 연습 영상(practice)", { purpose: "practice", homework_id: "hw-qa193" }],
  ["T-15 예시 영상(example)", { purpose: "example" }],
];

// ===========================================================================
// 완료 조건 1·5: 웹 갤러리 영상이 올라가고 "영상 준비 중" → 재생 가능(ready)
// ===========================================================================

describe("#193 완료 조건 1·5 웹에서 고른 영상을 Blob 조각으로 같은 주소에 올리고 준비되면 ready — HW-09 HW-04 NFR-03", () => {
  it.each(REQUESTS)(
    "HW-09 HW-04 웹 %s: 조각 PUT의 Content-Range가 `bytes s-e/파일 크기`이고 본문이 파일의 그 범위 바이트다(조각 3개) → 영상 준비 중 → ready",
    async (_name, request) => {
      const m = load("web");
      const CHUNK = m.upload.CHUNK_BYTES;
      const size = CHUNK * 2 + 12_345;
      const file = patternBytes(size, 41);
      mockS().nextAsset = webVideoAsset(file);
      const { picked, phases, created } = await pickAndUpload(m, "gallery", request);
      expect(picked.kind).toBe("picked");
      expect(await chunkReport(file)).toEqual([
        `bytes 0-${CHUNK - 1}/${size} 맞음`,
        `bytes ${CHUNK}-${CHUNK * 2 - 1}/${size} 맞음`,
        `bytes ${CHUNK * 2}-${size - 1}/${size} 맞음`,
      ]);
      expect(mockS().invokes.map((i) => i.name)).toEqual(["create-video-upload"]);
      expect(mockS().invokes[0]?.body).toEqual(request);
      expect(created).toEqual([VIDEO_ID]);
      expect(phases.map((p) => p.kind)).toContain("processing");
      expect(phases.at(-1)).toEqual({ kind: "ready", durationSec: 42 });
    },
  );

  it("NFR-03 웹 영상 읽기에 expo-file-system을 쓰지 않는다(웹 미지원)", async () => {
    const m = load("web");
    const file = patternBytes(m.upload.CHUNK_BYTES + 99, 42);
    mockS().nextAsset = webVideoAsset(file);
    const { phases } = await pickAndUpload(m, "gallery", REQUESTS[0]![1]);
    expect(mockS().fileSystemOnWeb).toEqual([]);
    expect(phases.at(-1)?.kind).toBe("ready");
  });

  it("NFR-03 웹에서 파일 전체를 한 번에 메모리로 읽지 않는다: 전체 Blob·fetch 응답의 arrayBuffer·bytes·text·stream 0회, 조각마다 slice, 본문은 CHUNK_BYTES 이하", async () => {
    const m = load("web");
    const CHUNK = m.upload.CHUNK_BYTES;
    const file = patternBytes(CHUNK * 2 + 7, 43);
    mockS().nextAsset = webVideoAsset(file);
    await pickAndUpload(m, "gallery", REQUESTS[0]![1]);
    expect(mockS().fullReads).toEqual([]);
    expect(mockS().slices.map((s) => `${s.start}-${s.end}`)).toEqual(
      expect.arrayContaining([
        `0-${CHUNK}`,
        `${CHUNK}-${CHUNK * 2}`,
        `${CHUNK * 2}-${CHUNK * 2 + 7}`,
      ]),
    );
    for (const p of mockS().puts.filter((x) => x.start !== null)) {
      const got = await bytesOfBody(p.body);
      expect(got?.byteLength ?? Infinity).toBeLessThanOrEqual(CHUNK);
    }
  });

  it("HW-09 경계값: 정확히 한 조각(CHUNK_BYTES)인 웹 파일은 PUT 한 번 `bytes 0-(C-1)/C`", async () => {
    const m = load("web");
    const C = m.upload.CHUNK_BYTES;
    const file = patternBytes(C, 44);
    mockS().nextAsset = webVideoAsset(file);
    const { phases } = await pickAndUpload(m, "gallery", REQUESTS[0]![1]);
    expect(await chunkReport(file)).toEqual([`bytes 0-${C - 1}/${C} 맞음`]);
    expect(phases.at(-1)?.kind).toBe("ready");
  });
});

// ===========================================================================
// 완료 조건 2: 웹 이어 올리기
// ===========================================================================

describe("#193 완료 조건 2 웹에서 끊겼다 다시 연결되면 받은 곳부터 같은 주소로 이어 올린다 — NFR-03", () => {
  it("NFR-03 둘째 조각에서 끊기면 '다시 연결하는 중' → `bytes */전체`로 묻고 → 308 Range 다음부터 같은 주소로 이어 보낸다. 이어 보낸 본문도 파일 바이트와 같다", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
    try {
      const m = load("web");
      const C = m.upload.CHUNK_BYTES;
      const size = C * 2 + 500;
      const file = patternBytes(size, 51);
      mockS().nextAsset = webVideoAsset(file);
      mockS().dropPutAt.add(2);
      const run = pickAndUpload(m, "gallery", REQUESTS[0]![1]);
      for (let i = 0; i < 200 && mockS().puts.filter((p) => p.end === size - 1).length === 0; i++)
        await jest.advanceTimersByTimeAsync(1000);
      for (let i = 0; i < 20; i++) await jest.advanceTimersByTimeAsync(2000);
      const { phases } = await run;
      const ranges = mockS().puts.map((p) => p.range);
      expect(ranges).toEqual([
        `bytes 0-${C - 1}/${size}`,
        `bytes ${C}-${C * 2 - 1}/${size}`,
        `bytes */${size}`,
        `bytes ${C}-${C * 2 - 1}/${size}`,
        `bytes ${C * 2}-${size - 1}/${size}`,
      ]);
      expect(phases.map((p) => p.kind)).toContain("reconnecting");
      expect(mockS().invokes.filter((i) => i.name === "create-video-upload")).toHaveLength(1);
      const sent = mockS().puts.filter((p) => p.start !== null && p !== mockS().puts[1]);
      for (const p of sent) {
        const got = await bytesOfBody(p.body);
        expect(sameBytes(got, file.subarray(p.start ?? 0, (p.end ?? -1) + 1))).toBe(true);
      }
      expect(phases.at(-1)).toEqual({ kind: "ready", durationSec: 42 });
    } finally {
      jest.useRealTimers();
    }
  });

  it("NFR-03 웹 취소: 첫 조각을 보내는 중에 멈추면 더 보내지 않고 더 알리지 않는다", async () => {
    const m = load("web");
    const file = patternBytes(m.upload.CHUNK_BYTES * 2 + 3, 52);
    mockS().nextAsset = webVideoAsset(file);
    const { phases } = await pickAndUpload(m, "gallery", REQUESTS[0]![1], { cancelAtPut: 1 });
    expect(mockS().puts.filter((p) => p.start !== null)).toHaveLength(1);
    expect(phases.map((p) => p.kind)).not.toContain("ready");
    expect(phases.map((p) => p.kind)).not.toContain("failed");
  });
});

// ===========================================================================
// 완료 조건 3: 5분 판정(T6)
// ===========================================================================

describe("#193 완료 조건 3 웹 5분 판정: 길이를 알면 올리기 전 안내, 모르면 서버 판정으로 실패 표시 — HW-08 (T6)", () => {
  it.each([
    ["갤러리", "gallery"],
    ["새로 촬영(사파리는 5분에 멈추지 않는다)", "camera"],
  ] as const)(
    "HW-08 웹 %s: 브라우저가 길이 5:20(320000ms)을 주면 tooLong(320초)이고 올리지 않는다",
    async (_name, source) => {
      const m = load("web");
      mockS().nextAsset = webVideoAsset(patternBytes(5000, 61), { duration: 320_000 });
      const { picked } = await pickAndUpload(m, source, REQUESTS[0]![1]);
      expect(picked).toEqual({ kind: "tooLong", seconds: 320 });
      expect(mockS().invokes).toEqual([]);
      expect(mockS().puts).toEqual([]);
    },
  );

  it("HW-08 경계값 웹: 정확히 5:00(300000ms)은 올린다(durationSec 300)", async () => {
    const m = load("web");
    mockS().nextAsset = webVideoAsset(patternBytes(5000, 62), { duration: 300_000 });
    const { picked, phases } = await pickAndUpload(m, "gallery", REQUESTS[0]![1]);
    expect(picked.kind === "picked" && picked.video.durationSec).toBe(300);
    expect(phases.at(-1)?.kind).toBe("ready");
  });

  it.each([
    ["null", null],
    ["없음(undefined)", undefined],
  ])(
    "HW-08 웹 길이를 주지 않으면(duration %s) 고를 때 막지 않고 durationSec null로 올린다. 서버가 failed로 판정하면 failed(reason processing)",
    async (_name, duration) => {
      const m = load("web");
      mockS().nextAsset = webVideoAsset(patternBytes(70_000, 63), { duration });
      mockS().videoStatus = "failed";
      const { picked, phases } = await pickAndUpload(m, "camera", REQUESTS[0]![1]);
      expect(picked.kind).toBe("picked");
      expect(picked.kind === "picked" && picked.video.durationSec).toBeNull();
      expect(mockS().puts.filter((p) => p.end === 69_999)).toHaveLength(1);
      expect(phases.at(-1)).toEqual({ kind: "failed", reason: "processing" });
    },
  );
});

// ===========================================================================
// 완료 조건 4: 웹은 줄이지 않고 원본
// ===========================================================================

describe("#193 완료 조건 4 웹 업로드는 줄이기 단계 없이 원본을 올린다 — HW-08 (tech-stack 3.3·3.13)", () => {
  it.each([
    ["1920×1080", 1920, 1080],
    ["3840×2160", 3840, 2160],
  ])(
    "HW-08 웹 %s 영상: react-native-compressor를 부르지 않고 'compressing' 단계가 없으며 올린 바이트가 원본과 같다",
    async (_name, width, height) => {
      const m = load("web");
      const file = patternBytes(80_000, 71);
      mockS().nextAsset = webVideoAsset(file, { width, height });
      const { phases } = await pickAndUpload(m, "gallery", REQUESTS[0]![1]);
      expect(mockS().compressCalls).toEqual([]);
      expect(phases.map((p) => p.kind)).not.toContain("compressing");
      expect(phases[0]?.kind).toBe("uploading");
      expect(await chunkReport(file)).toEqual([`bytes 0-79999/80000 맞음`]);
    },
  );
});

// ===========================================================================
// 완료 조건 8: 웹 프로필 사진
// ===========================================================================

const PHOTO_SIZE = 48_213;

function webPhoto(saved: Uint8Array | null) {
  registerWebFile(PHOTO_PICKED_URI, patternBytes(PHOTO_SIZE + 77, 99));
  if (saved) registerWebFile(PHOTO_SAVED_URI, saved);
  mockS().nextAsset = {
    uri: PHOTO_PICKED_URI,
    width: 3024,
    height: 4032,
    type: "image",
    mimeType: "image/jpeg",
    fileName: "IMG_0193.JPG",
    file: webBlobOf(PHOTO_PICKED_URI, "image/jpeg", "IMG_0193.JPG"),
  };
}
async function runPhoto(m: Modules) {
  return m.api
    .pickAndUploadProfilePhoto(photoClient(), USER_ID, () => undefined)
    .then(
      (value) => ({ ok: true as const, value }),
      (error: unknown) => ({ ok: false as const, error }),
    );
}

describe("#193 완료 조건 8 웹 C-05·T-03 프로필 사진: 줄여 저장한 이미지를 읽어 올린다 — NFR-01 AUTH-06", () => {
  it("NFR-01 웹: profile-images에 올라간 바이트가 줄여 저장한 이미지(saveAsync 주소) 바이트와 같고 공개 주소를 돌려준다", async () => {
    const m = load("web");
    const saved = patternBytes(PHOTO_SIZE, 81);
    webPhoto(saved);
    const outcome = await runPhoto(m);
    expect(outcome.ok).toBe(true);
    const ups = mockS().photoUploads;
    expect(ups).toHaveLength(1);
    expect(sameBytes(await bytesOfBody(ups[0]?.body), saved)).toBe(true);
    expect(outcome.ok && outcome.value?.url).toMatch(
      new RegExp(`/profile-images/${USER_ID}/[0-9a-f]{32}\\.jpg$`),
    );
  });

  it("NFR-01 웹: expo-file-system을 부르지 않는다", async () => {
    const m = load("web");
    webPhoto(patternBytes(PHOTO_SIZE, 82));
    await runPhoto(m);
    expect(mockS().fileSystemOnWeb).toEqual([]);
    expect(mockS().photoUploads).toHaveLength(1);
  });

  it("AUTH-06 웹 업로드 계약은 그대로: profile-images, '<user_id>/<무작위 32자>.jpg', image/jpeg, upsert false", async () => {
    const m = load("web");
    webPhoto(patternBytes(PHOTO_SIZE, 83));
    await runPhoto(m);
    const up = mockS().photoUploads[0];
    expect(up?.bucket).toBe("profile-images");
    expect(up?.path).toMatch(new RegExp(`^${USER_ID}/[0-9a-f]{32}\\.jpg$`));
    expect(up?.options).toEqual(
      expect.objectContaining({ contentType: "image/jpeg", upsert: false }),
    );
  });

  it.each([
    ["0바이트", () => webPhoto(new Uint8Array(0)), /^(read|size)$/],
    [
      "최대 크기 + 1바이트",
      () => webPhoto(patternBytes(PROFILE_IMAGE_MAX_BYTES + 1, 84)),
      /^size$/,
    ],
    ["저장한 주소를 읽을 수 없음(fetch 실패)", () => webPhoto(null), /^read$/],
  ] as [string, () => void, RegExp][])(
    "AUTH-06 웹 %s: 올리지 않고 실패하며 `[photo] upload failed at <단계>: …` 한 줄",
    async (_name, setup, stage) => {
      const m = load("web");
      setup();
      const outcome = await runPhoto(m);
      expect(outcome.ok).toBe(false);
      expect(mockS().photoUploads).toHaveLength(0);
      const lines = photoLines();
      expect(lines).toHaveLength(1);
      const hit = PHOTO_LINE.exec(lines[0] ?? "");
      expect(hit?.[1]).toMatch(stage);
      for (const bad of [USER_ID, "blob:", WEB_ORIGIN]) expect(lines[0]).not.toContain(bad);
    },
  );
});

// ===========================================================================
// 완료 조건 16: 네이티브 회귀 없음
// ===========================================================================

describe("#193 완료 조건 16 iOS·Android 영상 올리기는 그대로(파일 시스템으로 읽고 720p보다 크면 줄인다) — NFR-01", () => {
  it.each(["ios", "android"] as const)(
    "NFR-01 %s: 1920×1080 영상은 react-native-compressor로 줄이고 줄인 파일을 expo-file-system으로 읽어 올린다",
    async (os) => {
      const m = load(os);
      mockS().nativeFiles.set(NATIVE_VIDEO_URI, patternBytes(90_000, 91));
      mockS().nextAsset = {
        uri: NATIVE_VIDEO_URI,
        width: 1920,
        height: 1080,
        duration: 95_000,
        type: "video",
      };
      const { phases } = await pickAndUpload(m, "gallery", REQUESTS[0]![1]);
      expect(mockS().compressCalls).toEqual([NATIVE_VIDEO_URI]);
      expect(phases.map((p) => p.kind)).toContain("compressing");
      expect(mockS().nativeOpened).toContain(NATIVE_COMPRESSED_URI);
      expect(await chunkReport(patternBytes(1000, 77))).toEqual(["bytes 0-999/1000 맞음"]);
      expect(phases.at(-1)?.kind).toBe("ready");
    },
  );

  it("NFR-01 ios: 새로 촬영은 지금처럼 5분에 멈추게 연다(videoMaxDuration 300)", async () => {
    const m = load("ios");
    mockS().nativeFiles.set(NATIVE_VIDEO_URI, patternBytes(1000, 92));
    mockS().nextAsset = { uri: NATIVE_VIDEO_URI, width: 1280, height: 720, duration: 10_000 };
    await m.pick.pickVideo("camera");
    expect(mockS().cameraCalls[0]).toEqual(expect.objectContaining({ videoMaxDuration: 300 }));
  });
});
