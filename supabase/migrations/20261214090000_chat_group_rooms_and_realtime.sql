-- 이슈 #84: 채팅 — 단체 채팅방 만들기·들어가기·ticket_ended, 참여 행 검사, 한 번 채우기, messages 실시간 발행
--
-- 근거: CHAT-01, CHAT-02, CHAT-03, CHAT-04, CHAT-06, DM-01, PLT-03, docs/erd.md 7장 "채팅 서버 쪽 동작",
--   팀장 결정 2026-12-11 #84 (1)(2)(7)(docs/decisions.md)
--
-- 바꾸는 것
--   1) private.chat_members_before_write: 단체 채팅방에 들어오는 학생의 "그 트레이너의 끝나지 않은 수강권"을
--      상품(lesson_products)이 아니라 수강 관계(enrollment_id)의 트레이너·학생으로 찾는다.
--      상품 없는 파일럿 수강권(#82) 학생도 들어간다. 나머지 검사는 그대로다.
--   2) tickets after insert / after update of status 트리거(security definer):
--      - 끝나지 않은(waiting_schedule·active) 수강권이 새로 생기면 그 트레이너의 단체 채팅방이 없으면 만들고
--        (트레이너 admin 참여 행 포함), 학생을 member로 넣는다. 학생 참여 행이 있으면: 참여 중이면 그대로,
--        self·ticket_ended로 나갔으면 다시 들어오기(joined_at 새로, left_at·left_reason 비움), kicked면 그대로.
--      - status가 ended로 바뀌고 그 학생에게 그 트레이너의 끝나지 않은 수강권이 하나도 없으면
--        참여 중인 그 학생 행을 left_at = now(), left_reason = ticket_ended로 바꾼다. 이미 나간 행은 그대로.
--      수강권이 바뀌는 모든 경로(출결 차감 #73, 발급 #82, 결제·만료·환불)에 걸린다.
--   3) 한 번 채우기: 이미 끝나지 않은 수강권이 있는 트레이너의 방·admin 행과 학생 참여 행(없을 때만).
--      참여 행이 이미 있는 학생(나간 행 포함)은 건드리지 않는다.
--   4) messages를 supabase_realtime 발행에 넣는다(발행이 있을 때만. 로컬 PGlite·발행 없는 DB에서는 건너뛴다).
--      참여·차단·신고 표는 넣지 않는다.
-- 만들지 않는 것: 새 테이블·컬럼·enum, RLS 정책 변경, notifications 행(결정 (6)).
-- private 함수는 enrollments를 직접 읽지 않고 private.enrollment_trainer_id·enrollment_student_id를 쓴다.

-- ---------------------------------------------------------------------------
-- 판정 함수: 그 트레이너와 학생 사이의 끝나지 않은 수강권이 있는가 (CHAT-02, CHAT-03, AUTH-09)
-- 트리거 안에서만 쓴다(아무 역할에도 실행 권한을 주지 않는다).
-- ---------------------------------------------------------------------------

create function private.has_open_ticket_between(target_trainer_id uuid, target_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tickets t
    where t.status in ('waiting_schedule', 'active')
      and private.enrollment_trainer_id(t.enrollment_id) = target_trainer_id
      and private.enrollment_student_id(t.enrollment_id) = target_student_id
  )
$$;

-- ---------------------------------------------------------------------------
-- 1) 참여 행 검사 (CHAT-02, CHAT-03, CHAT-06, DM-01, DM-03). "끝나지 않은 수강권" 조건만 바꾼다.
-- 함수 실행 권한은 create or replace가 그대로 둔다(트리거 함수는 아무 역할에도 주지 않는다).
-- ---------------------------------------------------------------------------

create or replace function private.chat_members_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_type public.chat_rooms_type;
  room_trainer_id uuid;
  entering boolean := new.left_at is null and (tg_op = 'INSERT' or old.left_at is not null);
  other_user_id uuid;
  other_count integer;
begin
  select r.type, r.trainer_id into room_type, room_trainer_id
  from public.chat_rooms r
  where r.id = new.room_id
  for no key update;

  -- 없는 방은 FK가 막는다
  if room_type is null then
    return new;
  end if;

  if room_type = 'group' then
    if new.user_id = room_trainer_id then
      if new.member_role <> 'admin' then
        raise exception '단체 채팅방의 트레이너는 admin이다'
          using errcode = 'check_violation';
      end if;
      return new;
    end if;

    if new.member_role <> 'member' then
      raise exception '단체 채팅방의 admin은 그 방의 트레이너뿐이다'
        using errcode = 'check_violation';
    end if;

    -- 그 방의 트레이너가 아닌 참여자는 학생이다. 나간 줄(left_at 있음)에도 건다(다른 트레이너·운영자 불가).
    if private.user_role(new.user_id) is distinct from 'student' then
      raise exception '단체 채팅방의 참여자는 그 방의 트레이너와 학생뿐이다'
        using errcode = 'check_violation';
    end if;

    -- #84: 상품이 아니라 수강 관계의 트레이너·학생으로 본다(상품 없는 파일럿 수강권도 들어간다)
    if entering and not private.has_open_ticket_between(room_trainer_id, new.user_id) then
      raise exception '단체 채팅방에 들어오는 학생은 그 트레이너의 끝나지 않은 수강권이 있어야 한다'
        using errcode = 'check_violation';
    end if;

    return new;
  end if;

  -- 1:1 대화
  if new.member_role <> 'member' then
    raise exception '1:1 대화의 두 사람은 member다'
      using errcode = 'check_violation';
  end if;

  if tg_op = 'UPDATE'
    and new.room_id = old.room_id
    and new.user_id = old.user_id
  then
    return new;
  end if;

  select count(*)::integer, min(m.user_id::text)::uuid
  into other_count, other_user_id
  from public.chat_members m
  where m.room_id = new.room_id
    and m.user_id <> new.user_id;

  if other_count >= 2 then
    raise exception '1:1 대화는 두 사람까지다'
      using errcode = 'check_violation';
  end if;

  if other_count = 1 then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(
        'chat_members:direct:'
          || least(new.user_id, other_user_id)::text
          || ':'
          || greatest(new.user_id, other_user_id)::text,
        0
      )
    );
    if exists (
      select 1
      from public.chat_rooms r
      join public.chat_members a on a.room_id = r.id and a.user_id = new.user_id
      join public.chat_members b on b.room_id = r.id and b.user_id = other_user_id
      where r.type = 'direct'
        and r.id <> new.room_id
    ) then
      raise exception '같은 두 사람의 1:1 대화는 하나다'
        using errcode = 'unique_violation';
    end if;
  end if;

  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- 2) 단체 채팅방 들어가기 (CHAT-01, CHAT-02, CHAT-03, CHAT-06)
-- 그 트레이너의 방이 없으면 만들고(admin 행 포함) 학생을 넣거나 다시 들어오게 한다. kicked는 그대로.
-- 같은 트레이너의 첫 수강권이 동시에 생겨도 방이 하나만 생기게 트레이너마다 트랜잭션 잠금을 잡는다
-- (chat_rooms_trainer_id_key도 막는다).
-- ---------------------------------------------------------------------------

create function private.enter_group_chat_room(target_trainer_id uuid, target_student_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  group_room_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('chat_rooms:group:' || target_trainer_id::text, 0)
  );

  select r.id into group_room_id
  from public.chat_rooms r
  where r.type = 'group'
    and r.trainer_id = target_trainer_id;

  if group_room_id is null then
    insert into public.chat_rooms (type, trainer_id)
    values ('group', target_trainer_id)
    returning id into group_room_id;
  end if;

  insert into public.chat_members (room_id, user_id, member_role)
  values (group_room_id, target_trainer_id, 'admin')
  on conflict (room_id, user_id) do nothing;

  insert into public.chat_members (room_id, user_id, member_role)
  values (group_room_id, target_student_id, 'member')
  on conflict (room_id, user_id) do update
    set joined_at = now(),
        left_at = null,
        left_reason = null
    where public.chat_members.left_reason in ('self', 'ticket_ended');
end
$$;

-- tickets 트리거 (CHAT-01, CHAT-03). 수강권 쓰기 권한과 관계없이 같아야 하므로 security definer로 쓴다.
create function private.tickets_after_write_chat()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  ticket_trainer_id uuid := private.enrollment_trainer_id(new.enrollment_id);
  ticket_student_id uuid := private.enrollment_student_id(new.enrollment_id);
begin
  if ticket_trainer_id is null or ticket_student_id is null then
    return null;
  end if;

  if tg_op = 'INSERT' then
    if new.status in ('waiting_schedule', 'active') then
      perform private.enter_group_chat_room(ticket_trainer_id, ticket_student_id);
    end if;
    return null;
  end if;

  -- after update of status: 끝나는 순간에만 본다(ended가 아닌 상태로 되돌아가는 일은 없다, erd 3장)
  if new.status = 'ended' and old.status is distinct from 'ended' then
    -- 입장 경로(enter_group_chat_room)와 같은 트레이너 잠금을 잡은 뒤 판정한다(CHAT-03).
    -- 잠금 없이 보면 (1) 같은 쌍의 새 수강권 insert가 커밋 전이면 열린 수강권이 남았는데 내보내고
    -- (2) 마지막 두 수강권이 동시에 끝나면 서로 상대를 열린 것으로 보아 아무도 내보내지 않는다.
    -- 잠금 뒤의 판정은 새 문장이라 READ COMMITTED에서 앞 트랜잭션이 커밋한 결과를 본다.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('chat_rooms:group:' || ticket_trainer_id::text, 0)
    );

    if not private.has_open_ticket_between(ticket_trainer_id, ticket_student_id) then
      update public.chat_members m
      set left_at = now(),
          left_reason = 'ticket_ended'
      from public.chat_rooms r
      where r.id = m.room_id
        and r.type = 'group'
        and r.trainer_id = ticket_trainer_id
        and m.user_id = ticket_student_id
        and m.left_at is null;
    end if;
  end if;

  return null;
end
$$;

create trigger tickets_after_write_chat
after insert or update of status on public.tickets
for each row execute function private.tickets_after_write_chat();

-- 기존 규칙: 트리거와 트리거가 부르는 함수는 아무 역할에도 실행 권한을 주지 않는다.
revoke all on function
  private.has_open_ticket_between(uuid, uuid),
  private.enter_group_chat_room(uuid, uuid),
  private.tickets_after_write_chat()
from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3) 한 번 채우기 (CHAT-01, CHAT-02). 이미 있는 방·참여 행(나간 행 포함)은 건드리지 않는다.
-- ---------------------------------------------------------------------------

-- 끝나지 않은 수강권의 (트레이너, 학생) 쌍. 문장마다 다시 계산한다(앞 문장이 만든 방을 다음 문장이 본다).
insert into public.chat_rooms (type, trainer_id)
select distinct 'group'::public.chat_rooms_type, p.trainer_id
from (
  select private.enrollment_trainer_id(t.enrollment_id) as trainer_id
  from public.tickets t
  where t.status in ('waiting_schedule', 'active')
) p
where p.trainer_id is not null
on conflict (trainer_id) do nothing;

insert into public.chat_members (room_id, user_id, member_role)
select distinct r.id, r.trainer_id, 'admin'::public.chat_members_member_role
from public.chat_rooms r
join (
  select private.enrollment_trainer_id(t.enrollment_id) as trainer_id
  from public.tickets t
  where t.status in ('waiting_schedule', 'active')
) p on p.trainer_id = r.trainer_id
where r.type = 'group'
on conflict (room_id, user_id) do nothing;

insert into public.chat_members (room_id, user_id, member_role)
select distinct r.id, p.student_id, 'member'::public.chat_members_member_role
from (
  select
    private.enrollment_trainer_id(t.enrollment_id) as trainer_id,
    private.enrollment_student_id(t.enrollment_id) as student_id
  from public.tickets t
  where t.status in ('waiting_schedule', 'active')
) p
join public.chat_rooms r on r.type = 'group' and r.trainer_id = p.trainer_id
where p.student_id is not null
on conflict (room_id, user_id) do nothing;

-- ---------------------------------------------------------------------------
-- 4) 실시간 수신 (CHAT-04, DM-01, 결정 (7)). 받는 쪽은 RLS(messages_select)대로 받는다.
-- 발행이 없는 DB(로컬 PGlite)와 모든 표를 싣는 발행에서는 아무것도 하지 않는다. 다시 적용해도 오류가 없다.
-- ---------------------------------------------------------------------------

do $realtime84$
begin
  if exists (
    select 1 from pg_catalog.pg_publication p
    where p.pubname = 'supabase_realtime' and not p.puballtables
  )
  and not exists (
    select 1 from pg_catalog.pg_publication_tables pt
    where pt.pubname = 'supabase_realtime'
      and pt.schemaname = 'public'
      and pt.tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end
$realtime84$;
