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
  ('00000000-0000-0000-0000-000000354003', 'MYK9-354', 'Admin', 'myk9-354-admin@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000000354101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-354-ordinary@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000354102', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-354-secretary@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000354103', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-354-admin@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

UPDATE public.people
SET auth_user_id = fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000000354001'::uuid, '00000000-0000-0000-0000-000000354101'::uuid),
  ('00000000-0000-0000-0000-000000354002'::uuid, '00000000-0000-0000-0000-000000354102'::uuid),
  ('00000000-0000-0000-0000-000000354003'::uuid, '00000000-0000-0000-0000-000000354103'::uuid)
) AS fixture(person_id, auth_id)
WHERE public.people.id = fixture.person_id;

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT fixture.person_id, roles.id, fixture.club_id, true, fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000000354002'::uuid, '00000000-0000-0000-0000-000000354102'::uuid, '00000000-0000-0000-0000-000000354010'::uuid, 'secretary'::text),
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
-- Stands in for another account committing a row while a save is running: on request, the
-- save's UPDATE inserts one as the site admin. Rolled back with everything else.
CREATE FUNCTION public.myk9_3763_concurrent_add() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE
  caller text := current_setting('request.jwt.claim.sub', true);
BEGIN
  IF current_setting('myk9.concurrent_add', true) = 'on' THEN
    PERFORM set_config('myk9.concurrent_add', 'off', true);
    PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000354103', true);
    INSERT INTO public.judge_qualifications (person_id, organization, qualification_level)
    VALUES (NEW.person_id, 'MYK9-354C', 'Concurrent');
    PERFORM set_config('request.jwt.claim.sub', caller, true);
  END IF;
  RETURN NEW;
END;
$f$;
CREATE TRIGGER myk9_3763_concurrent_add AFTER UPDATE ON public.judge_qualifications
  FOR EACH ROW EXECUTE FUNCTION public.myk9_3763_concurrent_add();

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
  concurrent_id uuid;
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

  -- MYK9-3763: the seeded row was not added by this secretary. Neither path may
  -- change or remove it: clearing, leaving it out, editing it, or a direct UPDATE.
  SELECT id INTO initial_id
  FROM public.judge_qualifications
  WHERE person_id = target_person_id AND judge_number = 'INITIAL-354';

  FOR attempted_qualifications IN
    SELECT payload FROM (VALUES
      ('[]'::jsonb),
      (secretary_qualifications),
      (jsonb_build_array(jsonb_build_object(
        'id', initial_id, 'person_id', target_person_id, 'organization', 'MYK9-354',
        'qualification_level', 'Forged', 'judge_number', 'FORGED-354')))
    ) AS attempts(payload)
  LOOP
    refused := false;
    BEGIN
      PERFORM public.replace_judge_qualifications(target_person_id, attempted_qualifications);
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE 'Only the person who added%' THEN
        RAISE EXCEPTION 'FAIL secretary raised unexpected error: %', SQLERRM;
      END IF;
      refused := true;
    END;
    IF NOT refused THEN
      RAISE EXCEPTION 'FAIL secretary changed a qualification they did not add: %', attempted_qualifications;
    END IF;
  END LOOP;

  UPDATE public.judge_qualifications SET judge_number = 'FORGED-354' WHERE id = initial_id;
  GET DIAGNOSTICS direct_delete_count = ROW_COUNT;
  IF direct_delete_count <> 0 THEN
    RAISE EXCEPTION 'FAIL secretary updated directly a qualification they did not add';
  END IF;

  -- One "keep" entry does not cover a second entry for the same row.
  refused := false;
  BEGIN
    PERFORM public.replace_judge_qualifications(target_person_id, jsonb_build_array(
      jsonb_build_object('id', initial_id, 'person_id', target_person_id, 'keep', true),
      jsonb_build_object('id', initial_id, 'person_id', target_person_id,
        'organization', 'MYK9-354', 'qualification_level', 'Forged')));
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'Qualification id is listed more than once' THEN
      RAISE EXCEPTION 'FAIL duplicate id raised unexpected error: %', SQLERRM;
    END IF;
    refused := true;
  END;
  IF NOT refused OR NOT EXISTS (
    SELECT 1 FROM public.judge_qualifications
    WHERE id = initial_id AND qualification_level = 'Initial'
  ) THEN
    RAISE EXCEPTION 'FAIL duplicate id changed a row the secretary did not add';
  END IF;

  -- Adding beside it works, and "keep" leaves it exactly as it was.
  PERFORM public.replace_judge_qualifications(
    target_person_id,
    secretary_qualifications || jsonb_build_array(jsonb_build_object(
      'id', initial_id, 'person_id', target_person_id, 'keep', true))
  );
  SELECT count(*) INTO qualification_count
  FROM public.judge_qualifications
  WHERE person_id = target_person_id
    AND ((id = initial_id AND judge_number = 'INITIAL-354' AND qualification_level = 'Initial'
          AND added_by IS NULL)
      OR (judge_number = 'SECRETARY-354' AND added_by = secretary_auth_id));
  IF qualification_count <> 2 THEN
    RAISE EXCEPTION 'FAIL secretary add beside a kept row did not leave exactly the two rows';
  END IF;

  -- Their own row they may change (not its author) and remove.
  UPDATE public.judge_qualifications
     SET qualification_level = 'Corrected', added_by = ordinary_auth_id
   WHERE person_id = target_person_id AND added_by = secretary_auth_id;
  GET DIAGNOSTICS direct_delete_count = ROW_COUNT;
  IF direct_delete_count <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.judge_qualifications
    WHERE person_id = target_person_id AND qualification_level = 'Corrected'
      AND added_by = secretary_auth_id
  ) THEN
    RAISE EXCEPTION 'FAIL secretary could not correct their own qualification, or changed its author';
  END IF;

  -- A row another account adds during the save (after the check) is not deleted by it.
  PERFORM set_config('myk9.concurrent_add', 'on', true);
  PERFORM public.replace_judge_qualifications(
    target_person_id,
    (SELECT jsonb_agg(CASE WHEN jq.id = initial_id
        THEN jsonb_build_object('id', jq.id, 'person_id', jq.person_id, 'keep', true)
        ELSE to_jsonb(jq) END)
     FROM public.judge_qualifications AS jq WHERE jq.person_id = target_person_id)
  );
  IF NOT EXISTS (
    SELECT 1 FROM public.judge_qualifications
    WHERE person_id = target_person_id AND organization = 'MYK9-354C'
      AND added_by = admin_auth_id
  ) THEN
    RAISE EXCEPTION 'FAIL a save deleted a row another account added while it ran';
  END IF;
  SELECT id INTO concurrent_id FROM public.judge_qualifications
  WHERE person_id = target_person_id AND organization = 'MYK9-354C';

  PERFORM public.replace_judge_qualifications(
    target_person_id,
    jsonb_build_array(
      jsonb_build_object('id', initial_id, 'person_id', target_person_id, 'keep', true),
      jsonb_build_object('id', concurrent_id, 'person_id', target_person_id, 'keep', true))
  );
  SELECT count(*) INTO qualification_count
  FROM public.judge_qualifications
  WHERE person_id = target_person_id AND id = initial_id;
  IF qualification_count <> 1 OR EXISTS (
    SELECT 1 FROM public.judge_qualifications
    WHERE person_id = target_person_id AND added_by = secretary_auth_id
  ) THEN
    RAISE EXCEPTION 'FAIL secretary RPC could not remove their own qualification';
  END IF;

  -- A direct insert cannot claim another author.
  INSERT INTO public.judge_qualifications (person_id, organization, qualification_level, added_by)
  VALUES (target_person_id, 'MYK9-354B', 'Initial', ordinary_auth_id);
  IF NOT EXISTS (
    SELECT 1 FROM public.judge_qualifications
    WHERE person_id = target_person_id AND organization = 'MYK9-354B'
      AND added_by = secretary_auth_id
  ) THEN
    RAISE EXCEPTION 'FAIL direct insert did not record the caller as author';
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
