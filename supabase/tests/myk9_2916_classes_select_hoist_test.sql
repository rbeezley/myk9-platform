-- MYK9-2916 behavioral contract: classes_select (TO authenticated) admits exactly the classes it
-- admitted before its trials/shows subquery became one uncorrelated set,
-- public.classes_visible_trial_ids().
--
-- Part 1: the OLD policy is restated as a SECURITY INVOKER function (so, like the old policy
-- subquery, it reads trials/shows through their own RLS), and for every fixture user and every
-- fixture class the new table policy must agree with it, both directions. The fixture has a
-- published show, two draft shows (one soft-deleted), another club's draft show, a soft-deleted
-- class, a show-pinned secretary and club admin, an expired role, an inactive role, an assigned
-- judge and two exhibitors.
-- Part 2: plan shape. As the club 1 secretary the plan of SELECT count(*) FROM classes reads no
-- shows or trials relation, and classes_visible_trial_ids() runs exactly once.
-- Part 3: anon cannot execute the new function; authenticated can.
-- (Not executed in CI without the behavioral runner.) All fixtures roll back.

BEGIN;

INSERT INTO public.roles (name, description, is_system)
VALUES
  ('trial_secretary', 'MYK9-2916 fixture', true),
  ('secretary', 'MYK9-2916 fixture', true),
  ('club_admin', 'MYK9-2916 fixture', true),
  ('steward', 'MYK9-2916 fixture', true),
  ('site_admin', 'MYK9-2916 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name)
VALUES
  ('00000000-0000-0000-0000-000000290001', 'MYK9-2916 Club 1'),
  ('00000000-0000-0000-0000-000000290002', 'MYK9-2916 Club 2');

-- P published (club 1), A and B draft (club 1), C draft (club 2).
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES
  ('00000000-0000-0000-0000-000000290011', 'MYK9-2916 P', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000290001', 'published'),
  ('00000000-0000-0000-0000-000000290012', 'MYK9-2916 A', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000290001', 'draft'),
  ('00000000-0000-0000-0000-000000290013', 'MYK9-2916 B', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000290001', 'draft'),
  ('00000000-0000-0000-0000-000000290014', 'MYK9-2916 C', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000290002', 'draft');

-- 101 to 108 own the assignments (101 is the judge who signs in); 111 to 115 and 117 are the other users.
INSERT INTO public.people (id, first_name, last_name, auth_user_id)
VALUES
  ('00000000-0000-0000-0000-000000290101', 'MYK9-2916', 'Judge', '00000000-0000-0000-0000-000000290206'),
  ('00000000-0000-0000-0000-000000290102', 'MYK9-2916', 'Judge P1', NULL),
  ('00000000-0000-0000-0000-000000290103', 'MYK9-2916', 'Judge P2', NULL),
  ('00000000-0000-0000-0000-000000290104', 'MYK9-2916', 'Judge A2', NULL),
  ('00000000-0000-0000-0000-000000290105', 'MYK9-2916', 'Judge B1', NULL),
  ('00000000-0000-0000-0000-000000290106', 'MYK9-2916', 'Judge B2', NULL),
  ('00000000-0000-0000-0000-000000290107', 'MYK9-2916', 'Judge C1', NULL),
  ('00000000-0000-0000-0000-000000290108', 'MYK9-2916', 'Judge C2', NULL),
  ('00000000-0000-0000-0000-000000290111', 'MYK9-2916', 'Site Admin', '00000000-0000-0000-0000-000000290201'),
  ('00000000-0000-0000-0000-000000290112', 'MYK9-2916', 'Secretary', '00000000-0000-0000-0000-000000290202'),
  ('00000000-0000-0000-0000-000000290113', 'MYK9-2916', 'Club Admin', '00000000-0000-0000-0000-000000290203'),
  ('00000000-0000-0000-0000-000000290114', 'MYK9-2916', 'Club Steward', '00000000-0000-0000-0000-000000290204'),
  ('00000000-0000-0000-0000-000000290115', 'MYK9-2916', 'Pinned Steward', '00000000-0000-0000-0000-000000290205'),
  ('00000000-0000-0000-0000-000000290117', 'MYK9-2916', 'Exhibitor', '00000000-0000-0000-0000-000000290207'),
  ('00000000-0000-0000-0000-000000290118', 'MYK9-2916', 'Expired Club Admin', '00000000-0000-0000-0000-000000290208'),
  ('00000000-0000-0000-0000-000000290119', 'MYK9-2916', 'Inactive Secretary', '00000000-0000-0000-0000-000000290209'),
  ('00000000-0000-0000-0000-000000290120', 'MYK9-2916', 'Pinned Secretary', '00000000-0000-0000-0000-000000290210'),
  ('00000000-0000-0000-0000-000000290121', 'MYK9-2916', 'Pinned Club Admin', '00000000-0000-0000-0000-000000290211');

INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, auth_user_id)
SELECT f.person_id, r.id, f.club_id, f.show_id, true, f.auth_id
FROM (
  VALUES
    ('00000000-0000-0000-0000-000000290111'::uuid, '00000000-0000-0000-0000-000000290201'::uuid, NULL::uuid, NULL::uuid, 'site_admin'),
    ('00000000-0000-0000-0000-000000290112'::uuid, '00000000-0000-0000-0000-000000290202'::uuid, '00000000-0000-0000-0000-000000290001'::uuid, NULL::uuid, 'secretary'),
    ('00000000-0000-0000-0000-000000290113'::uuid, '00000000-0000-0000-0000-000000290203'::uuid, '00000000-0000-0000-0000-000000290001'::uuid, NULL::uuid, 'club_admin'),
    ('00000000-0000-0000-0000-000000290114'::uuid, '00000000-0000-0000-0000-000000290204'::uuid, '00000000-0000-0000-0000-000000290001'::uuid, NULL::uuid, 'steward'),
    ('00000000-0000-0000-0000-000000290115'::uuid, '00000000-0000-0000-0000-000000290205'::uuid, '00000000-0000-0000-0000-000000290001'::uuid, '00000000-0000-0000-0000-000000290012'::uuid, 'steward')
) AS f(person_id, auth_id, club_id, show_id, role_name)
JOIN public.roles r ON r.name = f.role_name;

-- Edge-case appointments (each is also in Part 1 and Part 4):
--   208 club_admin, EXPIRED yesterday: both helpers require expires_at null or future.
--   209 secretary, club 1, INACTIVE: is_active = false.
--   210 secretary pinned to draft A (show_id set): is_trial_secretary needs show_id IS NULL, and
--       official_show_ids arm 2 needs show_id IS NULL (arm 3 is stewards only).
--   211 club_admin pinned to draft A: is_show_club_admin ignores show_id, so it is club-wide.
INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, expires_at, auth_user_id)
SELECT f.person_id, r.id, '00000000-0000-0000-0000-000000290001', f.show_id, f.active, f.expires, f.auth_id
FROM (
  VALUES
    ('00000000-0000-0000-0000-000000290118'::uuid, '00000000-0000-0000-0000-000000290208'::uuid, NULL::uuid, true, now() - interval '1 day', 'club_admin'),
    ('00000000-0000-0000-0000-000000290119'::uuid, '00000000-0000-0000-0000-000000290209'::uuid, NULL::uuid, false, NULL::timestamptz, 'secretary'),
    ('00000000-0000-0000-0000-000000290120'::uuid, '00000000-0000-0000-0000-000000290210'::uuid, '00000000-0000-0000-0000-000000290012'::uuid, true, NULL::timestamptz, 'secretary'),
    ('00000000-0000-0000-0000-000000290121'::uuid, '00000000-0000-0000-0000-000000290211'::uuid, '00000000-0000-0000-0000-000000290012'::uuid, true, NULL::timestamptz, 'club_admin')
) AS f(person_id, auth_id, show_id, active, expires, role_name)
JOIN public.roles r ON r.name = f.role_name;

-- Draft B is soft-deleted; the signed-in judge (101) is confirmed on draft A.
UPDATE public.shows SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-000000290013';
INSERT INTO public.judge_assignments (id, person_id, show_id, status)
VALUES ('00000000-0000-0000-0000-000000290411', '00000000-0000-0000-0000-000000290101', '00000000-0000-0000-0000-000000290012', 'confirmed');

INSERT INTO public.trials (id, show_id, name, date, timezone)
VALUES
  ('00000000-0000-0000-0000-000000290021', '00000000-0000-0000-0000-000000290011', 'T P', current_date + 10, 'UTC'),
  ('00000000-0000-0000-0000-000000290022', '00000000-0000-0000-0000-000000290012', 'T A', current_date + 10, 'UTC'),
  ('00000000-0000-0000-0000-000000290023', '00000000-0000-0000-0000-000000290013', 'T B', current_date + 10, 'UTC'),
  ('00000000-0000-0000-0000-000000290024', '00000000-0000-0000-0000-000000290014', 'T C', current_date + 10, 'UTC');

-- 31 P, 32 A, 33 B (soft-deleted show), 34 C, 35 a soft-deleted class on P.
INSERT INTO public.classes (id, trial_id, name, status, status_source, max_entries, allow_waitlist)
VALUES
  ('00000000-0000-0000-0000-000000290031', '00000000-0000-0000-0000-000000290021', 'Class P', 'upcoming', 'manual', 1, true),
  ('00000000-0000-0000-0000-000000290032', '00000000-0000-0000-0000-000000290022', 'Class A', 'upcoming', 'manual', 1, true),
  ('00000000-0000-0000-0000-000000290033', '00000000-0000-0000-0000-000000290023', 'Class B', 'upcoming', 'manual', 1, true),
  ('00000000-0000-0000-0000-000000290034', '00000000-0000-0000-0000-000000290024', 'Class C', 'upcoming', 'manual', 1, true),
  ('00000000-0000-0000-0000-000000290035', '00000000-0000-0000-0000-000000290021', 'Class P deleted', 'upcoming', 'manual', 1, true);
UPDATE public.classes SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-000000290035';

-- The old policy, restated for one class row. SECURITY INVOKER on purpose: the subquery reads trials
-- and shows through their own RLS exactly as the old policy's subquery did.
CREATE FUNCTION public.myk9_2916_old_class_visible(p_trial_id uuid, p_deleted_at timestamptz)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT p_deleted_at IS NULL AND p_trial_id IN (
    SELECT t.id
    FROM public.trials t
    JOIN public.shows s ON s.id = t.show_id
    WHERE (
      (s.status = ANY (ARRAY['published', 'upcoming', 'in_progress', 'completed']) AND s.deleted_at IS NULL)
      OR (SELECT public.is_club_admin(s.club_id))
      OR (SELECT public.is_trial_secretary(s.club_id))
      OR (SELECT public.is_platform_admin())
      OR s.id IN (SELECT private.get_my_judge_assigned_show_ids())
      OR (s.deleted_at IS NULL AND s.id::text = (SELECT private.get_current_ringside_staff_show_id()))
    )
  );
$$;
GRANT EXECUTE ON FUNCTION public.myk9_2916_old_class_visible(uuid, timestamptz) TO authenticated;
-- A policy's expression is name-resolved when the policy is created, so it never needed the caller to
-- reach schema private; this restated function is resolved as the caller. Rolled back with the rest.
GRANT USAGE ON SCHEMA private TO authenticated;

-- The fixture classes, readable by every caller regardless of RLS, so Part 1 can iterate them.
CREATE TABLE public.myk9_2916_rows AS
SELECT id, trial_id, deleted_at
FROM public.classes
WHERE id::text LIKE '00000000-0000-0000-0000-000000290%';
GRANT SELECT ON public.myk9_2916_rows TO authenticated;

-- Part 1: new policy == old policy, per user and per row.
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  auth_id text;
  w record;
  old_v boolean;
  new_v boolean;
  total_visible integer := 0;
BEGIN
  FOR auth_id IN
    SELECT '00000000-0000-0000-0000-000000290' || n
    FROM unnest(ARRAY['201','202','203','204','205','206','207','208','209','210','211','221','222']) AS n
  LOOP
    PERFORM set_config('request.jwt.claim.sub', auth_id, true);
    PERFORM set_config('request.jwt.claims',
      jsonb_build_object('sub', auth_id, 'role', 'authenticated')::text, true);

    FOR w IN
      SELECT id, trial_id, deleted_at FROM public.myk9_2916_rows ORDER BY id
    LOOP
      old_v := public.myk9_2916_old_class_visible(w.trial_id, w.deleted_at);
      new_v := EXISTS (SELECT 1 FROM public.classes x WHERE x.id = w.id);
      IF new_v THEN total_visible := total_visible + 1; END IF;

      IF old_v IS DISTINCT FROM new_v THEN
        RAISE EXCEPTION 'FAIL user % row %: old policy % but new policy %', auth_id, w.id, old_v, new_v;
      END IF;
    END LOOP;
  END LOOP;

  IF total_visible < 10 THEN
    RAISE EXCEPTION 'FAIL fixture is vacuous: only % user/class pairs were visible', total_visible;
  END IF;

  RAISE NOTICE 'PASS classes_select matches the old policy for every fixture user and class (% visible pairs)', total_visible;
END;
$$;

-- Part 2: plan shape as the club 1 secretary.
DO $$
DECLARE
  auth_id constant text := '00000000-0000-0000-0000-000000290202';
  plan_json json;
  rel_hits integer;
  found integer;
  looped integer;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', auth_id, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', auth_id, 'role', 'authenticated')::text, true);

  EXECUTE 'EXPLAIN (ANALYZE, VERBOSE, FORMAT JSON) SELECT count(*) FROM public.classes'
    INTO plan_json;

  SELECT count(*) INTO rel_hits
  FROM jsonb_path_query(plan_json::jsonb, 'strict $.**') AS node
  WHERE jsonb_typeof(node) = 'object'
    AND node ->> 'Relation Name' IN ('shows', 'trials');
  IF rel_hits > 0 THEN
    RAISE EXCEPTION 'FAIL the plan still expands the shows/trials policies: %', plan_json;
  END IF;

  SELECT count(*), count(*) FILTER (WHERE (node ->> 'Actual Loops')::numeric <> 1)
  INTO found, looped
  FROM jsonb_path_query(plan_json::jsonb, 'strict $.**') AS node
  WHERE jsonb_typeof(node) = 'object'
    AND (node -> 'Output')::text LIKE '%classes_visible_trial_ids()%';
  IF found = 0 THEN
    RAISE EXCEPTION 'FAIL no plan node outputs classes_visible_trial_ids(): %', plan_json;
  END IF;
  IF looped > 0 THEN
    RAISE EXCEPTION 'FAIL classes_visible_trial_ids() runs more than once per statement: %', plan_json;
  END IF;

  RAISE NOTICE 'PASS classes_select reads one uncorrelated set';
END;
$$;

RESET ROLE;

-- Part 3: anon cannot execute the new function (its own classes_anon_select is untouched).
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.classes_visible_trial_ids()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon can execute classes_visible_trial_ids()';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.classes_visible_trial_ids()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL authenticated cannot execute classes_visible_trial_ids()';
  END IF;
  RAISE NOTICE 'PASS anon cannot execute the new function';
END;
$$;

ROLLBACK;
