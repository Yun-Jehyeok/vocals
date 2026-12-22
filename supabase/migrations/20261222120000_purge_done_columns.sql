-- 보관 기간 뒤 삭제 배치의 "삭제가 끝난 때" (이슈 #172, AUTH-08, HW-14)
-- 근거: docs/erd.md 2장 "보관 기간 뒤 삭제 배치"·5장 "보관 기한", docs/tech-stack.md 3.2.
--
-- - user_account_records.purged_at: 그 계정의 삭제(사진 폴더 → public 행 → auth soft delete)가 모두 끝난 때.
-- - videos.purged_at: 그 영상의 Mux 자산을 지운 때(영상 행·storage_key·숙제·제출 연결은 남는다).
-- 둘 다 서버(삭제 배치 서버 함수, 서버 권한 연결)만 쓴다. 두 테이블의 클라이언트 쓰기 권한은 컬럼 단위
-- (videos는 hidden_in_library만, user_account_records는 없음)라 새 컬럼에는 앱이 쓸 수 없다. 정책은 바꾸지 않는다.
-- DB는 계산·기본값·트리거 없이 넣은 값을 그대로 저장한다(purge_after와 같다).

alter table public.user_account_records add column purged_at timestamptz;
alter table public.videos add column purged_at timestamptz;

comment on column public.user_account_records.purged_at is
  '보관 기간 뒤 삭제가 끝난 때(#172). 서버만 쓴다.';
comment on column public.videos.purged_at is
  'Mux 자산을 지운 때(#172). 영상 행은 남는다. 서버만 쓴다.';
