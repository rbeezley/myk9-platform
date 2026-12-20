-- MYK9-3261: get_my_owned_dog_ids returns the caller's owned dog ids, soft-deleted dogs included
-- (the My Entries read needs the set is_own_entry matches), never another person's dog, and is
-- not executable by PUBLIC or anon. All fixtures roll back.

BEGIN;

INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  ('00000000-0000-0000-0000-000000326111', 'MYK9-3261', 'Owner', 'myk9-3261-owner@example.test'),
  ('00000000-0000-0000-0000-000000326112', 'MYK9-3261', 'Other', 'myk9-3261-other@example.test');

-- handle_new_user adopts the people rows by email.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  (
    '00000000-0000-0000-0000-000000326201',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'myk9-3261-owner@example.test', '', now(),
    now(), now(), '{}', '{}', false, false, false
  ),
  (
    '00000000-0000-0000-0000-000000326202',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'myk9-3261-other@example.test', '', now(),
    now(), now(), '{}', '{}', false, false, false
  );

INSERT INTO public.dogs (id, call_name, breed, owner_id, co_owner_id, deleted_at)
VALUES
  ('00000000-0000-0000-0000-000000326301', 'Live', 'Border Collie', '00000000-0000-0000-0000-000000326111', NULL, NULL),
  ('00000000-0000-0000-0000-000000326302', 'Deleted', 'Border Collie', '00000000-0000-0000-0000-000000326111', NULL, now()),
  ('00000000-0000-0000-0000-000000326303', 'Theirs', 'Border Collie', '00000000-0000-0000-0000-000000326112', NULL, NULL),
  ('00000000-0000-0000-0000-000000326304', 'Co-owned', 'Border Collie', '00000000-0000-0000-0000-000000326112', '00000000-0000-0000-0000-000000326111', NULL);

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.get_my_owned_dog_ids()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon can execute get_my_owned_dog_ids';
  END IF;
  IF has_function_privilege('public', 'public.get_my_owned_dog_ids()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL PUBLIC can execute get_my_owned_dog_ids';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.get_my_owned_dog_ids()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL authenticated cannot execute get_my_owned_dog_ids';
  END IF;
  RAISE NOTICE 'PASS get_my_owned_dog_ids execution is authenticated-only';
END;
$$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000326201', true);
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000326201","role":"authenticated"}',
  true
);

DO $$
DECLARE
  v_ids uuid[];
  v_person uuid[];
BEGIN
  SELECT array_agg(DISTINCT g.person_id) INTO v_person FROM public.get_my_owned_dog_ids() AS g;
  IF v_person IS DISTINCT FROM ARRAY['00000000-0000-0000-0000-000000326111'::uuid] THEN
    RAISE EXCEPTION 'FAIL owner rows carried person ids %, expected the caller''s own person id', v_person;
  END IF;
  SELECT array_agg(g.dog_id ORDER BY g.dog_id) INTO v_ids FROM public.get_my_owned_dog_ids() AS g;
  IF v_ids IS DISTINCT FROM ARRAY[
    '00000000-0000-0000-0000-000000326301'::uuid,
    '00000000-0000-0000-0000-000000326302'::uuid
  ] THEN
    RAISE EXCEPTION 'FAIL owner got %, expected the live and the soft-deleted dog only (not the other person''s, not the co-owned one)', v_ids;
  END IF;
  RAISE NOTICE 'PASS owner gets own dogs including soft-deleted, not others or co-owned (is_own_entry parity)';
END;
$$;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000326202', true);
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000326202","role":"authenticated"}',
  true
);

DO $$
DECLARE
  v_ids uuid[];
BEGIN
  SELECT array_agg(g.dog_id ORDER BY g.dog_id) INTO v_ids FROM public.get_my_owned_dog_ids() AS g;
  IF v_ids IS DISTINCT FROM ARRAY['00000000-0000-0000-0000-000000326303'::uuid,
                                   '00000000-0000-0000-0000-000000326304'::uuid] THEN
    RAISE EXCEPTION 'FAIL other person got %', v_ids;
  END IF;
  RAISE NOTICE 'PASS another caller gets only their own dogs';
END;
$$;

-- A caller who owns no dog still learns their person id (one row, NULL dog_id).
RESET ROLE;
INSERT INTO public.people (id, first_name, last_name, email)
VALUES ('00000000-0000-0000-0000-000000326113', 'MYK9-3261', 'Dogless', 'myk9-3261-dogless@example.test');
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (
  '00000000-0000-0000-0000-000000326203',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'myk9-3261-dogless@example.test', '', now(),
  now(), now(), '{}', '{}', false, false, false
);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000326203', true);
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000326203","role":"authenticated"}',
  true
);

DO $$
DECLARE
  v_person uuid;
  v_dog uuid;
BEGIN
  -- STRICT: exactly one row. (PostgreSQL has no min(uuid), so no aggregate here.)
  SELECT g.person_id, g.dog_id INTO STRICT v_person, v_dog
  FROM public.get_my_owned_dog_ids() AS g;
  IF v_person IS DISTINCT FROM '00000000-0000-0000-0000-000000326113'::uuid OR v_dog IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL dogless caller got person %, dog %', v_person, v_dog;
  END IF;
  RAISE NOTICE 'PASS a caller with no dogs gets their person id and a NULL dog';
END;
$$;

ROLLBACK;
