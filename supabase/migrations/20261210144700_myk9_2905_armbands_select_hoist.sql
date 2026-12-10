-- MYK9-2905: stop armbands_select calling a permission function once per row.
--
-- Copied from the LATEST migration that defines it, 20260912154500_scope_public_select_policies_to_published_shows.sql
-- (no later migration drops or alters this policy; checked 2026-12-10). Arms 1 and 2 are verbatim.
-- Arms 3 and 4 took a column of the scanned row:
--   (SELECT public.can_manage_show(armbands.show_id))
--   (SELECT public.is_show_official(armbands.show_id))
-- so the `(SELECT ...)` wrapper could not hoist them, and Postgres called each once for every row
-- arms 1 and 2 did not admit. Measured live 2026-12-10 as a secretary: the replication engine's
-- `select id from armbands where is_available = false` (count) took 112.8 ms for 125 rows
-- (SubPlan can_manage_show ran 95 times at about 1.1 ms), and 329 ms mean over 5,126 calls in
-- pg_stat_statements. The cost grows with the armband count.
--
-- Same fix MYK9-2577 made on judge_assignments_select (20261128235700):
--   can_manage_show(show_id)  -> show_id IN (SELECT public.entry_enrollment_select_show_ids())
--     can_manage_show (20261113222900) is: the show exists AND (is_platform_admin() OR
--     is_show_club_admin(s.id) OR is_trial_secretary(s.club_id)). is_platform_admin() only
--     delegates to is_site_admin() (124_rename_is_platform_admin_to_is_site_admin.sql). The set
--     function is the same three arms over shows (20261128235700), so the sets are equal. It is
--     NOT manageable_show_ids(), which differs (MYK9-2590 warning) and is not used here.
--   is_show_official(show_id) -> show_id IN (SELECT public.official_show_ids())
--     Same mapping MYK9-668 and MYK9-2577 used.
-- shows.club_id is NOT NULL (20261004181900) and armbands.show_id is NOT NULL with a FK, so a
-- NULL show_id cannot occur and rows keep the same answer.
--
-- NO NEW FUNCTIONS, so no new grants. The policy stays TO authenticated, so anon never reaches the
-- helpers (MYK9-469); armbands_anon_select is untouched.
--
-- Behavioral coverage: supabase/tests/myk9_2905_armbands_select_hoist_test.sql (visible id set per
-- role, equality with the old per-row predicates, and the plan shape).
--
-- MIGRATION FILE ONLY. `supabase db push` is still required after merge.

BEGIN;

DROP POLICY IF EXISTS "armbands_select" ON public.armbands;

CREATE POLICY "armbands_select"
  ON public.armbands
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.shows s
      WHERE s.id = armbands.show_id
        AND s.deleted_at IS NULL
        AND s.status = ANY (ARRAY['published', 'upcoming', 'in_progress', 'completed'])
    )
    OR (SELECT public.is_site_admin())
    OR armbands.show_id IN (SELECT public.entry_enrollment_select_show_ids())
    OR armbands.show_id IN (SELECT public.official_show_ids())
  );

COMMENT ON POLICY "armbands_select" ON public.armbands IS
  'MYK9-469: the public predicate, plus show managers, show officials, and site admin. '
  'MYK9-2905: the manager and official arms read the uncorrelated show-id sets '
  '(entry_enrollment_select_show_ids, official_show_ids) so they run once per statement, not '
  'once per row.';

COMMIT;
