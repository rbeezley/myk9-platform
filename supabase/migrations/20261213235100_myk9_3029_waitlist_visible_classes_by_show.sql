-- MYK9-3029: cut the secretary's waitlist read from ~21 ms to ~8 ms by deciding visibility per SHOW, not per class.
--
-- Copied from the LATEST migration that defines it, 20261210153900 (MYK9-2908); live definition
-- checked 2026-12-13. Its two arms restated the shows, trials and classes SELECT policies in the WHERE
-- clause of a classes JOIN trials JOIN shows scan, so the permission helpers (is_club_admin,
-- is_show_secretary, is_trial_secretary ...) ran once per CLASS row, not once per show. Production
-- idle, authenticated as a club secretary (471 classes, 81 shows): the function alone cost 20.7 ms,
-- and `SELECT count(*) FROM waitlist_entries` 21.5 ms.
--
-- Both arms apply the SAME two show-level rules (shows_select, then trials_select / classes_select's
-- show rule); they differ only in which shows they start from. So the set is:
--   candidate shows = shows reached by an active site_admin/secretary role (arm 1's join, unchanged,
--                     including is_real_account()) UNION entry_enrollment_select_show_ids() (arm 3)
--   visible shows   = candidate shows passing both show rules, evaluated once per show
--   result          = non-deleted classes of visible shows
-- The two show rules are copied verbatim from 2908; only the evaluation order changed. Each helper
-- call now sits in a CTE over shows, never over classes.
--
-- Verified on production data, rolled back: the old and new functions returned identical class sets
-- for all 42 users holding any role (0 mismatches; the largest set was 133 classes); a club
-- secretary's `SELECT count(*) FROM waitlist_entries` went from 21.5 ms to about 8 ms.
--
-- No table, no grants change: CREATE OR REPLACE keeps the existing EXECUTE grants (authenticated,
-- service_role; anon revoked), re-stated below. The policy is untouched.
--
-- Behavioral coverage: supabase/tests/myk9_2908_waitlist_select_hoist_test.sql already compares the
-- function to the old policy per user and per row, and asserts it runs once per statement.
--
-- MIGRATION FILE ONLY. `supabase db push` is still required after merge.

BEGIN;

CREATE OR REPLACE FUNCTION public.waitlist_visible_class_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH candidate_ids AS MATERIALIZED (
    -- Arm 1: shows reached by an active site_admin/secretary role (show-pinned, or club-scoped).
    SELECT s1.id
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    JOIN public.shows s1
      ON ur.show_id = s1.id OR (ur.show_id IS NULL AND ur.club_id = s1.club_id)
    WHERE ur.auth_user_id = (SELECT auth.uid())
      AND ur.is_active
      AND (ur.expires_at IS NULL OR ur.expires_at > now())
      AND r.name = ANY (ARRAY['site_admin', 'secretary'])
      -- roles_select (20260731180000): an anonymous Auth session reads no roles
      AND (SELECT public.is_real_account())
    UNION
    -- Arm 3: a show manager (entry_enrollment_select_show_ids).
    SELECT e FROM public.entry_enrollment_select_show_ids() e
  ),
  visible_shows AS MATERIALIZED (
    SELECT s.id
    FROM public.shows s
    WHERE s.id IN (SELECT id FROM candidate_ids)
      -- shows_select
      AND (
        (SELECT public.is_site_admin())
        OR (
          s.deleted_at IS NULL
          AND (
            s.status = ANY (ARRAY['published', 'upcoming', 'in_progress', 'completed'])
            OR public.is_club_admin(s.club_id)
            OR public.is_show_secretary(s.id)
            OR s.id IN (SELECT private.get_my_judge_assigned_show_ids())
            OR s.id::text = (SELECT private.get_current_ringside_staff_show_id())
          )
        )
      )
      -- trials_select and the show rule inside classes_select
      AND (
        (s.status = ANY (ARRAY['published', 'upcoming', 'in_progress', 'completed']) AND s.deleted_at IS NULL)
        OR public.is_club_admin(s.club_id)
        OR public.is_trial_secretary(s.club_id)
        OR (SELECT public.is_platform_admin())
        OR s.id IN (SELECT private.get_my_judge_assigned_show_ids())
        OR (s.deleted_at IS NULL AND s.id::text = (SELECT private.get_current_ringside_staff_show_id()))
      )
  )
  -- classes_select also requires classes.deleted_at IS NULL
  SELECT c.id
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  WHERE c.deleted_at IS NULL
    AND t.show_id IN (SELECT id FROM visible_shows);
$$;

COMMENT ON FUNCTION public.waitlist_visible_class_ids() IS
  'MYK9-2908/3029: the class ids waitlist_entries_select admits for site admins, secretaries and show managers, with the shows/trials/classes SELECT policies restated so visibility is unchanged. Permission helpers run once per candidate show (not per class). Uncorrelated, so it runs once per statement.';

REVOKE ALL ON FUNCTION public.waitlist_visible_class_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.waitlist_visible_class_ids() TO authenticated, service_role;

COMMIT;
