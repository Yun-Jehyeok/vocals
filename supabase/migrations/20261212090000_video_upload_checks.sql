-- 영상 업로드·재생(Mux) DB 검사 (docs/erd.md 5장 "업로드·재생"·"DB 제약", 이슈 #76, 팀장 결정 2026-12-11 #76 (6)(9))
--
-- 바꾸는 것
--   1) homework_videos: 숙제에는 그 숙제 트레이너가 올린 example·ready 영상만 붙인다(HW-05). 보관함에서 숨긴 ready 영상은 붙는다.
--      검사는 트리거(private.homework_videos_before_write)라 새로 붙일 때만 걸린다. 이미 있는 행은 그대로 둔다(erd 5장).
--   2) submissions.question: 비었거나(null), 앞뒤 공백이 없고 비어 있지 않은 500자 이하 글이다(HW-13).
--      이미 있는 행은 검사하지 않는다(not valid). 새로 넣거나 고치는 행에만 걸린다.
-- 만들지 않는 것
--   - 새 컬럼·테이블. Mux 자산 ID는 저장하지 않고 storage_key(signed 재생 ID)만 쓴다(팀장 결정 #76 (2)).
--   - videos 행 만들기·상태 바꾸기는 서버 함수(create-video-upload, mux-webhook)가 service_role로 한다(기존 권한 그대로).

-- ---------------------------------------------------------------------------
-- 1) homework_videos: ready 예시 영상만 (HW-05)
-- 함수 본문만 바꾼다. 트리거·실행 권한(아무 역할에도 주지 않음, 20261121210000)은 그대로다.
-- ---------------------------------------------------------------------------

create or replace function private.homework_videos_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.homeworks h
    join public.videos v on v.owner_id = h.trainer_id
    where h.id = new.homework_id
      and v.id = new.video_id
      and v.purpose = 'example'
      and v.upload_status = 'ready'
  ) then
    raise exception '숙제에는 그 숙제 트레이너가 올린, 업로드가 끝난 예시 영상만 붙인다'
      using errcode = 'check_violation';
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- 2) submissions.question (HW-13)
-- 앞뒤 공백은 [[:space:]](공백·탭·줄바꿈 등)로 본다. 앱은 앞뒤 공백을 지우고 비면 null로 보낸다(팀장 결정 #76 (9)).
-- ---------------------------------------------------------------------------

alter table public.submissions
  add constraint submissions_question_check check (
    question is null
    or (
      char_length(question) between 1 and 500
      and question !~ '^[[:space:]]'
      and question !~ '[[:space:]]$'
    )
  ) not valid;
