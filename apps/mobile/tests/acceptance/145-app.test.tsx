// #145 [버그] 실기기에서 사진·영상 대신 "File not found" 14바이트가 올라감 — 재현(인수) 테스트(QA).
// 근거: 이슈 #145 완료 조건·원인(storage contentLength 14, Mux asset_errored invalid_input,
//   Expo SDK 58 전역 fetch(expo/fetch)가 퍼센트 인코딩된 file:// 경로에 404 + "File not found"를 돌려줌).
//   요구사항 AUTH-06(사진), HW-04(숙제 영상), NFR-04(로그에 개인정보 없음). 화면 C-05·T-03·S-15·T-15.
//
// 대상: apps/mobile/src/signup/api.ts pickAndUploadProfilePhoto, apps/mobile/src/video/upload.ts runVideoUpload.
// 대역:
//   - 전역 fetch: 로컬 주소(file:·content:·ph:)에는 실기기처럼 404 + 본문 "File not found"(14바이트)를 돌려준다.
//     업로드 주소(Mux)는 조각 PUT을 받아 Content-Range·본문 바이트를 기록한다.
//   - expo-file-system(아직 의존성에 없음, jest.mock virtual): `File`이 대역 파일 표를 읽는다.
//     구현이 어떤 읽기를 쓰든 같은 바이트가 나오게 넓게 만든다:
//     exists·size·type·name·uri·info()·arrayBuffer()·bytes()·bytesSync()·base64()·base64Sync()·text()·
//     slice(start,end)(같은 메서드를 가진 Blob 모양)·open()(FileHandle: offset·size·readBytes(n)·close()).
//     파일이 없으면 exists false, size 0, 읽기는 throw. 'expo-file-system/next'도 같은 모듈로 둔다.
//   - storage·functions·videos 읽기: 가짜 client.
//
// 판정 기준(완료 조건 그대로):
//   - 사진: 올라간 바이트 == 파일 바이트(길이·내용). 14바이트 "File not found"가 올라가지 않는다.
//   - 사진: 파일 없음·읽기 throw·0바이트면 업로드 호출 없음, 실패(throw) + `[photo] upload failed at (read|size): …` 한 줄.
//   - 영상: CHUNK_BYTES보다 큰 파일에서 조각별 Content-Range가 `bytes s-e/파일크기`이고 본문이 파일의 [s, e] 바이트다.
//   - 영상: 파일 없음·0바이트면 업로드 주소로 PUT 없음, 마지막 단계 failed(reason upload).
//   - 사진·영상: 로컬 파일 읽기에 fetch를 부르지 않는다(로컬 주소로 가는 fetch 호출 0회).
//   - 이어 올리기(끊김 → bytes */전체 → 308 Range → 이어 보내기)와 취소는 그대로, 이어 보낸 바이트도 파일과 같다.
//   - 로그에 파일 경로·사용자 id·토큰이 없다.
//   - package.json: expo-file-system(~58.x)만 더해진다.
import type { SupabaseClient } from "@supabase/supabase-js";
import { PROFILE_IMAGE_MAX_BYTES } from "@vocals/shared";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pickAndUploadProfilePhoto } from "../../src/signup/api";
import { CHUNK_BYTES, runVideoUpload, type UploadPhase } from "../../src/video/upload";

jest.mock("expo-file-system", () => mockFileSystemModule(), { virtual: true });
jest.mock("expo-file-system/next", () => mockFileSystemModule(), { virtual: true });
jest.mock("expo-image-picker", () => mockImagePickerModule(), { virtual: true });
jest.mock("expo-image-manipulator", () => mockImageManipulatorModule(), { virtual: true });

// ---------------------------------------------------------------------------
// 대역 상태
// ---------------------------------------------------------------------------

const USER_ID = "8f0c1a2b-1450-4c38-9e13-145145145145";
const TOKEN = "eyJhbGciOiJIUzI1NiJ9.qa145-access-token";
// 실기기 Expo Go 캐시 경로처럼 퍼센트 인코딩(%2540·%252F)이 들어 있다(이슈 원인)
const CACHE =
  "file:///data/user/0/host.exp.exponent/cache/ExperienceData/%2540anonymous%252Fvocals-qa145";
const PICKED_URI = `${CACHE}/ImagePicker/qa145-picked.jpeg`;
const SAVED_URI = `${CACHE}/ImageManipulator/qa145-saved.jpg`;
const VIDEO_URI = `${CACHE}/ImagePicker/qa145-homework.mp4`;
const UPLOAD_URL = "https://storage.googleapis.com/video-storage-us-east1-uploads/qa145-upload-1";
const VIDEO_ID = "c0ffee00-0145-4000-8000-000000000145";
const NOT_FOUND = "File not found"; // 실기기 응답 본문(14바이트)

interface Put {
  range: string;
  start: number | null;
  end: number | null;
  total: number | null;
  body: unknown;
}

interface Doubles {
  files: Map<string, Uint8Array>;
  readThrows: boolean;
  /** FileHandle.readBytes 몇 번째 호출(1부터)을 throw로 만들지(QA 판정 보강) */
  readBytesThrowAt: number;
  /** FileHandle.readBytes 몇 번째 호출(1부터)부터 반만 주고 그 뒤로는 0바이트를 줄지(파일이 줄어듦) */
  readBytesShortAt: number;
  readBytesCalls: number;
  /** open()으로 연 핸들 수·닫은 수 */
  handlesOpened: number;
  handlesClosed: number;
  /** new File(...)로 연 주소 */
  opened: string[];
  fetchUrls: string[];
  localFetches: string[];
  photoUploads: { bucket: string; path: string; body: unknown; options: unknown }[];
  puts: Put[];
  /** 데이터 조각 PUT 몇 번째(1부터)를 끊김(throw)으로 만들지 */
  dropPutAt: Set<number>;
  dataPuts: number;
  accepted: number; // 받은 마지막 바이트(-1 = 없음)
  invokes: string[];
  photoClient: SupabaseClient;
  videoClient: SupabaseClient;
}

function mockS(): Doubles {
  const g = globalThis as unknown as { __qa145?: Doubles };
  if (!g.__qa145) g.__qa145 = freshDoubles();
  return g.__qa145;
}

function leaky(what: string) {
  return `${what} ${SAVED_URI} ${VIDEO_URI} ${USER_ID}/x.jpg ${TOKEN}`;
}

/** 내용이 위치마다 다른 파일 바이트(조각 범위가 어긋나면 드러난다) */
function patternBytes(length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) out[i] = (i * 31 + seed + (i >> 8) * 7) & 0xff;
  if (length >= 4) out.set([0xff, 0xd8, 0xff, 0xe0]);
  return out;
}

function freshDoubles(): Doubles {
  const s = {
    files: new Map<string, Uint8Array>(),
    readThrows: false,
    readBytesThrowAt: 0,
    readBytesShortAt: 0,
    readBytesCalls: 0,
    handlesOpened: 0,
    handlesClosed: 0,
    opened: [],
    fetchUrls: [],
    localFetches: [],
    photoUploads: [],
    puts: [],
    dropPutAt: new Set<number>(),
    dataPuts: 0,
    accepted: -1,
    invokes: [],
  } as unknown as Doubles;
  s.photoClient = {
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, body: unknown, options?: unknown) => {
          s.photoUploads.push({ bucket, path, body, options });
          return { data: { path, id: "obj-145", fullPath: `${bucket}/${path}` }, error: null };
        },
        getPublicUrl: (path: string) => ({
          data: {
            publicUrl: `https://qa145proj.supabase.co/storage/v1/object/public/${bucket}/${path}`,
          },
        }),
        remove: async () => ({ data: [], error: null }),
      }),
    },
    auth: {},
  } as unknown as SupabaseClient;
  s.videoClient = {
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
            data: { upload_status: "ready", duration_sec: 42 },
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
  const lookup = (uri: string): Uint8Array | undefined => {
    const files = mockS().files;
    if (files.has(uri)) return files.get(uri);
    const bare = (u: string) => u.replace(/^file:\/\//, "");
    for (const [k, v] of files) if (bare(k) === bare(uri)) return v;
    return undefined;
  };
  const toBuffer = (u8: Uint8Array): ArrayBuffer =>
    u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;

  class FakeBlobPart {
    readonly type: string;
    constructor(
      private readonly data: Uint8Array,
      type = "",
    ) {
      this.type = type;
    }
    get size() {
      return this.data.byteLength;
    }
    __qa145Bytes() {
      return this.data;
    }
    async arrayBuffer() {
      return toBuffer(this.data);
    }
    async bytes() {
      return this.data.slice();
    }
    async text() {
      return Buffer.from(this.data).toString("utf8");
    }
    slice(start = 0, end = this.data.byteLength, contentType?: string) {
      return new FakeBlobPart(this.data.slice(start, end), contentType ?? this.type);
    }
  }

  class File {
    readonly uri: string;
    constructor(...parts: unknown[]) {
      this.uri = uriOf(parts);
      mockS().opened.push(this.uri);
    }
    private read(): Uint8Array {
      const data = lookup(this.uri);
      if (!data) throw new Error(leaky("ERR_FILE_NOT_EXISTS: File does not exist"));
      if (mockS().readThrows) throw new Error(leaky("ERR_FILE_READ: unable to read"));
      return data;
    }
    get exists() {
      return lookup(this.uri) !== undefined;
    }
    get size() {
      return lookup(this.uri)?.byteLength ?? 0;
    }
    get name() {
      return this.uri.split("/").pop() ?? "";
    }
    get extension() {
      const n = this.name;
      return n.includes(".") ? n.slice(n.lastIndexOf(".")) : "";
    }
    get type() {
      return this.uri.endsWith(".mp4") ? "video/mp4" : "image/jpeg";
    }
    get md5() {
      return null;
    }
    info() {
      const data = lookup(this.uri);
      return data
        ? { exists: true, uri: this.uri, size: data.byteLength, modificationTime: 0 }
        : { exists: false, uri: this.uri };
    }
    async arrayBuffer() {
      return toBuffer(this.read());
    }
    async bytes() {
      return this.read().slice();
    }
    bytesSync() {
      return this.read().slice();
    }
    async base64() {
      return Buffer.from(this.read()).toString("base64");
    }
    base64Sync() {
      return Buffer.from(this.read()).toString("base64");
    }
    async text() {
      return Buffer.from(this.read()).toString("utf8");
    }
    textSync() {
      return Buffer.from(this.read()).toString("utf8");
    }
    slice(start = 0, end?: number, contentType?: string) {
      const data = this.read();
      return new FakeBlobPart(data.slice(start, end ?? data.byteLength), contentType ?? this.type);
    }
    stream() {
      throw new Error("QA 대역: stream() 미지원 — arrayBuffer/bytes/slice/open을 쓴다");
    }
    readableStream() {
      return this.stream();
    }
    open() {
      const data = this.read();
      mockS().handlesOpened += 1;
      let shortened = false;
      const handle = {
        offset: 0 as number | null,
        size: data.byteLength as number | null,
        readBytes(length: number) {
          const s = mockS();
          s.readBytesCalls += 1;
          if (s.readBytesThrowAt && s.readBytesCalls === s.readBytesThrowAt)
            throw new Error(leaky("ERR_FILE_READ: unable to read bytes"));
          if (s.readBytesShortAt && s.readBytesCalls >= s.readBytesShortAt) {
            if (shortened) return new Uint8Array(0);
            shortened = true;
            length = Math.max(1, Math.floor(length / 2));
          }
          const from = handle.offset ?? 0;
          const chunk = data.slice(from, Math.min(from + length, data.byteLength));
          handle.offset = from + chunk.byteLength;
          return chunk;
        },
        writeBytes() {
          throw new Error("QA 대역: 쓰기 없음");
        },
        close() {
          mockS().handlesClosed += 1;
          handle.offset = null;
        },
      };
      return handle;
    }
    create() {
      throw new Error("QA 대역: 파일 만들기 없음");
    }
    write() {
      throw new Error("QA 대역: 파일 쓰기 없음");
    }
    delete() {
      // 임시 파일 정리는 허용(아무 일도 하지 않음)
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
    Paths: {
      cache: new Directory("file:///data/user/0/host.exp.exponent/cache"),
      document: new Directory("file:///data/user/0/host.exp.exponent/files"),
    },
  };
}

// ---------------------------------------------------------------------------
// 사진 고르기·줄이기 대역 (#138과 같은 모양)
// ---------------------------------------------------------------------------

function mockImagePickerModule() {
  const granted = { status: "granted", granted: true, canAskAgain: true, expires: "never" };
  return {
    requestMediaLibraryPermissionsAsync: async () => granted,
    getMediaLibraryPermissionsAsync: async () => granted,
    launchImageLibraryAsync: async () => ({
      canceled: false,
      assets: [
        {
          uri: PICKED_URI,
          width: 3024,
          height: 4032,
          mimeType: "image/jpeg",
          fileName: "IMG_0145.JPG",
          fileSize: 3_100_000,
          type: "image",
        },
      ],
    }),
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
      saveAsync: async () => ({ uri: SAVED_URI, width: 768, height: 1024 }),
    }),
  };
  return {
    SaveFormat: { JPEG: "jpeg", PNG: "png", WEBP: "webp" },
    ImageManipulator: { manipulate: () => context },
    useImageManipulator: () => context,
  };
}

// ---------------------------------------------------------------------------
// 전역 fetch 대역: 로컬 주소 = 실기기처럼 404 "File not found", 업로드 주소 = 조각 PUT
// ---------------------------------------------------------------------------

function fakeBlob(data: Uint8Array, type = "") {
  const blob = {
    size: data.byteLength,
    type,
    __qa145Bytes: () => data,
    arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    bytes: async () => data.slice(),
    text: async () => Buffer.from(data).toString("utf8"),
    slice: (start = 0, end = data.byteLength) => fakeBlob(data.slice(start, end), type),
  };
  return blob;
}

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

function response(status: number, headers: Record<string, string> = {}, body = new Uint8Array(0)) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (n: string) => lower[n.toLowerCase()] ?? null,
      has: (n: string) => n.toLowerCase() in lower,
    },
    json: async () => ({}),
    text: async () => Buffer.from(body).toString("utf8"),
    blob: async () => fakeBlob(body, "text/plain"),
    arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
    bytes: async () => body.slice(),
  };
}

let onDataPut: ((n: number) => void) | null = null;

function isLocal(url: string) {
  return /^(file|content|ph|assets-library):/i.test(url) || url.startsWith("/");
}

function installFetch() {
  globalThis.fetch = (async (
    input: unknown,
    init?: { method?: string; headers?: unknown; body?: unknown },
  ) => {
    const url =
      typeof input === "string" ? input : String((input as { url?: string })?.url ?? input);
    const s = mockS();
    s.fetchUrls.push(url);
    if (isLocal(url)) {
      // 실기기(Android, Expo Go, SDK 58 expo/fetch): 인코딩된 경로를 못 찾아 404 + "File not found"
      s.localFetches.push(url);
      return response(
        404,
        { "content-type": "text/plain" },
        new Uint8Array(Buffer.from(NOT_FOUND)),
      );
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

/** 업로드 본문 → 바이트. 구현이 ArrayBuffer·Uint8Array·Blob 모양 무엇을 넘겨도 읽는다 */
async function bytesOfBody(body: unknown): Promise<Uint8Array | null> {
  if (body === undefined || body === null) return new Uint8Array(0);
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (ArrayBuffer.isView(body))
    return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
  if (typeof body === "string") return new Uint8Array(Buffer.from(body));
  const b = body as {
    __qa145Bytes?: () => Uint8Array;
    bytes?: () => Promise<Uint8Array> | Uint8Array;
    arrayBuffer?: () => Promise<ArrayBuffer>;
  };
  if (typeof b.__qa145Bytes === "function") return b.__qa145Bytes();
  if (typeof b.bytes === "function") return new Uint8Array(await b.bytes());
  if (typeof b.arrayBuffer === "function") return new Uint8Array(await b.arrayBuffer());
  return null;
}

function sameBytes(a: Uint8Array | null, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.byteLength) return false;
  return (
    Buffer.compare(
      Buffer.from(a.buffer, a.byteOffset, a.byteLength),
      Buffer.from(b.buffer, b.byteOffset, b.byteLength),
    ) === 0
  );
}

function describeBytes(a: Uint8Array | null): string {
  if (!a) return "읽을 수 없는 본문";
  const head = Buffer.from(a.subarray(0, 16)).toString("latin1");
  return `${a.byteLength}바이트(앞부분 ${JSON.stringify(head)})`;
}

// ---------------------------------------------------------------------------
// console 읽기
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
              ? `${a.name}: ${a.message}`
              : JSON.stringify(a),
        )
        .join(" "),
    ),
  );
}
const photoLines = () => allConsoleLines().filter((l) => l.includes("[photo]"));
const PHOTO_LINE = /^\[photo\] upload failed at (manipulate|save|read|size|upload): (.+)$/;
const FORBIDDEN = [
  USER_ID,
  "file://",
  "host.exp.exponent",
  "qa145-saved",
  "qa145-homework",
  TOKEN,
  "eyJ",
  UPLOAD_URL,
  "ERR_FILE",
];
function expectClean(lines: string[]) {
  for (const line of lines) for (const bad of FORBIDDEN) expect(line).not.toContain(bad);
}

const realFetch = globalThis.fetch;
beforeEach(() => {
  (globalThis as unknown as { __qa145?: Doubles }).__qa145 = freshDoubles();
  onDataPut = null;
  installFetch();
  consoleSpies = CONSOLE_METHODS.map((m) =>
    jest.spyOn(console, m).mockImplementation(() => undefined),
  );
});
afterEach(() => {
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

jest.setTimeout(60_000);

// ===========================================================================
// 사진 (pickAndUploadProfilePhoto)
// ===========================================================================

const PHOTO_SIZE = 48_213; // 수 KB 이상, 조각 경계와 무관한 홀수 크기

async function runPhoto() {
  return pickAndUploadProfilePhoto(mockS().photoClient, USER_ID, () => undefined).then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
}

describe("#145 사진: 로컬 파일을 expo-file-system File로 읽어 그 바이트를 올린다 — AUTH-06 (api.ts pickAndUploadProfilePhoto)", () => {
  it("AUTH-06 재현: 로컬 주소 fetch가 404 'File not found'(14바이트)여도, profile-images에 올라간 바이트는 저장한 파일 바이트와 같다(길이·내용)", async () => {
    const file = patternBytes(PHOTO_SIZE, 11);
    mockS().files.set(SAVED_URI, file);
    const outcome = await runPhoto();
    expect(outcome.ok).toBe(true);
    const ups = mockS().photoUploads;
    expect(ups).toHaveLength(1);
    const got = await bytesOfBody(ups[0]!.body);
    expect(describeBytes(got)).toBe(describeBytes(file));
    expect(sameBytes(got, file)).toBe(true);
  });

  it("AUTH-06 재현: 올라간 바이트가 'File not found'(14바이트)가 아니다", async () => {
    mockS().files.set(SAVED_URI, patternBytes(PHOTO_SIZE, 12));
    await runPhoto();
    for (const up of mockS().photoUploads) {
      const got = await bytesOfBody(up.body);
      expect(got?.byteLength).not.toBe(14);
      expect(Buffer.from(got ?? new Uint8Array(0)).toString("latin1")).not.toContain(NOT_FOUND);
    }
  });

  it("AUTH-06 로컬 파일 읽기에 fetch를 쓰지 않는다(로컬 주소로 가는 fetch 0회)", async () => {
    mockS().files.set(SAVED_URI, patternBytes(PHOTO_SIZE, 13));
    await runPhoto();
    expect(mockS().localFetches).toEqual([]);
  });

  it("AUTH-06 읽는 파일은 줄여 저장한 파일(saveAsync의 uri)이다", async () => {
    mockS().files.set(SAVED_URI, patternBytes(PHOTO_SIZE, 14));
    mockS().files.set(PICKED_URI, patternBytes(PHOTO_SIZE + 7, 99));
    await runPhoto();
    expect(mockS().opened.length).toBeGreaterThan(0);
    const bare = (u: string) => u.replace(/^file:\/\//, "");
    expect(mockS().opened.every((u) => bare(u) === bare(SAVED_URI))).toBe(true);
    const got = await bytesOfBody(mockS().photoUploads[0]?.body);
    expect(got?.byteLength).toBe(PHOTO_SIZE);
  });

  it("AUTH-06 업로드 계약은 그대로: profile-images, '<user_id>/<무작위 32자>.jpg', image/jpeg, upsert false, { path, url }", async () => {
    mockS().files.set(SAVED_URI, patternBytes(PHOTO_SIZE, 15));
    const outcome = await runPhoto();
    const up = mockS().photoUploads[0];
    expect(up?.bucket).toBe("profile-images");
    expect(up?.path).toMatch(new RegExp(`^${USER_ID}/[0-9a-f]{32}\\.jpg$`));
    expect(up?.options).toEqual(
      expect.objectContaining({ contentType: "image/jpeg", upsert: false }),
    );
    expect(outcome.ok && outcome.value?.path).toBe(up?.path);
  });

  it("AUTH-06 경계값: 정확히 최대 크기는 올리고 바이트가 같다", async () => {
    const file = patternBytes(PROFILE_IMAGE_MAX_BYTES, 16);
    mockS().files.set(SAVED_URI, file);
    const outcome = await runPhoto();
    expect(outcome.ok).toBe(true);
    expect(sameBytes(await bytesOfBody(mockS().photoUploads[0]?.body), file)).toBe(true);
  });
});

describe("#145 사진: 파일 없음·읽기 실패·0바이트면 올리지 않고 실패한다 — AUTH-06 NFR-04", () => {
  it.each([
    ["파일이 없다(exists false, 읽기 throw)", () => undefined, /^(read|size)$/],
    [
      "파일은 있지만 읽기가 throw",
      () => {
        mockS().files.set(SAVED_URI, patternBytes(PHOTO_SIZE, 21));
        mockS().readThrows = true;
      },
      /^read$/,
    ],
    ["0바이트 파일", () => mockS().files.set(SAVED_URI, new Uint8Array(0)), /^(read|size)$/],
    [
      "최대 크기 + 1바이트",
      () => mockS().files.set(SAVED_URI, patternBytes(PROFILE_IMAGE_MAX_BYTES + 1, 22)),
      /^size$/,
    ],
  ] as [string, () => void, RegExp][])(
    "AUTH-06 NFR-04 %s: throw하고, storage 업로드 호출이 없고, `[photo] upload failed at <read|size>: …` 한 줄(경로·사용자 id·토큰 없음)",
    async (_name, setup, stagePattern) => {
      setup();
      const outcome = await runPhoto();
      expect(outcome.ok).toBe(false);
      expect(mockS().photoUploads).toHaveLength(0);
      const lines = photoLines();
      expect(lines).toHaveLength(1);
      const m = PHOTO_LINE.exec(lines[0] ?? "");
      expect(m).not.toBeNull();
      expect(m?.[1]).toMatch(stagePattern);
      expectClean(allConsoleLines());
    },
  );

  it("AUTH-06 파일이 없을 때도 로컬 주소 fetch로 대신 읽지 않는다(404 본문이 올라갈 길이 없다)", async () => {
    await runPhoto();
    expect(mockS().localFetches).toEqual([]);
    expect(mockS().photoUploads).toHaveLength(0);
  });
});

// ===========================================================================
// 영상 (runVideoUpload)
// ===========================================================================

const VIDEO_SIZE = CHUNK_BYTES * 2 + 4321; // 조각 3개, 마지막 조각은 짧다

async function runVideo(opts: { cancelAtPut?: number } = {}) {
  const phases: UploadPhase[] = [];
  const created: string[] = [];
  const token = { cancelled: false };
  if (opts.cancelAtPut) {
    const at = opts.cancelAtPut;
    onDataPut = (n) => {
      if (n === at) token.cancelled = true;
    };
  }
  await runVideoUpload({
    client: mockS().videoClient,
    request: { purpose: "practice", homework_id: "hw-145" },
    uri: VIDEO_URI,
    token,
    onPhase: (p) => phases.push(p),
    onCreated: (id) => created.push(id),
  });
  return { phases, created };
}

/** 데이터 조각 PUT마다: Content-Range 범위와 본문 바이트가 파일의 그 범위와 같은지 */
async function checkChunks(file: Uint8Array) {
  const data = mockS().puts.filter((p) => p.start !== null);
  const report: string[] = [];
  for (const p of data) {
    const got = await bytesOfBody(p.body);
    const want = file.subarray(p.start ?? 0, (p.end ?? -1) + 1);
    const ok = p.total === file.byteLength && sameBytes(got, want);
    report.push(`${p.range} ${ok ? "맞음" : `다름: 본문 ${describeBytes(got)}`}`);
  }
  return { data, report };
}

describe("#145 영상: 고른 영상을 expo-file-system File로 읽어 조각을 올린다 — HW-04 (video/upload.ts runVideoUpload)", () => {
  it("HW-04 재현: 로컬 주소 fetch가 404 'File not found'여도, 조각 PUT의 Content-Range는 `bytes s-e/파일 크기`이고 각 본문이 파일의 그 범위 바이트와 같다(조각 3개). 끝나면 ready", async () => {
    const file = patternBytes(VIDEO_SIZE, 31);
    mockS().files.set(VIDEO_URI, file);
    const { phases, created } = await runVideo();
    const { data, report } = await checkChunks(file);
    expect(report).toEqual([
      `bytes 0-${CHUNK_BYTES - 1}/${VIDEO_SIZE} 맞음`,
      `bytes ${CHUNK_BYTES}-${CHUNK_BYTES * 2 - 1}/${VIDEO_SIZE} 맞음`,
      `bytes ${CHUNK_BYTES * 2}-${VIDEO_SIZE - 1}/${VIDEO_SIZE} 맞음`,
    ]);
    expect(data).toHaveLength(3);
    expect(created).toEqual([VIDEO_ID]);
    expect(phases.at(-1)).toEqual({ kind: "ready", durationSec: 42 });
  });

  it("HW-04 재현: 전체 크기(Content-Range의 /전체)가 파일 크기다 — 14가 아니다", async () => {
    mockS().files.set(VIDEO_URI, patternBytes(VIDEO_SIZE, 32));
    await runVideo();
    const totals = mockS().puts.map((p) => p.total);
    expect(totals.length).toBeGreaterThan(0);
    expect(totals.every((t) => t === VIDEO_SIZE)).toBe(true);
  });

  it("HW-04 로컬 파일 읽기에 fetch를 쓰지 않는다(로컬 주소로 가는 fetch 0회)", async () => {
    mockS().files.set(VIDEO_URI, patternBytes(VIDEO_SIZE, 33));
    await runVideo();
    expect(mockS().localFetches).toEqual([]);
  });

  it("HW-04 경계값: 정확히 한 조각(CHUNK_BYTES)인 파일은 PUT 한 번 `bytes 0-(C-1)/C`, 본문이 파일 전체다", async () => {
    const file = patternBytes(CHUNK_BYTES, 34);
    mockS().files.set(VIDEO_URI, file);
    const { phases } = await runVideo();
    const { report } = await checkChunks(file);
    expect(report).toEqual([`bytes 0-${CHUNK_BYTES - 1}/${CHUNK_BYTES} 맞음`]);
    expect(phases.at(-1)?.kind).toBe("ready");
  });

  it("HW-04 이어 올리기 그대로: 둘째 조각에서 끊기면 '다시 연결하는 중' → `bytes */전체`로 묻고 → 308 Range 다음부터 같은 주소로 이어 보낸다. 이어 보낸 본문도 파일 바이트와 같다", async () => {
    const file = patternBytes(VIDEO_SIZE, 35);
    mockS().files.set(VIDEO_URI, file);
    mockS().dropPutAt.add(2);
    const { phases } = await runVideo();
    const ranges = mockS().puts.map((p) => p.range);
    expect(ranges).toEqual([
      `bytes 0-${CHUNK_BYTES - 1}/${VIDEO_SIZE}`,
      `bytes ${CHUNK_BYTES}-${CHUNK_BYTES * 2 - 1}/${VIDEO_SIZE}`, // 끊김
      `bytes */${VIDEO_SIZE}`,
      `bytes ${CHUNK_BYTES}-${CHUNK_BYTES * 2 - 1}/${VIDEO_SIZE}`,
      `bytes ${CHUNK_BYTES * 2}-${VIDEO_SIZE - 1}/${VIDEO_SIZE}`,
    ]);
    expect(phases.some((p) => p.kind === "reconnecting")).toBe(true);
    const { report } = await checkChunks(file);
    expect(report.every((r) => r.endsWith("맞음"))).toBe(true);
    expect(mockS().invokes).toEqual(["create-video-upload"]);
    expect(phases.at(-1)?.kind).toBe("ready");
  });

  it("HW-04 취소 그대로: 첫 조각을 보내는 중에 멈추면 더 보내지 않고 더 알리지 않는다. 보낸 첫 조각은 파일의 첫 범위다", async () => {
    const file = patternBytes(VIDEO_SIZE, 36);
    mockS().files.set(VIDEO_URI, file);
    const { phases } = await runVideo({ cancelAtPut: 1 });
    const { data, report } = await checkChunks(file);
    expect(data).toHaveLength(1);
    expect(report).toEqual([`bytes 0-${CHUNK_BYTES - 1}/${VIDEO_SIZE} 맞음`]);
    expect(
      phases.some((p) => p.kind === "processing" || p.kind === "ready" || p.kind === "failed"),
    ).toBe(false);
  });
});

describe("#145 영상: 파일 없음·0바이트면 Mux로 보내지 않고 failed(reason upload) — HW-04 NFR-04", () => {
  it.each([
    ["파일이 없다(exists false, 읽기 throw)", () => undefined],
    [
      "파일은 있지만 읽기가 throw",
      () => {
        mockS().files.set(VIDEO_URI, patternBytes(VIDEO_SIZE, 41));
        mockS().readThrows = true;
      },
    ],
    ["0바이트 파일", () => mockS().files.set(VIDEO_URI, new Uint8Array(0))],
  ] as [string, () => void][])(
    "HW-04 %s: 업로드 주소로 PUT이 없고 마지막 단계가 { failed, reason upload }다. 로그에 경로·사용자 id·토큰이 없다",
    async (_name, setup) => {
      setup();
      const { phases } = await runVideo();
      expect(mockS().puts).toHaveLength(0);
      expect(phases.at(-1)).toEqual({ kind: "failed", reason: "upload" });
      expect(phases.some((p) => p.kind === "processing" || p.kind === "ready")).toBe(false);
      expectClean(allConsoleLines());
    },
  );

  it("HW-04 파일이 없을 때도 로컬 주소 fetch로 대신 읽지 않는다", async () => {
    await runVideo();
    expect(mockS().localFetches).toEqual([]);
  });
});

// ===========================================================================
// QA 판정 보강(개발 뒤): 조각 읽기 실패·덜 읽힘은 다시 시도가 아니라 failed, 핸들 닫기
// ===========================================================================

describe("#145 영상: 조각을 읽다 실패하면 다시 시도하지 않고 failed(reason upload) — HW-04 NFR-04 (QA 보강)", () => {
  it.each([
    ["둘째 조각 readBytes가 throw", () => (mockS().readBytesThrowAt = 2)],
    ["둘째 조각이 덜 읽힘(파일이 줄어듦)", () => (mockS().readBytesShortAt = 2)],
  ] as [string, () => void][])(
    "HW-04 %s: 첫 조각만 보내고(파일의 첫 범위), 다시 연결하는 중 없이 마지막 단계가 { failed, reason upload }다. 짧은 본문을 보내지 않는다. 로그에 경로·id·토큰이 없다",
    async (_name, setup) => {
      const file = patternBytes(VIDEO_SIZE, 51);
      mockS().files.set(VIDEO_URI, file);
      setup();
      const { phases } = await runVideo();
      const { data, report } = await checkChunks(file);
      expect(data).toHaveLength(1);
      expect(report).toEqual([`bytes 0-${CHUNK_BYTES - 1}/${VIDEO_SIZE} 맞음`]);
      expect(mockS().puts.some((p) => p.range.startsWith("bytes */"))).toBe(false);
      expect(phases.some((p) => p.kind === "reconnecting")).toBe(false);
      expect(phases.at(-1)).toEqual({ kind: "failed", reason: "upload" });
      expect(phases.some((p) => p.kind === "processing" || p.kind === "ready")).toBe(false);
      expect(mockS().invokes).toEqual(["create-video-upload"]);
      expect(mockS().localFetches).toEqual([]);
      expectClean(allConsoleLines());
    },
  );

  it("HW-04 첫 조각 readBytes가 throw하면 PUT이 하나도 없고 failed(reason upload)다", async () => {
    mockS().files.set(VIDEO_URI, patternBytes(VIDEO_SIZE, 52));
    mockS().readBytesThrowAt = 1;
    const { phases } = await runVideo();
    expect(mockS().puts).toHaveLength(0);
    expect(phases.at(-1)).toEqual({ kind: "failed", reason: "upload" });
  });

  it.each([
    ["끝까지 보냄", () => undefined, undefined],
    ["조각 읽기 실패", () => (mockS().readBytesThrowAt = 2), undefined],
    ["첫 조각 중 취소", () => undefined, 1],
  ] as [string, () => void, number | undefined][])(
    "HW-04 연 파일 핸들은 끝나면 닫는다(%s)",
    async (_name, setup, cancelAtPut) => {
      mockS().files.set(VIDEO_URI, patternBytes(VIDEO_SIZE, 53));
      setup();
      await runVideo(cancelAtPut === undefined ? {} : { cancelAtPut });
      expect(mockS().handlesOpened).toBeGreaterThanOrEqual(1);
      expect(mockS().handlesClosed).toBe(mockS().handlesOpened);
    },
  );
});

// ===========================================================================
// 의존성
// ===========================================================================

describe("#145 의존성 — AUTH-06", () => {
  const pkg = () =>
    JSON.parse(readFileSync(join(__dirname, "..", "..", "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

  it("AUTH-06 apps/mobile/package.json dependencies에 expo-file-system이 Expo SDK 58 버전(~58.x)으로 있다", () => {
    expect(pkg().dependencies?.["expo-file-system"]).toMatch(/^~58\.\d+\.\d+$/);
  });

  it("AUTH-06 expo-file-system 말고는 의존성이 main(16f7ea1)과 같다: 다른 추가·제거·버전 변경 없음(#150 react-native-compressor·#155 expo-dev-client는 각 테스트가 본다)", () => {
    const p = pkg();
    const deps = { ...(p.dependencies ?? {}) };
    delete deps["expo-file-system"];
    // #150(2026-12-21 팀장 결정)으로 더해지는 한 줄. 그 버전·다른 줄 고정은 150-compress.test.ts 의존성 검사(QA)
    delete deps["react-native-compressor"];
    // #155(2026-12-21 팀장 결정 (3))으로 더해지는 한 줄. 그 버전·다른 줄 고정은 155-dev-build.test.ts(QA)
    delete deps["expo-dev-client"];
    // #164(2026-12-22 팀장 결정 T1 A)으로 expo-updates 한 줄이 더해진다. 그 줄은 164-pilot-build.test.ts가 본다(QA)
    delete deps["expo-updates"];
    // #192(2026-12-28, 이슈 #192 범위)으로 react-native-web 한 줄이 더해진다. 그 버전은 192-web-static.test.ts가 본다(QA)
    delete deps["react-native-web"];
    // #195(2027-01-01, 이슈 #195 범위: wrangler는 의존성이든 npx든 개발 판단)으로 devDependencies에 wrangler 한 줄이 더해질 수 있다. 그 줄은 195-web-deploy.test.ts가 본다(QA)
    const devDeps = { ...(p.devDependencies ?? {}) };
    delete devDeps["wrangler"];
    expect({ dependencies: deps, devDependencies: devDeps }).toEqual(BASELINE_DEPS);
  });
});

// 2026-12-19 origin/main(16f7ea1) apps/mobile/package.json 그대로(QA가 복사)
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
