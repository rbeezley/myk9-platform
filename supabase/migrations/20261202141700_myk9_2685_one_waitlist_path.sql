-- MYK9-2685 + MYK9-2692: one wait-list path for exhibitors.
--
-- Owner decisions 2026-12-02 on PR #4704 ("one waitlist path", then "narrow it"): a request to
-- join a wait list goes through public.add_to_waitlist, wherever it starts. The registration
-- wizard's "Join waitlist" hands its lines to the cart, whose checkout files each one here, so
-- there is no second wizard-only filing. submit_show_entries is untouched and keeps filing the
-- wait-list lines of a mixed (payable + waitlist) submission, as before.
--
-- add_to_waitlist, for a caller who is not the show's secretary or a site admin (an exhibitor):
--   * refuses outside the entry window, with online entries off, and for a class that is
--     cancelled, started or finished. The wording is submit_show_entries' (latest definition
--     20261201231700_myk9_2675_entry_window_times.sql), restated, not shared: extracting the
--     rule from submit_show_entries would mean re-creating that 700-line function.
--   * decides capacity through public.evaluate_entry_capacity, the same rule the entry RPC and
--     the paid cart use, under the same locks. Full and taking a wait list: joined (that
--     function writes the row). Room now: refused with HINT 'waitlist_spot_opened' and a
--     sentence naming the class, so a waitlist request never turns into a fee-bearing entry
--     without the exhibitor choosing it. Refused by that rule (no wait list, the dog was
--     withdrawn or pulled, or it waits there for another exhibitor): refused in those words.
--   * writes no enrollment and checks no fee: a wait-list request has neither.
--   * returns the caller's own existing waiting/offered row for the dog unchanged (a retry). A
--     row another exhibitor holds for a co-owned dog is never returned.
--   * cannot reach a class, show or dog its select policies hide: a soft-deleted class or show,
--     a show that is not public, or a soft-deleted dog reads as not found.
-- A cancelled class is refused for everyone (as in submit_show_entries). A secretary's or site
-- admin's call is otherwise unchanged: their mail-in rows still queue whatever the capacity.
--
-- add_to_waitlist becomes SECURITY DEFINER, because evaluate_entry_capacity is service_role
-- only. The caller checks it already made (manager, or the caller's own exhibitor profile and
-- own or co-owned dog) are the same predicates as the waitlist_entries_insert policy
-- (20260622002405_waitlist_join_channel.sql), which did not check handler_id either, so who may
-- write which row is unchanged. A class that does not exist is now refused by name instead of
-- falling through the checks with a NULL show.
--
-- Body of add_to_waitlist from its LATEST definition,
-- 20260629015413_harden_waitlist_idempotency_capacity_helper.sql. Behavioral test:
-- supabase/tests/myk9_2685_one_waitlist_path_test.sql.

CREATE OR REPLACE FUNCTION public.add_to_waitlist(
  p_class_id uuid,
  p_exhibitor_id uuid,
  p_dog_id uuid,
  p_handler_id uuid DEFAULT NULL,
  p_joined_via text DEFAULT 'online'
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
      position,
      joined_via
    )
    VALUES (
      p_class_id,
      p_exhibitor_id,
      p_dog_id,
      p_handler_id,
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

  SELECT *
  INTO new_entry
  FROM public.waitlist_entries
  WHERE id = v_capacity.waitlist_entry_id;

  RETURN new_entry;
END;
$$;

REVOKE ALL ON FUNCTION public.add_to_waitlist(uuid, uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_to_waitlist(uuid, uuid, uuid, uuid, text) TO authenticated, service_role;

COMMENT ON FUNCTION public.add_to_waitlist(uuid, uuid, uuid, uuid, text) IS
  'MYK9-2685/2692: the one wait-list join. For an exhibitor: refuses outside the entry window, with online entries off, and for a cancelled, started or finished class; decides capacity with evaluate_entry_capacity and refuses with HINT waitlist_spot_opened when the class has room now. A secretary''s or site admin''s row queues as before (cancelled classes refused for all). Returns the caller''s existing waiting/offered row unchanged. Soft-deleted or non-public rows read as not found.';
