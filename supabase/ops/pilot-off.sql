-- 파일럿 운영: 파일럿 트레이너 해제 (이슈 #80 조건 14·15, PLT-01, PLT-05, ADM-03)
-- link_slug로 트레이너 정확히 1명을 찾아 is_pilot을 true → false로 바꾼다(승인 상태와 관계없이).
-- 이미 발급된 수강권(tickets)·수강 관계(enrollments.pilot_free)와 다른 컬럼·다른 트레이너는 그대로다(PLT-05).
-- 입력(파일 앞에 붙인다):
--   set local vocals.link_slug = '<트레이너의 link_slug>';
-- 멈춤: 입력 없음, 없는 link_slug, 파일럿이 아님.
-- 결과: link_slug, approval_status, is_pilot
-- 되돌리기: pilot-on.sql (supabase/ops/README.md)

do $pilot_off$
declare
  slug text := nullif(btrim(current_setting('vocals.link_slug', true)), '');
  target record;
begin
  if slug is null then
    raise exception '입력 vocals.link_slug가 없다'
      using hint = '파일 앞에 set local vocals.link_slug = ''<link_slug>''; 줄을 붙여 함께 실행한다.';
  end if;

  select tp.user_id, tp.is_pilot
    into target
  from public.trainer_profiles tp
  where tp.link_slug = slug
  for update;

  if not found then
    raise exception '그 link_slug의 트레이너가 없다: %', slug
      using hint = '아무것도 바꾸지 않았다.';
  end if;

  if not target.is_pilot then
    raise exception '파일럿 트레이너가 아니다: %', slug
      using hint = '아무것도 바꾸지 않았다.';
  end if;

  update public.trainer_profiles
  set is_pilot = false
  where user_id = target.user_id;
end
$pilot_off$;

select tp.link_slug, tp.approval_status, tp.is_pilot
from public.trainer_profiles tp
where tp.link_slug = btrim(current_setting('vocals.link_slug'));
