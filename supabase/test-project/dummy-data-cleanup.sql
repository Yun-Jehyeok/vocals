-- 테스트 프로젝트 전용 더미 데이터 지우기 (이슈 #63 D8). 운영 금지.
-- supabase/test-project/dummy-data.sql이 넣은 행만 지운다: id가 00000000-0000-4063-a…로 시작하는 행과,
-- 그 더미 트레이너와 수강 관계가 있던 학생(PM)의 users 행. PM의 auth 사용자·카카오 로그인은 지우지 않는다.
-- 지우면 PM 계정은 로그인 뒤 "가입 이어서 하기"로 돌아간다. 지역(regions) 행은 남긴다(다른 데이터가 쓸 수 있다).
-- 전체가 DO 블록 하나라서 중간에 실패하면 아무것도 지워지지 않는다. 다시 실행해도 오류 없이 끝난다.

do $cleanup63$
declare
  prefix constant text := '00000000-0000-4063-a%';
  students uuid[];
  rooms uuid[];
begin
  -- 더미 트레이너와 수강 관계가 있던 더미 밖 학생(PM)
  select coalesce(array_agg(distinct e.student_id), '{}') into students
  from public.enrollments e
  where e.id::text like prefix and e.student_id::text not like prefix;

  -- 채팅(#84): 수강권 트리거가 만든 더미 트레이너의 단체 채팅방(id가 더미가 아니다)과, 앱에서 더미 사용자·PM이 연 1:1 대화.
  -- 그 방의 메시지·참여 행을 먼저 지운다(PM users 행을 지우려면 PM의 참여 행·메시지가 없어야 한다).
  select coalesce(array_agg(r.id), '{}') into rooms
  from public.chat_rooms r
  where r.trainer_id::text like prefix
    or exists (
      select 1
      from public.chat_members m
      where m.room_id = r.id
        and (m.user_id::text like prefix or m.user_id = any (students))
    );
  delete from public.messages where room_id = any (rooms);
  delete from public.chat_members where room_id = any (rooms);
  delete from public.chat_rooms where id = any (rooms);

  -- 더미 제출·숙제를 가리키는 알림과 PM의 알림도 지운다: 피드백 insert 뒤 트리거(#83)·숙제 대상 insert 뒤 트리거(#85)가
  -- 만든 알림은 id가 더미가 아니다. PM users 행을 지우므로 PM이 받은 알림도 모두 지운다.
  -- 푸시 처리 표시(notification_pushes, #85)는 알림보다 먼저 지운다(알림을 지우면 함께 지워지지만 순서를 적어 둔다).
  delete from public.notification_pushes p
  using public.notifications n
  where n.id = p.notification_id
    and (n.id::text like prefix
      or n.payload ->> 'submission_id' like prefix
      or n.payload ->> 'homework_id' like prefix
      or n.user_id::text like prefix
      or n.user_id = any (students));
  delete from public.notifications
  where id::text like prefix
    or payload ->> 'submission_id' like prefix
    or payload ->> 'homework_id' like prefix
    or user_id::text like prefix
    or user_id = any (students);
  -- 앱에서 등록한 기기 토큰(#85): 더미 사용자·PM의 줄
  delete from public.push_tokens where user_id::text like prefix or user_id = any (students);
  delete from public.feedback_comments where id::text like prefix;
  delete from public.submissions where id::text like prefix;
  delete from public.homework_videos where id::text like prefix;
  delete from public.homework_targets where id::text like prefix;
  delete from public.homeworks where id::text like prefix;
  -- 답글은 후기를 지우면 함께 지워진다(FK on delete cascade)
  delete from public.reviews where id::text like prefix;
  delete from public.trainer_profile_videos where id::text like prefix;
  delete from public.videos where id::text like prefix;
  -- 차감된 참여 행이 있는 회차는 지울 수 없으므로 참여 행을 먼저 지운다
  delete from public.session_attendees where id::text like prefix;
  delete from public.lesson_sessions where id::text like prefix;
  delete from public.tickets where id::text like prefix;
  delete from public.enrollments where id::text like prefix;
  delete from public.lesson_products where id::text like prefix;
  -- 장르는 트레이너 프로필을 지우면 함께 지워진다(FK on delete cascade)
  delete from public.trainer_profiles where user_id::text like prefix;
  delete from public.users where id::text like prefix or id = any (students);
  delete from auth.users where id::text like prefix;
end
$cleanup63$;
