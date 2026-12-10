-- MYK9-2905 behavioral contract: armbands_select (TO authenticated) admits exactly the rows it
-- admitted before the manager and official arms became IN (SELECT <show id set>), and no longer
-- calls can_manage_show / is_show_official once per row.
--
-- Part 1 (visibility) describes today's behavior, so it passes before and after the migration:
-- the exact visible armband ids per role, both directions.
-- Part 2 (plan shape) is the red-then-green check over the whole EXPLAIN text: the plan must not
-- contain can_manage_show( or is_show_official( (BEFORE, the club 1 secretary reaches arm 3 on the
-- draft-show rows, so the SubPlan outputs can_manage_show(armbands.show_id)), and it must contain a
-- node outputting entry_enrollment_select_show_ids() and one outputting official_show_ids(), each
-- with Actual Loops exactly 1.
-- Part 3: anon sees only the published show's armbands (anon policy untouched).
-- Part 4: for every fixture user and show, the old per-row predicate
-- (can_manage_show(id) OR is_show_official(id)) equals membership in the two new sets.
-- (Not executed locally: no Docker here and behavioral SQL runs only in CI.)
-- All fixtures roll back.

BEGIN;

INSERT INTO public.roles (name, description, is_system)
VALUES
  ('secretary', 'MYK9-2905 fixture', true),
  ('club_admin', 'MYK9-2905 fixture', true),
  ('steward', 'MYK9-2905 fixture', true),
  ('site_admin', 'MYK9-2905 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name)
VALUES
  ('00000000-0000-0000-0000-000000290001', 'MYK9-2905 Club 1'),
  ('00000000-0000-0000-0000-000000290002', 'MYK9-2905 Club 2');

-- P published (club 1), A and B draft (club 1), C draft (club 2).
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES
  ('00000000-0000-0000-0000-000000290011', 'MYK9-2905 P', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000290001', 'published'),
  ('00000000-0000-0000-0000-000000290012', 'MYK9-2905 A', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000290001', 'draft'),
  ('00000000-0000-0000-0000-000000290013', 'MYK9-2905 B', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000290001', 'draft'),
  ('00000000-0000-0000-0000-000000290014', 'MYK9-2905 C', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000290002', 'draft');

-- 101 to 108 own the assignments (101 is the judge who signs in); 111 to 115 and 117 are the other users.
INSERT INTO public.people (id, first_name, last_name, auth_user_id)
VALUES
  ('00000000-0000-0000-0000-000000290101', 'MYK9-2905', 'Judge', '00000000-0000-0000-0000-000000290206'),
  ('00000000-0000-0000-0000-000000290102', 'MYK9-2905', 'Judge P1', NULL),
  ('00000000-0000-0000-0000-000000290103', 'MYK9-2905', 'Judge P2', NULL),
  ('00000000-0000-0000-0000-000000290104', 'MYK9-2905', 'Judge A2', NULL),
  ('00000000-0000-0000-0000-000000290105', 'MYK9-2905', 'Judge B1', NULL),
  ('00000000-0000-0000-0000-000000290106', 'MYK9-2905', 'Judge B2', NULL),
  ('00000000-0000-0000-0000-000000290107', 'MYK9-2905', 'Judge C1', NULL),
  ('00000000-0000-0000-0000-000000290108', 'MYK9-2905', 'Judge C2', NULL),
  ('00000000-0000-0000-0000-000000290111', 'MYK9-2905', 'Site Admin', '00000000-0000-0000-0000-000000290201'),
  ('00000000-0000-0000-0000-000000290112', 'MYK9-2905', 'Secretary', '00000000-0000-0000-0000-000000290202'),
  ('00000000-0000-0000-0000-000000290113', 'MYK9-2905', 'Club Admin', '00000000-0000-0000-0000-000000290203'),
  ('00000000-0000-0000-0000-000000290114', 'MYK9-2905', 'Club Steward', '00000000-0000-0000-0000-000000290204'),
  ('00000000-0000-0000-0000-000000290115', 'MYK9-2905', 'Pinned Steward', '00000000-0000-0000-0000-000000290205'),
  ('00000000-0000-0000-0000-000000290117', 'MYK9-2905', 'Exhibitor', '00000000-0000-0000-0000-000000290207'),
  ('00000000-0000-0000-0000-000000290118', 'MYK9-2905', 'Expired Club Admin', '00000000-0000-0000-0000-000000290208'),
  ('00000000-0000-0000-0000-000000290119', 'MYK9-2905', 'Inactive Secretary', '00000000-0000-0000-0000-000000290209'),
  ('00000000-0000-0000-0000-000000290120', 'MYK9-2905', 'Pinned Secretary', '00000000-0000-0000-0000-000000290210'),
  ('00000000-0000-0000-0000-000000290121', 'MYK9-2905', 'Pinned Club Admin', '00000000-0000-0000-0000-000000290211');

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

-- The signed-in judge (101) is confirmed on draft A: an assignment must not widen armband reads.
INSERT INTO public.judge_assignments (id, person_id, show_id, status)
VALUES ('00000000-0000-0000-0000-000000290411', '00000000-0000-0000-0000-000000290101', '00000000-0000-0000-0000-000000290012', 'confirmed');

-- P: 301, 302. A: 311 (the signed-in judge's), 312. B: 321, 322. C: 331, 332. Armbands of both kinds.
INSERT INTO public.armbands (id, show_id, armband_number, is_available)
VALUES
  ('00000000-0000-0000-0000-000000290301', '00000000-0000-0000-0000-000000290011', '101', false),
  ('00000000-0000-0000-0000-000000290302', '00000000-0000-0000-0000-000000290011', '102', true),
  ('00000000-0000-0000-0000-000000290311', '00000000-0000-0000-0000-000000290012', '101', false),
  ('00000000-0000-0000-0000-000000290312', '00000000-0000-0000-0000-000000290012', '102', true),
  ('00000000-0000-0000-0000-000000290321', '00000000-0000-0000-0000-000000290013', '101', false),
  ('00000000-0000-0000-0000-000000290322', '00000000-0000-0000-0000-000000290013', '102', true),
  ('00000000-0000-0000-0000-000000290331', '00000000-0000-0000-0000-000000290014', '101', false),
  ('00000000-0000-0000-0000-000000290332', '00000000-0000-0000-0000-000000290014', '102', true);

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  p uuid[] := ARRAY['00000000-0000-0000-0000-000000290301', '00000000-0000-0000-0000-000000290302']::uuid[];
  a uuid[] := ARRAY['00000000-0000-0000-0000-000000290311', '00000000-0000-0000-0000-000000290312']::uuid[];
  b uuid[] := ARRAY['00000000-0000-0000-0000-000000290321', '00000000-0000-0000-0000-000000290322']::uuid[];
  c uuid[] := ARRAY['00000000-0000-0000-0000-000000290331', '00000000-0000-0000-0000-000000290332']::uuid[];
  caller record;
  actual uuid[];
  expected uuid[];
BEGIN
  FOR caller IN
    SELECT * FROM (VALUES
      ('00000000-0000-0000-0000-000000290201', 'site admin', p || a || b || c),
      ('00000000-0000-0000-0000-000000290202', 'club 1 secretary', p || a || b),
      ('00000000-0000-0000-0000-000000290203', 'club 1 club admin', p || a || b),
      ('00000000-0000-0000-0000-000000290204', 'club 1 club-scoped steward', p || a || b),
      ('00000000-0000-0000-0000-000000290205', 'steward pinned to draft A', p || a),
      ('00000000-0000-0000-0000-000000290206', 'judge assigned to draft A (no armband arm for it)', p),
      ('00000000-0000-0000-0000-000000290207', 'unrelated exhibitor', p),
      ('00000000-0000-0000-0000-000000290208', 'club admin with an expired role', p),
      ('00000000-0000-0000-0000-000000290209', 'inactive secretary', p),
      ('00000000-0000-0000-0000-000000290210', 'secretary pinned to draft A', p),
      ('00000000-0000-0000-0000-000000290211', 'club admin pinned to draft A', p || a || b)
    ) AS v(auth_id, label, expect)
  LOOP
    PERFORM set_config('request.jwt.claim.sub', caller.auth_id, true);
    PERFORM set_config('request.jwt.claims',
      jsonb_build_object('sub', caller.auth_id, 'role', 'authenticated')::text, true);

    SELECT coalesce(array_agg(x.id ORDER BY x.id), '{}') INTO actual
    FROM public.armbands x
    WHERE x.id::text LIKE '00000000-0000-0000-0000-000000290%';

    SELECT coalesce(array_agg(x ORDER BY x), '{}') INTO expected FROM unnest(caller.expect) AS x;

    IF actual IS DISTINCT FROM expected THEN
      RAISE EXCEPTION 'FAIL % saw %, expected % (missing %, extra %)', caller.label, actual, expected,
        ARRAY(SELECT unnest(expected) EXCEPT SELECT unnest(actual)),
        ARRAY(SELECT unnest(actual) EXCEPT SELECT unnest(expected));
    END IF;
  END LOOP;

  RAISE NOTICE 'PASS armbands_select visible id set per role';
END;
$$;

-- Part 2: plan shape as the club 1 secretary, for the client's own count probe.
DO $$
DECLARE
  auth_id constant text := '00000000-0000-0000-0000-000000290202';
  plan_json json;
  helper text;
  found integer;
  looped integer;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', auth_id, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', auth_id, 'role', 'authenticated')::text, true);

  EXECUTE 'EXPLAIN (ANALYZE, VERBOSE, FORMAT JSON) SELECT count(*) FROM public.armbands WHERE is_available = false'
    INTO plan_json;

  IF plan_json::text ~ 'can_manage_show\(|is_show_official\(' THEN
    RAISE EXCEPTION 'FAIL the plan still calls can_manage_show/is_show_official: %', plan_json;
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

  RAISE NOTICE 'PASS armbands_select runs no permission function per row';
END;
$$;

RESET ROLE;

-- Part 3: anon reads only the published show's armbands (anon policy untouched).
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claims', '', true);

DO $$
DECLARE
  actual uuid[];
  expected uuid[] := ARRAY['00000000-0000-0000-0000-000000290301', '00000000-0000-0000-0000-000000290302']::uuid[];
BEGIN
  SELECT coalesce(array_agg(x.id ORDER BY x.id), '{}') INTO actual
  FROM public.armbands x
  WHERE x.id::text LIKE '00000000-0000-0000-0000-000000290%';

  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'FAIL anon saw %, expected %', actual, expected;
  END IF;

  RAISE NOTICE 'PASS anon sees only the published show armbands';
END;
$$;

RESET ROLE;

-- Part 4: the old per-row predicates equal membership in the new sets, per user and per show.
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  auth_id text;
  show_id uuid;
  old_pred boolean;
  new_pred boolean;
BEGIN
  FOR auth_id IN
    SELECT '00000000-0000-0000-0000-000000290' || n FROM unnest(ARRAY['201','202','203','204','205','206','207','208','209','210','211']) AS n
  LOOP
    PERFORM set_config('request.jwt.claim.sub', auth_id, true);
    PERFORM set_config('request.jwt.claims',
      jsonb_build_object('sub', auth_id, 'role', 'authenticated')::text, true);

    FOR show_id IN
      SELECT id FROM generate_series(11, 14) AS g(n),
        LATERAL (SELECT ('00000000-0000-0000-0000-0000002900' || g.n)::uuid AS id) AS t
    LOOP
      old_pred := public.can_manage_show(show_id) OR public.is_show_official(show_id);
      new_pred := show_id IN (SELECT public.entry_enrollment_select_show_ids())
        OR show_id IN (SELECT public.official_show_ids());

      IF old_pred IS DISTINCT FROM new_pred THEN
        RAISE EXCEPTION 'FAIL old per-row predicate % differs from the show-id sets % for user % on show %',
          old_pred, new_pred, auth_id, show_id;
      END IF;
    END LOOP;
  END LOOP;

  RAISE NOTICE 'PASS the show-id sets match can_manage_show OR is_show_official for every fixture user';
END;
$$;

RESET ROLE;
ROLLBACK;
