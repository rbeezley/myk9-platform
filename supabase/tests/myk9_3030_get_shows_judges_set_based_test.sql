-- MYK9-3030: get_shows_judges (set-based, SECURITY DEFINER) returns exactly what the per-show
-- union of get_show_judges returns, for every kind of caller.
--   1. anon: the published show's judges only; the draft show contributes nothing
--   2. a club admin, a club secretary and a site admin: also the draft show's judges
--   3. an unrelated signed-in user and another club's secretary: published only
--   4. a soft-deleted show and a soft-deleted judge contribute nothing
--   5. the 200-id cap, NULL and duplicate ids behave as before
--   6. grants: anon, authenticated, service_role, not PUBLIC
-- All fixtures roll back.

BEGIN;

INSERT INTO public.clubs (id, name)
VALUES
  ('00000000-0000-0000-0000-000000303001', 'Shows Judges Club'),
  ('00000000-0000-0000-0000-000000303031', 'Shows Judges Other Club');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status, deleted_at)
VALUES
  ('00000000-0000-0000-0000-000000303002', 'SJ Published', 'Shows Judges Club',
   CURRENT_DATE + 30, CURRENT_DATE + 31, '00000000-0000-0000-0000-000000303001', 'published', NULL),
  ('00000000-0000-0000-0000-000000303003', 'SJ Draft', 'Shows Judges Club',
   CURRENT_DATE + 40, CURRENT_DATE + 41, '00000000-0000-0000-0000-000000303001', 'draft', NULL),
  ('00000000-0000-0000-0000-000000303004', 'SJ Deleted', 'Shows Judges Club',
   CURRENT_DATE + 50, CURRENT_DATE + 51, '00000000-0000-0000-0000-000000303001', 'published', now());

INSERT INTO public.people (id, first_name, last_name, auth_user_id, deleted_at)
VALUES
  ('00000000-0000-0000-0000-000000303011', 'Judge', 'One', NULL, NULL),
  ('00000000-0000-0000-0000-000000303012', 'Judge', 'Two', NULL, NULL),
  ('00000000-0000-0000-0000-000000303013', 'Judge', 'Gone', NULL, now()),
  ('00000000-0000-0000-0000-000000303014', 'Club', 'Admin', '00000000-0000-0000-0000-000000303101', NULL),
  ('00000000-0000-0000-0000-000000303015', 'Out', 'Sider', '00000000-0000-0000-0000-000000303102', NULL),
  ('00000000-0000-0000-0000-000000303016', 'Club', 'Secretary', '00000000-0000-0000-0000-000000303103', NULL),
  ('00000000-0000-0000-0000-000000303017', 'Site', 'Admin', '00000000-0000-0000-0000-000000303104', NULL),
  ('00000000-0000-0000-0000-000000303018', 'Other', 'Secretary', '00000000-0000-0000-0000-000000303105', NULL);

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000000303014', r.id, '00000000-0000-0000-0000-000000303001', true,
       '00000000-0000-0000-0000-000000303101'
FROM public.roles r WHERE r.name = 'club_admin';

INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, auth_user_id)
SELECT f.person_id, r.id, f.club_id, NULL, true, f.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000000303016'::uuid, '00000000-0000-0000-0000-000000303103'::uuid,
   '00000000-0000-0000-0000-000000303001'::uuid, 'secretary'),
  ('00000000-0000-0000-0000-000000303017'::uuid, '00000000-0000-0000-0000-000000303104'::uuid,
   NULL::uuid, 'site_admin'),
  ('00000000-0000-0000-0000-000000303018'::uuid, '00000000-0000-0000-0000-000000303105'::uuid,
   '00000000-0000-0000-0000-000000303031'::uuid, 'secretary')
) AS f(person_id, auth_id, club_id, role_name)
JOIN public.roles r ON r.name = f.role_name;

SET LOCAL ROLE service_role;
INSERT INTO public.judge_assignments (id, person_id, show_id, status)
VALUES
  ('00000000-0000-0000-0000-000000303021', '00000000-0000-0000-0000-000000303011',
   '00000000-0000-0000-0000-000000303002', 'confirmed'),
  ('00000000-0000-0000-0000-000000303022', '00000000-0000-0000-0000-000000303012',
   '00000000-0000-0000-0000-000000303002', 'confirmed'),
  ('00000000-0000-0000-0000-000000303023', '00000000-0000-0000-0000-000000303013',
   '00000000-0000-0000-0000-000000303002', 'confirmed'),
  ('00000000-0000-0000-0000-000000303024', '00000000-0000-0000-0000-000000303011',
   '00000000-0000-0000-0000-000000303003', 'confirmed'),
  ('00000000-0000-0000-0000-000000303025', '00000000-0000-0000-0000-000000303012',
   '00000000-0000-0000-0000-000000303004', 'confirmed');
RESET ROLE;

-- Parity helper: batched rows must equal the per-show union for the current caller.
CREATE FUNCTION pg_temp.assert_parity(label text, expected_rows integer) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  ids uuid[] := ARRAY[
    '00000000-0000-0000-0000-000000303002', '00000000-0000-0000-0000-000000303003',
    '00000000-0000-0000-0000-000000303004', '00000000-0000-0000-0000-000000303002',
    NULL]::uuid[];
  batched integer;
  missing integer;
  extra integer;
BEGIN
  SELECT count(*) INTO batched FROM public.get_shows_judges(ids);
  IF batched <> expected_rows THEN
    RAISE EXCEPTION 'FAIL % got % batched rows, expected %', label, batched, expected_rows;
  END IF;

  SELECT count(*) INTO missing FROM (
    SELECT u.id AS show_id, j.assignment_id, j.person_id, j.first_name, j.last_name,
           j.trial_id, j.class_id, j.status
    FROM (SELECT DISTINCT x FROM unnest(ids) AS x WHERE x IS NOT NULL) AS u(id)
    CROSS JOIN LATERAL public.get_show_judges(u.id) AS j
    EXCEPT
    SELECT show_id, assignment_id, person_id, first_name, last_name, trial_id, class_id, status
    FROM public.get_shows_judges(ids)
  ) d;
  SELECT count(*) INTO extra FROM (
    SELECT show_id, assignment_id, person_id, first_name, last_name, trial_id, class_id, status
    FROM public.get_shows_judges(ids)
    EXCEPT
    SELECT u.id, j.assignment_id, j.person_id, j.first_name, j.last_name,
           j.trial_id, j.class_id, j.status
    FROM (SELECT DISTINCT x FROM unnest(ids) AS x WHERE x IS NOT NULL) AS u(id)
    CROSS JOIN LATERAL public.get_show_judges(u.id) AS j
  ) d;
  IF missing <> 0 OR extra <> 0 THEN
    RAISE EXCEPTION 'FAIL % differs from the per-show union (% missing, % extra)',
      label, missing, extra;
  END IF;
  RAISE NOTICE 'PASS % matches the per-show union (% rows)', label, batched;
END;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.assert_parity(text, integer) TO anon, authenticated;

-- 1. anon: two judges on the published show (the soft-deleted person and show add nothing).
SET LOCAL ROLE anon;
SELECT pg_temp.assert_parity('anon', 2);
RESET ROLE;

-- 2. club admin: also sees the draft show's judge.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000303101', true);
SELECT pg_temp.assert_parity('club admin', 3);

-- 2b. club secretary and site admin: each reads the draft show's judge too.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000303103', true);
SELECT pg_temp.assert_parity('club secretary', 3);
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000303104', true);
SELECT pg_temp.assert_parity('site admin', 3);

-- 3. outsider and another club's secretary: published only.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000303102', true);
SELECT pg_temp.assert_parity('outsider', 2);
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000303105', true);
SELECT pg_temp.assert_parity('other club secretary', 2);
RESET ROLE;

-- 5. cap, NULL and duplicate ids.
DO $$
DECLARE
  n integer;
BEGIN
  SELECT count(*) INTO n FROM public.get_shows_judges(NULL::uuid[]);
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL NULL array returned % rows', n; END IF;
  SELECT count(*) INTO n FROM public.get_shows_judges(ARRAY[]::uuid[]);
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL empty array returned % rows', n; END IF;

  BEGIN
    PERFORM public.get_shows_judges(
      ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 201)));
    RAISE EXCEPTION 'FAIL 201 ids were accepted';
  EXCEPTION WHEN sqlstate '22023' THEN
    RAISE NOTICE 'PASS 201 ids are refused';
  END;
END;
$$;

-- 6. Grants.
DO $$
BEGIN
  IF NOT (has_function_privilege('anon', 'public.get_shows_judges(uuid[])', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.get_shows_judges(uuid[])', 'EXECUTE')
      AND has_function_privilege('service_role', 'public.get_shows_judges(uuid[])', 'EXECUTE')) THEN
    RAISE EXCEPTION 'FAIL a caller role lost EXECUTE on get_shows_judges';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) AS acl
    WHERE p.oid = 'public.get_shows_judges(uuid[])'::regprocedure AND acl.grantee = 0
  ) THEN
    RAISE EXCEPTION 'FAIL PUBLIC has EXECUTE on get_shows_judges';
  END IF;
  RAISE NOTICE 'PASS grants';
END;
$$;

ROLLBACK;
