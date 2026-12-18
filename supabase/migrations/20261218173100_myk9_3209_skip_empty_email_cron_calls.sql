-- MYK9-3209: skip the email Edge Function call when no work is waiting.
--
-- Codex's idle-database check (2026-12-18) found 72 show-change drains in a row with zero jobs and
-- 59 of 60 confirmation/reminder runs that sent nothing: up to 528 Edge Function calls a day for
-- nothing. Each of the three cron jobs now asks a cheap database question first and only calls
-- the function when the answer is yes.
--
-- Each question is a SUPERSET of what its function would act on, so a "no" never hides work:
--   entry_confirmation_work_waiting: the 'new' run's own filter: an accepted ('confirmed'),
--     armbanded, live entry with no confirmation sent, unleased and 'pending' (or an expired
--     lease), quiet for ten minutes, on a live show whose last day is not long past. A 'failed'
--     entry waits for the daily run, so it does not keep this job calling.
--   exhibitor_reminder_work_waiting: a live show starting in the next 4 days (UTC; the function
--     needs exactly two days in the show's own time zone) with an accepted entry whose reminder
--     is 'pending' or 'failed'.
--   lifecycle_drain_work_waiting: a ready, automatic job that is due and not leased or waiting on
--     retry_at (claim_due_auto_email_jobs' own predicate), or a 'held' job of the step types the
--     drain releases (HELD_STEP_TYPES in lifecycle-email-autoSend.ts).
-- The schedules are unchanged. The daily 'heritage-confirmation-emails' job is untouched.
--
-- Rollback: re-run 20261115065613 / 20261117043700 / 20261117094700's cron.schedule blocks, then
-- DROP FUNCTION private.entry_confirmation_work_waiting(), private.exhibitor_reminder_work_waiting(),
-- private.lifecycle_drain_work_waiting().

BEGIN;

CREATE OR REPLACE FUNCTION private.entry_confirmation_work_waiting()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.shows s
      JOIN public.entries e ON e.show_id = s.id
     WHERE s.status IN ('published', 'upcoming', 'in_progress')
       AND s.deleted_at IS NULL
       AND s.end_date >= (now() AT TIME ZONE 'utc')::date - 1
       AND e.entry_status = 'confirmed'
       AND e.armband IS NOT NULL
       AND e.deleted_at IS NULL
       AND e.confirmation_email_sent_at IS NULL
       -- The 'new' run's claimable rows (confirmationFilter.ts claimableFilter, statuses
       -- ['pending']): unleased and pending, or an expired lease. A 'failed' row waits for the
       -- daily run; a live lease belongs to a running send.
       AND (
         (e.confirmation_claimed_until IS NULL AND e.confirmation_email_status = 'pending')
         OR e.confirmation_claimed_until < now()
       )
       -- The ten-minute quiet window (CONFIRMATION_QUIET_MS).
       AND e.updated_at < now() - interval '10 minutes'
  );
$$;

CREATE OR REPLACE FUNCTION private.exhibitor_reminder_work_waiting()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.shows s
      JOIN public.entries e ON e.show_id = s.id
     WHERE s.status IN ('published', 'upcoming', 'in_progress')
       AND s.deleted_at IS NULL
       AND s.start_date BETWEEN (now() AT TIME ZONE 'utc')::date
                            AND (now() AT TIME ZONE 'utc')::date + 4
       AND e.entry_status = 'confirmed'
       AND e.deleted_at IS NULL
       AND e.reminder_email_status IN ('pending', 'failed')
  );
$$;

CREATE OR REPLACE FUNCTION private.lifecycle_drain_work_waiting()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
           SELECT 1
             FROM public.show_lifecycle_email_jobs j
            WHERE j.status = 'ready'
              AND j.auto_send
              AND j.due_at <= now()
              AND (j.retry_at IS NULL OR j.retry_at <= now())
              AND (j.claimed_until IS NULL OR j.claimed_until <= now())
         )
      OR EXISTS (
           SELECT 1
             FROM public.show_lifecycle_email_jobs j
            WHERE j.status = 'held'
              AND j.step_type IN ('entry_changed', 'show_cancelled', 'pulled_out', 'refund_denied')
         );
$$;

REVOKE ALL ON FUNCTION private.entry_confirmation_work_waiting() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.exhibitor_reminder_work_waiting() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.lifecycle_drain_work_waiting() FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule('entry-confirmation-emails')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'entry-confirmation-emails');

SELECT
  cron.schedule(
    'entry-confirmation-emails',
    '7,22,37,52 * * * *',
    $$
    do $entry_confirmation_cron$
    declare
      confirmation_email_url text;
      service_role_key text;
      function_secret text;
    begin
      -- MYK9-3209: nothing waiting, nothing to call.
      if not private.entry_confirmation_work_waiting() then
        return;
      end if;

      select decrypted_secret
      into confirmation_email_url
      from vault.decrypted_secrets
      where name = 'heritage_confirmation_email_url';

      select decrypted_secret
      into service_role_key
      from vault.decrypted_secrets
      where name = 'heritage_confirmation_service_role_key';

      select decrypted_secret
      into function_secret
      from vault.decrypted_secrets
      where name = 'heritage_confirmation_secret';

      if nullif(confirmation_email_url, '') is null then
        raise exception 'Missing Vault secret: heritage_confirmation_email_url';
      end if;

      if nullif(service_role_key, '') is null then
        raise exception 'Missing Vault secret: heritage_confirmation_service_role_key';
      end if;

      if nullif(function_secret, '') is null then
        raise exception 'Missing Vault secret: heritage_confirmation_secret';
      end if;

      perform net.http_post(
        url := confirmation_email_url,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || service_role_key,
          'x-function-secret', function_secret
        ),
        body := '{"scope":"new"}'::jsonb
      );
    end
    $entry_confirmation_cron$;
    $$
  );

SELECT cron.unschedule('exhibitor-reminder-emails')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'exhibitor-reminder-emails');

SELECT
  cron.schedule(
    'exhibitor-reminder-emails',
    '3,13,23,33,43,53 * * * *',
    $$
    do $exhibitor_reminder_cron$
    declare
      confirmation_email_url text;
      service_role_key text;
      function_secret text;
    begin
      -- MYK9-3209: nothing waiting, nothing to call.
      if not private.exhibitor_reminder_work_waiting() then
        return;
      end if;

      select decrypted_secret
      into confirmation_email_url
      from vault.decrypted_secrets
      where name = 'heritage_confirmation_email_url';

      select decrypted_secret
      into service_role_key
      from vault.decrypted_secrets
      where name = 'heritage_confirmation_service_role_key';

      select decrypted_secret
      into function_secret
      from vault.decrypted_secrets
      where name = 'heritage_confirmation_secret';

      if nullif(confirmation_email_url, '') is null then
        raise exception 'Missing Vault secret: heritage_confirmation_email_url';
      end if;

      if nullif(service_role_key, '') is null then
        raise exception 'Missing Vault secret: heritage_confirmation_service_role_key';
      end if;

      if nullif(function_secret, '') is null then
        raise exception 'Missing Vault secret: heritage_confirmation_secret';
      end if;

      perform net.http_post(
        url := confirmation_email_url,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || service_role_key,
          'x-function-secret', function_secret
        ),
        body := '{"scope":"reminder"}'::jsonb
      );
    end
    $exhibitor_reminder_cron$;
    $$
  );

SELECT cron.unschedule('show-changed-email-drain')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'show-changed-email-drain');

SELECT
  cron.schedule(
    'show-changed-email-drain',
    '1-56/5 * * * *',
    $$
    do $show_changed_drain_cron$
    declare
      confirmation_email_url text;
      service_role_key text;
      function_secret text;
      lifecycle_email_url text;
    begin
      -- MYK9-3209: nothing waiting, nothing to call.
      if not private.lifecycle_drain_work_waiting() then
        return;
      end if;

      select decrypted_secret
      into confirmation_email_url
      from vault.decrypted_secrets
      where name = 'heritage_confirmation_email_url';

      select decrypted_secret
      into service_role_key
      from vault.decrypted_secrets
      where name = 'heritage_confirmation_service_role_key';

      select decrypted_secret
      into function_secret
      from vault.decrypted_secrets
      where name = 'heritage_confirmation_secret';

      if nullif(confirmation_email_url, '') is null then
        raise exception 'Missing Vault secret: heritage_confirmation_email_url';
      end if;

      if nullif(service_role_key, '') is null then
        raise exception 'Missing Vault secret: heritage_confirmation_service_role_key';
      end if;

      if nullif(function_secret, '') is null then
        raise exception 'Missing Vault secret: heritage_confirmation_secret';
      end if;

      -- Same project, same functions host: only the function name differs.
      lifecycle_email_url := replace(
        confirmation_email_url, 'send-confirmation-email', 'send-lifecycle-email'
      );
      if lifecycle_email_url = confirmation_email_url then
        raise exception 'heritage_confirmation_email_url does not name send-confirmation-email';
      end if;

      perform net.http_post(
        url := lifecycle_email_url,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || service_role_key,
          'x-function-secret', function_secret
        ),
        body := '{"action":"drain_auto"}'::jsonb
      );
    end
    $show_changed_drain_cron$;
    $$
  );

COMMIT;
