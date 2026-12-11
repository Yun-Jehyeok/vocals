-- 로컬 테스트용 Supabase 흉내(shim). 마이그레이션 앞에 한 번 적용한다.
-- 실제 Supabase 프로젝트에는 이미 있는 것들이라 migrations/에 넣지 않는다.
--
-- 실제 Supabase와 다른 점 (supabase/README.md에도 적는다)
--   - auth.users는 id, email, created_at만 있다. 실제 테이블은 컬럼이 훨씬 많다.
--   - auth.uid()/auth.role()/auth.jwt()는 request.jwt.claims 설정값만 읽는다.
--     실제로는 PostgREST가 JWT를 검증해 이 값을 넣는다. 테스트는 검증 없이 직접 넣는다.
--   - anon·authenticated·service_role 역할만 만든다. authenticator, supabase_admin 등은 없다.
--   - 기본 권한(alter default privileges)은 Supabase와 같게 public 스키마의 새 테이블·시퀀스·함수에
--     anon·authenticated·service_role 모두 권한을 준다. 마이그레이션이 이를 회수하는지 확인하기 위해서다.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end
$$;

create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key,
  email text,
  created_at timestamptz not null default now()
);

-- 로그인 수단(이슈 #63 D5·D9). 실제 Supabase와 컬럼 이름이 같은 일부만 둔다
-- (실제에는 last_sign_in_at, updated_at, email(생성 컬럼)이 더 있다). 테스트 프로젝트 더미 파일이 provider로 찾는다.
create table if not exists auth.identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  provider_id text not null,
  identity_data jsonb not null,
  created_at timestamptz default now(),
  unique (provider_id, provider)
);

create or replace function auth.jwt()
returns jsonb
language sql
stable
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;

create or replace function auth.role()
returns text
language sql
stable
as $$
  select auth.jwt() ->> 'role'
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema auth to service_role;

alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Storage 최소 흉내 (이슈 #79 D2, QA가 판정용으로 넣음. 개발이 더할 수 있지만 컬럼·함수 이름은 실제 Supabase와 같게 둔다)
-- 실제 Supabase storage 스키마에서 정책·버킷 판정에 쓰는 부분만 둔다.
--   - storage.buckets: id, name, owner, owner_id, public, file_size_limit, allowed_mime_types, created_at, updated_at
--     (실제에는 avif_autodetection, type 등이 더 있다)
--   - storage.objects: id, bucket_id, name, owner, owner_id, metadata, path_tokens(생성 컬럼), version, user_metadata,
--     created_at, updated_at, last_accessed_at (실제에는 level 등이 더 있다)
--   - storage.foldername / filename / extension: 실제와 같은 결과
-- 실제와 다른 점
--   - 파일 내용이 없다. 업로드는 storage.objects 행 insert로만 흉내 낸다(실제 Storage API도 요청한 사람의 역할·JWT로
--     이 표에 insert한다. RLS 판정은 같다).
--   - 버킷의 file_size_limit·allowed_mime_types는 실제로는 Storage API 서버가 업로드 때 거부한다. 여기서는 값만 있고
--     DB가 막지 않는다. 그래서 인수 테스트는 버킷 설정값을 본다.
--   - 공개 버킷의 공개 주소 읽기(/storage/v1/object/public/…)는 Storage API가 RLS 없이 준다. 여기에는 없다.
-- ---------------------------------------------------------------------------

create schema if not exists storage;

create table if not exists storage.buckets (
  id text primary key,
  name text not null unique,
  owner uuid,
  owner_id text,
  public boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  owner_id text,
  metadata jsonb,
  path_tokens text[] generated always as (string_to_array(name, '/')) stored,
  version text,
  user_metadata jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_accessed_at timestamptz default now(),
  unique (bucket_id, name)
);

create or replace function storage.foldername(name text)
returns text[]
language plpgsql
immutable
as $$
declare
  _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[1:array_length(_parts, 1) - 1];
end
$$;

create or replace function storage.filename(name text)
returns text
language plpgsql
immutable
as $$
declare
  _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[array_length(_parts, 1)];
end
$$;

create or replace function storage.extension(name text)
returns text
language plpgsql
immutable
as $$
declare
  _parts text[];
  _filename text;
begin
  select string_to_array(name, '/') into _parts;
  select _parts[array_length(_parts, 1)] into _filename;
  return reverse(split_part(reverse(_filename), '.', 1));
end
$$;

alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;

grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.buckets, storage.objects to anon, authenticated, service_role;
grant execute on function storage.foldername(text), storage.filename(text), storage.extension(text)
  to anon, authenticated, service_role;
