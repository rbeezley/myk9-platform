-- =============================================================================
-- MYK9-3077: the secretary's Waitlist page says when the show's waitlist is full or closed.
--
-- show_waitlist_state(show) is the gate (MYK9-3059): service_role only, one answer per SHOW (the
-- limit counts waiting and offered dogs across all the show's live classes, not per class or
-- judge-day). A secretary cannot call it, so this wrapper gives the manager the same answer.
--
-- get_show_waitlist_state_for_manager(p_show_id) returns one row: the gate's own state
-- (show_waitlist_state is CALLED, not copied), the show's limit and how many dogs count against
-- it. Gate: site admin, show manager or show official, as get_show_judge_day_capacity_for_manager.
-- Anyone else, or a deleted show, gets no rows.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_show_waitlist_state_for_manager(p_show_id uuid)
RETURNS TABLE (
  waitlist_state text,
  waitlist_limit integer,
  waitlist_taken integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    public.show_waitlist_state(s.id),
    s.waitlist_limit,
    (
      SELECT count(*)::integer
      FROM public.waitlist_entries we
      JOIN public.classes c ON c.id = we.class_id AND c.deleted_at IS NULL
      JOIN public.trials t ON t.id = c.trial_id AND t.deleted_at IS NULL
      WHERE t.show_id = s.id
        AND we.status IN ('waiting', 'offered')
    )
  FROM public.shows s
  WHERE s.id = p_show_id
    AND s.deleted_at IS NULL
    AND (
      public.is_site_admin()
      OR public.can_manage_show(p_show_id)
      OR public.is_show_official(p_show_id)
    );
$$;

COMMENT ON FUNCTION public.get_show_waitlist_state_for_manager(uuid) IS
  'MYK9-3077: the show''s wait-list state for the secretary''s Waitlist page: show_waitlist_state''s answer (open, full or closed; the limit is per show, waiting and offered dogs of live classes), the limit and the dogs counted. Site admin, show manager or show official only; anyone else gets no rows.';

REVOKE ALL ON FUNCTION public.get_show_waitlist_state_for_manager(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_show_waitlist_state_for_manager(uuid) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
