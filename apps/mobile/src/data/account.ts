// 탈퇴 서버 호출과 탈퇴한 계정의 삭제 예정일 읽기(#169, AUTH-07, AUTH-08).
// - 탈퇴: 서버 함수 delete-account를 한 번 부른다. 부른 본인만 탈퇴하므로 body에 사용자 id를 넣지 않는다.
//   애플로 로그인한 계정의 apple_authorization_code는 #163(애플 로그인) 뒤에 더한다.
// - 삭제 예정일: 본인 user_account_records.purge_after(본인만 읽을 수 있다).
// 오류 메시지·코드는 화면에 쓰지 않고 로그에도 남기지 않는다.
import type { SupabaseClient } from "@supabase/supabase-js";

/** delete-account 호출. ok: 탈퇴함, failed: 오류 응답·네트워크 오류 */
export async function deleteAccount(client: SupabaseClient): Promise<"ok" | "failed"> {
  try {
    const { data, error } = await client.functions.invoke("delete-account", { body: {} });
    if (error) return "failed";
    return (data as { ok?: unknown } | null)?.ok === true ? "ok" : "failed";
  } catch {
    return "failed";
  }
}

/** 내 삭제 예정일(ISO). 행이나 값이 없으면 null, 읽기 실패는 던진다 */
export async function loadMyPurgeAfter(
  client: SupabaseClient,
  userId: string,
): Promise<string | null> {
  const { data, error } = await client
    .from("user_account_records")
    .select("purge_after")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("user_account_records read failed");
  const value = (data as { purge_after?: unknown } | null)?.purge_after;
  return typeof value === "string" ? value : null;
}
