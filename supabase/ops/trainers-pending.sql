-- 파일럿 운영: 승인 대기 트레이너 조회 (이슈 #80 조건 9, ADM-01)
-- 탈퇴하지 않은 pending 트레이너를 신청 시각(trainer_profiles.created_at) 순으로 보여 준다.
-- 사업자등록번호는 값이 아니라 있는지만 보여 준다. 실명·전화·이메일·정산 정보는 보여 주지 않는다.
-- 입력: 없음. DB를 바꾸지 않는다.
-- 다음 단계: 승인할 사람의 link_slug를 trainer-approve.sql의 입력으로 쓴다(supabase/ops/README.md).

select
  tp.link_slug,
  u.nickname,
  tp.display_name,
  b.business_type,
  (b.business_registration_no is not null) as has_business_registration_no,
  tp.created_at as applied_at
from public.trainer_profiles tp
join public.users u on u.id = tp.user_id
left join public.trainer_business_profiles b on b.trainer_id = tp.user_id
where tp.approval_status = 'pending'
  and u.status <> 'withdrawn'
order by tp.created_at, tp.link_slug;
