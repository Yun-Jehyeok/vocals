-- 테스트 프로젝트 전용 "rejected 트레이너 모드" 더미 데이터 지우기 (이슈 #79 D3). 운영 금지.
-- supabase/test-project/trainer-rejected-mode.sql이 만든 PM 행만 지운다: 고정 더미 링크(dummy79-rejected)의 트레이너 프로필과
-- 그 사용자(PM)의 장르·사업자 정보·계정 기록·users 행. PM의 auth 사용자·카카오 로그인은 지우지 않는다.
-- 앱으로 가입한 다른 rejected 트레이너(DB 기본 링크)는 남는다.
-- 지우면 PM 계정은 로그인 뒤 가입 중(C-04 역할 선택)으로 돌아간다. 그 뒤 다른 모드를 적용할 수 있다.
-- 전체가 DO 블록 하나라서 중간에 실패하면 아무것도 지워지지 않는다. 다시 실행해도 오류 없이 끝난다.

do $cleanup79rejected$
declare
  trainers uuid[];
begin
  select coalesce(array_agg(tp.user_id), '{}') into trainers
  from public.trainer_profiles tp
  where tp.link_slug = 'dummy79-rejected';

  delete from public.trainer_genres where trainer_id = any (trainers);
  delete from public.trainer_business_profiles where trainer_id = any (trainers);
  delete from public.trainer_profiles where user_id = any (trainers);
  -- 앱에서 등록한 기기 토큰(#85). users 행을 지우려면 먼저 지운다
  delete from public.push_tokens where user_id = any (trainers);
  delete from public.user_account_records where user_id = any (trainers);
  delete from public.users where id = any (trainers);
end
$cleanup79rejected$;
