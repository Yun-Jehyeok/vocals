// 알림 읽기·읽음 표시(#85, NOTI-02, docs/screens.md C-06, docs/erd.md 8장, 팀장 결정 2026-12-11 #85 (7)).
// - C-06: 내 알림을 created_at 내림차순으로 30개씩
// - S-04 종 버튼: 읽지 않은 알림이 있는지
// - 줄·푸시 누르기: read_at이 비어 있는 그 알림 하나만 read_at을 채운다(앱의 쓰기는 notifications update { read_at }뿐)
// - 갈 곳을 볼 수 있는지(RLS로 0행이면 볼 수 없다)
// 알림 행은 DB 트리거·서버 함수가 만든다. 앱은 notifications를 insert·delete하지 않는다.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { NotificationDestination } from "@vocals/shared";
import { must } from "../lib/useLoader";

/** C-06 한 번에 읽는 알림 수 */
export const NOTIFICATION_PAGE_SIZE = 30;

export interface NotificationItem {
  id: string;
  type: string;
  payload: unknown;
  read_at: string | null;
  created_at: string;
}

/** 내 알림 offset번째부터 30개(최신순). hasMore는 다음 쪽이 있을 수 있는지 */
export async function loadNotifications(
  client: SupabaseClient,
  userId: string,
  offset: number,
): Promise<{ items: NotificationItem[]; hasMore: boolean }> {
  const rows = must(
    await client
      .from("notifications")
      .select("id, type, payload, read_at, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + NOTIFICATION_PAGE_SIZE - 1),
  ) as NotificationItem[];
  return { items: rows, hasMore: rows.length === NOTIFICATION_PAGE_SIZE };
}

/** 읽지 않은 내 알림이 있는가(S-04 종 버튼 점) */
export async function hasUnreadNotifications(
  client: SupabaseClient,
  userId: string,
): Promise<boolean> {
  const result = await client
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("read_at", null);
  if (result.error) throw new Error("query failed");
  return (result.count ?? 0) > 0;
}

/** 그 알림이 읽지 않은 것이면 read_at을 채운다(이미 읽은 알림은 그대로) */
export async function markNotificationRead(
  client: SupabaseClient,
  userId: string,
  notificationId: string,
): Promise<void> {
  must(
    await client
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", notificationId)
      .eq("user_id", userId)
      .is("read_at", null),
  );
}

/**
 * 갈 곳(S-14 숙제·S-16 제출·S-07 수강권·T-12 회차)을 내가 볼 수 있는가. RLS로 0행이면 볼 수 없다.
 * S-07은 #180부터 그 수강권(payload.ticket_id): 다른 학생의 수강권·없는 수강권은 0행이다(NOTI-02).
 * T-12는 트레이너의 attendance_unchecked(ATT-04, #149): 다른 트레이너의 회차·지워진 회차는 RLS로 0행이다.
 */
export async function destinationViewable(
  client: SupabaseClient,
  destination: NotificationDestination,
): Promise<boolean> {
  const [table, id] =
    destination.screen === "S-14"
      ? ["homeworks", destination.homework_id]
      : destination.screen === "S-16"
        ? ["submissions", destination.submission_id]
        : destination.screen === "S-07"
          ? ["tickets", destination.ticket_id]
          : ["lesson_sessions", destination.session_id];
  const rows = must(await client.from(table).select("id").eq("id", id).limit(1)) as unknown[];
  return rows.length > 0;
}
