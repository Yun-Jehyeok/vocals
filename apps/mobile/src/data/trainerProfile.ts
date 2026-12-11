// 승인 전 트레이너 프로필 읽기·저장(T-02 “내 프로필” 카드, T-03 프로필 편집, #79 TRN-01·TRN-08·MKT-07, 팀장 결정 2026-12-10 (4)(6)).
// 저장: trainer_profiles update(프로필 칸만: 승인 상태·파일럿·링크·승인 시각은 쓰지 않는다)
// → trainer_genres 지운 장르 delete·새 장르 insert → 사진을 바꿨으면 users update(profile_image_url만) → 이전 사진 파일 삭제.
// update 뒤 돌려받은 행에 기대지 않는다(.select() 없음).
import type { SupabaseClient } from "@supabase/supabase-js";
import { profileImagePathFromUrl } from "@vocals/shared";
import { regionLabel } from "../lib/format";
import { must } from "../lib/useLoader";
import { removeProfilePhoto } from "../signup/api";

export interface Region {
  id: number;
  sido: string;
  sigungu: string;
}

export interface Genre {
  id: number;
  name: string;
}

export interface TrainerProfileFields {
  display_name: string | null;
  career: string | null;
  bio: string | null;
  lesson_place: string | null;
  region_id: number | null;
  listed: boolean;
}

async function loadMyGenreIds(client: SupabaseClient, userId: string): Promise<number[]> {
  const rows = must(
    await client.from("trainer_genres").select("genre_id").eq("trainer_id", userId),
  ) as { genre_id: number }[];
  return rows.map((r) => r.genre_id);
}

/** T-02 “내 프로필” 카드: 이름 · 지역 · 장르 이름 */
export async function loadApplicantCard(
  client: SupabaseClient,
  userId: string,
): Promise<{ name: string | null; region: string | null; genres: string[] }> {
  const profile = must(
    await client
      .from("trainer_profiles")
      .select("display_name, region_id")
      .eq("user_id", userId)
      .maybeSingle(),
  ) as { display_name: string | null; region_id: number | null } | null;
  let region: string | null = null;
  if (profile?.region_id != null) {
    const row = must(
      await client
        .from("regions")
        .select("sido, sigungu")
        .eq("id", profile.region_id)
        .maybeSingle(),
    ) as { sido: string; sigungu: string } | null;
    region = row ? regionLabel(row) : null;
  }
  const genreIds = await loadMyGenreIds(client, userId);
  let genres: string[] = [];
  if (genreIds.length > 0) {
    const rows = must(
      await client.from("genres").select("id, name").in("id", genreIds).order("id"),
    ) as Genre[];
    genres = rows.map((g) => g.name);
  }
  return { name: profile?.display_name ?? null, region, genres };
}

export interface ProfileEditForm {
  profile: TrainerProfileFields;
  genreIds: number[];
  photoUrl: string | null;
  regions: Region[];
  genres: Genre[];
}

/** T-03: 지역·장르 목록(regions·genres 표)과 내 프로필·장르·사진 */
export async function loadProfileEditForm(
  client: SupabaseClient,
  userId: string,
): Promise<ProfileEditForm> {
  const [regions, genres, profile, me, genreIds] = await Promise.all([
    client.from("regions").select("id, sido, sigungu").order("id"),
    client.from("genres").select("id, name").order("id"),
    client
      .from("trainer_profiles")
      .select("display_name, career, bio, lesson_place, region_id, listed")
      .eq("user_id", userId)
      .single(),
    client.from("users").select("profile_image_url").eq("id", userId).single(),
    loadMyGenreIds(client, userId),
  ]);
  return {
    regions: must(regions) as Region[],
    genres: must(genres) as Genre[],
    profile: must(profile) as TrainerProfileFields,
    photoUrl: (must(me) as { profile_image_url: string | null }).profile_image_url,
    genreIds,
  };
}

export async function saveTrainerProfile(
  client: SupabaseClient,
  userId: string,
  input: {
    fields: Omit<TrainerProfileFields, "display_name"> & { display_name: string };
    genreIds: number[];
    /** 새로 올린 사진(바꾸지 않았으면 null)과 지금 저장된 사진 주소 */
    photo: { url: string; previousUrl: string | null } | null;
  },
): Promise<void> {
  must(
    await client
      .from("trainer_profiles")
      .update({
        display_name: input.fields.display_name,
        career: input.fields.career,
        bio: input.fields.bio,
        lesson_place: input.fields.lesson_place,
        region_id: input.fields.region_id,
        listed: input.fields.listed,
      })
      .eq("user_id", userId),
  );
  // 다시 저장해도 겹치지 않게 지금 저장된 장르와 비교한다
  const current = await loadMyGenreIds(client, userId);
  const removed = current.filter((g) => !input.genreIds.includes(g));
  const added = input.genreIds.filter((g) => !current.includes(g));
  if (removed.length > 0) {
    must(
      await client.from("trainer_genres").delete().eq("trainer_id", userId).in("genre_id", removed),
    );
  }
  if (added.length > 0) {
    must(
      await client
        .from("trainer_genres")
        .insert(added.map((genre_id) => ({ trainer_id: userId, genre_id }))),
    );
  }
  if (input.photo) {
    must(
      await client.from("users").update({ profile_image_url: input.photo.url }).eq("id", userId),
    );
    const oldPath = profileImagePathFromUrl(input.photo.previousUrl, userId);
    if (oldPath) await removeProfilePhoto(client, oldPath);
  }
}
