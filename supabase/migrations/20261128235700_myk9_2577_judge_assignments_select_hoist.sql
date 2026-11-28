-- MYK9-2577: stop judge_assignments_select calling a permission function once per row.
--
-- Copied from the LATEST migration that defines it, 20260912154500_scope_public_select_policies_to_published_shows.sql
-- (no later migration drops or alters this policy; checked 2026-11-28). The first three arms are
-- verbatim. Arms 4 and 5 took a column of the scanned row:
--   (SELECT public.is_show_office_manager(judge_assignments.show_id))
--   (SELECT public.is_show_official(judge_assignments.show_id))
-- so the `(SELECT ...)` wrapper could not hoist them. Postgres called each once for every row
-- arms 1 to 3 did not admit. Measured live 2026-11-28 as a club secretary: `select count(*)`
-- took 142 ms with is_show_office_manager running 129 times at about 1 ms each.
--
-- Same fix MYK9-126 made on entries_select and MYK9-668 made on enrollments_select
-- (20260924051700): swap the per-row call for a set the planner computes once.
--   is_show_office_manager(show_id) -> show_id IN (SELECT public.entry_enrollment_select_show_ids())
--     Same body: site admin, is_show_club_admin(s.id), is_trial_secretary(s.club_id), over shows
--     (20261113222900 is the latest definition of both).
--   is_show_official(show_id)       -> show_id IN (SELECT public.official_show_ids())
--     Keeps all three arms of is_show_official (site admin, club-scoped secretary/chairman/
--     steward, show-scoped steward), pinned by the MYK9-668 comment.
-- A NULL show_id is admitted by neither the old functions nor IN (...), so those rows keep the
-- same answer.
--
-- entry_enrollment_select_show_ids() BODY CHANGE (same set, same signature). Its latest body
-- (20261113222900) scanned EVERY show and called is_show_club_admin(s.id) for each, so the set
-- cost grew with the whole platform (4.2 ms over 55 shows live) and made a single-draft-show read
-- slower once this policy adopted it. It is rewritten below to be driven by the caller's own
-- user_roles rows, joined to shows, which is the same set:
--   is_site_admin()              -> an active, unexpired site_admin row: every show.
--   is_show_club_admin(s.id)     -> any active club_admin row for s.club_id, show_id ignored
--                                   (club-wide, 20261113222900).
--   is_trial_secretary(s.club_id)-> an active club-scoped (show_id IS NULL) secretary or
--                                   trial_secretary row for s.club_id (20260830210000). Its
--                                   "NULL club means any club" branch is unreachable: shows.club_id
--                                   is NOT NULL since 20261004181900.
-- Callers all get the same set. Live pg_policies on 2026-11-28 lists entries_select,
-- enrollments_select, waitlist_entries_select and secretary_admin_select_result_submissions; this
-- policy is the fifth. No function body calls it.
--
-- NO NEW FUNCTIONS, so no new grants. Both helpers are EXECUTE to authenticated and
-- service_role only (the rewrite restates that below). The policy stays TO authenticated, so anon never reaches them (a TO public
-- policy calling a function anon cannot execute raises 42501 for the whole request, MYK9-469);
-- judge_assignments_anon_select is untouched.
--
-- Behavioral coverage: supabase/tests/myk9_2577_judge_assignments_select_hoist_test.sql
-- (visible id set per role, plus the plan shape).
--
-- MIGRATION FILE ONLY. `supabase db push` is still required after merge.

BEGIN;

CREATE OR REPLACE FUNCTION public.entry_enrollment_select_show_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- Arm 1: a site admin manages every show (is_site_admin()).
  SELECT s.id
  FROM public.shows s
  WHERE EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.auth_user_id = (SELECT auth.uid())
      AND r.name = 'site_admin'
      AND ur.is_active = true
      AND (ur.expires_at IS NULL OR ur.expires_at > now())
  )

  UNION

  -- Arm 2: is_show_club_admin(s.id) (any club_admin row of the show's club) and
  -- is_trial_secretary(s.club_id) (a CLUB-scoped secretary or trial_secretary, show_id IS NULL).
  SELECT s.id
  FROM public.shows s
  JOIN public.user_roles ur ON ur.club_id = s.club_id
  JOIN public.roles r ON r.id = ur.role_id
  WHERE ur.auth_user_id = (SELECT auth.uid())
    AND ur.is_active = true
    AND (ur.expires_at IS NULL OR ur.expires_at > now())
    AND (
      r.name = 'club_admin'
      OR (r.name IN ('secretary', 'trial_secretary') AND ur.show_id IS NULL)
    );
$$;

COMMENT ON FUNCTION public.entry_enrollment_select_show_ids() IS
  'MYK9-2577: the set form of is_site_admin() OR is_show_club_admin(id) OR is_trial_secretary(club_id) over shows, driven by the caller''s own user_roles rows so it does not scan every show. Same set for every caller (entries_select, enrollments_select, waitlist_entries_select, secretary_admin_select_result_submissions, judge_assignments_select).';

REVOKE ALL ON FUNCTION public.entry_enrollment_select_show_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.entry_enrollment_select_show_ids() TO authenticated, service_role;

DROP POLICY IF EXISTS "judge_assignments_select" ON public.judge_assignments;

CREATE POLICY "judge_assignments_select"
  ON public.judge_assignments
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.shows s
      WHERE s.id = judge_assignments.show_id
        AND s.deleted_at IS NULL
        AND s.status = ANY (ARRAY['published', 'upcoming', 'in_progress', 'completed'])
    )
    OR (SELECT public.is_site_admin())
    OR person_id = (SELECT public.get_my_person_id())
    OR judge_assignments.show_id IN (SELECT public.entry_enrollment_select_show_ids())
    OR judge_assignments.show_id IN (SELECT public.official_show_ids())
  );

COMMENT ON POLICY "judge_assignments_select" ON public.judge_assignments IS
  'MYK9-469: the public predicate, plus the assigned judge, show office managers, show '
  'officials, and site admin. MYK9-2577: the manager and official arms read the uncorrelated '
  'show-id sets (entry_enrollment_select_show_ids, official_show_ids) so they run once per '
  'statement, not once per row.';

COMMIT;
