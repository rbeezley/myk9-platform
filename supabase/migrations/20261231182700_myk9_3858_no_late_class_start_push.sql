-- MYK9-3858: no "Class Starting" push for a class that started while the
-- device was offline.
--
-- Writes queued offline upload one by one when the device reconnects, and the
-- first one that moves a class to in_progress fired "Class Starting" hours
-- after the fact. Every upload now carries how long it waited in the device's
-- queue (header x-myk9-queued-ms, @myk9/replication). PostgREST exposes the
-- request's headers to the transaction, so the trigger reads the age of the
-- write that caused the transition: a hand start, a class write through
-- ringside_update_class, or a score that derived the status.
--
-- No header (an older app, a server-side write) or an unreadable one sends as
-- before: a late alert is better than losing every live one.
--
-- Body is 20260703122000's plus the age check.

begin;

create or replace function public.notify_class_status_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  edge_function_base_url text;
  webhook_secret text;
  queued_ms text;
begin
  -- Never let a bad header abort the score save that fired this.
  begin
    queued_ms :=
      nullif(current_setting('request.headers', true), '')::json ->> 'x-myk9-queued-ms';
  exception when others then
    queued_ms := null;
  end;

  -- 3 minutes, the same cut-off as the per-dog alerts (ringAlertFreshness.ts).
  if queued_ms ~ '^[0-9]{1,15}$' then
    if queued_ms::bigint > 180000 then
      return new;
    end if;
  end if;

  select decrypted_secret
  into edge_function_base_url
  from vault.decrypted_secrets
  where name = 'edge_function_base_url';

  select decrypted_secret
  into webhook_secret
  from vault.decrypted_secrets
  where name = 'push_webhook_secret';

  if nullif(edge_function_base_url, '') is null
    or nullif(webhook_secret, '') is null
  then
    raise notice 'notify_class_status_push skipped because edge function config is not set';
    return new;
  end if;

  perform net.http_post(
    url := edge_function_base_url || '/push-trigger-class-status',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || webhook_secret
    ),
    body := jsonb_build_object(
      'type', 'UPDATE',
      'table', 'classes',
      'record', jsonb_build_object(
        'id', new.id,
        'name', new.name,
        'status', new.status
      ),
      'old_record', jsonb_build_object(
        'id', old.id,
        'status', old.status
      )
    )
  );

  return new;
end;
$$;

revoke all on function public.notify_class_status_push() from public, anon, authenticated;

commit;
