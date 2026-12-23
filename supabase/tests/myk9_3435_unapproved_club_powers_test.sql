-- MYK9-3435: a role on a club myK9Show has not approved sets up that club and its draft shows,
-- and nothing else (owner decision 2026-12-23).
--
-- Callers:
--   founder  club_admin + secretary of an UNAPPROVED club (what request_new_club grants).
--   approved club_admin + secretary of an approved club: the positive control for each denial.

BEGIN;

INSERT INTO public.roles (name, description, is_system) VALUES
  ('secretary', 'MYK9-3435 fixture', true),
  ('club_admin', 'MYK9-3435 fixture', true),
  ('judge', 'MYK9-3435 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name, authorized_at) VALUES
  ('00000000-0000-0000-0000-000003435c01', 'MYK9-3435 New Club', NULL),
  ('00000000-0000-0000-0000-000003435c02', 'MYK9-3435 Approved Club', now());

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status) VALUES
  ('00000000-0000-0000-0000-000003435d01', 'MYK9-3435 Draft', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000003435c01', 'draft'),
  ('00000000-0000-0000-0000-000003435d02', 'MYK9-3435 Approved Draft', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000003435c02', 'draft');

INSERT INTO public.people (id, first_name, last_name, email) VALUES
  ('00000000-0000-0000-0000-000003435b01', 'MYK9-3435', 'Founder',  'myk9-3435-founder@example.test'),
  ('00000000-0000-0000-0000-000003435b02', 'MYK9-3435', 'Approved', 'myk9-3435-approved@example.test'),
  ('00000000-0000-0000-0000-000003435b03', 'MYK9-3435', 'Other',    'myk9-3435-other@example.test');
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous, last_sign_in_at
)
SELECT v.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       v.email, '', now(), now(), now(), '{}', '{}', false, false, false, now()
FROM (VALUES
  ('00000000-0000-0000-0000-000003435a01', 'myk9-3435-founder@example.test'),
  ('00000000-0000-0000-0000-000003435a02', 'myk9-3435-approved@example.test'),
  ('00000000-0000-0000-0000-000003435a03', 'myk9-3435-other@example.test')
) AS v(id, email);

UPDATE public.people p SET auth_user_id = f.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000003435b01'::uuid, '00000000-0000-0000-0000-000003435a01'::uuid),
  ('00000000-0000-0000-0000-000003435b02'::uuid, '00000000-0000-0000-0000-000003435a02'::uuid),
  ('00000000-0000-0000-0000-000003435b03'::uuid, '00000000-0000-0000-0000-000003435a03'::uuid)
) AS f(person_id, auth_id)
WHERE p.id = f.person_id;

-- A person the founder typed in (no account yet).
INSERT INTO public.people (id, first_name, last_name, email, created_by) VALUES
  ('00000000-0000-0000-0000-000003435b11', 'MYK9-3435', 'MailIn', 'myk9-3435-mailin@example.test',
   '00000000-0000-0000-0000-000003435a01');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT g.person_id, r.id, g.club_id, true, g.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000003435b01'::uuid, '00000000-0000-0000-0000-000003435c01'::uuid,
   '00000000-0000-0000-0000-000003435a01'::uuid),
  ('00000000-0000-0000-0000-000003435b02'::uuid, '00000000-0000-0000-0000-000003435c02'::uuid,
   '00000000-0000-0000-0000-000003435a02'::uuid)
) AS g(person_id, club_id, auth_id)
CROSS JOIN public.roles r
WHERE r.name IN ('club_admin', 'secretary');

-- A dog of an existing person.
INSERT INTO public.dogs (id, call_name, breed, owner_id) VALUES
  ('00000000-0000-0000-0000-000003435e01', 'MYK9-3435 Theirs', 'Labrador Retriever',
   '00000000-0000-0000-0000-000003435b03');

-- Runs one statement as the current role and reports whether it was refused for authority.
CREATE FUNCTION pg_temp.refused(p_sql text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN false;
EXCEPTION WHEN insufficient_privilege THEN
  RETURN true;
END;
$$;

DO $$
DECLARE
  founder  uuid := '00000000-0000-0000-0000-000003435a01';
  approved uuid := '00000000-0000-0000-0000-000003435a02';
  other_person text := '00000000-0000-0000-0000-000003435b03';
  typed_person text := '00000000-0000-0000-0000-000003435b11';
  fill text := 'SELECT public.fill_entry_owner_address(%L, %L, ''1 Main'', ''Town'', ''KS'', ''66000'')';
  judge text := 'INSERT INTO public.judge_qualifications (person_id, organization, judge_number, qualification_level) VALUES (%L, ''AKC'', %L, ''Novice'')';
  managed text := 'SELECT public.create_show_managed_dog(%L, %L, ''Rex'', ''Beagle'')';
  full_create text := 'SELECT public.create_dog_with_registrations(jsonb_build_object(''id'', gen_random_uuid(), ''owner_id'', %L, ''call_name'', ''Rex'', ''breed'', ''Beagle''), ''[]''::jsonb)';
  direct text := 'INSERT INTO public.dogs (call_name, breed, owner_id) VALUES (''Rex'', ''Beagle'', %L)';
  move text := 'UPDATE public.dogs SET owner_id = %L WHERE call_name = ''Mine'' AND created_by = auth.uid()';
BEGIN
  SET LOCAL ROLE authenticated;

  ------------------------------------------------------------------ founder
  PERFORM set_config('request.jwt.claim.sub', founder::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', founder, 'role', 'authenticated')::text, true);

  -- Setting up her own club and draft show still works.
  IF NOT public.can_manage_show('00000000-0000-0000-0000-000003435d01') THEN
    RAISE EXCEPTION 'FAIL founder cannot manage her own draft show';
  END IF;
  IF NOT public.is_club_admin('00000000-0000-0000-0000-000003435c01')
     OR NOT public.has_role('secretary', '00000000-0000-0000-0000-000003435c01') THEN
    RAISE EXCEPTION 'FAIL founder lost the role on her own club';
  END IF;
  -- "Staff of any club" does not count an unapproved one.
  IF public.is_club_admin() OR public.is_trial_secretary() OR public.has_role('secretary')
     OR public.is_any_secretary() OR public.is_show_manager() THEN
    RAISE EXCEPTION 'FAIL founder of an unapproved club passes a no-club staff test';
  END IF;

  -- No packet is stored for a show that cannot email it.
  IF NOT pg_temp.refused('INSERT INTO storage.objects (bucket_id, name) VALUES (''trial-packets'', ''00000000-0000-0000-0000-000003435d01/a.pdf'')') THEN
    RAISE EXCEPTION 'FAIL founder stored an emergency packet for an unapproved club';
  END IF;

  -- Another person's address.
  IF NOT pg_temp.refused(format(fill, '00000000-0000-0000-0000-000003435d01', '00000000-0000-0000-0000-000003435e01')) THEN
    RAISE EXCEPTION 'FAIL founder filled or read another person''s address';
  END IF;
  -- A dog under another person, by each door.
  IF NOT pg_temp.refused(format(managed, '00000000-0000-0000-0000-000003435d01', other_person)) THEN
    RAISE EXCEPTION 'FAIL create_show_managed_dog added a dog under another person';
  END IF;
  IF NOT pg_temp.refused(format(full_create, other_person)) THEN
    RAISE EXCEPTION 'FAIL create_dog_with_registrations added a dog under another person';
  END IF;
  IF NOT pg_temp.refused(format(direct, other_person)) THEN
    RAISE EXCEPTION 'FAIL a direct insert added a dog under another person';
  END IF;
  IF NOT pg_temp.refused(format('INSERT INTO public.dogs (call_name, breed, owner_id, co_owner_id) VALUES (''Rex'', ''Beagle'', %L, %L)',
                               '00000000-0000-0000-0000-000003435b01', other_person)) THEN
    RAISE EXCEPTION 'FAIL a direct insert named another person as co-owner';
  END IF;
  -- Positive controls: the person she typed in, and herself.
  IF pg_temp.refused(format(full_create, typed_person)) THEN
    RAISE EXCEPTION 'FAIL founder cannot add a dog for a person she typed in';
  END IF;
  IF pg_temp.refused(format(managed, '00000000-0000-0000-0000-000003435d01', typed_person)) THEN
    RAISE EXCEPTION 'FAIL founder cannot use the show door for a person she typed in';
  END IF;
  IF pg_temp.refused(format(direct, '00000000-0000-0000-0000-000003435b01')) THEN
    RAISE EXCEPTION 'FAIL founder cannot add her own dog';
  END IF;
  -- Adding the same dog again keeps the further registration numbers she typed.
  PERFORM public.create_dog_with_registrations(
    jsonb_build_object('id', gen_random_uuid(), 'owner_id', typed_person, 'call_name', 'Pip', 'breed', 'Beagle'),
    '[{"organization":"AKC","registration_number":"MYK93435AKC"}]'::jsonb);
  PERFORM public.create_dog_with_registrations(
    jsonb_build_object('id', gen_random_uuid(), 'owner_id', typed_person, 'call_name', 'Pip', 'breed', 'Beagle'),
    '[{"organization":"AKC","registration_number":"MYK93435AKC"},{"organization":"UKC","registration_number":"MYK93435UKC"}]'::jsonb);
  IF NOT EXISTS (SELECT 1 FROM public.dog_registrations WHERE registration_number = 'MYK93435UKC') THEN
    RAISE EXCEPTION 'FAIL a waiting secretary lost a typed registration number';
  END IF;
  -- The same while she also administers an approved club.
  RESET ROLE;
  INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
  SELECT '00000000-0000-0000-0000-000003435b01', r.id, '00000000-0000-0000-0000-000003435c02', true, founder
  FROM public.roles r WHERE r.name = 'club_admin';
  SET LOCAL ROLE authenticated;
  PERFORM public.create_dog_with_registrations(
    jsonb_build_object('id', gen_random_uuid(), 'owner_id', typed_person, 'call_name', 'Pip', 'breed', 'Beagle'),
    '[{"organization":"AKC","registration_number":"MYK93435AKC"},{"organization":"ASCA","registration_number":"MYK93435ASCA"}]'::jsonb);
  IF NOT EXISTS (SELECT 1 FROM public.dog_registrations WHERE registration_number = 'MYK93435ASCA') THEN
    RAISE EXCEPTION 'FAIL an approved role elsewhere lost a typed registration number';
  END IF;
  RESET ROLE;
  DELETE FROM public.user_roles
  WHERE user_id = '00000000-0000-0000-0000-000003435b01' AND club_id = '00000000-0000-0000-0000-000003435c02';
  -- A show secretary of an approved show may write any dog's registrations, so the merge
  -- keeps them too, on a dog she did not add.
  PERFORM set_config('request.jwt.claim.sub', approved::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', approved, 'role', 'authenticated')::text, true);
  INSERT INTO public.dogs (id, call_name, breed, owner_id) VALUES
    ('00000000-0000-0000-0000-000003435e02', 'MYK9-3435 Kept', 'Beagle', typed_person::uuid);
  PERFORM set_config('request.jwt.claim.sub', founder::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', founder, 'role', 'authenticated')::text, true);
  INSERT INTO public.dog_registrations (dog_id, organization, registration_number)
  VALUES ('00000000-0000-0000-0000-000003435e02', 'AKC', 'MYK93435KEPT');
  INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, auth_user_id)
  SELECT '00000000-0000-0000-0000-000003435b01', r.id, '00000000-0000-0000-0000-000003435c02',
         '00000000-0000-0000-0000-000003435d02', true, founder
  FROM public.roles r WHERE r.name = 'secretary';
  SET LOCAL ROLE authenticated;
  PERFORM public.create_dog_with_registrations(
    jsonb_build_object('id', gen_random_uuid(), 'owner_id', typed_person, 'call_name', 'Kept', 'breed', 'Beagle'),
    '[{"organization":"AKC","registration_number":"MYK93435KEPT"},{"organization":"UKC","registration_number":"MYK93435SHOW"}]'::jsonb);
  IF NOT EXISTS (SELECT 1 FROM public.dog_registrations WHERE registration_number = 'MYK93435SHOW') THEN
    RAISE EXCEPTION 'FAIL a show secretary lost a typed registration number';
  END IF;
  RESET ROLE;
  DELETE FROM public.user_roles
  WHERE user_id = '00000000-0000-0000-0000-000003435b01' AND show_id = '00000000-0000-0000-0000-000003435d02';
  SET LOCAL ROLE authenticated;
  -- Moving her dog onto another person.
  INSERT INTO public.dogs (call_name, breed, owner_id)
  VALUES ('Mine', 'Beagle', '00000000-0000-0000-0000-000003435b01');
  IF NOT pg_temp.refused(format(move, other_person)) THEN
    RAISE EXCEPTION 'FAIL founder moved a dog onto another person';
  END IF;
  -- Naming another person as an official would show their contact details.
  IF NOT pg_temp.refused(format('SELECT public.grant_show_official(%L, ''chairman'', %L)',
                               other_person, '00000000-0000-0000-0000-000003435d01')) THEN
    RAISE EXCEPTION 'FAIL founder named another person as an official';
  END IF;
  IF pg_temp.refused(format('SELECT public.grant_show_official(%L, ''chairman'', %L)',
                           typed_person, '00000000-0000-0000-0000-000003435d01')) THEN
    RAISE EXCEPTION 'FAIL founder cannot name a person she typed in as an official';
  END IF;
  -- Judge records.
  IF NOT pg_temp.refused(format(judge, typed_person, 'MYK9-3435-F')) THEN
    RAISE EXCEPTION 'FAIL founder wrote a judge qualification';
  END IF;
  -- Account lookup.
  IF NOT pg_temp.refused('SELECT public.add_club_admin_by_email(''00000000-0000-0000-0000-000003435c01'', ''myk9-3435-other@example.test'')') THEN
    RAISE EXCEPTION 'FAIL founder looked up an account by email';
  END IF;
  -- Further clubs.
  IF NOT pg_temp.refused('INSERT INTO public.clubs (name) VALUES (''MYK9-3435 Squat A'')')
     OR NOT pg_temp.refused('SELECT public.create_or_reuse_club(jsonb_build_object(''name'', ''MYK9-3435 Squat B''))') THEN
    RAISE EXCEPTION 'FAIL founder created another club directly';
  END IF;

  ------------------------------------------------------------------ approved secretary
  PERFORM set_config('request.jwt.claim.sub', approved::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', approved, 'role', 'authenticated', 'amr',
    jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch FROM now())::bigint)))::text, true);

  IF NOT (public.is_club_admin() AND public.is_trial_secretary() AND public.has_role('secretary')
          AND public.is_any_secretary() AND public.is_show_manager()) THEN
    RAISE EXCEPTION 'FAIL approved secretary fails a no-club staff test';
  END IF;
  IF pg_temp.refused('INSERT INTO storage.objects (bucket_id, name) VALUES (''trial-packets'', ''00000000-0000-0000-0000-000003435d02/a.pdf'')') THEN
    RAISE EXCEPTION 'FAIL approved secretary cannot store an emergency packet';
  END IF;
  IF pg_temp.refused(format(fill, '00000000-0000-0000-0000-000003435d02', '00000000-0000-0000-0000-000003435e01')) THEN
    RAISE EXCEPTION 'FAIL approved secretary cannot fill an owner address';
  END IF;
  IF pg_temp.refused(format(managed, '00000000-0000-0000-0000-000003435d02', other_person))
     OR pg_temp.refused(format(full_create, other_person))
     OR pg_temp.refused(format(direct, other_person)) THEN
    RAISE EXCEPTION 'FAIL approved secretary cannot add a dog for an exhibitor';
  END IF;
  IF pg_temp.refused(format(judge, other_person, 'MYK9-3435-A')) THEN
    RAISE EXCEPTION 'FAIL approved secretary cannot write a judge qualification';
  END IF;
  IF pg_temp.refused('SELECT public.add_club_admin_by_email(''00000000-0000-0000-0000-000003435c02'', ''myk9-3435-nobody@example.test'')') THEN
    RAISE EXCEPTION 'FAIL approved club admin cannot add an admin by email';
  END IF;
  IF pg_temp.refused('SELECT public.create_or_reuse_club(jsonb_build_object(''name'', ''MYK9-3435 Second Club''))') THEN
    RAISE EXCEPTION 'FAIL approved secretary cannot create a club';
  END IF;
END;
$$;

ROLLBACK;
