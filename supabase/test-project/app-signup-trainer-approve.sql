-- 테스트 프로젝트 전용 "앱으로 가입한 트레이너 승인" (이슈 #122). 운영 금지.
-- 테스트 프로젝트 vocals-test(ref lzymeasuarakudsbsvpt)에만 PM이 적용한다. 운영 프로젝트·로컬 seed에는 쓰지 않는다.
-- 운영 승인은 supabase/ops/trainer-approve.sql이다(이 파일은 그 승인 규칙을 테스트 프로젝트의 PM 계정에 맞춘 것).
-- 쓰는 순서는 supabase/README.md "앱에서 가입한 트레이너 승인하기": 앱에서 트레이너 가입 → T-03 이름·지역 → 이 파일.
--
-- 앱에서 트레이너로 가입 신청한(complete-signup) PM의 trainer_profiles.approval_status를 pending → approved로 바꾼다.
--   approved_at은 DB 트리거가 넣는다. link_slug·프로필 내용·listed·is_pilot(파일럿 지정은 켜지 않음)·사업자 정보·
--   users 행은 바꾸지 않는다. 수강 관계·수강권·상품·반은 만들지 않는다(학생 없는 트레이너, T-06).
-- 이미 approved면 아무것도 바꾸지 않고 오류 없이 끝난다(approved_at 그대로). 되돌리기는 app-signup-cleanup.sql.
-- 멈춤(아무것도 바뀌지 않음): 카카오 사용자 0명·2명 이상, 가입 중(users 행 없음), 모드 파일 상태(그 모드의 cleanup
--   파일 이름을 알려 줌), 학생·운영자, 탈퇴, rejected·suspended, display_name 비었거나 공백뿐, region_id 없음.
-- 지키는 것
--   - PM id는 파일에 없다. auth.identities에서 카카오 사용자가 정확히 1명일 때만 그 사람으로 하고, 아니면 멈춘다
--     (README의 set local 한 줄로 파일 밖에서 넣을 수 있다, 모드 파일과 같은 줄).
--   - PM의 카카오 프로필 값·실명·전화번호를 읽지 않는다. 오류 메시지에는 개수·파일 이름만 쓴다.
--   - 전체가 DO 블록 하나라서 중간에 실패하면 아무것도 바뀌지 않는다.
--   - 로컬 DB 준비·CI는 이 파일을 부르지 않는다.

do $approve122$
declare
  pm uuid;
  kakao_count integer;
  pm_role text;
  pm_status text;
  target record;
begin
  -- -------------------------------------------------------------------------
  -- PM 찾기(모드 파일과 같은 방법). 오류 메시지에는 개수만 쓴다
  -- -------------------------------------------------------------------------
  pm := nullif(current_setting('vocals.dummy_pm_user_id', true), '')::uuid;
  if pm is null then
    select count(distinct i.user_id) into kakao_count from auth.identities i where i.provider = 'kakao';
    if kakao_count <> 1 then
      raise exception '트레이너를 승인하지 않았다: 카카오 로그인 사용자가 정확히 1명이어야 한다(지금 %명). 2명 이상이면 README대로 PM id를 파일 밖에서 넣는다', kakao_count;
    end if;
    select i.user_id into pm from auth.identities i where i.provider = 'kakao' limit 1;
  elsif not exists (select 1 from auth.users u where u.id = pm) then
    raise exception '트레이너를 승인하지 않았다: 파일 밖에서 넣은 PM id의 auth 사용자가 없다';
  end if;

  select u.role::text, u.status::text into pm_role, pm_status from public.users u where u.id = pm;
  if pm_role is null then
    raise exception '트레이너를 승인하지 않았다: PM 계정이 가입 중이다(users 행 없음). 앱에서 트레이너로 가입하고 T-03에서 이름·지역을 채운 뒤 적용한다';
  end if;

  select tp.user_id, tp.link_slug, tp.approval_status::text as approval_status, tp.display_name, tp.region_id
    into target
  from public.trainer_profiles tp
  where tp.user_id = pm
  for update of tp;

  -- -------------------------------------------------------------------------
  -- 모드 파일이 들어간 상태면 그 모드의 cleanup 파일로 지운다(이름·지역 검사보다 먼저)
  -- -------------------------------------------------------------------------
  if target.link_slug = 'dummy71-trainer' then
    raise exception '트레이너를 승인하지 않았다: PM 계정이 지금 트레이너 모드다. supabase/test-project/trainer-mode-cleanup.sql을 적용한 뒤 앱에서 가입한다';
  elsif target.link_slug = 'dummy79-pending' then
    raise exception '트레이너를 승인하지 않았다: PM 계정이 지금 pending 트레이너 모드다. supabase/test-project/trainer-pending-mode-cleanup.sql을 적용한 뒤 앱에서 가입한다';
  elsif target.link_slug = 'dummy79-rejected' then
    raise exception '트레이너를 승인하지 않았다: PM 계정이 지금 rejected 트레이너 모드다. supabase/test-project/trainer-rejected-mode-cleanup.sql을 적용한 뒤 앱에서 가입한다';
  end if;
  if exists (
    select 1 from public.enrollments e
    where e.student_id = pm and e.trainer_id::text like '00000000-0000-4063-a%'
  ) then
    raise exception '트레이너를 승인하지 않았다: PM 계정이 지금 학생 모드다. supabase/test-project/dummy-data-cleanup.sql을 적용한 뒤 앱에서 가입한다';
  end if;

  -- -------------------------------------------------------------------------
  -- 한 번에 한 역할: 트레이너만 승인한다
  -- -------------------------------------------------------------------------
  if pm_role <> 'trainer' or target.user_id is null then
    raise exception '트레이너를 승인하지 않았다: PM 계정이 트레이너가 아니다(학생·운영자). 학생이면 app-signup-cleanup.sql로 되돌린 뒤 앱에서 트레이너로 가입한다';
  end if;

  -- -------------------------------------------------------------------------
  -- 승인 규칙(supabase/ops/trainer-approve.sql과 같다)
  -- -------------------------------------------------------------------------
  if pm_status = 'withdrawn' then
    raise exception '트레이너를 승인하지 않았다: 탈퇴한 트레이너는 승인하지 않는다';
  end if;

  if target.approval_status = 'approved' then
    -- 이미 승인됐다. 다시 적용해도 아무것도 바꾸지 않는다
    return;
  end if;
  if target.approval_status <> 'pending' then
    raise exception '트레이너를 승인하지 않았다: 승인 대기(pending)인 트레이너만 승인한다(지금 %)', target.approval_status;
  end if;

  if target.display_name is null or btrim(target.display_name) = '' or target.region_id is null then
    raise exception '트레이너를 승인하지 않았다: 활동명(display_name)이나 지역(region_id)이 비어 있다. 앱 T-03에서 이름·지역을 채운 뒤 다시 적용한다';
  end if;

  update public.trainer_profiles
  set approval_status = 'approved'
  where user_id = pm;
end
$approve122$;
