-- MYK9-3211: give the health check dispatches time to finish.
--
-- pg_net drops a request after 5 seconds by default. cron-health-check takes 2.5 s at the median
-- but 5 s at p95 and 7 s at worst, so successful runs were recorded in net._http_response as
-- timeouts. All three dispatchers (continuous job, nightly job, Run now) now wait 30 seconds.
-- Nothing else changes: same URL, headers and body, and each job keeps its schedule and active flag.
--
-- Rollback: re-run the same statements without the timeout_milliseconds argument.

begin;

create or replace function public.run_system_health_check_now()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  edge_function_base_url text;
  service_role_key text;
  health_cron_secret text;
  request_id bigint;
  run_token uuid := gen_random_uuid();
begin
  if not public.is_site_admin() then
    raise exception 'Not authorized to run system health checks'
      using errcode = '42501';
  end if;

  select decrypted_secret into edge_function_base_url
  from vault.decrypted_secrets
  where name = 'edge_function_base_url';

  select decrypted_secret into service_role_key
  from vault.decrypted_secrets
  where name = 'service_role_key';

  select decrypted_secret into health_cron_secret
  from vault.decrypted_secrets
  where name = 'health_cron_secret';

  if nullif(edge_function_base_url, '') is null
     or nullif(service_role_key, '') is null
     or nullif(health_cron_secret, '') is null then
    raise exception 'Health check trigger is not configured';
  end if;

  select net.http_post(
    url := edge_function_base_url || '/cron-health-check',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || service_role_key,
      'x-function-secret', health_cron_secret,
      'x-health-check-mode', 'full',
      'x-health-run-token', run_token::text
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  ) into request_id;

  return jsonb_build_object('request_id', request_id, 'run_token', run_token);
end;
$$;

-- Same grants as 20260804161000; CREATE OR REPLACE keeps them, restated as the explicit decision.
revoke all on function public.run_system_health_check_now() from public;
revoke all on function public.run_system_health_check_now() from anon;
grant execute on function public.run_system_health_check_now() to authenticated;
grant execute on function public.run_system_health_check_now() to service_role;

-- cron.alter_job (not unschedule/schedule) so a paused or re-timed job stays that way.
select cron.alter_job(jobid, command := $daily_health_check$
  do $health_check$
  declare
    edge_function_base_url text;
    service_role_key text;
    health_cron_secret text;
  begin
    select decrypted_secret into edge_function_base_url
    from vault.decrypted_secrets where name = 'edge_function_base_url';
    select decrypted_secret into service_role_key
    from vault.decrypted_secrets where name = 'service_role_key';
    select decrypted_secret into health_cron_secret
    from vault.decrypted_secrets where name = 'health_cron_secret';
    perform net.http_post(
      url := edge_function_base_url || '/cron-health-check',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || service_role_key,
        'x-function-secret', health_cron_secret,
        'x-health-check-mode', 'full'
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 30000
    );
  end
  $health_check$;
  $daily_health_check$)
from cron.job
where jobname = 'daily-health-check';

select cron.alter_job(jobid, command := $continuous_health_check$
  do $health_check$
  declare
    edge_function_base_url text;
    service_role_key text;
    health_cron_secret text;
  begin
    select decrypted_secret into edge_function_base_url
    from vault.decrypted_secrets where name = 'edge_function_base_url';
    select decrypted_secret into service_role_key
    from vault.decrypted_secrets where name = 'service_role_key';
    select decrypted_secret into health_cron_secret
    from vault.decrypted_secrets where name = 'health_cron_secret';
    perform net.http_post(
      url := edge_function_base_url || '/cron-health-check',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || service_role_key,
        'x-function-secret', health_cron_secret,
        'x-health-check-mode', 'continuous'
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 30000
    );
  end
  $health_check$;
  $continuous_health_check$)
from cron.job
where jobname = 'continuous-health-check';

commit;
