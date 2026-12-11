-- 파일럿 운영: 파일럿 트레이너 지정 (이슈 #80 조건 13·15, PLT-01, ADM-03)
-- link_slug로 트레이너 정확히 1명을 찾아 is_pilot을 false → true로 바꾼다. 다른 컬럼·다른 트레이너는 그대로다.
-- 입력(파일 앞에 붙인다):
--   set local vocals.link_slug = '<트레이너의 link_slug>';
-- 멈춤: 입력 없음, 없는 link_slug, 탈퇴한 트레이너, approved가 아님(pending·rejected·suspended), 이미 파일럿.
-- 결과: link_slug, approval_status, is_pilot
-- 되돌리기: pilot-off.sql (supabase/ops/README.md)

do $pilot_on$
declare
  slug text := nullif(btrim(current_setting('vocals.link_slug', true)), '');
  target record;
begin
  if slug is null then
    raise exception '입력 vocals.link_slug가 없다'
      using hint = '파일 앞에 set local vocals.link_slug = ''<link_slug>''; 줄을 붙여 함께 실행한다.';
  end if;

  select tp.user_id, tp.approval_status, tp.is_pilot, u.status
    into target
  from public.trainer_profiles tp
  join public.users u on u.id = tp.user_id
  where tp.link_slug = slug
  for update of tp;

  if not found then
    raise exception '그 link_slug의 트레이너가 없다: %', slug
      using hint = '아무것도 바꾸지 않았다.';
  end if;

  if target.status = 'withdrawn' then
    raise exception '탈퇴한 트레이너는 파일럿으로 지정하지 않는다: %', slug
      using hint = '아무것도 바꾸지 않았다.';
  end if;

  if target.approval_status <> 'approved' then
    raise exception '승인된(approved) 트레이너만 파일럿으로 지정한다: % (지금 %)', slug, target.approval_status
      using hint = '아무것도 바꾸지 않았다. pending이면 trainer-approve.sql을 먼저 실행한다.';
  end if;

  if target.is_pilot then
    raise exception '이미 파일럿 트레이너다: %', slug
      using hint = '아무것도 바꾸지 않았다.';
  end if;

  update public.trainer_profiles
  set is_pilot = true
  where user_id = target.user_id;
end
$pilot_on$;

select tp.link_slug, tp.approval_status, tp.is_pilot
from public.trainer_profiles tp
where tp.link_slug = btrim(current_setting('vocals.link_slug'));
