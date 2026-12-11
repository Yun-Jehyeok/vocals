-- 이슈 #85: 푸시 알림 — notification_pushes(푸시 처리 표시), homework_created 알림 행 트리거
--
-- 근거: NOTI-01, NOTI-02, HW-01, HW-03, docs/erd.md 8장 "정한 type과 payload"·"푸시 보내기",
--   docs/tech-stack.md 3.6, 팀장 결정 2026-12-11 #85 (1)(3)(docs/decisions.md)
--
-- 바꾸는 것
--   1) 새 테이블 notification_pushes: 푸시 보내기를 처리한 알림의 표시. 한 알림에 한 줄(notification_id가 PK이자
--      notifications FK). 줄이 있으면 다시 보내지 않는다. 받을 기기가 없거나 Expo가 거절해도 줄을 남긴다.
--      서버(서버 함수, service_role)만 쓰고 읽는다: RLS를 켜고 클라이언트 정책·권한을 두지 않는다.
--      알림 행을 지우면(테스트 프로젝트 정리·심사원 계정 정리) 표시도 함께 지운다(on delete cascade).
--   2) 보낼 알림 찾기(만든 지 10분 안)를 위한 notifications(created_at) 인덱스.
--   3) homework_targets insert 뒤 트리거가 그 줄의 학생에게 notifications 한 줄을 만든다:
--      type 'homework_created', payload {"homework_id": …}. (숙제, 학생)은 하나라(homework_targets 고유 제약)
--      대상 연결을 다시 시도해도 알림이 둘이 되지 않는다. 거절된 insert는 알림도 함께 되돌린다.
-- 만들지 않는 것
--   - push_tokens 스키마·권한 변경(쓰기는 서버 함수 register-push-token·unregister-push-token만, 읽기는 본인 줄만 그대로).
--   - 이미 있는 숙제 대상의 homework_created 한 번 채우기(지난 숙제에 새 알림이 생기지 않게).
--   - pg_cron·pg_net(docs/tech-stack.md 3.6). 푸시 보내기는 서버 함수가 한다.

-- ---------------------------------------------------------------------------
-- 1) notification_pushes (NOTI-02)
-- ---------------------------------------------------------------------------

create table public.notification_pushes (
  notification_id uuid primary key references public.notifications (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.notification_pushes enable row level security;

-- 클라이언트 역할에는 아무 권한도 주지 않는다(정책도 없다). service_role은 명시해서 준다(#59).
revoke all on table public.notification_pushes from anon, authenticated;
grant all on table public.notification_pushes to service_role;

-- ---------------------------------------------------------------------------
-- 2) 보낼 알림 찾기 (NOTI-02): created_at이 now() - 10분 뒤인 알림
-- ---------------------------------------------------------------------------

create index notifications_created_at_idx on public.notifications (created_at);

-- ---------------------------------------------------------------------------
-- 3) homework_created 알림 행 (NOTI-02, HW-01, HW-03)
-- 클라이언트(트레이너)가 homework_targets를 넣으므로, notifications에 쓰지 못하는 역할에서도 돌도록 security definer.
-- ---------------------------------------------------------------------------

create function private.homework_targets_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, type, payload)
  values (
    new.student_id,
    'homework_created',
    jsonb_build_object('homework_id', new.homework_id)
  );
  return null;
end
$$;

create trigger homework_targets_after_insert
after insert on public.homework_targets
for each row execute function private.homework_targets_after_insert();

-- 기존 규칙: 트리거 함수는 아무 역할에도 실행 권한을 주지 않는다.
revoke all on function private.homework_targets_after_insert()
from public, anon, authenticated, service_role;
