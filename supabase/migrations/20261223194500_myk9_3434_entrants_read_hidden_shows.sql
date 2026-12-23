-- MYK9-3434: someone already entered keeps a show's name, dates, trials and classes after the
-- secretary moves it back to draft.
--
-- Before: shows_select hid a draft from everyone but its staff, while entries, wait list places and
-- draw requests stayed readable. My Shows then read "Show not published yet" and "Unknown Class"
-- and asked for payment for a show with no name.
--
-- After: a caller with an entry, wait list place or draw request on a show that is draft NOW and
-- had been public (first_public_at, 20261222141300) reads that show, its trials and its classes.
-- A show never published has no stamp and stays hidden. anon is unchanged. Write policies,
-- judge assignments, armbands and the public readers are unchanged.
--
-- Rollback: ALTER shows_select back to 20261222141300, re-create trials_visible_show_ids() from the
-- same file, DROP FUNCTION private.get_my_entered_hidden_show_ids().
--
-- NO TABLE, so no table grants.
--
-- Behavioral coverage: supabase/tests/myk9_3434_entrants_read_hidden_shows_test.sql.
--
-- MIGRATION FILE ONLY. `supabase db push` is still required after merge.

BEGIN;

-- SECURITY DEFINER so the lookup does not recurse into the policies that call it. Uncorrelated, so
-- a policy reading it runs it once per statement. It starts from the hidden shows, which are few.
CREATE OR REPLACE FUNCTION private.get_my_entered_hidden_show_ids()
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_person_id uuid := public.get_my_person_id();
BEGIN
  IF v_person_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH my_dogs AS (
    SELECT d.id FROM public.dogs d
     WHERE d.owner_id = v_person_id OR d.co_owner_id = v_person_id
  ),
  my_profiles AS (
    SELECT ep.id FROM public.exhibitor_profiles ep
     WHERE ep.auth_user_id = (SELECT auth.uid())
  )
  SELECT s.id
    FROM public.shows s
   WHERE s.status = 'draft'
     AND s.first_public_at IS NOT NULL
     AND s.deleted_at IS NULL
     AND (
       EXISTS (
         SELECT 1 FROM public.entries e
          WHERE e.show_id = s.id
            AND e.deleted_at IS NULL
            AND (e.handler_id = v_person_id OR e.dog_id IN (SELECT md.id FROM my_dogs md))
       )
       OR EXISTS (
         SELECT 1
           FROM public.waitlist_entries w
           JOIN public.classes c ON c.id = w.class_id
           JOIN public.trials t ON t.id = c.trial_id
          WHERE t.show_id = s.id
            AND (w.handler_id = v_person_id
              OR w.dog_id IN (SELECT md.id FROM my_dogs md)
              OR w.exhibitor_id IN (SELECT mp.id FROM my_profiles mp))
       )
       OR EXISTS (
         SELECT 1 FROM public.entry_draw_requests r
          WHERE r.show_id = s.id
            AND (r.handler_id = v_person_id
              OR r.dog_id IN (SELECT md.id FROM my_dogs md)
              OR r.exhibitor_id IN (SELECT mp.id FROM my_profiles mp))
       )
     );
END;
$$;

COMMENT ON FUNCTION private.get_my_entered_hidden_show_ids() IS
  'MYK9-3434: draft shows that had been public and on which the caller has an entry, wait list place or draw request. Read by shows_select and trials_visible_show_ids().';

REVOKE ALL ON FUNCTION private.get_my_entered_hidden_show_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_my_entered_hidden_show_ids() TO authenticated, service_role;

ALTER POLICY shows_select ON public.shows
  USING (
    (SELECT public.is_site_admin())
    OR (
      deleted_at IS NULL
      AND (
        (status = ANY (ARRAY['published'::text, 'upcoming'::text, 'in_progress'::text, 'completed'::text])
      OR (status = 'cancelled' AND first_public_at IS NOT NULL))
        OR (SELECT public.is_club_admin(shows.club_id))
        OR (SELECT public.is_show_secretary(shows.id))
        OR id IN (SELECT private.get_my_judge_assigned_show_ids())
        OR id::text = (SELECT private.get_current_ringside_staff_show_id())
        OR (status = 'draft' AND first_public_at IS NOT NULL
          AND id IN (SELECT private.get_my_entered_hidden_show_ids()))
      )
    )
  );

-- Latest definition: 20261222141300_myk9_3356_cancelled_shows_public.sql. classes_select reads it
-- through classes_visible_trial_ids().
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
          (s.status = ANY (ARRAY['published', 'upcoming', 'in_progress', 'completed'])
      OR (s.status = 'cancelled' AND s.first_public_at IS NOT NULL))
          OR (SELECT public.is_club_admin(s.club_id))
          OR (SELECT public.is_show_secretary(s.id))
          OR s.id IN (SELECT private.get_my_judge_assigned_show_ids())
          OR s.id::text = (SELECT private.get_current_ringside_staff_show_id())
          -- MYK9-3434: an entrant keeps a show that was public and is hidden again.
          OR (s.deleted_at IS NULL AND (s.status = 'draft' AND s.first_public_at IS NOT NULL
            AND s.id IN (SELECT private.get_my_entered_hidden_show_ids())))
        )
      )
    )
    -- trials_select's own show rule
    AND (
      ((s.status = ANY (ARRAY['published', 'upcoming', 'in_progress', 'completed'])
      OR (s.status = 'cancelled' AND s.first_public_at IS NOT NULL)) AND s.deleted_at IS NULL)
      OR (SELECT public.is_club_admin(s.club_id))
      OR (SELECT public.is_trial_secretary(s.club_id))
      OR (SELECT public.is_platform_admin())
      OR s.id IN (SELECT private.get_my_judge_assigned_show_ids())
      OR (s.deleted_at IS NULL AND s.id::text = (SELECT private.get_current_ringside_staff_show_id()))
      OR (s.deleted_at IS NULL AND (s.status = 'draft' AND s.first_public_at IS NOT NULL
            AND s.id IN (SELECT private.get_my_entered_hidden_show_ids())))
    );
END;
$$;

REVOKE ALL ON FUNCTION public.trials_visible_show_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trials_visible_show_ids() TO authenticated, service_role;

COMMIT;
