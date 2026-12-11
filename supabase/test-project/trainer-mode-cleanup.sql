-- 테스트 프로젝트 전용 "트레이너 모드" 더미 데이터 지우기 (이슈 #71). 운영 금지.
-- supabase/test-project/trainer-mode.sql이 넣은 행만 지운다: id가 00000000-0000-4071-b…로 시작하는 행과,
-- 고정 더미 링크(dummy71-trainer)의 트레이너 프로필과 그 사용자(PM)의 users 행. PM의 auth 사용자·카카오 로그인은 지우지 않는다.
-- 지우면 PM 계정은 로그인 뒤 "가입 이어서 하기"로 돌아간다. 그 뒤 학생 모드(dummy-data.sql)나 트레이너 모드를 다시 적용할 수 있다.
-- PM이 앱에서 트레이너로 만든 행(숙제 등)이 있으면 FK 오류로 멈출 수 있다. 그때는 오류 메시지를 팀장에게 보낸다.
-- 전체가 DO 블록 하나라서 중간에 실패하면 아무것도 지워지지 않는다. 다시 실행해도 오류 없이 끝난다.

do $cleanup71$
declare
  prefix constant text := '00000000-0000-4071-b%';
  trainers uuid[];
  rooms uuid[];
begin
  select coalesce(array_agg(tp.user_id), '{}') into trainers
  from public.trainer_profiles tp
  where tp.link_slug = 'dummy71-trainer';

  -- 채팅(#84): 수강권 트리거가 만든 단체 채팅방(id가 더미가 아니다)과, 앱에서 더미 사용자·PM이 연 1:1 대화.
  -- 그 방의 메시지·참여 행을 먼저 지운다(PM users 행을 지우려면 PM의 참여 행·메시지가 없어야 한다).
  select coalesce(array_agg(r.id), '{}') into rooms
  from public.chat_rooms r
  where r.trainer_id::text like prefix
    or r.trainer_id = any (trainers)
    or exists (
      select 1
      from public.chat_members m
      where m.room_id = r.id
        and (m.user_id::text like prefix or m.user_id = any (trainers))
    );
  delete from public.messages where room_id = any (rooms);
  delete from public.chat_members where room_id = any (rooms);
  delete from public.chat_rooms where id = any (rooms);

  -- 앱에서 출결을 기록하면 생기는 1회 남음 알림(#73), 숙제 대상 insert 뒤 트리거(#85)가 더미 학생에게 만든 숙제 알림,
  -- PM(트레이너)이 받은 알림. 푸시 처리 표시(notification_pushes, #85)를 먼저 지운다.
  delete from public.notification_pushes p
  using public.notifications n
  where n.id = p.notification_id
    and (n.user_id::text like prefix or n.user_id = any (trainers));
  delete from public.notifications where user_id::text like prefix or user_id = any (trainers);
  -- 앱에서 등록한 기기 토큰(#85): 더미 사용자·PM의 줄
  delete from public.push_tokens where user_id::text like prefix or user_id = any (trainers);
  delete from public.feedback_comments where submission_id::text like prefix;
  delete from public.submissions where id::text like prefix;
  delete from public.videos where id::text like prefix;
  delete from public.homework_videos where homework_id::text like prefix;
  delete from public.homework_targets where id::text like prefix;
  delete from public.homeworks where id::text like prefix;
  delete from public.session_attendees where id::text like prefix;
  delete from public.lesson_sessions where id::text like prefix;
  delete from public.fixed_schedules where id::text like prefix;
  delete from public.tickets where id::text like prefix;
  delete from public.group_classes where id::text like prefix;
  delete from public.enrollments where id::text like prefix;
  delete from public.lesson_products where id::text like prefix;
  delete from public.user_private_profiles where user_id::text like prefix;
  delete from public.trainer_profiles where user_id = any (trainers);
  delete from public.users where id::text like prefix or id = any (trainers);
  delete from auth.users where id::text like prefix;
end
$cleanup71$;
