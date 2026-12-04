-- MYK9-2753: a typed handler name survives the wait list.
--
-- MYK9-2672 (20261203194700) carried the handler name the exhibitor TYPED from the cart line to
-- entries.handler on the paid path. A line that goes to the wait list lost it: waitlist_entries
-- had no name column, add_to_waitlist took only p_handler_id, and the entry an offer creates
-- (promote_waitlist_entry_internal) set handler_id only. The claimed place is paid through a
-- payment link (MYK9-2681), which marks that same entry paid and creates no other, so the name
-- written at the offer is the one the entry keeps.
--
-- 1. waitlist_entries.handler_name text, at most 200 characters (as entry_cart_items).
-- 2. add_to_waitlist gains p_handler_name text DEFAULT NULL (trimmed; blank is no name). The
--    secretary path writes it on insert; the exhibitor path adds it to the row
--    evaluate_entry_capacity wrote, only when that row is the exhibitor's and has no name yet.
--    A retry still returns the existing row unchanged. The signature changes, so the 5-argument
--    function is dropped and the new one gets the same grants (20261202141700: REVOKE ALL FROM
--    PUBLIC, anon, authenticated; EXECUTE TO authenticated, service_role) and comment.
-- 3. fulfill_cart_line: a paid line the class turned away at payment ('waitlisted') copies its
--    typed handler_name onto the wait-list row (never over a name already there). A failure
--    there is logged and the outcome stands, as for the entry's name.
-- 4. promote_waitlist_entry_internal writes entries.handler from the row's typed handler_name,
--    the same rule MYK9-2672 settled for entries.handler: only a typed name, never a name
--    looked up from handler_id (owner decision on #4784). A row with handler_id and no typed
--    name is offered exactly as before.
--
-- Bodies copied from their LATEST definitions: add_to_waitlist from
-- 20261202141700_myk9_2685_one_waitlist_path.sql, promote_waitlist_entry_internal from
-- 20261115061700_myk9_1988_waitlist_offer_refills_spot.sql, fulfill_cart_line from
-- 20261203194700_myk9_2672_online_entry_handler_name.sql. Only the lines marked MYK9-2753 change.
--
-- No new table, so no new GRANT: the table grants on waitlist_entries cover the new column (no
-- column-level ACLs on this table). No backfill (pre-launch test data). No money logic changes.
-- Behavioral test: supabase/tests/myk9_2753_waitlist_handler_name_test.sql.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.waitlist_entries
  ADD COLUMN IF NOT EXISTS handler_name text;
ALTER TABLE public.waitlist_entries
  DROP CONSTRAINT IF EXISTS waitlist_entries_handler_name_length;
ALTER TABLE public.waitlist_entries
  ADD CONSTRAINT waitlist_entries_handler_name_length
  CHECK (handler_name IS NULL OR char_length(handler_name) <= 200);

COMMENT ON COLUMN public.waitlist_entries.handler_name IS
  'MYK9-2753: the handler name the exhibitor typed for this line. Written to entries.handler when the place is offered.';

DROP FUNCTION IF EXISTS public.add_to_waitlist(uuid, uuid, uuid, uuid, text);

-- From 20261202141700_myk9_2685_one_waitlist_path.sql (latest definition). Changed: p_handler_name.
CREATE FUNCTION public.add_to_waitlist(
  p_class_id uuid,
  p_exhibitor_id uuid,
  p_dog_id uuid,
  p_handler_id uuid DEFAULT NULL,
  p_joined_via text DEFAULT 'online',
  p_handler_name text DEFAULT NULL
)
RETURNS public.waitlist_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  next_position integer;
  new_entry public.waitlist_entries;
  v_show_id uuid;
  v_is_manager boolean;
  v_class_status text;
  v_class_name text;
  v_trial_name text;
  v_class_label text;
  v_class_running boolean;
  v_show_open timestamptz;
  v_show_close timestamptz;
  v_show_open_time time;
  v_show_close_time time;
  v_online_entries boolean;
  v_window_opens timestamptz;
  v_window_closes timestamptz;
  v_capacity record;
  v_show_status text;
  -- MYK9-2753: the typed handler name, trimmed; blank is no name.
  v_handler_name text := NULLIF(btrim(p_handler_name), '');
BEGIN
  IF p_joined_via NOT IN ('online', 'mail_in') THEN
    RAISE EXCEPTION 'Invalid waitlist join channel';
  END IF;

  -- SECURITY DEFINER drops RLS, so the classes_select/shows_select filters are restated: a
  -- soft-deleted class, trial or show is not found for anyone.
  SELECT t.show_id, c.status, c.name, t.name, s.status
  INTO v_show_id, v_class_status, v_class_name, v_trial_name, v_show_status
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  JOIN public.shows s ON s.id = t.show_id
  WHERE c.id = p_class_id
    AND c.deleted_at IS NULL
    AND t.deleted_at IS NULL
    AND s.deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'class % not found', p_class_id
      USING ERRCODE = 'P0002';
  END IF;

  v_is_manager := public.is_show_secretary(v_show_id) OR public.is_site_admin();

  -- An exhibitor sees only a public show (shows_select).
  IF NOT v_is_manager
     AND COALESCE(v_show_status <> ALL (ARRAY['published', 'upcoming', 'in_progress', 'completed']), true) THEN
    RAISE EXCEPTION 'class % not found', p_class_id
      USING ERRCODE = 'P0002';
  END IF;

  -- dogs_select hides a soft-deleted dog from everyone.
  IF NOT EXISTS (
    SELECT 1 FROM public.dogs d WHERE d.id = p_dog_id AND d.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'dog % not found', p_dog_id
      USING ERRCODE = 'P0002';
  END IF;

  IF p_joined_via = 'mail_in' AND NOT v_is_manager THEN
    RAISE EXCEPTION 'Only show secretaries may create mail-in waitlist rows';
  END IF;

  IF NOT v_is_manager
     AND NOT (
       EXISTS (
         SELECT 1
         FROM public.exhibitor_profiles ep
         WHERE ep.id = p_exhibitor_id
           AND ep.auth_user_id = (SELECT auth.uid())
       )
       AND EXISTS (
         SELECT 1
         FROM public.dogs d
         WHERE d.id = p_dog_id
           AND (
             d.owner_id = public.get_my_person_id()
             OR d.co_owner_id = public.get_my_person_id()
           )
       )
     ) THEN
    RAISE EXCEPTION 'Caller cannot waitlist this dog';
  END IF;

  v_class_label := COALESCE(NULLIF(v_class_name, ''), 'This class')
    || COALESCE(' (' || NULLIF(v_trial_name, '') || ')', '');

  -- MYK9-2692: nobody joins the wait list of a class that is not happening.
  IF v_class_status = 'cancelled' THEN
    RAISE EXCEPTION 'This class was cancelled, so it can no longer be entered: %', v_class_label
      USING ERRCODE = '42501';
  END IF;

  IF v_is_manager THEN
    -- A secretary's or site admin's row queues as before, whatever the capacity.
    PERFORM pg_advisory_xact_lock(hashtext(p_class_id::text));

    SELECT *
    INTO new_entry
    FROM public.waitlist_entries
    WHERE class_id = p_class_id
      AND dog_id = p_dog_id
      AND status IN ('waiting', 'offered')
    ORDER BY position NULLS LAST, created_at
    LIMIT 1;

    IF FOUND THEN
      RETURN new_entry;
    END IF;

    SELECT COALESCE(MAX(position), 0) + 1
    INTO next_position
    FROM public.waitlist_entries
    WHERE class_id = p_class_id
      AND status = 'waiting';

    INSERT INTO public.waitlist_entries (
      class_id,
      exhibitor_id,
      dog_id,
      handler_id,
      handler_name,
      position,
      joined_via
    )
    VALUES (
      p_class_id,
      p_exhibitor_id,
      p_dog_id,
      p_handler_id,
      v_handler_name,
      next_position,
      p_joined_via
    )
    RETURNING * INTO new_entry;

    RETURN new_entry;
  END IF;

  -- An exhibitor. The caller's own row for the dog, already waiting (or offered a spot), is
  -- returned unchanged: a retry is a no-op, whatever the capacity now. Another exhibitor's row
  -- for a co-owned dog is not the caller's to see; evaluate_entry_capacity refuses that case
  -- below. Read before the capacity locks, never under the class lock alone, so the lock order
  -- stays evaluate_entry_capacity's (show, then class, then judge-day). A concurrent duplicate is
  -- caught by evaluate_entry_capacity's ON CONFLICT.
  SELECT *
  INTO new_entry
  FROM public.waitlist_entries
  WHERE class_id = p_class_id
    AND dog_id = p_dog_id
    AND exhibitor_id = p_exhibitor_id
    AND status IN ('waiting', 'offered')
  ORDER BY position NULLS LAST, created_at
  LIMIT 1;

  IF FOUND THEN
    RETURN new_entry;
  END IF;

  -- MYK9-2692: the entry window and online entries, as submit_show_entries checks them.
  SELECT s.entry_open_date, s.entry_close_date, s.entry_open_time, s.entry_close_time,
         s.online_entries_enabled
  INTO v_show_open, v_show_close, v_show_open_time, v_show_close_time, v_online_entries
  FROM public.shows s
  WHERE s.id = v_show_id;

  SELECT w.opens_at, w.closes_at
    INTO v_window_opens, v_window_closes
    FROM private.show_entry_window(
           v_show_id, v_show_open, v_show_open_time, v_show_close, v_show_close_time) w;

  IF v_window_opens IS NOT NULL AND now() < v_window_opens THEN
    RAISE EXCEPTION 'entry period has not opened for show %', v_show_id
      USING ERRCODE = '42501';
  END IF;

  IF v_window_closes IS NOT NULL AND now() >= v_window_closes THEN
    RAISE EXCEPTION 'entry period has closed for show %', v_show_id
      USING ERRCODE = '42501';
  END IF;

  IF v_online_entries IS NOT TRUE THEN
    RAISE EXCEPTION 'online entries are not open for show %', v_show_id
      USING ERRCODE = '42501';
  END IF;

  -- MYK9-2692: a class that has started or finished, as submit_show_entries reads it
  -- (classes.status lags; a dog in the ring or scored means it has started).
  SELECT EXISTS (
    SELECT 1
    FROM   public.entries e
    WHERE  e.class_id = p_class_id
      AND  e.deleted_at IS NULL
      AND  (e.is_in_ring IS TRUE OR e.is_scored IS TRUE)
  )
  INTO v_class_running;

  IF v_class_status = 'in_progress' OR v_class_running THEN
    RAISE EXCEPTION 'This class has already started, so it can no longer be entered online. Contact the show secretary about a late entry: %', v_class_label
      USING ERRCODE = '42501';
  END IF;

  IF v_class_status = 'completed' THEN
    RAISE EXCEPTION 'This class has finished, so it can no longer be entered: %', v_class_label
      USING ERRCODE = '42501';
  END IF;

  -- MYK9-2685: the shared capacity rule. It writes the wait-list row when the class is full.
  SELECT *
  INTO v_capacity
  FROM public.evaluate_entry_capacity(
    p_class_id, p_dog_id, p_exhibitor_id, p_handler_id, 'self_service', false
  );

  IF v_capacity.outcome = 'available' THEN
    RAISE EXCEPTION 'Good news: a spot opened in %, so it is no longer a waitlist request. Nothing was entered. Check the price and choose how to pay, or remove the class.',
      v_class_label
      USING ERRCODE = 'P0001', HINT = 'waitlist_spot_opened';
  END IF;

  -- evaluate_entry_capacity's denial reasons (latest definition
  -- 20261114201700_myk9_1929_requested_entries_hold_their_seat.sql), said for the exhibitor.
  IF v_capacity.outcome = 'denied' THEN
    IF v_capacity.denial_reason = 'dog was withdrawn or pulled from this class' THEN
      RAISE EXCEPTION 'This class cannot be entered online again after the dog was withdrawn or pulled from it. Contact the show secretary: %', v_class_label
        USING ERRCODE = '42501';
    ELSIF v_capacity.denial_reason = 'dog already on this class wait list for a different exhibitor' THEN
      RAISE EXCEPTION 'This class already has this dog on its waitlist under another exhibitor. Contact the show secretary: %', v_class_label
        USING ERRCODE = '42501';
    END IF;
    RAISE EXCEPTION 'This class is full and is not taking a waitlist: %', v_class_label
      USING ERRCODE = '42501';
  END IF;

  -- MYK9-2753: evaluate_entry_capacity wrote the row without the name; add the typed one.
  -- Only a row this exhibitor holds, and never over a name already there.
  IF v_handler_name IS NOT NULL THEN
    UPDATE public.waitlist_entries w
       SET handler_name = v_handler_name
     WHERE w.id = v_capacity.waitlist_entry_id
       AND w.exhibitor_id = p_exhibitor_id
       AND w.handler_name IS NULL;
  END IF;

  SELECT *
  INTO new_entry
  FROM public.waitlist_entries
  WHERE id = v_capacity.waitlist_entry_id;

  RETURN new_entry;
END;
$$;

REVOKE ALL ON FUNCTION public.add_to_waitlist(uuid, uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_to_waitlist(uuid, uuid, uuid, uuid, text, text) TO authenticated, service_role;

COMMENT ON FUNCTION public.add_to_waitlist(uuid, uuid, uuid, uuid, text, text) IS
  'MYK9-2685/2692/2753: the one wait-list join. For an exhibitor: refuses outside the entry window, with online entries off, and for a cancelled, started or finished class; decides capacity with evaluate_entry_capacity and refuses with HINT waitlist_spot_opened when the class has room now. A secretary''s or site admin''s row queues as before (cancelled classes refused for all). Returns the caller''s existing waiting/offered row unchanged. Soft-deleted or non-public rows read as not found. p_handler_name: the typed handler name, kept on the row.';

-- From 20261115061700_myk9_1988_waitlist_offer_refills_spot.sql (latest definition). Changed:
-- the offered entry's handler is the row's typed handler_name.
CREATE OR REPLACE FUNCTION public.promote_waitlist_entry_internal(
  p_waitlist_entry_id uuid,
  p_deadline_hours integer DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wl waitlist_entries%ROWTYPE;
  v_new_entry_id uuid;
  v_deadline_hours integer;
  v_class_limit integer;
  v_class_entry_count integer;
  v_show_id uuid;
  v_trial_id uuid;
  v_trial_date date;
  v_judge_id uuid;
  v_judge_capacity record;
  v_refills uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_waitlist_entry_id::text));

  SELECT *
  INTO v_wl
  FROM waitlist_entries
  WHERE id = p_waitlist_entry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Waitlist entry not found';
  END IF;

  IF v_wl.status != 'waiting' THEN
    RAISE EXCEPTION 'Waitlist entry is not available for promotion';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_wl.class_id::text));

  SELECT c.max_entries, c.trial_id, t.show_id, t.date
  INTO v_class_limit, v_trial_id, v_show_id, v_trial_date
  FROM classes c
  JOIN trials t ON t.id = c.trial_id
  WHERE c.id = v_wl.class_id
  LIMIT 1;

  IF v_show_id IS NULL OR v_trial_id IS NULL THEN
    RAISE EXCEPTION 'Class/show not found for waitlist entry';
  END IF;

  IF COALESCE(v_class_limit, 0) > 0 THEN
    SELECT COUNT(*)
    INTO v_class_entry_count
    FROM entries e
    WHERE e.class_id = v_wl.class_id
      AND e.entry_status IN ('submitted', 'paid', 'confirmed', 'checked-in', 'competing', 'in-ring', 'pending-payment', 'move-up-requested')
      AND e.deleted_at IS NULL;

    -- MYK9-1012: a spot a cart holds at Pay is taken until the hold ends.
    v_class_entry_count := v_class_entry_count + public.held_spot_count(ARRAY[v_wl.class_id]);

    IF v_class_entry_count >= v_class_limit THEN
      RAISE EXCEPTION 'Class is full';
    END IF;
  END IF;

  FOR v_judge_id IN
    SELECT DISTINCT ja.person_id
    FROM judge_assignments ja
    WHERE ja.class_id = v_wl.class_id
      AND ja.status = 'confirmed'
      AND ja.person_id IS NOT NULL
    ORDER BY ja.person_id
  LOOP
    PERFORM pg_advisory_xact_lock(
      hashtext('judgeday:' || v_judge_id::text || ':' || v_trial_date::text)
    );

    SELECT *
    INTO v_judge_capacity
    FROM public.get_judge_day_capacity(v_judge_id, v_show_id, v_trial_date)
    LIMIT 1;

    IF COALESCE(v_judge_capacity.available_spots, 0) <= 0 THEN
      RAISE EXCEPTION 'Judge-day capacity is full';
    END IF;
  END LOOP;

  SELECT GREATEST(
    1,
    COALESCE(p_deadline_hours, s.waitlist_payment_deadline_hours, 48)
  )
  INTO v_deadline_hours
  FROM classes c
  JOIN trials t ON t.id = c.trial_id
  JOIN shows s ON s.id = t.show_id
  WHERE c.id = v_wl.class_id;

  IF v_deadline_hours IS NULL THEN
    RAISE EXCEPTION 'Class/show not found for waitlist entry';
  END IF;

  -- MYK9-2753: the offered entry carries the typed handler name, as a paid cart line's
  -- entry does (MYK9-2672): only a typed name, never one looked up from handler_id.
  INSERT INTO entries (dog_id, class_id, show_id, trial_id, entry_status, handler_id, handler)
  VALUES (v_wl.dog_id, v_wl.class_id, v_show_id, v_trial_id, 'pending-payment', v_wl.handler_id,
          NULLIF(btrim(v_wl.handler_name), ''))
  RETURNING id INTO v_new_entry_id;

  -- MYK9-1988: the expired offer whose spot this one refills, under the class lock.
  v_refills := public.waitlist_offer_to_refill(v_wl.class_id, now());

  UPDATE waitlist_entries
  SET status = 'offered',
      promoted_entry_id = v_new_entry_id,
      offered_at = now(),
      offer_expires_at = now() + (v_deadline_hours || ' hours')::interval,
      updated_at = now()
  WHERE id = p_waitlist_entry_id;

  IF v_refills IS NOT NULL THEN
    UPDATE waitlist_entries
    SET refilled_by_offer_id = p_waitlist_entry_id,
        updated_at = now()
    WHERE id = v_refills;
  END IF;

  RETURN v_new_entry_id;
END;
$$;

REVOKE ALL ON FUNCTION public.promote_waitlist_entry_internal(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_waitlist_entry_internal(uuid, integer) TO service_role;

-- From 20261203194700_myk9_2672_online_entry_handler_name.sql (latest definition). Changed: a
-- waitlisted line copies its typed handler name onto the wait-list row.
CREATE OR REPLACE FUNCTION public.fulfill_cart_line(
  p_session_id text,
  p_cart_item_id uuid
)
RETURNS TABLE (
  outcome text,
  entry_id uuid,
  waitlist_entry_id uuid,
  error_message text,
  replayed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_run public.cart_fulfillments%ROWTYPE;
  v_line public.cart_fulfillment_lines%ROWTYPE;
  v_created record;
  v_outcome text;
  v_entry uuid;
  v_waitlist uuid;
  v_error text;
BEGIN
  SELECT * INTO v_run
    FROM public.cart_fulfillments f
   WHERE f.stripe_checkout_session_id = p_session_id;
  -- The line's row lock serialises two deliveries working the same line.
  SELECT * INTO v_line
    FROM public.cart_fulfillment_lines l
   WHERE l.stripe_checkout_session_id = p_session_id
     AND l.cart_item_id = p_cart_item_id
   FOR UPDATE;
  IF v_run.stripe_checkout_session_id IS NULL OR v_line.cart_item_id IS NULL THEN
    RAISE EXCEPTION 'fulfill_cart_line: no line % in session %', p_cart_item_id, p_session_id
      USING errcode = 'P0002';
  END IF;

  IF v_line.outcome IS NOT NULL THEN
    RETURN QUERY SELECT v_line.outcome, v_line.entry_id, v_line.waitlist_entry_id,
      v_line.error_message, true;
    RETURN;
  END IF;

  IF v_line.existing_entry_id IS NOT NULL THEN
    RAISE EXCEPTION 'fulfill_cart_line: line % pays an existing entry; record it with record_cart_line_outcome',
      p_cart_item_id
      USING errcode = '22023';
  END IF;

  -- MYK9-1012: this line's hold becomes its entry. Released here, not after:
  -- evaluate_entry_capacity counts every live hold, and this one is the spot
  -- the line is about to take. A transient error below rolls it back.
  UPDATE public.cart_spot_holds h
     SET released_at = now(),
         release_reason = 'converted'
   WHERE h.cart_item_id = p_cart_item_id
     AND h.released_at IS NULL;

  BEGIN
    SELECT * INTO v_created
      FROM public.create_online_paid_entry(
        v_line.dog_id,
        v_line.class_id,
        v_line.handler_id,
        v_line.line_amount_cents / 100.0,
        v_line.jump_height,
        v_line.special_requests,
        v_run.stripe_payment_intent_id,
        v_run.created_at,
        v_run.show_id,
        v_line.trial_id,
        v_run.exhibitor_id,
        v_line.junior_fee_declared
      ) AS x;
    IF v_created.outcome = 'created_entry' AND v_created.entry_id IS NOT NULL THEN
      v_outcome := 'created_entry';
      v_entry := v_created.entry_id;
    ELSIF v_created.outcome = 'waitlisted' AND v_created.waitlist_entry_id IS NOT NULL THEN
      v_outcome := 'waitlisted';
      v_waitlist := v_created.waitlist_entry_id;
    ELSIF v_created.outcome = 'denied' THEN
      v_outcome := 'denied';
    ELSE
      v_outcome := 'failed';
      v_error := 'create_online_paid_entry returned no usable outcome ('
        || COALESCE(v_created.outcome, 'none') || ')';
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Transient classes: transaction rollback (serialization, deadlock),
    -- connection, insufficient resources, operator intervention, system and
    -- internal errors, and a lock that could not be taken. Nothing is
    -- recorded; the redelivery works the line again.
    IF left(SQLSTATE, 2) IN ('08', '40', '53', '57', '58', 'XX') OR SQLSTATE = '55P03' THEN
      RAISE;
    END IF;
    v_outcome := 'failed';
    v_error := SQLSTATE || ': ' || SQLERRM;
  END;

  -- MYK9-2672: the entry carries the name the exhibitor TYPED. Only that: a line
  -- with no typed name keeps handler as it was (handler_id is stored by
  -- create_online_paid_entry and no name is looked up or copied from it). A
  -- failure here never costs the paid entry: the name is a display field, so
  -- anything but a transient error is logged and the entry stands.
  IF v_outcome = 'created_entry' AND v_entry IS NOT NULL
     AND NULLIF(btrim(v_line.handler_name), '') IS NOT NULL THEN
    BEGIN
      UPDATE public.entries e
         SET handler = NULLIF(btrim(v_line.handler_name), '')
       WHERE e.id = v_entry
         AND (e.handler IS NULL OR btrim(e.handler) = '');
    EXCEPTION WHEN OTHERS THEN
      IF left(SQLSTATE, 2) IN ('08', '40', '53', '57', '58', 'XX') OR SQLSTATE = '55P03' THEN
        RAISE;
      END IF;
      RAISE WARNING 'fulfill_cart_line: handler name not written for entry % (%: %)',
        v_entry, SQLSTATE, SQLERRM;
    END;
  END IF;

  -- MYK9-2753: a line the class turned away at payment joins the wait list; the typed name
  -- rides with it, so the entry an offer creates carries it. Same failure rule as above.
  IF v_outcome = 'waitlisted' AND v_waitlist IS NOT NULL
     AND NULLIF(btrim(v_line.handler_name), '') IS NOT NULL THEN
    BEGIN
      UPDATE public.waitlist_entries w
         SET handler_name = NULLIF(btrim(v_line.handler_name), '')
       WHERE w.id = v_waitlist
         AND w.handler_name IS NULL;
    EXCEPTION WHEN OTHERS THEN
      IF left(SQLSTATE, 2) IN ('08', '40', '53', '57', '58', 'XX') OR SQLSTATE = '55P03' THEN
        RAISE;
      END IF;
      RAISE WARNING 'fulfill_cart_line: handler name not written for waitlist row % (%: %)',
        v_waitlist, SQLSTATE, SQLERRM;
    END;
  END IF;

  UPDATE public.cart_fulfillment_lines l
     SET outcome = v_outcome,
         entry_id = v_entry,
         paid_entry_id = v_entry,
         waitlist_entry_id = v_waitlist,
         error_message = v_error,
         resolved_at = now()
   WHERE l.stripe_checkout_session_id = p_session_id
     AND l.cart_item_id = p_cart_item_id;

  RETURN QUERY SELECT v_outcome, v_entry, v_waitlist, v_error, false;
END;
$$;

REVOKE ALL ON FUNCTION public.fulfill_cart_line(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fulfill_cart_line(text, uuid) TO service_role;

COMMIT;
