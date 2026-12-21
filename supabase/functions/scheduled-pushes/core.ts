// 예약 푸시(출결 미체크 알림 + 빠진 푸시 다시 보내기) 서버 함수의 핵심 처리
// (이슈 #149, ATT-04, ATT-03, NOTI-01, NOTI-02, docs/erd.md 8장 `attendance_unchecked`·"예약 보내기",
//  docs/tech-stack.md 3.6 "예약 작업", docs/decisions.md 2026-12-21 #149)
//
// Deno 진입점(index.ts)과 나눈다. 이 파일은 Deno 전역·npm:·jsr: 가져오기를 쓰지 않아 Node(vitest)에서도 불러진다.
//
// - 테스트 프로젝트의 pg_cron이 5분마다 pg_net으로 부른다(supabase/test-project/scheduled-pushes-on.sql).
//   로그인 사용자가 부르는 함수가 아니다. JWT 대신 `Authorization: Bearer <CRON_SECRET>`을 상수 시간으로 비교한다.
// - 판정 차례: CRON_SECRET 없음·빈 값 → not_configured(헤더와 상관없이) → 헤더가 정확히 `Bearer <CRON_SECRET>`가
//   아니면 unauthorized. 둘 다 DB·Expo를 건드리지 않는다.
// - 한 트랜잭션으로 대상 회차마다 attendance_unchecked 알림 행을 만든다. "지금"은 DB 시각 now()다(10분 창과 같은 시계).
//   대상: scheduled이고 ends_at + 1시간 ≤ now() < ends_at + 25시간이고, attendance = none이면서 수강권이 ended가 아닌
//   참여 행이 있는 회차(@vocals/shared needsAttendanceReminder와 같은 기준). 받는 사람은 그 회차의 트레이너,
//   users.status = active일 때만(승인 상태는 보지 않는다 — 정지 트레이너도 받는다).
//   같은 회차의 줄은 부분 고유 인덱스(notifications_attendance_unchecked_session_key)가 막고, 충돌은 건너뛴다
//   (다시 불리거나 동시에 두 번 불려도 한 줄, 읽은 뒤에도 다시 만들지 않는다).
// - 이어서 공통 보내기 동작(_shared/push.ts dispatchPendingPushes)을 부른다. 만든 알림과, 만든 지 10분 안이고
//   notification_pushes 줄이 없는 다른 알림(앱이 send-pending-pushes를 부르지 못한 것)을 보낸다.
//   EXPO_ACCESS_TOKEN이 없으면 보내지 않고 표시 줄도 만들지 않는다(결과는 ok). Expo 쪽 실패는 결과를 바꾸지 않는다.
// - 결과는 { ok: true }뿐이다. 알림 id·사용자·토큰·회차 id·개수를 담지 않는다. 로그를 남기지 않는다
//   (DB 오류는 던지고 진입점이 오류 종류만 남긴다).
import { dispatchPendingPushes } from "../_shared/push.ts";
import type { PushDb, PushFetch, PushSql } from "../_shared/push.ts";
import { constantTimeEqual } from "../_shared/mux.ts";

export type { PushDb, PushFetch, PushSql };

export const SCHEDULED_PUSHES_ERROR_CODES = ["unauthorized", "not_configured"] as const;
export type ScheduledPushesErrorCode = (typeof SCHEDULED_PUSHES_ERROR_CODES)[number];

export type ScheduledPushesResult = { ok: true } | { ok: false; error: ScheduledPushesErrorCode };

export interface ScheduledPushesEnv {
  /** 예약 작업이 보내는 비밀값(함수 비밀값). 없거나 비면 not_configured */
  CRON_SECRET?: string | undefined;
  /** Expo 푸시 비밀값. 없거나 비면 알림 행만 만들고 보내지 않는다 */
  EXPO_ACCESS_TOKEN?: string | undefined;
}

export interface ScheduledPushesDeps {
  db: PushDb;
  /** 진입점은 Deno.env의 CRON_SECRET·EXPO_ACCESS_TOKEN을 넣는다 */
  env: ScheduledPushesEnv;
  /** 진입점은 전역 fetch를 넣는다. 테스트만 대역을 넣는다 */
  fetch: PushFetch;
}

/** 알림 종류(@vocals/shared NOTIFICATION_TYPES의 값, erd 8장) */
const ATTENDANCE_UNCHECKED = "attendance_unchecked";

/**
 * 대상 회차마다 트레이너에게 attendance_unchecked 한 줄 (ATT-04, ATT-03).
 * 창(1시간·25시간)은 @vocals/shared ATTENDANCE_REMINDER_DELAY_MS·ATTENDANCE_REMINDER_LIMIT_MS와 같다.
 * on conflict는 부분 고유 인덱스(payload->>'session_id' where type = 'attendance_unchecked')에 맞춘다.
 */
const CREATE_ATTENDANCE_UNCHECKED_SQL = `
insert into public.notifications (user_id, type, payload)
select s.trainer_id, $1::text, jsonb_build_object('session_id', s.id::text)
  from public.lesson_sessions s
  join public.users u on u.id = s.trainer_id and u.status = 'active'
 where s.status = 'scheduled'
   and s.ends_at + interval '1 hour' <= now()
   and now() < s.ends_at + interval '25 hours'
   and exists (
     select 1
       from public.session_attendees a
       join public.tickets t on t.id = a.ticket_id
      where a.session_id = s.id
        and a.attendance = 'none'
        and t.status <> 'ended'
   )
 order by s.ends_at, s.id
on conflict ((payload ->> 'session_id')) where type = 'attendance_unchecked' do nothing`;

/** 비밀값이 있으면 그 값, 없거나 비었으면 null */
function cronSecret(env: ScheduledPushesEnv): string | null {
  const value = env.CRON_SECRET;
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** 출결 미체크 알림을 만들고 보내지 않은 최근 10분 알림을 보낸다 (이슈 #149) */
export async function scheduledPushes(
  deps: ScheduledPushesDeps,
  input: { authorization: string | null },
): Promise<ScheduledPushesResult> {
  const secret = cronSecret(deps.env);
  if (secret === null) return { ok: false, error: "not_configured" };

  const header = typeof input.authorization === "string" ? input.authorization : "";
  if (!constantTimeEqual(header, `Bearer ${secret}`)) return { ok: false, error: "unauthorized" };

  await deps.db.transaction(async (tx) => {
    await tx.query(CREATE_ATTENDANCE_UNCHECKED_SQL, [ATTENDANCE_UNCHECKED]);
  });

  const accessToken = deps.env.EXPO_ACCESS_TOKEN;
  await dispatchPendingPushes(
    deps.db,
    typeof accessToken === "string" ? { EXPO_ACCESS_TOKEN: accessToken } : {},
    deps.fetch,
  );
  return { ok: true };
}
