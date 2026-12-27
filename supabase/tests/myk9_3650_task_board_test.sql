-- MYK9-3650: completed_at follows status, and list_task_assignees() answers only
-- for clubs the caller is staff of.

BEGIN;

INSERT INTO public.roles (name, description, is_system)
VALUES
  ('secretary', 'MYK9-3650 fixture', true),
  ('club_admin', 'MYK9-3650 fixture', true),
  ('judge', 'MYK9-3650 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name)
VALUES
  ('00000000-0000-0000-0000-000000365001', 'MYK9-3650 Club A'),
  ('00000000-0000-0000-0000-000000365002', 'MYK9-3650 Club B');
UPDATE public.clubs SET authorized_at = now()
 WHERE id IN ('00000000-0000-0000-0000-000000365001', '00000000-0000-0000-0000-000000365002');

INSERT INTO public.people (id, first_name, last_name, email, auth_user_id)
VALUES
  ('00000000-0000-0000-0000-000000365011', 'Sam', 'Secretary', 'myk9-3650-sec@example.test', NULL),
  ('00000000-0000-0000-0000-000000365012', 'Jo', 'Judge', 'myk9-3650-judge@example.test', NULL),
  ('00000000-0000-0000-0000-000000365013', 'Bea', 'Admin', 'myk9-3650-admin-b@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT
  fixture.auth_id, '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', fixture.email, '', now(), now(), now(), '{}', '{}',
  false, false, false
FROM (VALUES
  ('00000000-0000-0000-0000-000000365101'::uuid, 'myk9-3650-sec@example.test'::text),
  ('00000000-0000-0000-0000-000000365102'::uuid, 'myk9-3650-judge@example.test'::text),
  ('00000000-0000-0000-0000-000000365103'::uuid, 'myk9-3650-admin-b@example.test'::text)
) AS fixture(auth_id, email);

INSERT INTO public.club_members (club_id, person_id, membership_status)
VALUES ('00000000-0000-0000-0000-000000365001', '00000000-0000-0000-0000-000000365011', 'active');

INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, auth_user_id)
SELECT f.person_id, r.id, f.club_id, NULL, true, f.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000000365011'::uuid, 'secretary'::text, '00000000-0000-0000-0000-000000365001'::uuid, '00000000-0000-0000-0000-000000365101'::uuid),
  ('00000000-0000-0000-0000-000000365012'::uuid, 'judge'::text,     '00000000-0000-0000-0000-000000365001'::uuid, '00000000-0000-0000-0000-000000365102'::uuid),
  ('00000000-0000-0000-0000-000000365013'::uuid, 'club_admin'::text,'00000000-0000-0000-0000-000000365002'::uuid, '00000000-0000-0000-0000-000000365103'::uuid)
) AS f(person_id, role_name, club_id, auth_id)
JOIN public.roles r ON r.name = f.role_name;

DO $$
DECLARE
  task uuid;
  finished timestamptz;
BEGIN
  INSERT INTO public.secretary_tasks (club_id, title, created_by)
  VALUES ('00000000-0000-0000-0000-000000365001', 'Order ribbons', '00000000-0000-0000-0000-000000365011')
  RETURNING id INTO task;

  UPDATE public.secretary_tasks SET status = 'in_progress' WHERE id = task;
  SELECT completed_at INTO finished FROM public.secretary_tasks WHERE id = task;
  IF finished IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL an unfinished task has completed_at';
  END IF;

  UPDATE public.secretary_tasks SET status = 'done' WHERE id = task;
  SELECT completed_at INTO finished FROM public.secretary_tasks WHERE id = task;
  IF finished IS NULL THEN
    RAISE EXCEPTION 'FAIL finishing a task did not set completed_at';
  END IF;

  -- Give it an old finish time: now() is the same all transaction, so a trigger
  -- that restamped on every edit would otherwise look like it preserved it.
  ALTER TABLE public.secretary_tasks DISABLE TRIGGER secretary_tasks_completed_at;
  UPDATE public.secretary_tasks SET completed_at = now() - interval '1 month' WHERE id = task;
  ALTER TABLE public.secretary_tasks ENABLE TRIGGER secretary_tasks_completed_at;
  finished := now() - interval '1 month';

  UPDATE public.secretary_tasks SET title = 'Order rosettes', completed_at = now() - interval '1 year'
   WHERE id = task;
  IF (SELECT completed_at FROM public.secretary_tasks WHERE id = task) IS DISTINCT FROM finished THEN
    RAISE EXCEPTION 'FAIL editing a finished task moved completed_at';
  END IF;

  UPDATE public.secretary_tasks SET status = 'todo' WHERE id = task;
  IF (SELECT completed_at FROM public.secretary_tasks WHERE id = task) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL reopening a task kept completed_at';
  END IF;
END;
$$;

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  sec uuid := '00000000-0000-0000-0000-000000365101';
  judge uuid := '00000000-0000-0000-0000-000000365102';
  both_clubs uuid[] := ARRAY[
    '00000000-0000-0000-0000-000000365001'::uuid,
    '00000000-0000-0000-0000-000000365002'::uuid];
  names text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', sec::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', sec, 'role', 'authenticated')::text, true);
  SELECT string_agg(person_name, ',' ORDER BY person_name) INTO names
  FROM public.list_task_assignees(both_clubs);
  IF names IS DISTINCT FROM 'Sam Secretary' THEN
    RAISE EXCEPTION 'FAIL secretary should see only their own club staff, got %', names;
  END IF;

  PERFORM set_config('request.jwt.claim.sub', judge::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', judge, 'role', 'authenticated')::text, true);
  IF EXISTS (SELECT 1 FROM public.list_task_assignees(both_clubs)) THEN
    RAISE EXCEPTION 'FAIL a judge can list club staff';
  END IF;

  RAISE NOTICE 'PASS MYK9-3650 completed_at and assignee list';
END;
$$;

RESET ROLE;

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.list_task_assignees(uuid[])', 'execute') THEN
    RAISE EXCEPTION 'FAIL anon can execute list_task_assignees';
  END IF;
END;
$$;

ROLLBACK;
