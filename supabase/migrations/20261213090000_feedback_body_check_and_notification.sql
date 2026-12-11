-- 트레이너 피드백 DB 검사와 feedback_added 알림 행 (docs/erd.md 5장 "DB 제약"·"피드백", 8장 feedback_added,
-- 이슈 #83, 팀장 결정 2026-12-11 #83 (1)(4))
--
-- 바꾸는 것
--   1) feedback_comments.body: 앞뒤 공백이 없고 1~1000자(유니코드 코드 포인트, char_length)다(HW-10).
--      앞뒤 공백은 String.prototype.trim이 지우는 공백과 같다(users_nickname_check와 같은 문자 묶음).
--      앱은 @vocals/shared normalizeFeedbackBody로 지운 뒤 보낸다.
--      이미 있는 행은 검사하지 않는다(not valid). 새로 넣는 행에만 걸린다(고치기는 권한이 없다).
--   2) feedback_comments insert 뒤 트리거가 그 제출의 학생에게 notifications 한 줄을 만든다(NOTI-02):
--      type 'feedback_added', payload {"submission_id": …}. 그 학생에게 같은 제출의 읽지 않은(read_at null)
--      feedback_added가 이미 있으면 만들지 않는다(코멘트 여러 개 = 알림 하나).
-- 만들지 않는 것
--   - 새 테이블·컬럼·enum. 푸시 보내기는 #85.
--   - 읽음 처리 권한: 기존 권한(authenticated update(read_at), notifications_update_read 정책)을 그대로 쓴다.

-- ---------------------------------------------------------------------------
-- 1) feedback_comments.body (HW-10)
-- ---------------------------------------------------------------------------

alter table public.feedback_comments
  add constraint feedback_comments_body_length_check check (
    char_length(body) between 1 and 1000
    and body !~ '^[\s   -     　﻿]'
    and body !~ '[\s   -     　﻿]$'
  ) not valid;

-- ---------------------------------------------------------------------------
-- 2) feedback_added 알림 행 (NOTI-02)
-- 클라이언트는 notifications에 쓰지 못하므로(서버만 만든다) security definer로 만든다.
-- 같은 제출에 코멘트가 동시에 달려도 알림이 하나만 생기도록 제출마다 트랜잭션 잠금을 잡는다.
-- ---------------------------------------------------------------------------

create function private.feedback_comments_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_student_id uuid;
begin
  select s.student_id
  into target_student_id
  from public.submissions s
  where s.id = new.submission_id;

  if target_student_id is null then
    return null;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('feedback_added:' || new.submission_id::text, 0));

  if not exists (
    select 1
    from public.notifications n
    where n.user_id = target_student_id
      and n.type = 'feedback_added'
      and n.read_at is null
      and n.payload ->> 'submission_id' = new.submission_id::text
  ) then
    insert into public.notifications (user_id, type, payload)
    values (
      target_student_id,
      'feedback_added',
      jsonb_build_object('submission_id', new.submission_id)
    );
  end if;

  return null;
end
$$;

create trigger feedback_comments_after_insert
after insert on public.feedback_comments
for each row execute function private.feedback_comments_after_insert();

-- 기존 규칙: 트리거 함수는 아무 역할에도 실행 권한을 주지 않는다.
revoke all on function private.feedback_comments_after_insert()
from public, anon, authenticated, service_role;
