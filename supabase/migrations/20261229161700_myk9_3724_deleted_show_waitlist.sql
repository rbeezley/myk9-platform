-- MYK9-3724: a deleted show, trial or class stops asking its exhibitors for anything.
--
-- Before: deleting keeps wait list places and draw requests (a restore brings them back), and both
-- tables let their owner read them without looking at the class. The class is hidden from them, so
-- My Shows read "Spot offered ... in Unknown Class / Show not published yet" and asked for payment.
-- The offer reminder job also ignored the deleted entry behind an offer.
--
-- After: the owner arm of both SELECT policies leaves out rows whose class, trial or show is
-- deleted or gone (the manager arm of waitlist_entries_select already did). A restore brings them
-- back. A show's staff still read its draw requests.
-- A hidden (draft) show is not deleted, so MYK9-3434 is unchanged. No row is changed.
--
-- Rollback: re-create waitlist_entries_select from 20261210153900, entry_draw_requests_select from
-- 20261221061700, enqueue_due_waitlist_reminder_events from 20260713010000, then
-- DROP FUNCTION private.get_my_deleted_request_class_ids().
--
-- NO TABLE, so no table grants.
--
-- Behavioral coverage: supabase/tests/myk9_3724_deleted_show_requests_test.sql.
--
-- MIGRATION FILE ONLY. `supabase db push` is still required after merge.

BEGIN;

-- SECURITY DEFINER because the caller cannot read a deleted class. Uncorrelated, so a policy reading
-- it runs it once per statement, and it looks only at classes the caller has a place or request in.
CREATE OR REPLACE FUNCTION private.get_my_deleted_request_class_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH my_profiles AS (
    SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = (SELECT auth.uid())
  ),
  my_classes AS (
    SELECT w.class_id FROM public.waitlist_entries w
     WHERE w.exhibitor_id IN (SELECT mp.id FROM my_profiles mp)
    UNION
    SELECT r.class_id FROM public.entry_draw_requests r
     WHERE r.exhibitor_id IN (SELECT mp.id FROM my_profiles mp)
  )
  -- LEFT JOINs: a permanent delete leaves draw requests behind (no foreign keys), so a missing class,
  -- trial or show counts as deleted too.
  SELECT mc.class_id
    FROM my_classes mc
    LEFT JOIN public.classes c ON c.id = mc.class_id
    LEFT JOIN public.trials t ON t.id = c.trial_id
    LEFT JOIN public.shows s ON s.id = t.show_id
   WHERE s.id IS NULL
      OR c.deleted_at IS NOT NULL OR t.deleted_at IS NOT NULL OR s.deleted_at IS NOT NULL;
$$;

COMMENT ON FUNCTION private.get_my_deleted_request_class_ids() IS
  'MYK9-3724: classes the caller has a wait list place or draw request in that are deleted, or whose trial or show is. Read by waitlist_entries_select and entry_draw_requests_select.';

REVOKE ALL ON FUNCTION private.get_my_deleted_request_class_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_my_deleted_request_class_ids() TO authenticated, service_role;

DROP POLICY IF EXISTS "waitlist_entries_select" ON public.waitlist_entries;
CREATE POLICY "waitlist_entries_select"
  ON public.waitlist_entries
  FOR SELECT
  TO public
  USING (
    class_id IN (SELECT public.waitlist_visible_class_ids())
    OR (
      exhibitor_id IN (
        SELECT ep.id
        FROM public.exhibitor_profiles ep
        WHERE ep.auth_user_id = (SELECT auth.uid())
      )
      AND class_id NOT IN (SELECT private.get_my_deleted_request_class_ids())
    )
  );

COMMENT ON POLICY "waitlist_entries_select" ON public.waitlist_entries IS
  'MYK9-660: show managers and secretaries read their shows'' waitlists, and an exhibitor reads their own rows. '
  'MYK9-2908: the manager arms read one uncorrelated set (waitlist_visible_class_ids) instead of '
  'expanding the classes, trials and shows policies several times per statement. '
  'MYK9-3724: an exhibitor''s own rows on a deleted class, trial or show are left out.';

-- The manager arm is unchanged: the secretary's draw checklist must list every request the draw
-- will count, including one on a deleted class.
DROP POLICY IF EXISTS entry_draw_requests_select ON public.entry_draw_requests;
CREATE POLICY entry_draw_requests_select ON public.entry_draw_requests
  FOR SELECT
  TO authenticated
  USING (
    show_id IN (SELECT public.manageable_show_ids())
    OR (
      exhibitor_id IN (
        SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = (SELECT auth.uid())
      )
      AND class_id NOT IN (SELECT private.get_my_deleted_request_class_ids())
    )
  );

-- Same body as 20260713010000 plus `entry.deleted_at IS NULL`.
CREATE OR REPLACE FUNCTION public.enqueue_due_waitlist_reminder_events(
  p_now timestamptz DEFAULT now(),
  p_limit integer DEFAULT 15
)
RETURNS TABLE (
  event_id uuid,
  waitlist_entry_id uuid,
  event_type text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH due AS (
    SELECT waitlist.id, waitlist.offered_at
    FROM public.waitlist_entries AS waitlist
    JOIN public.entries AS entry ON entry.id = waitlist.promoted_entry_id
    WHERE waitlist.status = 'offered'
      AND waitlist.joined_via IS DISTINCT FROM 'mail_in'
      AND waitlist.offered_at IS NOT NULL
      AND waitlist.offer_expires_at > p_now
      AND p_now >= waitlist.offered_at
        + ((waitlist.offer_expires_at - waitlist.offered_at) / 2)
      AND entry.deleted_at IS NULL
      AND entry.entry_status = 'pending-payment'
      AND entry.payment_status IS DISTINCT FROM 'paid'
      AND NOT EXISTS (
        SELECT 1
        FROM public.waitlist_notification_events AS existing
        WHERE existing.waitlist_entry_id = waitlist.id
          AND existing.offer_cycle_at = waitlist.offered_at
          AND existing.event_type = 'reminder'
      )
    ORDER BY waitlist.offer_expires_at, waitlist.id
    LIMIT greatest(1, least(coalesce(p_limit, 15), 50))
    FOR UPDATE OF waitlist SKIP LOCKED
  ), inserted AS (
    INSERT INTO public.waitlist_notification_events (
      waitlist_entry_id,
      offer_cycle_at,
      event_type
    )
    SELECT due.id, due.offered_at, 'reminder'
    FROM due
    ON CONFLICT (waitlist_entry_id, offer_cycle_at, event_type) DO NOTHING
    RETURNING id, waitlist_entry_id, event_type
  )
  SELECT inserted.id, inserted.waitlist_entry_id, inserted.event_type
  FROM inserted;
$$;

COMMIT;
