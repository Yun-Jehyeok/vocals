-- 출결 미체크 알림 attendance_unchecked (이슈 #149, ATT-04, NOTI-02)
--
-- 근거: docs/erd.md 8장 `attendance_unchecked`·"예약 보내기", docs/tech-stack.md 3.6 "예약 작업",
--      docs/decisions.md 2026-12-21 "출결 미체크 알림 세부(#149)"
--
-- - notifications.type은 문자열이고 제약은 빈 값만 막는다(notifications_type_check). 값 목록은 packages/shared
--   NOTIFICATION_TYPES에 있어 이 마이그레이션은 type 제약을 바꾸지 않는다.
-- - 같은 회차의 attendance_unchecked가 두 줄 생기지 않게 부분 고유 인덱스를 둔다. 서버 함수 scheduled-pushes가
--   같은 회차로 다시 불리거나 동시에 두 번 불려도 한 줄만 남는다(insert … on conflict do nothing).
--   받는 사람이 달라도 같은 회차면 막는다(회차의 트레이너는 하나다). 다른 type은 막지 않는다.
-- - 예약 작업(pg_cron·pg_net·Vault)은 여기에 넣지 않는다. 테스트 프로젝트에서만 supabase/test-project/
--   scheduled-pushes-on.sql로 켠다(운영 DB에 자동으로 들어가지 않게, PGlite에도 없다).
-- - 테이블·컬럼·enum 추가 없음.

create unique index notifications_attendance_unchecked_session_key
  on public.notifications ((payload ->> 'session_id'))
  where type = 'attendance_unchecked';
