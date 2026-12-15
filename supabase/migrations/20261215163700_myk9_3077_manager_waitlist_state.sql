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

-- The moment the wait list closes: the gate's own rule (show_waitlist_state), read here so the page
-- can refresh itself when the deadline passes. NULL = no closing moment. Kept in step with the gate
-- by the SQL test (closed exactly when now() >= this).
CREATE OR REPLACE FUNCTION public.get_show_waitlist_state_for_manager(p_show_id uuid)
RETURNS TABLE (
  waitlist_state text,
  waitlist_limit integer,
  waitlist_taken integer,
  waitlist_closes_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_show public.shows%ROWTYPE;
  v_close_date timestamptz;
  v_close_time time;
  v_closes_at timestamptz;
BEGIN
  SELECT s.* INTO v_show
  FROM public.shows s
  WHERE s.id = p_show_id
    AND s.deleted_at IS NULL
    AND (
      public.is_site_admin()
      OR public.can_manage_show(p_show_id)
      OR public.is_show_official(p_show_id)
    );
  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_close_date := COALESCE(v_show.waitlist_close_date, v_show.entry_close_date);
  v_close_time := CASE WHEN v_show.waitlist_close_date IS NULL
                       THEN v_show.entry_close_time ELSE v_show.waitlist_close_time END;
  IF v_close_date IS NOT NULL THEN
    SELECT w.closes_at INTO v_closes_at
    FROM private.show_entry_window(p_show_id, NULL, NULL, v_close_date, v_close_time) w;
    IF v_show.entry_close_date IS NOT NULL THEN
      SELECT LEAST(v_closes_at, w2.closes_at) INTO v_closes_at
      FROM private.show_entry_window(p_show_id, NULL, NULL, v_show.entry_close_date, v_show.entry_close_time) w2;
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    public.show_waitlist_state(p_show_id),
    v_show.waitlist_limit,
    (
      SELECT count(*)::integer
      FROM public.waitlist_entries we
      JOIN public.classes c ON c.id = we.class_id AND c.deleted_at IS NULL
      JOIN public.trials t ON t.id = c.trial_id AND t.deleted_at IS NULL
      WHERE t.show_id = p_show_id
        AND we.status IN ('waiting', 'offered')
    ),
    v_closes_at;
END;
$fn$;

COMMENT ON FUNCTION public.get_show_waitlist_state_for_manager(uuid) IS
  'MYK9-3077: the show''s wait-list state for the secretary''s Waitlist page: show_waitlist_state''s answer (open, full or closed; the limit is per show, waiting and offered dogs of live classes), the limit and the dogs counted. Site admin, show manager or show official only; anyone else gets no rows.';

REVOKE ALL ON FUNCTION public.get_show_waitlist_state_for_manager(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_show_waitlist_state_for_manager(uuid) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
