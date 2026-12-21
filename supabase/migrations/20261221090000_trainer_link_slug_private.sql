-- 이슈 #148: 트레이너 link_slug를 본인·운영자만 읽기
--
-- 근거: TRN-02, MKT-06, MKT-07, PLT-02, AUTH-05, ADM-02, docs/erd.md 2장 "`link_slug`",
--   PM 결정 2026-12-21(docs/idea.md 결정 필요 5 → B), 팀장 결정 2026-12-21 `link_slug` 읽기 좁히기 (1)~(6)(docs/decisions.md)
--
-- 바꾸는 것
--   1) trainer_profiles의 anon·authenticated 읽기 권한을 컬럼 단위로 바꾼다. link_slug만 뺀다.
--      행 단위 RLS로는 컬럼을 숨길 수 없어서 권한으로 막는다. Postgres는 where·order by에 쓴 컬럼에도 읽기 권한을
--      요구하므로 클라이언트는 link_slug를 고를 수도, 조건에 쓸 수도 없다(MKT-06: 찾기 유입이 링크 유입으로 기록되는 우회 차단).
--      행 정책(trainer_profiles_select_anon·trainer_profiles_select)과 insert·update 권한은 그대로다.
--      trainer_profiles에 컬럼을 더하면 아래 읽기 권한 목록에도 더한다(erd 2장).
--   2) public.find_trainer_by_link_slug(slug text): 링크 진입(C-01·S-01·S-05). anon·authenticated 실행.
--      정확히 같은 link_slug의 트레이너가 approved이고 users.status = active일 때만 user_id·is_pilot 한 줄,
--      없음·승인 전·거절·정지·탈퇴·빈 글자·null은 모두 빈 결과(구분하지 않음, TRN-02·AUTH-05·ADM-02). listed는 보지 않는다(MKT-07).
--      link_slug는 돌려주지 않는다.
--   3) public.my_trainer_link_slug(): T-05. authenticated만 실행. 부른 사람(auth.uid())의 link_slug, 트레이너 프로필이 없으면 null.
--      다른 트레이너의 slug를 받는 인자는 없다.
--   두 함수는 앱이 rpc로 부르므로 public에 둔다(PostgREST는 public만 연다). link_slug 권한이 없는 역할이 부르므로
--   security definer이고 search_path를 비운다. 판정은 함수 본문에만 두고 private에 구현 함수를 따로 두지 않는다
--   (클라이언트가 실행할 수 있는 link_slug 함수를 이 둘로 한정한다).
-- 만들지 않는 것
--   - 운영자 화면용 slug 조회(운영자는 SQL Editor·서버 권한으로 읽는다), link_slug 형식·생성 규칙 변경, 1회용 토큰.
--   - join-trainer-link·complete-signup·운영 SQL(supabase/ops)·테스트 프로젝트 SQL 변경: 서버 권한이라 그대로 읽는다.
--
-- 다시 실행해도 결과가 같다(create or replace, revoke·grant). 트랜잭션 제어·psql 메타 명령이 없어 SQL Editor에서도 그대로 실행된다.

-- ---------------------------------------------------------------------------
-- 1) trainer_profiles 컬럼 단위 읽기 권한 (MKT-06, MKT-07, ADM-02)
-- ---------------------------------------------------------------------------

revoke select on public.trainer_profiles from anon, authenticated;

grant select (
  user_id,
  display_name,
  bio,
  career,
  lesson_place,
  region_id,
  approval_status,
  is_pilot,
  listed,
  approved_at,
  created_at
) on public.trainer_profiles to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2) 링크 진입: find_trainer_by_link_slug (TRN-02, PLT-02, AUTH-05, ADM-02, MKT-06, MKT-07)
-- ---------------------------------------------------------------------------

create or replace function public.find_trainer_by_link_slug(slug text)
returns table (user_id uuid, is_pilot boolean)
language sql
stable
security definer
set search_path = ''
as $$
  -- 정확히 같을 때만(=). like·대소문자 무시·공백 다듬기를 하지 않는다. null·빈 글자는 어떤 행과도 같지 않다.
  select tp.user_id, tp.is_pilot
  from public.trainer_profiles tp
  join public.users u on u.id = tp.user_id
  where tp.link_slug = find_trainer_by_link_slug.slug
    and tp.approval_status = 'approved'
    and u.status = 'active'
$$;

revoke all on function public.find_trainer_by_link_slug(text) from public, anon, authenticated;
grant execute on function public.find_trainer_by_link_slug(text)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3) T-05 내 링크: my_trainer_link_slug (TRN-02)
-- ---------------------------------------------------------------------------

create or replace function public.my_trainer_link_slug()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select tp.link_slug
  from public.trainer_profiles tp
  where tp.user_id = (select auth.uid())
$$;

-- Supabase 기본 권한은 public의 새 함수에 anon에게도 실행 권한을 준다. anon은 부를 수 없어야 하므로 명시해서 거둔다.
revoke all on function public.my_trainer_link_slug() from public, anon, authenticated;
grant execute on function public.my_trainer_link_slug() to authenticated, service_role;
