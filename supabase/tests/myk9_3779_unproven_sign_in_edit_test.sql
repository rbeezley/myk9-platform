-- Behavioral contract for 20261230232300_myk9_3779_unproven_sign_in_stays_editable.sql.
--
-- A sign-up attaches to the person on file as soon as the account is created, before the
-- email is confirmed. Until the account is proven (email confirmed, or signed in once),
-- staff who could edit that person still can, and a staff creator can still read them.
-- Once proven, the record is the account holder's (MYK9-3437).
--
-- The attach is the real one: an auth.users row adopted by handle_new_user().
-- All fixtures roll back.

BEGIN;

INSERT INTO public.roles (name, description, is_system)
VALUES ('secretary', 'MYK9-3779 fixture', true), ('exhibitor', 'MYK9-3779 fixture', true)
ON CONFLICT (name) DO NOTHING;

-- One approved club (its secretary reads the people directory) and one that is not
-- approved (its secretary reads back only the unclaimed people they created, MYK9-3411).
INSERT INTO public.clubs (id, name, authorized_at) VALUES
  ('00000000-0000-0000-0000-000037790a01', 'MYK9-3779 Approved', now()),
  ('00000000-0000-0000-0000-000037790a02', 'MYK9-3779 Unapproved', NULL);

-- b01 approved secretary, b02 unapproved secretary.
-- d01 mail-in by b01, d02 mail-in by b02, d03 tied to nobody.
INSERT INTO public.people (id, first_name, last_name, email, created_by) VALUES
  ('00000000-0000-0000-0000-000037790b01', 'P3779', 'Secretary', 'p3779-sec@example.test', NULL),
  ('00000000-0000-0000-0000-000037790b02', 'P3779', 'NewClubSecretary', 'p3779-newsec@example.test', NULL),
  ('00000000-0000-0000-0000-000037790d01', 'P3779', 'MailIn', 'p3779-m1@example.test',
   '00000000-0000-0000-0000-000037790e01'),
  ('00000000-0000-0000-0000-000037790d02', 'P3779', 'NewClubMailIn', 'p3779-m2@example.test',
   '00000000-0000-0000-0000-000037790e02'),
  ('00000000-0000-0000-0000-000037790d03', 'P3779', 'Untied', 'p3779-m3@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT auth_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       email, '', now(), now(), now(), '{}', '{}', false, false, false
FROM (VALUES
  ('00000000-0000-0000-0000-000037790e01'::uuid, 'p3779-sec@example.test'),
  ('00000000-0000-0000-0000-000037790e02'::uuid, 'p3779-newsec@example.test')
) AS fixture(auth_id, email);

UPDATE public.people SET auth_user_id = '00000000-0000-0000-0000-000037790e01'
 WHERE id = '00000000-0000-0000-0000-000037790b01';
UPDATE public.people SET auth_user_id = '00000000-0000-0000-0000-000037790e02'
 WHERE id = '00000000-0000-0000-0000-000037790b02';

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT fixture.person_id, roles.id, fixture.club_id, true, fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000037790b01'::uuid, '00000000-0000-0000-0000-000037790a01'::uuid,
   '00000000-0000-0000-0000-000037790e01'::uuid),
  ('00000000-0000-0000-0000-000037790b02'::uuid, '00000000-0000-0000-0000-000037790a02'::uuid,
   '00000000-0000-0000-0000-000037790e02'::uuid)
) AS fixture(person_id, club_id, auth_id)
JOIN public.roles ON roles.name = 'secretary';

-- The unconfirmed sign-ups: one per mail-in person.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT auth_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       email, '', NULL, now(), now(), '{}', '{}', false, false, false
FROM (VALUES
  ('00000000-0000-0000-0000-000037790f01'::uuid, 'p3779-m1@example.test'),
  ('00000000-0000-0000-0000-000037790f02'::uuid, 'p3779-m2@example.test'),
  ('00000000-0000-0000-0000-000037790f03'::uuid, 'p3779-m3@example.test')
) AS fixture(auth_id, email);

DO $$
DECLARE
  n integer;
BEGIN
  SELECT count(*) INTO n FROM public.people
   WHERE (id, auth_user_id) IN (
     ('00000000-0000-0000-0000-000037790d01'::uuid, '00000000-0000-0000-0000-000037790f01'::uuid),
     ('00000000-0000-0000-0000-000037790d02'::uuid, '00000000-0000-0000-0000-000037790f02'::uuid),
     ('00000000-0000-0000-0000-000037790d03'::uuid, '00000000-0000-0000-0000-000037790f03'::uuid)
   );
  IF n <> 3 THEN
    RAISE EXCEPTION 'FAIL fixture: sign-up attached % of 3 people', n;
  END IF;
END;
$$;

-- Asserts that every edit path, and the read, agree for the current caller.
CREATE FUNCTION pg_temp.expect_3779(p_person uuid, p_allowed boolean, p_label text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  n integer;
  v_version integer;
  rpc_ok boolean := true;
  versioned_ok boolean := true;
BEGIN
  UPDATE public.people SET phone = '555-0100' WHERE id = p_person;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF (n = 1) IS DISTINCT FROM p_allowed THEN
    RAISE EXCEPTION 'FAIL policy UPDATE, %: % row(s)', p_label, n;
  END IF;

  BEGIN
    PERFORM public.update_person_details(p_person, jsonb_build_object('city', 'Edited'));
  EXCEPTION WHEN insufficient_privilege THEN
    rpc_ok := false;
  END;
  IF rpc_ok IS DISTINCT FROM p_allowed THEN
    RAISE EXCEPTION 'FAIL update_person_details(), %', p_label;
  END IF;

  BEGIN
    SELECT p.version INTO v_version FROM public.people p WHERE p.id = p_person;
    PERFORM public.update_person_details_versioned(
      p_person, v_version, jsonb_build_object('state', 'TX'));
  EXCEPTION WHEN insufficient_privilege THEN
    versioned_ok := false;
  END;
  IF versioned_ok IS DISTINCT FROM p_allowed THEN
    RAISE EXCEPTION 'FAIL update_person_details_versioned(), %', p_label;
  END IF;

  IF coalesce(public.can_edit_person(p_person), false) IS DISTINCT FROM p_allowed THEN
    RAISE EXCEPTION 'FAIL can_edit_person(), %', p_label;
  END IF;

  IF (public.person_email_lock_facts(p_person) IS NOT NULL) IS DISTINCT FROM p_allowed THEN
    RAISE EXCEPTION 'FAIL person_email_lock_facts(), %', p_label;
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION pg_temp.expect_3779(uuid, boolean, text) TO authenticated;

SET LOCAL ROLE authenticated;

-- Unconfirmed: the creator still edits; a person tied to nobody stays closed.
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000037790e01","role":"authenticated"}', true);
SELECT pg_temp.expect_3779('00000000-0000-0000-0000-000037790d01', true,
  'approved secretary, own mail-in, unconfirmed sign-up');
SELECT pg_temp.expect_3779('00000000-0000-0000-0000-000037790d03', false,
  'approved secretary, untied person, unconfirmed sign-up');

-- The sign-in address stays locked (MYK9-710, MYK9-136): changing it would strand the
-- pending account.
DO $$
BEGIN
  UPDATE public.people SET email = 'p3779-moved@example.test'
   WHERE id = '00000000-0000-0000-0000-000037790d01';
  RAISE EXCEPTION 'FAIL secretary changed the email of a person with a pending account';
EXCEPTION WHEN insufficient_privilege OR sqlstate 'MK002' THEN NULL;
END;
$$;

SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000037790e02","role":"authenticated"}', true);
SELECT pg_temp.expect_3779('00000000-0000-0000-0000-000037790d02', true,
  'unapproved-club secretary, own mail-in, unconfirmed sign-up');
DO $$
DECLARE
  n integer;
BEGIN
  SELECT count(*) INTO n FROM public.people
   WHERE id IN ('00000000-0000-0000-0000-000037790d01', '00000000-0000-0000-0000-000037790d02',
                '00000000-0000-0000-0000-000037790d03');
  IF n <> 1 THEN
    RAISE EXCEPTION 'FAIL unapproved-club secretary reads % people, expected only their own mail-in', n;
  END IF;
END;
$$;

-- person_edit_allowed() is callable through the API with any arguments, so its answer must
-- not depend on an account's state unless the arguments are the stored person row. Caller:
-- the unapproved-club secretary, who may not edit d03 (unconfirmed, tied to nobody).
DO $$
DECLARE
  me uuid := '00000000-0000-0000-0000-000037790e02';
  other_person uuid := '00000000-0000-0000-0000-000037790d03';
  other_account uuid := '00000000-0000-0000-0000-000037790f03';
BEGIN
  IF public.person_edit_allowed(other_person, other_account, me, NULL) THEN
    RAISE EXCEPTION 'FAIL a forged creator revealed that an account is unconfirmed';
  END IF;
  IF public.person_edit_allowed('00000000-0000-0000-0000-000037790d02', other_account, me, NULL) THEN
    RAISE EXCEPTION 'FAIL another account paired with the caller''s person revealed its state';
  END IF;
  -- Positive control: the caller's own stored row still answers yes.
  IF NOT public.person_edit_allowed('00000000-0000-0000-0000-000037790d02',
       '00000000-0000-0000-0000-000037790f02', me, NULL) THEN
    RAISE EXCEPTION 'FAIL the stored row of the caller''s own mail-in was refused';
  END IF;
END;
$$;

-- Signed in once (confirmation not required by the project's settings) counts as proven.
RESET ROLE;
UPDATE auth.users SET last_sign_in_at = now() WHERE id = '00000000-0000-0000-0000-000037790f01';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000037790e01","role":"authenticated"}', true);
SELECT pg_temp.expect_3779('00000000-0000-0000-0000-000037790d01', false,
  'approved secretary after the account has signed in');

-- Confirmed: the record is the account holder's, for every staff caller.
RESET ROLE;
UPDATE auth.users SET last_sign_in_at = NULL, email_confirmed_at = now()
 WHERE id IN ('00000000-0000-0000-0000-000037790f01', '00000000-0000-0000-0000-000037790f02');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000037790e01","role":"authenticated"}', true);
SELECT pg_temp.expect_3779('00000000-0000-0000-0000-000037790d01', false,
  'approved secretary after confirmation');
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000037790e02","role":"authenticated"}', true);
SELECT pg_temp.expect_3779('00000000-0000-0000-0000-000037790d02', false,
  'unapproved-club secretary after confirmation');
DO $$
DECLARE
  n integer;
BEGIN
  SELECT count(*) INTO n FROM public.people WHERE id = '00000000-0000-0000-0000-000037790d02';
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL unapproved-club secretary still reads a confirmed account holder';
  END IF;
END;
$$;

-- The account holder keeps their own record.
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000037790f01","role":"authenticated"}', true);
SELECT pg_temp.expect_3779('00000000-0000-0000-0000-000037790d01', true,
  'account holder after confirmation');

RESET ROLE;
DO $$
BEGIN
  IF has_function_privilege('anon', 'private.person_sign_in_is_proven(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon can execute person_sign_in_is_proven()';
  END IF;
  RAISE NOTICE 'PASS MYK9-3779: an unproven sign-in leaves staff edit rights as they were; a proven one closes them';
END;
$$;

ROLLBACK;
