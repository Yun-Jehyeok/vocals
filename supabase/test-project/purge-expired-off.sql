-- "보관 기간 뒤 삭제 배치 끄기" (이슈 #172, AUTH-08). 테스트 프로젝트 vocals-test에만 PM이 적용한다.
-- purge-expired-on.sql이 만든 것만 지운다: 작업 vocals-purge-expired, Vault 비밀 두 개
--   (vocals_purge_expired_url, vocals_purge_expired_cron_secret). 확장(pg_cron·pg_net)·함수·함수 비밀값·
--   예약 푸시(#149)의 작업과 Vault 비밀·이미 지운 데이터는 그대로다. 이미 없으면(확장이 꺼져 있어도) 아무것도 하지 않고
--   오류 없이 끝난다.
-- 쓰는 순서는 supabase/README.md "보관 기간 뒤 삭제 배치 (#172)".

do $off172$
declare
  job record;
begin
  if to_regclass('cron.job') is not null then
    for job in select jobid from cron.job where jobname = 'vocals-purge-expired' loop
      perform cron.unschedule(job.jobid);
    end loop;
  end if;

  if to_regclass('vault.secrets') is not null then
    delete from vault.secrets where name in ('vocals_purge_expired_url', 'vocals_purge_expired_cron_secret');
  end if;
end
$off172$;
