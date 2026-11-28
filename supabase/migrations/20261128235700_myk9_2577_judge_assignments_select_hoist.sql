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
-- NO NEW FUNCTIONS, so no new grants. Both helpers are already EXECUTE to authenticated and
-- service_role only. The policy stays TO authenticated, so anon never reaches them (a TO public
-- policy calling a function anon cannot execute raises 42501 for the whole request, MYK9-469);
-- judge_assignments_anon_select is untouched.
--
-- Behavioral coverage: supabase/tests/myk9_2577_judge_assignments_select_hoist_test.sql
-- (visible id set per role, plus the plan shape).
--
-- MIGRATION FILE ONLY. `supabase db push` is still required after merge.

BEGIN;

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
