-- MYK9-2845: let the health board confirm the nightly payout run started.
--
-- The "Nightly payout schedule" check (payout_cron) reads pg_cron, whose
-- `succeeded` for nightly-show-payouts only means net.http_post queued the
-- request. A function that refused the call, crashed at boot or stopped half
-- way looked the same as a good night, so the check stayed amber ("cannot
-- confirm the payout run started") every night.
--
-- This migration gives cron-process-payouts a place to record its own run:
--   1. private.payout_run_status: one row, the latest run's start and finish.
--      RLS on, no client or service_role privilege; the RPCs below are its only
--      readers and writers.
--   2. record_payout_run_started() and record_payout_run_finished(...): the
--      function stamps its start (after the caller's secret is checked) and its
--      finish. A finish only lands on the start it belongs to, so an older,
--      overlapping run cannot overwrite a newer one.
--   3. payout_run_last_result(): cron-health-check reads the row back.
--
-- It changes no money table and no payout logic.
--
-- Behavioral coverage: supabase/tests/myk9_2845_payout_run_record_test.sql

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. The latest run
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS private.payout_run_status (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  started_at timestamptz,
  finished_at timestamptz,
  outcome text CHECK (outcome IS NULL OR outcome IN ('ok', 'error')),
  detail text CHECK (detail IS NULL OR length(detail) <= 500),
  CONSTRAINT payout_run_status_finish_shape
    CHECK ((finished_at IS NULL) = (outcome IS NULL)),
  CONSTRAINT payout_run_status_finish_after_start
    CHECK (finished_at IS NULL OR started_at IS NOT NULL)
);

ALTER TABLE private.payout_run_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.payout_run_status FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.payout_run_status
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE private.payout_run_status IS
  'MYK9-2845: one row; when cron-process-payouts last started and how it finished. Written only through record_payout_run_started / record_payout_run_finished and read only through payout_run_last_result (service_role).';

INSERT INTO private.payout_run_status (singleton)
VALUES (true)
ON CONFLICT (singleton) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. The writers
-- -----------------------------------------------------------------------------
-- Returns the start it stored; the finish must echo it.
CREATE OR REPLACE FUNCTION public.record_payout_run_started()
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_started_at timestamptz := clock_timestamp();
BEGIN
  INSERT INTO private.payout_run_status (singleton, started_at, finished_at, outcome, detail)
  VALUES (true, v_started_at, NULL, NULL, NULL)
  ON CONFLICT (singleton) DO UPDATE
    SET started_at = EXCLUDED.started_at,
        finished_at = NULL,
        outcome = NULL,
        detail = NULL;
  RETURN v_started_at;
END;
$$;

REVOKE ALL ON FUNCTION public.record_payout_run_started() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_payout_run_started() TO service_role;

-- Returns true when the finish was recorded, false when a newer run has started
-- since (its own finish will be recorded instead).
CREATE OR REPLACE FUNCTION public.record_payout_run_finished(
  p_started_at timestamptz,
  p_ok boolean,
  p_detail text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_started_at IS NULL OR p_ok IS NULL THEN
    RAISE EXCEPTION 'p_started_at and p_ok are required' USING ERRCODE = '22023';
  END IF;

  UPDATE private.payout_run_status s
     SET finished_at = clock_timestamp(),
         outcome = CASE WHEN p_ok THEN 'ok' ELSE 'error' END,
         detail = CASE WHEN p_ok THEN NULL ELSE left(nullif(btrim(p_detail), ''), 500) END
   WHERE s.singleton
     AND s.started_at = p_started_at;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.record_payout_run_finished(timestamptz, boolean, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_payout_run_finished(timestamptz, boolean, text)
  TO service_role;

-- -----------------------------------------------------------------------------
-- 3. The reader
-- -----------------------------------------------------------------------------
-- { started_at, finished_at, outcome, detail }, or NULL when the row is missing.
CREATE OR REPLACE FUNCTION public.payout_run_last_result()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
           'started_at', s.started_at,
           'finished_at', s.finished_at,
           'outcome', s.outcome,
           'detail', s.detail
         )
    FROM private.payout_run_status s
   WHERE s.singleton
$$;

REVOKE ALL ON FUNCTION public.payout_run_last_result() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.payout_run_last_result() TO service_role;

COMMIT;
