// jest 기본 대역: expo-file-system(#145). node_modules 옆 __mocks__라 jest.mock 없이 모든 앱 테스트에 걸린다.
// jest에는 기기 파일 시스템이 없다(jest-expo의 네이티브 대역은 exists가 비어 있어 모든 파일이 "없음"이 된다).
// 앱은 로컬 파일(사진 저장본·고른 영상)을 File로 읽는다(src/signup/api.ts, src/video/upload.ts).
// 이 대역은 #145 전까지 화면 테스트가 쓰던 로컬 파일 대역(전역 fetch가 file: 주소에 JPEG 머리 8바이트로 답함)과 같게 답한다:
//   file: 주소는 있는 파일, 내용은 [ff d8 ff e0 00 00 00 00]. 그 밖의 주소는 없는 파일(읽으면 throw).
// 바이트·크기·없음·읽기 실패를 따로 보는 테스트는 파일 안에서 jest.mock("expo-file-system", …)으로 자기 대역을 둔다(그쪽이 이긴다).

const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0];

function contentOf(uri: string): Uint8Array | undefined {
  return uri.startsWith("file:") ? new Uint8Array(JPEG_HEAD) : undefined;
}

function joinUri(parts: unknown[]): string {
  return parts
    .map((p) => (typeof p === "string" ? p : String((p as { uri?: string })?.uri ?? p)))
    .join("/")
    .replace(/([^:/])\/+/g, "$1/");
}

export enum FileMode {
  ReadWrite = "rw",
  ReadOnly = "r",
  WriteOnly = "w",
  Append = "wa",
  Truncate = "wt",
}

export class File {
  readonly uri: string;
  constructor(...uris: unknown[]) {
    this.uri = joinUri(uris);
  }
  private read(): Uint8Array {
    const data = contentOf(this.uri);
    if (!data) throw new Error("jest 대역: 파일이 없다");
    return data;
  }
  get exists(): boolean {
    return contentOf(this.uri) !== undefined;
  }
  get size(): number {
    return contentOf(this.uri)?.byteLength ?? 0;
  }
  get name(): string {
    return this.uri.split("/").pop() ?? "";
  }
  get type(): string {
    return this.uri.endsWith(".mp4") ? "video/mp4" : "image/jpeg";
  }
  async bytes(): Promise<Uint8Array> {
    return this.read();
  }
  bytesSync(): Uint8Array {
    return this.read();
  }
  async arrayBuffer(): Promise<ArrayBuffer> {
    return this.read().buffer as ArrayBuffer;
  }
  open() {
    const data = this.read();
    const handle = {
      offset: 0 as number | null,
      size: data.byteLength as number | null,
      readBytesSync(length: number): Uint8Array {
        const from = handle.offset ?? 0;
        const chunk = data.slice(from, Math.min(from + length, data.byteLength));
        handle.offset = from + chunk.byteLength;
        return chunk;
      },
      async readBytes(length: number): Promise<Uint8Array> {
        return handle.readBytesSync(length);
      },
      close() {
        handle.offset = null;
        handle.size = null;
      },
    };
    return handle;
  }
}

export class Directory {
  readonly uri: string;
  constructor(...uris: unknown[]) {
    this.uri = joinUri(uris);
  }
  get exists(): boolean {
    return true;
  }
}

export const Paths = {
  cache: new Directory("file:///jest/cache"),
  document: new Directory("file:///jest/document"),
};
