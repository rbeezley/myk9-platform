-- MYK9-3337: stop trials_select expanding shows_select inside its own subquery.
--
-- trials_select (latest definition 20261004181900, checked against live pg_policies 2026-12-21) is
--   show_id IN (SELECT s.id FROM shows s WHERE R(s))
-- with R(s) = (visible status AND not deleted) OR is_club_admin(club_id) OR is_trial_secretary(club_id)
--             OR is_platform_admin() OR judge-assigned OR (not deleted AND current ringside show).
-- The subquery reads shows AS THE CALLER, so shows_select applies on top of R:
--   site admin OR (not deleted AND (visible status OR is_club_admin(club_id) OR is_show_secretary(id)
--   OR judge-assigned OR current ringside show))
--
-- MYK9-2916 pattern: one SECURITY DEFINER set function returns the show ids that pass BOTH, and the
-- policy reads `show_id IN (SELECT ...)`. classes_visible_trial_ids() restated the same two rules per
-- trial; it now reads the same set, so the rule lives in one place and is evaluated per show.
--
-- show_messages: the three policies called is_platform_admin() bare (once per row). Wrapped in a
-- scalar subquery so it runs once per statement; every other term is unchanged.
--
-- NO TABLE, so no table grants. The function is EXECUTE to authenticated and service_role only.
-- trials_anon_select and classes_anon_select are untouched.
--
-- Behavioral coverage: supabase/tests/myk9_3337_trials_select_hoist_test.sql.
--
-- MIGRATION FILE ONLY. `supabase db push` is still required after merge.

BEGIN;

CREATE OR REPLACE FUNCTION public.trials_visible_show_ids()
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN QUERY
  SELECT s.id
  FROM public.shows s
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
    -- trials_select's own show rule
    AND (
      (s.status = ANY (ARRAY['published', 'upcoming', 'in_progress', 'completed']) AND s.deleted_at IS NULL)
      OR (SELECT public.is_club_admin(s.club_id))
      OR (SELECT public.is_trial_secretary(s.club_id))
      OR (SELECT public.is_platform_admin())
      OR s.id IN (SELECT private.get_my_judge_assigned_show_ids())
      OR (s.deleted_at IS NULL AND s.id::text = (SELECT private.get_current_ringside_staff_show_id()))
    );
END;
$$;

COMMENT ON FUNCTION public.trials_visible_show_ids() IS
  'MYK9-3337: the show ids whose trials (and classes) the caller may read, with the shows SELECT policy restated. Uncorrelated, so a policy reading it runs it once per statement.';

REVOKE ALL ON FUNCTION public.trials_visible_show_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trials_visible_show_ids() TO authenticated, service_role;

ALTER POLICY trials_select ON public.trials
  USING (show_id IN (SELECT public.trials_visible_show_ids()));

CREATE OR REPLACE FUNCTION public.classes_visible_trial_ids()
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN QUERY
  SELECT t.id
  FROM public.trials t
  WHERE t.show_id IN (SELECT public.trials_visible_show_ids());
END;
$$;

-- Same grants as before (20261210161300), restated for the re-created function.
REVOKE ALL ON FUNCTION public.classes_visible_trial_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.classes_visible_trial_ids() TO authenticated, service_role;

ALTER POLICY messages_insert ON public.show_messages
  WITH CHECK (
    sender_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.show_message_threads t
      WHERE t.id = show_messages.thread_id
        AND (
          t.participant_id = (SELECT auth.uid())
          OR (SELECT public.is_platform_admin())
          OR EXISTS (
            SELECT 1 FROM public.shows s
            WHERE s.id = t.show_id
              AND (public.is_trial_secretary(s.club_id) OR public.is_club_admin(s.club_id))
          )
        )
    )
  );

ALTER POLICY messages_select ON public.show_messages
  USING (
    EXISTS (
      SELECT 1
      FROM public.show_message_threads t
      WHERE t.id = show_messages.thread_id
        AND (
          t.participant_id = (SELECT auth.uid())
          OR (SELECT public.is_platform_admin())
          OR EXISTS (
            SELECT 1 FROM public.shows s
            WHERE s.id = t.show_id
              AND (public.is_trial_secretary(s.club_id) OR public.is_club_admin(s.club_id))
          )
        )
    )
  );

ALTER POLICY messages_update_read ON public.show_messages
  USING (
    EXISTS (
      SELECT 1
      FROM public.show_message_threads t
      WHERE t.id = show_messages.thread_id
        AND (
          t.participant_id = (SELECT auth.uid())
          OR (SELECT public.is_platform_admin())
          OR EXISTS (
            SELECT 1 FROM public.shows s
            WHERE s.id = t.show_id
              AND (public.is_trial_secretary(s.club_id) OR public.is_club_admin(s.club_id))
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.show_message_threads t
      WHERE t.id = show_messages.thread_id
        AND (
          t.participant_id = (SELECT auth.uid())
          OR (SELECT public.is_platform_admin())
          OR EXISTS (
            SELECT 1 FROM public.shows s
            WHERE s.id = t.show_id
              AND (public.is_trial_secretary(s.club_id) OR public.is_club_admin(s.club_id))
          )
        )
    )
  );

COMMIT;
