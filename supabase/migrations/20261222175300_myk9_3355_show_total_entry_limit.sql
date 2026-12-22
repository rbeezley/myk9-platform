-- MYK9-3355: the server enforces a show's total entry limit (shows.max_total_entries).
--
-- A secretary can set "Max Total Entries" for a show, and the premium and public show page state it,
-- but nothing enforced it: evaluate_entry_capacity never read the column. Owner decision
-- (2026-12-22, "Treat it like a full class"): a show at its total is full for every class in it,
-- exactly as a full class is. A new entry joins the class's wait list when the class allows one,
-- otherwise it is refused; the show desk may still override.
--
-- What counts toward the total: every live entry the class count already counts (the same nine
-- seat-holding statuses), in every class of every day of the show that is not deleted, plus the
-- unexpired spots carts hold at Pay (MYK9-1012).
--
-- What changes
--   1. public.show_entry_total_remaining(show_id, exclude_auth_user_id, count_holds): the show's
--      entry spots left, or NULL when it has no limit; public.show_entry_total_reached(...) is
--      "remaining <= 0". SECURITY INVOKER, service_role only, for the SECURITY DEFINER readers
--      below. The one place the show total is counted.
--   2. evaluate_entry_capacity (every channel: online submit, paid cart holds and fulfilment,
--      organizer entry, show desk, wait-list joins, move-up) treats the class as full when the
--      show total is reached. Read under the show lock it already takes first, so two entries
--      cannot both take the last spot. A move-up marks its source 'moved' before asking, so a
--      move never counts twice. Copied from its LATEST definition, 20261215043300 (MYK9-3059).
--   3. class_entry_availability reports class_full for every class of a show at its total, so the
--      wizard, the cart and the class list (get_show_class_availability,
--      get_show_class_judge_day_availability, reconcile_cart_closed_classes) stop offering an
--      entry the submit would refuse. Holds follow the caller's own arguments, as for the class
--      count. Return type unchanged. Copied from its LATEST definition, 20261207053300 (MYK9-2846).
--   4. get_show_class_judge_day_availability (the cart's read) adds show_remaining, the show's
--      spots left (NULL = no limit), so the cart can share one show budget across its lines and
--      hold back the lines past it before Pay. A new column, so DROP and CREATE, with its grants
--      and comment restated. Copied from its LATEST definition, 20261005031700 (MYK9-1012).
--   5. Wait-list offers are serialized with entries on the show lock, in evaluate_entry_capacity's
--      order (show, then class): promote_waitlist_entry_internal and
--      promote_waitlist_entry_from_cron take the show's capacity lock before the row and class
--      locks, and the entry draw (private.run_entry_draw_seeded_inner) takes it before its draw
--      and class locks. promote_waitlist_entry_internal refuses an offer with 'Class is full'
--      while the show is at its total; the draw and the automatic offer already read those words
--      as "no seat now". Copied from their LATEST definitions: 20261207053300 (MYK9-2846),
--      20261004224300 (MYK9-1003) and 20261215195700 (MYK9-3091).
--   6. request_own_entry_class_change judges the target class on its OWN limit (and its judge's
--      day, unchanged): a class change moves an entry that already holds a show spot, so a show
--      at its total does not refuse it. Copied from its LATEST definition, 20261201231700
--      (MYK9-2675).
--
-- denial_reason is unchanged (NULL, "full"), so every client message and the cart's
-- "just filled" path read a show at its total as a full class.
--
-- No table, column or table grant changes. Deploy order: this migration, then the site (the cart
-- reads show_remaining; before the migration it is absent and the cart behaves as today).

BEGIN;

CREATE OR REPLACE FUNCTION public.show_entry_total_remaining(
  p_show_id uuid,
  p_exclude_auth_user_id uuid DEFAULT NULL,
  p_count_holds boolean DEFAULT true
)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH show_limit AS (
    SELECT s.max_total_entries AS max_total
    FROM public.shows s
    WHERE s.id = p_show_id
      AND s.max_total_entries > 0
  ),
  show_classes AS (
    SELECT c.id
    FROM public.classes c
    JOIN public.trials t ON t.id = c.trial_id
    WHERE t.show_id = p_show_id
      AND c.deleted_at IS NULL
      AND t.deleted_at IS NULL
  )
  SELECT GREATEST(
    0,
    sl.max_total
      - (
          SELECT COUNT(*)::integer
          FROM public.entries e
          WHERE e.class_id = ANY (ARRAY(SELECT sc.id FROM show_classes sc))
            AND e.entry_status IN (
              'submitted', 'paid', 'confirmed', 'checked-in', 'competing', 'in-ring', 'pending-payment', 'move-up-requested',
              'waitlisted'
            )
            AND e.deleted_at IS NULL
        )
      - CASE
          WHEN p_count_holds THEN public.held_spot_count(
            ARRAY(SELECT sc.id FROM show_classes sc), p_exclude_auth_user_id
          )
          ELSE 0
        END
  )
  FROM show_limit sl;
$$;

COMMENT ON FUNCTION public.show_entry_total_remaining(uuid, uuid, boolean) IS
  'MYK9-3355: the show''s entry spots left under its total entry limit (shows.max_total_entries > 0), '
  'never below 0, or NULL when it has no limit. Taken = live entries in the capacity statuses across '
  'every non-deleted class and day, plus unexpired cart holds (optionally leaving out one account''s, '
  'or none when p_count_holds is false). The one count of the show total. SECURITY INVOKER, for the '
  'SECURITY DEFINER readers only.';

REVOKE ALL ON FUNCTION public.show_entry_total_remaining(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.show_entry_total_remaining(uuid, uuid, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.show_entry_total_reached(
  p_show_id uuid,
  p_exclude_auth_user_id uuid DEFAULT NULL,
  p_count_holds boolean DEFAULT true
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT COALESCE(
    public.show_entry_total_remaining(p_show_id, p_exclude_auth_user_id, p_count_holds) <= 0,
    false
  );
$$;

COMMENT ON FUNCTION public.show_entry_total_reached(uuid, uuid, boolean) IS
  'MYK9-3355: true when the show has a total entry limit and show_entry_total_remaining is 0. '
  'evaluate_entry_capacity, class_entry_availability and promote_waitlist_entry_internal read it. '
  'SECURITY INVOKER, for the SECURITY DEFINER readers only.';

REVOKE ALL ON FUNCTION public.show_entry_total_reached(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.show_entry_total_reached(uuid, uuid, boolean) TO service_role;

-- Copied from 20261215043300 (MYK9-3059); the change is marked MYK9-3355.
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

  -- MYK9-3355: a show at its total entry limit (shows.max_total_entries) is full for every
  -- class in it, exactly as a full class is: the show desk may override, a wait list takes
  -- the request when the class allows one, otherwise the request is refused. The show lock
  -- taken at the top serializes this count across every class of the show.
  IF NOT v_is_full AND public.show_entry_total_reached(resolved_show_id) THEN
    v_is_full := true;
  END IF;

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

-- Copied from 20261207053300 (MYK9-2846); the change is marked MYK9-3355.
CREATE OR REPLACE FUNCTION public.class_entry_availability(
  p_class_ids uuid[],
  p_exclude_auth_user_id uuid DEFAULT NULL,
  p_count_holds boolean DEFAULT true
)
RETURNS TABLE (
  class_id uuid,
  entry_count integer,
  waitlist_count integer,
  has_started boolean,
  class_full boolean,
  judge_id uuid,
  judge_day_available integer,
  judge_day_full boolean,
  allow_waitlist boolean,
  self_service_block text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH requested AS (
    SELECT
      c.id,
      c.status,
      c.max_entries,
      public.class_allows_waitlist(c.id) AS allow_waitlist,
      t.show_id,
      t.date AS trial_date
    FROM public.classes c
    JOIN public.trials t ON t.id = c.trial_id
    WHERE c.id = ANY (p_class_ids)
  ),
  -- MYK9-3355: whether each requested class's show is at its total entry limit, read once per show.
  show_total AS (
    SELECT
      shows_requested.show_id,
      public.show_entry_total_reached(
        shows_requested.show_id, p_exclude_auth_user_id, p_count_holds
      ) AS reached
    FROM (SELECT DISTINCT r.show_id FROM requested r) shows_requested
  ),
  counted AS (
    SELECT
      r.*,
      (
        SELECT COUNT(*)::integer
        FROM public.entries e
        WHERE e.class_id = r.id
          AND e.entry_status IN (
            'submitted', 'paid', 'confirmed', 'checked-in', 'competing', 'in-ring', 'pending-payment', 'move-up-requested',
            'waitlisted'
          )
          AND e.deleted_at IS NULL
      )
      -- MYK9-1012: a spot a cart holds at Pay is taken until the hold ends.
      + CASE
          WHEN p_count_holds THEN public.held_spot_count(ARRAY[r.id], p_exclude_auth_user_id)
          ELSE 0
        END AS entry_count,
      (
        SELECT COUNT(*)::integer
        FROM public.waitlist_entries we
        WHERE we.class_id = r.id
          AND we.status = 'waiting'
      ) AS waitlist_count,
      EXISTS (
        SELECT 1
        FROM public.entries e
        WHERE e.class_id = r.id
          AND e.deleted_at IS NULL
          AND (e.is_in_ring IS TRUE OR e.is_scored IS TRUE)
      ) AS has_started
    FROM requested r
  ),
  tightest_judge_day AS (
    SELECT DISTINCT ON (d.class_id)
      d.class_id,
      d.judge_id AS person_id,
      d.day_remaining AS available
    FROM public.class_judge_day_capacity(p_class_ids, p_exclude_auth_user_id, p_count_holds) d
    ORDER BY d.class_id, d.day_remaining, d.judge_id
  ),
  decided AS (
    SELECT
      c.id,
      c.status,
      c.entry_count,
      c.waitlist_count,
      c.has_started,
      c.allow_waitlist,
      -- MYK9-3355: a show at its total entry limit makes every class in it full.
      (
        (COALESCE(c.max_entries, 0) > 0 AND c.entry_count >= c.max_entries)
        OR COALESCE(st.reached, false)
      ) AS class_full,
      tj.person_id AS judge_id,
      tj.available AS judge_day_available,
      COALESCE(tj.available <= 0, false) AS judge_day_full
    FROM counted c
    LEFT JOIN tightest_judge_day tj ON tj.class_id = c.id
    LEFT JOIN show_total st ON st.show_id = c.show_id
  )
  SELECT
    d.id,
    d.entry_count,
    d.waitlist_count,
    d.has_started,
    d.class_full,
    d.judge_id,
    d.judge_day_available,
    d.judge_day_full,
    d.allow_waitlist,
    CASE
      WHEN d.status = 'cancelled' THEN 'cancelled'
      WHEN d.status = 'in_progress' OR d.has_started THEN 'started'
      WHEN d.status = 'completed' THEN 'finished'
      WHEN (d.class_full OR d.judge_day_full) AND NOT d.allow_waitlist THEN 'full'
      ELSE NULL
    END
  FROM decided d;
$$;

-- Copied from 20261005031700 (MYK9-1012); the change is marked MYK9-3355. A new column in the
-- returned table cannot be added by CREATE OR REPLACE.
DROP FUNCTION IF EXISTS public.get_show_class_judge_day_availability(uuid);

CREATE OR REPLACE FUNCTION public.get_show_class_judge_day_availability(p_show_id uuid)
RETURNS TABLE (
  class_id uuid,
  class_max_entries integer,
  class_entry_count integer,
  class_remaining integer,
  class_full boolean,
  allow_waitlist boolean,
  self_service_block text,
  judge_id uuid,
  show_date date,
  day_capacity integer,
  day_taken integer,
  day_mail_in_reserved integer,
  day_remaining integer,
  show_remaining integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- The visibility gate is get_show_class_availability's, verbatim: a
  -- non-deleted show that is publicly visible, or a site admin, a show manager
  -- or a show official. A show the caller cannot see returns no rows, which the
  -- cart reports as unreadable, never as open.
  WITH show_classes AS (
    SELECT c.id, c.max_entries
    FROM public.classes c
    JOIN public.trials t ON t.id = c.trial_id
    WHERE t.show_id = p_show_id
      AND EXISTS (
        SELECT 1
        FROM public.shows s
        WHERE s.id = p_show_id
          AND s.deleted_at IS NULL
          AND (
            s.status = ANY (ARRAY['published', 'upcoming', 'in_progress', 'completed'])
            OR public.is_site_admin()
            OR public.can_manage_show(p_show_id)
            OR public.is_show_official(p_show_id)
          )
      )
  )
  SELECT
    a.class_id,
    sc.max_entries,
    a.entry_count,
    -- The spots class_full is decided on: NULL when the class has no limit
    -- (COALESCE(max_entries, 0) = 0), as evaluate_entry_capacity reads it.
    CASE
      WHEN COALESCE(sc.max_entries, 0) > 0 THEN GREATEST(0, sc.max_entries - a.entry_count)
    END,
    a.class_full,
    a.allow_waitlist,
    a.self_service_block,
    d.judge_id,
    d.show_date,
    d.day_capacity,
    d.day_taken,
    d.day_mail_in_reserved,
    d.day_remaining,
    -- MYK9-3355: the show's entry spots left (NULL when the show has no total limit), shared by
    -- every class; the same on every row. The caller's own cart holds are left out, as above.
    st.show_remaining
  FROM public.class_entry_availability(ARRAY(SELECT id FROM show_classes), auth.uid()) a
  JOIN show_classes sc ON sc.id = a.class_id
  LEFT JOIN public.class_judge_day_capacity(ARRAY(SELECT id FROM show_classes), auth.uid()) d
    ON d.class_id = a.class_id
  CROSS JOIN (
    SELECT public.show_entry_total_remaining(p_show_id, auth.uid()) AS show_remaining
  ) st;
$$;

COMMENT ON FUNCTION public.get_show_class_judge_day_availability(uuid) IS
  'MYK9-753: the cart''s capacity read. One row per (class, confirmed judge day) with that '
  'day''s real self-service remaining spots, plus the class''s count, remaining spots and '
  'self_service_block verdict; a class with no confirmed judge has one row with NULL day '
  'columns. Counts and flags only, gated like get_show_class_availability. MYK9-1012: held '
  'spots count as taken, except the caller''s own. MYK9-3355: show_remaining is the show''s '
  'spots left under its total entry limit (NULL = no limit), the same on every row.';

REVOKE ALL ON FUNCTION public.get_show_class_judge_day_availability(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_show_class_judge_day_availability(uuid)
  TO authenticated, service_role;

-- Copied from 20261207053300 (MYK9-2846); the changes are marked MYK9-3355.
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
  v_lock_show_id uuid;
BEGIN
  -- MYK9-3355: the show's capacity lock comes FIRST, as in evaluate_entry_capacity (show, then
  -- class), so the show-total check below is serialized with every entry and every other offer
  -- in the show. The row's class never changes, so the show is read before any lock is held.
  SELECT t.show_id
  INTO v_lock_show_id
  FROM public.waitlist_entries we
  JOIN public.classes c ON c.id = we.class_id
  JOIN public.trials t ON t.id = c.trial_id
  WHERE we.id = p_waitlist_entry_id;
  IF v_lock_show_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('showcapacity:' || v_lock_show_id::text));
  END IF;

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
      AND e.entry_status IN ('submitted', 'paid', 'confirmed', 'checked-in', 'competing', 'in-ring', 'pending-payment', 'move-up-requested', 'waitlisted')
      AND e.deleted_at IS NULL;

    -- MYK9-1012: a spot a cart holds at Pay is taken until the hold ends.
    v_class_entry_count := v_class_entry_count + public.held_spot_count(ARRAY[v_wl.class_id]);

    IF v_class_entry_count >= v_class_limit THEN
      RAISE EXCEPTION 'Class is full';
    END IF;
  END IF;

  -- MYK9-3355: a show at its total entry limit is full for every class, so the offer is refused
  -- with the class's own words: the entry draw and the automatic offer read 'Class is full' as
  -- "no seat now" and keep the row waiting. Counted under the show lock taken first above.
  IF public.show_entry_total_reached(v_show_id) THEN
    RAISE EXCEPTION 'Class is full';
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

-- Copied from 20261004224300 (MYK9-1003); the change is marked MYK9-3355.
CREATE OR REPLACE FUNCTION public.promote_waitlist_entry_from_cron(
  p_waitlist_entry_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_wl public.waitlist_entries%ROWTYPE;
  v_auto_offer boolean;
  v_new_entry_id uuid;
  v_lock_show_id uuid;
BEGIN
  -- promote_waitlist_entry_internal's own lock order (MYK9-3355): the show's capacity lock, then
  -- the row, then the class. The row's class never changes, so its show is read before any lock.
  SELECT t.show_id
  INTO v_lock_show_id
  FROM public.waitlist_entries we
  JOIN public.classes c ON c.id = we.class_id
  JOIN public.trials t ON t.id = c.trial_id
  WHERE we.id = p_waitlist_entry_id;
  IF v_lock_show_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('showcapacity:' || v_lock_show_id::text));
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_waitlist_entry_id::text));

  SELECT *
  INTO v_wl
  FROM public.waitlist_entries
  WHERE id = p_waitlist_entry_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_wl.status IS DISTINCT FROM 'waiting'
     OR v_wl.joined_via = 'mail_in' THEN
    RETURN NULL;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_wl.class_id::text));

  SELECT s.waitlist_auto_offer
  INTO v_auto_offer
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  JOIN public.shows s ON s.id = t.show_id
  WHERE c.id = v_wl.class_id;

  -- The secretary turned automatic offers off for this show.
  IF NOT coalesce(v_auto_offer, false) THEN
    RETURN NULL;
  END IF;

  -- Never ask anyone to pay for a trial that is over.
  IF public.waitlist_class_trial_has_passed(v_wl.class_id) THEN
    RETURN NULL;
  END IF;

  -- At most one open offer per class from the system; read under the class
  -- lock, so a manual offer that committed first is seen here.
  IF EXISTS (
    SELECT 1
    FROM public.waitlist_entries o
    WHERE o.class_id = v_wl.class_id
      AND o.status = 'offered'
  ) THEN
    RETURN NULL;
  END IF;

  -- Only the dog first in line.
  IF EXISTS (
    SELECT 1
    FROM public.waitlist_entries w
    WHERE w.class_id = v_wl.class_id
      AND w.status = 'waiting'
      AND w.position < v_wl.position
  ) THEN
    RETURN NULL;
  END IF;

  BEGIN
    v_new_entry_id := public.promote_waitlist_entry_internal(p_waitlist_entry_id, NULL);
  EXCEPTION WHEN raise_exception THEN
    -- No free seat this tick. Anything else is a real failure and propagates.
    IF SQLERRM IN ('Class is full', 'Judge-day capacity is full') THEN
      RETURN NULL;
    END IF;
    RAISE;
  END;

  -- Telling people never blocks the offer itself: the offer, its email and
  -- its push (trg_waitlist_offer_notification) stand even if this fails.
  BEGIN
    PERFORM public.notify_waitlist_auto_offer(p_waitlist_entry_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'waitlist auto-offer notice failed for % (SQLSTATE %)',
      p_waitlist_entry_id, SQLSTATE;
  END;

  RETURN v_new_entry_id;
END;
$$;

-- Copied from 20261215195700 (MYK9-3091); the change is marked MYK9-3355.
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

  -- MYK9-3355: the show's capacity lock before the draw lock and before any class lock, so the
  -- offers below (promote_waitlist_entry_internal takes it first too) are serialized with every
  -- entry in the show, in evaluate_entry_capacity's order (show, then class).
  PERFORM pg_advisory_xact_lock(pg_catalog.hashtext('showcapacity:' || p_show_id::text));
  PERFORM pg_advisory_xact_lock(pg_catalog.hashtext('entry_draw:' || p_show_id::text));

  -- MYK9-3073: the show's wait-list size. NULL = no cap. The closing time is not read: drawn leftovers
  -- are the draw period's entries and always get their place in line (MYK9-3091: the draw may now run
  -- before entries close), so it is the size that limits leftovers.
  SELECT s.waitlist_limit INTO v_limit FROM public.shows s WHERE s.id = p_show_id;

  IF v_method <> 'random_draw' THEN
    RAISE EXCEPTION 'This show does not use a random draw' USING ERRCODE = '55000';
  END IF;

  -- Not a draft, cancelled or finished show: offers there would charge for a show that is not happening.
  IF v_show_status IS NULL OR v_show_status NOT IN ('published', 'upcoming') THEN
    RAISE EXCEPTION 'The draw can only run for a published show that has not started' USING ERRCODE = '55000';
  END IF;

  -- MYK9-3091: the draw may run once the draw period has ended (the earlier of the show's draw period end
  -- and the entry close), even while entries are still open; later entries are first received.
  v_closes := private.show_draw_closes_at(p_show_id);
  IF v_closes IS NULL OR pg_catalog.now() < v_closes THEN
    RAISE EXCEPTION 'The draw period is still open: run the draw after it ends' USING ERRCODE = '55000';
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

-- Copied from 20261201231700 (MYK9-2675); the change is marked MYK9-3355.
CREATE OR REPLACE FUNCTION public.request_own_entry_class_change(
  p_entry_id uuid,
  p_target_class_id uuid,
  p_reason text,
  p_expected_version integer DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_person_id uuid;
  v_show_id uuid;
  v_dog_id uuid;
  v_handler_id uuid;
  v_class_id uuid;
  v_entry_status text;
  v_deleted_at timestamptz;
  v_check_in_status text;
  v_is_in_ring boolean;
  v_is_scored boolean;
  v_current_version integer;
  v_is_owner boolean;
  v_reason text;
  v_show_finished boolean;
  v_entries_closed boolean;
  v_allow_after_close boolean;
  v_allow_same_day boolean;
  v_source_trial_id uuid;
  v_source_trial_date date;
  v_target_trial_id uuid;
  v_target_trial_date date;
  v_target_show_id uuid;
  v_target_class_status text;
  v_target_max_entries integer;
  v_avail record;
  v_judge_day_full boolean;
  v_updated_id uuid;
  v_new_version integer;
  -- A request is made by an ACCEPTED entry that has not been to the ring.
  -- Pending-acceptance entries are refused the same way move_up_entry refuses
  -- them (MYK9-980), and 'confirmed' is also what a decline restores, so a
  -- taken-back or declined request always returns the entry to where it was.
  v_pre_show_check_in constant text[] := ARRAY['no-status'];
BEGIN
  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  IF v_reason IS NULL OR v_reason NOT IN ('finished_level', 'wrong_level', 'wrong_section') THEN
    RAISE EXCEPTION 'request_own_entry_class_change: p_reason must be finished_level, wrong_level or wrong_section'
      USING errcode = '22023';
  END IF;

  SELECT e.show_id, e.dog_id, e.handler_id, e.class_id, e.entry_status,
         e.deleted_at, e.check_in_status, coalesce(e.is_in_ring, false),
         coalesce(e.is_scored, false), e.version
    INTO v_show_id, v_dog_id, v_handler_id, v_class_id, v_entry_status,
         v_deleted_at, v_check_in_status, v_is_in_ring,
         v_is_scored, v_current_version
    FROM public.entries e
   WHERE e.id = p_entry_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entry % not found', p_entry_id USING errcode = 'P0002';
  END IF;

  -- Owner tier only: the same scope entries_select grants an exhibitor over
  -- their own row (listed handler, dog owner, dog co-owner). A secretary who is
  -- not also the owner has her own Change class and is refused here, so this
  -- function can never be used to ask on someone else's behalf. An anon or
  -- ringside-passcode session resolves to no person and is refused too.
  SELECT p.id
    INTO v_caller_person_id
    FROM public.people p
   WHERE p.auth_user_id = (SELECT auth.uid())
   LIMIT 1;

  v_is_owner := v_caller_person_id IS NOT NULL AND (
    coalesce(v_handler_id = v_caller_person_id, false)
    OR EXISTS (
      SELECT 1 FROM public.dogs d
       WHERE d.id = v_dog_id
         AND (d.owner_id = v_caller_person_id OR d.co_owner_id = v_caller_person_id)
    )
  );

  IF v_is_owner IS NOT TRUE THEN
    RAISE EXCEPTION 'Not authorized to request a class change for entry %', p_entry_id
      USING errcode = '42501';
  END IF;

  IF v_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Entry % has been removed', p_entry_id USING errcode = '42501';
  END IF;

  -- Same definition of "finished" as withdraw_own_entry (MYK9-778).
  SELECT coalesce(
           s.status = 'completed'
           OR (now() AT TIME ZONE w.tz)::date
              > (coalesce(s.end_date, s.start_date) AT TIME ZONE 'UTC')::date,
           false),
         -- MYK9-2675: entries are closed once now() has reached the closing moment
         -- (the closing time on entry_close_date, plus its minute, in the show's
         -- zone; private.show_entry_window). No close date: not closed.
         coalesce(w.closes_at IS NOT NULL AND now() >= w.closes_at, false),
         s.allow_class_changes_after_close,
         s.allow_same_day_move_ups
    INTO v_show_finished, v_entries_closed, v_allow_after_close, v_allow_same_day
    FROM public.shows s
    LEFT JOIN LATERAL private.show_entry_window(
           s.id, s.entry_open_date, s.entry_open_time,
           s.entry_close_date, s.entry_close_time) w ON true
   WHERE s.id = v_show_id;

  IF coalesce(v_show_finished, false) THEN
    RAISE EXCEPTION 'Entry % cannot change class: the show has finished', p_entry_id
      USING errcode = 'MK006';
  END IF;

  -- The show's switch. Before entries close it does not apply.
  IF v_entries_closed AND v_allow_after_close IS NOT TRUE THEN
    RAISE EXCEPTION 'This show does not take class change requests after entries close.'
      USING errcode = '22023', hint = 'class_changes_not_allowed';
  END IF;

  IF coalesce(v_entry_status, '') = 'move-up-requested' THEN
    RAISE EXCEPTION 'This entry already has a class change request. Take it back before asking again.'
      USING errcode = '22023', hint = 'request_already_open';
  END IF;

  IF coalesce(v_entry_status, '') <> 'confirmed' THEN
    RAISE EXCEPTION 'Entry % cannot ask for a class change from status %', p_entry_id, v_entry_status
      USING errcode = '22023', hint = 'entry_not_accepted';
  END IF;

  IF v_is_scored
     OR v_is_in_ring
     OR (v_check_in_status IS NOT NULL AND NOT (v_check_in_status = ANY (v_pre_show_check_in))) THEN
    RAISE EXCEPTION 'Entry % has already started at the show and cannot change class', p_entry_id
      USING errcode = '22023', hint = 'entry_started';
  END IF;

  -- The class asked for: same show, still there, and not the class the dog is in.
  SELECT t.show_id, c.status, t.id, t.date
    INTO v_target_show_id, v_target_class_status, v_target_trial_id, v_target_trial_date
    FROM public.classes c
    JOIN public.trials t ON t.id = c.trial_id
   WHERE c.id = p_target_class_id
     AND c.deleted_at IS NULL
     AND t.deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'That class no longer exists.' USING errcode = 'P0002';
  END IF;

  IF v_target_show_id IS DISTINCT FROM v_show_id THEN
    RAISE EXCEPTION 'An entry can only ask for a class in its own show.' USING errcode = '22023';
  END IF;

  IF p_target_class_id = v_class_id THEN
    RAISE EXCEPTION 'That entry is already in this class.' USING errcode = '22023';
  END IF;

  -- MYK9-2425, switch 2. When the show does not allow move-ups between trials on
  -- the same day, refuse a target class in ANOTHER trial of the entry's current
  -- trial date, whatever the reason: a lateral or move-down into a second trial the
  -- same day is rare, and one simple rule is easier for a club to explain than a
  -- level ranking the server does not have. It applies before and after entries
  -- close. The secretary's own Change class (move_up_entry) never reads it.
  IF v_allow_same_day IS NOT TRUE THEN
    SELECT t.id, t.date
      INTO v_source_trial_id, v_source_trial_date
      FROM public.classes c
      JOIN public.trials t ON t.id = c.trial_id
     WHERE c.id = v_class_id;

    IF v_source_trial_id IS DISTINCT FROM v_target_trial_id
       AND v_source_trial_date IS NOT DISTINCT FROM v_target_trial_date
       AND v_target_trial_date IS NOT NULL THEN
      RAISE EXCEPTION 'This show does not take requests to move up to another trial on the same day.'
        USING errcode = '22023', hint = 'same_day_move_ups_not_allowed';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.entries x
     WHERE x.dog_id = v_dog_id
       AND x.class_id = p_target_class_id
       AND x.deleted_at IS NULL
       AND x.entry_status <> ALL (ARRAY['withdrawn'::text, 'scratched'::text])
  ) THEN
    RAISE EXCEPTION 'This dog is already entered in that class.' USING errcode = '22023';
  END IF;

  -- Full and started are the server's own answers (class_entry_availability,
  -- the reader the wizard and the submit share), never a client count. A class
  -- is full when the class or its judge's day is at its limit, WHETHER OR NOT
  -- it takes a wait list: a class change never joins a wait list, and it never
  -- adds an entry. The exhibitor's own cart holds are not counted against them.
  SELECT c.max_entries INTO v_target_max_entries
    FROM public.classes c
   WHERE c.id = p_target_class_id;

  SELECT a.*
    INTO v_avail
    FROM public.class_entry_availability(
           ARRAY[p_target_class_id], (SELECT auth.uid()), true) a;

  IF v_avail.self_service_block IN ('cancelled', 'finished')
     OR lower(coalesce(v_target_class_status, '')) IN ('complete', 'completed', 'cancelled', 'canceled') THEN
    RAISE EXCEPTION 'That class is finished or cancelled and cannot take a changed entry.'
      USING errcode = '22023', hint = 'class_closed';
  END IF;

  IF v_avail.self_service_block = 'started' OR coalesce(v_avail.has_started, false) THEN
    RAISE EXCEPTION 'That class has already started and cannot take a changed entry.'
      USING errcode = '22023', hint = 'class_started';
  END IF;

  -- The judge day is judged NET of the entry being moved: when the source class
  -- is on the same judge day (same judge, same date), this entry already holds one
  -- of that day's seats, so the change adds nobody to it and is not refused for a
  -- day that is exactly full. Raw figures, not the clamped day_remaining, so a day
  -- already over its limit still reads as full. A missing figure is full.
  SELECT coalesce(bool_or(
           coalesce(t.day_capacity - t.day_taken - t.day_mail_in_reserved, 0)
           + CASE WHEN EXISTS (
                    SELECT 1
                      FROM public.class_judge_day_capacity(
                             ARRAY[v_class_id], (SELECT auth.uid()), true) s
                     WHERE s.judge_id = t.judge_id
                       AND s.show_date = t.show_date
                  ) THEN 1 ELSE 0 END <= 0), false)
    INTO v_judge_day_full
    FROM public.class_judge_day_capacity(
           ARRAY[p_target_class_id], (SELECT auth.uid()), true) t;

  -- MYK9-3355: the class's OWN limit only. class_full also reads full when the show is at its
  -- total entry limit, but a class change moves an entry that already holds one of the show's
  -- spots, so it adds nobody to the show total.
  IF (
       coalesce(v_target_max_entries, 0) > 0
       AND coalesce(v_avail.entry_count, 0) >= v_target_max_entries
     )
     OR v_judge_day_full THEN
    RAISE EXCEPTION 'That class is full.' USING errcode = '22023', hint = 'class_full';
  END IF;

  -- Optimistic concurrency, same contract as withdraw_own_entry.
  IF p_expected_version IS NOT NULL AND v_current_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'Version conflict requesting a class change for entry % (expected %)',
      p_entry_id, p_expected_version
      USING errcode = '40001', detail = v_current_version::text;
  END IF;

  UPDATE public.entries e
     SET entry_status = 'move-up-requested',
         move_up_requested = true,
         class_change_target_class_id = p_target_class_id,
         class_change_reason = v_reason,
         class_change_requested_at = now(),
         updated_at = now()
   WHERE e.id = p_entry_id
     AND (p_expected_version IS NULL OR e.version = p_expected_version)
  RETURNING e.id INTO v_updated_id;

  IF v_updated_id IS NULL THEN
    SELECT e.version INTO v_current_version FROM public.entries e WHERE e.id = p_entry_id;
    IF FOUND THEN
      RAISE EXCEPTION 'Version conflict requesting a class change for entry % (expected %)',
        p_entry_id, p_expected_version
        USING errcode = '40001', detail = v_current_version::text;
    END IF;
    RAISE EXCEPTION 'Entry % not found', p_entry_id USING errcode = 'P0002';
  END IF;

  SELECT e.version INTO v_new_version FROM public.entries e WHERE e.id = p_entry_id;
  RETURN v_new_version;
END;
$$;

REVOKE ALL ON FUNCTION public.evaluate_entry_capacity(uuid, uuid, uuid, uuid, text, boolean, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evaluate_entry_capacity(uuid, uuid, uuid, uuid, text, boolean, text)
  TO service_role;
REVOKE ALL ON FUNCTION public.class_entry_availability(uuid[], uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.class_entry_availability(uuid[], uuid, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.promote_waitlist_entry_internal(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_waitlist_entry_internal(uuid, integer) TO service_role;
REVOKE ALL ON FUNCTION public.promote_waitlist_entry_from_cron(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_waitlist_entry_from_cron(uuid) TO service_role;
REVOKE ALL ON FUNCTION private.run_entry_draw_seeded_inner(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.run_entry_draw_seeded_inner(uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.request_own_entry_class_change(uuid, uuid, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.request_own_entry_class_change(uuid, uuid, text, integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.request_own_entry_class_change(uuid, uuid, text, integer) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
