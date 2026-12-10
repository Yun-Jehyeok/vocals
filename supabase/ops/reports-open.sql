-- 파일럿 운영: 열린 신고 조회 (이슈 #80 조건 16, ADM-04, ADM-07)
-- 열린(open) 신고를 오래된 순으로 보여 준다. 신고 한 건마다 신고된 대상 한 건만 보여 준다:
--   메시지: 방 종류(room_type)·kind·body·사진 있는지·가려졌는지 / 후기: body·hidden / 사용자: 닉네임·역할
--   대상 작성자(사용자 신고면 그 사용자)의 user id·닉네임·역할, 지금 이용 제한 중인지, 대상이 없어졌는지
-- 신고된 메시지 밖의 대화 내용(앞뒤 메시지)과 신고자의 닉네임은 보여 주지 않는다(신고자는 id만).
-- 사진은 있는지만 보여 준다(주소는 보여 주지 않는다).
-- 입력: 없음. DB를 바꾸지 않는다.
-- 다음 단계: 처리할 신고의 report_id를 report-resolve.sql의 입력으로 쓴다(supabase/ops/README.md).

with target as (
  select
    r.id as report_id,
    m.id is not null or rv.id is not null or tu.id is not null as target_exists,
    cr.type as room_type,
    m.kind as message_kind,
    case r.target_type
      when 'message' then m.body
      when 'review' then rv.body
    end as body,
    case when r.target_type = 'message' and m.id is not null then m.image_url is not null end as has_image,
    case r.target_type
      when 'message' then case when m.id is not null then m.hidden_by is not null end
      when 'review' then rv.hidden
    end as hidden,
    case r.target_type
      when 'message' then m.sender_id
      when 'review' then rv.student_id
      else tu.id
    end as owner_id
  from public.reports r
  left join public.messages m on r.target_type = 'message' and m.id = r.target_id
  left join public.chat_rooms cr on cr.id = m.room_id
  left join public.reviews rv on r.target_type = 'review' and rv.id = r.target_id
  left join public.users tu on r.target_type = 'user' and tu.id = r.target_id
  where r.status = 'open'
)
select
  r.id as report_id,
  r.reporter_id,
  r.target_type,
  r.target_id,
  r.reason,
  r.created_at as reported_at,
  t.room_type,
  t.message_kind,
  t.body,
  t.has_image,
  t.hidden,
  t.owner_id,
  ou.nickname as owner_nickname,
  ou.role as owner_role,
  case
    when t.owner_id is not null then exists (
      select 1
      from public.user_restrictions ur
      where ur.user_id = t.owner_id
        and ur.lifted_at is null
    )
  end as owner_restricted,
  not t.target_exists as target_missing
from public.reports r
join target t on t.report_id = r.id
left join public.users ou on ou.id = t.owner_id
order by r.created_at, r.id;
