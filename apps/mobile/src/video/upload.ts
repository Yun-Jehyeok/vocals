// 영상 올리기(NFR-03, docs/tech-stack.md 3.3 "Mux 연결 방식", 팀장 결정 2026-12-11 #76 (1)·(8), design 5장 "#76 업로드 흐름").
// 1) 서버 함수 create-video-upload를 한 번 불러 videos 행(uploading)과 업로드 주소를 받는다(Mux 비밀값은 앱에 없다).
// 2) 고른 파일을 조각(CHUNK_BYTES)으로 나눠 같은 주소에 PUT한다(Content-Range). 받는 쪽은 덜 받았으면 308 + Range.
//    파일은 expo-file-system File의 FileHandle로 조각마다 그 범위만 읽는다(#145). 로컬 파일 읽기에 fetch를 쓰지 않는다:
//    SDK 58 전역 fetch(expo/fetch)는 Android에서 퍼센트 인코딩된 file:// 경로를 못 찾고 404 "File not found"(14바이트)를 준다.
// 3) 보내다 끊기면(fetch 실패) "다시 연결하는 중"으로 두고, 기다렸다가 받은 곳을 물은 뒤(Content-Range bytes */전체)
//    받은 끝 + 1부터 같은 주소로 이어 보낸다. 업로드를 새로 만들지 않는다(앱이 켜져 있는 동안만, 결정 (8)).
// 4) 다 보내면 "영상 준비 중"으로 두고 videos 행(upload_status)을 다시 읽어 ready/failed를 안다(웹훅이 바꾼다).
// 0) #150(HW-08, 팀장 결정 2026-12-21, docs/tech-stack.md 3.3 "앱에서 영상 줄이기"): 1)보다 먼저, 고른 영상이 720p보다 크면
//    react-native-compressor로 줄이고 줄인 파일을 올린다. 모듈이 없거나(Expo Go) 줄이기가 실패하면 안내 없이 원본을 올린다.
//    줄인 임시 파일은 끝날 때(ready·failed·멈춤) 지우고, 원본은 지우지 않는다.
// 웹(#193, tech-stack 3.13): expo-file-system·react-native-compressor는 웹에서 동작하지 않는다.
//    줄이지 않고 원본을 올린다("compressing" 없음, 3.3 "모듈이 없으면 원본"). 고른 파일은 Blob(PickedVideo.file, 없으면
//    fetch(uri).blob())으로 얻어 조각마다 Blob.slice(start, end)로 그 범위만 읽는다(전체를 한 번에 메모리에 올리지 않는다).
//    Content-Range·조각 크기·이어 올리기는 네이티브와 같다(NFR-03).
import type { SupabaseClient } from "@supabase/supabase-js";
import { video720pTarget } from "@vocals/shared";
import type { FileMode } from "expo-file-system";
import { File } from "expo-file-system";
import { Platform } from "react-native";

/** 한 번에 보내는 조각 크기. 32 MiB 이하이고 업로드 서버가 요구하는 256 KiB의 배수다 */
export const CHUNK_BYTES = 16 * 1024 * 1024;
/** 끊긴 뒤 다시 시도하기까지 기다리는 시간(ms). 갈수록 길어지고 마지막 값에서 멈춘다 */
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000];
/** 영상 준비 상태를 다시 읽는 간격(ms) */
export const POLL_MS = 2000;

export type UploadRequest = { purpose: "example" } | { purpose: "practice"; homework_id: string };

export type UploadFailure =
  /** 전송이 끝나지 못함(주소 만료, 서버 함수 실패 등) */
  | "upload"
  /** 올렸지만 처리에 실패(failed) */
  | "processing";

export type UploadPhase =
  /** 720p로 줄이는 중(#150). 아직 videos 행이 없다 */
  | { kind: "compressing"; percent: number }
  | { kind: "uploading"; percent: number }
  | { kind: "reconnecting"; percent: number }
  | { kind: "processing" }
  | { kind: "ready"; durationSec: number | null }
  | { kind: "failed"; reason: UploadFailure };

/** 멈추기 표시. 화면을 떠나거나 영상을 빼면 cancelled = true */
export interface CancelToken {
  cancelled: boolean;
}

/** 조각 단위로 읽는 로컬 파일. read(start, end)는 [start, end) 바이트 */
interface LocalFile {
  size: number;
  read: (start: number, end: number) => Promise<Uint8Array>;
  close: () => void;
}

/** FileMode.ReadOnly 값. file:// 기본값은 읽기·쓰기라 읽기 전용으로 연다 */
const READ_ONLY = "r" as FileMode;

/**
 * 고른 영상을 연다(#145, HW-04). 없거나 0바이트거나 열지 못하면 null(올리지 않는다).
 * 파일 전체를 한 번에 메모리에 올리지 않고, 조각을 보낼 때마다 그 범위만 읽는다.
 */
function openLocalFile(uri: string): LocalFile | null {
  let handle: ReturnType<File["open"]> | null = null;
  try {
    const file = new File(uri);
    if (!file.exists) return null;
    const size = file.size;
    if (!(size > 0)) return null;
    const opened = file.open(READ_ONLY);
    handle = opened;
    return {
      size,
      read: async (start, end) => {
        opened.offset = start;
        const want = end - start;
        const first = await opened.readBytes(want);
        if (first.byteLength >= want) return first;
        // 덜 읽혔으면 끝까지 이어 읽는다(더 나오지 않으면 짧은 채로 돌려주고, 부르는 쪽이 실패로 본다)
        const out = new Uint8Array(want);
        out.set(first);
        let got = first.byteLength;
        while (got < want) {
          const more = await opened.readBytes(want - got);
          if (more.byteLength === 0) break;
          out.set(more, got);
          got += more.byteLength;
        }
        return got === want ? out : out.subarray(0, got);
      },
      close: () => {
        try {
          opened.close();
        } catch {
          // 닫기 실패는 무시한다
        }
      },
    };
  } catch {
    try {
      handle?.close();
    } catch {
      // 닫기 실패는 무시한다
    }
    return null;
  }
}

/**
 * 웹에서 고른 영상을 연다(#193, NFR-03). blob이 없으면 uri(blob:)를 fetch해 Blob을 얻는다(응답 본문 전체를 읽지 않는다).
 * 0바이트거나 얻지 못하면 null(올리지 않는다). 조각마다 slice한 범위만 읽는다.
 */
async function openWebFile(uri: string, blob: Blob | null | undefined): Promise<LocalFile | null> {
  try {
    const source = blob ?? (await (await fetch(uri)).blob());
    const size = source.size;
    if (!(size > 0)) return null;
    return {
      size,
      read: async (start, end) => new Uint8Array(await source.slice(start, end).arrayBuffer()),
      close: () => undefined,
    };
  } catch {
    return null;
  }
}

type ChunkResult =
  { kind: "done" } | { kind: "more"; next: number } | { kind: "retry" } | { kind: "failed" };

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 308 응답의 Range "bytes=0-<끝>" → 다음에 보낼 첫 바이트. Range가 없으면 아무것도 받지 않았다(0) */
function nextFromRange(range: string | null): number {
  const m = range?.match(/bytes=\d+-(\d+)/);
  return m ? Number(m[1]) + 1 : 0;
}

function percentOf(accepted: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.floor((accepted * 100) / total));
}

/** PUT 한 번의 응답 → 다음 할 일. 5xx는 끊김과 같게 다시 시도, 그 밖의 오류는 실패 */
function interpret(res: { status: number; headers: { get: (n: string) => string | null } }) {
  if (res.status === 200 || res.status === 201) return { kind: "done" } as const;
  if (res.status === 308)
    return { kind: "more", next: nextFromRange(res.headers.get("range")) } as const;
  if (res.status >= 500 || res.status === 408 || res.status === 429)
    return { kind: "retry" } as const;
  return { kind: "failed" } as const;
}

async function putChunk(
  url: string,
  file: LocalFile,
  start: number,
  total: number,
): Promise<ChunkResult> {
  const end = Math.min(start + CHUNK_BYTES, total) - 1;
  // 파일 읽기 실패·덜 읽힘은 다시 보내도 나아지지 않으므로 실패다(끊김과 구분)
  let body: Uint8Array;
  try {
    body = await file.read(start, end + 1);
  } catch {
    return { kind: "failed" };
  }
  if (body.byteLength !== end + 1 - start) return { kind: "failed" };
  try {
    const res = await fetch(url, {
      method: "PUT",
      headers: { "Content-Range": `bytes ${start}-${end}/${total}` },
      body,
    });
    return interpret(res);
  } catch {
    return { kind: "retry" };
  }
}

/** 받은 곳 묻기(빈 본문 PUT). 묻다가 끊기면 retry */
async function queryReceived(url: string, total: number): Promise<ChunkResult> {
  try {
    const res = await fetch(url, {
      method: "PUT",
      headers: { "Content-Range": `bytes */${total}` },
    });
    return interpret(res);
  } catch {
    return { kind: "retry" };
  }
}

/** 업로드 주소 받기. 실패하면 null */
async function createUpload(
  client: SupabaseClient,
  request: UploadRequest,
): Promise<{ videoId: string; uploadUrl: string } | null> {
  try {
    const { data, error } = await client.functions.invoke("create-video-upload", { body: request });
    const body = data as { ok?: boolean; video_id?: unknown; upload_url?: unknown } | null;
    if (
      error ||
      !body?.ok ||
      typeof body.video_id !== "string" ||
      typeof body.upload_url !== "string"
    )
      return null;
    return { videoId: body.video_id, uploadUrl: body.upload_url };
  } catch {
    return null;
  }
}

/** 파일을 끝까지 보낸다. 다 보냈으면 true, 실패면 false, 멈췄으면 null */
async function sendFile(
  url: string,
  file: LocalFile,
  token: CancelToken,
  onPhase: (phase: UploadPhase) => void,
): Promise<boolean | null> {
  const total = file.size;
  let next = 0;
  let reconnecting = false;
  let attempt = 0;
  onPhase({ kind: "uploading", percent: 0 });
  for (;;) {
    if (token.cancelled) return null;
    const result = reconnecting
      ? await queryReceived(url, total)
      : await putChunk(url, file, next, total);
    if (token.cancelled) return null;
    if (result.kind === "done") return true;
    if (result.kind === "failed") return false;
    if (result.kind === "more") {
      next = result.next;
      if (reconnecting) {
        // 받은 곳을 알았다. 다음 조각이 받아들여질 때까지 "다시 연결하는 중"을 둔다
        const sent = await putChunk(url, file, next, total);
        if (token.cancelled) return null;
        if (sent.kind === "done") return true;
        if (sent.kind === "failed") return false;
        if (sent.kind === "retry") {
          await wait(RETRY_DELAYS_MS[Math.min(attempt++, RETRY_DELAYS_MS.length - 1)] as number);
          continue;
        }
        next = sent.next;
        reconnecting = false;
        attempt = 0;
      }
      onPhase({ kind: "uploading", percent: percentOf(next, total) });
      continue;
    }
    // 끊김: 막대는 멈춘 채 같은 주소로 다시
    reconnecting = true;
    onPhase({ kind: "reconnecting", percent: percentOf(next, total) });
    await wait(RETRY_DELAYS_MS[Math.min(attempt++, RETRY_DELAYS_MS.length - 1)] as number);
  }
}

/** 준비가 끝날 때까지 videos 행을 다시 읽는다. 읽기가 실패하면 다음 차례에 다시 */
async function waitProcessed(
  client: SupabaseClient,
  videoId: string,
  token: CancelToken,
): Promise<UploadPhase | null> {
  for (;;) {
    if (token.cancelled) return null;
    try {
      const { data, error } = await client
        .from("videos")
        .select("upload_status, duration_sec")
        .eq("id", videoId)
        .maybeSingle();
      const row = data as { upload_status: string; duration_sec: number | null } | null;
      if (!error && row?.upload_status === "ready")
        return { kind: "ready", durationSec: row.duration_sec };
      if (!error && row?.upload_status === "failed")
        return { kind: "failed", reason: "processing" };
    } catch {
      // 다음 차례에 다시 읽는다
    }
    await wait(POLL_MS);
  }
}

// ---------------------------------------------------------------------------
// #150 720p로 줄이기
// ---------------------------------------------------------------------------

/** 줄이는 중 멈춤(token.cancelled)을 살피는 간격(ms). 1초 안에 줄이기를 멈춘다 */
const CANCEL_POLL_MS = 100;

/** react-native-compressor Video 중 쓰는 부분 */
interface CompressorVideo {
  compress: (
    fileUrl: string,
    options: Record<string, unknown>,
    onProgress?: (progress: number) => void,
  ) => Promise<string>;
  cancelCompression?: (cancellationId: string) => void;
}

/**
 * 줄이기 모듈을 쓰는 곳에서 불러온다. Expo Go처럼 네이티브 모듈이 없으면 불러오는 순간 throw할 수 있어
 * 파일 맨 위에서 import하지 않는다. 못 불러오거나 Video.compress가 없으면 null(원본을 올린다).
 */
function loadCompressor(): CompressorVideo | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("react-native-compressor") as {
      Video?: unknown;
      default?: { Video?: unknown };
    } | null;
    const video = (mod?.Video ?? mod?.default?.Video) as Partial<CompressorVideo> | undefined;
    return video && typeof video.compress === "function" ? (video as CompressorVideo) : null;
  } catch {
    return null;
  }
}

/** 로그에는 오류 이름만 남긴다(경로·id·메시지 없음, HW-12) */
function errorName(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  return /^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(name) ? name : "Error";
}

function logCompressFailure(error: unknown) {
  console.warn(`[video] compress failed: ${errorName(error)}`);
}

const bareUri = (uri: string) => uri.replace(/^file:\/\//, "");
const sameFile = (a: string, b: string) => bareUri(a) === bareUri(b);

/** 줄인 임시 파일을 지운다. 원본(또는 원본과 같은 주소)은 지우지 않는다. 실패해도 흐름은 그대로 */
function removeCompressed(out: string, original: string) {
  if (!out || sameFile(out, original)) return;
  try {
    new File(out).delete();
  } catch {
    // 지우기 실패는 무시한다(다음에 OS가 캐시를 비운다)
  }
}

/** 진행률 0~1 → 0~100 정수 */
function compressPercent(progress: number): number {
  if (typeof progress !== "number" || !Number.isFinite(progress)) return 0;
  return Math.max(0, Math.min(100, Math.round(progress * 100)));
}

/** work가 끝나거나 token.cancelled가 되면(먼저 오는 쪽) 끝난다 */
function untilDoneOrCancelled<T>(work: Promise<T>, token: CancelToken): Promise<T | "cancelled"> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let finished = false;
    const finish = (value: T | "cancelled") => {
      if (finished) return;
      finished = true;
      if (timer !== null) clearTimeout(timer);
      resolve(value);
    };
    const check = () => {
      if (token.cancelled) finish("cancelled");
      else timer = setTimeout(check, CANCEL_POLL_MS);
    };
    void work.then(finish);
    check();
  });
}

/** 올릴 파일. temp = 끝나면 지울 줄인 파일(원본이면 null) */
type Prepared = { kind: "file"; uri: string; temp: string | null } | { kind: "cancelled" };

/**
 * 720p보다 크면 줄인다(HW-08). 크기를 모르거나 이미 720p 안이면 모듈을 부르지 않고 원본.
 * 모듈 없음·실패·결과 파일 없음은 원본(안내 없음, HW-09). 멈추면 줄이기를 취소하고 cancelled.
 */
async function prepareFile(
  uri: string,
  width: number | null,
  height: number | null,
  token: CancelToken,
  onPhase: (phase: UploadPhase) => void,
): Promise<Prepared> {
  const original: Prepared = { kind: "file", uri, temp: null };
  const target = video720pTarget(width ?? Number.NaN, height ?? Number.NaN);
  if (!target) return original;
  const video = loadCompressor();
  if (!video) return original;

  let cancelId: string | null = null;
  let lastPercent = -1;
  const report = (percent: number) => {
    if (percent === lastPercent) return;
    lastPercent = percent;
    onPhase({ kind: "compressing", percent });
  };
  let running: Promise<string>;
  try {
    running = Promise.resolve(
      video.compress(
        uri,
        {
          compressionMethod: "manual",
          maxSize: target.maxSize,
          minimumFileSizeForCompress: 0,
          getCancellationId: (id: string) => {
            cancelId = id;
          },
        },
        (progress) => report(compressPercent(progress)),
      ),
    );
  } catch (error) {
    logCompressFailure(error);
    return original;
  }
  if (lastPercent < 0) report(0);

  const settled = running.then(
    (out: unknown) => ({ ok: true as const, out }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  const result = await untilDoneOrCancelled(settled, token);
  if (result === "cancelled" || token.cancelled) {
    try {
      if (cancelId !== null) video.cancelCompression?.(cancelId);
    } catch {
      // 취소 실패는 무시한다(결과가 오면 아래에서 지운다)
    }
    // 취소 뒤에 결과가 늦게 와도 올리지 않고 지운다
    void settled.then((late) => {
      if (late.ok && typeof late.out === "string") removeCompressed(late.out, uri);
    });
    return { kind: "cancelled" };
  }
  if (!result.ok) {
    logCompressFailure(result.error);
    return original;
  }
  if (typeof result.out !== "string" || result.out === "") return original;
  const out = result.out.startsWith("/") ? `file://${result.out}` : result.out;
  // 원본과 같은 주소면(줄이지 않았다) 그대로 올리고 지우지 않는다
  if (sameFile(out, uri)) return original;
  try {
    const file = new File(out);
    if (file.exists && file.size > 0) return { kind: "file", uri: out, temp: out };
    if (file.exists) removeCompressed(out, uri);
  } catch {
    // 결과 파일을 확인하지 못하면 원본으로
  }
  return original;
}

/**
 * 고른 영상 하나를 올리고 준비될 때까지 상태를 알린다. 멈추면(token.cancelled) 더 알리지 않는다.
 * width·height: 고른 영상의 가로·세로(#150). 720p보다 크면 먼저 줄이고(compressing) 줄인 파일을 올린다.
 *   없거나 모르면 원본. 줄이기가 끝나야 create-video-upload를 부른다(줄이는 중 멈추면 videos 행이 없다).
 * onCreated: videos 행이 생기면 그 id(제출·숙제 붙이기에 쓴다).
 */
export async function runVideoUpload(input: {
  client: SupabaseClient;
  request: UploadRequest;
  uri: string;
  width?: number | null;
  height?: number | null;
  /** 웹에서 고른 파일(#193, PickedVideo.file). 웹에서만 쓴다 */
  file?: Blob | null;
  token: CancelToken;
  onPhase: (phase: UploadPhase) => void;
  onCreated: (videoId: string) => void;
}): Promise<void> {
  const { client, request, token } = input;
  const onPhase = (phase: UploadPhase) => {
    if (!token.cancelled) input.onPhase(phase);
  };
  if (Platform.OS === "web") {
    // 웹은 줄이지 않고 원본(#193, HW-08). 지울 임시 파일도 없다
    await uploadFile(
      client,
      request,
      () => openWebFile(input.uri, input.file),
      token,
      onPhase,
      input.onCreated,
      () => undefined,
    );
    return;
  }
  const prepared = await prepareFile(
    input.uri,
    input.width ?? null,
    input.height ?? null,
    token,
    onPhase,
  );
  if (prepared.kind === "cancelled") return;
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (prepared.temp) removeCompressed(prepared.temp, input.uri);
  };
  try {
    if (token.cancelled) return;
    const uri = prepared.uri;
    await uploadFile(
      client,
      request,
      async () => openLocalFile(uri),
      token,
      onPhase,
      input.onCreated,
      cleanup,
    );
  } finally {
    cleanup();
  }
}

async function uploadFile(
  client: SupabaseClient,
  request: UploadRequest,
  /** 올릴 파일 열기. 없거나 0바이트거나 열지 못하면 null */
  open: () => Promise<LocalFile | null>,
  token: CancelToken,
  onPhase: (phase: UploadPhase) => void,
  onCreated: (videoId: string) => void,
  /** 다 보낸 뒤 줄인 파일을 지운다 */
  sentAll: () => void,
): Promise<void> {
  onPhase({ kind: "uploading", percent: 0 });
  const upload = await createUpload(client, request);
  if (token.cancelled) return;
  if (!upload) {
    onPhase({ kind: "failed", reason: "upload" });
    return;
  }
  onCreated(upload.videoId);

  const file = await open();
  if (token.cancelled) {
    file?.close();
    return;
  }
  if (!file) {
    onPhase({ kind: "failed", reason: "upload" });
    return;
  }
  let sent: boolean | null;
  try {
    sent = await sendFile(upload.uploadUrl, file, token, onPhase);
  } finally {
    file.close();
  }
  if (sent === null || token.cancelled) return;
  if (!sent) {
    onPhase({ kind: "failed", reason: "upload" });
    return;
  }
  sentAll();
  onPhase({ kind: "processing" });
  const done = await waitProcessed(client, upload.videoId, token);
  if (done) onPhase(done);
}
