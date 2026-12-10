-- MYK9-2916: stop classes_select expanding nested row-level security.
--
-- Copied from live pg_policies 2026-12-10 (the latest definition; checked against production).
-- classes_select (TO authenticated) is
--   deleted_at IS NULL AND trial_id IN (SELECT t.id FROM trials t JOIN shows s ON s.id = t.show_id
--                                       WHERE R(s))
-- with R(s) = (visible status AND not deleted) OR is_club_admin(club_id) OR is_trial_secretary(club_id)
--             OR is_platform_admin() OR judge-assigned OR (not deleted AND current ringside show).
-- The subquery reads trials and shows AS THE CALLER, so trials_select and shows_select expand inside
-- it, and each of those reads shows again. Production: 133 ms mean over ~5,000 calls for the id count
-- and 139 ms for the full pull (MYK9-2916), the same shape fixed for waitlist_entries in MYK9-2908.
--
-- Fix, the MYK9-2577 pattern: ONE SECURITY DEFINER set function returns the trial ids the old subquery
-- admitted, and the policy reads `trial_id IN (SELECT ...)`. The function reads the base tables without
-- RLS, so to keep VISIBILITY EXACTLY THE SAME it restates the policies the old subquery passed
-- through, from live pg_policies:
--   trials_select  show_id IN (shows s WHERE R(s))                       (same R as above)
--   shows_select   site admin OR (not deleted AND (visible status OR is_club_admin(club_id)
--                  OR is_show_secretary(id) OR judge-assigned OR current ringside show))
-- Both apply: the old subquery read trials (trials_select) and shows (shows_select) as the caller,
-- and trials_select reads shows (shows_select) again.
--
-- NO TABLE, so no table grants. The function is EXECUTE to authenticated and service_role only. The
-- policy stays TO authenticated as before; classes_anon_select is untouched.
--
-- Behavioral coverage: supabase/tests/myk9_2916_classes_select_hoist_test.sql (the old policy restated
-- as an invoker function, compared per user and class; plus the plan shape).
--
-- MIGRATION FILE ONLY. `supabase db push` is still required after merge.

BEGIN;

CREATE OR REPLACE FUNCTION public.classes_visible_trial_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT t.id
  FROM public.trials t
  JOIN public.shows s ON s.id = t.show_id
  WHERE
    -- shows_select
    (
      (SELECT public.is_site_admin())
      OR (
        s.deleted_at IS NULL
        AND (
          s.status = ANY (ARRAY['published', 'upcoming', 'in_progress', 'completed'])
          OR (SELECT public.is_club_admin(s.club_id))
          OR (SELECT public.is_show_secretary(s.id))
          OR s.id IN (SELECT private.get_my_judge_assigned_show_ids())
          OR s.id::text = (SELECT private.get_current_ringside_staff_show_id())
        )
      )
    )
    -- trials_select, and the show rule inside classes_select
    AND (
      (s.status = ANY (ARRAY['published', 'upcoming', 'in_progress', 'completed']) AND s.deleted_at IS NULL)
      OR (SELECT public.is_club_admin(s.club_id))
      OR (SELECT public.is_trial_secretary(s.club_id))
      OR (SELECT public.is_platform_admin())
      OR s.id IN (SELECT private.get_my_judge_assigned_show_ids())
      OR (s.deleted_at IS NULL AND s.id::text = (SELECT private.get_current_ringside_staff_show_id()))
    );
$$;

COMMENT ON FUNCTION public.classes_visible_trial_ids() IS
  'MYK9-2916: the trial ids classes_select admits, with the trials and shows SELECT policies the old subquery passed through restated so visibility is unchanged. Uncorrelated, so it runs once per statement.';

REVOKE ALL ON FUNCTION public.classes_visible_trial_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.classes_visible_trial_ids() TO authenticated, service_role;

DROP POLICY IF EXISTS "classes_select" ON public.classes;

CREATE POLICY "classes_select"
  ON public.classes
  FOR SELECT
  TO authenticated
  USING (
    deleted_at IS NULL
    AND trial_id IN (SELECT public.classes_visible_trial_ids())
  );

COMMENT ON POLICY "classes_select" ON public.classes IS
  'Authenticated users read non-deleted classes of trials on shows they can see. '
  'MYK9-2916: reads one uncorrelated set (classes_visible_trial_ids) instead of expanding the trials and shows policies several times per statement.';

COMMIT;
