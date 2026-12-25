-- MYK9-3550 behavioral contract: people_directory_stamp() is what lets a device keep
-- its saved people directory. It must be NULL for anyone who may not read the
-- directory (including the moment access is taken away) and must change whenever
-- what the download returns changes.

BEGIN;

INSERT INTO public.roles (name, description, is_system)
VALUES ('secretary', 'MYK9-3550 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name, authorized_at) VALUES
  ('00000000-0000-0000-0000-000003550c01', 'MYK9-3550 Club', now());

INSERT INTO public.people (id, first_name, last_name, email, auth_user_id) VALUES
  ('00000000-0000-0000-0000-000003550b01', 'MYK9-3550', 'Secretary', 'myk9-3550-sec@example.test', NULL),
  ('00000000-0000-0000-0000-000003550b02', 'MYK9-3550', 'Exhibitor', 'myk9-3550-exh@example.test', NULL),
  ('00000000-0000-0000-0000-000003550b03', 'MYK9-3550', 'Someone', 'myk9-3550-other@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000003550a01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-3550-sec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000003550a02', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-3550-exh@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

UPDATE public.people SET auth_user_id = '00000000-0000-0000-0000-000003550a01'
WHERE id = '00000000-0000-0000-0000-000003550b01';
UPDATE public.people SET auth_user_id = '00000000-0000-0000-0000-000003550a02'
WHERE id = '00000000-0000-0000-0000-000003550b02';

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000003550b01', roles.id, '00000000-0000-0000-0000-000003550c01',
       true, '00000000-0000-0000-0000-000003550a01'
FROM public.roles WHERE roles.name = 'secretary';

CREATE FUNCTION pg_temp.stamp_as(caller uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE result text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', caller::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', caller, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  result := public.people_directory_stamp();
  RESET ROLE;
  RETURN result;
END $$;

DO $$
DECLARE
  sec uuid := '00000000-0000-0000-0000-000003550a01';
  exhibitor uuid := '00000000-0000-0000-0000-000003550a02';
  someone uuid := '00000000-0000-0000-0000-000003550b03';
  previous text;
  current text;
BEGIN
  previous := pg_temp.stamp_as(sec);
  IF previous IS NULL THEN
    RAISE EXCEPTION 'FAIL no stamp for the secretary of an approved club';
  END IF;
  IF pg_temp.stamp_as(sec) IS DISTINCT FROM previous THEN
    RAISE EXCEPTION 'FAIL the stamp moved although nothing changed';
  END IF;
  IF pg_temp.stamp_as(exhibitor) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL an exhibitor got a directory stamp';
  END IF;

  -- An edit that leaves updated_at alone still moves it.
  UPDATE public.people SET phone = '555-0199' WHERE id = someone;
  current := pg_temp.stamp_as(sec);
  IF current IS NULL OR current = previous THEN RAISE EXCEPTION 'FAIL a phone edit did not move the stamp'; END IF;
  previous := current;

  INSERT INTO public.judge_qualifications (person_id, organization, qualification_level)
  VALUES (someone, 'AKC', 'approved');
  current := pg_temp.stamp_as(sec);
  IF current IS NULL OR current = previous THEN RAISE EXCEPTION 'FAIL a new judge qualification did not move the stamp'; END IF;
  previous := current;

  UPDATE public.judge_qualifications SET is_active = false WHERE person_id = someone;
  current := pg_temp.stamp_as(sec);
  IF current IS NULL OR current = previous THEN RAISE EXCEPTION 'FAIL a qualification edit did not move the stamp'; END IF;
  previous := current;

  UPDATE public.people SET deleted_at = now() WHERE id = someone;
  current := pg_temp.stamp_as(sec);
  IF current IS NULL OR current = previous THEN RAISE EXCEPTION 'FAIL removing a person did not move the stamp'; END IF;

  -- Access taken away: nothing to match the saved copy against.
  UPDATE public.clubs SET authorized_at = NULL WHERE id = '00000000-0000-0000-0000-000003550c01';
  IF pg_temp.stamp_as(sec) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL a secretary of an unapproved club still got a stamp';
  END IF;
  UPDATE public.clubs SET authorized_at = now() WHERE id = '00000000-0000-0000-0000-000003550c01';
  UPDATE public.user_roles SET is_active = false
  WHERE user_id = '00000000-0000-0000-0000-000003550b01';
  IF pg_temp.stamp_as(sec) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL an ended secretary still got a stamp';
  END IF;

  IF has_function_privilege('anon', 'public.people_directory_stamp()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon can execute people_directory_stamp()';
  END IF;
END $$;

ROLLBACK;
