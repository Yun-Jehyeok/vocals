// 학생 프로필 수정 저장(#142, S-19 › 프로필 수정, AUTH-06, 팀장 결정 2026-12-15 (1)(3)).
// 내 users 행의 nickname·profile_image_url만 update한다(RLS users_update_own). 가입 함수는 다시 부르지 않는다.
// 사진을 바꿨을 때만 profile_image_url을 쓰고, 저장이 끝난 뒤 앞 사진 파일(내 폴더 안)을 지운다(T-03과 같다).
// update 뒤 돌려받은 행에 기대지 않는다(.select() 없음).
import type { SupabaseClient } from "@supabase/supabase-js";
import { profileImagePathFromUrl } from "@vocals/shared";
import { must } from "../lib/useLoader";
import { removeProfilePhoto } from "../signup/api";

export async function saveStudentProfile(
  client: SupabaseClient,
  userId: string,
  input: {
    /** normalizeNickname을 거친 값(앞뒤 공백을 지운 2~12자) */
    nickname: string;
    /** 새로 올린 사진(바꾸지 않았으면 null)과 지금 저장된 사진 주소 */
    photo: { url: string; previousUrl: string | null } | null;
  },
): Promise<void> {
  // 쓰는 컬럼이 코드에서 바로 보이게(#56 정적 검사) 사진을 바꿨을 때와 아닐 때를 나눠 쓴다
  if (input.photo) {
    must(
      await client
        .from("users")
        .update({ nickname: input.nickname, profile_image_url: input.photo.url })
        .eq("id", userId),
    );
  } else {
    must(await client.from("users").update({ nickname: input.nickname }).eq("id", userId));
  }
  if (input.photo) {
    const oldPath = profileImagePathFromUrl(input.photo.previousUrl, userId);
    if (oldPath) await removeProfilePhoto(client, oldPath);
  }
}
