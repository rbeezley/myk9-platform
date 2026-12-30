-- MYK9-354 / MYK9-3763 behavioral contract: only secretaries and site admins may
-- replace judge qualifications. A secretary adds for anyone but changes or removes
-- only what they added. Direct table DELETE remains site-admin-only
-- (owner decisions: docs/roles/judge.md).
-- An ordinary authenticated user cannot use the RPC to
-- create or delete credential rows for their own person.
-- All fixtures roll back.

BEGIN;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000000354010', 'MYK9-354 Club');
-- MYK9-3435: these staff act with no club named, which counts approved clubs only.
UPDATE public.clubs SET authorized_at = now()
 WHERE id IN ('00000000-0000-0000-0000-000000354010');

INSERT INTO public.people (id, first_name, last_name, email, auth_user_id)
VALUES
  ('00000000-0000-0000-0000-000000354001', 'MYK9-354', 'Ordinary', 'myk9-354-ordinary@example.test', NULL),
  ('00000000-0000-0000-0000-000000354002', 'MYK9-354', 'Secretary', 'myk9-354-secretary@example.test', NULL),
  ('00000000-0000-0000-0000-000000354003', 'MYK9-354', 'Admin', 'myk9-354-admin@example.test', NULL),
  ('00000000-0000-0000-0000-000000354004', 'MYK9-354', 'Second', 'myk9-354-second@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000000354101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-354-ordinary@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000354102', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-354-secretary@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000354103', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-354-admin@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000354104', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-354-second@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

UPDATE public.people
SET auth_user_id = fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000000354001'::uuid, '00000000-0000-0000-0000-000000354101'::uuid),
  ('00000000-0000-0000-0000-000000354002'::uuid, '00000000-0000-0000-0000-000000354102'::uuid),
  ('00000000-0000-0000-0000-000000354003'::uuid, '00000000-0000-0000-0000-000000354103'::uuid),
  ('00000000-0000-0000-0000-000000354004'::uuid, '00000000-0000-0000-0000-000000354104'::uuid)
) AS fixture(person_id, auth_id)
WHERE public.people.id = fixture.person_id;

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT fixture.person_id, roles.id, fixture.club_id, true, fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000000354002'::uuid, '00000000-0000-0000-0000-000000354102'::uuid, '00000000-0000-0000-0000-000000354010'::uuid, 'secretary'::text),
  ('00000000-0000-0000-0000-000000354004'::uuid, '00000000-0000-0000-0000-000000354104'::uuid, '00000000-0000-0000-0000-000000354010'::uuid, 'secretary'::text),
  ('00000000-0000-0000-0000-000000354003'::uuid, '00000000-0000-0000-0000-000000354103'::uuid, NULL::uuid, 'site_admin'::text)
) AS fixture(person_id, auth_id, club_id, role_name)
JOIN public.roles ON roles.name = fixture.role_name;

-- Seed as the test owner; service_role does not have qualification INSERT
-- privileges on a clean migrated database.
INSERT INTO public.judge_qualifications (
  person_id, organization, qualification_level, disciplines, judge_number
)
VALUES (
  '00000000-0000-0000-0000-000000354001', 'MYK9-354', 'Initial', ARRAY['Scent Work'], 'INITIAL-354'
);
-- Who added a row is not readable by a signed-in account.
DO $$
BEGIN
  IF has_table_privilege('authenticated', 'private.judge_qualification_authors', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL authorship is readable by authenticated';
  END IF;
END;
$$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  ordinary_auth_id CONSTANT uuid := '00000000-0000-0000-0000-000000354101';
  secretary_auth_id CONSTANT uuid := '00000000-0000-0000-0000-000000354102';
  admin_auth_id CONSTANT uuid := '00000000-0000-0000-0000-000000354103';
  target_person_id CONSTANT uuid := '00000000-0000-0000-0000-000000354001';
  secretary_qualifications CONSTANT jsonb :=
    '[{"person_id":"00000000-0000-0000-0000-000000354001","organization":"MYK9-354","qualification_level":"Secretary","disciplines":["Scent Work"],"judge_number":"SECRETARY-354"}]'::jsonb;
  delete_policy text;
  ordinary_denied boolean := false;
  refused boolean;
  initial_id uuid;
  first_secretary_row uuid;
  second_auth_id CONSTANT uuid := '00000000-0000-0000-0000-000000354104';
  attempted_qualifications jsonb;
  direct_delete_count integer;
  qualification_count integer;
BEGIN
  SELECT pg_get_expr(pol.polqual, pol.polrelid)
    INTO delete_policy
  FROM pg_policy AS pol
  WHERE pol.polrelid = 'public.judge_qualifications'::regclass
    AND pol.polname = 'judge_qualifications_delete';

  IF delete_policy IS NULL OR delete_policy NOT LIKE '%has_role%site_admin%' THEN
    RAISE EXCEPTION 'FAIL qualification DELETE policy is not site-admin-only: %', delete_policy;
  END IF;

  PERFORM set_config('request.jwt.claim.sub', ordinary_auth_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', ordinary_auth_id, 'role', 'authenticated')::text, true);
  IF public.get_my_person_id() IS DISTINCT FROM target_person_id THEN
    RAISE EXCEPTION 'FAIL ordinary fixture is not the target person';
  END IF;
  FOR attempted_qualifications IN
    SELECT payload FROM (VALUES
      ('[]'::jsonb),
      ('[{"person_id":"00000000-0000-0000-0000-000000354001","organization":"MYK9-354","qualification_level":"Forged","disciplines":["Scent Work"],"judge_number":"FORGED-354"}]'::jsonb)
    ) AS attempts(payload)
  LOOP
    ordinary_denied := false;
    BEGIN
      PERFORM public.replace_judge_qualifications(target_person_id, attempted_qualifications);
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM <> 'Not authorized to replace judge qualifications' THEN
        RAISE EXCEPTION 'FAIL ordinary caller raised unexpected error: %', SQLERRM;
      END IF;
      ordinary_denied := true;
    END;
    IF NOT ordinary_denied THEN
      RAISE EXCEPTION 'FAIL ordinary authenticated user replaced qualifications: %', attempted_qualifications;
    END IF;
  END LOOP;

  SELECT count(*) INTO qualification_count
  FROM public.judge_qualifications
  WHERE person_id = target_person_id AND judge_number = 'INITIAL-354';
  IF qualification_count <> 1 THEN
    RAISE EXCEPTION 'FAIL rejected ordinary replacement changed the initial qualification';
  END IF;

  BEGIN
    DELETE FROM public.judge_qualifications
    WHERE person_id = target_person_id;
    GET DIAGNOSTICS direct_delete_count = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN
    direct_delete_count := -1;
  END;
  IF direct_delete_count > 0 THEN
    RAISE EXCEPTION 'FAIL ordinary authenticated user deleted qualifications directly: % rows', direct_delete_count;
  END IF;

  PERFORM set_config('request.jwt.claim.sub', secretary_auth_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', secretary_auth_id, 'role', 'authenticated')::text, true);
  DELETE FROM public.judge_qualifications WHERE person_id = target_person_id;
  GET DIAGNOSTICS direct_delete_count = ROW_COUNT;
  IF direct_delete_count <> 0 THEN
    RAISE EXCEPTION 'FAIL secretary deleted qualifications directly: % rows', direct_delete_count;
  END IF;

  -- MYK9-3763: the seeded row was not added by this secretary. No path may change or
  -- remove it, and saving a list that leaves it out does not remove it.
  SELECT id INTO initial_id
  FROM public.judge_qualifications
  WHERE person_id = target_person_id AND judge_number = 'INITIAL-354';

  refused := false;
  BEGIN
    PERFORM public.replace_judge_qualifications(target_person_id, jsonb_build_array(
      jsonb_build_object('id', initial_id, 'person_id', target_person_id,
        'organization', 'MYK9-354', 'qualification_level', 'Forged', 'judge_number', 'FORGED-354')));
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'Only the person who added%' THEN
      RAISE EXCEPTION 'FAIL secretary raised unexpected error: %', SQLERRM;
    END IF;
    refused := true;
  END;
  IF NOT refused THEN
    RAISE EXCEPTION 'FAIL secretary edit of a row they did not add was accepted';
  END IF;

  UPDATE public.judge_qualifications SET judge_number = 'FORGED-354' WHERE id = initial_id;
  GET DIAGNOSTICS direct_delete_count = ROW_COUNT;
  IF direct_delete_count <> 0 THEN
    RAISE EXCEPTION 'FAIL secretary updated directly a qualification they did not add';
  END IF;

  PERFORM public.replace_judge_qualifications(target_person_id, secretary_qualifications);
  SELECT count(*) INTO qualification_count
  FROM public.judge_qualifications AS jq
  WHERE jq.person_id = target_person_id
    AND ((jq.id = initial_id AND jq.judge_number = 'INITIAL-354'
          AND jq.qualification_level = 'Initial' AND NOT public.added_by_me(jq))
      OR (jq.judge_number = 'SECRETARY-354' AND public.added_by_me(jq)));
  IF qualification_count <> 2 THEN
    RAISE EXCEPTION 'FAIL secretary save did not add one row beside the untouched one';
  END IF;

  -- A second secretary of the same club may not touch the first one's row.
  PERFORM set_config('request.jwt.claim.sub', second_auth_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', second_auth_id, 'role', 'authenticated')::text, true);
  SELECT id INTO first_secretary_row
  FROM public.judge_qualifications AS jq
  WHERE jq.person_id = target_person_id AND jq.judge_number = 'SECRETARY-354'
    AND NOT public.added_by_me(jq);
  IF first_secretary_row IS NULL THEN
    RAISE EXCEPTION 'FAIL another secretary''s row reads as added by the second secretary';
  END IF;

  UPDATE public.judge_qualifications SET judge_number = 'FORGED-354' WHERE id = first_secretary_row;
  GET DIAGNOSTICS direct_delete_count = ROW_COUNT;
  IF direct_delete_count <> 0 THEN
    RAISE EXCEPTION 'FAIL second secretary updated directly the first one''s qualification';
  END IF;

  refused := false;
  BEGIN
    PERFORM public.replace_judge_qualifications(target_person_id, jsonb_build_array(
      jsonb_build_object('id', first_secretary_row, 'person_id', target_person_id,
        'organization', 'MYK9-354', 'qualification_level', 'Forged')));
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'Only the person who added%' THEN
      RAISE EXCEPTION 'FAIL second secretary raised unexpected error: %', SQLERRM;
    END IF;
    refused := true;
  END;
  IF NOT refused THEN
    RAISE EXCEPTION 'FAIL second secretary edit of the first one''s row was accepted';
  END IF;

  PERFORM public.replace_judge_qualifications(target_person_id, '[]'::jsonb);
  SELECT count(*) INTO qualification_count
  FROM public.judge_qualifications
  WHERE person_id = target_person_id AND judge_number IN ('INITIAL-354', 'SECRETARY-354');
  IF qualification_count <> 2 THEN
    RAISE EXCEPTION 'FAIL second secretary''s clear removed rows they did not add';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', secretary_auth_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', secretary_auth_id, 'role', 'authenticated')::text, true);

  -- Their own row they may change and remove; removing everything leaves the other row.
  UPDATE public.judge_qualifications AS jq
     SET qualification_level = 'Corrected'
   WHERE jq.person_id = target_person_id AND public.added_by_me(jq);
  GET DIAGNOSTICS direct_delete_count = ROW_COUNT;
  IF direct_delete_count <> 1 THEN
    RAISE EXCEPTION 'FAIL secretary could not correct their own qualification';
  END IF;

  PERFORM public.replace_judge_qualifications(target_person_id, '[]'::jsonb);
  SELECT count(*) INTO qualification_count
  FROM public.judge_qualifications
  WHERE person_id = target_person_id;
  IF qualification_count <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.judge_qualifications
    WHERE id = initial_id AND judge_number = 'INITIAL-354'
  ) THEN
    RAISE EXCEPTION 'FAIL clearing did not remove exactly the secretary''s own row';
  END IF;

  DELETE FROM public.judge_qualifications WHERE person_id = target_person_id;
  GET DIAGNOSTICS direct_delete_count = ROW_COUNT;
  IF direct_delete_count <> 0 THEN
    RAISE EXCEPTION 'FAIL secretary gained direct DELETE access after an authorized save';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', admin_auth_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', admin_auth_id, 'role', 'authenticated')::text, true);
  PERFORM public.replace_judge_qualifications(target_person_id, '[]'::jsonb);
  SELECT count(*) INTO qualification_count
  FROM public.judge_qualifications
  WHERE person_id = target_person_id;
  IF qualification_count <> 0 THEN
    RAISE EXCEPTION 'FAIL site-admin replacement did not remove qualification';
  END IF;

  -- Prove the policy permits admins rather than merely denying everyone.
  PERFORM public.replace_judge_qualifications(target_person_id, secretary_qualifications);
  DELETE FROM public.judge_qualifications WHERE person_id = target_person_id;
  GET DIAGNOSTICS direct_delete_count = ROW_COUNT;
  IF direct_delete_count <> 1 THEN
    RAISE EXCEPTION 'FAIL site admin could not directly delete a qualification';
  END IF;

  RAISE NOTICE 'PASS MYK9-354/3763 ordinary denial, secretary add and own-row change/remove only, secretary direct DELETE denial, and site-admin RPC/direct DELETE access';
END;
$$;

ROLLBACK;
