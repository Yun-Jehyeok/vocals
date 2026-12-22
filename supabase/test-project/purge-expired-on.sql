-- "보관 기간 뒤 삭제 배치 켜기" (이슈 #172, AUTH-08, HW-14).
-- 테스트 프로젝트 vocals-test에만 PM이 SQL Editor에서 적용한다. 운영 프로젝트·로컬 DB·CI는 이 파일을 쓰지 않는다
--   (운영 DB의 예약 작업은 운영 프로젝트를 만들 때 PM 승인 뒤에 따로 한다).
-- 쓰는 순서는 supabase/README.md "보관 기간 뒤 삭제 배치 (#172)": 마이그레이션 → purge-expired 배포(JWT 검사 끔) →
--   함수 비밀값 확인 → 이 파일 → 확인.
--
-- 하는 일
--   1) 입력 두 개를 읽는다. 값은 파일에 두지 않고, PM이 이 파일 맨 앞에 두 줄을 붙여 같은 Run으로 실행한다
--      (README의 두 줄. 함수 주소 vocals.purge_expired_url, 함수 비밀값 CRON_SECRET과 같은 값 vocals.cron_secret —
--      예약 푸시(#149)와 같은 입력 이름·같은 값). 없거나 비면 아무것도 바꾸지 않고 멈춘다.
--   2) pg_cron·pg_net 확장이 켜져 있는지 본다. 꺼져 있으면 켜는 방법을 알려 주고 아무것도 바꾸지 않고 멈춘다.
--   3) Vault 비밀 두 개(vocals_purge_expired_url, vocals_purge_expired_cron_secret)를 만든다. 이미 있으면 새 값으로 바꾼다.
--      예약 푸시(#149)의 작업·Vault 비밀은 건드리지 않는다.
--   4) 작업 vocals-purge-expired를 매일 04:00 KST(pg_cron은 UTC라 0 19 * * *, 결정 D5)로 등록한다. 같은 이름이면
--      pg_cron이 바꾼다(작업 하나). 작업 명령은 실행할 때마다 vault.decrypted_secrets에서 주소·비밀값을 읽어
--      net.http_post로 함수를 부른다(본문 {}, Authorization Bearer, 150초). 명령 글에는 주소·비밀값이 없다.
-- 결과: 작업 이름·주기 한 줄. 비밀값은 보여 주지 않는다.
-- 두 번 실행해도 작업과 비밀은 하나씩이다. 끄기는 purge-expired-off.sql.
-- 바꾸기는 DO 블록 하나라서 중간에 실패하면 아무것도 바뀌지 않는다.

do $on172$
declare
  url text := nullif(btrim(coalesce(current_setting('vocals.purge_expired_url', true), '')), '');
  secret text := nullif(coalesce(current_setting('vocals.cron_secret', true), ''), '');
  existing uuid;
begin
  -- 입력 확인(아무것도 바꾸기 전에) ------------------------------------------
  if url is null or secret is null then
    raise exception '입력 두 줄(vocals.purge_expired_url, vocals.cron_secret)이 없거나 비었습니다. supabase/README.md "보관 기간 뒤 삭제 배치 (#172)"대로 이 파일 맨 앞에 붙여 함께 실행하세요. 아무것도 바꾸지 않았습니다.';
  end if;
  if url not like 'https://%/functions/v1/purge-expired' then
    raise exception 'vocals.purge_expired_url은 https://로 시작하고 /functions/v1/purge-expired로 끝나야 합니다. 아무것도 바꾸지 않았습니다.';
  end if;

  -- 확장 확인 ------------------------------------------------------------------
  if not exists (select 1 from pg_extension where extname = 'pg_cron')
     or not exists (select 1 from pg_extension where extname = 'pg_net') then
    raise exception 'pg_cron·pg_net 확장이 켜져 있지 않습니다. 대시보드 Database → Extensions에서 pg_cron과 pg_net을 켠 뒤 다시 실행하세요. 아무것도 바꾸지 않았습니다.';
  end if;

  -- Vault 비밀 두 개(있으면 바꾸고 없으면 만든다) --------------------------------
  select id into existing from vault.secrets where name = 'vocals_purge_expired_url';
  if existing is null then
    perform vault.create_secret(url, 'vocals_purge_expired_url', 'purge-expired 함수 주소 (#172)');
  else
    perform vault.update_secret(existing, url);
  end if;

  existing := null;
  select id into existing from vault.secrets where name = 'vocals_purge_expired_cron_secret';
  if existing is null then
    perform vault.create_secret(secret, 'vocals_purge_expired_cron_secret', 'purge-expired 함수 비밀값 CRON_SECRET (#172)');
  else
    perform vault.update_secret(existing, secret);
  end if;

  -- 작업(같은 이름이면 pg_cron이 바꾼다) -----------------------------------------
  perform cron.schedule('vocals-purge-expired', '0 19 * * *', $cmd$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'vocals_purge_expired_url'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'vocals_purge_expired_cron_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 150000
    )
  $cmd$);
end
$on172$;

select jobname, schedule from cron.job where jobname = 'vocals-purge-expired';
