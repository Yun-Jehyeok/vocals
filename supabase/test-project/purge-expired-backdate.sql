-- 테스트 프로젝트 전용 — 다음 삭제 배치 실행에서 되돌릴 수 없는 삭제로 이어진다. 운영 DB에는 절대 쓰지 않는다.
-- "삭제 배치 확인용 삭제일 앞당기기" (이슈 #172 완료 조건 15, AUTH-08, docs/tech-stack.md 3.2 ⑤).
-- 지워도 되는 탈퇴 테스트 계정 하나의 삭제일(user_account_records.purge_after)과 그 사람이 올린 모든 영상의
--   삭제일(videos.purge_after)을 지금보다 이르게 바꾼다. 실제 삭제는 하지 않는다 — 다음 purge-expired 실행이 한다.
-- 입력: PM이 이 파일 맨 앞에 한 줄을 붙여 같은 Run으로 실행한다(supabase/README.md "보관 기간 뒤 삭제 배치 (#172)").
--   set local vocals.purge_backdate_user_id = '<사용자 id>';
-- 그 사용자가 탈퇴(withdrawn)했고 운영자가 아니고 user_account_records 행이 있을 때만 바꾼다. 입력이 없거나 비었거나
--   uuid가 아니거나, 사용자가 없거나 active·운영자이거나 기록 행이 없으면 아무것도 바꾸지 않고 멈춘다.
-- 다른 칸·다른 사람은 바꾸지 않는다. 두 번 실행해도 된다.
-- 결제·환불 행이 이어진 계정은 앞당겨도 배치가 건너뛴다(결정 D4).

do $backdate172$
declare
  raw text := btrim(coalesce(current_setting('vocals.purge_backdate_user_id', true), ''));
  target uuid;
  found_status text;
  found_role text;
  earlier timestamptz := now() - interval '1 minute';
begin
  if raw = '' then
    raise exception '입력 한 줄(vocals.purge_backdate_user_id)이 없거나 비었습니다. 이 파일 맨 앞에 붙여 함께 실행하세요. 아무것도 바꾸지 않았습니다.';
  end if;
  if raw !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'vocals.purge_backdate_user_id가 사용자 id(uuid) 모양이 아닙니다. 아무것도 바꾸지 않았습니다.';
  end if;
  target := raw::uuid;

  select u.status::text, u.role::text into found_status, found_role
    from public.users u
   where u.id = target
   for update;
  if not found then
    raise exception '그 id의 사용자가 없습니다. 아무것도 바꾸지 않았습니다.';
  end if;
  if found_status <> 'withdrawn' then
    raise exception '탈퇴(withdrawn)한 사용자가 아닙니다. 앱에서 먼저 탈퇴하세요. 아무것도 바꾸지 않았습니다.';
  end if;
  if found_role = 'admin' then
    raise exception '운영자 계정은 삭제 배치 대상이 아닙니다. 아무것도 바꾸지 않았습니다.';
  end if;
  if not exists (select 1 from public.user_account_records r where r.user_id = target) then
    raise exception '그 사용자의 user_account_records 행이 없습니다(앱 탈퇴로 만들어집니다). 아무것도 바꾸지 않았습니다.';
  end if;

  update public.user_account_records
     set purge_after = earlier
   where user_id = target
     and (purge_after is null or purge_after > earlier);

  update public.videos
     set purge_after = earlier
   where owner_id = target
     and (purge_after is null or purge_after > earlier);
end
$backdate172$;
