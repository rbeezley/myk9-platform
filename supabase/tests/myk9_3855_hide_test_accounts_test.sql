-- MYK9-3855 behavioral contract: staff of a REAL club do not find test accounts, or their
-- dogs, through the directory. Practice-club staff, test accounts and the person
-- themselves are unaffected, and no signed-in caller can set or clear the mark.
--
--   real_sec      secretary of an approved, non-demo club: test rows hidden.
--   practice_sec  secretary of an approved demo club: sees them (positive control).
--   test_sec      a test account that is secretary of the real club: sees them.

BEGIN;

INSERT INTO public.roles (name, description, is_system)
VALUES ('secretary', 'MYK9-3855 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name, authorized_at, is_demo) VALUES
  ('00000000-0000-0000-0000-000003855c01', 'MYK9-3855 Real Club', now(), false),
  ('00000000-0000-0000-0000-000003855c02', 'MYK9-3855 Practice Club', now(), true);

INSERT INTO public.people (id, first_name, last_name, email) VALUES
  ('00000000-0000-0000-0000-000003855b01', 'MYK9-3855', 'RealSec', 'myk9-3855-real@example.test'),
  ('00000000-0000-0000-0000-000003855b02', 'MYK9-3855', 'PracticeSec', 'myk9-3855-practice@example.test'),
  ('00000000-0000-0000-0000-000003855b03', 'MYK9-3855', 'TestSec', 'myk9-3855-testsec@myk9t.com'),
  ('00000000-0000-0000-0000-000003855b04', 'MYK9-3855', 'Real', 'myk9-3855-exhibitor@example.test'),
  ('00000000-0000-0000-0000-000003855b05', 'MYK9-3855', 'Load', 'load-exhibitor-3855@myk9t.com'),
  ('00000000-0000-0000-0000-000003855b06', 'MYK9-3855', 'Alias', 'someone+myk9-3855@example.test'),
  ('00000000-0000-0000-0000-000003855b07', 'MYK9-3855', 'Demo', 'demo-handler-99@example.com'),
  -- A practice exhibitor typed with a made-up address stays visible.
  ('00000000-0000-0000-0000-000003855b08', 'MYK9-3855', 'Typed', 'typed@example.com');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email,
       '', now(), now(), now(), '{}', '{}', false, false, false
FROM (VALUES
  ('00000000-0000-0000-0000-000003855a01'::uuid, 'myk9-3855-real@example.test'),
  ('00000000-0000-0000-0000-000003855a02'::uuid, 'myk9-3855-practice@example.test'),
  ('00000000-0000-0000-0000-000003855a03'::uuid, 'myk9-3855-testsec@myk9t.com')
) AS u(id, email);

UPDATE public.people SET auth_user_id = ('00000000-0000-0000-0000-000003855a0' || right(id::text, 1))::uuid
WHERE id IN ('00000000-0000-0000-0000-000003855b01', '00000000-0000-0000-0000-000003855b02',
             '00000000-0000-0000-0000-000003855b03');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT f.person::uuid, r.id, f.club::uuid, true, f.auth::uuid
FROM (VALUES
  ('00000000-0000-0000-0000-000003855b01', '00000000-0000-0000-0000-000003855c01', '00000000-0000-0000-0000-000003855a01'),
  ('00000000-0000-0000-0000-000003855b02', '00000000-0000-0000-0000-000003855c02', '00000000-0000-0000-0000-000003855a02'),
  ('00000000-0000-0000-0000-000003855b03', '00000000-0000-0000-0000-000003855c01', '00000000-0000-0000-0000-000003855a03')
) AS f(person, club, auth)
JOIN public.roles r ON r.name = 'secretary';

INSERT INTO public.dogs (id, call_name, breed, owner_id) VALUES
  ('00000000-0000-0000-0000-000003855e04', 'MYK9-3855 Real Dog', 'Beagle', '00000000-0000-0000-0000-000003855b04'),
  ('00000000-0000-0000-0000-000003855e05', 'MYK9-3855 Load Dog', 'Beagle', '00000000-0000-0000-0000-000003855b05');

DO $$
DECLARE
  real_sec     uuid := '00000000-0000-0000-0000-000003855a01';
  practice_sec uuid := '00000000-0000-0000-0000-000003855a02';
  test_sec     uuid := '00000000-0000-0000-0000-000003855a03';
  marked text;
  n integer;
  caller uuid;
BEGIN
  SELECT string_agg(last_name, ',' ORDER BY last_name) INTO marked FROM public.people
  WHERE id::text LIKE '00000000-0000-0000-0000-000003855b%' AND is_test_account;
  IF marked IS DISTINCT FROM 'Demo,Load,TestSec' THEN
    RAISE EXCEPTION 'FAIL marked on insert: %', marked;
  END IF;

  SET LOCAL ROLE authenticated;

  PERFORM set_config('request.jwt.claim.sub', real_sec::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', real_sec, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO n FROM public.people
  WHERE id IN ('00000000-0000-0000-0000-000003855b05', '00000000-0000-0000-0000-000003855b07');
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL real-club secretary read % test people', n; END IF;
  SELECT count(*) INTO n FROM public.dogs WHERE id = '00000000-0000-0000-0000-000003855e05';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL real-club secretary read a test account''s dog'; END IF;
  SELECT count(*) INTO n FROM public.people
  WHERE id IN ('00000000-0000-0000-0000-000003855b01', '00000000-0000-0000-0000-000003855b04',
               '00000000-0000-0000-0000-000003855b06', '00000000-0000-0000-0000-000003855b08');
  IF n <> 4 THEN RAISE EXCEPTION 'FAIL real-club secretary read % of 4 real people', n; END IF;
  SELECT count(*) INTO n FROM public.dogs WHERE id = '00000000-0000-0000-0000-000003855e04';
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL real-club secretary cannot read a real dog'; END IF;

  -- A signed-in caller cannot set the mark on someone, or clear it.
  UPDATE public.people SET is_test_account = true
  WHERE id = '00000000-0000-0000-0000-000003855b01';
  SELECT count(*) INTO n FROM public.people
  WHERE id = '00000000-0000-0000-0000-000003855b01' AND is_test_account;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL a signed-in caller set the test mark'; END IF;
  INSERT INTO public.people (id, first_name, last_name, email, is_test_account)
  VALUES ('00000000-0000-0000-0000-000003855b09', 'MYK9-3855', 'Forged', 'forged@example.test', true);
  SELECT count(*) INTO n FROM public.people
  WHERE id = '00000000-0000-0000-0000-000003855b09' AND NOT is_test_account;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL a signed-in caller inserted a marked person'; END IF;

  FOREACH caller IN ARRAY ARRAY[practice_sec, test_sec] LOOP
    PERFORM set_config('request.jwt.claim.sub', caller::text, true);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', caller, 'role', 'authenticated')::text, true);
    SELECT count(*) INTO n FROM public.people
    WHERE id IN ('00000000-0000-0000-0000-000003855b05', '00000000-0000-0000-0000-000003855b07');
    IF n <> 2 THEN RAISE EXCEPTION 'FAIL caller % read % of 2 test people', caller, n; END IF;
    SELECT count(*) INTO n FROM public.dogs WHERE id = '00000000-0000-0000-0000-000003855e05';
    IF n <> 1 THEN RAISE EXCEPTION 'FAIL caller % cannot read the test dog', caller; END IF;
  END LOOP;

  -- The claims are still test_sec's: a test account cannot clear its own mark.
  UPDATE public.people SET is_test_account = false
  WHERE id = '00000000-0000-0000-0000-000003855b03';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL test_sec could not update its own row (% rows)', n; END IF;
  SELECT count(*) INTO n FROM public.people
  WHERE id = '00000000-0000-0000-0000-000003855b03' AND is_test_account;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL a signed-in caller cleared the test mark'; END IF;

  RESET ROLE;
END;
$$;

ROLLBACK;
