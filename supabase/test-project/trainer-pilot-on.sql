-- 테스트 프로젝트 전용 "PM 트레이너 파일럿 지정" (이슈 #124 두 사람 테스트). 운영 금지.
-- 테스트 프로젝트 vocals-test(ref lzymeasuarakudsbsvpt)에만 PM이 적용한다. 운영 프로젝트·로컬 seed에는 쓰지 않는다.
-- 운영 파일럿 지정은 supabase/ops/pilot-on.sql이다(이 파일은 그 규칙을 테스트 프로젝트의 PM 계정에 맞춘 것).
-- 쓰는 순서는 supabase/README.md "두 사람 테스트": 앱에서 트레이너 가입 → T-03 이름·지역 →
--   app-signup-trainer-approve.sql → 이 파일. trainer-mode.sql을 넣은 PM에도 쓸 수 있다.
--
-- 승인된(approved) PM 트레이너의 trainer_profiles.is_pilot을 false → true로만 바꾼다. 다른 칸(approval_status·
--   approved_at·link_slug·listed·프로필 내용)·users 행·사업자 정보·다른 트레이너·수강 관계·수강권·상품은 그대로다.
-- 이미 파일럿이면 아무것도 바꾸지 않고 오류 없이 끝난다.
-- 결과: PM의 link_slug, approval_status, is_pilot 한 줄(ops/pilot-on.sql과 같은 칸).
-- 되돌리기: 앱 가입 PM은 app-signup-cleanup.sql, 트레이너 모드 PM은 trainer-mode-cleanup.sql.
-- 멈춤(아무것도 바뀌지 않음): 카카오 사용자 0명·2명 이상(파일 밖 PM id 없음), 파일 밖 PM id의 auth 사용자 없음,
--   가입 중(users 행 없음), 학생 모드(dummy-data-cleanup.sql)·pending·rejected 트레이너 모드(그 cleanup 파일),
--   학생·운영자, 탈퇴, 승인 전(app-signup-trainer-approve.sql), rejected·suspended.
-- 지키는 것
--   - PM id는 파일에 없다. auth.identities에서 카카오 사용자가 정확히 1명일 때만 그 사람으로 하고, 아니면 멈춘다
--     (README의 set local 한 줄로 파일 밖에서 넣을 수 있다, 모드 파일과 같은 줄). 대시보드로 만든 테스트 계정은 세지 않는다.
--   - PM의 카카오 프로필 값·실명·전화번호·로그인 주소를 읽지 않는다. 오류 메시지에는 개수·상태·파일 이름만 쓴다.
--   - 바꾸기는 DO 블록 하나라서 중간에 실패하면 아무것도 바뀌지 않는다.
--   - 로컬 DB 준비·CI는 이 파일을 부르지 않는다.

do $pilot124$
declare
  pm uuid;
  kakao_count integer;
  pm_role text;
  pm_status text;
  target record;
begin
  -- -------------------------------------------------------------------------
  -- PM 찾기(모드 파일·app-signup-trainer-approve.sql과 같은 방법). 오류 메시지에는 개수만 쓴다
  -- -------------------------------------------------------------------------
  pm := nullif(current_setting('vocals.dummy_pm_user_id', true), '')::uuid;
  if pm is null then
    select count(distinct i.user_id) into kakao_count from auth.identities i where i.provider = 'kakao';
    if kakao_count <> 1 then
      raise exception '파일럿으로 지정하지 않았다: 카카오 로그인 사용자가 정확히 1명이어야 한다(지금 %명). 2명 이상이면 README대로 PM id를 파일 밖에서 넣는다', kakao_count;
    end if;
    select i.user_id into pm from auth.identities i where i.provider = 'kakao' limit 1;
  elsif not exists (select 1 from auth.users u where u.id = pm) then
    raise exception '파일럿으로 지정하지 않았다: 파일 밖에서 넣은 PM id의 auth 사용자가 없다';
  end if;

  select u.role::text, u.status::text into pm_role, pm_status from public.users u where u.id = pm;
  if pm_role is null then
    raise exception '파일럿으로 지정하지 않았다: PM 계정이 가입 중이다(users 행 없음). 앱에서 트레이너로 가입하고 app-signup-trainer-approve.sql로 승인한 뒤 적용한다';
  end if;

  select tp.user_id, tp.link_slug, tp.approval_status::text as approval_status, tp.is_pilot
    into target
  from public.trainer_profiles tp
  where tp.user_id = pm
  for update of tp;

  -- -------------------------------------------------------------------------
  -- 모드 파일 상태. 트레이너 모드(dummy71-trainer, approved)는 그대로 지정할 수 있다
  -- -------------------------------------------------------------------------
  if target.link_slug = 'dummy79-pending' then
    raise exception '파일럿으로 지정하지 않았다: PM 계정이 지금 pending 트레이너 모드다. supabase/test-project/trainer-pending-mode-cleanup.sql을 적용한 뒤 다시 시작한다';
  elsif target.link_slug = 'dummy79-rejected' then
    raise exception '파일럿으로 지정하지 않았다: PM 계정이 지금 rejected 트레이너 모드다. supabase/test-project/trainer-rejected-mode-cleanup.sql을 적용한 뒤 다시 시작한다';
  end if;
  if exists (
    select 1 from public.enrollments e
    where e.student_id = pm and e.trainer_id::text like '00000000-0000-4063-a%'
  ) then
    raise exception '파일럿으로 지정하지 않았다: PM 계정이 지금 학생 모드다. supabase/test-project/dummy-data-cleanup.sql을 적용한 뒤 다시 시작한다';
  end if;

  -- -------------------------------------------------------------------------
  -- 트레이너만 지정한다
  -- -------------------------------------------------------------------------
  if pm_role <> 'trainer' or target.user_id is null then
    raise exception '파일럿으로 지정하지 않았다: PM 계정이 트레이너가 아니다(학생·운영자). 학생이면 app-signup-cleanup.sql로 되돌린 뒤 앱에서 트레이너로 가입한다';
  end if;

  -- -------------------------------------------------------------------------
  -- 파일럿 지정 규칙(supabase/ops/pilot-on.sql과 같다. 이미 파일럿이면 오류 없이 끝난다)
  -- -------------------------------------------------------------------------
  if pm_status = 'withdrawn' then
    raise exception '파일럿으로 지정하지 않았다: 탈퇴한 트레이너는 파일럿으로 지정하지 않는다';
  end if;

  if target.approval_status = 'pending' then
    raise exception '파일럿으로 지정하지 않았다: 승인 전(pending) 트레이너다. supabase/test-project/app-signup-trainer-approve.sql을 먼저 적용한다';
  elsif target.approval_status <> 'approved' then
    raise exception '파일럿으로 지정하지 않았다: 승인된(approved) 트레이너만 파일럿으로 지정한다(지금 %)', target.approval_status;
  end if;

  if target.is_pilot then
    -- 이미 파일럿이다. 다시 적용해도 아무것도 바꾸지 않는다
    return;
  end if;

  update public.trainer_profiles
  set is_pilot = true
  where user_id = pm;
end
$pilot124$;

-- 결과: 위 블록이 멈추지 않았으면 카카오 사용자는 정확히 1명이거나 파일 밖에서 PM id를 넣었다
select tp.link_slug, tp.approval_status, tp.is_pilot
from public.trainer_profiles tp
where tp.user_id = coalesce(
  nullif(current_setting('vocals.dummy_pm_user_id', true), '')::uuid,
  (select i.user_id from auth.identities i where i.provider = 'kakao' limit 1)
);
