-- 테스트 프로젝트 전용 "트레이너 모드" 더미 데이터 (이슈 #71). 운영 금지.
-- 테스트 프로젝트 vocals-test(ref lzymeasuarakudsbsvpt)에만 PM이 적용한다. 운영 프로젝트·로컬 seed에는 쓰지 않는다.
-- 적용·지우기·학생 모드(#63)와 바꾸는 순서는 supabase/README.md "테스트 프로젝트 더미 데이터". 마이그레이션이 모두 올라간 뒤 적용한다.
--
-- PM 카카오 계정은 한 번에 한 역할이다(AUTH-02, 팀장 결정 2026-12-08).
--   PM에게 이미 학생 users 행(#63 학생 모드)이 있으면 아무것도 넣지 않고 멈춘다 → 먼저 dummy-data-cleanup.sql.
--   pending·rejected 트레이너 모드(#79)일 때도 멈춘다 → 먼저 trainer-pending-mode-cleanup.sql·trainer-rejected-mode-cleanup.sql.
-- 넣는 것
--   - PM을 트레이너(users role trainer, 고정 더미 이름의 approved·listed = false 프로필)로 만든다
--   - 가짜 학생 7명(로그인 불가): 1:1 active 1명, 그룹 반 3명(1명은 다음 그룹 회차 사전 취소), waiting_schedule 1명,
--     남은 횟수 2회·1회인 1:1 수강권 학생 각 1명(#73: T-13으로 기록해 1회 남음 알림·횟수 소진을 본다).
--     가짜 학생에게는 명백한 가짜 본인인증 값(이름 '테스트학생n', 전화 010-0000-000n)을 넣는다(팀장 결정 8)
--   - 회차: 지난 체크됨·지난 미체크·오늘 끝난 미체크·오늘 남은·다가오는·취소. 시각은 적용한 때(now()) 기준
--   - 1:1 active 학생1의 고정 일정 요일·시각 1줄(#107, T-08 [일정 수정])
--   - 차감된 참여 행의 회차 금액(session_amount)은 packages/shared sessionAmount로 계산한 값이다(#73, STL-02).
--     수강권마다 차감 행 수 = total_sessions − remaining_sessions
--   - 숙제: 그룹 숙제 1개(한 명 제출·피드백 없음 = 새 숙제 제출, 두 명 미제출), 1:1 숙제 1개(미제출)
-- 지키는 것
--   - PM id는 파일에 없다. auth.identities에서 카카오 사용자가 정확히 1명일 때만 그 사람으로 하고, 아니면 멈춘다
--     (README의 set local 한 줄로 파일 밖에서 넣을 수 있다, #63과 같은 줄).
--   - PM의 카카오 프로필 값·실명·전화번호를 읽지 않고, PM의 개인정보 행·사업자 정보 행은 만들지 않는다.
--   - 전체가 DO 블록 하나라 중간에 실패하면 아무것도 남지 않는다. 고정 id라 다시 적용해도 행이 늘지 않고 시각만 다시 맞춘다.
--   - 더미 행 id는 모두 00000000-0000-4071-b…로 시작한다(#63 더미와 겹치지 않는다). 결제·수수료율은 넣지 않는다.

-- 더미 행 id: 00000000-0000-4071-b<표 번호 3자리>-<번호 12자리>
create or replace function pg_temp.dummy71_id(kind integer, n integer)
returns uuid
language sql
immutable
as $$
  select ('00000000-0000-4071-b' || lpad(kind::text, 3, '0') || '-' || lpad(n::text, 12, '0'))::uuid
$$;

do $trainer71$
declare
  pm uuid;
  kakao_count integer;
  pm_role text;
  -- 오늘 0시(Asia/Seoul)
  today timestamptz := date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul';
  this_hour timestamptz := date_trunc('hour', now());
  -- 가짜 학생(표 1): 1 = 1:1 active, 2·3·4 = 그룹 반, 5 = waiting_schedule, 6 = 1:1 2회 남음, 7 = 1:1 1회 남음(#73)
  s1 uuid := pg_temp.dummy71_id(1, 1);
  s2 uuid := pg_temp.dummy71_id(1, 2);
  s3 uuid := pg_temp.dummy71_id(1, 3);
  s4 uuid := pg_temp.dummy71_id(1, 4);
  s5 uuid := pg_temp.dummy71_id(1, 5);
  s6 uuid := pg_temp.dummy71_id(1, 6);
  s7 uuid := pg_temp.dummy71_id(1, 7);
  -- 상품(표 2), 반(표 3), 수강 관계(표 4), 수강권(표 5), 고정 일정(표 6), 회차(표 7)
  p_private uuid := pg_temp.dummy71_id(2, 1);
  p_group uuid := pg_temp.dummy71_id(2, 2);
  p_four uuid := pg_temp.dummy71_id(2, 3);
  p_three uuid := pg_temp.dummy71_id(2, 4);
  gc uuid := pg_temp.dummy71_id(3, 1);
  tk1 uuid := pg_temp.dummy71_id(5, 1);
  tk2 uuid := pg_temp.dummy71_id(5, 2);
  tk3 uuid := pg_temp.dummy71_id(5, 3);
  tk4 uuid := pg_temp.dummy71_id(5, 4);
  tk5 uuid := pg_temp.dummy71_id(5, 5);
  tk6 uuid := pg_temp.dummy71_id(5, 6);
  tk7 uuid := pg_temp.dummy71_id(5, 7);
  fs_private uuid := pg_temp.dummy71_id(6, 1);
  fs_group uuid := pg_temp.dummy71_id(6, 2);
  fs_four uuid := pg_temp.dummy71_id(6, 3);
  fs_three uuid := pg_temp.dummy71_id(6, 4);
begin
  -- -------------------------------------------------------------------------
  -- PM 찾기(#63과 같은 방법, D3). 오류 메시지에는 개수만 쓴다
  -- -------------------------------------------------------------------------
  pm := nullif(current_setting('vocals.dummy_pm_user_id', true), '')::uuid;
  if pm is null then
    select count(distinct i.user_id) into kakao_count from auth.identities i where i.provider = 'kakao';
    if kakao_count <> 1 then
      raise exception '트레이너 모드를 넣지 않았다: 카카오 로그인 사용자가 정확히 1명이어야 한다(지금 %명). 2명 이상이면 README대로 PM id를 파일 밖에서 넣는다', kakao_count;
    end if;
    select i.user_id into pm from auth.identities i where i.provider = 'kakao' limit 1;
  elsif not exists (select 1 from auth.users u where u.id = pm) then
    raise exception '트레이너 모드를 넣지 않았다: 파일 밖에서 넣은 PM id의 auth 사용자가 없다';
  end if;

  -- 한 번에 한 역할(D2): 학생 모드(#63)·다른 역할의 users 행이 있으면 멈춘다
  select u.role::text into pm_role from public.users u where u.id = pm;
  if pm_role is not null and pm_role <> 'trainer' then
    raise exception '트레이너 모드를 넣지 않았다: PM 계정이 지금 학생 모드다. 먼저 supabase/test-project/dummy-data-cleanup.sql을 적용한 뒤 다시 적용한다';
  end if;
  -- #79 D3: pending·rejected 트레이너 모드도 다른 모드다. 이 모드의 프로필(dummy71-trainer)일 때만 다시 적용한다
  if pm_role = 'trainer' and not exists (
    select 1 from public.trainer_profiles tp where tp.user_id = pm and tp.link_slug = 'dummy71-trainer'
  ) then
    raise exception '트레이너 모드를 넣지 않았다: PM 계정이 지금 다른 트레이너 모드(pending·rejected)다. 먼저 그 모드의 cleanup 파일을 적용한 뒤 다시 적용한다';
  end if;

  -- -------------------------------------------------------------------------
  -- 사용자: PM 트레이너(고정 더미 이름), 가짜 학생(로그인 불가, 명백한 가짜 본인인증 값)
  -- -------------------------------------------------------------------------
  insert into public.users (id, role, nickname)
  values (pm, 'trainer', '테스트트레이너')
  on conflict (id) do nothing;

  insert into public.trainer_profiles (
    user_id, display_name, bio, career, lesson_place, region_id, link_slug,
    approval_status, is_pilot, listed, approved_at
  )
  values (pm, '테스트 트레이너', '트레이너 모드 더미 프로필이에요.', '더미 경력', '더미 연습실', null,
          'dummy71-trainer', 'approved', false, false, now() - interval '30 days')
  on conflict (user_id) do nothing;

  insert into auth.users (id, email)
  select pg_temp.dummy71_id(1, n), format('dummy71-student-%s@example.test', n)
  from generate_series(1, 7) as n
  on conflict (id) do nothing;

  insert into public.users (id, role, nickname)
  select pg_temp.dummy71_id(1, n), 'student', '테스트학생' || n
  from generate_series(1, 7) as n
  on conflict (id) do nothing;

  insert into public.user_private_profiles (user_id, legal_name, birth_date, phone)
  select pg_temp.dummy71_id(1, n), '테스트학생' || n, make_date(2000, 1, n), '010-0000-000' || n
  from generate_series(1, 7) as n
  on conflict (user_id) do nothing;

  -- -------------------------------------------------------------------------
  -- 상품·반·수강 관계·수강권 (금액은 더미 값, 결제·수수료율 없음)
  -- -------------------------------------------------------------------------
  insert into public.lesson_products
    (id, trainer_id, lesson_type, ticket_type, session_count, price, duration_min, active)
  values
    (p_private, pm, 'private', 'regular', 8, 400000, 50, true),
    (p_group, pm, 'group', 'regular', 8, 240000, 60, true),
    (p_four, pm, 'private', 'regular', 4, 200000, 50, true),
    (p_three, pm, 'private', 'regular', 3, 100000, 50, true)
  on conflict (id) do nothing;

  insert into public.group_classes (id, trainer_id, name, capacity, duration_min)
  values (gc, pm, '더미 저녁반', 6, 60)
  on conflict (id) do nothing;

  insert into public.enrollments (id, student_id, trainer_id, source, pilot_free, created_at)
  select pg_temp.dummy71_id(4, n), pg_temp.dummy71_id(1, n), pm, 'trainer_link', false,
         now() - interval '20 days'
  from generate_series(1, 7) as n
  on conflict (id) do nothing;

  insert into public.tickets
    (id, enrollment_id, product_id, payment_id, lesson_type, ticket_type, total_sessions,
     remaining_sessions, price_paid, fee_rate, valid_until, group_class_id, status, end_reason, created_at)
  values
    (tk1, pg_temp.dummy71_id(4, 1), p_private, null, 'private', 'regular', 8, 7, 400000, null,
     (now() + interval '345 days')::date, null, 'active', null, now() - interval '20 days'),
    (tk2, pg_temp.dummy71_id(4, 2), p_group, null, 'group', 'regular', 8, 7, 240000, null,
     (now() + interval '345 days')::date, gc, 'active', null, now() - interval '20 days'),
    (tk3, pg_temp.dummy71_id(4, 3), p_group, null, 'group', 'regular', 8, 7, 240000, null,
     (now() + interval '345 days')::date, gc, 'active', null, now() - interval '20 days'),
    (tk4, pg_temp.dummy71_id(4, 4), p_group, null, 'group', 'regular', 8, 7, 240000, null,
     (now() + interval '345 days')::date, gc, 'active', null, now() - interval '20 days'),
    (tk5, pg_temp.dummy71_id(4, 5), p_private, null, 'private', 'regular', 8, 8, 400000, null,
     (now() + interval '360 days')::date, null, 'waiting_schedule', null, now() - interval '5 days'),
    -- #73: 2회 남음(4회 중 2회 차감), 1회 남음(3회 중 2회 차감)
    (tk6, pg_temp.dummy71_id(4, 6), p_four, null, 'private', 'regular', 4, 2, 200000, null,
     (now() + interval '345 days')::date, null, 'active', null, now() - interval '20 days'),
    (tk7, pg_temp.dummy71_id(4, 7), p_three, null, 'private', 'regular', 3, 1, 100000, null,
     (now() + interval '345 days')::date, null, 'active', null, now() - interval '20 days')
  on conflict (id) do nothing;

  insert into public.fixed_schedules (id, ticket_id, group_class_id, effective_from, effective_to)
  values
    (fs_private, tk1, null, (today - interval '14 days')::date, null),
    (fs_group, null, gc, (today - interval '14 days')::date, null),
    (fs_four, tk6, null, (today - interval '14 days')::date, null),
    (fs_three, tk7, null, (today - interval '14 days')::date, null)
  on conflict (id) do nothing;

  -- 학생1 1:1 고정 일정의 요일·시각(#107). 있으면 T-08 버튼이 [일정 수정]이 되고 T-09가 지금 일정을 채워 연다(SCH-04).
  -- 요일은 다가오는 회차(오늘+2일, 오후 7시)의 요일(Asia/Seoul, 0 = 일요일). 그날이 수요일이면 목요일로 둔다
  -- (Maestro trainer-writes/05-schedule-change.yaml이 수요일로 바꾸므로 같은 값이면 [수정 저장]이 눌리지 않는다).
  -- 다시 적용하면 요일을 다시 맞춘다.
  insert into public.fixed_schedule_slots (id, fixed_schedule_id, weekday, start_time)
  values (
    pg_temp.dummy71_id(13, 1), fs_private,
    case extract(dow from (today + interval '2 days') at time zone 'Asia/Seoul')::integer
      when 3 then 4
      else extract(dow from (today + interval '2 days') at time zone 'Asia/Seoul')::integer
    end,
    '19:00'
  )
  on conflict (id) do update set weekday = excluded.weekday, start_time = excluded.start_time;

  -- -------------------------------------------------------------------------
  -- 회차(SCH-09, ATT-03). 오늘 끝난 회차는 이번 정시 2시간 전, 오늘 남은 회차는 2시간 뒤에 둔다
  -- (밤 늦게·새벽에 적용하면 날짜가 넘어갈 수 있다)
  -- -------------------------------------------------------------------------
  insert into public.lesson_sessions
    (id, trainer_id, group_class_id, fixed_schedule_id, kind, mode, starts_at, ends_at, status)
  values
    -- 1:1(학생1)
    (pg_temp.dummy71_id(7, 1), pm, null, fs_private, 'regular', 'offline',
     today - interval '7 days' + interval '19 hours', today - interval '7 days' + interval '19 hours 50 minutes', 'scheduled'),
    (pg_temp.dummy71_id(7, 2), pm, null, fs_private, 'regular', 'offline',
     today - interval '3 days' + interval '19 hours', today - interval '3 days' + interval '19 hours 50 minutes', 'scheduled'),
    (pg_temp.dummy71_id(7, 3), pm, null, fs_private, 'regular', 'offline',
     this_hour - interval '2 hours', this_hour - interval '1 hour 10 minutes', 'scheduled'),
    (pg_temp.dummy71_id(7, 4), pm, null, fs_private, 'regular', 'offline',
     today + interval '2 days' + interval '19 hours', today + interval '2 days' + interval '19 hours 50 minutes', 'scheduled'),
    (pg_temp.dummy71_id(7, 5), pm, null, fs_private, 'regular', 'offline',
     today + interval '4 days' + interval '19 hours', today + interval '4 days' + interval '19 hours 50 minutes', 'canceled'),
    -- 그룹(학생 2·3·4)
    (pg_temp.dummy71_id(7, 11), pm, gc, fs_group, 'regular', 'offline',
     today - interval '5 days' + interval '20 hours', today - interval '5 days' + interval '21 hours', 'scheduled'),
    (pg_temp.dummy71_id(7, 12), pm, gc, fs_group, 'regular', 'offline',
     this_hour + interval '2 hours', this_hour + interval '3 hours', 'scheduled'),
    (pg_temp.dummy71_id(7, 13), pm, gc, fs_group, 'regular', 'offline',
     today + interval '7 days' + interval '20 hours', today + interval '7 days' + interval '21 hours', 'scheduled'),
    -- #73 1:1(학생6, 2회 남음): 지난 체크됨 2개, 지난 미체크(지금 기록 가능), 다가오는
    (pg_temp.dummy71_id(7, 21), pm, null, fs_four, 'regular', 'offline',
     today - interval '10 days' + interval '18 hours', today - interval '10 days' + interval '18 hours 50 minutes', 'scheduled'),
    (pg_temp.dummy71_id(7, 22), pm, null, fs_four, 'regular', 'offline',
     today - interval '6 days' + interval '18 hours', today - interval '6 days' + interval '18 hours 50 minutes', 'scheduled'),
    (pg_temp.dummy71_id(7, 23), pm, null, fs_four, 'regular', 'offline',
     today - interval '2 days' + interval '18 hours', today - interval '2 days' + interval '18 hours 50 minutes', 'scheduled'),
    (pg_temp.dummy71_id(7, 24), pm, null, fs_four, 'regular', 'offline',
     today + interval '5 days' + interval '18 hours', today + interval '5 days' + interval '18 hours 50 minutes', 'scheduled'),
    -- #73 1:1(학생7, 1회 남음): 지난 체크됨 2개, 지난 미체크(지금 기록 가능, 기록하면 횟수 소진)
    (pg_temp.dummy71_id(7, 31), pm, null, fs_three, 'regular', 'offline',
     today - interval '9 days' + interval '17 hours', today - interval '9 days' + interval '17 hours 50 minutes', 'scheduled'),
    (pg_temp.dummy71_id(7, 32), pm, null, fs_three, 'regular', 'offline',
     today - interval '4 days' + interval '17 hours', today - interval '4 days' + interval '17 hours 50 minutes', 'scheduled'),
    (pg_temp.dummy71_id(7, 33), pm, null, fs_three, 'regular', 'offline',
     today - interval '1 day' + interval '17 hours', today - interval '1 day' + interval '17 hours 50 minutes', 'scheduled')
  on conflict (id) do update
    set starts_at = excluded.starts_at, ends_at = excluded.ends_at, status = excluded.status;

  -- 출결: 차감 행의 회차 금액(session_amount)은 packages/shared sessionAmount(price_paid, total_sessions, n번째 차감)의 값이다(#73, STL-02)
  --   학생1 400,000원 8회 → 50,000 / 그룹 240,000원 8회 → 30,000 / 학생6 200,000원 4회 → 50,000 / 학생7 100,000원 3회 → 33,333(마지막 33,334는 기록할 때)
  insert into public.session_attendees
    (id, session_id, ticket_id, student_id, attendance, canceled_by, deducted, session_amount, checked_at)
  values
    -- 1:1: 지난 체크됨, 지난 미체크, 오늘 끝난 미체크, 다가오는, 취소(트레이너가 취소)
    (pg_temp.dummy71_id(8, 1), pg_temp.dummy71_id(7, 1), tk1, s1, 'present', null, true, 50000, null),
    (pg_temp.dummy71_id(8, 2), pg_temp.dummy71_id(7, 2), tk1, s1, 'none', null, false, null, null),
    (pg_temp.dummy71_id(8, 3), pg_temp.dummy71_id(7, 3), tk1, s1, 'none', null, false, null, null),
    (pg_temp.dummy71_id(8, 4), pg_temp.dummy71_id(7, 4), tk1, s1, 'none', null, false, null, null),
    (pg_temp.dummy71_id(8, 5), pg_temp.dummy71_id(7, 5), tk1, s1, 'pre_canceled', 'trainer', false, null, null),
    -- 그룹 지난 회차: 모두 출석(체크됨, 숙제 회차)
    (pg_temp.dummy71_id(8, 11), pg_temp.dummy71_id(7, 11), tk2, s2, 'present', null, true, 30000, null),
    (pg_temp.dummy71_id(8, 12), pg_temp.dummy71_id(7, 11), tk3, s3, 'present', null, true, 30000, null),
    (pg_temp.dummy71_id(8, 13), pg_temp.dummy71_id(7, 11), tk4, s4, 'present', null, true, 30000, null),
    -- 그룹 다음 회차(오늘 남은): 학생4가 사전 취소
    (pg_temp.dummy71_id(8, 21), pg_temp.dummy71_id(7, 12), tk2, s2, 'none', null, false, null, null),
    (pg_temp.dummy71_id(8, 22), pg_temp.dummy71_id(7, 12), tk3, s3, 'none', null, false, null, null),
    (pg_temp.dummy71_id(8, 23), pg_temp.dummy71_id(7, 12), tk4, s4, 'pre_canceled', 'student', false, null, null),
    -- 그룹 다다음 회차
    (pg_temp.dummy71_id(8, 31), pg_temp.dummy71_id(7, 13), tk2, s2, 'none', null, false, null, null),
    (pg_temp.dummy71_id(8, 32), pg_temp.dummy71_id(7, 13), tk3, s3, 'none', null, false, null, null),
    (pg_temp.dummy71_id(8, 33), pg_temp.dummy71_id(7, 13), tk4, s4, 'none', null, false, null, null),
    -- #73 학생6(2회 남음): 출석·결석(차감), 지난 미체크, 다가오는
    (pg_temp.dummy71_id(8, 41), pg_temp.dummy71_id(7, 21), tk6, s6, 'present', null, true, 50000, null),
    (pg_temp.dummy71_id(8, 42), pg_temp.dummy71_id(7, 22), tk6, s6, 'absent', null, true, 50000, null),
    (pg_temp.dummy71_id(8, 43), pg_temp.dummy71_id(7, 23), tk6, s6, 'none', null, false, null, null),
    (pg_temp.dummy71_id(8, 44), pg_temp.dummy71_id(7, 24), tk6, s6, 'none', null, false, null, null),
    -- #73 학생7(1회 남음): 출석 2번(차감), 지난 미체크
    (pg_temp.dummy71_id(8, 51), pg_temp.dummy71_id(7, 31), tk7, s7, 'present', null, true, 33333, null),
    (pg_temp.dummy71_id(8, 52), pg_temp.dummy71_id(7, 32), tk7, s7, 'present', null, true, 33333, null),
    (pg_temp.dummy71_id(8, 53), pg_temp.dummy71_id(7, 33), tk7, s7, 'none', null, false, null, null)
  on conflict (id) do update
    -- #71 때 금액 없이 들어간 차감 행에 금액만 채운다. 앱에서 기록한 행은 건드리지 않는다
    set session_amount = excluded.session_amount
    where session_attendees.deducted and excluded.deducted and session_attendees.session_amount is null;

  -- -------------------------------------------------------------------------
  -- 숙제(HW-11): 그룹 숙제(학생2 제출·피드백 없음, 학생3·4 미제출), 1:1 숙제(학생1 미제출)
  -- 제목은 설명의 첫 줄(2026-11-30 결정 4). 마감은 그 대상의 다음 회차 시작(팀장 결정 5)
  -- -------------------------------------------------------------------------
  insert into public.homeworks (id, session_id, trainer_id, description, due_at)
  values
    (pg_temp.dummy71_id(9, 1), pg_temp.dummy71_id(7, 11), pm,
     E'화음 파트 연습\n지난 시간에 맞춘 화음 파트를 하루 10분씩 연습하고 1분만 찍어 올려 주세요.',
     this_hour + interval '2 hours'),
    (pg_temp.dummy71_id(9, 2), pg_temp.dummy71_id(7, 1), pm,
     E'호흡 — 4초 들숨, 8초 날숨\n하루 10분씩 연습해 주세요.',
     today - interval '3 days' + interval '19 hours')
  on conflict (id) do update set due_at = excluded.due_at;

  insert into public.homework_targets (id, homework_id, student_id)
  values
    (pg_temp.dummy71_id(10, 1), pg_temp.dummy71_id(9, 1), s2),
    (pg_temp.dummy71_id(10, 2), pg_temp.dummy71_id(9, 1), s3),
    (pg_temp.dummy71_id(10, 3), pg_temp.dummy71_id(9, 1), s4),
    (pg_temp.dummy71_id(10, 4), pg_temp.dummy71_id(9, 2), s1)
  on conflict (id) do nothing;

  -- 더미 연습 영상(재생 키는 가짜 값이라 재생되지 않는다)
  insert into public.videos (id, owner_id, purpose, storage_key, duration_sec, upload_status, hidden_in_library, ticket_id)
  values (pg_temp.dummy71_id(11, 1), s2, 'practice', 'dummy71-practice-1', 64, 'ready', false, tk2)
  on conflict (id) do nothing;

  insert into public.submissions (id, homework_id, student_id, video_id, question, submitted_at)
  values (pg_temp.dummy71_id(12, 1), pg_temp.dummy71_id(9, 1), s2, pg_temp.dummy71_id(11, 1),
          '더미 질문: 높은 음에서 흔들려요', now() - interval '3 hours')
  on conflict (id) do update set submitted_at = excluded.submitted_at;
end
$trainer71$;
