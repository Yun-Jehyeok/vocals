-- 앱 가입 되돌리기 (이슈 #107). 테스트 프로젝트 vocals-test(ref lzymeasuarakudsbsvpt)에만 PM이 적용한다.
-- 운영 프로젝트·로컬 seed에는 적용하지 않는다. 적용 방법은 supabase/README.md "앱에서 가입한 뒤 되돌리기".
--
-- 모드 파일을 넣지 않고 앱에서 직접 가입한 PM 계정(C-04 → C-05 학생 가입, C-04 → T-01 트레이너 가입 신청)을
-- 가입 중(auth 사용자·카카오 로그인만 있고 users 행이 없음, 앱은 로그인 뒤 C-04)으로 되돌린다.
--   지우는 것: PM의 users 행과, PM이 가입 뒤 앱에서 만든 행 전부. 가입 서버 함수(complete-signup)가 만든
--   user_account_records·trainer_profiles·trainer_business_profiles, T-03에서 고친 장르, 알림·푸시 표시·기기 토큰, 채팅,
--   학생으로 합류한 수강 관계·수강권·고정 일정·그 1:1 회차·출결·숙제 대상·제출·영상·후기·결제·환불 요청, 차단·신고.
--   PM이 트레이너면 PM의 상품·반·수강 관계·회차·숙제와 그 학생들의 참여 행·제출도 지운다(학생 users 행은 남는다).
--   다른 트레이너의 단체 회차·단체 채팅방은 남기고 PM의 참여 행·메시지만 지운다.
-- 지우지 않는 것: PM의 auth 사용자·카카오 로그인, 다른 사용자의 users 행.
-- 모드 파일(dummy-data.sql, trainer-mode.sql, trainer-pending-mode.sql, trainer-rejected-mode.sql)이 들어간 상태면
-- 아무것도 지우지 않고 그 모드의 cleanup 파일 이름을 알려 주며 멈춘다(더미 행은 그 cleanup 파일이 지운다).
-- 지키는 것
--   - PM id는 파일에 없다. auth.identities에서 카카오 사용자가 정확히 1명일 때만 그 사람으로 하고, 아니면 멈춘다
--     (README의 set local 한 줄로 파일 밖에서 넣을 수 있다, 모드 파일과 같은 줄).
--   - 운영자(admin) 계정이면 멈춘다. PM의 카카오 프로필 값·실명·전화번호를 읽지 않는다. 오류 메시지에는 개수·파일 이름만 쓴다.
--   - 전체가 DO 블록 하나라서 중간에 실패하면 아무것도 지워지지 않는다. 다시 실행해도 오류 없이 끝난다(이미 가입 중이면 지울 것이 없다).

do $signup107$
declare
  pm uuid;
  kakao_count integer;
  pm_role text;
  pm_slug text;
  -- 지울 사람(PM)과 그중 트레이너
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
  -- -------------------------------------------------------------------------
  -- PM 찾기(모드 파일과 같은 방법)
  -- -------------------------------------------------------------------------
  pm := nullif(current_setting('vocals.dummy_pm_user_id', true), '')::uuid;
  if pm is null then
    select count(distinct i.user_id) into kakao_count from auth.identities i where i.provider = 'kakao';
    if kakao_count <> 1 then
      raise exception '앱 가입을 되돌리지 않았다: 카카오 로그인 사용자가 정확히 1명이어야 한다(지금 %명). 2명 이상이면 README대로 PM id를 파일 밖에서 넣는다', kakao_count;
    end if;
    select i.user_id into pm from auth.identities i where i.provider = 'kakao' limit 1;
  elsif not exists (select 1 from auth.users u where u.id = pm) then
    raise exception '앱 가입을 되돌리지 않았다: 파일 밖에서 넣은 PM id의 auth 사용자가 없다';
  end if;

  select u.role::text into pm_role from public.users u where u.id = pm;
  if pm_role is null then
    -- 이미 가입 중이다
    return;
  end if;
  if pm_role not in ('student', 'trainer') then
    raise exception '앱 가입을 되돌리지 않았다: 학생·트레이너 계정만 되돌린다';
  end if;

  -- 모드 파일이 들어간 상태면 그 모드의 cleanup 파일로 지운다
  select tp.link_slug into pm_slug from public.trainer_profiles tp where tp.user_id = pm;
  if pm_slug = 'dummy71-trainer' then
    raise exception '앱 가입을 되돌리지 않았다: PM 계정이 지금 트레이너 모드다. supabase/test-project/trainer-mode-cleanup.sql을 적용한다';
  elsif pm_slug = 'dummy79-pending' then
    raise exception '앱 가입을 되돌리지 않았다: PM 계정이 지금 pending 트레이너 모드다. supabase/test-project/trainer-pending-mode-cleanup.sql을 적용한다';
  elsif pm_slug = 'dummy79-rejected' then
    raise exception '앱 가입을 되돌리지 않았다: PM 계정이 지금 rejected 트레이너 모드다. supabase/test-project/trainer-rejected-mode-cleanup.sql을 적용한다';
  end if;
  if exists (
    select 1 from public.enrollments e
    where e.student_id = pm and e.trainer_id::text like '00000000-0000-4063-a%'
  ) then
    raise exception '앱 가입을 되돌리지 않았다: PM 계정이 지금 학생 모드다. supabase/test-project/dummy-data-cleanup.sql을 적용한다';
  end if;

  people := array[pm];
  select coalesce(array_agg(tp.user_id), '{}') into trainers
  from public.trainer_profiles tp
  where tp.user_id = any (people);

  -- -------------------------------------------------------------------------
  -- 지울 행 묶음 찾기
  -- -------------------------------------------------------------------------
  select coalesce(array_agg(e.id), '{}') into enrolls
  from public.enrollments e
  where e.trainer_id = any (trainers) or e.student_id = any (people);

  select coalesce(array_agg(t.id), '{}') into tix
  from public.tickets t
  where t.enrollment_id = any (enrolls);

  select coalesce(array_agg(g.id), '{}') into classes
  from public.group_classes g
  where g.trainer_id = any (trainers);

  -- PM 수강권(1:1)의 고정 일정과 PM 반의 고정 일정. 다른 트레이너의 반 일정은 남는다
  select coalesce(array_agg(f.id), '{}') into schedules
  from public.fixed_schedules f
  where f.ticket_id = any (tix) or f.group_class_id = any (classes);

  select coalesce(array_agg(s.id), '{}') into sessions
  from public.lesson_sessions s
  where s.trainer_id = any (trainers)
    or s.fixed_schedule_id = any (schedules)
    or s.group_class_id = any (classes);

  select coalesce(array_agg(h.id), '{}') into hws
  from public.homeworks h
  where h.trainer_id = any (trainers) or h.session_id = any (sessions);

  select coalesce(array_agg(v.id), '{}') into vids
  from public.videos v
  where v.owner_id = any (people) or v.ticket_id = any (tix);

  select coalesce(array_agg(sb.id), '{}') into subs
  from public.submissions sb
  where sb.homework_id = any (hws) or sb.student_id = any (people) or sb.video_id = any (vids);

  select coalesce(array_agg(p.id), '{}') into products
  from public.lesson_products p
  where p.trainer_id = any (trainers);

  select coalesce(array_agg(py.id), '{}') into pays
  from public.payments py
  where py.student_id = any (people) or py.product_id = any (products);

  -- -------------------------------------------------------------------------
  -- 채팅: PM 트레이너의 단체 채팅방과 PM이 참여한 1:1 대화는 방째 지운다.
  -- 다른 트레이너의 단체 채팅방에서는 PM의 참여 행·메시지만 지운다.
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

  -- PM이 받은 알림과 그 푸시 표시(#85), 앱에서 등록한 기기 토큰
  delete from public.notification_pushes p
  using public.notifications n
  where n.id = p.notification_id
    and n.user_id = any (people);
  delete from public.notifications where user_id = any (people);
  delete from public.push_tokens where user_id = any (people);

  -- -------------------------------------------------------------------------
  -- 숙제·제출·피드백·영상
  -- -------------------------------------------------------------------------
  delete from public.feedback_comments where submission_id = any (subs) or author_id = any (people);
  delete from public.submissions where id = any (subs);
  delete from public.homework_videos where homework_id = any (hws) or video_id = any (vids);
  delete from public.trainer_profile_videos where trainer_id = any (trainers) or video_id = any (vids);
  delete from public.homework_targets where homework_id = any (hws) or student_id = any (people);
  delete from public.homeworks where id = any (hws);
  delete from public.videos where id = any (vids);

  -- 후기(답글은 후기를 지우면 함께 지워진다, FK on delete cascade)
  delete from public.reviews
  where trainer_id = any (trainers) or student_id = any (people) or ticket_id = any (tix);

  -- -------------------------------------------------------------------------
  -- 회차·출결·고정 일정. 차감된 참여 행이 있는 회차는 지울 수 없으므로 참여 행을 먼저 지운다
  -- -------------------------------------------------------------------------
  delete from public.session_attendees
  where session_id = any (sessions) or ticket_id = any (tix) or student_id = any (people);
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
  -- PM(가입 서버 함수가 만든 행 포함). auth 사용자·카카오 로그인은 남는다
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
end
$signup107$;
