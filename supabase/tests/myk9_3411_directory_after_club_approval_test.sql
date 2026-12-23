-- MYK9-3411 behavioral contract: the shared people/dog directory (people_select, dogs_select,
-- dog_registrations_select through dogs_select) opens for a club's staff only once myK9Show
-- has approved the club (clubs.authorized_at). Owner decision 2026-12-23, "Only after
-- approval": a brand-new club's admin/secretary can still add people and dogs and read back
-- what they added; searching existing ones opens on approval.
--
-- Callers:
--   new_admin   club_admin + club-wide secretary of an UNAPPROVED club (what request_new_club
--               grants). Closed directory, read-back of own unclaimed people and own dogs.
--               Then the club is approved: directory opens. Then revoked: closes again.
--   show_sec    show-scoped secretary on an unapproved club's show: closed.
--   ex_sec      created a person while a secretary, role since ended: no read-back.
--   exhibitor   no staff role: no read-back arm even for a dog row stamped as theirs.
--
-- Every denial has a positive control on the same relation for the same or a sibling caller.

BEGIN;

INSERT INTO public.roles (name, description, is_system)
VALUES ('secretary', 'MYK9-3411 fixture', true)
ON CONFLICT (name) DO NOTHING;
INSERT INTO public.roles (name, description, is_system)
VALUES ('club_admin', 'MYK9-3411 fixture', true)
ON CONFLICT (name) DO NOTHING;

-- c01 unapproved (fresh request_new_club shape), c02 approved but soft-deleted.
INSERT INTO public.clubs (id, name, authorized_at) VALUES
  ('00000000-0000-0000-0000-000003411c01', 'MYK9-3411 New Club', NULL),
  ('00000000-0000-0000-0000-000003411c02', 'MYK9-3411 Deleted Club', now());

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000003411d01', 'MYK9-3411 Draft Show', 'AKC', current_date, current_date,
        '00000000-0000-0000-0000-000003411c01', 'draft');

INSERT INTO public.people (id, first_name, last_name, email, auth_user_id) VALUES
  ('00000000-0000-0000-0000-000003411b01', 'MYK9-3411', 'NewAdmin',  'myk9-3411-new@example.test', NULL),
  ('00000000-0000-0000-0000-000003411b02', 'MYK9-3411', 'ShowSec',   'myk9-3411-showsec@example.test', NULL),
  ('00000000-0000-0000-0000-000003411b03', 'MYK9-3411', 'ExSec',     'myk9-3411-exsec@example.test', NULL),
  ('00000000-0000-0000-0000-000003411b04', 'MYK9-3411', 'Exhibitor', 'myk9-3411-exhibitor@example.test', NULL),
  -- Someone already on the platform: the contact details MYK9-3411 is about.
  ('00000000-0000-0000-0000-000003411b05', 'MYK9-3411', 'Existing',  'myk9-3411-other@example.test', NULL),
  ('00000000-0000-0000-0000-000003411b07', 'MYK9-3411', 'DelSec',    'myk9-3411-delsec@example.test', NULL),
  -- new_admin typed this one in; the person has since signed up and claimed it (linked below).
  ('00000000-0000-0000-0000-000003411b16', 'MYK9-3411', 'Claimed',   'myk9-3411-claimer@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000003411a01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-3411-new@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000003411a02', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-3411-showsec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000003411a03', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-3411-exsec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000003411a04', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-3411-exhibitor@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000003411a05', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-3411-other@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000003411a06', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-3411-claimer@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000003411a07', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-3411-delsec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

UPDATE public.people AS person
SET auth_user_id = fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000003411b01'::uuid, '00000000-0000-0000-0000-000003411a01'::uuid),
  ('00000000-0000-0000-0000-000003411b02'::uuid, '00000000-0000-0000-0000-000003411a02'::uuid),
  ('00000000-0000-0000-0000-000003411b03'::uuid, '00000000-0000-0000-0000-000003411a03'::uuid),
  ('00000000-0000-0000-0000-000003411b04'::uuid, '00000000-0000-0000-0000-000003411a04'::uuid),
  ('00000000-0000-0000-0000-000003411b05'::uuid, '00000000-0000-0000-0000-000003411a05'::uuid),
  ('00000000-0000-0000-0000-000003411b07'::uuid, '00000000-0000-0000-0000-000003411a07'::uuid),
  ('00000000-0000-0000-0000-000003411b16'::uuid, '00000000-0000-0000-0000-000003411a06'::uuid)
) AS fixture(person_id, auth_id)
WHERE person.id = fixture.person_id;

-- new_admin: club_admin + club-wide secretary of the unapproved club (request_new_club's grants).
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000003411b01', roles.id, '00000000-0000-0000-0000-000003411c01',
       true, '00000000-0000-0000-0000-000003411a01'
FROM public.roles WHERE roles.name IN ('club_admin', 'secretary');

-- show_sec: secretary scoped to the unapproved club's show only.
INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000003411b02', roles.id, '00000000-0000-0000-0000-000003411c01',
       '00000000-0000-0000-0000-000003411d01', true, '00000000-0000-0000-0000-000003411a02'
FROM public.roles WHERE roles.name = 'secretary';

-- ex_sec: a secretary row that has ended.
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000003411b03', roles.id, '00000000-0000-0000-0000-000003411c01',
       false, '00000000-0000-0000-0000-000003411a03'
FROM public.roles WHERE roles.name = 'secretary';

-- del_sec: secretary of an approved club that has been deleted.
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000003411b07', roles.id, '00000000-0000-0000-0000-000003411c02',
       true, '00000000-0000-0000-0000-000003411a07'
FROM public.roles WHERE roles.name = 'secretary';

-- Deleted after the grant (a role cannot be granted on a deleted club).
UPDATE public.clubs SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-000003411c02';

-- A dog of the existing person, with a registration.
INSERT INTO public.dogs (id, call_name, breed, owner_id) VALUES
  ('00000000-0000-0000-0000-000003411e05', 'MYK9-3411 Existing Dog', 'Labrador Retriever', '00000000-0000-0000-0000-000003411b05');
INSERT INTO public.dog_registrations (id, dog_id, organization, registration_number)
VALUES ('00000000-0000-0000-0000-000003411f05', '00000000-0000-0000-0000-000003411e05', 'AKC', 'MYK93411001');

-- Rows "created" by callers (created_by is stamped from auth.uid() by the attribution trigger
-- for API roles; a superuser fixture keeps what it supplies).
INSERT INTO public.people (id, first_name, last_name, email, auth_user_id, created_by) VALUES
  -- ex_sec typed this one in while she was a secretary.
  ('00000000-0000-0000-0000-000003411b13', 'MYK9-3411', 'ExSecMailIn', 'myk9-3411-exsec-mailin@example.test', NULL, '00000000-0000-0000-0000-000003411a03');
UPDATE public.people SET created_by = '00000000-0000-0000-0000-000003411a01'
WHERE id = '00000000-0000-0000-0000-000003411b16';
INSERT INTO public.dogs (id, call_name, breed, owner_id, created_by) VALUES
  -- A dog stamped with the exhibitor as creator but owned by someone else (transferred).
  ('00000000-0000-0000-0000-000003411e14', 'MYK9-3411 Transferred', 'Labrador Retriever', '00000000-0000-0000-0000-000003411b05', '00000000-0000-0000-0000-000003411a04');

DO $$
DECLARE
  new_admin uuid := '00000000-0000-0000-0000-000003411a01';
  show_sec  uuid := '00000000-0000-0000-0000-000003411a02';
  ex_sec    uuid := '00000000-0000-0000-0000-000003411a03';
  exhibitor uuid := '00000000-0000-0000-0000-000003411a04';
  del_sec   uuid := '00000000-0000-0000-0000-000003411a07';
  n integer;
BEGIN
  SET LOCAL ROLE authenticated;

  ------------------------------------------------------------------
  -- new_admin, club NOT approved: directory closed.
  ------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', new_admin::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', new_admin, 'role', 'authenticated')::text, true);

  IF (SELECT public.can_read_dog_directory()) THEN
    RAISE EXCEPTION 'FAIL can_read_dog_directory() is true for the admin/secretary of an UNAPPROVED club';
  END IF;

  SELECT count(*) INTO n FROM public.people WHERE id = '00000000-0000-0000-0000-000003411b05';
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL unapproved-club secretary read % row(s) of an existing person''s contact details', n;
  END IF;
  SELECT count(*) INTO n FROM public.dogs WHERE id = '00000000-0000-0000-0000-000003411e05';
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL unapproved-club secretary read % row(s) of an existing person''s dog', n;
  END IF;
  SELECT count(*) INTO n FROM public.dog_registrations WHERE id = '00000000-0000-0000-0000-000003411f05';
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL unapproved-club secretary read % registration row(s) of an existing dog', n;
  END IF;
  -- A person she created who has since claimed the row is theirs now, not hers.
  SELECT count(*) INTO n FROM public.people WHERE id = '00000000-0000-0000-0000-000003411b16';
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL unapproved-club secretary read % row(s) of a person who claimed the row she created', n;
  END IF;

  -- Positive controls: herself, and what she adds now (through the real insert policies and
  -- the created_by attribution trigger).
  SELECT count(*) INTO n FROM public.people WHERE id = '00000000-0000-0000-0000-000003411b01';
  IF n <> 1 THEN
    RAISE EXCEPTION 'FAIL unapproved-club secretary cannot read her own person row (% rows)', n;
  END IF;

  INSERT INTO public.people (id, first_name, last_name, email)
  VALUES ('00000000-0000-0000-0000-000003411b11', 'MYK9-3411', 'MailIn', 'myk9-3411-mailin@example.test');
  INSERT INTO public.dogs (id, call_name, breed, owner_id)
  VALUES ('00000000-0000-0000-0000-000003411e11', 'MYK9-3411 MailIn Dog', 'Beagle', '00000000-0000-0000-0000-000003411b11');
  INSERT INTO public.dog_registrations (id, dog_id, organization, registration_number)
  VALUES ('00000000-0000-0000-0000-000003411f11', '00000000-0000-0000-0000-000003411e11', 'AKC', 'MYK93411011');

  SELECT count(*) INTO n FROM public.people WHERE id = '00000000-0000-0000-0000-000003411b11';
  IF n <> 1 THEN
    RAISE EXCEPTION 'FAIL unapproved-club secretary cannot read back the person she just added (% rows)', n;
  END IF;
  SELECT count(*) INTO n FROM public.dogs WHERE id = '00000000-0000-0000-0000-000003411e11';
  IF n <> 1 THEN
    RAISE EXCEPTION 'FAIL unapproved-club secretary cannot read back the dog she just added (% rows)', n;
  END IF;
  SELECT count(*) INTO n FROM public.dog_registrations WHERE id = '00000000-0000-0000-0000-000003411f11';
  IF n <> 1 THEN
    RAISE EXCEPTION 'FAIL unapproved-club secretary cannot read back the registration she just added (% rows)', n;
  END IF;
  -- The owner embed the entry screens use resolves for her own mail-in.
  SELECT count(*) INTO n FROM public.dogs d JOIN public.people p ON p.id = d.owner_id
  WHERE d.id = '00000000-0000-0000-0000-000003411e11';
  IF n <> 1 THEN
    RAISE EXCEPTION 'FAIL unapproved-club secretary cannot see the owner of the dog she just added';
  END IF;

  ------------------------------------------------------------------
  -- show_sec on the unapproved club's show: closed. del_sec on a deleted club: closed.
  ------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', show_sec::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', show_sec, 'role', 'authenticated')::text, true);
  IF (SELECT public.can_read_dog_directory()) THEN
    RAISE EXCEPTION 'FAIL can_read_dog_directory() is true for a show-scoped secretary on an UNAPPROVED club';
  END IF;
  SELECT count(*) INTO n FROM public.people WHERE id = '00000000-0000-0000-0000-000003411b05';
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL show-scoped secretary of an unapproved club read % existing person row(s)', n;
  END IF;

  PERFORM set_config('request.jwt.claim.sub', del_sec::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', del_sec, 'role', 'authenticated')::text, true);
  IF (SELECT public.can_read_dog_directory()) THEN
    RAISE EXCEPTION 'FAIL can_read_dog_directory() is true for the secretary of a DELETED club';
  END IF;

  ------------------------------------------------------------------
  -- ex_sec: role ended, no read-back of the person she typed in.
  ------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', ex_sec::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', ex_sec, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO n FROM public.people WHERE id = '00000000-0000-0000-0000-000003411b13';
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL a former secretary still reads % row(s) of a person she created', n;
  END IF;

  ------------------------------------------------------------------
  -- exhibitor: no staff role, so the created_by arm does not apply; her own dog does.
  ------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', exhibitor::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', exhibitor, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO n FROM public.dogs WHERE id = '00000000-0000-0000-0000-000003411e14';
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL an exhibitor reads % row(s) of a dog stamped as hers but owned by someone else', n;
  END IF;
  INSERT INTO public.dogs (id, call_name, breed, owner_id)
  VALUES ('00000000-0000-0000-0000-000003411e04', 'MYK9-3411 Own Dog', 'Beagle', '00000000-0000-0000-0000-000003411b04');
  SELECT count(*) INTO n FROM public.dogs WHERE id = '00000000-0000-0000-0000-000003411e04';
  IF n <> 1 THEN
    RAISE EXCEPTION 'FAIL an exhibitor cannot read her own dog (% rows)', n;
  END IF;

  RESET ROLE;

  ------------------------------------------------------------------
  -- Approve the club: new_admin and show_sec get the directory.
  ------------------------------------------------------------------
  UPDATE public.clubs SET authorized_at = now() WHERE id = '00000000-0000-0000-0000-000003411c01';

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', new_admin::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', new_admin, 'role', 'authenticated')::text, true);
  IF NOT (SELECT public.can_read_dog_directory()) THEN
    RAISE EXCEPTION 'FAIL can_read_dog_directory() is false for the admin/secretary of an APPROVED club';
  END IF;
  SELECT count(*) INTO n FROM public.people
  WHERE id IN ('00000000-0000-0000-0000-000003411b05', '00000000-0000-0000-0000-000003411b16');
  IF n <> 2 THEN
    RAISE EXCEPTION 'FAIL approved-club secretary read % of 2 existing people (mail-in search)', n;
  END IF;
  SELECT count(*) INTO n FROM public.dogs WHERE id = '00000000-0000-0000-0000-000003411e05';
  IF n <> 1 THEN
    RAISE EXCEPTION 'FAIL approved-club secretary read % of 1 existing dog (mail-in search)', n;
  END IF;
  SELECT count(*) INTO n FROM public.dog_registrations WHERE id = '00000000-0000-0000-0000-000003411f05';
  IF n <> 1 THEN
    RAISE EXCEPTION 'FAIL approved-club secretary read % of 1 existing registration', n;
  END IF;

  PERFORM set_config('request.jwt.claim.sub', show_sec::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', show_sec, 'role', 'authenticated')::text, true);
  IF NOT (SELECT public.can_read_dog_directory()) THEN
    RAISE EXCEPTION 'FAIL can_read_dog_directory() is false for a show-scoped secretary on an APPROVED club (MYK9-854)';
  END IF;

  RESET ROLE;

  ------------------------------------------------------------------
  -- Revoke approval: the directory closes again.
  ------------------------------------------------------------------
  UPDATE public.clubs SET authorized_at = NULL WHERE id = '00000000-0000-0000-0000-000003411c01';

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', new_admin::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', new_admin, 'role', 'authenticated')::text, true);
  IF (SELECT public.can_read_dog_directory()) THEN
    RAISE EXCEPTION 'FAIL can_read_dog_directory() stayed true after the club''s approval was revoked';
  END IF;
  SELECT count(*) INTO n FROM public.people WHERE id = '00000000-0000-0000-0000-000003411b05';
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL revoked-club secretary still reads % existing person row(s)', n;
  END IF;

  RESET ROLE;

  RAISE NOTICE 'PASS MYK9-3411: staff of an unapproved, revoked or deleted club cannot read '
    'existing people, dogs or registrations, but read back the unclaimed people and the dogs '
    'they add; approval opens the directory (club-wide and show-scoped); a former secretary '
    'and a non-staff creator get no read-back';
END;
$$;

ROLLBACK;
