-- 파일럿 운영: 신고 1건 처리 (이슈 #80 조건 3·17~19, ADM-04, CHAT-07, DM-05, REV-05)
-- 열린 신고 1건에 조치 하나를 하고, 그 신고를 status = resolved, handled_by = 운영자로 바꾼다.
--   none     : 조치 없이 처리(대상이 없어졌어도 된다)
--   hide     : 메시지면 hidden_by = 운영자, 후기면 hidden = true (사용자 신고에는 쓸 수 없다)
--   restrict : 대상 작성자(사용자 신고면 그 사용자)에게 user_restrictions 새 줄(restricted_by = 운영자, 사유 필수)
-- 같은 대상의 다른 열린 신고, 다른 메시지·후기, 신고자는 바꾸지 않는다. 같은 대상의 신고가 여러 건이면
-- 한 건씩 처리한다(두 번째부터 none).
-- 운영자 = 탈퇴하지 않은 role admin 사용자. 정확히 1명일 때만 진행한다(admin-account.sql).
-- 입력(파일 앞에 붙인다):
--   set local vocals.report_id = '<reports-open.sql 결과의 report_id>';
--   set local vocals.action = 'none';   -- none | hide | restrict
--   set local vocals.reason = '<제한 사유>';   -- restrict일 때만. 실명·전화번호·이메일을 쓰지 않는다
-- 멈춤: 입력 없음·형식 틀림, 운영자가 정확히 1명이 아님(지금 n명), 열린 신고가 아님(없음·이미 처리됨),
--       hide·restrict인데 대상이 없어짐, hide인데 이미 가려짐·대상이 사용자,
--       restrict인데 이미 제한 중·대상이 운영자·사유가 비어 있음
-- 결과: report_id, status, action, changed_id(가린 메시지·후기 id 또는 제한한 사용자 id, none이면 null)
-- 되돌리기: restrict는 restriction-lift.sql로 푼다. 가리기·신고 처리는 되돌리는 파일이 없다.

do $report_resolve$
declare
  uuid_pattern constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  report_input text := nullif(btrim(current_setting('vocals.report_id', true)), '');
  act text := nullif(btrim(current_setting('vocals.action', true)), '');
  restrict_reason text := nullif(btrim(current_setting('vocals.reason', true)), '');
  admin_count integer;
  admin_id uuid;
  rep record;
  target_exists boolean := false;
  target_hidden boolean;
  owner_id uuid;
  owner_role public.users_role;
  changed uuid;
begin
  -- 입력
  if report_input is null then
    raise exception '입력 vocals.report_id가 없다'
      using hint = '파일 앞에 set local vocals.report_id = ''<report_id>''; 줄을 붙여 함께 실행한다.';
  end if;
  if report_input !~ uuid_pattern then
    raise exception '입력 vocals.report_id가 신고 id(uuid) 형식이 아니다'
      using hint = '아무것도 바꾸지 않았다. reports-open.sql 결과의 report_id를 그대로 쓴다.';
  end if;
  if act is null then
    raise exception '입력 vocals.action이 없다(none, hide, restrict 중 하나)'
      using hint = '아무것도 바꾸지 않았다.';
  end if;
  if act not in ('none', 'hide', 'restrict') then
    raise exception '입력 vocals.action은 none, hide, restrict 중 하나다'
      using hint = '아무것도 바꾸지 않았다.';
  end if;
  if act = 'restrict' and restrict_reason is null then
    raise exception 'restrict에는 제한 사유(vocals.reason)가 필요하다'
      using hint = '아무것도 바꾸지 않았다. set local vocals.reason = ''<제한 사유>''; 줄을 붙인다.';
  end if;

  -- 처리자 운영자: 탈퇴하지 않은 role admin 정확히 1명
  select count(*), min(u.id::text)::uuid into admin_count, admin_id
  from public.users u
  where u.role = 'admin'
    and u.status <> 'withdrawn';
  if admin_count <> 1 then
    raise exception '처리자 운영자(탈퇴하지 않은 role admin)가 정확히 1명이어야 한다(지금 %명)', admin_count
      using hint = '아무것도 바꾸지 않았다. 0명이면 admin-account.sql을 먼저 실행한다. 2명 이상이면 팀장에게 알린다.';
  end if;

  -- 신고
  select r.id, r.target_type, r.target_id, r.status
    into rep
  from public.reports r
  where r.id = report_input::uuid
  for update;
  if not found then
    raise exception '그 id의 신고가 없다: %', report_input
      using hint = '아무것도 바꾸지 않았다.';
  end if;
  if rep.status <> 'open' then
    raise exception '열린(open) 신고가 아니다(이미 처리됨): %', report_input
      using hint = '아무것도 바꾸지 않았다. 다시 실행하지 않는다.';
  end if;

  -- 대상과 대상 작성자
  if rep.target_type = 'message' then
    select true, m.hidden_by is not null, m.sender_id
      into target_exists, target_hidden, owner_id
    from public.messages m
    where m.id = rep.target_id
    for update;
  elsif rep.target_type = 'review' then
    select true, rv.hidden, rv.student_id
      into target_exists, target_hidden, owner_id
    from public.reviews rv
    where rv.id = rep.target_id
    for update;
  else
    select true, null, u.id
      into target_exists, target_hidden, owner_id
    from public.users u
    where u.id = rep.target_id;
  end if;
  target_exists := coalesce(target_exists, false);

  if act <> 'none' and not target_exists then
    raise exception '신고 대상이 없어졌다. none으로만 처리한다: %', report_input
      using hint = '아무것도 바꾸지 않았다.';
  end if;

  if act = 'hide' then
    if rep.target_type = 'user' then
      raise exception '사용자 신고는 가릴 수 없다(none 또는 restrict): %', report_input
        using hint = '아무것도 바꾸지 않았다.';
    end if;
    if target_hidden then
      raise exception '이미 가려진 대상이다. none으로 처리한다: %', report_input
        using hint = '아무것도 바꾸지 않았다.';
    end if;

    if rep.target_type = 'message' then
      update public.messages set hidden_by = admin_id where id = rep.target_id;
    else
      update public.reviews set hidden = true where id = rep.target_id;
    end if;
    changed := rep.target_id;
  elsif act = 'restrict' then
    select u.role into owner_role from public.users u where u.id = owner_id;
    if owner_role is distinct from 'student' and owner_role is distinct from 'trainer' then
      raise exception '이용 제한은 학생·트레이너에게만 한다(대상 작성자가 %): %', owner_role, report_input
        using hint = '아무것도 바꾸지 않았다.';
    end if;
    if exists (
      select 1
      from public.user_restrictions ur
      where ur.user_id = owner_id
        and ur.lifted_at is null
    ) then
      raise exception '대상 작성자가 이미 이용 제한 중이다. none으로 처리한다: %', report_input
        using hint = '아무것도 바꾸지 않았다.';
    end if;

    insert into public.user_restrictions (user_id, reason, restricted_by)
    values (owner_id, restrict_reason, admin_id);
    changed := owner_id;
  end if;

  update public.reports
  set status = 'resolved', handled_by = admin_id
  where id = rep.id;

  perform set_config('vocals_result.changed_id', coalesce(changed::text, ''), true);
end
$report_resolve$;

select
  r.id as report_id,
  r.status,
  btrim(current_setting('vocals.action')) as action,
  nullif(current_setting('vocals_result.changed_id'), '')::uuid as changed_id
from public.reports r
where r.id = btrim(current_setting('vocals.report_id'))::uuid;
