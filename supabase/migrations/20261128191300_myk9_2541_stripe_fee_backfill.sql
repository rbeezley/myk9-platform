-- MYK9-2541: a nightly job fills in a Stripe processing fee the webhook could not read.
--
-- The webhook reads the fee once, when it records the order. When Stripe has not built the
-- balance transaction yet, stripe_orders.stripe_processing_fee_cents stays NULL (pending,
-- never zero) and the webhook raises one "processing-fee-pending-<intent>" alert. Until now
-- nothing ever read the fee again. cron-stripe-fee-backfill (03:00 UTC) asks Stripe again.
--
-- This migration:
--   1. narrows trg_stripe_orders_sync_enrollment to the columns its function reads, so the
--      job's fee-only UPDATE can never upsert an enrollment or re-point entries;
--   2. stripe_fee_backfill_candidates: the orders the Payouts "Excludes N orders" line
--      counts (financial_reconciliation_summary's predicate, entry orders, fee NULL), from
--      p_since on, newest first;
--   3. record_order_processing_fee: writes the fee ONLY where it is still NULL and resolves
--      the order's open fee alert, in one transaction;
--   4. resolve_settled_processing_fee_alerts: closes open fee alerts whose order already has
--      a fee (filled in by hand), without writing any fee;
--   5. the 03:00 UTC schedule, with its secrets read from Vault.
--
-- The job moves no money: no refund, transfer or payout is created anywhere here.
--
-- Required Vault secret names (the first two already exist for nightly-show-payouts):
--   edge_function_base_url   e.g. https://<ref>.supabase.co/functions/v1
--   service_role_key         the project service-role key
--   fee_backfill_cron_secret matches the Edge Function FEE_BACKFILL_CRON_SECRET

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS supabase_vault WITH SCHEMA vault;

-- 1. The enrollment sync fires only when a column it reads is written. The function
-- (latest body: 20261101213300_myk9_1637_card_money_received.sql) reads status,
-- enrollment_id, show_id, customer_id, entry_ids and stripe_payment_intent_id, and nothing
-- else. The insert-time sync (sync_inserted_checkout_enrollment) writes "SET status =
-- status", so it still fires this trigger.
DROP TRIGGER IF EXISTS trg_stripe_orders_sync_enrollment ON public.stripe_orders;
CREATE TRIGGER trg_stripe_orders_sync_enrollment
  BEFORE UPDATE OF status, enrollment_id, show_id, customer_id, entry_ids,
                   stripe_payment_intent_id
  ON public.stripe_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_enrollment_on_payment_success();

-- The dedupe keys the webhook's warnMissingProcessingFee can have used for an order:
-- "processing-fee-pending-<intent>", or with no intent the context it named, "cart <id>",
-- "cart (deleted cart of <session>)" or "payment link <id>".
CREATE OR REPLACE FUNCTION private.processing_fee_alert_keys(
  p_payment_intent_id text,
  p_checkout_session_id text,
  p_metadata jsonb
)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_payment_intent_id IS NOT NULL THEN
      ARRAY['processing-fee-pending-' || p_payment_intent_id]
    ELSE array_remove(ARRAY[
      'processing-fee-pending-cart ' || (p_metadata ->> 'cart_id'),
      'processing-fee-pending-cart (deleted cart of ' || p_checkout_session_id || ')',
      'processing-fee-pending-payment link ' || (p_metadata ->> 'entry_payment_link_id')
    ], NULL)
  END
$$;

REVOKE ALL ON FUNCTION private.processing_fee_alert_keys(text, text, jsonb)
  FROM PUBLIC, anon, authenticated;

-- 2. The population the Payouts line counts (20261119041300_myk9_2170_payout_brake.sql,
-- scoped_charges + scoped_orders), with the fee still NULL, from p_since on. Newest first:
-- a recent order is the one most likely to heal, so a run of older permanent misses never
-- keeps it from its turn.
CREATE OR REPLACE FUNCTION public.stripe_fee_backfill_candidates(
  p_since timestamptz,
  p_limit integer
)
RETURNS TABLE (
  order_id uuid,
  stripe_payment_intent_id text,
  stripe_checkout_session_id text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_since IS NULL THEN
    RAISE EXCEPTION 'p_since is required' USING ERRCODE = '22023';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 200 THEN
    RAISE EXCEPTION 'p_limit must be between 1 and 200' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT o.id, o.stripe_payment_intent_id, o.stripe_checkout_session_id, o.created_at
    FROM public.stripe_orders o
   WHERE o.order_type = 'entry'
     AND (
       o.status IN ('succeeded', 'refunded')
       OR o.refunded_cents > 0
       OR o.make_whole_refunded_cents > 0
     )
     AND o.stripe_processing_fee_cents IS NULL
     AND o.created_at >= p_since
   ORDER BY o.created_at DESC, o.id DESC
   LIMIT p_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.stripe_fee_backfill_candidates(timestamptz, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.stripe_fee_backfill_candidates(timestamptz, integer)
  TO service_role;

-- 3. Set, never add: the fee is written only into a NULL, so a second run or a late writer
-- changes nothing and counts nothing twice. The order's open fee alert is resolved in the
-- same transaction whenever the order has a fee afterwards (written now or already there);
-- a failure leaves both as they were for the next night.
CREATE OR REPLACE FUNCTION public.record_order_processing_fee(
  p_order_id uuid,
  p_fee_cents integer,
  p_note text
)
RETURNS TABLE (fee_written boolean, alerts_resolved integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_written boolean;
  v_resolved integer := 0;
  v_order record;
BEGIN
  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'p_order_id is required' USING ERRCODE = '22023';
  END IF;
  IF p_fee_cents IS NULL OR p_fee_cents < 0 THEN
    RAISE EXCEPTION 'p_fee_cents must be a non-negative number of cents' USING ERRCODE = '22023';
  END IF;

  UPDATE public.stripe_orders o
     SET stripe_processing_fee_cents = p_fee_cents
   WHERE o.id = p_order_id
     AND o.stripe_processing_fee_cents IS NULL;
  v_written := FOUND;

  SELECT o.stripe_payment_intent_id, o.stripe_checkout_session_id, o.metadata,
         o.stripe_processing_fee_cents
    INTO v_order
    FROM public.stripe_orders o
   WHERE o.id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'stripe order % not found', p_order_id USING ERRCODE = 'P0002';
  END IF;

  IF v_order.stripe_processing_fee_cents IS NOT NULL THEN
    UPDATE public.operator_alerts a
       SET resolved_at = now(),
           detail = COALESCE(a.detail, '{}'::jsonb)
                    || jsonb_build_object('resolution_note', p_note)
     WHERE a.source = 'stripe-webhook'
       AND a.resolved_at IS NULL
       AND a.dedupe_key = ANY (private.processing_fee_alert_keys(
             v_order.stripe_payment_intent_id,
             v_order.stripe_checkout_session_id,
             v_order.metadata));
    GET DIAGNOSTICS v_resolved = ROW_COUNT;
  END IF;

  RETURN QUERY SELECT v_written, v_resolved;
END;
$$;

REVOKE ALL ON FUNCTION public.record_order_processing_fee(uuid, integer, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_order_processing_fee(uuid, integer, text)
  TO service_role;

-- 4. An alert whose order already has a fee (a person filled it in) is closed with the
-- note. No fee is written here.
CREATE OR REPLACE FUNCTION public.resolve_settled_processing_fee_alerts(p_note text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_resolved integer;
BEGIN
  UPDATE public.operator_alerts a
     SET resolved_at = now(),
         detail = COALESCE(a.detail, '{}'::jsonb)
                  || jsonb_build_object('resolution_note', p_note)
   WHERE a.source = 'stripe-webhook'
     AND a.resolved_at IS NULL
     AND a.dedupe_key LIKE 'processing-fee-pending-%'
     AND (
       EXISTS (
         SELECT 1 FROM public.stripe_orders o
          WHERE o.stripe_payment_intent_id
                = substr(a.dedupe_key, length('processing-fee-pending-') + 1)
            AND o.stripe_processing_fee_cents IS NOT NULL
       )
       OR EXISTS (
         SELECT 1 FROM public.stripe_orders o
          WHERE o.stripe_payment_intent_id IS NULL
            AND o.stripe_processing_fee_cents IS NOT NULL
            AND a.dedupe_key = ANY (private.processing_fee_alert_keys(
                  NULL, o.stripe_checkout_session_id, o.metadata))
       )
     );
  GET DIAGNOSTICS v_resolved = ROW_COUNT;
  RETURN v_resolved;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_settled_processing_fee_alerts(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_settled_processing_fee_alerts(text) TO service_role;

-- 5. The schedule: 03:00 UTC, after nightly-show-payouts (02:00). The jobid form is safe
-- when the job is absent.
SELECT cron.unschedule(jobid)
  FROM cron.job
 WHERE jobname = 'nightly-stripe-fee-backfill';

SELECT
  cron.schedule(
    'nightly-stripe-fee-backfill',
    '0 3 * * *',
    $$
    do $nightly_stripe_fee_backfill$
    declare
      edge_function_base_url text;
      service_role_key text;
      fee_backfill_cron_secret text;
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
      into fee_backfill_cron_secret
      from vault.decrypted_secrets
      where name = 'fee_backfill_cron_secret';

      if nullif(edge_function_base_url, '') is null then
        raise exception 'Missing Vault secret: edge_function_base_url';
      end if;

      if nullif(service_role_key, '') is null then
        raise exception 'Missing Vault secret: service_role_key';
      end if;

      if nullif(fee_backfill_cron_secret, '') is null then
        raise exception 'Missing Vault secret: fee_backfill_cron_secret';
      end if;

      perform net.http_post(
        url := edge_function_base_url || '/cron-stripe-fee-backfill',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || service_role_key,
          'x-function-secret', fee_backfill_cron_secret
        ),
        body := '{}'::jsonb,
        -- pg_net defaults to 5s, and the handler answers only after up to 50
        -- sequential Stripe lookups plus a write per recovered fee (tens of
        -- seconds on a healthy night). 120s matches the packet crons. If a
        -- slow Stripe night outlasts it and the runtime tears the isolate
        -- down, nothing is half-written: each fee write is its own idempotent
        -- transaction, unread orders are retried the next night, and the
        -- open Sentry check-in shows as a timed-out run. This does NOT block
        -- the cron transaction: pg_net dispatches through a background worker.
        timeout_milliseconds := 120000
      );
    end
    $nightly_stripe_fee_backfill$;
    $$
  );

NOTIFY pgrst, 'reload schema';

COMMIT;
