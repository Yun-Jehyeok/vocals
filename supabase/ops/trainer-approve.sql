-- 파일럿 운영: 트레이너 1명 승인 (이슈 #80 조건 10~12, ADM-01, AUTH-05, TRN-02)
-- link_slug로 트레이너 정확히 1명을 찾아 approval_status를 pending → approved로 바꾼다.
-- approved_at은 DB 트리거가 넣는다. link_slug·프로필 내용·listed·is_pilot·사업자 정보는 바꾸지 않는다.
-- 입력(파일 앞에 붙인다):
--   set local vocals.link_slug = '<trainers-pending.sql 결과의 link_slug>';
-- 멈춤: 입력 없음, 없는 link_slug, pending이 아님(approved·rejected·suspended), 탈퇴한 트레이너,
--       display_name 또는 region_id가 비어 있음(비어 있는 프로필이 링크로 공개되지 않게).
-- 결과: link_slug, approval_status, approved_at, is_pilot
-- 되돌리는 파일이 없다. trainers-pending.sql 결과를 확인한 뒤에만 실행한다(supabase/ops/README.md).

do $trainer_approve$
declare
  slug text := nullif(btrim(current_setting('vocals.link_slug', true)), '');
  target record;
begin
  if slug is null then
    raise exception '입력 vocals.link_slug가 없다'
      using hint = '파일 앞에 set local vocals.link_slug = ''<link_slug>''; 줄을 붙여 함께 실행한다.';
  end if;

  select tp.user_id, tp.approval_status, tp.display_name, tp.region_id, u.status
    into target
  from public.trainer_profiles tp
  join public.users u on u.id = tp.user_id
  where tp.link_slug = slug
  for update of tp;

  if not found then
    raise exception '그 link_slug의 트레이너가 없다: %', slug
      using hint = '아무것도 바꾸지 않았다. trainers-pending.sql 결과의 link_slug를 그대로 쓴다.';
  end if;

  if target.status = 'withdrawn' then
    raise exception '탈퇴한 트레이너는 승인하지 않는다: %', slug
      using hint = '아무것도 바꾸지 않았다.';
  end if;

  if target.approval_status <> 'pending' then
    raise exception '승인 대기(pending)인 트레이너만 승인한다: % (지금 %)', slug, target.approval_status
      using hint = '아무것도 바꾸지 않았다. 이미 승인됐으면 다시 실행하지 않는다.';
  end if;

  if target.display_name is null or btrim(target.display_name) = '' or target.region_id is null then
    raise exception '활동명(display_name)이나 지역(region_id)이 비어 있어 승인하지 않는다: %', slug
      using hint = '아무것도 바꾸지 않았다. 트레이너가 앱에서 프로필을 채운 뒤 다시 실행한다.';
  end if;

  update public.trainer_profiles
  set approval_status = 'approved'
  where user_id = target.user_id;
end
$trainer_approve$;

select tp.link_slug, tp.approval_status, tp.approved_at, tp.is_pilot
from public.trainer_profiles tp
where tp.link_slug = btrim(current_setting('vocals.link_slug'));
