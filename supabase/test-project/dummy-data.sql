-- 테스트 프로젝트 전용 더미 데이터 (이슈 #63). 운영 금지.
-- 테스트 프로젝트 vocals-test(ref lzymeasuarakudsbsvpt)에만 PM이 적용한다. 운영 프로젝트·로컬 seed에는 쓰지 않는다.
-- 적용 방법·지우는 방법은 supabase/README.md "테스트 프로젝트 더미 데이터". 마이그레이션이 모두 올라간 뒤 적용한다.
--
-- 넣는 것
--   - 가짜 트레이너 8명(목록 6, listed = false 1, pending 1)·상품·장르·지역, 가짜 후기 학생 6명과 후기(가린 후기 1, 답글 1)
--   - PM의 카카오 계정을 학생(users 행, 고정 더미 닉네임)으로 만들고, 가짜 트레이너 2명과 수강 관계·수강권·회차·숙제·제출·피드백·알림
-- 지키는 것
--   - PM의 auth 사용자 id를 파일에 적지 않는다. auth.identities에서 카카오 사용자가 정확히 1명일 때 그 사람으로 하고,
--     0명·2명 이상이면 아무것도 넣지 않고 멈춘다. 2명 이상이면 README대로 파일 밖에서 id를 넣는다.
--   - 카카오 프로필 값·실명·전화번호를 읽거나 복사하지 않는다. PM의 개인정보 행(user_private_profiles·user_account_records)은 만들지 않는다.
--   - 가짜 사용자(트레이너·후기 학생)는 auth.users에 identity 없이(로그인 불가) id·email만 넣는다. 개인정보 행은 만들지 않는다.
--   - 전체가 DO 블록 하나라서 중간에 실패하면 아무것도 남지 않는다. 다시 적용해도 행이 늘지 않고(고정 id),
--     회차 시각·숙제 마감·제출 시각·알림은 적용 시각(now()) 기준으로 다시 맞춘다.
--   - 더미 행 id는 모두 00000000-0000-4063-a…로 시작한다(지우는 SQL이 이것으로 찾는다).
--   - 금액은 상품 가격·수강권 가격만 더미 값으로 넣는다. 결제(payments)·수수료율·회차 금액(session_amount)은 넣지 않는다.

-- 더미 행 id: 00000000-0000-4063-a<표 번호 3자리>-<번호 12자리>
create or replace function pg_temp.dummy63_id(kind integer, n integer)
returns uuid
language sql
immutable
as $$
  select ('00000000-0000-4063-a' || lpad(kind::text, 3, '0') || '-' || lpad(n::text, 12, '0'))::uuid
$$;

do $dummy63$
declare
  pm uuid;
  kakao_count integer;
  pm_role text;
  -- 오늘 0시(Asia/Seoul)
  today timestamptz := date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul';
  -- 트레이너 1~8, 후기 학생 11~16 (표 번호 1)
  t1 uuid := pg_temp.dummy63_id(1, 1);
  t2 uuid := pg_temp.dummy63_id(1, 2);
  t3 uuid := pg_temp.dummy63_id(1, 3);
  t4 uuid := pg_temp.dummy63_id(1, 4);
  t5 uuid := pg_temp.dummy63_id(1, 5);
  t6 uuid := pg_temp.dummy63_id(1, 6);
  t7 uuid := pg_temp.dummy63_id(1, 7);
  t8 uuid := pg_temp.dummy63_id(1, 8);
  -- PM 수강권(표 번호 4): 한소리(t1) 1:1 정기권 4회 중 1회 남음, 윤가람(t2) 1:1 정기권 7회 중 5회 남음
  ta uuid := pg_temp.dummy63_id(4, 1);
  tb uuid := pg_temp.dummy63_id(4, 2);
  -- 후기용 (트레이너 번호, 후기 수)
  review_plan integer[] := array[[1, 6], [2, 3], [4, 4], [5, 2], [6, 1]];
  plan integer[];
  trainer_no integer;
  student_no integer;
  k integer := 0;
  review_trainer uuid;
  review_product record;
begin
  -- -------------------------------------------------------------------------
  -- PM 찾기 (D5). id는 파일 밖에서 넣을 수 있다: README의 set local 한 줄.
  -- 오류 메시지에는 개수만 쓴다(id·이메일을 쓰지 않는다).
  -- -------------------------------------------------------------------------
  pm := nullif(current_setting('vocals.dummy_pm_user_id', true), '')::uuid;
  if pm is null then
    select count(distinct i.user_id) into kakao_count from auth.identities i where i.provider = 'kakao';
    if kakao_count <> 1 then
      raise exception '더미 데이터를 넣지 않았다: 카카오 로그인 사용자가 정확히 1명이어야 한다(지금 %명). 2명 이상이면 README대로 PM id를 파일 밖에서 넣는다', kakao_count;
    end if;
    select i.user_id into pm from auth.identities i where i.provider = 'kakao' limit 1;
  elsif not exists (select 1 from auth.users u where u.id = pm) then
    raise exception '더미 데이터를 넣지 않았다: 파일 밖에서 넣은 PM id의 auth 사용자가 없다';
  end if;

  select u.role::text into pm_role from public.users u where u.id = pm;
  if pm_role is not null and pm_role <> 'student' then
    raise exception '더미 데이터를 넣지 않았다: PM 계정에 학생이 아닌 users 행이 이미 있다. 트레이너 모드라면 먼저 supabase/test-project/trainer-mode-cleanup.sql을 적용한다';
  end if;

  -- -------------------------------------------------------------------------
  -- 지역 (D2·D3): id 없이 넣고, 같은 (시·도, 시·군·구)가 있으면 그 행을 쓴다
  -- -------------------------------------------------------------------------
  insert into public.regions (sido, sigungu)
  values
    ('서울특별시', '강남구'),
    ('서울특별시', '마포구'),
    ('경기도', '성남시'),
    ('경기도', '수원시')
  on conflict (sido, sigungu) do nothing;

  -- -------------------------------------------------------------------------
  -- 사용자: 가짜 트레이너·후기 학생(로그인 불가), PM 학생 행(D4, 닉네임은 고정 더미 값)
  -- -------------------------------------------------------------------------
  insert into auth.users (id, email)
  select pg_temp.dummy63_id(1, n), format('dummy63-user-%s@example.test', n)
  from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 16]) as n
  on conflict (id) do nothing;

  insert into public.users (id, role, nickname)
  values
    (t1, 'trainer', '더미트레이너1'),
    (t2, 'trainer', '더미트레이너2'),
    (t3, 'trainer', '더미트레이너3'),
    (t4, 'trainer', '더미트레이너4'),
    (t5, 'trainer', '더미트레이너5'),
    (t6, 'trainer', '더미트레이너6'),
    (t7, 'trainer', '더미트레이너7'),
    (t8, 'trainer', '더미트레이너8')
  on conflict (id) do nothing;

  insert into public.users (id, role, nickname)
  select pg_temp.dummy63_id(1, 10 + n), 'student', '더미후기학생' || n
  from generate_series(1, 6) as n
  on conflict (id) do nothing;

  insert into public.users (id, role, nickname)
  values (pm, 'student', '노래하는 고래')
  on conflict (id) do nothing;

  -- -------------------------------------------------------------------------
  -- 트레이너 프로필 (D2): 목록 6명(지역 4곳), listed = false 1명, pending 1명
  -- -------------------------------------------------------------------------
  insert into public.trainer_profiles (
    user_id, display_name, bio, career, lesson_place, region_id, link_slug,
    approval_status, is_pilot, listed, approved_at
  )
  select v.user_id, v.display_name, v.bio, v.career, v.lesson_place, r.id, v.link_slug,
         v.approval_status::public.trainer_profiles_approval_status, false, v.listed, v.approved_at
  from (
    values
      (t1, '한소리', '숨을 어떻게 쓰는지부터 같이 봐요. 매일 10분씩 할 수 있는 연습을 숙제로 드리고 영상으로 확인해요.',
       E'보컬 트레이너 경력 7년\n실용음악과 졸업\n입시·오디션 준비생 지도', '경기 성남시 분당구 정자동 더미 연습실',
       '경기도', '성남시', 'dummy63-t1', 'approved', true, now() - interval '60 days'),
      (t2, '윤가람', '뮤지컬 넘버로 발성을 다져요.', '뮤지컬 배우 5년', '경기 성남시 분당구 서현동 더미 스튜디오',
       '경기도', '성남시', 'dummy63-t2', 'approved', true, now() - interval '13 days'),
      (t3, '서하람', '팝 보컬과 리듬을 같이 연습해요.', '팝 보컬 세션 4년', '서울 강남구 더미 연습실',
       '서울특별시', '강남구', 'dummy63-t3', 'approved', true, now() - interval '8 days'),
      (t4, '최도윤', '록 보컬의 힘 있는 고음을 다듬어요.', '밴드 보컬 6년', '경기 수원시 더미 합주실',
       '경기도', '수원시', 'dummy63-t4', 'approved', true, now() - interval '83 days'),
      (t5, '강다온', null, null, null,
       '서울특별시', '마포구', 'dummy63-t5', 'approved', true, now() - interval '3 days'),
      (t6, '이하늘', '처음 배우는 분도 편하게 시작해요.', '보컬 트레이너 경력 2년', '경기 성남시 더미 연습실',
       '경기도', '성남시', 'dummy63-t6', 'approved', true, now() - interval '20 days'),
      (t7, '더미 비노출 트레이너', '링크로만 열리는 프로필이에요.', null, null,
       '경기도', '성남시', 'dummy63-t7', 'approved', false, now() - interval '2 days'),
      (t8, '더미 대기 트레이너', '승인을 기다리는 프로필이에요.', null, null,
       '서울특별시', '강남구', 'dummy63-t8', 'pending', true, null::timestamptz)
  ) as v(user_id, display_name, bio, career, lesson_place, sido, sigungu, link_slug, approval_status, listed, approved_at)
  join public.regions r on r.sido = v.sido and r.sigungu = v.sigungu
  on conflict (user_id) do nothing;

  -- 장르 id: 1 발라드, 2 R&B, 3 팝, 4 록, 5 인디, 6 재즈, 7 뮤지컬, 8 트로트, 9 힙합, 10 입시·오디션 (TRN-08)
  insert into public.trainer_genres (id, trainer_id, genre_id)
  select pg_temp.dummy63_id(16, v.n), v.trainer_id, g.id
  from (
    values (1, t1, '발라드'), (2, t1, 'R&B'), (3, t1, '입시·오디션'),
           (4, t2, '발라드'), (5, t2, '뮤지컬'),
           (6, t3, '팝'), (7, t3, 'R&B'),
           (8, t4, '록'), (9, t4, '인디'),
           (10, t5, '재즈'),
           (11, t6, '발라드'), (12, t6, '힙합'),
           (13, t7, '발라드'), (14, t8, '팝')
  ) as v(n, trainer_id, genre_name)
  join public.genres g on g.name = v.genre_name
  on conflict do nothing;

  -- -------------------------------------------------------------------------
  -- 상품 (D2, TRN-03): 가장 싼 1회당 가격이 구간마다 1명 이상, 경계값 30,000·50,000·70,000
  --   한소리 40,000(그룹 8회 320,000) · 윤가람 28,571.4…(7회 200,000, 나누어떨어지지 않음) · 서하람 70,000(일회권)
  --   최도윤 50,000(4회 200,000) · 강다온 56,666.6…(6회 340,000) · 이하늘 30,000(일회권) · 판매 중지 1개
  -- -------------------------------------------------------------------------
  insert into public.lesson_products
    (id, trainer_id, lesson_type, ticket_type, session_count, price, duration_min, active)
  values
    (pg_temp.dummy63_id(2, 1), t1, 'private', 'regular', 4, 240000, 50, true),
    (pg_temp.dummy63_id(2, 2), t1, 'private', 'regular', 8, 440000, 50, true),
    (pg_temp.dummy63_id(2, 3), t1, 'private', 'single', 1, 65000, 50, true),
    (pg_temp.dummy63_id(2, 4), t1, 'group', 'regular', 8, 320000, 60, true),
    (pg_temp.dummy63_id(2, 5), t1, 'private', 'single', 1, 20000, 50, false),
    (pg_temp.dummy63_id(2, 6), t2, 'private', 'regular', 7, 200000, 50, true),
    (pg_temp.dummy63_id(2, 7), t3, 'private', 'single', 1, 70000, 50, true),
    (pg_temp.dummy63_id(2, 8), t4, 'private', 'regular', 4, 200000, 50, true),
    (pg_temp.dummy63_id(2, 9), t5, 'private', 'regular', 6, 340000, 50, true),
    (pg_temp.dummy63_id(2, 10), t6, 'private', 'single', 1, 30000, 50, true),
    (pg_temp.dummy63_id(2, 11), t7, 'private', 'single', 1, 10000, 50, true),
    (pg_temp.dummy63_id(2, 12), t8, 'private', 'single', 1, 60000, 50, true)
  on conflict (id) do nothing;

  -- -------------------------------------------------------------------------
  -- 후기 (D3, REV-02): 가짜 학생마다 수강 관계·수강권(1회 출석)을 만들고 후기를 단다.
  --   후기 수(가리지 않은 것): 한소리 5(+가린 1) · 최도윤 4 · 윤가람 3 · 강다온 2 · 이하늘 1 · 서하람 0
  --   보강 회차(kind makeup)는 고정 일정 없이 어느 수강권이든 넣을 수 있어 더미 출석에 쓴다.
  -- -------------------------------------------------------------------------
  foreach plan slice 1 in array review_plan loop
    trainer_no := plan[1];
    review_trainer := pg_temp.dummy63_id(1, trainer_no);
    select p.* into review_product
    from public.lesson_products p
    where p.trainer_id = review_trainer and p.active
    order by p.id
    limit 1;
    for student_no in 1 .. plan[2] loop
      k := k + 1;
      insert into public.enrollments (id, student_id, trainer_id, source, pilot_free, created_at)
      values (pg_temp.dummy63_id(3, 100 + k), pg_temp.dummy63_id(1, 10 + student_no), review_trainer,
              'marketplace', false, now() - interval '90 days')
      on conflict (id) do nothing;

      insert into public.tickets
        (id, enrollment_id, product_id, payment_id, lesson_type, ticket_type, total_sessions,
         remaining_sessions, price_paid, fee_rate, valid_until, group_class_id, status, end_reason, created_at)
      values (pg_temp.dummy63_id(4, 100 + k), pg_temp.dummy63_id(3, 100 + k), review_product.id, null,
              review_product.lesson_type::text::public.tickets_lesson_type,
              review_product.ticket_type::text::public.tickets_ticket_type,
              review_product.session_count, review_product.session_count - 1, review_product.price, null,
              (now() + interval '275 days')::date, null,
              case when review_product.session_count = 1 then 'ended' else 'active' end::public.tickets_status,
              case when review_product.session_count = 1 then 'used_up' end::public.tickets_end_reason,
              now() - interval '90 days')
      on conflict (id) do nothing;

      insert into public.lesson_sessions
        (id, trainer_id, group_class_id, fixed_schedule_id, kind, mode, starts_at, ends_at, status)
      values (pg_temp.dummy63_id(5, 100 + k), review_trainer, null, null, 'makeup', 'offline',
              today - make_interval(days => 30 + k) + interval '18 hours',
              today - make_interval(days => 30 + k) + interval '18 hours 50 minutes', 'scheduled')
      on conflict (id) do update set starts_at = excluded.starts_at, ends_at = excluded.ends_at;

      insert into public.session_attendees
        (id, session_id, ticket_id, student_id, attendance, canceled_by, deducted, session_amount, checked_at)
      values (pg_temp.dummy63_id(6, 100 + k), pg_temp.dummy63_id(5, 100 + k), pg_temp.dummy63_id(4, 100 + k),
              pg_temp.dummy63_id(1, 10 + student_no), 'present', null, true, null,
              today - make_interval(days => 30 + k) + interval '19 hours')
      on conflict (id) do nothing;

      insert into public.reviews (id, trainer_id, student_id, ticket_id, body, hidden, created_at)
      values (pg_temp.dummy63_id(13, k), review_trainer, pg_temp.dummy63_id(1, 10 + student_no),
              pg_temp.dummy63_id(4, 100 + k),
              case
                when trainer_no = 1 and student_no = 6 then '더미 후기: 운영자가 가린 후기예요.'
                when student_no = 1 then '더미 후기: 숙제 영상에 시점마다 코멘트를 달아 주셔서 바로 알겠어요.'
                when student_no = 2 then '더미 후기: 호흡 숙제가 짧아서 매일 할 수 있었어요.'
                else format('더미 후기 %s: 레슨이 차근차근해서 좋아요.', student_no)
              end,
              trainer_no = 1 and student_no = 6,
              today - make_interval(days => student_no * 4) + interval '10 hours')
      on conflict (id) do nothing;
    end loop;
  end loop;

  -- 한소리의 가장 최근 후기에 트레이너 답글
  insert into public.review_replies (review_id, body)
  values (pg_temp.dummy63_id(13, 1), '더미 답글: 꾸준히 올려 주셔서 저도 보기 좋아요. 다음 레슨에서 이어서 해요.')
  on conflict (review_id) do nothing;

  -- 프로필 영상(TRN-07): 한소리 2개. storage_key는 가짜 값이라 재생되지 않는다(Mux 없음)
  insert into public.videos (id, owner_id, purpose, storage_key, duration_sec, upload_status, hidden_in_library, ticket_id)
  values
    (pg_temp.dummy63_id(7, 1), t1, 'profile', 'dummy63-profile-1', 72, 'ready', false, null),
    (pg_temp.dummy63_id(7, 2), t1, 'profile', 'dummy63-profile-2', 228, 'ready', false, null)
  on conflict (id) do nothing;

  insert into public.trainer_profile_videos (id, trainer_id, video_id, sort_order)
  values
    (pg_temp.dummy63_id(15, 1), t1, pg_temp.dummy63_id(7, 1), 1),
    (pg_temp.dummy63_id(15, 2), t1, pg_temp.dummy63_id(7, 2), 2)
  on conflict (id) do nothing;

  -- -------------------------------------------------------------------------
  -- PM의 수강 (D4): 한소리·윤가람과 수강 관계, active 수강권(한소리는 1회 남음 → 재결제 배너)
  -- -------------------------------------------------------------------------
  insert into public.enrollments (id, student_id, trainer_id, source, pilot_free, created_at)
  values
    (pg_temp.dummy63_id(3, 1), pm, t1, 'marketplace', false, now() - interval '30 days'),
    (pg_temp.dummy63_id(3, 2), pm, t2, 'trainer_link', false, now() - interval '10 days')
  on conflict (id) do nothing;

  insert into public.tickets
    (id, enrollment_id, product_id, payment_id, lesson_type, ticket_type, total_sessions,
     remaining_sessions, price_paid, fee_rate, valid_until, group_class_id, status, end_reason, created_at)
  values
    (ta, pg_temp.dummy63_id(3, 1), pg_temp.dummy63_id(2, 1), null, 'private', 'regular', 4, 1, 240000, null,
     (now() + interval '335 days')::date, null, 'active', null, now() - interval '30 days'),
    (tb, pg_temp.dummy63_id(3, 2), pg_temp.dummy63_id(2, 6), null, 'private', 'regular', 7, 5, 200000, null,
     (now() + interval '355 days')::date, null, 'active', null, now() - interval '10 days')
  on conflict (id) do nothing;

  -- 회차 (SCH-09): 지난 회차(출석) 5개, 다가오는 회차 2개. 시각은 적용한 날(Asia/Seoul) 기준
  insert into public.lesson_sessions
    (id, trainer_id, group_class_id, fixed_schedule_id, kind, mode, starts_at, ends_at, status)
  values
    (pg_temp.dummy63_id(5, 1), t1, null, null, 'makeup', 'offline', today - interval '14 days' + interval '19 hours', today - interval '14 days' + interval '19 hours 50 minutes', 'scheduled'),
    (pg_temp.dummy63_id(5, 2), t1, null, null, 'makeup', 'offline', today - interval '7 days' + interval '19 hours', today - interval '7 days' + interval '19 hours 50 minutes', 'scheduled'),
    (pg_temp.dummy63_id(5, 3), t1, null, null, 'makeup', 'offline', today - interval '3 days' + interval '19 hours', today - interval '3 days' + interval '19 hours 50 minutes', 'scheduled'),
    (pg_temp.dummy63_id(5, 4), t1, null, null, 'makeup', 'offline', today + interval '1 day' + interval '19 hours', today + interval '1 day' + interval '19 hours 50 minutes', 'scheduled'),
    (pg_temp.dummy63_id(5, 5), t2, null, null, 'makeup', 'offline', today - interval '6 days' + interval '20 hours', today - interval '6 days' + interval '20 hours 50 minutes', 'scheduled'),
    (pg_temp.dummy63_id(5, 6), t2, null, null, 'makeup', 'offline', today - interval '2 days' + interval '20 hours', today - interval '2 days' + interval '20 hours 50 minutes', 'scheduled'),
    (pg_temp.dummy63_id(5, 7), t2, null, null, 'makeup', 'offline', today + interval '3 days' + interval '20 hours', today + interval '3 days' + interval '20 hours 50 minutes', 'scheduled')
  on conflict (id) do update set starts_at = excluded.starts_at, ends_at = excluded.ends_at, status = excluded.status;

  -- 출결: 차감 행의 회차 금액(session_amount)은 서버가 계산하는 정산 값이라 넣지 않는다
  insert into public.session_attendees
    (id, session_id, ticket_id, student_id, attendance, canceled_by, deducted, session_amount, checked_at)
  values
    (pg_temp.dummy63_id(6, 1), pg_temp.dummy63_id(5, 1), ta, pm, 'present', null, true, null, null),
    (pg_temp.dummy63_id(6, 2), pg_temp.dummy63_id(5, 2), ta, pm, 'present', null, true, null, null),
    (pg_temp.dummy63_id(6, 3), pg_temp.dummy63_id(5, 3), ta, pm, 'present', null, true, null, null),
    (pg_temp.dummy63_id(6, 4), pg_temp.dummy63_id(5, 4), ta, pm, 'none', null, false, null, null),
    (pg_temp.dummy63_id(6, 5), pg_temp.dummy63_id(5, 5), tb, pm, 'present', null, true, null, null),
    (pg_temp.dummy63_id(6, 6), pg_temp.dummy63_id(5, 6), tb, pm, 'present', null, true, null, null),
    (pg_temp.dummy63_id(6, 7), pg_temp.dummy63_id(5, 7), tb, pm, 'none', null, false, null, null)
  on conflict (id) do nothing;

  -- -------------------------------------------------------------------------
  -- 숙제 (D4, HW-11): 제목은 설명의 첫 줄(2026-11-30 결정 4)
  --   1 마감 임박(6시간 안) · 2 미제출(3일 뒤) · 3 마감 지남 · 4 미제출(5일 뒤) · 5 제출됨(제출 2번, 피드백, 알림)
  --   예시 영상: 1·5에 있음(5에는 보관함에서 숨긴 영상 포함), 2·3·4에는 없음
  -- -------------------------------------------------------------------------
  insert into public.videos (id, owner_id, purpose, storage_key, duration_sec, upload_status, hidden_in_library, ticket_id)
  values
    (pg_temp.dummy63_id(7, 11), t1, 'example', 'dummy63-example-11', 102, 'ready', false, null),
    (pg_temp.dummy63_id(7, 12), t1, 'example', 'dummy63-example-12', 95, 'ready', false, null),
    (pg_temp.dummy63_id(7, 13), t1, 'example', 'dummy63-example-13', 60, 'ready', true, null),
    (pg_temp.dummy63_id(7, 21), pm, 'practice', 'dummy63-practice-21', 138, 'ready', false, ta),
    (pg_temp.dummy63_id(7, 22), pm, 'practice', 'dummy63-practice-22', 151, 'ready', false, ta)
  on conflict (id) do nothing;

  insert into public.homeworks (id, session_id, trainer_id, description, due_at)
  values
    (pg_temp.dummy63_id(8, 1), pg_temp.dummy63_id(5, 3), t1,
     E'고음 브릿지 구간 — 립트릴로 3회\n브릿지 구간을 립트릴로 3번 이어서 불러 보세요. 소리를 키우기보다 숨이 끊기지 않는 게 목표예요.',
     date_trunc('hour', now() + interval '6 hours')),
    (pg_temp.dummy63_id(8, 2), pg_temp.dummy63_id(5, 3), t1,
     E'호흡 — 4초 들숨, 8초 날숨\n하루 10분씩 연습하고 마지막 날 1분만 찍어 올려 주세요.',
     today + interval '3 days' + interval '23 hours 59 minutes'),
    (pg_temp.dummy63_id(8, 3), pg_temp.dummy63_id(5, 6), t2,
     E'모음 ‘아·에·이’ 공명 연습\n아·에·이를 천천히 이어서 불러 보세요.',
     today - interval '1 day' + interval '23 hours 59 minutes'),
    (pg_temp.dummy63_id(8, 4), pg_temp.dummy63_id(5, 6), t2,
     E'‘봄날’ 1절 가사 발음\n1절 가사를 또박또박 읽고 불러 보세요.',
     today + interval '5 days' + interval '23 hours 59 minutes'),
    (pg_temp.dummy63_id(8, 5), pg_temp.dummy63_id(5, 3), t1,
     E'스케일 1옥타브 — 느리게\n메트로놈 60에 맞춰 1옥타브를 오르내려요.',
     today - interval '2 days' + interval '23 hours 59 minutes')
  on conflict (id) do update set due_at = excluded.due_at;

  insert into public.homework_targets (id, homework_id, student_id)
  select pg_temp.dummy63_id(9, n), pg_temp.dummy63_id(8, n), pm
  from generate_series(1, 5) as n
  on conflict (id) do nothing;

  insert into public.homework_videos (id, homework_id, video_id)
  values
    (pg_temp.dummy63_id(10, 1), pg_temp.dummy63_id(8, 1), pg_temp.dummy63_id(7, 11)),
    (pg_temp.dummy63_id(10, 2), pg_temp.dummy63_id(8, 5), pg_temp.dummy63_id(7, 12)),
    (pg_temp.dummy63_id(10, 3), pg_temp.dummy63_id(8, 5), pg_temp.dummy63_id(7, 13))
  on conflict (id) do nothing;

  insert into public.submissions (id, homework_id, student_id, video_id, question, submitted_at)
  values
    (pg_temp.dummy63_id(11, 1), pg_temp.dummy63_id(8, 5), pm, pg_temp.dummy63_id(7, 21), null,
     today - interval '3 days' + interval '22 hours 5 minutes'),
    (pg_temp.dummy63_id(11, 2), pg_temp.dummy63_id(8, 5), pm, pg_temp.dummy63_id(7, 22), '더미 질문: 고음에서 목이 조여요',
     today - interval '2 days' + interval '21 hours 12 minutes')
  on conflict (id) do update set submitted_at = excluded.submitted_at;

  -- 읽지 않은 feedback_added 알림 (NOTI-02, payload 2026-11-30 결정 5). 다시 적용하면 안 읽음으로 되돌린다.
  -- 피드백보다 먼저 넣는다: 피드백 insert 뒤 트리거(#83)는 같은 제출의 읽지 않은 알림이 있으면 새로 만들지 않으므로
  -- 알림은 이 고정 id 한 줄만 남는다(지우기 SQL이 id로 지운다).
  insert into public.notifications (id, user_id, type, payload, read_at, created_at)
  values (pg_temp.dummy63_id(14, 1), pm, 'feedback_added',
          jsonb_build_object('submission_id', pg_temp.dummy63_id(11, 2)), null, now() - interval '2 hours')
  on conflict (id) do update set read_at = null, created_at = excluded.created_at;

  -- 텍스트 피드백 1개 + 시점 피드백 2개 (HW-10)
  insert into public.feedback_comments (id, submission_id, author_id, body, at_sec)
  values
    (pg_temp.dummy63_id(12, 1), pg_temp.dummy63_id(11, 2), t1, '더미 피드백: 전체적으로 좋아요. 숨을 조금 더 길게 써 봐요.', null),
    (pg_temp.dummy63_id(12, 2), pg_temp.dummy63_id(11, 2), t1, '더미 피드백: 여기서 숨', 12),
    (pg_temp.dummy63_id(12, 3), pg_temp.dummy63_id(11, 2), t1, '더미 피드백: 여기 음정', 40)
  on conflict (id) do nothing;
end
$dummy63$;
