-- MYK9-2559: public.get_person_sign_in_status(uuid)
-- (20261129074700_myk9_2559_person_sign_in_status.sql).
--
--   0. Wiring: SECURITY DEFINER, STABLE, search_path pinned, open to
--      authenticated only, closed to anon and PUBLIC, and the result carries no
--      credential column.
--   1. A site admin reads a confirmed account (date, last sign-in, status), an
--      unconfirmed account (null date), a person with no account
--      (has_account false, null dates), and gets no row for a deleted or unknown
--      person. The person is found through people.auth_user_id, not people.id.
--      The invited_at column (20261130054300) is null for a self-signup and for a
--      person with no account, and set for an invited identity.
--   2. A club admin, a secretary, a plain user and a site admin whose grant
--      has expired are refused (42501); anon is
--      refused.
--
-- Run with psql -X -v ON_ERROR_STOP=1 after migrations. All fixtures roll back.

BEGIN;

DO $$
DECLARE
  v_fn regprocedure := to_regprocedure('public.get_person_sign_in_status(uuid)');
  v_cols text[];
BEGIN
  IF v_fn IS NULL THEN
    RAISE EXCEPTION 'FAIL 0 get_person_sign_in_status is missing';
  END IF;
  IF NOT (SELECT prosecdef AND provolatile = 's' FROM pg_proc WHERE oid = v_fn) THEN
    RAISE EXCEPTION 'FAIL 0 get_person_sign_in_status must be SECURITY DEFINER and STABLE';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn AND 'search_path=""' = ANY (proconfig)) THEN
    RAISE EXCEPTION 'FAIL 0 get_person_sign_in_status must pin search_path to empty';
  END IF;
  IF NOT has_function_privilege('authenticated', v_fn, 'EXECUTE')
     OR has_function_privilege('anon', v_fn, 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a
                 WHERE p.oid = v_fn AND a.grantee = 0) THEN
    RAISE EXCEPTION 'FAIL 0 get_person_sign_in_status grants are wrong';
  END IF;
  SELECT array_agg(a ORDER BY a) INTO v_cols
    FROM pg_proc p, unnest(p.proargnames) a
   WHERE p.oid = v_fn AND a <> 'p_person_id';
  IF v_cols IS DISTINCT FROM ARRAY['account_status','email_confirmed_at','has_account','invited_at','last_sign_in_at'] THEN
    RAISE EXCEPTION 'FAIL 0 unexpected result columns %', v_cols;
  END IF;
  RAISE NOTICE 'PASS 0 definer, stable, pinned, open to authenticated only, no credential columns';
END;
$$;

INSERT INTO public.people (id, first_name, last_name, email, status) VALUES
  ('00000000-0000-0000-0000-000002559011', 'MYK9-2559', 'SiteAdmin', 'myk9-2559-siteadmin@example.test', 'active'),
  ('00000000-0000-0000-0000-000002559012', 'MYK9-2559', 'ClubAdmin', 'myk9-2559-clubadmin@example.test', 'active'),
  ('00000000-0000-0000-0000-000002559013', 'MYK9-2559', 'Secretary', 'myk9-2559-secretary@example.test', 'active'),
  ('00000000-0000-0000-0000-000002559014', 'MYK9-2559', 'Confirmed', 'myk9-2559-confirmed@example.test', 'suspended'),
  ('00000000-0000-0000-0000-000002559015', 'MYK9-2559', 'Unconfirmed', 'myk9-2559-unconfirmed@example.test', 'active'),
  ('00000000-0000-0000-0000-000002559016', 'MYK9-2559', 'NoAccount', 'myk9-2559-noaccount@example.test', 'active'),
  ('00000000-0000-0000-0000-000002559017', 'MYK9-2559', 'Deleted', 'myk9-2559-deleted@example.test', 'active'),
  ('00000000-0000-0000-0000-000002559018', 'MYK9-2559', 'ExpiredAdmin', 'myk9-2559-expiredadmin@example.test', 'active'),
  ('00000000-0000-0000-0000-000002559019', 'MYK9-2559', 'Invited', 'myk9-2559-invited@example.test', 'active');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000002559021', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2559-siteadmin@example.test', '', now(), now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000002559022', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2559-clubadmin@example.test', '', now(), now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000002559023', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2559-secretary@example.test', '', now(), now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000002559024', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2559-confirmed@example.test', '', '2026-03-04 10:00:00+00', '2026-05-06 11:00:00+00', now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000002559025', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2559-unconfirmed@example.test', '', NULL, NULL, now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000002559026', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2559-expiredadmin@example.test', '', now(), now(), now(), now(), '{}', '{}', false, false, false);

-- An identity an admin invited and nobody accepted: invited_at set, never confirmed.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at,
  invited_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000002559027', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2559-invited@example.test', '', NULL, NULL,
   '2026-11-28 09:00:00+00', now(), now(), '{}', '{}', false, false, false);

UPDATE public.people SET auth_user_id = CASE id
  WHEN '00000000-0000-0000-0000-000002559019' THEN '00000000-0000-0000-0000-000002559027'::uuid
  WHEN '00000000-0000-0000-0000-000002559011' THEN '00000000-0000-0000-0000-000002559021'::uuid
  WHEN '00000000-0000-0000-0000-000002559012' THEN '00000000-0000-0000-0000-000002559022'::uuid
  WHEN '00000000-0000-0000-0000-000002559013' THEN '00000000-0000-0000-0000-000002559023'::uuid
  WHEN '00000000-0000-0000-0000-000002559014' THEN '00000000-0000-0000-0000-000002559024'::uuid
  WHEN '00000000-0000-0000-0000-000002559015' THEN '00000000-0000-0000-0000-000002559025'::uuid
  WHEN '00000000-0000-0000-0000-000002559018' THEN '00000000-0000-0000-0000-000002559026'::uuid
END
WHERE id IN ('00000000-0000-0000-0000-000002559011', '00000000-0000-0000-0000-000002559012',
             '00000000-0000-0000-0000-000002559013', '00000000-0000-0000-0000-000002559014',
             '00000000-0000-0000-0000-000002559015', '00000000-0000-0000-0000-000002559018',
             '00000000-0000-0000-0000-000002559019');

UPDATE public.people SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-000002559017';

INSERT INTO public.clubs (id, name, authorized_at)
VALUES ('00000000-0000-0000-0000-000002559001', 'MYK9-2559 Club', now());

INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000002559011', id, true, '00000000-0000-0000-0000-000002559021'
  FROM public.roles WHERE name = 'site_admin';
-- An active site_admin grant that has expired must not read.
INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id, expires_at)
SELECT '00000000-0000-0000-0000-000002559018', id, true, '00000000-0000-0000-0000-000002559026',
       now() - interval '1 day'
  FROM public.roles WHERE name = 'site_admin';
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000002559012', id, '00000000-0000-0000-0000-000002559001', true,
       '00000000-0000-0000-0000-000002559022'
  FROM public.roles WHERE name = 'club_admin';
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000002559013', id, '00000000-0000-0000-0000-000002559001', true,
       '00000000-0000-0000-0000-000002559023'
  FROM public.roles WHERE name = 'secretary';

-- 1. Site admin
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_sub CONSTANT uuid := '00000000-0000-0000-0000-000002559021';
  r record;
  v_n int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_sub::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', v_sub, 'role', 'authenticated')::text, true);

  SELECT * INTO r FROM public.get_person_sign_in_status('00000000-0000-0000-0000-000002559014');
  IF r.has_account IS NOT TRUE
     OR r.email_confirmed_at IS DISTINCT FROM '2026-03-04 10:00:00+00'::timestamptz
     OR r.last_sign_in_at IS DISTINCT FROM '2026-05-06 11:00:00+00'::timestamptz
     OR r.account_status IS DISTINCT FROM 'suspended' THEN
    RAISE EXCEPTION 'FAIL 1 confirmed account: % % % %',
      r.has_account, r.email_confirmed_at, r.last_sign_in_at, r.account_status;
  END IF;

  SELECT * INTO r FROM public.get_person_sign_in_status('00000000-0000-0000-0000-000002559015');
  IF r.has_account IS NOT TRUE OR r.email_confirmed_at IS NOT NULL OR r.last_sign_in_at IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL 1 unconfirmed account: % % %', r.has_account, r.email_confirmed_at, r.last_sign_in_at;
  END IF;
  -- A self-signup was never invited.
  IF r.invited_at IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL 1 self-signup has invited_at %', r.invited_at;
  END IF;

  SELECT * INTO r FROM public.get_person_sign_in_status('00000000-0000-0000-0000-000002559019');
  IF r.has_account IS NOT TRUE OR r.email_confirmed_at IS NOT NULL
     OR r.invited_at IS DISTINCT FROM '2026-11-28 09:00:00+00'::timestamptz THEN
    RAISE EXCEPTION 'FAIL 1 invited account: % % %', r.has_account, r.email_confirmed_at, r.invited_at;
  END IF;

  SELECT * INTO r FROM public.get_person_sign_in_status('00000000-0000-0000-0000-000002559016');
  IF r.has_account IS NOT FALSE OR r.email_confirmed_at IS NOT NULL OR r.last_sign_in_at IS NOT NULL
     OR r.invited_at IS NOT NULL OR r.account_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'FAIL 1 no account: % % % %', r.has_account, r.email_confirmed_at, r.last_sign_in_at, r.account_status;
  END IF;

  -- people.id is never auth.uid(): an auth user id passed as a person id finds nothing.
  SELECT count(*) INTO v_n FROM public.get_person_sign_in_status('00000000-0000-0000-0000-000002559024');
  IF v_n <> 0 THEN RAISE EXCEPTION 'FAIL 1 an auth user id was read as a person id'; END IF;

  SELECT count(*) INTO v_n FROM public.get_person_sign_in_status('00000000-0000-0000-0000-000002559017');
  IF v_n <> 0 THEN RAISE EXCEPTION 'FAIL 1 a deleted person returned a row'; END IF;

  SELECT count(*) INTO v_n FROM public.get_person_sign_in_status('00000000-0000-0000-0000-00000000dead');
  IF v_n <> 0 THEN RAISE EXCEPTION 'FAIL 1 an unknown person returned a row'; END IF;

  RAISE NOTICE 'PASS 1 site admin reads confirmed, unconfirmed and no-account people';
END;
$$;

-- 2. Refusals
DO $$
DECLARE
  v_sub uuid;
BEGIN
  FOREACH v_sub IN ARRAY ARRAY[
    '00000000-0000-0000-0000-000002559022',
    '00000000-0000-0000-0000-000002559023',
    '00000000-0000-0000-0000-000002559024',
    '00000000-0000-0000-0000-000002559026']::uuid[]
  LOOP
    PERFORM set_config('request.jwt.claim.sub', v_sub::text, true);
    PERFORM set_config('request.jwt.claims',
      jsonb_build_object('sub', v_sub, 'role', 'authenticated')::text, true);
    BEGIN
      PERFORM * FROM public.get_person_sign_in_status('00000000-0000-0000-0000-000002559014');
      RAISE EXCEPTION 'FAIL 2 % was not refused', v_sub;
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;
  END LOOP;
  RAISE NOTICE 'PASS 2 club admin, secretary, plain user and expired site admin refused';
END;
$$;

SET LOCAL ROLE anon;
DO $$
BEGIN
  BEGIN
    PERFORM * FROM public.get_person_sign_in_status('00000000-0000-0000-0000-000002559014');
    RAISE EXCEPTION 'FAIL 2 anon was not refused';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS 2 anon refused';
  END;
END;
$$;

ROLLBACK;
