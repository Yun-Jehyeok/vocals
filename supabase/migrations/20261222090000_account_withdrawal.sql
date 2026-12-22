-- 앱 안 탈퇴 (이슈 #169, AUTH-07, AUTH-08, HW-14, TRN-02, MKT-01)
-- 근거: docs/erd.md 2장 "탈퇴 처리"·5장, 팀장 결정 2026-12-22 #169 T1~T8.
--
-- 1. 수강권 종료 이유에 withdrawn을 더한다(T4).
-- 2. 탈퇴한 트레이너를 공개 판정에서 뺀다(T7): private.trainer_profile_is_public이 users.status도 본다.
--    trainer_profiles 읽기 정책 두 개를 새 판정으로 바꾸고, 장르·상품·프로필 영상·후기 정책은 trainer_profiles 정책을 거쳐 따른다.
--    링크 진입 함수는 이미 users.status = active를 본다(#148).
-- 탈퇴 처리 자체(users·기록·영상·수강권·회차·기기 토큰)는 서버 함수 delete-account가 서버 권한 연결의 한 트랜잭션에서 한다
-- (functions/delete-account/core.ts). 클라이언트 정책은 바꾸지 않는다.

-- ---------------------------------------------------------------------------
-- 1. tickets_end_reason.withdrawn
-- ---------------------------------------------------------------------------

alter type public.tickets_end_reason add value if not exists 'withdrawn';

-- ---------------------------------------------------------------------------
-- 2. 탈퇴한 트레이너 숨기기 (T7)
-- ---------------------------------------------------------------------------

-- 본인·운영자가 아닌 사람(anon 포함)에게 보이는 프로필: approved이고 트레이너가 탈퇴하지 않았다(active).
-- listed = false여도 링크로 열리므로 listed를 보지 않는다(MKT-07, TRN-02). users는 누구나 읽을 수 있어(users_select)
-- security invoker로 읽는다.
create function private.trainer_profile_is_public(
  status public.trainer_profiles_approval_status,
  trainer_id uuid
)
returns boolean
language sql
stable
set search_path = ''
as $$
  select status = 'approved'
    and exists (
      select 1
      from public.users u
      where u.id = trainer_profile_is_public.trainer_id
        and u.status = 'active'
    )
$$;

alter policy trainer_profiles_select_anon on public.trainer_profiles
using (private.trainer_profile_is_public(approval_status, user_id));

-- ADM-02 정지 트레이너의 기존 수강생 열람도 탈퇴한 트레이너에게는 열지 않는다(erd 2장 "S-01은 '볼 수 없음'").
alter policy trainer_profiles_select on public.trainer_profiles
using (
  private.trainer_profile_is_public(approval_status, user_id)
  or user_id = (select auth.uid())
  or (select private.is_admin())
  or (
    approval_status = 'suspended'
    and private.has_enrollment_with(user_id)
    and private.is_active_user(user_id)
  )
);

drop function private.trainer_profile_is_public(public.trainer_profiles_approval_status);

revoke all on function private.trainer_profile_is_public(
  public.trainer_profiles_approval_status,
  uuid
) from public;
grant execute on function private.trainer_profile_is_public(
  public.trainer_profiles_approval_status,
  uuid
) to anon, authenticated, service_role;
