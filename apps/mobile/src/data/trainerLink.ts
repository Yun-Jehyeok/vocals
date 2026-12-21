// 트레이너 링크(#81, TRN-02, PLT-02, 팀장 결정 2026-12-11 (2)(3)(7)). 테이블·컬럼 이름은 docs/erd.md 그대로다.
// - 링크 진입·S-05 붙여 넣기: link_slug로 트레이너를 찾는다. 볼 수 있는 트레이너는 approved이고 탈퇴하지 않은(users.status = active)
//   트레이너뿐이다(ADM-02). DB 함수가 거르고, 판정 규칙(shared linkEntryKind)으로 한 번 더 나눈다.
// - 합류: 수강 관계는 서버 함수 join-trainer-link만 만든다(body는 { link_slug }뿐, 앱은 enrollments에 쓰지 않는다).
// - T-05: 내 링크(link_slug)·승인 상태·이름.
// - #148(MKT-06, docs/decisions.md 2026-12-21): link_slug 컬럼은 본인·운영자도 테이블에서 직접 읽지 못한다.
//   찾기는 find_trainer_by_link_slug, 내 링크는 my_trainer_link_slug DB 함수로 읽는다.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LinkEntryKind, TrainerApprovalStatus, UserStatus } from "@vocals/shared";
import { linkEntryKind } from "@vocals/shared";
import { must } from "../lib/useLoader";

export type LinkTrainer =
  { kind: "unavailable" } | { kind: Exclude<LinkEntryKind, "unavailable">; trainerId: string };

/**
 * link_slug의 트레이너. 없음·승인 전·거절·정지·탈퇴는 모두 unavailable(구분하지 않는다, TRN-02).
 * #148(MKT-06): 앱은 link_slug 컬럼을 읽거나 거를 수 없다. DB 함수 find_trainer_by_link_slug가 정확히 같은 slug의
 * approved·active 트레이너만 [{ user_id, is_pilot }]로 돌려주고, 그 밖에는 빈 결과다.
 */
export async function findLinkTrainer(client: SupabaseClient, slug: string): Promise<LinkTrainer> {
  const row = must(await client.rpc("find_trainer_by_link_slug", { slug }).maybeSingle()) as {
    user_id: string;
    is_pilot: boolean;
  } | null;
  // 함수가 이미 approved·active만 돌려주지만, 판정 규칙은 shared 한 곳에 둔다(ADM-02).
  const kind = linkEntryKind(
    row
      ? {
          approval_status: "approved" satisfies TrainerApprovalStatus,
          is_pilot: row.is_pilot === true,
          user_status: "active" satisfies UserStatus,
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

/**
 * T-05: 내 trainer_profiles의 이름·승인 상태(테이블)와 link_slug(DB 함수 my_trainer_link_slug, #148 MKT-06).
 * link_slug 컬럼은 클라이언트가 읽을 수 없어서 본인 것만 함수로 읽는다(TRN-02).
 */
export async function loadMyTrainerLink(
  client: SupabaseClient,
  userId: string,
): Promise<MyTrainerLink> {
  const [profile, slug] = await Promise.all([
    client
      .from("trainer_profiles")
      .select("display_name, approval_status")
      .eq("user_id", userId)
      .single(),
    client.rpc("my_trainer_link_slug"),
  ]);
  const row = must(profile) as {
    display_name: string | null;
    approval_status: TrainerApprovalStatus;
  };
  const mine = must(slug) as string | null;
  if (typeof mine !== "string" || mine === "") throw new Error("query failed");
  return { name: row.display_name ?? "", slug: mine, approval: row.approval_status };
}

/** T-05 [공유하기] 글(design T-05: 세 줄, url 필드 없이 message 하나) */
export function shareMessage(name: string, link: string): string {
  return [
    `${name} 트레이너의 보컬 레슨 프로필이에요.`,
    "vocals 앱 홈의 ‘트레이너 링크’ 칸에 이 글을 그대로 붙여 넣으면 프로필이 열려요.",
    link,
  ].join("\n");
}
