-- MYK9-3672: a trial can have its own entry limit (trials.max_total_entries), and the server keeps it.
--
-- The column has existed for years, but no screen set it and nothing read it (0 live trials had a
-- value). Owner decision (2026-12-27, "Yes, build it as drawn"): a trial at its limit is full for
-- every class in it, exactly as a full class is. A new entry joins the class's wait list when the
-- class allows one, otherwise it is refused; the show desk may still enter anyway. The show, class
-- and judge-day limits all still apply; whichever fills first stops new entries.
--
-- What counts: what the show total counts (MYK9-3355), in one trial. One dog in one class is one.
--
-- What changes
--   1. public.trial_entry_total_remaining(trial_id, exclude_auth_user_id, count_holds): the trial's
--      entry spots left, or NULL when it has no limit; public.trial_entry_total_reached(...) is
--      "remaining <= 0". SECURITY INVOKER, service_role only. The one count of a trial's total.
--   2. evaluate_entry_capacity (every channel) treats the class as full when its trial is, under
--      the show lock it already takes first, so two entries cannot both take the last spot.
--      A move inside one trial keeps the entry's trial spot, so it never asks: move_up_entry
--      sends the source 'move_within_trial' for it, which is 'organizer' without the trial check.
--      Otherwise a trial the desk took over its limit could approve no change inside itself.
--   3. get_show_class_availability and get_show_class_judge_day_availability report the class's
--      trial's spots left as trial_remaining. New columns, so DROP and CREATE, with grants and
--      comments restated. class_entry_availability is NOT changed, as in MYK9-3355: class_full
--      stays the class's own verdict. get_public_show_fullness counts a full trial as full.
--   4. promote_waitlist_entry_internal refuses an offer with 'Class is full' while the trial is
--      full; notify_mail_in_waitlist_head does not announce a spot a full trial or show lacks.
--   5. request_own_entry_class_change and move_up_entry refuse a move into ANOTHER trial that is
--      full (hint trial_full), and never refuse a move inside one trial for the trial's limit.
--   6. create_show_with_children stores the limit typed in setup.
--   7. get_show_trial_capacity_for_manager(show): each limited trial's spots left for the
--      Waitlist and Show Desk, with EVERY account's holds taken, as the judge-day manager read has.
--
-- No table, column or table grant changes. Deploy order: this migration, then the site. An older
-- site ignores the new columns; a newer site before the migration reads them as "no limit".
-- Behavioral test: supabase/tests/myk9_3672_trial_entry_limit_test.sql.

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.trial_entry_total_remaining(
  p_trial_id uuid,
  p_exclude_auth_user_id uuid DEFAULT NULL,
  p_count_holds boolean DEFAULT true
)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH trial_limit AS (
    SELECT t.max_total_entries AS max_total
    FROM public.trials t
    WHERE t.id = p_trial_id
      AND t.deleted_at IS NULL
      AND t.max_total_entries > 0
  ),
  trial_classes AS (
    SELECT c.id
    FROM public.classes c
    WHERE c.trial_id = p_trial_id
      AND c.deleted_at IS NULL
  )
  SELECT GREATEST(
    0,
    tl.max_total
      - (
          SELECT COUNT(*)::integer
          FROM public.entries e
          WHERE e.class_id = ANY (ARRAY(SELECT tc.id FROM trial_classes tc))
            AND e.entry_status IN (
              'submitted', 'paid', 'confirmed', 'checked-in', 'competing', 'in-ring', 'pending-payment', 'move-up-requested',
              'waitlisted'
            )
            AND e.deleted_at IS NULL
        )
      - CASE
          WHEN p_count_holds THEN public.held_spot_count(
            ARRAY(SELECT tc.id FROM trial_classes tc), p_exclude_auth_user_id
          )
          ELSE 0
        END
  )
  FROM trial_limit tl;
$$;

COMMENT ON FUNCTION public.trial_entry_total_remaining(uuid, uuid, boolean) IS
  'MYK9-3672: the trial''s entry spots left under its own entry limit (trials.max_total_entries > 0), '
  'never below 0, or NULL when it has no limit. Counts as show_entry_total_remaining does, in one '
  'trial. SECURITY INVOKER, for the SECURITY DEFINER readers only.';

REVOKE ALL ON FUNCTION public.trial_entry_total_remaining(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trial_entry_total_remaining(uuid, uuid, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.trial_entry_total_reached(
  p_trial_id uuid,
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
    public.trial_entry_total_remaining(p_trial_id, p_exclude_auth_user_id, p_count_holds) <= 0,
    false
  );
$$;

COMMENT ON FUNCTION public.trial_entry_total_reached(uuid, uuid, boolean) IS
  'MYK9-3672: true when the trial has an entry limit and trial_entry_total_remaining is 0. '
  'SECURITY INVOKER, for the SECURITY DEFINER readers only.';

REVOKE ALL ON FUNCTION public.trial_entry_total_reached(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trial_entry_total_reached(uuid, uuid, boolean) TO service_role;

-- Copied from 20261222175300 (MYK9-3355); the change is marked MYK9-3672.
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
  IF p_submission_source NOT IN ('self_service', 'organizer', 'show_desk', 'move_within_trial') THEN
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

  -- MYK9-3672: a trial at its own entry limit (trials.max_total_entries) is full for every class
  -- in it, the same way. Counted under the same show lock. A move inside the trial takes no spot.
  IF NOT v_is_full
     AND p_submission_source <> 'move_within_trial'
     AND public.trial_entry_total_reached(resolved_trial_id) THEN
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

-- Copied from 20261222175300 (MYK9-3355); the changes are marked MYK9-3672. A new column in the
-- returned table cannot be added by CREATE OR REPLACE.
DROP FUNCTION IF EXISTS public.get_show_class_availability(uuid);

CREATE OR REPLACE FUNCTION public.get_show_class_availability(p_show_id uuid)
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
  self_service_block text,
  show_remaining integer,
  trial_remaining integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- MYK9-3672: each trial's entry spots left, counted once per trial rather than once per class.
  WITH trial_spots AS MATERIALIZED (
    SELECT t.id AS trial_id, public.trial_entry_total_remaining(t.id, auth.uid()) AS trial_remaining
    FROM public.trials t
    WHERE t.show_id = p_show_id
  )
  -- The visibility arms are the authenticated SELECT policy on
  -- judge_assignments / armbands (20260912154500): a publicly visible show, or
  -- a site admin, a show manager, or a show official. A show the caller cannot
  -- see returns no rows, which the wizard reports as unreadable, never as open.
  SELECT
    a.class_id,
    a.entry_count,
    a.waitlist_count,
    a.has_started,
    a.class_full,
    a.judge_id,
    a.judge_day_available,
    a.judge_day_full,
    a.allow_waitlist,
    a.self_service_block,
    -- MYK9-3355: the show's entry spots left (NULL when the show has no total limit), shared by
    -- every class; the same on every row. Kept apart from class_full, which stays the class's
    -- own verdict, so a class change (which keeps its show spot) is not refused by the show.
    st.show_remaining,
    -- MYK9-3672: the class's trial's entry spots left (NULL when the trial has no limit), shared
    -- by every class of that trial. Kept apart from class_full for the same reason.
    ts.trial_remaining
  FROM public.class_entry_availability(
    ARRAY(
      SELECT c.id
      FROM public.classes c
      JOIN public.trials t ON t.id = c.trial_id
      WHERE t.show_id = p_show_id
    ),
    auth.uid()
  ) a
  CROSS JOIN (
    SELECT public.show_entry_total_remaining(p_show_id, auth.uid()) AS show_remaining
  ) st
  JOIN public.classes tc ON tc.id = a.class_id
  JOIN trial_spots ts ON ts.trial_id = tc.trial_id
  WHERE EXISTS (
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
  );
$$;

COMMENT ON FUNCTION public.get_show_class_availability(uuid) IS
  'MYK9-705: the registration wizard''s class availability, counted over every entry in the '
  'class rather than the rows the caller''s RLS returns. Counts and flags only. MYK9-1012: held '
  'spots count as taken, except the caller''s own. MYK9-3355: show_remaining is the show''s '
  'spots left under its total entry limit (NULL = no limit), the same on every row. '
  'MYK9-3672: trial_remaining is the class''s trial''s, under trials.max_total_entries.';

REVOKE ALL ON FUNCTION public.get_show_class_availability(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_show_class_availability(uuid) TO authenticated, service_role;

-- Copied from 20261222175300 (MYK9-3355); the changes are marked MYK9-3672.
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
  show_remaining integer,
  trial_id uuid,
  trial_remaining integer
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
    SELECT c.id, c.max_entries, c.trial_id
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
  ),
  -- MYK9-3672: each trial's entry spots left, counted once per trial rather than once per class.
  trial_spots AS MATERIALIZED (
    SELECT t.id AS trial_id, public.trial_entry_total_remaining(t.id, auth.uid()) AS trial_remaining
    FROM public.trials t
    WHERE t.id IN (SELECT sc.trial_id FROM show_classes sc)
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
    st.show_remaining,
    -- MYK9-3672: the class's trial, and that trial's entry spots left (NULL when it has no limit),
    -- shared by every class of the trial.
    sc.trial_id,
    ts.trial_remaining
  FROM public.class_entry_availability(ARRAY(SELECT id FROM show_classes), auth.uid()) a
  JOIN show_classes sc ON sc.id = a.class_id
  JOIN trial_spots ts ON ts.trial_id = sc.trial_id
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
  'spots left under its total entry limit (NULL = no limit), the same on every row. '
  'MYK9-3672: trial_remaining is the class''s trial''s (trial_id), under trials.max_total_entries.';

REVOKE ALL ON FUNCTION public.get_show_class_judge_day_availability(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_show_class_judge_day_availability(uuid)
  TO authenticated, service_role;

-- Copied from 20261223004300 (MYK9-3368); the changes are marked MYK9-3672.
CREATE OR REPLACE FUNCTION public.get_public_show_fullness(p_show_id uuid)
RETURNS TABLE (
  class_id uuid,
  "full" boolean,
  waitlist_open boolean,
  show_full boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH visible AS (
    SELECT s.id
    FROM public.shows s
    WHERE s.id = p_show_id
      AND s.deleted_at IS NULL
      AND s.status = ANY (ARRAY['published', 'upcoming', 'in_progress'])
      AND NOT private.draw_show_admission_closed(s.id)
  ),
  show_classes AS (
    SELECT c.id, c.trial_id
    FROM visible v
    JOIN public.trials t ON t.show_id = v.id AND t.deleted_at IS NULL
    JOIN public.classes c ON c.trial_id = t.id AND c.deleted_at IS NULL
  ),
  -- The caller's own cart holds are left out for a signed-in exhibitor, as in the wizard;
  -- anon has no auth.uid(), so every hold counts.
  -- MATERIALIZED so the show-wide counts run once, not once per class.
  show_wide AS MATERIALIZED (
    SELECT
      public.show_entry_total_reached(v.id, auth.uid()) AS show_full,
      public.show_waitlist_state(v.id) = 'open' AS waitlist_takes_rows
    FROM visible v
  ),
  -- MYK9-3672: counted once per trial, not once per class.
  trial_wide AS MATERIALIZED (
    SELECT t.id AS trial_id, public.trial_entry_total_reached(t.id, auth.uid()) AS trial_full
    FROM public.trials t
    WHERE t.id IN (SELECT sc.trial_id FROM show_classes sc)
  )
  SELECT
    a.class_id,
    (a.class_full OR a.judge_day_full OR sw.show_full OR tw.trial_full),
    (a.class_full OR a.judge_day_full OR sw.show_full OR tw.trial_full)
      AND a.allow_waitlist
      AND sw.waitlist_takes_rows,
    sw.show_full
  FROM public.class_entry_availability(ARRAY(SELECT sc.id FROM show_classes sc), auth.uid()) a
  JOIN show_classes c ON c.id = a.class_id
  JOIN trial_wide tw ON tw.trial_id = c.trial_id
  CROSS JOIN show_wide sw
  WHERE a.self_service_block IS NULL OR a.self_service_block = 'full';
$$;

COMMENT ON FUNCTION public.get_public_show_fullness(uuid) IS
  'MYK9-3368: the public show page''s full and wait-list states. Booleans only, no counts and no '
  'entry data; anon may call it. Rows only for classes of a publicly open show that could still '
  'take an entry.';

REVOKE ALL ON FUNCTION public.get_public_show_fullness(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_show_fullness(uuid) TO anon, authenticated, service_role;

-- Copied from 20261223164700 (MYK9-3406); the change is marked MYK9-3672.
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
  v_fee numeric;
  v_owner uuid;
  v_form uuid;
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

  -- MYK9-3672: so is a trial at its own entry limit, in the same words for the same reason.
  IF public.trial_entry_total_reached(v_trial_id) THEN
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

  -- MYK9-3406: a mail-in offer is paid by a mailed check the secretary records on the entry
  -- form, so it is priced now (the one pricing rule, private.price_entry_fee, at the regular
  -- pre-entry price) and joins the dog owner's form for the show, the owner rule every desk
  -- entry follows (private.entries_attach_entry_form). A card offer is untouched: checkout
  -- prices it and the checkout sync gives it its form. A dog with no owner on record stays
  -- formless, as a desk entry does.
  IF v_wl.joined_via = 'mail_in' THEN
    SELECT priced.fee
      INTO v_fee
      FROM private.price_entry_fee(v_show_id, v_wl.class_id, false, false) priced;
    SELECT d.owner_id INTO v_owner FROM public.dogs d WHERE d.id = v_wl.dog_id;
    IF v_owner IS NOT NULL THEN
      v_form := private.entry_form_for(v_show_id, v_owner, 'pending', NULL);
    END IF;
  END IF;

  -- MYK9-2753: the offered entry carries the typed handler name, as a paid cart line's
  -- entry does (MYK9-2672): only a typed name, never one looked up from handler_id.
  -- MYK9-3406: priced here; it joins its form only after the offer row names it (below).
  INSERT INTO entries (dog_id, class_id, show_id, trial_id, entry_status, handler_id, handler,
                       entry_fee)
  VALUES (v_wl.dog_id, v_wl.class_id, v_show_id, v_trial_id, 'pending-payment', v_wl.handler_id,
          NULLIF(btrim(v_wl.handler_name), ''), v_fee)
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

  -- MYK9-3406: the mail-in entry joins the owner's form only now, after the offer row names
  -- it. Joining runs private.refresh_enrollment_money, which settles the entry from money the
  -- form already holds (owner decision 1 of MYK9-1961); trg_entries_accept_paid_mail_in_offer
  -- then finds this offer and accepts it, so an offer paid by held money never stays open.
  IF v_form IS NOT NULL THEN
    UPDATE entries
    SET registration_id = v_form,
        updated_at = now()
    WHERE id = v_new_entry_id;
  END IF;

  RETURN v_new_entry_id;
END;
$$;

-- Copied from 20261207053300 (MYK9-2846); the changes are marked MYK9-3672.
CREATE OR REPLACE FUNCTION public.notify_mail_in_waitlist_head(p_waitlist_entry_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_wl public.waitlist_entries%ROWTYPE;
  v_show_id uuid;
  v_trial_id uuid;
  v_club_id uuid;
  v_trial_date date;
  v_class_limit integer;
  v_class_count integer;
  v_class_name text;
  v_dog_name text;
  v_judge_id uuid;
  v_available integer;
  v_recipient record;
  v_sent integer := 0;
  v_marker uuid;
BEGIN
  -- The same lock order as waitlist promotion: row, class, judge/day.
  PERFORM pg_advisory_xact_lock(hashtext(p_waitlist_entry_id::text));
  SELECT * INTO v_wl FROM public.waitlist_entries
  WHERE id = p_waitlist_entry_id FOR UPDATE;
  IF NOT FOUND OR v_wl.status IS DISTINCT FROM 'waiting'
     OR v_wl.joined_via IS DISTINCT FROM 'mail_in' THEN
    RETURN 'not_eligible';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_wl.class_id::text));
  SELECT t.show_id, t.id, s.club_id, t.date, c.max_entries,
         coalesce(nullif(btrim(c.name), ''), 'a class'),
         coalesce(nullif(btrim(d.call_name), ''), nullif(btrim(d.name), ''), 'The next dog')
  INTO v_show_id, v_trial_id, v_club_id, v_trial_date, v_class_limit, v_class_name, v_dog_name
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  JOIN public.shows s ON s.id = t.show_id
  LEFT JOIN public.dogs d ON d.id = v_wl.dog_id
  WHERE c.id = v_wl.class_id
    AND c.deleted_at IS NULL AND t.deleted_at IS NULL AND s.deleted_at IS NULL
    AND s.waitlist_auto_offer;

  IF NOT FOUND OR public.waitlist_class_trial_has_passed(v_wl.class_id) THEN
    RETURN 'not_eligible';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.waitlist_entries o
    WHERE o.class_id = v_wl.class_id AND o.status = 'offered'
  ) OR EXISTS (
    SELECT 1 FROM public.waitlist_entries earlier
    WHERE earlier.class_id = v_wl.class_id AND earlier.status = 'waiting'
      AND (earlier.position, earlier.id) < (v_wl.position, v_wl.id)
  ) THEN
    RETURN 'not_eligible';
  END IF;

  IF coalesce(v_class_limit, 0) > 0 THEN
    SELECT count(*) INTO v_class_count FROM public.entries e
    WHERE e.class_id = v_wl.class_id
      AND e.entry_status IN (
        'submitted', 'paid', 'confirmed', 'checked-in', 'competing', 'in-ring', 'pending-payment', 'move-up-requested',
        'waitlisted'
      )
      AND e.deleted_at IS NULL;
    v_class_count := v_class_count + public.held_spot_count(ARRAY[v_wl.class_id]);
    IF v_class_count >= v_class_limit THEN RETURN 'no_spot'; END IF;
  END IF;

  -- MYK9-3672: a full trial, or a full show, has no spot to offer; promotion would refuse it.
  IF public.trial_entry_total_reached(v_trial_id) OR public.show_entry_total_reached(v_show_id) THEN
    RETURN 'no_spot';
  END IF;

  FOR v_judge_id IN
    SELECT DISTINCT ja.person_id FROM public.judge_assignments ja
    WHERE ja.class_id = v_wl.class_id AND ja.status = 'confirmed'
      AND ja.person_id IS NOT NULL ORDER BY ja.person_id
  LOOP
    PERFORM pg_advisory_xact_lock(
      hashtext('judgeday:' || v_judge_id::text || ':' || v_trial_date::text)
    );
    SELECT available_spots INTO v_available
    FROM public.get_judge_day_capacity(v_judge_id, v_show_id, v_trial_date) LIMIT 1;
    IF coalesce(v_available, 0) <= 0 THEN RETURN 'no_spot'; END IF;
  END LOOP;

  FOR v_recipient IN
    WITH staff AS (
      SELECT ur.auth_user_id, r.name AS role_name, min(ur.granted_at) AS granted_at
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE r.name IN ('secretary', 'club_admin')
        AND ur.club_id = v_club_id AND ur.show_id IS NULL AND ur.is_active
        AND (ur.expires_at IS NULL OR ur.expires_at > now())
        AND ur.auth_user_id IS NOT NULL
      GROUP BY ur.auth_user_id, r.name
    )
    SELECT staff.auth_user_id, min(staff.granted_at) AS granted_at FROM staff
    WHERE staff.role_name = 'secretary'
       OR NOT EXISTS (SELECT 1 FROM staff s2 WHERE s2.role_name = 'secretary')
    GROUP BY staff.auth_user_id
    ORDER BY min(staff.granted_at) NULLS LAST, staff.auth_user_id
  LOOP
    INSERT INTO private.waitlist_mail_in_head_notices (waitlist_entry_id, user_id)
    VALUES (p_waitlist_entry_id, v_recipient.auth_user_id)
    ON CONFLICT DO NOTHING RETURNING user_id INTO v_marker;
    IF v_marker IS NULL THEN CONTINUE; END IF;

    INSERT INTO public.notifications (user_id, type, message, deep_link_url)
    VALUES (
      v_recipient.auth_user_id,
      'waitlist_mail_in_head',
      format('A spot opened in %s. %s is next and joined by mail; offer it from the Waitlist tab.',
             v_class_name, v_dog_name),
      '/shows/' || v_show_id || '/entries?tab=waitlist'
    );
    v_sent := v_sent + 1;
    v_marker := NULL;
  END LOOP;

  IF v_sent > 0 THEN RETURN 'sent'; END IF;
  RETURN 'already_sent_or_no_recipient';
END;
$$;

-- Copied from 20261201231700 (MYK9-2675); the changes are marked MYK9-3672.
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

  -- MYK9-3672: read whatever switch 2 says; the trial limit below needs it too.
  SELECT t.id, t.date
    INTO v_source_trial_id, v_source_trial_date
    FROM public.classes c
    JOIN public.trials t ON t.id = c.trial_id
   WHERE c.id = v_class_id;

  -- MYK9-2425, switch 2. When the show does not allow move-ups between trials on
  -- the same day, refuse a target class in ANOTHER trial of the entry's current
  -- trial date, whatever the reason: a lateral or move-down into a second trial the
  -- same day is rare, and one simple rule is easier for a club to explain than a
  -- level ranking the server does not have. It applies before and after entries
  -- close. The secretary's own Change class (move_up_entry) never reads it.
  IF v_allow_same_day IS NOT TRUE THEN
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

  IF coalesce(v_avail.class_full, false) OR v_judge_day_full THEN
    RAISE EXCEPTION 'That class is full.' USING errcode = '22023', hint = 'class_full';
  END IF;

  -- MYK9-3672: a change inside one trial keeps the entry's spot in it, so only a move to ANOTHER
  -- trial needs a free spot there. The show's total is not asked: the entry keeps its show spot.
  IF v_source_trial_id IS DISTINCT FROM v_target_trial_id
     AND public.trial_entry_total_reached(v_target_trial_id, (SELECT auth.uid())) THEN
    RAISE EXCEPTION 'That trial is full.' USING errcode = '22023', hint = 'trial_full';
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

-- Copied from 20261220052900 (MYK9-3159); the changes are marked MYK9-3672.
CREATE OR REPLACE FUNCTION public.move_up_entry(p_entry_id uuid, p_target_class_id uuid, p_new_entry_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_source         public.entries%ROWTYPE;
  v_target_show_id uuid;
  v_target_trial_id uuid;
  v_target_status text;
  v_note           text;
  v_capacity_outcome text;
  v_same_trial     boolean;
BEGIN
  -- MYK9-923: gate before entry rows. The destination INSERT below takes the
  -- target's parent gates (entries trigger); take them now, before locking the
  -- source, so a concurrent soft_delete_* (gate first, then the entries it
  -- cascades) cannot hold the gate while waiting on our source row. The
  -- verdict is not used here: the target checks below and the trigger refuse
  -- a deleted parent with their own messages.
  PERFORM private.entry_deleted_parent(
    p_target_class_id,
    (SELECT c.trial_id FROM public.classes c WHERE c.id = p_target_class_id),
    NULL
  );

  SELECT * INTO v_source
  FROM public.entries
  WHERE id = p_entry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'That entry no longer exists.' USING ERRCODE = 'P0002';
  END IF;

  -- Restated authorization (see the header): identical to entries_update.
  IF NOT public.can_manage_show(v_source.show_id) THEN
    RAISE EXCEPTION 'You do not have permission to move entries in this show.'
      USING ERRCODE = '42501';
  END IF;

  -- MYK9-3139: a replay of a move that already committed is a success, not a refusal.
  -- A class change made with no connection is sent later, and the same call can reach
  -- the server twice: the first answer lost on the way back, or the device sending the
  -- move once for the new entry and once for the old one. The destination id the caller
  -- chose is the proof: when that id exists and names this source, the move is done.
  -- Placed after the permission check so a caller who may not move this entry learns
  -- nothing about it.
  IF EXISTS (
    SELECT 1
    FROM public.entries d
    WHERE d.id = p_new_entry_id
      AND d.moved_from_entry_id = p_entry_id
  ) THEN
    RETURN p_new_entry_id;
  END IF;

  -- A dog who has been pulled, withdrawn, scratched, marked absent, already
  -- moved, or soft-deleted is not movable. Refusing here is what lets the
  -- move-back restore an unambiguous source, and what stops a pulled dog being
  -- carried into a class the readiness counters then drop them from.
  IF v_source.deleted_at IS NOT NULL
     OR COALESCE(v_source.entry_status, '') IN
        ('moved', 'withdrawn', 'scratched', 'absent', 'not_accepted')
     OR v_source.check_in_status = 'pulled' THEN
    RAISE EXCEPTION 'This entry is not in a state that can be moved.'
      USING ERRCODE = '22023';
  END IF;

  -- MYK9-980: Move up waits for acceptance (owner decision 2026-10-03). The
  -- set is the client's `isPendingEntryStatus`, including the owner's
  -- override that 'paid' and 'promotion-expired' stay pending. See the header.
  IF v_source.entry_status IN (
       'submitted', 'pending', 'draft', 'no-status', 'pending-payment',
       'paid', 'promotion-expired', 'waitlisted'
     ) THEN
    RAISE EXCEPTION 'This entry has not been accepted yet. Accept it before moving it up.'
      USING ERRCODE = '22023', HINT = 'entry_not_accepted';
  END IF;

  -- A run that has STARTED cannot be moved out of the class it started in --
  -- the same rule `reverse_move_up_entry` applies to the destination, and for
  -- the same reason. Marking the source `moved` excludes it from the class
  -- rollup, the catalog and every registry report, so moving a scored entry
  -- would VACATE a result from the class it was earned in. `completed`,
  -- `in-ring` and `competing` all passed the movability guard above, which
  -- refuses only the approval-dimension states.
  --
  -- `checked-in` and `at-gate` are deliberately still movable: the dog is
  -- present and has not run, which is exactly when a secretary moves them.
  IF COALESCE(v_source.is_scored, false)
     OR COALESCE(v_source.is_in_ring, false)
     OR COALESCE(v_source.entry_status, '') IN ('in-ring', 'competing', 'completed')
     OR v_source.check_in_status IN ('in-ring', 'completed')
     OR v_source.scoring_started_at IS NOT NULL
     OR v_source.scoring_completed_at IS NOT NULL
     OR v_source.ring_entry_time IS NOT NULL
     OR COALESCE(v_source.result_status, 'pending') <> 'pending'
     OR v_source.final_placement IS NOT NULL
     OR COALESCE(v_source.points_earned, 0) <> 0
     OR COALESCE(v_source.search_time_seconds, 0) <> 0
     OR COALESCE(v_source.area1_time_seconds, 0) <> 0
     OR COALESCE(v_source.area2_time_seconds, 0) <> 0
     OR COALESCE(v_source.area3_time_seconds, 0) <> 0
     OR COALESCE(v_source.area4_time_seconds, 0) <> 0
     OR COALESCE(v_source.total_faults, 0) <> 0
     OR COALESCE(v_source.total_correct_finds, 0) <> 0
     OR COALESCE(v_source.total_incorrect_finds, 0) <> 0
     OR COALESCE(v_source.no_finish_count, 0) <> 0
     OR COALESCE(v_source.total_score, 0) <> 0
     OR COALESCE(v_source.points_possible, 0) <> 0 THEN
    RAISE EXCEPTION 'This run has already started, so the entry can no longer be moved.'
      USING ERRCODE = '22023';
  END IF;

  SELECT t.show_id, c.trial_id, c.status
  INTO v_target_show_id, v_target_trial_id, v_target_status
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  WHERE c.id = p_target_class_id
    AND c.deleted_at IS NULL
    AND t.deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'That class no longer exists.' USING ERRCODE = 'P0002';
  END IF;

  IF v_target_show_id IS DISTINCT FROM v_source.show_id THEN
    RAISE EXCEPTION 'An entry can only move within its own show.'
      USING ERRCODE = '22023';
  END IF;

  IF lower(v_target_status) IN ('complete', 'completed', 'cancelled', 'canceled') THEN
    RAISE EXCEPTION 'This class is complete or cancelled and cannot accept a changed entry.'
      USING ERRCODE = '22023';
  END IF;

  IF p_target_class_id = v_source.class_id THEN
    RAISE EXCEPTION 'That entry is already in this class.' USING ERRCODE = '22023';
  END IF;

  -- MYK9-1265: Change class can cross trial, element and level within the show.
  -- The server owns authorization, movable rows, closed/duplicate targets and
  -- atomicity; the client lists the eligible classes and advisory capacity.

  -- A dog already entered in the target class would otherwise die on
  -- `entries_dog_class_unique_idx` with raw constraint text in the secretary's
  -- toast. Say it in words instead, in the same 22023 the client already
  -- renders verbatim.
  IF EXISTS (
    SELECT 1
    FROM public.entries e
    WHERE e.dog_id = v_source.dog_id
      AND e.class_id = p_target_class_id
      AND e.deleted_at IS NULL
      -- Byte-identical to entries_dog_class_unique_idx's predicate above. A
      -- COALESCE here would be STRICTER than the index: a NULL entry_status is
      -- excluded from the index entirely, so the INSERT would have succeeded
      -- while this refused it in words.
      AND e.entry_status <> ALL (ARRAY['withdrawn'::text, 'scratched'::text])
  ) THEN
    RAISE EXCEPTION 'This dog is already entered in that class.' USING ERRCODE = '22023';
  END IF;

  SELECT c.trial_id IS NOT DISTINCT FROM v_target_trial_id
    INTO v_same_trial
    FROM public.classes c
   WHERE c.id = v_source.class_id;
  v_same_trial := coalesce(v_same_trial, false);

  -- MYK9-3159: the destination must have a free seat. See the header for how it is called.
  UPDATE public.entries
  SET entry_status = 'moved'
  WHERE id = p_entry_id;

  SELECT c.outcome
  INTO v_capacity_outcome
  FROM public.evaluate_entry_capacity(
    p_target_class_id, v_source.dog_id, NULL, v_source.handler_id,
    -- MYK9-3672: a move inside one trial keeps the entry's trial spot.
    CASE WHEN v_same_trial THEN 'move_within_trial' ELSE 'organizer' END, false, NULL
  ) c;

  IF v_capacity_outcome IS DISTINCT FROM 'available' THEN
    IF NOT v_same_trial AND public.trial_entry_total_reached(v_target_trial_id) THEN
      RAISE EXCEPTION 'That trial is full, so this entry cannot be moved into it.'
        USING ERRCODE = '22023', HINT = 'trial_full';
    END IF;
    RAISE EXCEPTION 'That class is full, so this entry cannot be moved into it.'
      USING ERRCODE = '22023', HINT = 'class_full';
  END IF;

  v_note := 'Moved up from class ' || v_source.class_id::text
            || COALESCE(': ' || NULLIF(btrim(p_reason), ''), '');

  INSERT INTO public.entries (
    id, dog_id, show_id, class_id, trial_id,
    handler_id, handler, armband, jump_height,
    entry_status, check_in_status,
    payment_status, entry_fee,
    is_day_of_show, entry_source, registration_id,
    special_requests, moved_from_entry_id
  )
  VALUES (
    p_new_entry_id, v_source.dog_id, v_source.show_id, p_target_class_id, v_target_trial_id,
    v_source.handler_id, v_source.handler, v_source.armband, v_source.jump_height,
    -- The dog's APPROVAL state travels; a move-up is not an acceptance. Writing
    -- 'confirmed' unconditionally promoted a `pending-payment` or `submitted`
    -- entry the secretary had never accepted, and a round trip then restored it
    -- as 'confirmed' -- because the reverse restores from the destination.
    --
    -- The four REQUEST statuses are the exception, and they have to be: a
    -- request is a request to move THIS entry, and it is fulfilled the moment
    -- this function runs. `approveMoveUpRequestReplicated` requires the source
    -- to be 'move-up-requested' before it calls here, so inheriting that status
    -- put the destination straight back into `getPendingMoveUpRequests`'s
    -- queue -- the secretary approves, the row reappears in front of them, and
    -- approving again walks the dog another rung up the ladder. Same shape for
    -- 'scratch-requested': an exhibitor's request against the OLD class must not
    -- become a pending request against a class they never entered.
    --
    -- Kept in lockstep with MOVE_UP_REQUEST_STATUSES in
    -- features/show-map/moveUpRequestStatuses.ts, which the contract test pins.
    CASE
      WHEN COALESCE(v_source.entry_status, '') IN (
        'move-up-requested', 'move_up_requested', 'scratch-requested', 'scratch_requested'
      ) THEN 'confirmed'
      ELSE v_source.entry_status
    END,
    -- MYK9-1265: a check-in travels only within the same trial. 'pulled' cannot
    -- reach here (refused above); 'in-ring', 'at-gate' and 'completed' describe
    -- a run in the class being left, not the one being entered.
    CASE WHEN v_source.check_in_status = 'checked-in'
      AND v_target_trial_id IS NOT DISTINCT FROM
        (SELECT trial_id FROM public.classes WHERE id = v_source.class_id)
      THEN 'checked-in' ELSE 'no-status' END,
    -- Money-neutral. See the header.
    'pending', 0,
    -- Provenance, NOT money: who collected the entry and under which
    -- enrollment. `entry_source` is the only field that proves UKC collected a
    -- fee ('ukc_online'), and `is_day_of_show` is the day-of/pre-entry split --
    -- both are per-BUCKET lines on the registry report, so losing them bills
    -- the club for a run a registry already collected, and strands the
    -- destination off the exhibitor's order card.
    v_source.is_day_of_show, v_source.entry_source, v_source.registration_id,
    v_note, p_entry_id
  );

  -- Deliberately does NOT touch the source's `special_requests`: the FK above is
  -- the lineage, and that column is where a secretary writes "reactive dog,
  -- needs the ramp". The source was marked 'moved' above, before the capacity check.

  RETURN p_new_entry_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.move_up_entry(uuid, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.move_up_entry(uuid, uuid, uuid, text) TO authenticated, service_role;

-- The Waitlist and Show Desk decide "a spot is open" from this. NULL exclusion: every account's
-- cart holds are taken, the manager's own too, because the offer they press counts them.
CREATE OR REPLACE FUNCTION public.get_show_trial_capacity_for_manager(p_show_id uuid)
RETURNS TABLE (trial_id uuid, trial_remaining integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT t.id, public.trial_entry_total_remaining(t.id, NULL)
  FROM public.trials t
  JOIN public.shows s ON s.id = t.show_id
  WHERE t.show_id = p_show_id
    AND t.deleted_at IS NULL
    AND t.max_total_entries > 0
    AND s.deleted_at IS NULL
    AND (
      public.is_site_admin()
      OR public.can_manage_show(p_show_id)
      OR public.is_show_official(p_show_id)
    )
  ORDER BY t.id;
$$;

COMMENT ON FUNCTION public.get_show_trial_capacity_for_manager(uuid) IS
  'MYK9-3672: entry spots left in each trial of the show that has its own limit, every account''s '
  'cart holds counted as taken. Empty for a caller who does not manage or officiate the show.';

REVOKE ALL ON FUNCTION public.get_show_trial_capacity_for_manager(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_show_trial_capacity_for_manager(uuid) TO authenticated, service_role;

-- Copied from 20261201231700 (MYK9-2675); the change is marked MYK9-3672.
CREATE OR REPLACE FUNCTION public.create_show_with_children(p_show jsonb, p_trials jsonb, p_classes jsonb, p_judge_ids uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_caller_auth        uuid;
  v_club_id            uuid;
  v_show_id            uuid;
  v_trial              jsonb;
  v_class              jsonb;
  v_inserted_trial_ids uuid[] := ARRAY[]::uuid[];
  v_class_trial_id     uuid;
  v_class_judge_id     uuid;
  v_inserted_class_id  uuid;
  v_inserted_show_id   uuid;
  v_trial_id           uuid;
  v_inserted_trial_id  uuid;
  v_class_id           uuid;
  v_owner_club_id      uuid;
  v_owner_show_id      uuid;
  v_owner_trial_id     uuid;
  v_trial_timezone     text;
BEGIN
  v_caller_auth := auth.uid();
  IF v_caller_auth IS NULL THEN
    RAISE EXCEPTION 'authentication required'
      USING ERRCODE = '42501';
  END IF;

  v_club_id := (p_show->>'club_id')::uuid;
  IF v_club_id IS NULL THEN
    RAISE EXCEPTION 'p_show must include a non-null club_id'
      USING ERRCODE = '22023';
  END IF;

  IF NOT (
    public.is_site_admin()
    OR public.is_club_admin(v_club_id)
    OR public.is_trial_secretary(v_club_id)
  ) THEN
    RAISE EXCEPTION 'not authorized to create shows for club %', v_club_id
      USING ERRCODE = '42501';
  END IF;

  v_show_id := (p_show->>'id')::uuid;
  IF v_show_id IS NULL THEN
    RAISE EXCEPTION 'p_show must include a non-null id'
      USING ERRCODE = '22023';
  END IF;

  IF p_judge_ids IS NOT NULL AND array_length(p_judge_ids, 1) > 0 THEN
    IF EXISTS (
      SELECT 1
      FROM unnest(p_judge_ids) AS j(judge_uuid)
      WHERE NOT EXISTS (SELECT 1 FROM public.people WHERE id = j.judge_uuid)
    ) THEN
      RAISE EXCEPTION 'one or more p_judge_ids do not exist in public.people'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.shows (
    id, name, organization, start_date, end_date, location, status,
    club_id, entry_open_date, entry_close_date, entry_open_time, entry_close_time, pre_entry_fee,
    day_of_show_fee, accept_check_payments, accept_cash_payments,
    style, latitude, longitude, junior_handler_fee, online_entries_enabled, publishes_own_premium, updated_at
  ) VALUES (
    v_show_id,
    p_show->>'name',
    p_show->>'organization',
    (p_show->>'start_date')::date,
    (p_show->>'end_date')::date,
    NULLIF(p_show->>'location', ''),
    COALESCE(NULLIF(p_show->>'status', ''), 'draft'),
    v_club_id,
    NULLIF(p_show->>'entry_open_date', '')::date,
    NULLIF(p_show->>'entry_close_date', '')::date,
    -- MYK9-2675: the wall-clock times, as typed (HH:MM). Absent or blank takes
    -- the whole-day defaults, which is what every client sent before this.
    COALESCE(NULLIF(p_show->>'entry_open_time', '')::time, TIME '00:00'),
    COALESCE(NULLIF(p_show->>'entry_close_time', '')::time, TIME '23:59'),
    NULLIF(p_show->>'pre_entry_fee', '')::numeric,
    NULLIF(p_show->>'day_of_show_fee', '')::numeric,
    (p_show->>'accept_check_payments')::boolean,
    (p_show->>'accept_cash_payments')::boolean,
    COALESCE(NULLIF(p_show->>'style', ''), 'monogram'),
    NULLIF(p_show->>'latitude', '')::double precision,
    NULLIF(p_show->>'longitude', '')::double precision,
    NULLIF(p_show->>'junior_handler_fee', '')::numeric,
    true,  -- MYK9-2163: always on; p_show.online_entries_enabled is ignored.
    -- MYK9-2197: the club's own-premium exemption from the premium blocker; absent means false.
    COALESCE((p_show->>'publishes_own_premium')::boolean, false),
    NOW()
  )
  ON CONFLICT (id) DO NOTHING
  RETURNING id INTO v_inserted_show_id;

  -- A NULL return means the id already existed. The authorization above proved
  -- the caller may create shows for v_club_id — it proved nothing about a show
  -- that some other club already owns, so re-check the stored owner.
  -- FOR UPDATE: hold the row so the owner cannot change before the children land.
  IF v_inserted_show_id IS NULL THEN
    SELECT club_id INTO v_owner_club_id
    FROM public.shows
    WHERE id = v_show_id
    FOR UPDATE;

    IF v_owner_club_id IS DISTINCT FROM v_club_id THEN
      RAISE EXCEPTION 'show % belongs to another club', v_show_id
        USING ERRCODE = '42501';
    END IF;
  END IF;

  FOR v_trial IN SELECT value FROM jsonb_array_elements(COALESCE(p_trials, '[]'::jsonb))
  LOOP
    v_trial_id := (v_trial->>'id')::uuid;

    -- Only a value pg_catalog recognises as a real IANA zone ever reaches the
    -- column; anything else (missing key, empty string, typo) falls through
    -- to the column's own 'America/New_York' DEFAULT, exactly like
    -- getTrialTimezone() falls back client-side for the same bad input.
    SELECT n.name INTO v_trial_timezone
    FROM public.timezone_names n
    WHERE n.name = NULLIF(v_trial->>'timezone', '');

    INSERT INTO public.trials (
      id, show_id, name, date, trial_number, status, trial_type,
      planned_start_time, event_number, display_order, category, registry_id,
      timezone, max_total_entries, updated_at
    ) VALUES (
      v_trial_id,
      v_show_id,
      v_trial->>'name',
      (v_trial->>'date')::date,
      NULLIF(v_trial->>'trial_number', ''),
      COALESCE(NULLIF(v_trial->>'status', ''), 'upcoming'),
      NULLIF(v_trial->>'trial_type', ''),
      NULLIF(v_trial->>'planned_start_time', ''),
      NULLIF(v_trial->>'event_number', ''),
      NULLIF(v_trial->>'display_order', '')::int,
      NULLIF(v_trial->>'category', ''),
      COALESCE(NULLIF(v_trial->>'registry_id', ''), 'AKC'),
      COALESCE(v_trial_timezone, 'America/New_York'),
      -- MYK9-3672: the trial's optional entry limit; absent or blank means no limit.
      NULLIF(v_trial->>'max_total_entries', '')::int,
      NOW()
    )
    ON CONFLICT (id) DO NOTHING
    RETURNING id INTO v_inserted_trial_id;

    -- Same guard, one level down: a conflicting trial id that hangs off a
    -- different show would otherwise become a legal parent for p_classes.
    IF v_inserted_trial_id IS NULL THEN
      SELECT show_id INTO v_owner_show_id
      FROM public.trials
      WHERE id = v_trial_id
      FOR UPDATE;

      IF v_owner_show_id IS DISTINCT FROM v_show_id THEN
        RAISE EXCEPTION 'trial % belongs to another show', v_trial_id
          USING ERRCODE = '42501';
      END IF;
    END IF;

    v_inserted_trial_ids := array_append(v_inserted_trial_ids, v_trial_id);
  END LOOP;

  FOR v_class IN SELECT value FROM jsonb_array_elements(COALESCE(p_classes, '[]'::jsonb))
  LOOP
    v_class_trial_id := (v_class->>'trial_id')::uuid;
    v_class_id := (v_class->>'id')::uuid;

    IF NOT v_class_trial_id = ANY(v_inserted_trial_ids) THEN
      RAISE EXCEPTION 'class trial_id % is not part of this show creation request', v_class_trial_id
        USING ERRCODE = '22023';
    END IF;

    -- num_hides is listed explicitly so a NULL payload records "judge sets it"
    -- rather than silently taking the column's DEFAULT 1.
    INSERT INTO public.classes (
      id, trial_id, name, level, element, section, entry_fee,
      max_entries, status, start_time, timer_mode, hides_known,
      distraction_count, num_areas, num_hides, time_limit_seconds, updated_at
    ) VALUES (
      v_class_id,
      v_class_trial_id,
      v_class->>'name',
      NULLIF(v_class->>'level', ''),
      NULLIF(v_class->>'element', ''),
      NULLIF(v_class->>'section', ''),
      NULLIF(v_class->>'entry_fee', '')::numeric,
      NULLIF(v_class->>'max_entries', '')::int,
      COALESCE(NULLIF(v_class->>'status', ''), 'upcoming'),
      NULLIF(v_class->>'start_time', '')::time,
      NULLIF(v_class->>'timer_mode', ''),
      NULLIF(v_class->>'hides_known', '')::boolean,
      NULLIF(v_class->>'distraction_count', '')::int,
      NULLIF(v_class->>'num_areas', '')::int,
      NULLIF(v_class->>'num_hides', '')::int,
      NULLIF(v_class->>'time_limit_seconds', '')::int,
      NOW()
    )
    ON CONFLICT (id) DO NOTHING
    RETURNING id INTO v_inserted_class_id;

    -- A conflicting class id under a different trial is another club's row.
    -- Under the SAME trial it is an ordinary idempotent re-run, which falls
    -- through to the judge-assignment guard below and stays a no-op.
    IF v_inserted_class_id IS NULL THEN
      SELECT trial_id INTO v_owner_trial_id
      FROM public.classes
      WHERE id = v_class_id
      FOR UPDATE;

      IF v_owner_trial_id IS DISTINCT FROM v_class_trial_id THEN
        RAISE EXCEPTION 'class % belongs to another trial', v_class_id
          USING ERRCODE = '42501';
      END IF;
    END IF;

    -- Class-level judge assignment. Only when (a) the class was freshly inserted
    -- (v_inserted_class_id is NULL on an ON CONFLICT no-op, keeping re-runs of
    -- this atomic function idempotent) and (b) the wizard assigned a judge to
    -- this class. person_id is the real column; status 'confirmed' is what the
    -- dashboard treats as active (ACTIVE_ASSIGNMENT_STATUSES).
    v_class_judge_id := NULLIF(v_class->>'judge_id', '')::uuid;
    IF v_inserted_class_id IS NOT NULL AND v_class_judge_id IS NOT NULL THEN
      INSERT INTO public.judge_assignments (
        person_id, show_id, trial_id, class_id, status, confirmed_at,
        created_at, updated_at
      ) VALUES (
        v_class_judge_id, v_show_id, v_class_trial_id, v_inserted_class_id,
        'confirmed', NOW(), NOW(), NOW()
      );
    END IF;
  END LOOP;

  RETURN v_show_id;
END;
$function$;

-- The functions replaced above keep the grants they had; restated so the decision is on record.
REVOKE ALL ON FUNCTION public.evaluate_entry_capacity(uuid, uuid, uuid, uuid, text, boolean, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evaluate_entry_capacity(uuid, uuid, uuid, uuid, text, boolean, text)
  TO service_role;
REVOKE ALL ON FUNCTION public.promote_waitlist_entry_internal(uuid, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_waitlist_entry_internal(uuid, integer)
  TO service_role;
REVOKE ALL ON FUNCTION public.notify_mail_in_waitlist_head(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_mail_in_waitlist_head(uuid)
  TO service_role;
REVOKE ALL ON FUNCTION public.request_own_entry_class_change(uuid, uuid, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_own_entry_class_change(uuid, uuid, text, integer) TO authenticated;
REVOKE ALL ON FUNCTION public.create_show_with_children(jsonb, jsonb, jsonb, uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_show_with_children(jsonb, jsonb, jsonb, uuid[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_show_with_children(jsonb, jsonb, jsonb, uuid[]) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
