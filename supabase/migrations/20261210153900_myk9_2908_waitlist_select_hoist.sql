-- MYK9-2908: stop waitlist_entries_select expanding nested row-level security four deep.
--
-- Copied from the LATEST migration that defines it, 20260924051700 (MYK9-660); checked against live
-- pg_policies 2026-12-10. The policy has three arms:
--   1. EXISTS (classes c JOIN trials t JOIN shows s JOIN user_roles ur JOIN roles r ...) for an
--      active site_admin/secretary role on the class's show (show-pinned, or club-scoped)
--   2. exhibitor_id IN (the caller's own exhibitor_profiles)            -- unchanged below
--   3. class_id IN (classes c JOIN trials t WHERE t.show_id IN entry_enrollment_select_show_ids())
-- Arms 1 and 3 read classes, trials and shows AS THE CALLER, so each read applies that table's own
-- SELECT policy, and those policies read trials and shows again. EXPLAIN as a secretary showed the
-- shows policy expanded about six times, planning 11.4 ms with 1,617 buffers for a five-row table,
-- and 150 ms mean in pg_stat_statements (MYK9-2908).
--
-- Fix, the MYK9-2577 pattern: ONE SECURITY DEFINER set function returns the class ids arms 1 and 3
-- admit, and the policy reads `class_id IN (SELECT ...)`. The function reads the base tables without
-- RLS, so to keep VISIBILITY EXACTLY THE SAME it restates the three policies the old arms passed
-- through, from live pg_policies 2026-12-10:
--   shows_select    site admin OR (not deleted AND (visible status OR is_club_admin(club_id)
--                   OR is_show_secretary(id) OR judge-assigned OR current ringside show))
--   trials_select   and classes_select: the SAME show rule, R(s) = (visible status AND not deleted)
--                   OR is_club_admin(club_id) OR is_trial_secretary(club_id) OR is_platform_admin()
--                   OR judge-assigned OR (not deleted AND current ringside show)
--   classes_select  additionally requires classes.deleted_at IS NULL
-- Arm 1 also read user_roles (user_roles_select: own rows or site admin, already implied by the
-- auth_user_id filter) and roles (roles_select: is_real_account(), restated below so an anonymous
-- Auth session holding a show-pinned secretary row still sees nothing; found by Codex round 4).
-- Both arms pass all three: arm 1 joins shows directly, and in arm 3 trials_select and
-- classes_select each read shows again, so shows_select applies there too (found by the SQL test:
-- a club secretary does not see a waitlist row on a soft-deleted show, and must not start to). Arm
-- 1's role join is copied verbatim, including its admission of
-- show-pinned secretaries (MYK9-660 comment).
--
-- NO TABLE, so no table grants. The function is EXECUTE to authenticated and service_role only. The
-- policy stays TO public as before, which is safe only while anon holds no privilege on
-- public.waitlist_entries (pinned by pre_rule_table_grants_test.sql; checked live 2026-12-10:
-- postgres, authenticated, service_role only).
--
-- Behavioral coverage: supabase/tests/myk9_2908_waitlist_select_hoist_test.sql (the old policy
-- restated as an invoker function, compared per user and per waitlist row; plus the plan shape).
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
  -- Arm 1: an active site_admin/secretary role on the class's show, through shows_select,
  -- trials_select and classes_select.
  SELECT c.id
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  JOIN public.shows s ON s.id = t.show_id
  JOIN public.user_roles ur
    ON ur.show_id = s.id OR (ur.show_id IS NULL AND ur.club_id = s.club_id)
  JOIN public.roles r ON r.id = ur.role_id
  WHERE c.deleted_at IS NULL
    AND ur.auth_user_id = (SELECT auth.uid())
    AND ur.is_active
    AND (ur.expires_at IS NULL OR ur.expires_at > now())
    AND r.name = ANY (ARRAY['site_admin', 'secretary'])
    -- roles_select (20260731180000): an anonymous Auth session reads no roles, so the old join was empty for it
    AND (SELECT public.is_real_account())
    -- shows_select
    AND (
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
    -- trials_select and the show rule inside classes_select
    AND (
      (s.status = ANY (ARRAY['published', 'upcoming', 'in_progress', 'completed']) AND s.deleted_at IS NULL)
      OR (SELECT public.is_club_admin(s.club_id))
      OR (SELECT public.is_trial_secretary(s.club_id))
      OR (SELECT public.is_platform_admin())
      OR s.id IN (SELECT private.get_my_judge_assigned_show_ids())
      OR (s.deleted_at IS NULL AND s.id::text = (SELECT private.get_current_ringside_staff_show_id()))
    )

  UNION

  -- Arm 3: a show manager (entry_enrollment_select_show_ids), through trials_select and
  -- classes_select. Those two policies read shows themselves, so shows_select applies here too.
  SELECT c.id
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  JOIN public.shows s ON s.id = t.show_id
  WHERE c.deleted_at IS NULL
    AND s.id IN (SELECT public.entry_enrollment_select_show_ids())
    -- shows_select
    AND (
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
    -- trials_select and the show rule inside classes_select
    AND (
      (s.status = ANY (ARRAY['published', 'upcoming', 'in_progress', 'completed']) AND s.deleted_at IS NULL)
      OR (SELECT public.is_club_admin(s.club_id))
      OR (SELECT public.is_trial_secretary(s.club_id))
      OR (SELECT public.is_platform_admin())
      OR s.id IN (SELECT private.get_my_judge_assigned_show_ids())
      OR (s.deleted_at IS NULL AND s.id::text = (SELECT private.get_current_ringside_staff_show_id()))
    );
$$;

COMMENT ON FUNCTION public.waitlist_visible_class_ids() IS
  'MYK9-2908: the class ids waitlist_entries_select arms 1 (site admin or secretary role on the show) and 3 (entry_enrollment_select_show_ids) admit, with the shows/trials/classes SELECT policies those arms passed through restated so visibility is unchanged. Uncorrelated, so it runs once per statement.';

REVOKE ALL ON FUNCTION public.waitlist_visible_class_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.waitlist_visible_class_ids() TO authenticated, service_role;

DROP POLICY IF EXISTS "waitlist_entries_select" ON public.waitlist_entries;

CREATE POLICY "waitlist_entries_select"
  ON public.waitlist_entries
  FOR SELECT
  TO public
  USING (
    class_id IN (SELECT public.waitlist_visible_class_ids())
    OR exhibitor_id IN (
      SELECT ep.id
      FROM public.exhibitor_profiles ep
      WHERE ep.auth_user_id = (SELECT auth.uid())
    )
  );

COMMENT ON POLICY "waitlist_entries_select" ON public.waitlist_entries IS
  'MYK9-660: show managers and secretaries read their shows'' waitlists, and an exhibitor reads their own rows. '
  'MYK9-2908: the manager arms read one uncorrelated set (waitlist_visible_class_ids) instead of '
  'expanding the classes, trials and shows policies several times per statement.';

COMMIT;
