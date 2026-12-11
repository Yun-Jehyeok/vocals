// 트레이너 링크(#81, TRN-02, PLT-02, 팀장 결정 2026-12-11 (2)(3)(7)). 테이블·컬럼 이름은 docs/erd.md 그대로다.
// - 링크 진입·S-05 붙여 넣기: link_slug로 트레이너를 찾는다. 볼 수 있는 트레이너는 approved이고 탈퇴하지 않은(users.status = active)
//   트레이너뿐이다(ADM-02). RLS가 보여 주더라도(운영자 등) 화면이 한 번 더 거른다.
// - 합류: 수강 관계는 서버 함수 join-trainer-link만 만든다(body는 { link_slug }뿐, 앱은 enrollments에 쓰지 않는다).
// - T-05: 내 링크(link_slug)·승인 상태·이름.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LinkEntryKind, TrainerApprovalStatus, UserStatus } from "@vocals/shared";
import { linkEntryKind } from "@vocals/shared";
import { must } from "../lib/useLoader";

export type LinkTrainer =
  { kind: "unavailable" } | { kind: Exclude<LinkEntryKind, "unavailable">; trainerId: string };

/** link_slug의 트레이너. 없음·승인 전·거절·정지·탈퇴는 모두 unavailable(구분하지 않는다, TRN-02) */
export async function findLinkTrainer(client: SupabaseClient, slug: string): Promise<LinkTrainer> {
  const row = must(
    await client
      .from("trainer_profiles")
      .select("user_id, approval_status, is_pilot, users(status)")
      .eq("link_slug", slug)
      .maybeSingle(),
  ) as {
    user_id: string;
    approval_status: TrainerApprovalStatus;
    is_pilot: boolean;
    users: { status: UserStatus } | null;
  } | null;
  const kind = linkEntryKind(
    row
      ? {
          approval_status: row.approval_status,
          is_pilot: row.is_pilot === true,
          user_status: row.users?.status ?? null,
        }
      : null,
  );
  if (!row || kind === "unavailable") return { kind: "unavailable" };
  return { kind, trainerId: row.user_id };
}

/** created: 수강 관계를 만듦 · already_enrolled: 이미 있음 · failed: 연결 오류·서버 오류(같은 안내, design S-01) */
export type JoinResult = "created" | "already_enrolled" | "failed";

export async function joinTrainerLink(client: SupabaseClient, slug: string): Promise<JoinResult> {
  try {
    const { data, error } = await client.functions.invoke("join-trainer-link", {
      body: { link_slug: slug },
    });
    if (error) return "failed";
    const result = (data as { ok?: unknown; result?: unknown } | null)?.result;
    return result === "created" || result === "already_enrolled" ? result : "failed";
  } catch {
    return "failed";
  }
}

export interface MyTrainerLink {
  name: string;
  slug: string;
  approval: TrainerApprovalStatus;
}

/** T-05: 내 trainer_profiles의 이름·link_slug·승인 상태 */
export async function loadMyTrainerLink(
  client: SupabaseClient,
  userId: string,
): Promise<MyTrainerLink> {
  const row = must(
    await client
      .from("trainer_profiles")
      .select("display_name, link_slug, approval_status")
      .eq("user_id", userId)
      .single(),
  ) as { display_name: string | null; link_slug: string; approval_status: TrainerApprovalStatus };
  return { name: row.display_name ?? "", slug: row.link_slug, approval: row.approval_status };
}

/** T-05 [공유하기] 글(design T-05: 세 줄, url 필드 없이 message 하나) */
export function shareMessage(name: string, link: string): string {
  return [
    `${name} 트레이너의 보컬 레슨 프로필이에요.`,
    "vocals 앱 홈의 ‘트레이너 링크’ 칸에 이 글을 그대로 붙여 넣으면 프로필이 열려요.",
    link,
  ].join("\n");
}
