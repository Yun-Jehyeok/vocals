// 재생 주소 받기(NFR-04, 팀장 결정 2026-12-11 #76 (4)): 서버 함수 video-playback이 서명 토큰이 붙은 HLS 주소를 준다.
// 토큰은 1시간이라 주소를 두지 않고 재생할 때마다 새로 받는다(design 5장 "#76 재생").
import type { SupabaseClient } from "@supabase/supabase-js";

/** 볼 수 없거나(없음·권한·준비 안 됨) 연결이 안 되면 던진다 */
export async function fetchPlaybackUrl(client: SupabaseClient, videoId: string): Promise<string> {
  const { data, error } = await client.functions.invoke("video-playback", {
    body: { video_id: videoId },
  });
  const body = data as { ok?: boolean; url?: unknown } | null;
  if (error || !body?.ok || typeof body.url !== "string") throw new Error("playback failed");
  return body.url;
}
