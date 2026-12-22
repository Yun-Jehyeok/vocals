-- 회차 시간 변경을 서버 함수(manage-session)로 옮긴다 (이슈 #178, 팀장 결정 T1 A(추천안), docs/erd.md 4장 "쓰기 경로",
-- SCH-03, SCH-06, SCH-08, ADM-02, AUTH-07)
--
-- 왜
--   - #32에서 클라이언트가 직접 쓰는 것은 트레이너의 회차 시간(starts_at·ends_at) 변경뿐이었다(정책 lesson_sessions_update_trainer).
--   - #178부터 시간 변경·회차 취소·보강 만들기는 서버 함수 manage-session이 한 트랜잭션으로 쓰고 학생 알림(schedule_changed)을
--     만든다. 클라이언트가 직접 시간을 바꾸면 알림·유효기간 검사가 빠지므로 직접 수정 경로를 없앤다.
--
-- 바뀌는 것
--   - 정책 lesson_sessions_update_trainer를 지운다. lesson_sessions에 authenticated용 UPDATE 정책이 없다.
--   - authenticated의 컬럼 권한 update (starts_at, ends_at)을 회수한다. 정책 없이 권한만 남기지 않는다
--     (권한이 없으면 대상과 관계없이 42501이라 남의 회차가 있는지 드러나지 않는다, #38).
--   - 읽기(lesson_sessions_select)와 서버(service_role) 권한은 그대로다. 기존 마이그레이션은 고치지 않는다.

drop policy if exists lesson_sessions_update_trainer on public.lesson_sessions;

revoke update (starts_at, ends_at) on public.lesson_sessions from authenticated;
