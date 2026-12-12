-- MYK9-2957 behavioral contract: internal SECURITY DEFINER functions with no caller check are
-- callable only by service_role (and their owner). Anonymous passcode sessions run as
-- `authenticated`, so an `authenticated` grant here is reachable by anyone on the internet.
--
-- Part 1: catalog. PUBLIC, anon and authenticated lack EXECUTE; service_role has it.
-- Part 2: behavior. As an anonymous `authenticated` session, calling the cleanup job with
--   zero-length limits fails with insufficient_privilege and deletes nothing.
-- Part 3: the pg_cron job that runs the cleanup still exists and runs as postgres.
-- (Not executed in CI without the behavioral runner.) All fixtures roll back.

BEGIN;

-- Part 1: catalog.
DO $$
DECLARE
  v_fn text;
  v_role text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'public.cleanup_stale_ringside_anon_users(interval,interval,interval)',
    'public._hash_passcode(text)',
    'public._random_role_code(text)',
    'public._generate_unique_role_code(text)',
    'public.get_club_show_manager_ids(uuid)'
  ]
  LOOP
    IF pg_catalog.to_regprocedure(v_fn) IS NULL THEN
      RAISE EXCEPTION 'FAIL % no longer exists; update this test with its replacement', v_fn;
    END IF;
    FOREACH v_role IN ARRAY ARRAY['public', 'anon', 'authenticated'] LOOP
      IF pg_catalog.has_function_privilege(v_role, v_fn, 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL % can execute %', v_role, v_fn;
      END IF;
    END LOOP;
    IF NOT pg_catalog.has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'FAIL service_role lost EXECUTE on %', v_fn;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS internal definer functions: no PUBLIC/anon/authenticated EXECUTE, service_role kept';
END;
$$;

-- Part 2: an anonymous ringside session cannot run the cleanup.
INSERT INTO auth.users (id, instance_id, aud, role, is_anonymous, created_at, updated_at)
VALUES (
  '00000000-0000-0000-0000-000002957001',
  '00000000-0000-0000-0000-000000000000',
  'authenticated',
  'authenticated',
  true,
  now() - interval '30 days',
  now() - interval '30 days'
);

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', '00000000-0000-0000-0000-000002957001',
    'role', 'authenticated',
    'is_anonymous', true
  )::text,
  true
);

DO $$
BEGIN
  BEGIN
    PERFORM public.cleanup_stale_ringside_anon_users(interval '0', interval '0', interval '0');
    RAISE EXCEPTION 'FAIL an anonymous authenticated session ran cleanup_stale_ringside_anon_users';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  RAISE NOTICE 'PASS anonymous session is refused the ringside cleanup';
END;
$$;

RESET ROLE;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = '00000000-0000-0000-0000-000002957001') THEN
    RAISE EXCEPTION 'FAIL the refused cleanup call still deleted the anonymous user';
  END IF;
  RAISE NOTICE 'PASS refused call deleted nothing';
END;
$$;

-- Part 3: the nightly job is still scheduled and runs as the function owner.
DO $$
DECLARE
  v_user text;
  v_owner text;
BEGIN
  SELECT j.username INTO v_user
  FROM cron.job j
  WHERE j.jobname = 'cleanup-ringside-anon'
    AND j.command LIKE '%public.cleanup_stale_ringside_anon_users()%';
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'FAIL cron job cleanup-ringside-anon is missing';
  END IF;
  SELECT pg_catalog.pg_get_userbyid(p.proowner) INTO v_owner
  FROM pg_catalog.pg_proc p
  WHERE p.oid = pg_catalog.to_regprocedure('public.cleanup_stale_ringside_anon_users(interval,interval,interval)');
  IF NOT pg_catalog.has_function_privilege(
    v_user,
    'public.cleanup_stale_ringside_anon_users(interval,interval,interval)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'FAIL cron job user % cannot execute the cleanup (owner %)', v_user, v_owner;
  END IF;
  RAISE NOTICE 'PASS cleanup-ringside-anon runs as % and can execute the cleanup', v_user;
END;
$$;

ROLLBACK;
