-- MYK9-2577 behavioral contract: judge_assignments_select (TO authenticated) admits exactly the
-- rows it admitted before the manager and official arms became IN (SELECT <show id set>), and
-- no longer calls is_show_office_manager / is_show_official once per row.
--
-- Part 1 (visibility) describes today's behavior, so it passes before and after the migration.
-- It is the contract the change preserves: the exact visible id set per role, both directions.
-- Part 2 (plan shape) is the red-then-green check, in two halves over the whole EXPLAIN text:
--   (a) the plan must not contain is_show_office_manager( or is_show_official(. BEFORE (policy of
--   20260912154500): arms 4 and 5 take judge_assignments.show_id, so Postgres cannot hoist them.
--   The six draft-show rows (A, B, C) get past arms 1 to 3 for the secretary, so the SubPlan
--   Result's Output is is_show_office_manager(judge_assignments.show_id) and the text matches:
--   the assertion RAISES on the old policy. A call left unwrapped would sit in the Seq Scan's
--   Filter with loops=1, which a loops>1 check alone would miss; matching the whole text catches
--   both. official_show_ids( does not match the regex.
--   (b) positive identification: the plan must contain a node whose Output names
--   entry_enrollment_select_show_ids() and another naming official_show_ids() (ProjectSet nodes
--   under hashed SubPlans), each with Actual Loops exactly 1. If either helper became
--   correlated, or the arm vanished, the node would be missing or looped and this fails. For the
--   club 1 secretary drafts A and B reach arm 4 and club 2's draft C reaches arm 5.
--   (Not executed locally: no Docker here and behavioral SQL runs only in CI. The live
--   measurement that motivated it, 129 loops at 1 ms each, is in MYK9-2577.)
-- Part 4 asserts the rewritten entry_enrollment_select_show_ids() returns the same set as its
-- previous body (is_site_admin() OR is_show_club_admin(id) OR is_trial_secretary(club_id) over
-- shows) for every fixture user. The old body is restated as a SECURITY DEFINER function created
-- inside this rolled-back transaction, because inlined in the test it would run under shows RLS.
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
  ('00000000-0000-0000-0000-000000257117', 'MYK9-2577', 'Exhibitor', '00000000-0000-0000-0000-000000257207'),
  ('00000000-0000-0000-0000-000000257118', 'MYK9-2577', 'Expired Club Admin', '00000000-0000-0000-0000-000000257208'),
  ('00000000-0000-0000-0000-000000257119', 'MYK9-2577', 'Inactive Secretary', '00000000-0000-0000-0000-000000257209'),
  ('00000000-0000-0000-0000-000000257120', 'MYK9-2577', 'Pinned Secretary', '00000000-0000-0000-0000-000000257210'),
  ('00000000-0000-0000-0000-000000257121', 'MYK9-2577', 'Pinned Club Admin', '00000000-0000-0000-0000-000000257211');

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

-- Edge-case appointments (each is also in Part 1 and Part 4):
--   208 club_admin, EXPIRED yesterday: both helpers require expires_at null or future.
--   209 secretary, club 1, INACTIVE: is_active = false.
--   210 secretary pinned to draft A (show_id set): is_trial_secretary needs show_id IS NULL, and
--       official_show_ids arm 2 needs show_id IS NULL (arm 3 is stewards only).
--   211 club_admin pinned to draft A: is_show_club_admin ignores show_id, so it is club-wide.
INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, expires_at, auth_user_id)
SELECT f.person_id, r.id, '00000000-0000-0000-0000-000000257001', f.show_id, f.active, f.expires, f.auth_id
FROM (
  VALUES
    ('00000000-0000-0000-0000-000000257118'::uuid, '00000000-0000-0000-0000-000000257208'::uuid, NULL::uuid, true, now() - interval '1 day', 'club_admin'),
    ('00000000-0000-0000-0000-000000257119'::uuid, '00000000-0000-0000-0000-000000257209'::uuid, NULL::uuid, false, NULL::timestamptz, 'secretary'),
    ('00000000-0000-0000-0000-000000257120'::uuid, '00000000-0000-0000-0000-000000257210'::uuid, '00000000-0000-0000-0000-000000257012'::uuid, true, NULL::timestamptz, 'secretary'),
    ('00000000-0000-0000-0000-000000257121'::uuid, '00000000-0000-0000-0000-000000257211'::uuid, '00000000-0000-0000-0000-000000257012'::uuid, true, NULL::timestamptz, 'club_admin')
) AS f(person_id, auth_id, show_id, active, expires, role_name)
JOIN public.roles r ON r.name = f.role_name;

-- The previous body of entry_enrollment_select_show_ids() (20261113222900), for Part 4.
CREATE FUNCTION public.myk9_2577_old_manager_show_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT s.id
  FROM public.shows s
  WHERE (SELECT public.is_site_admin())
     OR (SELECT public.is_show_club_admin(s.id))
     OR (SELECT public.is_trial_secretary(s.club_id));
$$;
GRANT EXECUTE ON FUNCTION public.myk9_2577_old_manager_show_ids() TO authenticated;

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
      ('00000000-0000-0000-0000-000000257207', 'unrelated exhibitor', p),
      -- expired club admin: no manager arm holds, public rows only
      ('00000000-0000-0000-0000-000000257208', 'club admin with an expired role', p),
      -- inactive secretary: no arm holds, public rows only
      ('00000000-0000-0000-0000-000000257209', 'inactive secretary', p),
      -- secretary pinned to A: not a club-scoped secretary and not an official, public rows only
      ('00000000-0000-0000-0000-000000257210', 'secretary pinned to draft A', p),
      -- club admin pinned to A: club-wide through is_show_club_admin, so A and B, not club 2's C
      ('00000000-0000-0000-0000-000000257211', 'club admin pinned to draft A', p || a || b)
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
  helper text;
  found integer;
  looped integer;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', auth_id, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', auth_id, 'role', 'authenticated')::text, true);

  EXECUTE 'EXPLAIN (ANALYZE, VERBOSE, FORMAT JSON) SELECT count(*) FROM public.judge_assignments'
    INTO plan_json;

  IF plan_json::text ~ 'is_show_office_manager\(|is_show_official\(' THEN
    RAISE EXCEPTION 'FAIL the plan still calls is_show_office_manager/is_show_official: %', plan_json;
  END IF;

  FOR helper IN SELECT unnest(ARRAY['entry_enrollment_select_show_ids()', 'official_show_ids()']) LOOP
    SELECT count(*), count(*) FILTER (WHERE (node ->> 'Actual Loops')::numeric <> 1)
    INTO found, looped
    FROM jsonb_path_query(plan_json::jsonb, 'strict $.**') AS node
    WHERE jsonb_typeof(node) = 'object'
      AND (node -> 'Output')::text LIKE '%' || helper || '%';

    IF found = 0 THEN
      RAISE EXCEPTION 'FAIL no plan node outputs %: %', helper, plan_json;
    END IF;
    IF looped > 0 THEN
      RAISE EXCEPTION 'FAIL % runs more than once per statement: %', helper, plan_json;
    END IF;
  END LOOP;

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

-- Part 4: the rewritten entry_enrollment_select_show_ids() equals its old body for every user.
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  auth_id text;
  new_ids uuid[];
  old_ids uuid[];
BEGIN
  FOR auth_id IN
    SELECT '00000000-0000-0000-0000-000000257' || n FROM unnest(ARRAY['201','202','203','204','205','206','207','208','209','210','211']) AS n
  LOOP
    PERFORM set_config('request.jwt.claim.sub', auth_id, true);
    PERFORM set_config('request.jwt.claims',
      jsonb_build_object('sub', auth_id, 'role', 'authenticated')::text, true);

    SELECT coalesce(array_agg(x ORDER BY x), '{}') INTO new_ids FROM public.entry_enrollment_select_show_ids() AS x;
    SELECT coalesce(array_agg(x ORDER BY x), '{}') INTO old_ids FROM public.myk9_2577_old_manager_show_ids() AS x;

    IF new_ids IS DISTINCT FROM old_ids THEN
      RAISE EXCEPTION 'FAIL entry_enrollment_select_show_ids() differs from its old body for %: new %, old %',
        auth_id, new_ids, old_ids;
    END IF;
  END LOOP;

  RAISE NOTICE 'PASS entry_enrollment_select_show_ids() matches its previous body for every fixture user';
END;
$$;

RESET ROLE;
ROLLBACK;
