-- 테스트 프로젝트 전용 "트레이너 모드" 더미 데이터 지우기 (이슈 #71, #107). 운영 금지.
-- supabase/test-project/trainer-mode.sql이 넣은 행과, 그 뒤 PM이 앱에서 트레이너로 만든 행을 지운다.
--   지우는 사람: 고정 더미 링크(dummy71-trainer)의 트레이너(PM)와 가짜 학생(id가 00000000-0000-4071-b…로 시작).
--   그 사람들의 행을 모두 지운다(id가 더미가 아닌 행 포함, #107): 앱에서 기록한 출결(check-attendance), 등록한 숙제·대상·
--   예시 영상 연결(T-15), 단 코멘트(T-18), 바꾼 고정 일정과 다시 만든 회차·참여 행(set-fixed-schedule), 알림·푸시 표시·
--   기기 토큰, 채팅, 상품·반·수강 관계·수강권·결제·환불, 후기, 차단·신고.
-- PM의 auth 사용자·카카오 로그인은 지우지 않는다. 더미·PM과 상관없는 사용자의 행은 남긴다.
-- 지우면 PM 계정은 로그인 뒤 "가입 이어서 하기"로 돌아간다. 그 뒤 학생 모드(dummy-data.sql)나 트레이너 모드를 다시 적용할 수 있다.
-- 전체가 DO 블록 하나라서 중간에 실패하면 아무것도 지워지지 않는다. 다시 실행해도 오류 없이 끝난다.

do $cleanup71$
declare
  prefix constant text := '00000000-0000-4071-b%';
  -- 지울 사람(PM 트레이너 + 가짜 학생)과 그중 트레이너
  people uuid[];
  trainers uuid[];
  -- 지울 행 묶음
  rooms uuid[];
  enrolls uuid[];
  tix uuid[];
  classes uuid[];
  schedules uuid[];
  sessions uuid[];
  hws uuid[];
  subs uuid[];
  vids uuid[];
  products uuid[];
  pays uuid[];
begin
  select coalesce(array_agg(tp.user_id), '{}') into trainers
  from public.trainer_profiles tp
  where tp.link_slug = 'dummy71-trainer';

  select coalesce(array_agg(u.id), '{}') into people
  from public.users u
  where u.id = any (trainers) or u.id::text like prefix;

  -- 지울 사람 중 트레이너 프로필이 있는 사람(가짜 학생은 없다)
  select coalesce(array_agg(tp.user_id), '{}') into trainers
  from public.trainer_profiles tp
  where tp.user_id = any (people);

  -- -------------------------------------------------------------------------
  -- 지울 행 묶음 찾기
  -- -------------------------------------------------------------------------
  select coalesce(array_agg(e.id), '{}') into enrolls
  from public.enrollments e
  where e.trainer_id = any (trainers) or e.student_id = any (people) or e.id::text like prefix;

  select coalesce(array_agg(t.id), '{}') into tix
  from public.tickets t
  where t.enrollment_id = any (enrolls) or t.id::text like prefix;

  select coalesce(array_agg(g.id), '{}') into classes
  from public.group_classes g
  where g.trainer_id = any (trainers) or g.id::text like prefix;

  -- 앱에서 일정을 바꾸면(set-fixed-schedule) 새 고정 일정 행이 생긴다(id가 더미가 아니다)
  select coalesce(array_agg(f.id), '{}') into schedules
  from public.fixed_schedules f
  where f.ticket_id = any (tix) or f.group_class_id = any (classes) or f.id::text like prefix;

  -- 앱에서 다시 만든 회차(새 고정 일정의 회차)도 PM 트레이너의 회차다
  select coalesce(array_agg(s.id), '{}') into sessions
  from public.lesson_sessions s
  where s.trainer_id = any (trainers)
    or s.fixed_schedule_id = any (schedules)
    or s.group_class_id = any (classes)
    or s.id::text like prefix;

  -- 앱에서 등록한 숙제(T-15)
  select coalesce(array_agg(h.id), '{}') into hws
  from public.homeworks h
  where h.trainer_id = any (trainers) or h.session_id = any (sessions) or h.id::text like prefix;

  -- 예시 영상(PM 소유)·연습 영상(가짜 학생 소유, 수강권에 붙음)
  select coalesce(array_agg(v.id), '{}') into vids
  from public.videos v
  where v.owner_id = any (people) or v.ticket_id = any (tix) or v.id::text like prefix;

  select coalesce(array_agg(sb.id), '{}') into subs
  from public.submissions sb
  where sb.homework_id = any (hws)
    or sb.student_id = any (people)
    or sb.video_id = any (vids)
    or sb.id::text like prefix;

  select coalesce(array_agg(p.id), '{}') into products
  from public.lesson_products p
  where p.trainer_id = any (trainers) or p.id::text like prefix;

  select coalesce(array_agg(py.id), '{}') into pays
  from public.payments py
  where py.student_id = any (people) or py.product_id = any (products);

  -- -------------------------------------------------------------------------
  -- 채팅(#84): 수강권 트리거가 만든 단체 채팅방(id가 더미가 아니다)과, 앱에서 더미 사용자·PM이 연 1:1 대화.
  -- 그 방의 메시지·참여 행을 먼저 지운다(PM users 행을 지우려면 PM의 참여 행·메시지가 없어야 한다).
  -- 다른 트레이너의 단체 채팅방에서는 지울 사람의 참여 행·메시지만 지운다.
  -- -------------------------------------------------------------------------
  select coalesce(array_agg(r.id), '{}') into rooms
  from public.chat_rooms r
  where r.trainer_id = any (trainers)
    or (r.type = 'direct' and exists (
      select 1
      from public.chat_members m
      where m.room_id = r.id
        and m.user_id = any (people)
    ));
  delete from public.messages where room_id = any (rooms);
  delete from public.chat_members where room_id = any (rooms);
  delete from public.chat_rooms where id = any (rooms);
  delete from public.messages where sender_id = any (people);
  delete from public.chat_members where user_id = any (people);

  -- 앱에서 출결을 기록하면 생기는 1회 남음 알림(#73), 숙제 대상 insert 뒤 트리거(#85)가 더미 학생에게 만든 숙제 알림,
  -- 일정을 바꾸면 생기는 알림(#82), PM(트레이너)이 받은 알림. 푸시 처리 표시(notification_pushes, #85)를 먼저 지운다.
  delete from public.notification_pushes p
  using public.notifications n
  where n.id = p.notification_id
    and n.user_id = any (people);
  delete from public.notifications where user_id = any (people);
  -- 앱에서 등록한 기기 토큰(#85): 더미 사용자·PM의 줄
  delete from public.push_tokens where user_id = any (people);

  -- -------------------------------------------------------------------------
  -- 숙제·제출·피드백·영상
  -- -------------------------------------------------------------------------
  delete from public.feedback_comments where submission_id = any (subs) or author_id = any (people);
  delete from public.submissions where id = any (subs);
  delete from public.homework_videos where homework_id = any (hws) or video_id = any (vids);
  delete from public.trainer_profile_videos where trainer_id = any (trainers) or video_id = any (vids);
  delete from public.homework_targets
  where homework_id = any (hws) or student_id = any (people) or id::text like prefix;
  delete from public.homeworks where id = any (hws);
  delete from public.videos where id = any (vids);

  -- 후기(답글은 후기를 지우면 함께 지워진다, FK on delete cascade)
  delete from public.reviews
  where trainer_id = any (trainers) or student_id = any (people) or ticket_id = any (tix);

  -- -------------------------------------------------------------------------
  -- 회차·출결·고정 일정. 차감된 참여 행이 있는 회차는 지울 수 없으므로 참여 행을 먼저 지운다
  -- -------------------------------------------------------------------------
  delete from public.session_attendees
  where session_id = any (sessions) or ticket_id = any (tix) or student_id = any (people)
    or id::text like prefix;
  delete from public.lesson_sessions where id = any (sessions);
  -- 요일·시각(fixed_schedule_slots)은 고정 일정을 지우면 함께 지워진다(FK on delete cascade)
  delete from public.fixed_schedules where id = any (schedules);

  -- -------------------------------------------------------------------------
  -- 수강권·결제·환불·반·수강 관계·상품
  -- -------------------------------------------------------------------------
  delete from public.refunds where ticket_id = any (tix) or payment_id = any (pays);
  delete from public.refund_requests where ticket_id = any (tix);
  delete from public.tickets where id = any (tix);
  delete from public.payments where id = any (pays);
  delete from public.group_classes where id = any (classes);
  delete from public.enrollments where id = any (enrolls);
  delete from public.lesson_products where id = any (products);

  -- -------------------------------------------------------------------------
  -- 사람
  -- -------------------------------------------------------------------------
  delete from public.blocks where blocker_id = any (people) or blocked_id = any (people);
  delete from public.reports where reporter_id = any (people);
  delete from public.user_restrictions where user_id = any (people);
  delete from public.user_private_profiles where user_id = any (people);
  delete from public.user_account_records where user_id = any (people);
  -- 장르는 트레이너 프로필을 지우면 함께 지워진다(FK on delete cascade)
  delete from public.trainer_business_profiles where trainer_id = any (trainers);
  delete from public.trainer_profiles where user_id = any (trainers);
  delete from public.users where id = any (people);
  delete from auth.users where id::text like prefix;
end
$cleanup71$;
