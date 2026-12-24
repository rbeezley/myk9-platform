-- Behavioral contract for 20261224011700_myk9_3437_account_holders_own_their_record.sql.
--
-- Show staff change contact details only for people who have no sign-in. Naming a person
-- as handler on an entry does not make them a person the show manages. A secretary still
-- edits a no-account person whose dog is entered in her show, still fills a blank address
-- for an entry, and everyone still edits their own record.
--
-- All fixtures roll back.

BEGIN;

INSERT INTO public.clubs (id, name, authorized_at) VALUES
  ('00000000-0000-0000-0000-000034370a10', 'MYK9-3437 Club', now());

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000034370a20', 'MYK9-3437 Show', 'AKC',
        current_date + 5, current_date + 6, '00000000-0000-0000-0000-000034370a10', 'published');

-- a01 secretary; a02 account holder, only ever a handler; a03 account holder who owns an
-- entered dog; a04 no account, owns an entered dog; a05 no account, only ever a handler.
INSERT INTO public.people (id, first_name, last_name, email) VALUES
  ('00000000-0000-0000-0000-000034370a01', 'MYK9-3437', 'Secretary', 'myk9-3437-sec@example.test'),
  ('00000000-0000-0000-0000-000034370a02', 'MYK9-3437', 'AccountHandler', 'myk9-3437-handler@example.test'),
  ('00000000-0000-0000-0000-000034370a03', 'MYK9-3437', 'AccountOwner', 'myk9-3437-owner@example.test'),
  ('00000000-0000-0000-0000-000034370a04', 'MYK9-3437', 'MailInOwner', 'myk9-3437-mailin@example.test'),
  ('00000000-0000-0000-0000-000034370a05', 'MYK9-3437', 'MailInHandler', 'myk9-3437-mailin2@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT auth_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       email, '', now(), now(), now(), '{}', '{}', false, false, false
FROM (VALUES
  ('00000000-0000-0000-0000-000034370b01'::uuid, 'myk9-3437-sec@example.test'),
  ('00000000-0000-0000-0000-000034370b02'::uuid, 'myk9-3437-handler@example.test'),
  ('00000000-0000-0000-0000-000034370b03'::uuid, 'myk9-3437-owner@example.test')
) AS fixture(auth_id, email);

UPDATE public.people
SET auth_user_id = fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000034370a01'::uuid, '00000000-0000-0000-0000-000034370b01'::uuid),
  ('00000000-0000-0000-0000-000034370a02'::uuid, '00000000-0000-0000-0000-000034370b02'::uuid),
  ('00000000-0000-0000-0000-000034370a03'::uuid, '00000000-0000-0000-0000-000034370b03'::uuid)
) AS fixture(person_id, auth_id)
WHERE public.people.id = fixture.person_id;

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000034370a01', roles.id,
       '00000000-0000-0000-0000-000034370a10', true, '00000000-0000-0000-0000-000034370b01'
FROM public.roles WHERE roles.name = 'secretary';

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id) VALUES
  ('00000000-0000-0000-0000-000034370c03', 'MYK9-3437 Held', 'Held', 'Beagle', 'active',
   '00000000-0000-0000-0000-000034370a03'),
  ('00000000-0000-0000-0000-000034370c04', 'MYK9-3437 Mailin', 'Mailin', 'Beagle', 'active',
   '00000000-0000-0000-0000-000034370a04');

-- Both dogs are entered; a02 and a05 are only named as handlers.
INSERT INTO public.entries (id, show_id, dog_id, handler_id, handler) VALUES
  ('00000000-0000-0000-0000-000034370d03', '00000000-0000-0000-0000-000034370a20',
   '00000000-0000-0000-0000-000034370c03', '00000000-0000-0000-0000-000034370a02', 'Named Handler'),
  ('00000000-0000-0000-0000-000034370d04', '00000000-0000-0000-0000-000034370a20',
   '00000000-0000-0000-0000-000034370c04', '00000000-0000-0000-0000-000034370a05', 'Named Handler');

-- A secretary of a club still waiting for approval, and her show.
INSERT INTO public.clubs (id, name) VALUES
  ('00000000-0000-0000-0000-000034370a11', 'MYK9-3437 Waiting Club');
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000034370a21', 'MYK9-3437 Waiting Show', 'AKC',
        current_date + 5, current_date + 6, '00000000-0000-0000-0000-000034370a11', 'draft');
INSERT INTO public.people (id, first_name, last_name, email) VALUES
  ('00000000-0000-0000-0000-000034370a06', 'MYK9-3437', 'Waiting', 'myk9-3437-wait@example.test');
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES ('00000000-0000-0000-0000-000034370b06', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'myk9-3437-wait@example.test', '', now(), now(), now(),
  '{}', '{}', false, false, false);
UPDATE public.people SET auth_user_id = '00000000-0000-0000-0000-000034370b06'
WHERE id = '00000000-0000-0000-0000-000034370a06';
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000034370a06', roles.id,
       '00000000-0000-0000-0000-000034370a11', true, '00000000-0000-0000-0000-000034370b06'
FROM public.roles WHERE roles.name = 'secretary';

-- a07: a mail-in person the waiting club's secretary added herself.
INSERT INTO public.people (id, first_name, last_name, email, created_by) VALUES
  ('00000000-0000-0000-0000-000034370a07', 'MYK9-3437', 'HerMailIn', 'myk9-3437-mailin3@example.test',
   '00000000-0000-0000-0000-000034370b06');
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id) VALUES
  ('00000000-0000-0000-0000-000034370c07', 'MYK9-3437 Hers', 'Hers', 'Beagle', 'active',
   '00000000-0000-0000-0000-000034370a07');

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  secretary uuid := '00000000-0000-0000-0000-000034370b01';
  expectation record;
  rpc_ok boolean;
  n integer;
BEGIN
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', secretary, 'role', 'authenticated')::text, true);

  FOR expectation IN
    SELECT * FROM (VALUES
      ('00000000-0000-0000-0000-000034370a02'::uuid, false, 'an account holder named only as handler'),
      ('00000000-0000-0000-0000-000034370a03'::uuid, false, 'an account holder whose dog is entered'),
      ('00000000-0000-0000-0000-000034370a04'::uuid, true,  'a no-account owner whose dog is entered'),
      ('00000000-0000-0000-0000-000034370a05'::uuid, false, 'a no-account person named only as handler')
    ) AS v(person_id, allowed, label)
  LOOP
    UPDATE public.people SET phone = '555-0100' WHERE id = expectation.person_id;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF (n = 1) IS DISTINCT FROM expectation.allowed THEN
      RAISE EXCEPTION 'FAIL direct UPDATE on % changed % row(s)', expectation.label, n;
    END IF;

    BEGIN
      PERFORM public.update_person_details(expectation.person_id, jsonb_build_object('city', 'Edited'));
      rpc_ok := true;
    EXCEPTION WHEN insufficient_privilege THEN
      rpc_ok := false;
    END;
    IF rpc_ok IS DISTINCT FROM expectation.allowed THEN
      RAISE EXCEPTION 'FAIL update_person_details() on %', expectation.label;
    END IF;

    -- An empty patch is the read-back: it returns the row, so it must be refused too.
    BEGIN
      PERFORM public.update_person_details(expectation.person_id, '{}'::jsonb);
      rpc_ok := true;
    EXCEPTION WHEN insufficient_privilege THEN
      rpc_ok := false;
    END;
    IF rpc_ok IS DISTINCT FROM expectation.allowed THEN
      RAISE EXCEPTION 'FAIL read-back through update_person_details() on %', expectation.label;
    END IF;

    IF public.can_edit_person(expectation.person_id) IS DISTINCT FROM expectation.allowed THEN
      RAISE EXCEPTION 'FAIL can_edit_person() on %', expectation.label;
    END IF;
  END LOOP;

  -- Staff of a club waiting for approval reach only the people they added: not an
  -- account holder, and not a mail-in person someone else added.
  PERFORM set_config('request.jwt.claims', jsonb_build_object(
    'sub', '00000000-0000-0000-0000-000034370b06', 'role', 'authenticated')::text, true);
  FOR expectation IN
    SELECT * FROM (VALUES
      ('00000000-0000-0000-0000-000034370c03'::uuid, 'an account holder'),
      ('00000000-0000-0000-0000-000034370c04'::uuid, 'another club''s mail-in person')
    ) AS v(dog_id, label)
  LOOP
    BEGIN
      PERFORM public.fill_entry_owner_address(
        '00000000-0000-0000-0000-000034370a21', expectation.dog_id,
        '9 Other Rd', 'Elsewhere', 'TX', '75001');
      RAISE EXCEPTION 'FAIL an unapproved club''s secretary reached the address of %', expectation.label;
    EXCEPTION WHEN insufficient_privilege THEN
      IF SQLERRM NOT LIKE 'Permission denied for the owner of dog%' THEN
        RAISE EXCEPTION 'FAIL refused for the wrong reason: %', SQLERRM;
      END IF;
    END;
  END LOOP;
  -- Positive control: the same caller fills the address of a mail-in person she added.
  SELECT count(*) INTO n FROM public.fill_entry_owner_address(
    '00000000-0000-0000-0000-000034370a21', '00000000-0000-0000-0000-000034370c07',
    '2 Oak St', 'Peoria', 'IL', '61601') AS filled
  WHERE filled.street_address = '2 Oak St';
  IF n <> 1 THEN
    RAISE EXCEPTION 'FAIL the waiting club''s secretary could not fill her own mail-in address (% row)', n;
  END IF;
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', secretary, 'role', 'authenticated')::text, true);

  -- A missing address may still be filled for an entry, account holder or not.
  SELECT count(*) INTO n FROM public.fill_entry_owner_address(
    '00000000-0000-0000-0000-000034370a20', '00000000-0000-0000-0000-000034370c03',
    '1 Elm St', 'Peoria', 'IL', '61601') AS filled
  WHERE filled.street_address = '1 Elm St';
  IF n <> 1 THEN
    RAISE EXCEPTION 'FAIL the secretary could not fill a blank address (% row)', n;
  END IF;

  -- The account holder keeps her own record.
  PERFORM set_config('request.jwt.claims', jsonb_build_object(
    'sub', '00000000-0000-0000-0000-000034370b02', 'role', 'authenticated')::text, true);
  UPDATE public.people SET phone = '555-0102' WHERE id = '00000000-0000-0000-0000-000034370a02';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN
    RAISE EXCEPTION 'FAIL the account holder could not edit her own record (% row)', n;
  END IF;
END;
$$;

RESET ROLE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.people
    WHERE id IN ('00000000-0000-0000-0000-000034370a03', '00000000-0000-0000-0000-000034370a05')
      AND (phone IS NOT NULL OR city = 'Edited')
  ) THEN
    RAISE EXCEPTION 'FAIL a refused edit reached the row';
  END IF;
  RAISE NOTICE 'PASS myk9_3437_account_holder_record_test';
END;
$$;

ROLLBACK;
