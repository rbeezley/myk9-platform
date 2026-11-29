-- MYK9-1957: a nightly read-only check of the app's money records against Stripe.
-- Plan: docs/plan-stripe-nightly-reconciliation.md (owner decisions 2026-11-28).
--
-- cron-stripe-reconcile (03:30 UTC, after the 02:00 payout run and the 03:00 fee backfill)
-- compares charges, refunds, transfers and disputes with the app's rows and raises one
-- operator alert per difference. It writes nothing to stripe_orders, stripe_order_refunds,
-- refund_request_attempts, show_payouts, refund_requests or entries, and creates no refund
-- or transfer. Its only writes are its own last result (below) and operator_alerts rows.
--
-- This migration:
--   1. platform_settings.stripe_livemode_since: when stripe_livemode was switched on (the
--      cutover). Stamped by trg_stamp_stripe_livemode_cutover; nobody else writes it. The
--      switch becomes one-way: true -> false is refused (MK957) unless the session has set
--      myk9.allow_stripe_livemode_revert = 'on', which only a direct SQL session can do (a
--      PostgREST request cannot run SET). The behavioral SQL fixtures that flip the mode
--      back inside their own rolled-back transaction use it; nothing in the app does.
--   2. private.stripe_reconciliation_status: one row holding when the schedule was created
--      and the last run's result. RLS on, no client or service_role privilege; the two
--      service_role RPCs below are its only readers and writers.
--   3. record_stripe_reconciliation_result(jsonb) and stripe_reconciliation_last_result():
--      the job stores its result; the job and cron-health-check read it back. A result
--      whose unresolved_refund_ids is null keeps the stored ids (a run that could not read
--      the previous result must not drop a pending refund).
--   4. the 03:30 UTC schedule, with its secrets read from Vault.
--
-- Required Vault secret names (the first two already exist for nightly-show-payouts):
--   edge_function_base_url         e.g. https://<ref>.supabase.co/functions/v1
--   service_role_key               the project service-role key
--   stripe_reconcile_cron_secret   matches the Edge Function STRIPE_RECONCILE_CRON_SECRET
--
-- Behavioral coverage: supabase/tests/myk9_1957_stripe_nightly_reconcile_test.sql

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS supabase_vault WITH SCHEMA vault;

-- -----------------------------------------------------------------------------
-- 1. The cutover timestamp, and the one-way switch
-- -----------------------------------------------------------------------------
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS stripe_livemode_since timestamptz;

COMMENT ON COLUMN public.platform_settings.stripe_livemode_since IS
  'MYK9-1957: when stripe_livemode was switched on (the live cutover); NULL while the platform is in test mode. Stamped by trg_stamp_stripe_livemode_cutover, never written by a client. The nightly Stripe reconciliation compares only Stripe objects created after it, and app rows without a Stripe id created after it.';

-- A platform already live when this lands gets its cutover stamped now, so test rows from
-- before are never compared with live Stripe. Written as service_role, which
-- trg_guard_platform_settings_write admits; the stamp trigger does not exist yet.
SET LOCAL ROLE service_role;
UPDATE public.platform_settings
   SET stripe_livemode_since = now()
 WHERE id = true
   AND stripe_livemode
   AND stripe_livemode_since IS NULL;
RESET ROLE;

CREATE OR REPLACE FUNCTION public.stamp_stripe_livemode_cutover()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.stripe_livemode IS DISTINCT FROM OLD.stripe_livemode THEN
    IF OLD.stripe_livemode AND NOT NEW.stripe_livemode THEN
      IF coalesce(current_setting('myk9.allow_stripe_livemode_revert', true), '') <> 'on' THEN
        RAISE EXCEPTION USING
          errcode = 'MK957',
          message = 'stripe_livemode cannot be switched back to test mode.',
          detail = 'The live cutover is one-way, so a test checkout is never compared with live Stripe.',
          hint = 'A reviewed rollback sets myk9.allow_stripe_livemode_revert = on in its own SQL session.';
      END IF;
      NEW.stripe_livemode_since := NULL;
    ELSE
      NEW.stripe_livemode_since := now();
    END IF;
  ELSE
    -- Nobody writes the stamp except this trigger.
    NEW.stripe_livemode_since := OLD.stripe_livemode_since;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.stamp_stripe_livemode_cutover() FROM PUBLIC, anon, authenticated;

-- Fires after trg_guard_platform_settings_write and trg_stamp_payout_brake_change (same
-- event, name order).
DROP TRIGGER IF EXISTS trg_stamp_stripe_livemode_cutover ON public.platform_settings;
CREATE TRIGGER trg_stamp_stripe_livemode_cutover
  BEFORE UPDATE ON public.platform_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.stamp_stripe_livemode_cutover();

-- -----------------------------------------------------------------------------
-- 2. The job's last result
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS private.stripe_reconciliation_status (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  -- When the schedule was created: the health check reads "first run not due yet" until
  -- the first 03:30 UTC after this, plus 26 hours.
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  -- The last run's result as the job wrote it; NULL until the first run.
  result jsonb CHECK (result IS NULL OR jsonb_typeof(result) = 'object'),
  finished_at timestamptz,
  CONSTRAINT stripe_reconciliation_status_result_shape
    CHECK ((result IS NULL) = (finished_at IS NULL))
);

ALTER TABLE private.stripe_reconciliation_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.stripe_reconciliation_status FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.stripe_reconciliation_status
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE private.stripe_reconciliation_status IS
  'MYK9-1957: one row; when the nightly Stripe reconciliation was scheduled and its last result. Read and written only through record_stripe_reconciliation_result and stripe_reconciliation_last_result (service_role).';

INSERT INTO private.stripe_reconciliation_status (singleton)
VALUES (true)
ON CONFLICT (singleton) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 3. The two RPCs
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_stripe_reconciliation_result(p_result jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_result IS NULL OR jsonb_typeof(p_result) <> 'object' THEN
    RAISE EXCEPTION 'p_result must be a JSON object' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_result ->> 'status', '') NOT IN ('ok', 'warn', 'fail') THEN
    RAISE EXCEPTION 'p_result.status must be ok, warn or fail' USING ERRCODE = '22023';
  END IF;

  -- A run that could not read the previous result sends unresolved_refund_ids as null (or
  -- not at all): keep the stored ids, so a pending refund is still re-read next night.
  INSERT INTO private.stripe_reconciliation_status (singleton, result, finished_at)
  VALUES (true, p_result, now())
  ON CONFLICT (singleton) DO UPDATE
    SET result = CASE
                   WHEN jsonb_typeof(EXCLUDED.result -> 'unresolved_refund_ids') = 'array'
                     THEN EXCLUDED.result
                   ELSE EXCLUDED.result || jsonb_build_object(
                          'unresolved_refund_ids',
                          CASE
                            WHEN jsonb_typeof(
                                   private.stripe_reconciliation_status.result
                                     -> 'unresolved_refund_ids') = 'array'
                              THEN private.stripe_reconciliation_status.result
                                     -> 'unresolved_refund_ids'
                            ELSE '[]'::jsonb
                          END)
                 END,
        finished_at = EXCLUDED.finished_at;
END;
$$;

REVOKE ALL ON FUNCTION public.record_stripe_reconciliation_result(jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_stripe_reconciliation_result(jsonb) TO service_role;

-- { scheduled_at, finished_at, result }, or NULL when the row is missing.
CREATE OR REPLACE FUNCTION public.stripe_reconciliation_last_result()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
           'scheduled_at', s.scheduled_at,
           'finished_at', s.finished_at,
           'result', s.result
         )
    FROM private.stripe_reconciliation_status s
   WHERE s.singleton
$$;

REVOKE ALL ON FUNCTION public.stripe_reconciliation_last_result()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.stripe_reconciliation_last_result() TO service_role;

-- -----------------------------------------------------------------------------
-- 4. The schedule: 03:30 UTC. The jobid form is safe when the job is absent.
-- -----------------------------------------------------------------------------
SELECT cron.unschedule(jobid)
  FROM cron.job
 WHERE jobname = 'nightly-stripe-reconcile';

SELECT
  cron.schedule(
    'nightly-stripe-reconcile',
    '30 3 * * *',
    $$
    do $nightly_stripe_reconcile$
    declare
      edge_function_base_url text;
      service_role_key text;
      stripe_reconcile_cron_secret text;
    begin
      select decrypted_secret
      into edge_function_base_url
      from vault.decrypted_secrets
      where name = 'edge_function_base_url';

      select decrypted_secret
      into service_role_key
      from vault.decrypted_secrets
      where name = 'service_role_key';

      select decrypted_secret
      into stripe_reconcile_cron_secret
      from vault.decrypted_secrets
      where name = 'stripe_reconcile_cron_secret';

      if nullif(edge_function_base_url, '') is null then
        raise exception 'Missing Vault secret: edge_function_base_url';
      end if;

      if nullif(service_role_key, '') is null then
        raise exception 'Missing Vault secret: service_role_key';
      end if;

      if nullif(stripe_reconcile_cron_secret, '') is null then
        raise exception 'Missing Vault secret: stripe_reconcile_cron_secret';
      end if;

      perform net.http_post(
        url := edge_function_base_url || '/cron-stripe-reconcile',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || service_role_key,
          'x-function-secret', stripe_reconcile_cron_secret
        ),
        body := '{}'::jsonb,
        -- pg_net defaults to 5s; the handler answers only after paging four Stripe lists
        -- and reading counterparts by id. 120s matches the fee backfill. A run torn down
        -- part way writes no result, and the health check turns red after 26 hours.
        timeout_milliseconds := 120000
      );
    end
    $nightly_stripe_reconcile$;
    $$
  );

NOTIFY pgrst, 'reload schema';

COMMIT;
