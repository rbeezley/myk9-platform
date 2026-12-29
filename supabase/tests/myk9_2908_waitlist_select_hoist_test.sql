-- MYK9-2908 behavioral contract: waitlist_entries_select admits exactly the rows it admitted before
-- arms 1 (site admin / secretary role join) and 3 (entry_enrollment_select_show_ids) became one
-- uncorrelated set, public.waitlist_visible_class_ids().
--
-- Part 1: explicit expected ids per role, and the OLD policy restated as a SECURITY INVOKER function (so, like the old policy
-- subqueries, it reads classes/trials/shows through their own RLS), and for every fixture user and
-- every fixture waitlist row the new table policy must agree with it, both directions. The fixture
-- has a published show, two draft shows (one soft-deleted), another club's draft show, a
-- soft-deleted class, a show-pinned secretary and club admin, an expired role, an inactive role, an
-- assigned judge, and two exhibitors.
-- Part 2: plan shape. The nested policy expansion is gone: as the club 1 secretary the plan of
-- SELECT count(*) FROM waitlist_entries reads no shows, trials or classes relation, and
-- waitlist_visible_class_ids() runs exactly once.
-- Part 3: anon holds no privilege on waitlist_entries and cannot execute the new function.
-- Also run on a local native stack before pushing. All fixtures roll back.

BEGIN;

INSERT INTO public.roles (name, description, is_system)
VALUES
  ('trial_secretary', 'MYK9-2908 fixture', true),
  ('secretary', 'MYK9-2908 fixture', true),
  ('club_admin', 'MYK9-2908 fixture', true),
  ('steward', 'MYK9-2908 fixture', true),
  ('site_admin', 'MYK9-2908 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name)
VALUES
  ('00000000-0000-0000-0000-000000290001', 'MYK9-2908 Club 1'),
  ('00000000-0000-0000-0000-000000290002', 'MYK9-2908 Club 2');

-- P published (club 1), A and B draft (club 1), C draft (club 2).
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES
  ('00000000-0000-0000-0000-000000290011', 'MYK9-2908 P', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000290001', 'published'),
  ('00000000-0000-0000-0000-000000290012', 'MYK9-2908 A', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000290001', 'draft'),
  ('00000000-0000-0000-0000-000000290013', 'MYK9-2908 B', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000290001', 'draft'),
  ('00000000-0000-0000-0000-000000290014', 'MYK9-2908 C', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000290002', 'draft');

-- 101 to 108 own the assignments (101 is the judge who signs in); 111 to 115 and 117 are the other users.
INSERT INTO public.people (id, first_name, last_name, auth_user_id)
VALUES
  ('00000000-0000-0000-0000-000000290101', 'MYK9-2908', 'Judge', '00000000-0000-0000-0000-000000290206'),
  ('00000000-0000-0000-0000-000000290102', 'MYK9-2908', 'Judge P1', NULL),
  ('00000000-0000-0000-0000-000000290103', 'MYK9-2908', 'Judge P2', NULL),
  ('00000000-0000-0000-0000-000000290104', 'MYK9-2908', 'Judge A2', NULL),
  ('00000000-0000-0000-0000-000000290105', 'MYK9-2908', 'Judge B1', NULL),
  ('00000000-0000-0000-0000-000000290106', 'MYK9-2908', 'Judge B2', NULL),
  ('00000000-0000-0000-0000-000000290107', 'MYK9-2908', 'Judge C1', NULL),
  ('00000000-0000-0000-0000-000000290108', 'MYK9-2908', 'Judge C2', NULL),
  ('00000000-0000-0000-0000-000000290111', 'MYK9-2908', 'Site Admin', '00000000-0000-0000-0000-000000290201'),
  ('00000000-0000-0000-0000-000000290112', 'MYK9-2908', 'Secretary', '00000000-0000-0000-0000-000000290202'),
  ('00000000-0000-0000-0000-000000290113', 'MYK9-2908', 'Club Admin', '00000000-0000-0000-0000-000000290203'),
  ('00000000-0000-0000-0000-000000290114', 'MYK9-2908', 'Club Steward', '00000000-0000-0000-0000-000000290204'),
  ('00000000-0000-0000-0000-000000290115', 'MYK9-2908', 'Pinned Steward', '00000000-0000-0000-0000-000000290205'),
  ('00000000-0000-0000-0000-000000290117', 'MYK9-2908', 'Exhibitor', '00000000-0000-0000-0000-000000290207'),
  ('00000000-0000-0000-0000-000000290118', 'MYK9-2908', 'Expired Club Admin', '00000000-0000-0000-0000-000000290208'),
  ('00000000-0000-0000-0000-000000290119', 'MYK9-2908', 'Inactive Secretary', '00000000-0000-0000-0000-000000290209'),
  ('00000000-0000-0000-0000-000000290120', 'MYK9-2908', 'Pinned Secretary', '00000000-0000-0000-0000-000000290210'),
  ('00000000-0000-0000-0000-000000290121', 'MYK9-2908', 'Pinned Club Admin', '00000000-0000-0000-0000-000000290211');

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

-- User 212: a secretary PINNED to the published show P (show_id set). Only arm 1's role join admits
-- them (the show-id helper requires a club-scoped secretary), so P's waitlist rows are visible to
-- them through that join alone.
INSERT INTO public.people (id, first_name, last_name, auth_user_id)
VALUES ('00000000-0000-0000-0000-000000290122', 'MYK9-2908', 'Pinned Secretary P', '00000000-0000-0000-0000-000000290212');
INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000000290122', r.id, '00000000-0000-0000-0000-000000290001',
       '00000000-0000-0000-0000-000000290011', true, '00000000-0000-0000-0000-000000290212'
FROM public.roles r WHERE r.name = 'secretary';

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

-- Two exhibitors (handle_new_user creates their person and exhibitor profile).
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000000290221', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-2908-e1@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000290222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-2908-e2@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

DO $$
BEGIN
  IF (SELECT count(*) FROM public.exhibitor_profiles
      WHERE auth_user_id IN ('00000000-0000-0000-0000-000000290221', '00000000-0000-0000-0000-000000290222')) <> 2 THEN
    RAISE EXCEPTION 'FIXTURE handle_new_user did not create the exhibitor profiles';
  END IF;
END;
$$;

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
SELECT d.id, d.name, d.name, 'Beagle', 'active', ep.person_id
FROM (VALUES
  ('00000000-0000-0000-0000-000000290501'::uuid, 'MYK9-2908 Dog 1', '00000000-0000-0000-0000-000000290221'::uuid),
  ('00000000-0000-0000-0000-000000290502'::uuid, 'MYK9-2908 Dog 2', '00000000-0000-0000-0000-000000290222'::uuid)
) AS d(id, name, auth_id)
JOIN public.exhibitor_profiles ep ON ep.auth_user_id = d.auth_id;

-- 41..45: exhibitor 1 on P, A, B, C and the deleted class; 46: exhibitor 2 on P.
INSERT INTO public.waitlist_entries (id, class_id, exhibitor_id, dog_id, position, joined_via)
SELECT w.id, w.class_id, ep.id, w.dog_id, w.pos, 'online'
FROM (VALUES
  ('00000000-0000-0000-0000-000000290041'::uuid, '00000000-0000-0000-0000-000000290031'::uuid, '00000000-0000-0000-0000-000000290221'::uuid, '00000000-0000-0000-0000-000000290501'::uuid, 1),
  ('00000000-0000-0000-0000-000000290042'::uuid, '00000000-0000-0000-0000-000000290032'::uuid, '00000000-0000-0000-0000-000000290221'::uuid, '00000000-0000-0000-0000-000000290501'::uuid, 1),
  ('00000000-0000-0000-0000-000000290043'::uuid, '00000000-0000-0000-0000-000000290033'::uuid, '00000000-0000-0000-0000-000000290221'::uuid, '00000000-0000-0000-0000-000000290501'::uuid, 1),
  ('00000000-0000-0000-0000-000000290044'::uuid, '00000000-0000-0000-0000-000000290034'::uuid, '00000000-0000-0000-0000-000000290221'::uuid, '00000000-0000-0000-0000-000000290501'::uuid, 1),
  ('00000000-0000-0000-0000-000000290045'::uuid, '00000000-0000-0000-0000-000000290035'::uuid, '00000000-0000-0000-0000-000000290221'::uuid, '00000000-0000-0000-0000-000000290501'::uuid, 1),
  ('00000000-0000-0000-0000-000000290046'::uuid, '00000000-0000-0000-0000-000000290031'::uuid, '00000000-0000-0000-0000-000000290222'::uuid, '00000000-0000-0000-0000-000000290502'::uuid, 2)
) AS w(id, class_id, auth_id, dog_id, pos)
JOIN public.exhibitor_profiles ep ON ep.auth_user_id = w.auth_id;

-- The old policy, restated for one row. SECURITY INVOKER on purpose: the subqueries read classes,
-- trials and shows through their own RLS exactly as the old policy's subqueries did.
CREATE FUNCTION public.myk9_2908_old_waitlist_visible(p_class_id uuid, p_exhibitor_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT (
    EXISTS (
      SELECT 1
      FROM public.classes c
      JOIN public.trials t ON t.id = c.trial_id
      JOIN public.shows s ON s.id = t.show_id
      JOIN public.user_roles ur
        ON ur.show_id = s.id OR (ur.show_id IS NULL AND ur.club_id = s.club_id)
      JOIN public.roles r ON r.id = ur.role_id
      WHERE c.id = p_class_id
        AND ur.auth_user_id = (SELECT auth.uid())
        AND ur.is_active
        AND (ur.expires_at IS NULL OR ur.expires_at > now())
        AND r.name = ANY (ARRAY['site_admin', 'secretary'])
    )
    OR (
      p_exhibitor_id IN (
        SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = (SELECT auth.uid())
      )
      -- MYK9-3724: not on a deleted show (class 33) or a deleted class (35).
      AND p_class_id NOT IN (
        '00000000-0000-0000-0000-000000290033', '00000000-0000-0000-0000-000000290035'
      )
    )
    OR p_class_id IN (
      SELECT c.id
      FROM public.classes c
      JOIN public.trials t ON t.id = c.trial_id
      WHERE t.show_id IN (SELECT public.entry_enrollment_select_show_ids())
    )
  );
$$;
GRANT EXECUTE ON FUNCTION public.myk9_2908_old_waitlist_visible(uuid, uuid) TO authenticated;

-- The fixture rows, readable by every caller regardless of RLS, so Part 1 can iterate them.
CREATE TABLE public.myk9_2908_rows AS
SELECT id, class_id, exhibitor_id
FROM public.waitlist_entries
WHERE id::text LIKE '00000000-0000-0000-0000-000000290%';
GRANT SELECT ON public.myk9_2908_rows TO authenticated;

-- Part 1: new policy == old policy, per user and per row.
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  -- Waitlist rows: 41 P/E1, 42 A/E1, 43 B (soft-deleted show)/E1, 44 C/E1, 45 deleted class on P/E1, 46 P/E2.
  r41 uuid := '00000000-0000-0000-0000-000000290041';
  r42 uuid := '00000000-0000-0000-0000-000000290042';
  r43 uuid := '00000000-0000-0000-0000-000000290043';
  r44 uuid := '00000000-0000-0000-0000-000000290044';
  r45 uuid := '00000000-0000-0000-0000-000000290045';
  r46 uuid := '00000000-0000-0000-0000-000000290046';
  caller record;
  w record;
  old_v boolean;
  new_v boolean;
  actual uuid[];
  expected uuid[];
  total_visible integer := 0;
BEGIN
  FOR caller IN
    SELECT * FROM (VALUES
      -- site admin: every row on a live class (the site_admin row is club-less, so the helper admits it)
      ('00000000-0000-0000-0000-000000290201', 'site admin', ARRAY[r41, r42, r43, r44, r46]),
      -- club 1 secretary: P and draft A; not the soft-deleted show B, not club 2, not the deleted class
      ('00000000-0000-0000-0000-000000290202', 'club 1 secretary', ARRAY[r41, r42, r46]),
      ('00000000-0000-0000-0000-000000290203', 'club 1 club admin', ARRAY[r41, r42, r46]),
      -- steward, pinned steward, assigned judge, unrelated user: no waitlist arm applies
      ('00000000-0000-0000-0000-000000290204', 'club 1 club-scoped steward', ARRAY[]::uuid[]),
      ('00000000-0000-0000-0000-000000290205', 'steward pinned to draft A', ARRAY[]::uuid[]),
      ('00000000-0000-0000-0000-000000290206', 'judge assigned to draft A', ARRAY[]::uuid[]),
      ('00000000-0000-0000-0000-000000290207', 'unrelated user', ARRAY[]::uuid[]),
      ('00000000-0000-0000-0000-000000290208', 'club admin with an expired role', ARRAY[]::uuid[]),
      ('00000000-0000-0000-0000-000000290209', 'inactive secretary', ARRAY[]::uuid[]),
      -- secretary pinned to draft A: the role join matches, but shows_select hides the draft from them
      ('00000000-0000-0000-0000-000000290210', 'secretary pinned to draft A', ARRAY[]::uuid[]),
      -- club admin pinned to draft A is club-wide through is_show_club_admin
      ('00000000-0000-0000-0000-000000290211', 'club admin pinned to draft A', ARRAY[r41, r42, r46]),
      -- secretary pinned to published P: ONLY the role join admits them, and only P's live-class rows
      ('00000000-0000-0000-0000-000000290212', 'secretary pinned to published P (role join only)', ARRAY[r41, r46]),
      -- exhibitors read their own rows on any live class, and nobody else's; a deleted show (r43) or
      -- class (r45) is left out (MYK9-3724)
      ('00000000-0000-0000-0000-000000290221', 'exhibitor 1', ARRAY[r41, r42, r44]),
      ('00000000-0000-0000-0000-000000290222', 'exhibitor 2', ARRAY[r46])
    ) AS v(auth_id, label, expect)
  LOOP
    PERFORM set_config('request.jwt.claim.sub', caller.auth_id, true);
    PERFORM set_config('request.jwt.claims',
      jsonb_build_object('sub', caller.auth_id, 'role', 'authenticated')::text, true);

    -- Explicit expected ids: both policies could drift together, so pin the answer too.
    SELECT coalesce(array_agg(x.id ORDER BY x.id), '{}') INTO actual
    FROM public.waitlist_entries x
    WHERE x.id::text LIKE '00000000-0000-0000-0000-000000290%';
    SELECT coalesce(array_agg(e ORDER BY e), '{}') INTO expected FROM unnest(caller.expect) AS e;
    IF actual IS DISTINCT FROM expected THEN
      RAISE EXCEPTION 'FAIL % saw %, expected % (missing %, extra %)', caller.label, actual, expected,
        ARRAY(SELECT unnest(expected) EXCEPT SELECT unnest(actual)),
        ARRAY(SELECT unnest(actual) EXCEPT SELECT unnest(expected));
    END IF;

    -- Parity with the old policy, row by row.
    FOR w IN
      SELECT id, class_id, exhibitor_id FROM public.myk9_2908_rows ORDER BY id
    LOOP
      old_v := public.myk9_2908_old_waitlist_visible(w.class_id, w.exhibitor_id);
      new_v := EXISTS (SELECT 1 FROM public.waitlist_entries x WHERE x.id = w.id);
      IF new_v THEN total_visible := total_visible + 1; END IF;

      IF old_v IS DISTINCT FROM new_v THEN
        RAISE EXCEPTION 'FAIL % row %: old policy % but new policy %', caller.label, w.id, old_v, new_v;
      END IF;
    END LOOP;
  END LOOP;

  RAISE NOTICE 'PASS waitlist_entries_select: explicit ids per role and parity with the old policy (% visible pairs)', total_visible;
END;
$$;

-- Part 1b: an ANONYMOUS Auth session whose identity holds the show-pinned secretary row on published P
-- (user 212) reads no roles (roles_select requires is_real_account()), so the old role join was empty
-- for it and the new set must be too. The same identity as a real session sees P's rows (Part 1).
DO $$
DECLARE
  auth_id constant text := '00000000-0000-0000-0000-000000290212';
  w record;
  old_v boolean;
  new_v boolean;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', auth_id, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', auth_id, 'role', 'authenticated', 'is_anonymous', true)::text, true);

  FOR w IN SELECT id, class_id, exhibitor_id FROM public.myk9_2908_rows ORDER BY id LOOP
    old_v := public.myk9_2908_old_waitlist_visible(w.class_id, w.exhibitor_id);
    new_v := EXISTS (SELECT 1 FROM public.waitlist_entries x WHERE x.id = w.id);
    IF new_v THEN
      RAISE EXCEPTION 'FAIL anonymous session saw waitlist row % through the role join', w.id;
    END IF;
    IF old_v IS DISTINCT FROM new_v THEN
      RAISE EXCEPTION 'FAIL anonymous session row %: old policy % but new policy %', w.id, old_v, new_v;
    END IF;
  END LOOP;

  RAISE NOTICE 'PASS an anonymous session with a pinned secretary row sees no waitlist rows';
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

  EXECUTE 'EXPLAIN (ANALYZE, VERBOSE, FORMAT JSON) SELECT count(*) FROM public.waitlist_entries'
    INTO plan_json;

  SELECT count(*) INTO rel_hits
  FROM jsonb_path_query(plan_json::jsonb, 'strict $.**') AS node
  WHERE jsonb_typeof(node) = 'object'
    AND node ->> 'Relation Name' IN ('shows', 'trials', 'classes', 'user_roles', 'roles');
  IF rel_hits > 0 THEN
    RAISE EXCEPTION 'FAIL the plan still expands shows/trials/classes/user_roles/roles policies: %', plan_json;
  END IF;

  SELECT count(*), count(*) FILTER (WHERE (node ->> 'Actual Loops')::numeric <> 1)
  INTO found, looped
  FROM jsonb_path_query(plan_json::jsonb, 'strict $.**') AS node
  WHERE jsonb_typeof(node) = 'object'
    AND (node -> 'Output')::text LIKE '%waitlist_visible_class_ids()%';
  IF found = 0 THEN
    RAISE EXCEPTION 'FAIL no plan node outputs waitlist_visible_class_ids(): %', plan_json;
  END IF;
  IF looped > 0 THEN
    RAISE EXCEPTION 'FAIL waitlist_visible_class_ids() runs more than once per statement: %', plan_json;
  END IF;

  RAISE NOTICE 'PASS waitlist_entries_select reads one uncorrelated set';
END;
$$;

RESET ROLE;

-- Part 3: anon cannot read the table and cannot execute the new function.
DO $$
BEGIN
  IF has_table_privilege('anon', 'public.waitlist_entries', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL anon holds SELECT on waitlist_entries (the TO public policy is only safe without it)';
  END IF;
  IF has_function_privilege('anon', 'public.waitlist_visible_class_ids()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon can execute waitlist_visible_class_ids()';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.waitlist_visible_class_ids()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL authenticated cannot execute waitlist_visible_class_ids()';
  END IF;
  RAISE NOTICE 'PASS anon is kept out of waitlist_entries and the new function';
END;
$$;

ROLLBACK;
