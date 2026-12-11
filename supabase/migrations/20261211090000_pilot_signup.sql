-- 이슈 #79: 파일럿 가입 — 닉네임·프로필 사진 주소 검사, 프로필 사진 버킷(profile-images)과 Storage 정책
--
-- 근거: AUTH-06, AUTH-07, docs/erd.md 2장, 팀장 결정 2026-12-10 2·4(docs/decisions.md)
--
-- 바꾸는 것
--   - users.nickname: 앞뒤 공백이 없고 유니코드 코드 포인트 2~12자(팀장 결정 2). 가입 서버 함수(complete-signup)는
--     @vocals/shared normalizeNickname으로 정규화해 넣고, 앞으로의 직접 수정(내 정보)도 이 검사를 거친다.
--     공백 판정은 String.prototype.trim이 지우는 공백(ASCII 공백류·NBSP·유니코드 Zs·줄 구분자·BOM)과 같다.
--   - users.profile_image_url: null이거나 profile-images 버킷 안 본인 폴더의 공개 주소
--     (https://<프로젝트 ref>.supabase.co/storage/v1/object/public/profile-images/<users.id>/<파일 이름>)만 받는다(A8).
--     DB는 프로젝트 ref를 모르므로 호스트는 https의 <영문 소문자·숫자>.supabase.co만 본다.
--   - Storage 버킷 profile-images(공개 읽기, JPEG·PNG·WebP, 5MB 이하)와 storage.objects 정책(팀장 결정 4):
--     로그인한 사람은 버킷 안 자기 폴더(<auth.uid()>/…)에만 올리고 지운다. users 행이 없는 가입 중 사용자도 된다.
--     탈퇴(withdrawn) 계정은 자기 폴더도 안 된다(AUTH-07). 공개 주소 읽기는 Storage API가 RLS 없이 준다.
-- 테이블·컬럼·enum은 더하지 않는다(이슈 #79 데이터 변경).

-- ---------------------------------------------------------------------------
-- users.nickname (AUTH-06, 팀장 결정 2)
-- ---------------------------------------------------------------------------

alter table public.users
  add constraint users_nickname_check check (
    nickname !~ '^[\s   -     　﻿]'
    and nickname !~ '[\s   -     　﻿]$'
    and char_length(nickname) between 2 and 12
  );

-- ---------------------------------------------------------------------------
-- users.profile_image_url (AUTH-06, A8, 팀장 결정 4)
-- 파일 이름은 앱이 만드는 <uuid>.<확장자> 모양을 포함해 영문·숫자로 시작하는 [A-Za-z0-9._-]만 받는다
-- (".."·하위 폴더·질의 문자열을 막는다).
-- ---------------------------------------------------------------------------

alter table public.users
  add constraint users_profile_image_url_check check (
    profile_image_url is null
    or profile_image_url ~ (
      '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/profile-images/'
      || id::text
      || '/[A-Za-z0-9][A-Za-z0-9._-]*$'
    )
  );

-- ---------------------------------------------------------------------------
-- 프로필 사진 버킷 (AUTH-06, AUTH-07, 팀장 결정 4)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'profile-images',
  'profile-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- [AUTH-07] 프로필 사진을 올릴 수 있는 사람인가: 로그인했고 탈퇴(withdrawn)하지 않았다.
-- users 행이 없는 가입 중 사용자도 올린다(C-05에서 가입 함수를 부르기 전에 사진을 올린다).
-- 행이 있는지는 user_role(), 활성 판정은 is_active_user()를 다시 쓴다(users를 직접 읽지 않는다, #45 규칙).
create function private.can_write_profile_image(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select target_user_id is not null
    and (
      private.user_role(target_user_id) is null
      or private.is_active_user(target_user_id)
    )
$$;

revoke all on function private.can_write_profile_image(uuid) from public, anon, authenticated, service_role;
grant execute on function private.can_write_profile_image(uuid) to authenticated, service_role;

-- 경로는 <user_id>/<파일 이름> 한 단계 폴더만 받는다(버킷 맨 위·하위 폴더는 막는다).
create policy profile_images_insert_own on storage.objects
for insert to authenticated
with check (
  bucket_id = 'profile-images'
  and array_length(storage.foldername(name), 1) = 1
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (select private.can_write_profile_image((select auth.uid())))
);

-- 지우기(사진을 바꾸면 이전 파일을 지운다, 팀장 결정 4). Storage API의 삭제는 select 정책도 거친다.
create policy profile_images_select_own on storage.objects
for select to authenticated
using (
  bucket_id = 'profile-images'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (select private.can_write_profile_image((select auth.uid())))
);

create policy profile_images_delete_own on storage.objects
for delete to authenticated
using (
  bucket_id = 'profile-images'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (select private.can_write_profile_image((select auth.uid())))
);
