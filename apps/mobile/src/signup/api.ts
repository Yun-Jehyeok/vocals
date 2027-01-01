// 가입·프로필 사진 서버 호출(#79, AUTH-02·AUTH-04·AUTH-06, 팀장 결정 2026-12-10 (1)(4)).
// - 가입: 서버 함수 complete-signup을 한 번 부른다(users·trainer_profiles·사업자 정보를 서버가 한 번에 만든다).
// - 사진: 기기에서 고르기 → 긴 변 1024px JPEG로 줄이기 → profile-images/<내 id>/<무작위 32자>.jpg로 올리기 → 공개 주소.
// 오류 메시지·코드는 화면에 쓰지 않고 로그에도 남기지 않는다(닉네임·사업자등록번호·사진 주소는 개인정보).
// 사진 올리기가 실패하면 실패 단계와 오류 종류만 한 줄 남긴다(#138).
// 로컬 파일은 expo-file-system File로 읽는다(#145). fetch(file://)는 쓰지 않는다. 웹은 저장한 blob: 주소를 fetch로 읽는다(#193).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BusinessType } from "@vocals/shared";
import {
  PROFILE_IMAGE_BUCKET,
  PROFILE_IMAGE_MAX_BYTES,
  PROFILE_IMAGE_MAX_EDGE,
  profileImagePath,
} from "@vocals/shared";
import * as Crypto from "expo-crypto";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { Platform } from "react-native";

export type SignupBody =
  | { role: "student"; nickname: string; profile_image_url?: string }
  | {
      role: "trainer";
      nickname: string;
      profile_image_url?: string;
      business_type: BusinessType;
      business_registration_no?: string;
    };

/**
 * complete-signup 호출. ok: 가입됨, already: 이미 가입한 계정(409, 다른 기기에서 먼저 끝냄), failed: 그 밖의 실패.
 * 학생 body에는 사업자 키를 넣지 않는다(서버가 invalid_request로 막는다).
 */
export async function completeSignup(
  client: SupabaseClient,
  body: SignupBody,
): Promise<"ok" | "already" | "failed"> {
  try {
    const { error } = await client.functions.invoke("complete-signup", { body });
    if (!error) return "ok";
    const status = (error as { context?: { status?: unknown } }).context?.status;
    return status === 409 ? "already" : "failed";
  } catch {
    return "failed";
  }
}

/** 파일 이름: 무작위 16바이트를 16진수 32자로(버킷 안 이름이 겹치지 않게) */
function randomFileId(): string {
  return Array.from(Crypto.getRandomBytes(16), (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface UploadedPhoto {
  /** 버킷 안 위치 <내 id>/<무작위 32자>.jpg (바꾸거나 지울 때 쓴다) */
  path: string;
  /** users.profile_image_url에 넣는 공개 주소 */
  url: string;
}

/** 사진 올리기 단계(#138). 실패 로그의 stage 값이다 */
type PhotoStage = "manipulate" | "save" | "read" | "size" | "upload";

/** 단계와 오류 종류를 들고 가는 실패. 화면은 catch만 하고 이 값을 쓰지 않는다 */
class PhotoUploadError extends Error {
  constructor(
    readonly stage: PhotoStage,
    readonly kind: string,
  ) {
    super(`photo ${stage}`);
    this.name = "PhotoUploadError";
  }
}

/**
 * 오류 종류만 뽑는다(#138, NFR-04): Error의 name(영문·숫자·_ 40자까지), 없거나 그냥 "Error"면 storage 오류의 상태 코드.
 * message는 보지 않는다(파일 경로·사진 주소·사용자 id가 들어 있을 수 있다).
 */
function errorKind(error: unknown): string {
  const e = (typeof error === "object" && error !== null ? error : {}) as {
    name?: unknown;
    statusCode?: unknown;
    status?: unknown;
  };
  const clean = (v: unknown) =>
    typeof v === "string" || typeof v === "number"
      ? String(v)
          .replace(/[^A-Za-z0-9_]/g, "")
          .slice(0, 40)
      : "";
  const name = clean(e.name);
  if (name && name !== "Error") return name;
  return clean(e.statusCode) || clean(e.status) || name || "unknown";
}

/** 한 단계를 돌리고, 실패하면 그 단계 이름을 붙여 다시 던진다 */
async function stage<T>(name: PhotoStage, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof PhotoUploadError) throw error;
    throw new PhotoUploadError(name, errorKind(error));
  }
}

/** 크기 검사(0바이트·최대 초과). 종류는 고정 값이고 바이트 수는 남기지 않는다 */
function checkSize(byteLength: number): void {
  if (byteLength <= 0) throw new PhotoUploadError("size", "empty");
  if (byteLength > PROFILE_IMAGE_MAX_BYTES) throw new PhotoUploadError("size", "too_large");
}

/**
 * 줄여 저장한 로컬 파일을 읽어 ArrayBuffer로 돌려준다(#145, AUTH-06).
 * expo-file-system File로 읽는다. fetch(file://)는 쓰지 않는다: SDK 58 전역 fetch(expo/fetch)는 Android에서
 * 퍼센트 인코딩된 경로를 못 찾고 404 "File not found"(14바이트)를 돌려줘, 그 글자가 사진으로 올라갔다.
 * 파일이 없으면 read 실패(not_found), 크기는 파일 크기와 읽은 바이트 수로 두 번 검사한다(0바이트·최대 초과는 size 실패).
 * storage에는 ArrayBuffer로 올린다(RN에서 Blob을 넘기면 FormData로 바뀌어 내용이 빠진다).
 */
async function readLocalFile(uri: string): Promise<ArrayBuffer> {
  const { file, size } = await stage("read", async () => {
    const f = new File(uri);
    if (!f.exists) throw new PhotoUploadError("read", "not_found");
    return { file: f, size: f.size };
  });
  checkSize(size);
  const data = await stage("read", () => file.bytes());
  checkSize(data.byteLength);
  return exactBuffer(data);
}

/**
 * 웹(#193, NFR-01): expo-file-system은 웹에서 동작하지 않는다. 줄여 저장한 이미지 주소(saveAsync의 blob:·data:)를
 * fetch로 읽는다. 읽지 못하면 read 실패, 0바이트·최대 초과는 size 실패(네이티브와 같은 단계·종류).
 */
async function readWebFile(uri: string): Promise<ArrayBuffer> {
  const data = await stage("read", async () => {
    const res = await fetch(uri);
    if (!res.ok) throw new PhotoUploadError("read", "not_found");
    return new Uint8Array(await res.arrayBuffer());
  });
  checkSize(data.byteLength);
  return exactBuffer(data);
}

/** Uint8Array가 가리키는 범위만 담은 ArrayBuffer(뒤에 남는 바이트가 함께 올라가지 않게) */
function exactBuffer(data: Uint8Array): ArrayBuffer {
  if (data.byteOffset === 0 && data.byteLength === data.buffer.byteLength)
    return data.buffer as ArrayBuffer;
  return data.slice().buffer as ArrayBuffer;
}

/**
 * 사진을 고르고 줄여 올린다. 고르기를 취소하면 null, 실패하면 throw.
 * 기기 사진 고르기는 시스템 선택기를 쓰므로 미리 권한을 묻지 않는다.
 * 실패하면 console에 한 줄만 남긴다(#138, AUTH-06·NFR-04): `[photo] upload failed at <stage>: <오류 종류>`.
 *   stage: manipulate(renderAsync)·save(saveAsync)·read(파일 읽기)·size(0바이트·최대 초과)·upload(storage).
 *   사진 주소·파일 경로·사용자 id·토큰·오류 message는 남기지 않는다.
 * 로컬 파일은 expo-file-system File로 읽는다(#145, readLocalFile). 없거나 읽지 못하면 read, 0바이트·최대 초과면 size.
 */
export async function pickAndUploadProfilePhoto(
  client: SupabaseClient,
  userId: string,
  onUploadStart: () => void,
): Promise<UploadedPhoto | null> {
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 1,
  });
  if (picked.canceled) return null;
  const asset = picked.assets?.[0];
  if (!asset) return null;
  onUploadStart();

  try {
    const rendered = await stage("manipulate", async () => {
      const context = ImageManipulator.manipulate(asset.uri);
      const longEdge = Math.max(asset.width ?? 0, asset.height ?? 0);
      if (longEdge > PROFILE_IMAGE_MAX_EDGE) {
        context.resize(
          (asset.width ?? 0) >= (asset.height ?? 0)
            ? { width: PROFILE_IMAGE_MAX_EDGE }
            : { height: PROFILE_IMAGE_MAX_EDGE },
        );
      }
      return await context.renderAsync();
    });
    const saved = await stage("save", () =>
      rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 }),
    );

    const bytes =
      Platform.OS === "web" ? await readWebFile(saved.uri) : await readLocalFile(saved.uri);

    const path = profileImagePath(userId, randomFileId());
    const bucket = client.storage.from(PROFILE_IMAGE_BUCKET);
    await stage("upload", async () => {
      const { error } = await bucket.upload(path, bytes, {
        contentType: "image/jpeg",
        upsert: false,
      });
      if (error) throw error;
    });
    return { path, url: bucket.getPublicUrl(path).data.publicUrl };
  } catch (error) {
    const failure =
      error instanceof PhotoUploadError ? error : new PhotoUploadError("upload", errorKind(error));
    console.warn(`[photo] upload failed at ${failure.stage}: ${failure.kind}`);
    throw failure;
  }
}

/** 쓰지 않게 된 내 사진 파일을 지운다. 실패해도 화면 흐름은 막지 않는다(남은 파일은 내 폴더 안에 있다) */
export async function removeProfilePhoto(client: SupabaseClient, path: string): Promise<void> {
  try {
    await client.storage.from(PROFILE_IMAGE_BUCKET).remove([path]);
  } catch {
    // 지우기 실패는 무시한다
  }
}
