-- 파일럿 운영: 운영자 계정 만들기 (이슈 #80 조건 7·8, ADM-04, PM 승인 2026-12-10)
-- 신고 처리·이용 제한·가리기의 처리자 컬럼(handled_by·restricted_by·lifted_by·hidden_by)은 운영자여야 한다.
-- 운영자 화면이 없는 파일럿 동안 쓸 "로그인할 수 없는" 운영자 1명을 만든다.
--   - auth.users: id와 받을 수 없는 고정 이메일만 넣는다. auth.identities(로그인 수단)는 만들지 않는다.
--   - public.users: role = admin, 고정 닉네임. 개인정보 행은 만들지 않는다.
-- 입력: 없음
-- 멈춤: 탈퇴하지 않은 운영자가 이미 있으면(지금 n명) 아무것도 만들지 않는다.
-- 결과: 만든 운영자의 id, role, nickname
-- 절차·주의: supabase/ops/README.md. 전체가 DO 블록 하나라서 실패하면 아무것도 남지 않는다.

do $admin_account$
declare
  admin_email constant text := 'pilot-ops-admin@example.invalid';
  admin_nickname constant text := '파일럿 운영자';
  admin_count integer;
  new_id uuid := gen_random_uuid();
begin
  select count(*) into admin_count
  from public.users u
  where u.role = 'admin'
    and u.status <> 'withdrawn';

  if admin_count > 0 then
    raise exception '탈퇴하지 않은 운영자가 이미 있어 만들지 않는다(지금 %명)', admin_count
      using hint = '아무것도 바꾸지 않았다. 신고 처리는 그 운영자로 한다.';
  end if;

  if exists (select 1 from auth.users a where a.email = admin_email) then
    raise exception '고정 이메일의 auth 사용자가 이미 있어 만들지 않는다'
      using hint = '아무것도 바꾸지 않았다. 오류 메시지 전체를 팀장에게 보낸다.';
  end if;

  insert into auth.users (id, email) values (new_id, admin_email);
  insert into public.users (id, role, nickname) values (new_id, 'admin', admin_nickname);

  perform set_config('vocals_result.id', new_id::text, true);
end
$admin_account$;

select u.id, u.role, u.nickname
from public.users u
where u.id = current_setting('vocals_result.id')::uuid;
