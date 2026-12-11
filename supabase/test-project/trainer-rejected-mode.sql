-- 테스트 프로젝트 전용 "rejected 트레이너 모드" 더미 데이터 (이슈 #79 D3). 운영 금지.
-- 테스트 프로젝트 vocals-test(ref lzymeasuarakudsbsvpt)에만 PM이 적용한다. 운영 프로젝트·로컬 seed에는 쓰지 않는다.
-- 적용·지우기·다른 모드와 바꾸는 순서는 supabase/README.md "테스트 프로젝트 더미 데이터". 마이그레이션이 모두 올라간 뒤 적용한다.
--
-- PM 카카오 계정을 "트레이너로 가입 신청했다가 거절된" 상태(T-02 거절 상태)로 만든다. 가입 서버 함수(complete-signup)가
-- 트레이너 가입 때 만드는 것과 같은 모양에서 승인 상태만 rejected다(이슈 #79 A4, 팀장 결정 5):
--   users(trainer, active) + user_account_records(identity_key 비움) + trainer_profiles(rejected, is_pilot = false,
--   listed = true, approved_at 비움, 고정 더미 링크 dummy79-rejected) + trainer_business_profiles(individual, 정산 칸 비움)
-- PM 카카오 계정은 한 번에 한 역할이다(AUTH-02, 팀장 결정 2026-12-08).
--   PM에게 다른 모드(#63 학생, #71 트레이너, pending 트레이너)의 users 행이 있으면 아무것도 넣지 않고 멈춘다.
-- 지키는 것
--   - PM id는 파일에 없다. auth.identities에서 카카오 사용자가 정확히 1명일 때만 그 사람으로 하고, 아니면 멈춘다
--     (README의 set local 한 줄로 파일 밖에서 넣을 수 있다, #63·#71과 같은 줄).
--   - PM의 카카오 프로필 값·실명·전화번호를 읽지 않고, PM의 개인정보 행을 만들지 않는다. 가짜 학생·상품·수강은 넣지 않는다.
--   - 전체가 DO 블록 하나라 중간에 실패하면 아무것도 남지 않는다. 다시 적용해도 행이 늘지 않는다.
--   - 지우기는 trainer-rejected-mode-cleanup.sql. 고정 더미 링크(dummy79-rejected)로 PM 행만 찾아 지운다.

do $rejected79$
declare
  pm uuid;
  kakao_count integer;
  pm_role text;
  pm_slug text;
begin
  -- PM 찾기(#63·#71과 같은 방법). 오류 메시지에는 개수만 쓴다
  pm := nullif(current_setting('vocals.dummy_pm_user_id', true), '')::uuid;
  if pm is null then
    select count(distinct i.user_id) into kakao_count from auth.identities i where i.provider = 'kakao';
    if kakao_count <> 1 then
      raise exception 'rejected 트레이너 모드를 넣지 않았다: 카카오 로그인 사용자가 정확히 1명이어야 한다(지금 %명). 2명 이상이면 README대로 PM id를 파일 밖에서 넣는다', kakao_count;
    end if;
    select i.user_id into pm from auth.identities i where i.provider = 'kakao' limit 1;
  elsif not exists (select 1 from auth.users u where u.id = pm) then
    raise exception 'rejected 트레이너 모드를 넣지 않았다: 파일 밖에서 넣은 PM id의 auth 사용자가 없다';
  end if;

  -- 한 번에 한 역할: 이 모드(고정 더미 링크 dummy79-rejected)가 아닌 users 행이 있으면 멈춘다
  select u.role::text into pm_role from public.users u where u.id = pm;
  select tp.link_slug into pm_slug from public.trainer_profiles tp where tp.user_id = pm;
  if pm_role is not null and (pm_role <> 'trainer' or pm_slug is distinct from 'dummy79-rejected') then
    raise exception 'rejected 트레이너 모드를 넣지 않았다: PM 계정이 지금 다른 모드다. 그 모드의 cleanup 파일을 먼저 적용한 뒤 다시 적용한다';
  end if;

  insert into public.users (id, role, nickname, status)
  values (pm, 'trainer', '테스트트레이너', 'active')
  on conflict (id) do nothing;

  insert into public.user_account_records (user_id)
  values (pm)
  on conflict (user_id) do nothing;

  insert into public.trainer_profiles (user_id, link_slug, approval_status, is_pilot, listed)
  values (pm, 'dummy79-rejected', 'rejected', false, true)
  on conflict (user_id) do nothing;

  insert into public.trainer_business_profiles (trainer_id, business_type)
  values (pm, 'individual')
  on conflict (trainer_id) do nothing;
end
$rejected79$;
