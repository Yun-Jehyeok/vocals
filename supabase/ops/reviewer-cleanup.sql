-- 파일럿 운영: 심사원 계정 정리 (이슈 #80 조건 22~25, AUTH-08, AUTH-06, PM 승인 2026-12-10)
-- TestFlight 심사원이 데모 계정으로 만든 앱 데이터(public 행)를 auth 사용자 id 1개로 지운다.
-- 탈퇴 규칙(AUTH-08, 6개월 보관)이 아니라 PM 소유 데모 계정의 테스트 데이터 정리다.
--   - 진행: users 행이 있고, role이 student·trainer이고, user_account_records.identity_key가 비어 있고(파일럿 계정),
--           트레이너면 approval_status가 pending·rejected일 때만.
--   - 다른 사용자와 잇는 행(수강 관계·수강권·결제·환불·회차 참여·숙제·제출·피드백·영상·채팅 참여·메시지·후기·답글·
--     신고(낸 것·대상인 것)·차단(한 것·당한 것)·이용 제한 등)이 하나라도 있으면 "<표 이름> <개수>"를 보여 주고
--     아무것도 지우지 않는다.
--   - 지우는 것: 그 사람의 users, user_account_records, trainer_profiles, trainer_business_profiles,
--     trainer_genres, notifications, push_tokens 행뿐이다. auth.users·auth.identities는 남긴다
--     (다음 로그인 때 "가입 이어서 하기"로 간다).
--   - 프로필 사진이 있으면 Storage 경로를 결과로 보여 준다. 파일은 SQL로 지우지 않는다(PM이 대시보드에서 지운다).
-- 입력(파일 앞에 붙인다):
--   set local vocals.user_id = '<대시보드 Authentication → Users의 사용자 id>';
-- 결과: user_id, storage_path(프로필 사진이 없으면 비어 있음)
-- 되돌리는 파일이 없다. 대상 id를 확인한 뒤에만 실행한다(supabase/ops/README.md).

do $reviewer_cleanup$
declare
  uuid_pattern constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  -- 그 사람의 행(지우는 표). 이 밖의 표에서 그 사람을 가리키는 행은 "이어진 행"이다.
  own_tables constant text[] := array[
    'users', 'user_account_records', 'trainer_profiles', 'trainer_business_profiles',
    'trainer_genres', 'notifications', 'push_tokens'
  ];
  user_input text := nullif(btrim(current_setting('vocals.user_id', true)), '');
  target_id uuid;
  target record;
  has_identity_key boolean;
  approval public.trainer_profiles_approval_status;
  link record;
  link_count bigint;
  links text[] := '{}';
  image_url text;
  image_path text;
begin
  if user_input is null then
    raise exception '입력 vocals.user_id가 없다'
      using hint = '파일 앞에 set local vocals.user_id = ''<user id>''; 줄을 붙여 함께 실행한다.';
  end if;
  if user_input !~ uuid_pattern then
    raise exception '입력 vocals.user_id가 사용자 id(uuid) 형식이 아니다'
      using hint = '아무것도 바꾸지 않았다.';
  end if;
  target_id := user_input::uuid;

  -- 대상 판정 (조건 22)
  select u.id, u.role, u.profile_image_url
    into target
  from public.users u
  where u.id = target_id
  for update;
  if not found then
    raise exception '그 id의 앱 사용자(users 행)가 없다: %', user_input
      using hint = '아무것도 바꾸지 않았다. 이미 정리했으면 다시 실행하지 않는다.';
  end if;

  if target.role not in ('student', 'trainer') then
    raise exception '학생·트레이너 계정만 정리한다(지금 %): %', target.role, user_input
      using hint = '아무것도 바꾸지 않았다.';
  end if;

  select ar.identity_key is not null
    into has_identity_key
  from public.user_account_records ar
  where ar.user_id = target_id;
  if coalesce(has_identity_key, false) then
    raise exception '본인인증한 계정은 정리하지 않는다(파일럿 계정만): %', user_input
      using hint = '아무것도 바꾸지 않았다.';
  end if;

  if target.role = 'trainer' then
    select tp.approval_status into approval
    from public.trainer_profiles tp
    where tp.user_id = target_id;
    if approval is not null and approval not in ('pending', 'rejected') then
      raise exception '승인 대기·거절된 트레이너만 정리한다(지금 %): %', approval, user_input
        using hint = '아무것도 바꾸지 않았다.';
    end if;
  end if;

  -- 이어진 행 (조건 23): public 표 가운데 users·trainer_profiles를 가리키는 외래 키가 있는 표마다,
  -- 그 사람을 가리키는 행 수를 센다. 신고는 대상(target_id, FK 아님)인 것도 센다.
  for link in
    select
      c.relname as table_name,
      string_agg(format('%I = $1', a.attname), ' or ' order by a.attname) as condition
    from pg_catalog.pg_constraint k
    join pg_catalog.pg_class c on c.oid = k.conrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
    where k.contype = 'f'
      and n.nspname = 'public'
      and cardinality(k.conkey) = 1
      and k.confrelid in ('public.users'::regclass, 'public.trainer_profiles'::regclass)
      and c.relname <> all (own_tables)
    group by c.relname
    order by c.relname
  loop
    execute format(
      'select count(*) from public.%I where %s%s',
      link.table_name,
      link.condition,
      case when link.table_name = 'reports' then ' or (target_type = ''user'' and target_id = $1)' else '' end
    )
    into link_count
    using target_id;
    if link_count > 0 then
      links := links || format('%s %s', link.table_name, link_count);
    end if;
  end loop;

  if cardinality(links) > 0 then
    raise exception '다른 사용자와 이어진 행이 있어 지우지 않는다: %', array_to_string(links, ', ')
      using hint = '아무것도 바꾸지 않았다. 이 오류 메시지 전체(사용자 id는 빼고)를 팀장에게 보낸다.';
  end if;

  -- 프로필 사진의 Storage 경로 (조건 25). 공개·서명 주소면 버킷/경로 부분만, 아니면 저장된 값 그대로
  image_url := nullif(btrim(target.profile_image_url), '');
  if image_url is not null then
    image_path := coalesce(
      substring(image_url from '/storage/v1/object/(?:public|sign|authenticated)/([^?#]+)'),
      image_url
    );
  end if;

  -- 지우기 (조건 24): 그 사람의 행만
  delete from public.trainer_genres where trainer_id = target_id;
  delete from public.trainer_business_profiles where trainer_id = target_id;
  delete from public.trainer_profiles where user_id = target_id;
  delete from public.notifications where user_id = target_id;
  delete from public.push_tokens where user_id = target_id;
  delete from public.user_account_records where user_id = target_id;
  delete from public.users where id = target_id;

  perform set_config('vocals_result.user_id', target_id::text, true);
  perform set_config('vocals_result.storage_path', coalesce(image_path, ''), true);
end
$reviewer_cleanup$;

select
  current_setting('vocals_result.user_id')::uuid as user_id,
  nullif(current_setting('vocals_result.storage_path'), '') as storage_path;
