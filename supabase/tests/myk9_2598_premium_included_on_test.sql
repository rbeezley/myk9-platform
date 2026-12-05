-- MYK9-2598 behavioral contract for 20261203211900_myk9_2598_premium_included_on.sql,
-- the one-row migration that turns platform_settings.premium_included ON.
--
-- The migration refuses, and changes nothing, while any paid subscription is active
-- (paid tier with a future expiry). With none active, it turns the switch on and
-- stamps updated_at, with updated_by NULL. Both directions run against the SAME
-- fixture row: first active (refused), then lapsed (allowed).
--
-- This suite runs the migration's own text, not a copy: psql reads the file, and
-- the statements between its "-- cutover:begin" and "-- cutover:end" markers run
-- inside a DO block so the refusal can be caught. The runner starts psql at the
-- repository root (CI, run-sql-local); a missing file fails the precondition below
-- rather than passing quietly. All fixtures roll back.
--
-- Plan: docs/plan-premium-free-at-launch.md (Testing, SQL).

\set migration_text `cat "$(git rev-parse --show-toplevel)/supabase/migrations/20261203211900_myk9_2598_premium_included_on.sql"`

BEGIN;

CREATE TEMP TABLE myk9_2598_cutover (body text) ON COMMIT DROP;
INSERT INTO myk9_2598_cutover (body)
SELECT substring(:'migration_text' FROM '\n-- cutover:begin\n(.*)\n-- cutover:end\n');

-- Precondition: the slice is the real cutover, not an empty or partial read.
DO $$
DECLARE
  v_body text := (SELECT body FROM myk9_2598_cutover);
BEGIN
  IF v_body IS NULL
     OR position('SET LOCAL ROLE service_role;' IN v_body) = 0
     OR position('premium_included = true' IN v_body) = 0
     OR position('RESET ROLE;' IN v_body) = 0
     OR position('MK598' IN v_body) = 0 THEN
    RAISE EXCEPTION 'FAIL precondition: could not read the cutover block of 20261203211900_myk9_2598_premium_included_on.sql';
  END IF;
END;
$$;

-- Precondition: a clean migrated database holds no active paid subscription.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.exhibitor_profiles
    WHERE subscription_tier IN ('premium', 'pro')
      AND subscription_expires_at IS NOT NULL
      AND subscription_expires_at > now()
  ) THEN
    RAISE EXCEPTION 'FAIL precondition: the test database already holds an active paid subscription';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- Fixture: one paid account. handle_new_user adopts the pre-seeded person by
-- email and creates its exhibitor_profiles row, so the paid tier is an UPSERT,
-- as service_role (trg_restrict_subscription_columns admits nobody else).
-- ---------------------------------------------------------------------------
INSERT INTO public.people (id, first_name, last_name, email, auth_user_id, created_at)
VALUES ('00000000-0000-0000-0000-000000259891','Paid','Cutover','myk9-2598-cutover@example.test',NULL, now());

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (
  '00000000-0000-0000-0000-000000259881','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','myk9-2598-cutover@example.test','',now(),now(),now(),
  '{}','{}',false,false,false
);

SET LOCAL ROLE service_role;

INSERT INTO public.exhibitor_profiles (
  person_id, auth_user_id, subscription_tier, subscription_expires_at
)
VALUES (
  '00000000-0000-0000-0000-000000259891',
  '00000000-0000-0000-0000-000000259881',
  'premium',
  now() + interval '30 days'
)
ON CONFLICT (auth_user_id) DO UPDATE
SET subscription_tier = EXCLUDED.subscription_tier,
    subscription_expires_at = EXCLUDED.subscription_expires_at;

-- Known starting state: switch off, an old stamp and a non-null updated_by, so a
-- refused run that wrote anything would show.
UPDATE public.platform_settings
   SET premium_included = false,
       updated_at = '2000-01-01T00:00:00Z',
       updated_by = '00000000-0000-0000-0000-000000259891'
 WHERE id = true;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 1. An active paid subscription: the cutover raises MK598 and changes nothing.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_raised boolean := false;
  v_message text;
  r record;
BEGIN
  BEGIN
    EXECUTE (SELECT body FROM myk9_2598_cutover);
  EXCEPTION WHEN SQLSTATE 'MK598' THEN
    v_raised := true;
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
  END;

  IF NOT v_raised THEN
    RAISE EXCEPTION 'FAIL the cutover ran while a paid subscription was active';
  END IF;
  IF position('1 paid subscription(s) still active' IN v_message) = 0 THEN
    RAISE EXCEPTION 'FAIL the refusal did not name the active count: %', v_message;
  END IF;

  SELECT premium_included, updated_at, updated_by INTO r
  FROM public.platform_settings WHERE id = true;
  IF r.premium_included
     OR r.updated_at <> '2000-01-01T00:00:00Z'::timestamptz
     OR r.updated_by IS DISTINCT FROM '00000000-0000-0000-0000-000000259891'::uuid THEN
    RAISE EXCEPTION 'FAIL a refused cutover changed the settings row: %', r;
  END IF;
END;
$$;

SELECT 'PASS 1 active paid subscription: refused, nothing changed' AS result;

-- ---------------------------------------------------------------------------
-- 2. The same account, lapsed (still tier premium, expired yesterday): the cutover
--    succeeds, turns the switch on and stamps the row.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE service_role;
UPDATE public.exhibitor_profiles
   SET subscription_expires_at = now() - interval '1 day'
 WHERE auth_user_id = '00000000-0000-0000-0000-000000259881';
RESET ROLE;

DO $$
DECLARE
  r record;
BEGIN
  EXECUTE (SELECT body FROM myk9_2598_cutover);

  IF current_user <> session_user THEN
    RAISE EXCEPTION 'FAIL the cutover left the role at % (want it reset to %)', current_user, session_user;
  END IF;

  SELECT premium_included, updated_at, updated_by INTO r
  FROM public.platform_settings WHERE id = true;
  IF NOT r.premium_included THEN
    RAISE EXCEPTION 'FAIL the cutover did not turn premium_included on';
  END IF;
  IF r.updated_at <= '2000-01-01T00:00:00Z'::timestamptz THEN
    RAISE EXCEPTION 'FAIL the cutover did not stamp updated_at: %', r.updated_at;
  END IF;
  IF r.updated_by IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL the cutover left updated_by as %, want NULL (no person made it)', r.updated_by;
  END IF;
END;
$$;

SELECT 'PASS 2 no active paid subscription: switch on, row stamped' AS result;

ROLLBACK;
