-- 파일럿 운영: 이용 제한 풀기 (이슈 #80 조건 3·20·21, ADM-04)
-- user id로 그 사용자의 풀리지 않은 제한 줄이 정확히 1개일 때만 lifted_at(지금)·lifted_by(= 운영자)를 채운다.
-- 지난(이미 풀린) 제한 줄과 다른 사용자의 줄은 그대로다.
-- 운영자 = 탈퇴하지 않은 role admin 사용자. 정확히 1명일 때만 진행한다(admin-account.sql).
-- 입력(파일 앞에 붙인다):
--   set local vocals.user_id = '<reports-open.sql 결과의 owner_id 등, 사용자 id>';
-- 멈춤: 입력 없음·형식 틀림, 운영자가 정확히 1명이 아님(지금 n명), 지금 이용 제한 중이 아님.
-- 결과: user_id, created_at(제한 시각), lifted_at(푼 시각)
-- 되돌리기: report-resolve.sql의 restrict(새 신고가 있을 때). supabase/ops/README.md

do $restriction_lift$
declare
  uuid_pattern constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  user_input text := nullif(btrim(current_setting('vocals.user_id', true)), '');
  admin_count integer;
  admin_id uuid;
  active_count integer;
  restriction_id uuid;
begin
  if user_input is null then
    raise exception '입력 vocals.user_id가 없다'
      using hint = '파일 앞에 set local vocals.user_id = ''<user id>''; 줄을 붙여 함께 실행한다.';
  end if;
  if user_input !~ uuid_pattern then
    raise exception '입력 vocals.user_id가 사용자 id(uuid) 형식이 아니다'
      using hint = '아무것도 바꾸지 않았다.';
  end if;

  select count(*), min(u.id::text)::uuid into admin_count, admin_id
  from public.users u
  where u.role = 'admin'
    and u.status <> 'withdrawn';
  if admin_count <> 1 then
    raise exception '처리자 운영자(탈퇴하지 않은 role admin)가 정확히 1명이어야 한다(지금 %명)', admin_count
      using hint = '아무것도 바꾸지 않았다. 0명이면 admin-account.sql을 먼저 실행한다. 2명 이상이면 팀장에게 알린다.';
  end if;

  select count(*), min(ur.id::text)::uuid into active_count, restriction_id
  from public.user_restrictions ur
  where ur.user_id = user_input::uuid
    and ur.lifted_at is null;
  if active_count <> 1 then
    raise exception '그 사용자는 지금 이용 제한 중이 아니다(풀리지 않은 제한 줄 %개): %', active_count, user_input
      using hint = '아무것도 바꾸지 않았다. 다시 실행하지 않는다.';
  end if;

  update public.user_restrictions
  set lifted_at = now(), lifted_by = admin_id
  where id = restriction_id
    and lifted_at is null;

  perform set_config('vocals_result.id', restriction_id::text, true);
end
$restriction_lift$;

select ur.user_id, ur.created_at, ur.lifted_at
from public.user_restrictions ur
where ur.id = current_setting('vocals_result.id')::uuid;
