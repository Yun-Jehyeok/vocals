-- 이슈 #82: 고정 일정 입력과 파일럿 수강권 발급 — 상품 없는 파일럿 무료 수강권
--
-- 근거: PLT-03, STL-06, docs/erd.md 3장 "수강권의 product_id는 파일럿 무료 수강권에서만 비어 있다"·"파일럿 수강권 발급",
--   팀장 결정 2026-12-11 #82 (2)(docs/decisions.md)
--
-- 바꾸는 것
--   - tickets.product_id: not null을 푼다. 검사 "product_id가 있거나, payment_id가 없고 price_paid = 0"을 건다.
--     파일럿 트레이너는 상품(T-04)이 없어(#79) 서버 함수 set-fixed-schedule이 상품 없이 0원 수강권을 만든다.
--   - private.tickets_before_write: 상품이 비어 있으면 "상품의 트레이너 = 수강 관계의 트레이너" 검사를 하지 않는다
--     (비교할 상품이 없다). 상품이 있으면 지금과 같다. 나머지(반 트레이너·끝난 수강권 배정·정원)는 그대로다.
-- 테이블·컬럼·enum은 더하지 않는다(이슈 #82 데이터 변경). RLS 정책·권한은 바꾸지 않는다:
--   tickets는 지금처럼 서버만 만들고(클라이언트 insert 권한 없음), 읽기 정책은 수강 관계로 판정해 상품과 상관없다.
--   금액 계산은 바꾸지 않는다(price_paid = 0, fee_rate = null은 erd 3장의 기존 결정 값).

-- ---------------------------------------------------------------------------
-- tickets.product_id (PLT-03)
-- ---------------------------------------------------------------------------

alter table public.tickets
  alter column product_id drop not null;

alter table public.tickets
  add constraint tickets_product_id_check check (
    product_id is not null or (payment_id is null and price_paid = 0)
  );

-- ---------------------------------------------------------------------------
-- 수강권 무결성 트리거 (erd 3·4장). 상품 검사만 "상품이 있을 때"로 좁힌다.
-- 함수 실행 권한은 create or replace가 그대로 둔다(트리거 함수는 아무 역할에도 주지 않는다).
-- ---------------------------------------------------------------------------

create or replace function private.tickets_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  ticket_trainer_id uuid := private.enrollment_trainer_id(new.enrollment_id);
  class_changed boolean := new.group_class_id is not null
    and (tg_op = 'INSERT' or new.group_class_id is distinct from old.group_class_id);
  class_capacity integer;
begin
  if new.product_id is not null
    and (
      tg_op = 'INSERT'
      or new.enrollment_id is distinct from old.enrollment_id
      or new.product_id is distinct from old.product_id
    )
  then
    if private.lesson_product_trainer_id(new.product_id) is distinct from ticket_trainer_id then
      raise exception '수강권의 상품은 그 수강 관계의 트레이너 것이어야 한다'
        using errcode = 'check_violation';
    end if;
  end if;

  if new.group_class_id is not null
    and (class_changed or new.enrollment_id is distinct from old.enrollment_id)
    and private.group_class_trainer_id(new.group_class_id) is distinct from ticket_trainer_id
  then
    raise exception '수강권의 그룹 반은 그 수강 관계의 트레이너 것이어야 한다'
      using errcode = 'check_violation';
  end if;

  if class_changed and tg_op = 'UPDATE' and new.status = 'ended' then
    raise exception '끝난 수강권은 반에 배정할 수 없다'
      using errcode = 'check_violation';
  end if;

  if class_changed and new.status <> 'ended' then
    -- 반 행을 잠근 뒤 센다(group_class_student_count). 정원은 그 뒤에 읽는다.
    if private.group_class_student_count(
      new.group_class_id,
      private.enrollment_student_id(new.enrollment_id)
    ) >= (
      select g.capacity from public.group_classes g where g.id = new.group_class_id
    ) then
      raise exception '반의 정원이 찼다'
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end
$$;
