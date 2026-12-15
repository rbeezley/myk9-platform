-- MYK9-3073: the waitlist size and the direct-insert hole, closed.
--
-- MYK9-3059 (20261215043300) capped the show's wait list in evaluate_entry_capacity and add_to_waitlist.
-- Two ways around it remained:
--   1. The waitlist_entries_insert policy (20260622002405) let a dog's owner, or a secretary, insert a row
--      straight through the API. The app never does (every join goes through add_to_waitlist, which is
--      SECURITY DEFINER and so unaffected), so the policy is dropped: with RLS on and no INSERT policy
--      the table takes rows only from the server's own functions and service_role.
--   2. The random draw filed its leftovers as wait-list rows with no size check. Now a leftover that
--      the full wait list cannot hold is not filed: its request becomes 'unplaced' (new status, counted in
--      draw_runs.unplaced_count) and the exhibitor is told. Only 'waiting' rows count: a winner is an
--      'offered' row waiting to pay and is not a leftover. The closing time is deliberately not read: the wait
--      list closes no later than entries and the draw runs after they close.
--
-- Not changed: AKC allows a wait list only on limited trials (issue point 3); that is a premium-content
-- question, not enforcement. private.run_entry_draw_seeded_inner is copied from its latest definition, 20261215153700 (MYK9-3072 mailed entries).
-- Grants are unchanged: table and function privileges stay as they were; only the policy and the draw body change.
--
-- Deploy order: 20261215043300 first (it adds shows.waitlist_limit), then this migration, then the site.

BEGIN;

DROP POLICY IF EXISTS "waitlist_entries_insert" ON public.waitlist_entries;

ALTER TABLE public.draw_runs
  ADD COLUMN IF NOT EXISTS unplaced_count integer NOT NULL DEFAULT 0;

ALTER TABLE public.entry_draw_requests DROP CONSTRAINT entry_draw_requests_status_check;
ALTER TABLE public.entry_draw_requests
  ADD CONSTRAINT entry_draw_requests_status_check
  CHECK (status IN ('requested', 'drawn_in', 'waitlisted', 'void', 'unplaced'));

CREATE OR REPLACE FUNCTION private.run_entry_draw_seeded_inner(p_show_id uuid, p_seed text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_method text;
  v_closes timestamptz;
  v_show_status text;
  v_seed text;
  v_run_id uuid := pg_catalog.gen_random_uuid();
  v_req public.entry_draw_requests;
  v_wl public.waitlist_entries;
  v_pos integer;
  v_status text;
  v_i integer := 0;
  v_drawn integer := 0;
  v_waiting integer := 0;
  v_void integer := 0;
  v_unplaced integer := 0;
  v_limit integer;
  v_inserted boolean;
  v_waiting_rows integer;
  v_filed uuid[] := ARRAY[]::uuid[];
  v_excess integer;
  v_cut record;
  v_order jsonb := '[]'::jsonb;
BEGIN
  SELECT s.entry_method, w.closes_at, s.status
  INTO v_method, v_closes, v_show_status
  FROM public.shows s
  CROSS JOIN LATERAL private.show_entry_window(
    s.id, s.entry_open_date, s.entry_open_time, s.entry_close_date, s.entry_close_time
  ) w
  WHERE s.id = p_show_id
    AND s.deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'show % not found', p_show_id USING ERRCODE = 'P0002';
  END IF;

  IF NOT (public.is_show_secretary(p_show_id) OR public.is_site_admin()) THEN
    RAISE EXCEPTION 'Only the show secretary can run the draw' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(pg_catalog.hashtext('entry_draw:' || p_show_id::text));

  -- MYK9-3073: the show's wait-list size. NULL = no cap. The closing time is not read: the wait list
  -- closes no later than entries, and the draw runs after entries close, so it is the size that limits leftovers.
  SELECT s.waitlist_limit INTO v_limit FROM public.shows s WHERE s.id = p_show_id;

  IF v_method <> 'random_draw' THEN
    RAISE EXCEPTION 'This show does not use a random draw' USING ERRCODE = '55000';
  END IF;

  -- Not a draft, cancelled or finished show: offers there would charge for a show that is not happening.
  IF v_show_status IS NULL OR v_show_status NOT IN ('published', 'upcoming') THEN
    RAISE EXCEPTION 'The draw can only run for a published show that has not started' USING ERRCODE = '55000';
  END IF;

  IF v_closes IS NULL OR pg_catalog.now() < v_closes THEN
    RAISE EXCEPTION 'Entries are still open: run the draw after they close' USING ERRCODE = '55000';
  END IF;

  IF EXISTS (SELECT 1 FROM public.draw_runs d WHERE d.show_id = p_show_id) THEN
    RAISE EXCEPTION 'The draw for this show has already been run' USING ERRCODE = '55000';
  END IF;

  v_seed := COALESCE(
    NULLIF(pg_catalog.btrim(p_seed), ''),
    pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text
  );

  FOR v_req IN
    SELECT r.*
    FROM public.entry_draw_requests r
    WHERE r.show_id = p_show_id
      AND r.status = 'requested'
    ORDER BY pg_catalog.sha256(pg_catalog.convert_to(v_seed || ':' || r.id::text, 'UTF8')), r.id
  LOOP
    v_i := v_i + 1;
    v_order := v_order || pg_catalog.to_jsonb(v_req.id);

    -- A class that was cancelled or removed, or a dog that was deleted, cannot be entered.
    -- A class that cannot take an entry (see private.entry_draw_class_enterable), or a deleted dog, cannot be entered.
    -- MYK9-3072: so is a dog with no acceptance of a waiver the show requires (the show may have added one
    -- after the request): filing it would raise in the wait-list waiver trigger and undo the whole draw.
    IF NOT private.entry_draw_class_enterable(v_req.class_id, p_show_id)
       OR NOT EXISTS (
         SELECT 1 FROM public.dogs d WHERE d.id = v_req.dog_id AND d.deleted_at IS NULL
       )
       OR private.entry_waivers_missing(p_show_id, v_req.dog_id) IS NOT NULL THEN
      UPDATE public.entry_draw_requests
      SET status = 'void', draw_run_id = v_run_id, draw_position = v_i
      WHERE id = v_req.id;
      v_void := v_void + 1;
      CONTINUE;
    END IF;

    PERFORM pg_advisory_xact_lock(pg_catalog.hashtext(v_req.class_id::text));

    SELECT w.*
    INTO v_wl
    FROM public.waitlist_entries w
    WHERE w.class_id = v_req.class_id
      AND w.dog_id = v_req.dog_id
      AND w.status IN ('waiting', 'offered')
    ORDER BY w.position NULLS LAST, w.created_at
    LIMIT 1;

    -- The dog already waits for a DIFFERENT exhibitor (a co-owner): that row is not this request's to claim,
    -- and an offer would go to the wrong person. The request is void; the secretary sees it in the run.
    -- MYK9-3072: a mailed request for an owner with no account has no exhibitor; it may claim only a row that
    -- has none either (IS DISTINCT FROM, so NULL against a profile counts as different).
    IF FOUND AND v_wl.exhibitor_id IS DISTINCT FROM v_req.exhibitor_id THEN
      UPDATE public.entry_draw_requests
      SET status = 'void', draw_run_id = v_run_id, draw_position = v_i
      WHERE id = v_req.id;
      v_void := v_void + 1;
      CONTINUE;
    END IF;

    v_inserted := NOT FOUND;

    IF v_inserted THEN
      SELECT COALESCE(MAX(w.position), 0) + 1
      INTO v_pos
      FROM public.waitlist_entries w
      WHERE w.class_id = v_req.class_id
        AND w.status = 'waiting';

      INSERT INTO public.waitlist_entries (
        class_id, exhibitor_id, dog_id, handler_id, handler_name, position, joined_via
      )
      VALUES (
        v_req.class_id, v_req.exhibitor_id, v_req.dog_id, v_req.handler_id, v_req.handler_name,
        v_pos, v_req.joined_via
      )
      RETURNING * INTO v_wl;
    END IF;

    v_status := 'waitlisted';
    IF v_wl.status = 'offered' THEN
      v_status := 'drawn_in';
    ELSE
      BEGIN
        PERFORM public.promote_waitlist_entry_internal(v_wl.id);
        v_status := 'drawn_in';
      EXCEPTION WHEN OTHERS THEN
        -- Only a full class or a full judge-day means "not drawn in"; anything else is a real failure.
        IF SQLERRM NOT IN ('Class is full', 'Judge-day capacity is full') THEN
          RAISE;
        END IF;
      END;
    END IF;

    IF v_status = 'waitlisted' AND v_inserted THEN
      v_filed := v_filed || v_wl.id;
    END IF;

    UPDATE public.entry_draw_requests
    SET status = v_status, draw_run_id = v_run_id, draw_position = v_i, waitlist_entry_id = v_wl.id
    WHERE id = v_req.id;

    IF v_status = 'drawn_in' THEN
      v_drawn := v_drawn + 1;
    ELSE
      v_waiting := v_waiting + 1;
    END IF;
  END LOOP;

  -- MYK9-3073: the wait-list size, applied AFTER every promotion has been decided, so a dog that wins one
  -- class does not leave a slot taken by its own row. The leftovers this run filed are kept in drawn order and
  -- the last-drawn ones past the size are not filed. Offered rows are winners waiting to pay, not leftovers, so
  -- only 'waiting' rows count. A row that was on the list before the draw stays.
  IF v_limit IS NOT NULL THEN
    SELECT COUNT(*)::integer
    INTO v_waiting_rows
    FROM public.waitlist_entries w
    JOIN public.classes c ON c.id = w.class_id AND c.deleted_at IS NULL
    JOIN public.trials t ON t.id = c.trial_id AND t.deleted_at IS NULL
    WHERE t.show_id = p_show_id
      AND w.status = 'waiting';
    v_excess := v_waiting_rows - v_limit;
    IF v_excess > 0 THEN
      FOR v_cut IN
        SELECT r.id AS request_id, r.waitlist_entry_id
        FROM public.entry_draw_requests r
        WHERE r.draw_run_id = v_run_id
          AND r.status = 'waitlisted'
          AND r.waitlist_entry_id = ANY (v_filed)
        ORDER BY r.draw_position DESC
        LIMIT v_excess
      LOOP
        UPDATE public.entry_draw_requests
        SET status = 'unplaced', waitlist_entry_id = NULL
        WHERE id = v_cut.request_id;
        DELETE FROM public.waitlist_entries WHERE id = v_cut.waitlist_entry_id;
        v_waiting := v_waiting - 1;
        v_unplaced := v_unplaced + 1;
      END LOOP;
    END IF;
  END IF;

  INSERT INTO public.draw_runs (
    id, show_id, seed, run_by, request_count, drawn_in_count, waitlisted_count, void_count, unplaced_count, ordered_request_ids
  )
  VALUES (
    v_run_id, p_show_id, v_seed, (SELECT auth.uid()), v_i, v_drawn, v_waiting, v_void, v_unplaced, v_order
  );

  RETURN pg_catalog.jsonb_build_object(
    'run_id', v_run_id,
    'seed', v_seed,
    'requests', v_i,
    'drawn_in', v_drawn,
    'waitlisted', v_waiting,
    'void', v_void,
    'unplaced', v_unplaced
  );
END;
$$;

COMMENT ON FUNCTION private.run_entry_draw_seeded_inner(uuid, text) IS
  'MYK9-3045, MYK9-3073: the draw body (the wrapper private.run_entry_draw_seeded raises myk9.entry_draw_running around it). MYK9-3072: exhibitors compare with IS DISTINCT FROM (mailed requests may have none). A leftover that the show''s full wait list cannot hold is marked unplaced and not filed.';

REVOKE ALL ON FUNCTION private.run_entry_draw_seeded_inner(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.run_entry_draw_seeded_inner(uuid, text) TO service_role;

COMMIT;
