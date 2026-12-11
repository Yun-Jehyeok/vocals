// 가입·프로필 사진 서버 호출(#79, AUTH-02·AUTH-04·AUTH-06, 팀장 결정 2026-12-10 (1)(4)).
// - 가입: 서버 함수 complete-signup을 한 번 부른다(users·trainer_profiles·사업자 정보를 서버가 한 번에 만든다).
// - 사진: 기기에서 고르기 → 긴 변 1024px JPEG로 줄이기 → profile-images/<내 id>/<무작위 32자>.jpg로 올리기 → 공개 주소.
// 오류 메시지·코드는 화면에 쓰지 않고 로그에도 남기지 않는다(닉네임·사업자등록번호·사진 주소는 개인정보).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BusinessType } from "@vocals/shared";
import {
  PROFILE_IMAGE_BUCKET,
  PROFILE_IMAGE_MAX_BYTES,
  PROFILE_IMAGE_MAX_EDGE,
  profileImagePath,
} from "@vocals/shared";
import * as Crypto from "expo-crypto";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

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

/**
 * 사진을 고르고 줄여 올린다. 고르기를 취소하면 null, 실패하면 throw.
 * 기기 사진 고르기는 시스템 선택기를 쓰므로 미리 권한을 묻지 않는다.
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

  const context = ImageManipulator.manipulate(asset.uri);
  const longEdge = Math.max(asset.width ?? 0, asset.height ?? 0);
  if (longEdge > PROFILE_IMAGE_MAX_EDGE) {
    context.resize(
      (asset.width ?? 0) >= (asset.height ?? 0)
        ? { width: PROFILE_IMAGE_MAX_EDGE }
        : { height: PROFILE_IMAGE_MAX_EDGE },
    );
  }
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });

  const file = await fetch(saved.uri);
  if (!file.ok) throw new Error("photo read");
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > PROFILE_IMAGE_MAX_BYTES) {
    throw new Error("photo size");
  }

  const path = profileImagePath(userId, randomFileId());
  const bucket = client.storage.from(PROFILE_IMAGE_BUCKET);
  const { error } = await bucket.upload(path, bytes, {
    contentType: "image/jpeg",
    upsert: false,
  });
  if (error) throw new Error("upload failed");
  return { path, url: bucket.getPublicUrl(path).data.publicUrl };
}

/** 쓰지 않게 된 내 사진 파일을 지운다. 실패해도 화면 흐름은 막지 않는다(남은 파일은 내 폴더 안에 있다) */
export async function removeProfilePhoto(client: SupabaseClient, path: string): Promise<void> {
  try {
    await client.storage.from(PROFILE_IMAGE_BUCKET).remove([path]);
  } catch {
    // 지우기 실패는 무시한다
  }
}
