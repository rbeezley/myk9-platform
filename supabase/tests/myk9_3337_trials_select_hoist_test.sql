-- MYK9-3337 behavioral contract: trials_select and messages_select admit exactly what they admitted
-- before. trials_select now reads one uncorrelated set, public.trials_visible_show_ids();
-- show_messages' policies only wrap is_platform_admin() in a scalar subquery.
--
-- Part 1: the OLD trials_select is restated as a SECURITY INVOKER function (so, like the old policy
-- subquery, it reads shows through shows_select), and for every fixture user (site admin, secretary,
-- club admin, steward, judge, exhibitor, expired/inactive/pinned roles, a passcode judge, a stranger)
-- and every fixture trial the new policy must agree with it, both directions.
-- Part 2: the same parity for show_messages' SELECT policy.
-- Part 3: plan shape: SELECT on trials reads no shows relation and runs the set once.
-- Part 4: anon still sees published trials only and cannot execute the new function.
-- All fixtures roll back.

BEGIN;

INSERT INTO public.roles (name, description, is_system)
VALUES
  ('trial_secretary', 'MYK9-3337 fixture', true),
  ('secretary', 'MYK9-3337 fixture', true),
  ('club_admin', 'MYK9-3337 fixture', true),
  ('steward', 'MYK9-3337 fixture', true),
  ('site_admin', 'MYK9-3337 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name)
VALUES
  ('00000000-0000-0000-0000-000000337001', 'MYK9-3337 Club 1'),
  ('00000000-0000-0000-0000-000000337002', 'MYK9-3337 Club 2');

-- P published (club 1), A and B draft (club 1), C draft (club 2).
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES
  ('00000000-0000-0000-0000-000000337011', 'MYK9-3337 P', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000337001', 'published'),
  ('00000000-0000-0000-0000-000000337012', 'MYK9-3337 A', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000337001', 'draft'),
  ('00000000-0000-0000-0000-000000337013', 'MYK9-3337 B', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000337001', 'draft'),
  ('00000000-0000-0000-0000-000000337014', 'MYK9-3337 C', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000337002', 'draft');

-- 101 to 108 own the assignments (101 is the judge who signs in); 111 to 115 and 117 are the other users.
INSERT INTO public.people (id, first_name, last_name, auth_user_id)
VALUES
  ('00000000-0000-0000-0000-000000337101', 'MYK9-3337', 'Judge', '00000000-0000-0000-0000-000000337206'),
  ('00000000-0000-0000-0000-000000337102', 'MYK9-3337', 'Judge P1', NULL),
  ('00000000-0000-0000-0000-000000337103', 'MYK9-3337', 'Judge P2', NULL),
  ('00000000-0000-0000-0000-000000337104', 'MYK9-3337', 'Judge A2', NULL),
  ('00000000-0000-0000-0000-000000337105', 'MYK9-3337', 'Judge B1', NULL),
  ('00000000-0000-0000-0000-000000337106', 'MYK9-3337', 'Judge B2', NULL),
  ('00000000-0000-0000-0000-000000337107', 'MYK9-3337', 'Judge C1', NULL),
  ('00000000-0000-0000-0000-000000337108', 'MYK9-3337', 'Judge C2', NULL),
  ('00000000-0000-0000-0000-000000337111', 'MYK9-3337', 'Site Admin', '00000000-0000-0000-0000-000000337201'),
  ('00000000-0000-0000-0000-000000337112', 'MYK9-3337', 'Secretary', '00000000-0000-0000-0000-000000337202'),
  ('00000000-0000-0000-0000-000000337113', 'MYK9-3337', 'Club Admin', '00000000-0000-0000-0000-000000337203'),
  ('00000000-0000-0000-0000-000000337114', 'MYK9-3337', 'Club Steward', '00000000-0000-0000-0000-000000337204'),
  ('00000000-0000-0000-0000-000000337115', 'MYK9-3337', 'Pinned Steward', '00000000-0000-0000-0000-000000337205'),
  ('00000000-0000-0000-0000-000000337117', 'MYK9-3337', 'Exhibitor', '00000000-0000-0000-0000-000000337207'),
  ('00000000-0000-0000-0000-000000337118', 'MYK9-3337', 'Expired Club Admin', '00000000-0000-0000-0000-000000337208'),
  ('00000000-0000-0000-0000-000000337119', 'MYK9-3337', 'Inactive Secretary', '00000000-0000-0000-0000-000000337209'),
  ('00000000-0000-0000-0000-000000337120', 'MYK9-3337', 'Pinned Secretary', '00000000-0000-0000-0000-000000337210'),
  ('00000000-0000-0000-0000-000000337121', 'MYK9-3337', 'Pinned Club Admin', '00000000-0000-0000-0000-000000337211');

INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, auth_user_id)
SELECT f.person_id, r.id, f.club_id, f.show_id, true, f.auth_id
FROM (
  VALUES
    ('00000000-0000-0000-0000-000000337111'::uuid, '00000000-0000-0000-0000-000000337201'::uuid, NULL::uuid, NULL::uuid, 'site_admin'),
    ('00000000-0000-0000-0000-000000337112'::uuid, '00000000-0000-0000-0000-000000337202'::uuid, '00000000-0000-0000-0000-000000337001'::uuid, NULL::uuid, 'secretary'),
    ('00000000-0000-0000-0000-000000337113'::uuid, '00000000-0000-0000-0000-000000337203'::uuid, '00000000-0000-0000-0000-000000337001'::uuid, NULL::uuid, 'club_admin'),
    ('00000000-0000-0000-0000-000000337114'::uuid, '00000000-0000-0000-0000-000000337204'::uuid, '00000000-0000-0000-0000-000000337001'::uuid, NULL::uuid, 'steward'),
    ('00000000-0000-0000-0000-000000337115'::uuid, '00000000-0000-0000-0000-000000337205'::uuid, '00000000-0000-0000-0000-000000337001'::uuid, '00000000-0000-0000-0000-000000337012'::uuid, 'steward')
) AS f(person_id, auth_id, club_id, show_id, role_name)
JOIN public.roles r ON r.name = f.role_name;

-- Edge-case appointments (each is also in Part 1 and Part 4):
--   208 club_admin, EXPIRED yesterday: both helpers require expires_at null or future.
--   209 secretary, club 1, INACTIVE: is_active = false.
--   210 secretary pinned to draft A (show_id set): is_trial_secretary needs show_id IS NULL, and
--       official_show_ids arm 2 needs show_id IS NULL (arm 3 is stewards only).
--   211 club_admin pinned to draft A: is_show_club_admin ignores show_id, so it is club-wide.
INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, expires_at, auth_user_id)
SELECT f.person_id, r.id, '00000000-0000-0000-0000-000000337001', f.show_id, f.active, f.expires, f.auth_id
FROM (
  VALUES
    ('00000000-0000-0000-0000-000000337118'::uuid, '00000000-0000-0000-0000-000000337208'::uuid, NULL::uuid, true, now() - interval '1 day', 'club_admin'),
    ('00000000-0000-0000-0000-000000337119'::uuid, '00000000-0000-0000-0000-000000337209'::uuid, NULL::uuid, false, NULL::timestamptz, 'secretary'),
    ('00000000-0000-0000-0000-000000337120'::uuid, '00000000-0000-0000-0000-000000337210'::uuid, '00000000-0000-0000-0000-000000337012'::uuid, true, NULL::timestamptz, 'secretary'),
    ('00000000-0000-0000-0000-000000337121'::uuid, '00000000-0000-0000-0000-000000337211'::uuid, '00000000-0000-0000-0000-000000337012'::uuid, true, NULL::timestamptz, 'club_admin')
) AS f(person_id, auth_id, show_id, active, expires, role_name)
JOIN public.roles r ON r.name = f.role_name;

-- Draft B is soft-deleted; the signed-in judge (101) is confirmed on draft A.
UPDATE public.shows SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-000000337013';
INSERT INTO public.judge_assignments (id, person_id, show_id, status)
VALUES ('00000000-0000-0000-0000-000000337411', '00000000-0000-0000-0000-000000337101', '00000000-0000-0000-0000-000000337012', 'confirmed');

INSERT INTO public.trials (id, show_id, name, date, timezone)
VALUES
  ('00000000-0000-0000-0000-000000337021', '00000000-0000-0000-0000-000000337011', 'T P', current_date + 10, 'UTC'),
  ('00000000-0000-0000-0000-000000337022', '00000000-0000-0000-0000-000000337012', 'T A', current_date + 10, 'UTC'),
  ('00000000-0000-0000-0000-000000337023', '00000000-0000-0000-0000-000000337013', 'T B', current_date + 10, 'UTC'),
  ('00000000-0000-0000-0000-000000337024', '00000000-0000-0000-0000-000000337014', 'T C', current_date + 10, 'UTC');

-- Threads: a participant's own on published P and on draft C (club 2), one message each. A fresh
-- auth user, because handle_new_user gives every new auth.users row its own person.
INSERT INTO auth.users (id, email)
VALUES ('00000000-0000-0000-0000-000000337230', 'myk9-3337-participant@example.test')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.show_message_threads (id, show_id, participant_id)
VALUES
  ('00000000-0000-0000-0000-000000337501', '00000000-0000-0000-0000-000000337011', '00000000-0000-0000-0000-000000337230'),
  ('00000000-0000-0000-0000-000000337502', '00000000-0000-0000-0000-000000337014', '00000000-0000-0000-0000-000000337230');
INSERT INTO public.show_messages (id, show_id, thread_id, sender_id, body)
VALUES
  ('00000000-0000-0000-0000-000000337601', '00000000-0000-0000-0000-000000337011', '00000000-0000-0000-0000-000000337501', '00000000-0000-0000-0000-000000337230', 'one'),
  ('00000000-0000-0000-0000-000000337602', '00000000-0000-0000-0000-000000337014', '00000000-0000-0000-0000-000000337502', '00000000-0000-0000-0000-000000337230', 'two');

-- The old trials_select, restated for one row. SECURITY INVOKER on purpose: the subquery reads shows
-- through its own RLS exactly as the old policy's subquery did.
CREATE FUNCTION public.myk9_3337_old_trial_visible(p_show_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT p_show_id IN (
    SELECT s.id
    FROM public.shows s
    WHERE (s.status = ANY (ARRAY['published', 'upcoming', 'in_progress', 'completed']) AND s.deleted_at IS NULL)
      OR (SELECT public.is_club_admin(s.club_id))
      OR (SELECT public.is_trial_secretary(s.club_id))
      OR (SELECT public.is_platform_admin())
      OR s.id IN (SELECT private.get_my_judge_assigned_show_ids())
      OR (s.deleted_at IS NULL AND s.id::text = (SELECT private.get_current_ringside_staff_show_id()))
  );
$$;

-- The old messages_select, restated for one thread.
CREATE FUNCTION public.myk9_3337_old_message_visible(p_thread_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.show_message_threads t
    WHERE t.id = p_thread_id
      AND (
        t.participant_id = (SELECT auth.uid())
        OR public.is_platform_admin()
        OR EXISTS (
          SELECT 1 FROM public.shows s
          WHERE s.id = t.show_id
            AND (public.is_trial_secretary(s.club_id) OR public.is_club_admin(s.club_id))
        )
      )
  );
$$;
GRANT EXECUTE ON FUNCTION public.myk9_3337_old_trial_visible(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.myk9_3337_old_message_visible(uuid) TO authenticated;
-- A policy's expression is name-resolved when the policy is created, so it never needed the caller to
-- reach schema private; the restated functions are resolved as the caller. Rolled back with the rest.
GRANT USAGE ON SCHEMA private TO authenticated;

-- A current judge passcode for draft A.
INSERT INTO public.show_passcodes (show_id, role, passcode_hash, created_at, person_id)
VALUES ('00000000-0000-0000-0000-000000337012', 'judge', 'myk9-3337-judge', '2026-09-29T00:00:00Z', '00000000-0000-0000-0000-000000337101');

-- Fixture rows readable by every caller regardless of RLS, so the parts can iterate them.
CREATE TABLE public.myk9_3337_trials AS
SELECT id, show_id FROM public.trials WHERE id::text LIKE '00000000-0000-0000-0000-000000337%';
CREATE TABLE public.myk9_3337_messages AS
SELECT id, thread_id FROM public.show_messages WHERE id::text LIKE '00000000-0000-0000-0000-000000337%';
GRANT SELECT ON public.myk9_3337_trials, public.myk9_3337_messages TO authenticated;

SET LOCAL ROLE authenticated;

-- Parts 1 and 2: new policy == old policy, per identity and per row.
DO $$
DECLARE
  identity record;
  w record;
  old_v boolean;
  new_v boolean;
  trial_hits integer := 0;
  message_hits integer := 0;
BEGIN
  FOR identity IN
    SELECT '00000000-0000-0000-0000-000000337' || n AS sub, '{}'::jsonb AS app_metadata
    FROM unnest(ARRAY['201','202','203','204','205','206','207','208','209','210','211','221','230']) AS n
    UNION ALL
    SELECT '00000000-0000-0000-0000-000000337222', jsonb_build_object(
      'kind', 'ringside_passcode',
      'show_id', '00000000-0000-0000-0000-000000337012',
      'ringside_role', 'judge',
      'ringside_person_id', '00000000-0000-0000-0000-000000337101',
      'passcode_generation', '2026-09-29T00:00:00Z')
  LOOP
    PERFORM set_config('request.jwt.claim.sub', identity.sub, true);
    PERFORM set_config('request.jwt.claims', jsonb_build_object(
      'sub', identity.sub, 'role', 'authenticated', 'app_metadata', identity.app_metadata)::text, true);

    FOR w IN SELECT id, show_id FROM public.myk9_3337_trials ORDER BY id LOOP
      old_v := public.myk9_3337_old_trial_visible(w.show_id);
      new_v := EXISTS (SELECT 1 FROM public.trials x WHERE x.id = w.id);
      IF new_v THEN trial_hits := trial_hits + 1; END IF;
      IF old_v IS DISTINCT FROM new_v THEN
        RAISE EXCEPTION 'FAIL user % trial %: old policy % but new policy %', identity.sub, w.id, old_v, new_v;
      END IF;
    END LOOP;

    FOR w IN SELECT id, thread_id FROM public.myk9_3337_messages ORDER BY id LOOP
      old_v := public.myk9_3337_old_message_visible(w.thread_id);
      new_v := EXISTS (SELECT 1 FROM public.show_messages x WHERE x.id = w.id);
      IF new_v THEN message_hits := message_hits + 1; END IF;
      IF old_v IS DISTINCT FROM new_v THEN
        RAISE EXCEPTION 'FAIL user % message %: old policy % but new policy %', identity.sub, w.id, old_v, new_v;
      END IF;
    END LOOP;

    -- Draft A must be visible to the passcode judge, or the ringside arm was never exercised.
    IF identity.app_metadata ->> 'kind' = 'ringside_passcode'
       AND NOT EXISTS (SELECT 1 FROM public.trials WHERE id = '00000000-0000-0000-0000-000000337022') THEN
      RAISE EXCEPTION 'FAIL the passcode judge cannot see the draft trial';
    END IF;
  END LOOP;

  IF trial_hits < 10 OR message_hits < 4 THEN
    RAISE EXCEPTION 'FAIL fixture is vacuous: % trial and % message pairs visible', trial_hits, message_hits;
  END IF;
  RAISE NOTICE 'PASS trials_select and messages_select match the old policies (% trial, % message pairs)', trial_hits, message_hits;
END;
$$;

-- Part 3: plan shape as the club 1 secretary.
DO $$
DECLARE
  auth_id constant text := '00000000-0000-0000-0000-000000337202';
  plan_json json;
  rel_hits integer;
  found integer;
  looped integer;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', auth_id, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', auth_id, 'role', 'authenticated')::text, true);

  EXECUTE 'EXPLAIN (ANALYZE, VERBOSE, FORMAT JSON) SELECT count(*) FROM public.trials'
    INTO plan_json;

  SELECT count(*) INTO rel_hits
  FROM jsonb_path_query(plan_json::jsonb, 'strict $.**') AS node
  WHERE jsonb_typeof(node) = 'object' AND node ->> 'Relation Name' = 'shows';
  IF rel_hits > 0 THEN
    RAISE EXCEPTION 'FAIL the plan still expands the shows policy: %', plan_json;
  END IF;

  SELECT count(*), count(*) FILTER (WHERE (node ->> 'Actual Loops')::numeric <> 1)
  INTO found, looped
  FROM jsonb_path_query(plan_json::jsonb, 'strict $.**') AS node
  WHERE jsonb_typeof(node) = 'object'
    AND node ->> 'Node Type' = 'ProjectSet'
    AND (node -> 'Output')::text LIKE '%trials_visible_show_ids()%';
  IF found <> 1 OR looped > 0 THEN
    RAISE EXCEPTION 'FAIL trials_visible_show_ids() must run exactly once per statement: %', plan_json;
  END IF;
  RAISE NOTICE 'PASS trials_select reads one uncorrelated set';
END;
$$;

RESET ROLE;

-- Part 4: anon keeps published trials only and cannot execute the new function.
SET LOCAL ROLE anon;
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  IF (SELECT array_agg(id ORDER BY id) FROM public.trials
      WHERE id::text LIKE '00000000-0000-0000-0000-000000337%')
     IS DISTINCT FROM ARRAY['00000000-0000-0000-0000-000000337021'::uuid] THEN
    RAISE EXCEPTION 'FAIL anon must see exactly the published trial';
  END IF;
  RAISE NOTICE 'PASS anon sees the published trial only';
END;
$$;
RESET ROLE;

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.trials_visible_show_ids()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon can execute trials_visible_show_ids()';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.trials_visible_show_ids()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL authenticated cannot execute trials_visible_show_ids()';
  END IF;
  RAISE NOTICE 'PASS anon cannot execute the new function';
END;
$$;

ROLLBACK;
