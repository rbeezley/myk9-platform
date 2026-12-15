-- MYK9-3059: a wait-list size and closing time for the show, enforced by the server.
--
-- AKC Regulations for Scent Work, Chapter 3 Section 20: a club that limits entries may keep a
-- first-in, first-out waiting list, and its premium list must state whether there is one, how many
-- entries it holds, and its closing date and time. Until now the wait list had neither a size nor
-- a closing time of its own.
--
-- What changes
--   1. shows.waitlist_limit (integer, NULL = no size limit, otherwise > 0),
--      shows.waitlist_close_date and waitlist_close_time (same shape as entry_close_date and
--      entry_close_time: a calendar day stored as midnight UTC and a clock time, resolved in the
--      show's zone by private.show_entry_window; NULL date = no separate closing time, the wait list
--      then closes at the entry closing moment, for every channel; NULL time = 23:59).
--   2. public.show_waitlist_state(show_id) returns 'open', 'full' or 'closed' (closed at the earlier of
--      the waitlist closing time and the entry close, so the wait list never outlives entries). Full counts every
--      'waiting' and 'offered' row of the show's live classes. Callable by service_role only.
--   3. public.class_waitlist_switch(class_id) is the old rule of class_allows_waitlist (the class's
--      own switch, else the show's, else false). class_allows_waitlist is now that switch AND an
--      open wait list, so every capacity reader (class_entry_availability, hold_cart_spots, and the
--      wizard, cart and class list that read them) stops offering a wait list that is full or
--      closed. No reader is copied for it.
--   4. evaluate_entry_capacity (every channel: online, organizer, show desk) refuses a NEW wait-list
--      row with denial_reason 'wait list is full' or 'wait list has closed'. A dog already on the
--      list is returned as before, so a retry never fails on the size its own row helped fill.
--      Copied from its LATEST definition, 20261207053300 (MYK9-2846), with only that change.
--   5. add_to_waitlist: the exhibitor's refusal says the wait list is full or closed; a secretary's
--      or site admin's row is held to the same limits and told where to change them. Copied from its
--      LATEST definition, 20261204031700 (MYK9-2753).
--
-- Not changed: the random-draw intake (MYK9-3045) files its leftover rows itself and is not capped
-- here; waitlist_entries still has the direct INSERT policy of 20260622002405 (the app only uses
-- add_to_waitlist and evaluate_entry_capacity). Both are named in the PR.
--
-- Grants: shows has table-level grants and no column ACLs (MYK9-1019), so the new columns read and
-- write exactly like their neighbours. Writes stay governed by the shows UPDATE policy.
--
-- Deploy order: this migration, then the site.

BEGIN;

ALTER TABLE public.shows
  ADD COLUMN IF NOT EXISTS waitlist_limit integer,
  ADD COLUMN IF NOT EXISTS waitlist_close_date timestamptz,
  ADD COLUMN IF NOT EXISTS waitlist_close_time time;

ALTER TABLE public.shows
  DROP CONSTRAINT IF EXISTS shows_waitlist_limit_positive;
ALTER TABLE public.shows
  ADD CONSTRAINT shows_waitlist_limit_positive CHECK (waitlist_limit IS NULL OR waitlist_limit > 0);

COMMENT ON COLUMN public.shows.waitlist_limit IS
  'MYK9-3059: the most entries the show''s wait list holds (waiting and offered rows, all classes). NULL = no size limit.';
COMMENT ON COLUMN public.shows.waitlist_close_date IS
  'MYK9-3059: the day the wait list closes, stored like entry_close_date (midnight UTC of the intended day). NULL = no separate closing time.';
COMMENT ON COLUMN public.shows.waitlist_close_time IS
  'MYK9-3059: the clock time the wait list closes on waitlist_close_date, in the show''s zone. NULL = 23:59.';

CREATE OR REPLACE FUNCTION public.show_waitlist_state(p_show_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_limit integer;
  v_close_date timestamptz;
  v_close_time time;
  v_entry_close_date timestamptz;
  v_entry_close_time time;
  v_closes_at timestamptz;
  v_count integer;
BEGIN
  SELECT s.waitlist_limit, s.waitlist_close_date, s.waitlist_close_time,
         s.entry_close_date, s.entry_close_time
  INTO v_limit, v_close_date, v_close_time, v_entry_close_date, v_entry_close_time
  FROM public.shows s
  WHERE s.id = p_show_id;

  IF NOT FOUND THEN
    RETURN 'open';
  END IF;

  -- No separate waitlist closing time: the wait list ends when entries close, for every channel, as
  -- the settings card and the premium say.
  IF v_close_date IS NULL THEN
    v_close_date := v_entry_close_date;
    v_close_time := v_entry_close_time;
  END IF;

  IF v_close_date IS NOT NULL THEN
    SELECT w.closes_at INTO v_closes_at
    FROM private.show_entry_window(p_show_id, NULL, NULL, v_close_date, v_close_time) w;
    -- The wait list can never outlive entries: a later waitlist time is held to the entry close.
    IF v_entry_close_date IS NOT NULL THEN
      SELECT LEAST(v_closes_at, w2.closes_at) INTO v_closes_at
      FROM private.show_entry_window(p_show_id, NULL, NULL, v_entry_close_date, v_entry_close_time) w2;
    END IF;
    IF v_closes_at IS NOT NULL AND now() >= v_closes_at THEN
      RETURN 'closed';
    END IF;
  END IF;

  IF v_limit IS NOT NULL THEN
    SELECT COUNT(*)::integer INTO v_count
    FROM public.waitlist_entries we
    JOIN public.classes c ON c.id = we.class_id AND c.deleted_at IS NULL
    JOIN public.trials t ON t.id = c.trial_id AND t.deleted_at IS NULL
    WHERE t.show_id = p_show_id
      AND we.status IN ('waiting', 'offered');
    IF v_count >= v_limit THEN
      RETURN 'full';
    END IF;
  END IF;

  RETURN 'open';
END;
$fn$;

COMMENT ON FUNCTION public.show_waitlist_state(uuid) IS
  'MYK9-3059: ''closed'' once now() passes the show''s wait-list closing moment, else ''full'' when the waiting and offered rows of its live classes reach waitlist_limit, else ''open''. SECURITY DEFINER because an exhibitor can read only their own wait-list rows; for the SECURITY DEFINER capacity readers only.';

REVOKE ALL ON FUNCTION public.show_waitlist_state(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.show_waitlist_state(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.class_waitlist_switch(p_class_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT COALESCE(c.allow_waitlist, s.allow_waitlist)
      FROM public.classes c
      JOIN public.trials t ON t.id = c.trial_id
      JOIN public.shows s ON s.id = t.show_id
      WHERE c.id = p_class_id
    ),
    false
  );
$$;

COMMENT ON FUNCTION public.class_waitlist_switch(uuid) IS
  'MYK9-1019 rule, split out by MYK9-3059: the class''s own allow_waitlist when set, else its show''s, else false. Says nothing about whether the show''s wait list has room or is still open; class_allows_waitlist adds that.';

REVOKE ALL ON FUNCTION public.class_waitlist_switch(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.class_waitlist_switch(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.class_allows_waitlist(p_class_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT COALESCE(c.allow_waitlist, s.allow_waitlist)
             AND public.show_waitlist_state(s.id) = 'open'
      FROM public.classes c
      JOIN public.trials t ON t.id = c.trial_id
      JOIN public.shows s ON s.id = t.show_id
      WHERE c.id = p_class_id
    ),
    false
  );
$$;

COMMENT ON FUNCTION public.class_allows_waitlist(uuid) IS
  'MYK9-1019, MYK9-3059: whether a full class takes a NEW wait-list request: its switch (class_waitlist_switch) AND a show wait list that is still open and not full (show_waitlist_state). The one rule the capacity readers use; the client mirror is classAllowsWaitlist() plus the show''s waitlist size and closing time. SECURITY INVOKER, for the SECURITY DEFINER readers only.';

-- Copied from 20261207053300 (MYK9-2846); changes marked MYK9-3059.
CREATE OR REPLACE FUNCTION public.evaluate_entry_capacity(
  p_class_id uuid,
  p_dog_id uuid,
  p_exhibitor_id uuid,
  p_handler_id uuid,
  p_submission_source text,
  p_allow_override boolean DEFAULT false,
  p_handler_name text DEFAULT NULL
)
RETURNS TABLE (
  outcome text,
  waitlist_entry_id uuid,
  waitlist_position integer,
  resolved_show_id uuid,
  resolved_trial_id uuid,
  capacity_override boolean,
  denial_reason text
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_trial_date date;
  v_allow_waitlist boolean;
  v_class_limit integer;
  v_class_count integer;
  v_is_full boolean := false;
  v_judge_id uuid;
  v_judge_capacity record;
  v_available integer;
  v_joined_via text;
  v_existing_waitlist_exhibitor_id uuid;
  v_waitlist_state text;
BEGIN
  IF p_submission_source NOT IN ('self_service', 'organizer', 'show_desk') THEN
    RAISE EXCEPTION 'invalid submission source: %', p_submission_source
      USING ERRCODE = '22023';
  END IF;

  SELECT c.trial_id, t.show_id, t.date, public.class_waitlist_switch(c.id), c.max_entries
  INTO resolved_trial_id, resolved_show_id, v_trial_date, v_allow_waitlist, v_class_limit
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  WHERE c.id = p_class_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'class % not found', p_class_id
      USING ERRCODE = 'P0002';
  END IF;

  -- One common first lock prevents two submit_show_entries batches from taking
  -- different class/judge locks in opposite order. Existing single-entry and
  -- waitlist promotion paths still coordinate on the exact class/judge locks.
  PERFORM pg_advisory_xact_lock(
    hashtext('showcapacity:' || resolved_show_id::text)
  );
  PERFORM pg_advisory_xact_lock(hashtext(p_class_id::text));

  -- MYK9-980 (from MYK9-982): an exhibitor cannot enter a class online again
  -- after the dog was withdrawn or pulled from it. Staff and staff-only
  -- sources are exempt; a row still awaiting payment keeps the line, as the
  -- cart's reconciliation does. Checked before capacity, so a full class with
  -- a wait list cannot wait-list the dog either. See the migration header.
  IF p_submission_source = 'self_service'
     AND NOT COALESCE(p_allow_override, false)
     AND EXISTS (
       SELECT 1
       FROM public.entries e
       WHERE e.dog_id = p_dog_id
         AND e.class_id = p_class_id
         AND e.deleted_at IS NULL
         -- = ANY rather than an IN list: classEntryAvailabilityParity.test.ts
         -- reads this body's only IN list over entry_status as the capacity
         -- count, and this list is not one.
         AND (
           e.entry_status = ANY (ARRAY['withdrawn', 'cancelled', 'scratched'])
           OR e.check_in_status = 'pulled'
         )
     )
     AND NOT EXISTS (
       SELECT 1
       FROM public.entries e
       WHERE e.dog_id = p_dog_id
         AND e.class_id = p_class_id
         AND e.deleted_at IS NULL
         AND e.payment_status = 'pending'
     ) THEN
    outcome := 'denied';
    waitlist_entry_id := NULL;
    waitlist_position := NULL;
    capacity_override := false;
    denial_reason := 'dog was withdrawn or pulled from this class';
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT COUNT(*)::integer
  INTO v_class_count
  FROM public.entries e
  WHERE e.class_id = p_class_id
    AND e.entry_status IN (
      'submitted', 'paid', 'confirmed', 'checked-in', 'competing', 'in-ring', 'pending-payment', 'move-up-requested',
      'waitlisted'
    )
    AND e.deleted_at IS NULL;

  -- MYK9-1012: a spot a cart holds at Pay is taken until the hold ends. The
  -- line being fulfilled released its own hold first (fulfill_cart_line).
  v_class_count := v_class_count + public.held_spot_count(ARRAY[p_class_id]);

  IF COALESCE(v_class_limit, 0) > 0 AND v_class_count >= v_class_limit THEN
    v_is_full := true;
  END IF;

  FOR v_judge_id IN
    SELECT DISTINCT ja.person_id
    FROM public.judge_assignments ja
    WHERE ja.class_id = p_class_id
      AND ja.show_id = resolved_show_id
      AND ja.status = 'confirmed'
      AND ja.person_id IS NOT NULL
    ORDER BY ja.person_id
  LOOP
    PERFORM pg_advisory_xact_lock(
      hashtext('judgeday:' || v_judge_id::text || ':' || v_trial_date::text)
    );

    SELECT *
    INTO v_judge_capacity
    FROM public.get_judge_day_capacity_live(v_judge_id, resolved_show_id, v_trial_date)
    LIMIT 1;

    IF p_submission_source = 'self_service' THEN
      v_available := COALESCE(v_judge_capacity.available_spots, 0);
    ELSE
      -- Organizer-entered rows consume the physical pool, including the
      -- portion reserved away from self-service online entry.
      v_available := GREATEST(
        0,
        COALESCE(v_judge_capacity.capacity, 0)
          - COALESCE(v_judge_capacity.confirmed_count, 0)
      );
    END IF;

    IF v_available <= 0 THEN
      v_is_full := true;
    END IF;
  END LOOP;

  IF NOT v_is_full THEN
    outcome := 'available';
    waitlist_entry_id := NULL;
    waitlist_position := NULL;
    capacity_override := false;
    denial_reason := NULL;
    RETURN NEXT;
    RETURN;
  END IF;

  IF p_submission_source = 'show_desk' AND p_allow_override THEN
    outcome := 'available';
    waitlist_entry_id := NULL;
    waitlist_position := NULL;
    capacity_override := true;
    denial_reason := NULL;
    RETURN NEXT;
    RETURN;
  END IF;

  IF NOT v_allow_waitlist OR p_exhibitor_id IS NULL THEN
    outcome := 'denied';
    waitlist_entry_id := NULL;
    waitlist_position := NULL;
    capacity_override := false;
    denial_reason := NULL;
    RETURN NEXT;
    RETURN;
  END IF;

  -- Look up any ACTIVE wait-list row for this class+dog regardless of
  -- owner (the unique index waitlist_entries_active_class_dog_key allows
  -- at most one). Only reuse it when it belongs to the requesting
  -- exhibitor; a different exhibitor's active row must not be silently
  -- reported as "this requester is waitlisted" — that would misattribute
  -- offers/notifications that still target the original exhibitor.
  SELECT we.id, we.position, we.exhibitor_id
  INTO waitlist_entry_id, waitlist_position, v_existing_waitlist_exhibitor_id
  FROM public.waitlist_entries we
  WHERE we.class_id = p_class_id
    AND we.dog_id = p_dog_id
    AND we.status IN ('waiting', 'offered')
  ORDER BY we.position NULLS LAST, we.created_at
  LIMIT 1;

  IF FOUND THEN
    IF v_existing_waitlist_exhibitor_id IS NOT DISTINCT FROM p_exhibitor_id THEN
      outcome := 'waitlisted';
      capacity_override := false;
      denial_reason := NULL;
      RETURN NEXT;
      RETURN;
    ELSE
      outcome := 'denied';
      waitlist_entry_id := NULL;
      waitlist_position := NULL;
      capacity_override := false;
      denial_reason := 'dog already on this class wait list for a different exhibitor';
      RETURN NEXT;
      RETURN;
    END IF;
  END IF;

  -- MYK9-3059: the show's wait list takes no new row once it is full or past its
  -- closing time. Read AFTER the existing-row lookup above, so a dog already on the
  -- list is never refused by the size its own row helped fill. The show lock taken
  -- at the top serializes the count.
  v_waitlist_state := public.show_waitlist_state(resolved_show_id);
  IF v_waitlist_state <> 'open' THEN
    outcome := 'denied';
    waitlist_entry_id := NULL;
    waitlist_position := NULL;
    capacity_override := false;
    denial_reason := CASE v_waitlist_state
      WHEN 'full' THEN 'wait list is full'
      ELSE 'wait list has closed'
    END;
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT COALESCE(MAX(we.position), 0) + 1
  INTO waitlist_position
  FROM public.waitlist_entries we
  WHERE we.class_id = p_class_id
    AND we.status = 'waiting';

  v_joined_via := CASE
    WHEN p_submission_source = 'self_service' THEN 'online'
    ELSE 'mail_in'
  END;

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
    -- MYK9-2753: the typed name is written when the row is created, never onto a reused row.
    NULLIF(btrim(p_handler_name), ''),
    waitlist_position,
    v_joined_via
  )
  ON CONFLICT (class_id, dog_id) WHERE status IN ('waiting', 'offered')
  DO NOTHING
  RETURNING id, position INTO waitlist_entry_id, waitlist_position;

  IF waitlist_entry_id IS NULL THEN
    -- Lost the race to a concurrent insert. Re-check ownership of the row
    -- that won, same exhibitor-aware logic as above.
    SELECT we.id, we.position, we.exhibitor_id
    INTO waitlist_entry_id, waitlist_position, v_existing_waitlist_exhibitor_id
    FROM public.waitlist_entries we
    WHERE we.class_id = p_class_id
      AND we.dog_id = p_dog_id
      AND we.status IN ('waiting', 'offered')
    ORDER BY we.position NULLS LAST, we.created_at
    LIMIT 1;

    IF FOUND AND v_existing_waitlist_exhibitor_id IS DISTINCT FROM p_exhibitor_id THEN
      outcome := 'denied';
      waitlist_entry_id := NULL;
      waitlist_position := NULL;
      capacity_override := false;
      denial_reason := 'dog already on this class wait list for a different exhibitor';
      RETURN NEXT;
      RETURN;
    END IF;
  END IF;

  outcome := 'waitlisted';
  capacity_override := false;
  denial_reason := NULL;
  RETURN NEXT;
END;
$$;

-- Copied from 20261204031700 (MYK9-2753), its latest definition; changes marked MYK9-3059.
CREATE OR REPLACE FUNCTION public.add_to_waitlist(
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
  v_waitlist_state text;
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
    -- MYK9-3059: not past the show's wait-list size or closing time. Both are the secretary's
    -- own settings, so the refusal says where to change them.
    PERFORM pg_advisory_xact_lock(hashtext('showcapacity:' || v_show_id::text));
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

    v_waitlist_state := public.show_waitlist_state(v_show_id);
    IF v_waitlist_state = 'full' THEN
      RAISE EXCEPTION 'The waitlist is full. Raise the waitlist size in Waitlist settings to add this dog: %', v_class_label
        USING ERRCODE = '42501';
    ELSIF v_waitlist_state = 'closed' THEN
      RAISE EXCEPTION 'The waitlist has closed (it ends no later than entries do). Add this dog as a late entry instead: %', v_class_label
        USING ERRCODE = '42501';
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
    p_class_id, p_dog_id, p_exhibitor_id, p_handler_id, 'self_service', false,
    -- MYK9-2753: the name goes on the row when it is created; a reused row keeps its own.
    v_handler_name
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
    ELSIF v_capacity.denial_reason = 'wait list is full' THEN
      RAISE EXCEPTION 'The waitlist for this show is full: %', v_class_label
        USING ERRCODE = '42501';
    ELSIF v_capacity.denial_reason = 'wait list has closed' THEN
      RAISE EXCEPTION 'The waitlist for this show has closed: %', v_class_label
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

-- Grant decisions, restated as migrationGrantDecisionContract requires. Each is what the function
-- already had (service_role for the internal readers; add_to_waitlist is the exhibitor's join).
REVOKE ALL ON FUNCTION public.class_allows_waitlist(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.class_allows_waitlist(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.evaluate_entry_capacity(uuid, uuid, uuid, uuid, text, boolean, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evaluate_entry_capacity(uuid, uuid, uuid, uuid, text, boolean, text)
  TO service_role;
REVOKE ALL ON FUNCTION public.add_to_waitlist(uuid, uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_to_waitlist(uuid, uuid, uuid, uuid, text, text) TO authenticated, service_role;

COMMIT;
