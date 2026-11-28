-- MYK9-2577 behavioral contract: judge_assignments_select (TO authenticated) admits exactly the
-- rows it admitted before the manager and official arms became IN (SELECT <show id set>), and
-- no longer calls is_show_office_manager / is_show_official once per row.
--
-- Part 1 (visibility) describes today's behavior, so it passes before and after the migration.
-- It is the contract the change preserves: the exact visible id set per role, both directions.
-- Part 2 (plan shape) is the red-then-green check:
--   BEFORE (20260912154500 policy): arms 4 and 5 take judge_assignments.show_id, so Postgres
--   cannot hoist them. For the secretary the six draft-show rows (A, B, C) get past arms 1 to 3
--   and each calls both functions, so the EXPLAIN shows a SubPlan Result whose Output names
--   is_show_office_manager(...) with Actual Loops 6. The assertion therefore RAISES against the
--   old policy. (Not executed locally: no Docker here and behavioral SQL runs only in CI. The
--   live measurement that motivated it, 129 loops at 1 ms each, is in MYK9-2577.)
--   AFTER: the arms are hashed subplans over entry_enrollment_select_show_ids() and
--   official_show_ids(); neither name contains the two function names, and they run once.
-- All fixtures roll back.

BEGIN;

INSERT INTO public.roles (name, description, is_system)
VALUES
  ('secretary', 'MYK9-2577 fixture', true),
  ('club_admin', 'MYK9-2577 fixture', true),
  ('steward', 'MYK9-2577 fixture', true),
  ('site_admin', 'MYK9-2577 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name)
VALUES
  ('00000000-0000-0000-0000-000000257001', 'MYK9-2577 Club 1'),
  ('00000000-0000-0000-0000-000000257002', 'MYK9-2577 Club 2');

-- P published (club 1), A and B draft (club 1), C draft (club 2).
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES
  ('00000000-0000-0000-0000-000000257011', 'MYK9-2577 P', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000257001', 'published'),
  ('00000000-0000-0000-0000-000000257012', 'MYK9-2577 A', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000257001', 'draft'),
  ('00000000-0000-0000-0000-000000257013', 'MYK9-2577 B', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000257001', 'draft'),
  ('00000000-0000-0000-0000-000000257014', 'MYK9-2577 C', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000257002', 'draft');

-- 101 to 108 own the assignments (101 is the judge who signs in); 111 to 115 and 117 are the other users.
INSERT INTO public.people (id, first_name, last_name, auth_user_id)
VALUES
  ('00000000-0000-0000-0000-000000257101', 'MYK9-2577', 'Judge', '00000000-0000-0000-0000-000000257206'),
  ('00000000-0000-0000-0000-000000257102', 'MYK9-2577', 'Judge P1', NULL),
  ('00000000-0000-0000-0000-000000257103', 'MYK9-2577', 'Judge P2', NULL),
  ('00000000-0000-0000-0000-000000257104', 'MYK9-2577', 'Judge A2', NULL),
  ('00000000-0000-0000-0000-000000257105', 'MYK9-2577', 'Judge B1', NULL),
  ('00000000-0000-0000-0000-000000257106', 'MYK9-2577', 'Judge B2', NULL),
  ('00000000-0000-0000-0000-000000257107', 'MYK9-2577', 'Judge C1', NULL),
  ('00000000-0000-0000-0000-000000257108', 'MYK9-2577', 'Judge C2', NULL),
  ('00000000-0000-0000-0000-000000257111', 'MYK9-2577', 'Site Admin', '00000000-0000-0000-0000-000000257201'),
  ('00000000-0000-0000-0000-000000257112', 'MYK9-2577', 'Secretary', '00000000-0000-0000-0000-000000257202'),
  ('00000000-0000-0000-0000-000000257113', 'MYK9-2577', 'Club Admin', '00000000-0000-0000-0000-000000257203'),
  ('00000000-0000-0000-0000-000000257114', 'MYK9-2577', 'Club Steward', '00000000-0000-0000-0000-000000257204'),
  ('00000000-0000-0000-0000-000000257115', 'MYK9-2577', 'Pinned Steward', '00000000-0000-0000-0000-000000257205'),
  ('00000000-0000-0000-0000-000000257117', 'MYK9-2577', 'Exhibitor', '00000000-0000-0000-0000-000000257207');

INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, auth_user_id)
SELECT f.person_id, r.id, f.club_id, f.show_id, true, f.auth_id
FROM (
  VALUES
    ('00000000-0000-0000-0000-000000257111'::uuid, '00000000-0000-0000-0000-000000257201'::uuid, NULL::uuid, NULL::uuid, 'site_admin'),
    ('00000000-0000-0000-0000-000000257112'::uuid, '00000000-0000-0000-0000-000000257202'::uuid, '00000000-0000-0000-0000-000000257001'::uuid, NULL::uuid, 'secretary'),
    ('00000000-0000-0000-0000-000000257113'::uuid, '00000000-0000-0000-0000-000000257203'::uuid, '00000000-0000-0000-0000-000000257001'::uuid, NULL::uuid, 'club_admin'),
    ('00000000-0000-0000-0000-000000257114'::uuid, '00000000-0000-0000-0000-000000257204'::uuid, '00000000-0000-0000-0000-000000257001'::uuid, NULL::uuid, 'steward'),
    ('00000000-0000-0000-0000-000000257115'::uuid, '00000000-0000-0000-0000-000000257205'::uuid, '00000000-0000-0000-0000-000000257001'::uuid, '00000000-0000-0000-0000-000000257012'::uuid, 'steward')
) AS f(person_id, auth_id, club_id, show_id, role_name)
JOIN public.roles r ON r.name = f.role_name;

-- P: 301, 302. A: 311 (the signed-in judge's own), 312. B: 321, 322. C: 331, 332.
INSERT INTO public.judge_assignments (id, person_id, show_id, status)
VALUES
  ('00000000-0000-0000-0000-000000257301', '00000000-0000-0000-0000-000000257102', '00000000-0000-0000-0000-000000257011', 'confirmed'),
  ('00000000-0000-0000-0000-000000257302', '00000000-0000-0000-0000-000000257103', '00000000-0000-0000-0000-000000257011', 'confirmed'),
  ('00000000-0000-0000-0000-000000257311', '00000000-0000-0000-0000-000000257101', '00000000-0000-0000-0000-000000257012', 'confirmed'),
  ('00000000-0000-0000-0000-000000257312', '00000000-0000-0000-0000-000000257104', '00000000-0000-0000-0000-000000257012', 'confirmed'),
  ('00000000-0000-0000-0000-000000257321', '00000000-0000-0000-0000-000000257105', '00000000-0000-0000-0000-000000257013', 'confirmed'),
  ('00000000-0000-0000-0000-000000257322', '00000000-0000-0000-0000-000000257106', '00000000-0000-0000-0000-000000257013', 'confirmed'),
  ('00000000-0000-0000-0000-000000257331', '00000000-0000-0000-0000-000000257107', '00000000-0000-0000-0000-000000257014', 'confirmed'),
  ('00000000-0000-0000-0000-000000257332', '00000000-0000-0000-0000-000000257108', '00000000-0000-0000-0000-000000257014', 'confirmed');

-- Part 1: visible fixture ids per caller, compared as whole sets.
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  p uuid[] := ARRAY['00000000-0000-0000-0000-000000257301', '00000000-0000-0000-0000-000000257302']::uuid[];
  a uuid[] := ARRAY['00000000-0000-0000-0000-000000257311', '00000000-0000-0000-0000-000000257312']::uuid[];
  b uuid[] := ARRAY['00000000-0000-0000-0000-000000257321', '00000000-0000-0000-0000-000000257322']::uuid[];
  c uuid[] := ARRAY['00000000-0000-0000-0000-000000257331', '00000000-0000-0000-0000-000000257332']::uuid[];
  caller record;
  actual uuid[];
  expected uuid[];
BEGIN
  FOR caller IN
    SELECT * FROM (VALUES
      ('00000000-0000-0000-0000-000000257201', 'site admin', p || a || b || c),
      ('00000000-0000-0000-0000-000000257202', 'club 1 secretary', p || a || b),
      ('00000000-0000-0000-0000-000000257203', 'club 1 club admin', p || a || b),
      ('00000000-0000-0000-0000-000000257204', 'club 1 club-scoped steward', p || a || b),
      ('00000000-0000-0000-0000-000000257205', 'steward pinned to draft A', p || a),
      ('00000000-0000-0000-0000-000000257206', 'judge (own row on A)', p || ARRAY['00000000-0000-0000-0000-000000257311']::uuid[]),
      ('00000000-0000-0000-0000-000000257207', 'unrelated exhibitor', p)
    ) AS v(auth_id, label, expect)
  LOOP
    PERFORM set_config('request.jwt.claim.sub', caller.auth_id, true);
    PERFORM set_config('request.jwt.claims',
      jsonb_build_object('sub', caller.auth_id, 'role', 'authenticated')::text, true);

    SELECT coalesce(array_agg(ja.id ORDER BY ja.id), '{}') INTO actual
    FROM public.judge_assignments ja
    WHERE ja.id::text LIKE '00000000-0000-0000-0000-000000257%';

    SELECT coalesce(array_agg(x ORDER BY x), '{}') INTO expected FROM unnest(caller.expect) AS x;

    IF actual IS DISTINCT FROM expected THEN
      RAISE EXCEPTION 'FAIL % saw %, expected % (missing %, extra %)', caller.label, actual, expected,
        ARRAY(SELECT unnest(expected) EXCEPT SELECT unnest(actual)),
        ARRAY(SELECT unnest(actual) EXCEPT SELECT unnest(expected));
    END IF;
  END LOOP;

  RAISE NOTICE 'PASS judge_assignments_select visible id set per role';
END;
$$;

-- Part 2: plan shape as the club 1 secretary.
DO $$
DECLARE
  auth_id constant text := '00000000-0000-0000-0000-000000257202';
  plan_json json;
  per_row integer;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', auth_id, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', auth_id, 'role', 'authenticated')::text, true);

  EXECUTE 'EXPLAIN (ANALYZE, VERBOSE, FORMAT JSON) SELECT count(*) FROM public.judge_assignments'
    INTO plan_json;

  SELECT count(*) INTO per_row
  FROM jsonb_path_query(plan_json::jsonb, 'strict $.**') AS node
  WHERE jsonb_typeof(node) = 'object'
    AND (node ->> 'Actual Loops')::numeric > 1
    AND (node -> 'Output')::text ~ 'is_show_office_manager|is_show_official';

  IF per_row > 0 THEN
    RAISE EXCEPTION 'FAIL % plan node(s) call is_show_office_manager/is_show_official once per row: %',
      per_row, plan_json;
  END IF;

  RAISE NOTICE 'PASS judge_assignments_select runs no permission function per row';
END;
$$;

RESET ROLE;

-- Part 3: anon reads only the published show's rows (anon policy untouched).
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claims', '', true);

DO $$
DECLARE
  actual uuid[];
  expected uuid[] := ARRAY['00000000-0000-0000-0000-000000257301', '00000000-0000-0000-0000-000000257302']::uuid[];
BEGIN
  SELECT coalesce(array_agg(ja.id ORDER BY ja.id), '{}') INTO actual
  FROM public.judge_assignments ja
  WHERE ja.id::text LIKE '00000000-0000-0000-0000-000000257%';

  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'FAIL anon saw %, expected %', actual, expected;
  END IF;

  RAISE NOTICE 'PASS anon sees only the published show assignments';
END;
$$;

RESET ROLE;
ROLLBACK;
