-- MYK9-2524: public.admin_club_readiness() (20261129025100_myk9_2524_admin_club_readiness.sql).
--
--   0. Wiring: open to authenticated only, closed to anon and PUBLIC.
--   1. Site admin sees one row per live club (a soft-deleted club is absent),
--      and each case reads right:
--        declined          unapproved, latest request 'denied'
--        waiting           unapproved, latest request 'pending' (older denied loses)
--        no bank account   approved, no payouts
--        no show yet       approved + payouts, no show
--        ready             approved + payouts, a published stamp
--        draft only        approved + payouts, a draft show (counts as a show)
--      and the blockers equal private.club_publish_blockers_for per club.
--   2. A club admin, a secretary and an anonymous caller are refused (42501).
--
-- Run with psql -X -v ON_ERROR_STOP=1 after migrations. All fixtures roll back.

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.admin_club_readiness()') IS NULL THEN
    RAISE EXCEPTION 'FAIL 0 admin_club_readiness is missing';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.admin_club_readiness()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.admin_club_readiness()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL 0 admin_club_readiness grants are wrong';
  END IF;
  RAISE NOTICE 'PASS 0 open to authenticated only';
END;
$$;

SET LOCAL ROLE service_role;
UPDATE public.platform_settings SET stripe_livemode = false WHERE id = true;
RESET ROLE;

INSERT INTO public.clubs (id, name, authorized_at) VALUES
  ('00000000-0000-0000-0000-000002524001', 'MYK9-2524 Declined', NULL),
  ('00000000-0000-0000-0000-000002524002', 'MYK9-2524 Waiting', NULL),
  ('00000000-0000-0000-0000-000002524003', 'MYK9-2524 No Bank', now()),
  ('00000000-0000-0000-0000-000002524004', 'MYK9-2524 No Show Yet', now()),
  ('00000000-0000-0000-0000-000002524005', 'MYK9-2524 Ready', now()),
  ('00000000-0000-0000-0000-000002524006', 'MYK9-2524 Draft Only', now()),
  ('00000000-0000-0000-0000-000002524007', 'MYK9-2524 Deleted', now());

UPDATE public.clubs SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-000002524007';
UPDATE public.clubs SET first_show_published_at = now() WHERE id = '00000000-0000-0000-0000-000002524005';

INSERT INTO public.club_stripe_accounts (club_id, stripe_account_id, onboarding_complete, payouts_enabled, livemode)
VALUES
  ('00000000-0000-0000-0000-000002524004', 'acct_myk92524_d', true, true, false),
  ('00000000-0000-0000-0000-000002524005', 'acct_myk92524_e', true, true, false),
  ('00000000-0000-0000-0000-000002524006', 'acct_myk92524_f', true, true, false);

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000002524601', 'MYK9-2524 Draft', 'UKC',
        current_date + 5, current_date + 6, '00000000-0000-0000-0000-000002524006', 'draft');

INSERT INTO public.people (id, first_name, last_name, email) VALUES
  ('00000000-0000-0000-0000-000002524011', 'MYK9-2524', 'Requester', 'myk9-2524-requester@example.test'),
  ('00000000-0000-0000-0000-000002524012', 'MYK9-2524', 'SiteAdmin', 'myk9-2524-siteadmin@example.test'),
  ('00000000-0000-0000-0000-000002524013', 'MYK9-2524', 'ClubAdmin', 'myk9-2524-clubadmin@example.test'),
  ('00000000-0000-0000-0000-000002524014', 'MYK9-2524', 'Secretary', 'myk9-2524-secretary@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000002524021', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2524-requester@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000002524022', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2524-siteadmin@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000002524023', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2524-clubadmin@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000002524024', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2524-secretary@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

UPDATE public.people SET auth_user_id = CASE id
  WHEN '00000000-0000-0000-0000-000002524011' THEN '00000000-0000-0000-0000-000002524021'::uuid
  WHEN '00000000-0000-0000-0000-000002524012' THEN '00000000-0000-0000-0000-000002524022'::uuid
  WHEN '00000000-0000-0000-0000-000002524013' THEN '00000000-0000-0000-0000-000002524023'::uuid
  WHEN '00000000-0000-0000-0000-000002524014' THEN '00000000-0000-0000-0000-000002524024'::uuid
END
WHERE id IN ('00000000-0000-0000-0000-000002524011', '00000000-0000-0000-0000-000002524012',
             '00000000-0000-0000-0000-000002524013', '00000000-0000-0000-0000-000002524014');

INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000002524012', id, true, '00000000-0000-0000-0000-000002524022'
  FROM public.roles WHERE name = 'site_admin';
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000002524013', id, '00000000-0000-0000-0000-000002524004', true,
       '00000000-0000-0000-0000-000002524023'
  FROM public.roles WHERE name = 'club_admin';
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000002524014', id, '00000000-0000-0000-0000-000002524004', true,
       '00000000-0000-0000-0000-000002524024'
  FROM public.roles WHERE name = 'secretary';

-- Declined club: one denied request. Waiting club: an older denied request, then a
-- newer pending one (the latest wins).
INSERT INTO public.club_access_requests (
  id, requester_person_id, requester_auth_user_id, requested_club_name, status,
  created_club_id, created_at
) VALUES
  ('00000000-0000-0000-0000-000002524101', '00000000-0000-0000-0000-000002524011',
   '00000000-0000-0000-0000-000002524021', 'MYK9-2524 Declined', 'denied',
   '00000000-0000-0000-0000-000002524001', now() - interval '3 days'),
  ('00000000-0000-0000-0000-000002524102', '00000000-0000-0000-0000-000002524011',
   '00000000-0000-0000-0000-000002524021', 'MYK9-2524 Waiting', 'denied',
   '00000000-0000-0000-0000-000002524002', now() - interval '3 days'),
  ('00000000-0000-0000-0000-000002524103', '00000000-0000-0000-0000-000002524011',
   '00000000-0000-0000-0000-000002524021', 'MYK9-2524 Waiting', 'pending',
   '00000000-0000-0000-0000-000002524002', now() - interval '1 day');

-- Expected blockers, from the secretary list's own rule, computed before the role
-- switch: authenticated may not execute private.club_publish_blockers_for.
CREATE TEMP TABLE myk9_2524_expected_blockers ON COMMIT DROP AS
SELECT c.id AS club_id,
       coalesce((SELECT array_agg(b.key ORDER BY b."position")
                   FROM private.club_publish_blockers_for(c.id) b),
                ARRAY[]::text[]) AS blockers
  FROM public.clubs c
 WHERE c.deleted_at IS NULL;
GRANT SELECT ON myk9_2524_expected_blockers TO authenticated;

-- 1. Site admin
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_sub CONSTANT uuid := '00000000-0000-0000-0000-000002524022';
  r record;
  v_n int;
  v_expected text[];
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_sub::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', v_sub, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_n FROM public.admin_club_readiness() WHERE club_id::text LIKE '00000000-0000-0000-0000-000002524%';
  IF v_n <> 6 THEN RAISE EXCEPTION 'FAIL 1 expected 6 live fixture clubs, got %', v_n; END IF;

  SELECT * INTO r FROM public.admin_club_readiness() WHERE club_id = '00000000-0000-0000-0000-000002524001';
  IF r.request_status IS DISTINCT FROM 'denied' OR r.blockers IS DISTINCT FROM ARRAY['club_not_approved','payouts_not_enabled'] THEN
    RAISE EXCEPTION 'FAIL 1 declined: % %', r.request_status, r.blockers;
  END IF;

  SELECT * INTO r FROM public.admin_club_readiness() WHERE club_id = '00000000-0000-0000-0000-000002524002';
  IF r.request_status IS DISTINCT FROM 'pending' OR ('club_not_approved' = ANY (r.blockers)) IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL 1 waiting: % %', r.request_status, r.blockers;
  END IF;

  SELECT * INTO r FROM public.admin_club_readiness() WHERE club_id = '00000000-0000-0000-0000-000002524003';
  IF r.blockers IS DISTINCT FROM ARRAY['payouts_not_enabled'] OR r.request_status IS NOT NULL OR r.has_published_or_draft_show IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'FAIL 1 no bank account: % % %', r.blockers, r.request_status, r.has_published_or_draft_show;
  END IF;

  SELECT * INTO r FROM public.admin_club_readiness() WHERE club_id = '00000000-0000-0000-0000-000002524004';
  IF r.blockers IS DISTINCT FROM ARRAY[]::text[] OR r.has_published_or_draft_show IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'FAIL 1 no show yet: % %', r.blockers, r.has_published_or_draft_show;
  END IF;

  SELECT * INTO r FROM public.admin_club_readiness() WHERE club_id = '00000000-0000-0000-0000-000002524005';
  IF r.blockers IS DISTINCT FROM ARRAY[]::text[] OR r.has_published_or_draft_show IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'FAIL 1 ready: % %', r.blockers, r.has_published_or_draft_show;
  END IF;

  SELECT * INTO r FROM public.admin_club_readiness() WHERE club_id = '00000000-0000-0000-0000-000002524006';
  IF r.blockers IS DISTINCT FROM ARRAY[]::text[] OR r.has_published_or_draft_show IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'FAIL 1 draft only: % %', r.blockers, r.has_published_or_draft_show;
  END IF;

  IF EXISTS (SELECT 1 FROM public.admin_club_readiness() WHERE club_id = '00000000-0000-0000-0000-000002524007') THEN
    RAISE EXCEPTION 'FAIL 1 a soft-deleted club is listed';
  END IF;

  -- The blockers are the secretary list's own rule, club by club.
  FOR r IN SELECT * FROM public.admin_club_readiness() LOOP
    SELECT e.blockers INTO v_expected
      FROM myk9_2524_expected_blockers e WHERE e.club_id = r.club_id;
    IF NOT FOUND OR r.blockers IS DISTINCT FROM v_expected THEN
      RAISE EXCEPTION 'FAIL 1 blockers for % differ from club_publish_blockers_for', r.club_id;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS 1 site admin reads every live club';
END;
$$;

-- 2. Refusals
DO $$
DECLARE
  v_sub uuid;
  v_who text;
BEGIN
  FOREACH v_sub IN ARRAY ARRAY[
    '00000000-0000-0000-0000-000002524023',
    '00000000-0000-0000-0000-000002524024',
    '00000000-0000-0000-0000-000002524021']::uuid[]
  LOOP
    PERFORM set_config('request.jwt.claim.sub', v_sub::text, true);
    PERFORM set_config('request.jwt.claims',
      jsonb_build_object('sub', v_sub, 'role', 'authenticated')::text, true);
    BEGIN
      PERFORM * FROM public.admin_club_readiness();
      RAISE EXCEPTION 'FAIL 2 % was not refused', v_sub;
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;
  END LOOP;
  RAISE NOTICE 'PASS 2 club admin, secretary and plain user refused';
END;
$$;

SET LOCAL ROLE anon;
DO $$
BEGIN
  BEGIN
    PERFORM * FROM public.admin_club_readiness();
    RAISE EXCEPTION 'FAIL 2 anon was not refused';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS 2 anon refused';
  END;
END;
$$;

ROLLBACK;
