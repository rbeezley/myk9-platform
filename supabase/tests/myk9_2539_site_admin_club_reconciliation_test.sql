-- MYK9-2539: a site admin reads any club's reconciliation at club scope.
-- Behavioural contract for 20261129023700_myk9_2539_site_admin_reads_club_reconciliation.sql.
--
-- Asserts:
--   1. a site admin with no grant on the club reads financial_reconciliation_orders and
--      financial_reconciliation_payouts at club scope and gets the club's rows, the same rows
--      the club's own admin gets;
--   2. the club's admin still reads both;
--   3. a plain account, another club's admin, a club_admin grant scoped to one show of this
--      club, and a caller with no identity are refused with 42501 by both, never handed an
--      empty set;
--   4. club scope without a club id still raises 22004, even for a site admin;
--   5. the authorizer stays STABLE with search_path pinned to '' (read-only).
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.

BEGIN;

INSERT INTO public.clubs (id, name)
VALUES
  ('00000000-0000-0000-0000-000002539001', 'MYK9-2539 Club'),
  ('00000000-0000-0000-0000-000002539002', 'MYK9-2539 Other Club');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id)
VALUES
  ('00000000-0000-0000-0000-000002539011', 'MYK9-2539 Show', 'AKC', current_date, current_date + 1,
   '00000000-0000-0000-0000-000002539001'),
  ('00000000-0000-0000-0000-000002539021', 'MYK9-2539 Other Club Show', 'AKC', current_date,
   current_date + 1, '00000000-0000-0000-0000-000002539002');

-- Unclaimed people first, then their sign-ins: handle_new_user adopts each row by email.
INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  ('00000000-0000-0000-0000-000002539051', 'Club', 'Admin', 'myk9-2539-admin@example.test'),
  ('00000000-0000-0000-0000-000002539052', 'Other', 'ClubAdmin', 'myk9-2539-other@example.test'),
  ('00000000-0000-0000-0000-000002539053', 'Show', 'ClubAdmin', 'myk9-2539-showscoped@example.test'),
  ('00000000-0000-0000-0000-000002539054', 'Plain', 'Account', 'myk9-2539-plain@example.test'),
  ('00000000-0000-0000-0000-000002539055', 'Site', 'Admin', 'myk9-2539-site@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT v.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       v.email, '', now(), now(), now(), now(), '{}', '{}', false, false, false
FROM (VALUES
  ('00000000-0000-0000-0000-000002539151', 'myk9-2539-admin@example.test'),
  ('00000000-0000-0000-0000-000002539152', 'myk9-2539-other@example.test'),
  ('00000000-0000-0000-0000-000002539153', 'myk9-2539-showscoped@example.test'),
  ('00000000-0000-0000-0000-000002539154', 'myk9-2539-plain@example.test'),
  ('00000000-0000-0000-0000-000002539155', 'myk9-2539-site@example.test')
) AS v(id, email);

-- 051 admin of the club; 052 admin of the other club; 055 site admin with no club role at all.
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT v.person::uuid, r.id, v.club::uuid, true, v.auth::uuid
FROM public.roles r,
  (VALUES
    ('00000000-0000-0000-0000-000002539051', '00000000-0000-0000-0000-000002539001',
     '00000000-0000-0000-0000-000002539151'),
    ('00000000-0000-0000-0000-000002539052', '00000000-0000-0000-0000-000002539002',
     '00000000-0000-0000-0000-000002539152')
  ) AS v(person, club, auth)
WHERE r.name = 'club_admin';

-- 053 holds club_admin on this club scoped to one show: not a club-wide grant.
INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000002539053', r.id, '00000000-0000-0000-0000-000002539001',
       '00000000-0000-0000-0000-000002539011', true, '00000000-0000-0000-0000-000002539153'
FROM public.roles r WHERE r.name = 'club_admin';

INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000002539055', r.id, true, '00000000-0000-0000-0000-000002539155'
FROM public.roles r WHERE r.name = 'site_admin';

-- One paid order and one payout per club: the other club's must never appear.
INSERT INTO public.stripe_orders
  (stripe_payment_intent_id, stripe_checkout_session_id, show_id, status, order_type,
   amount_cents, entry_subtotal_cents, platform_fee_cents, platform_fee_rate,
   stripe_processing_fee_cents)
VALUES
  ('pi_2539_a', 'cs_2539_a', '00000000-0000-0000-0000-000002539011', 'succeeded', 'entry',
   5350, 5000, 350, 7.00, 185),
  ('pi_2539_b', 'cs_2539_b', '00000000-0000-0000-0000-000002539021', 'succeeded', 'entry',
   2140, 2000, 140, 7.00, 92);

INSERT INTO public.show_payouts (id, show_id, amount_cents, status, completed_at, created_at)
VALUES
  ('00000000-0000-0000-0000-000002539301', '00000000-0000-0000-0000-000002539011', 5000,
   'completed', now(), now() - interval '1 day'),
  ('00000000-0000-0000-0000-000002539302', '00000000-0000-0000-0000-000002539021', 2000,
   'completed', now(), now() - interval '1 day');

-- 5. Read-only shape, from the catalog.
DO $$
DECLARE
  v_volatile "char";
  v_config text[];
BEGIN
  SELECT p.provolatile, p.proconfig INTO v_volatile, v_config
    FROM pg_proc p
   WHERE p.oid = 'public._financial_reconciliation_authorize(text, uuid, uuid)'::regprocedure;
  IF v_volatile IS DISTINCT FROM 's' THEN
    RAISE EXCEPTION 'FAIL the authorizer is no longer STABLE (provolatile %)', v_volatile;
  END IF;
  IF (SELECT count(*) FROM unnest(v_config) AS cfg
       WHERE cfg LIKE 'search_path=%'
         AND replace(replace(substr(cfg, length('search_path=') + 1), '"', ''), '''', '') = '') <> 1 THEN
    RAISE EXCEPTION 'FAIL the authorizer search_path is %', v_config;
  END IF;
  IF has_function_privilege('anon', 'public._financial_reconciliation_authorize(text, uuid, uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._financial_reconciliation_authorize(text, uuid, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL a client role can execute the authorizer directly';
  END IF;
  RAISE NOTICE 'PASS MYK9-2539 the authorizer stays STABLE with search_path pinned';
END;
$$;

SET LOCAL ROLE authenticated;

-- 1 and 2. The site admin and the club's admin each read the club's rows, and only them.
DO $$
DECLARE
  who text;
  v_orders text[];
  v_payouts uuid[];
BEGIN
  FOREACH who IN ARRAY ARRAY[
    '00000000-0000-0000-0000-000002539155', -- site admin, no grant on the club
    '00000000-0000-0000-0000-000002539151'  -- the club's admin
  ] LOOP
    PERFORM set_config('request.jwt.claim.sub', who, true);

    SELECT array_agg(o.stripe_payment_intent_id ORDER BY o.stripe_payment_intent_id) INTO v_orders
      FROM public.financial_reconciliation_orders('club', '00000000-0000-0000-0000-000002539001', NULL) o;
    IF v_orders IS DISTINCT FROM ARRAY['pi_2539_a']::text[] THEN
      RAISE EXCEPTION 'FAIL caller % read club orders %', who, v_orders;
    END IF;

    SELECT array_agg(p.payout_id ORDER BY p.payout_id) INTO v_payouts
      FROM public.financial_reconciliation_payouts('club', '00000000-0000-0000-0000-000002539001', NULL) p;
    IF v_payouts IS DISTINCT FROM ARRAY['00000000-0000-0000-0000-000002539301']::uuid[] THEN
      RAISE EXCEPTION 'FAIL caller % read club payouts %', who, v_payouts;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS MYK9-2539 a site admin with no club grant and the club''s admin read the club''s orders and payouts';
END;
$$;

-- 3. Refusals: an error, never an empty set.
DO $$
DECLARE
  who text;
BEGIN
  FOREACH who IN ARRAY ARRAY[
    '00000000-0000-0000-0000-000002539154', -- a plain account
    '00000000-0000-0000-0000-000002539152', -- the other club's admin
    '00000000-0000-0000-0000-000002539153', -- club_admin on this club, scoped to one show
    ''                                      -- no identity at all
  ] LOOP
    PERFORM set_config('request.jwt.claim.sub', who, true);
    BEGIN
      PERFORM * FROM public.financial_reconciliation_orders('club', '00000000-0000-0000-0000-000002539001', NULL);
      RAISE EXCEPTION 'FAIL caller "%" read the club''s orders', who;
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;
    BEGIN
      PERFORM * FROM public.financial_reconciliation_payouts('club', '00000000-0000-0000-0000-000002539001', NULL);
      RAISE EXCEPTION 'FAIL caller "%" read the club''s payouts', who;
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;
  END LOOP;
  RAISE NOTICE 'PASS MYK9-2539 a plain account, another club''s admin, a show-scoped club admin and no identity are refused with 42501';
END;
$$;

-- 4. A site admin still needs a club id at club scope.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002539155', true);
DO $$
BEGIN
  BEGIN
    PERFORM * FROM public.financial_reconciliation_orders('club', NULL, NULL);
    RAISE EXCEPTION 'FAIL club scope without a club id returned rows for a site admin';
  EXCEPTION WHEN null_value_not_allowed THEN
    NULL;
  END;
  RAISE NOTICE 'PASS MYK9-2539 club scope without a club id still raises 22004';
END;
$$;

RESET ROLE;

ROLLBACK;
