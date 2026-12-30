-- =============================================================================
-- MYK9-3747: one rule for which entries hold a spot in a class.
--
-- public.spot_holding_entry_statuses() is the list. Every capacity reader and
-- judge_day_summary ask it instead of spelling their own copy. The app's same
-- list is SEAT_HOLDING_ENTRY_STATUSES (utils/waitlistCountSelectors.ts), pinned
-- by test/database/spotHoldingStatuses.source.test.ts.
--
-- Two copies had drifted and change behaviour here:
--   check_class_availability now counts 'move-up-requested';
--   the capacity_override stamp now covers 'move-up-requested' and 'waitlisted'.
-- Every other body is its latest definition with only the list replaced
-- (evaluate_entry_capacity from 20261230043700, MYK9-3749; the rest
-- md5-checked against prod 2026-12-29). Each ACL is restated unchanged.
--
-- A constant IMMUTABLE function is folded at plan time, so the readers keep
-- their plans.
-- =============================================================================

SET lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.spot_holding_entry_statuses()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT ARRAY[
    'submitted', 'paid', 'confirmed', 'checked-in', 'competing', 'in-ring',
    'pending-payment',
    -- a waiting class change request has not left its class (MYK9-1929)
    'move-up-requested',
    -- a wait-listed entry keeps its spot (MYK9-2846)
    'waitlisted'
  ]::text[]
$$;

-- In public, not private: judge_day_summary and the two total helpers run as
-- their caller (SECURITY INVOKER), and no client or service role has USAGE on
-- private, so a direct call of a helper would fail there.
REVOKE ALL ON FUNCTION public.spot_holding_entry_statuses() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.spot_holding_entry_statuses() TO authenticated, service_role;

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
  counted AS (
    SELECT
      r.*,
      (
        SELECT COUNT(*)::integer
        FROM public.entries e
        WHERE e.class_id = r.id
          AND e.entry_status = ANY (public.spot_holding_entry_statuses())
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
      (COALESCE(c.max_entries, 0) > 0 AND c.entry_count >= c.max_entries) AS class_full,
      tj.person_id AS judge_id,
      tj.available AS judge_day_available,
      COALESCE(tj.available <= 0, false) AS judge_day_full
    FROM counted c
    LEFT JOIN tightest_judge_day tj ON tj.class_id = c.id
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
         -- MYK9-3749: an expired or declined row stays unpaid but holds no line, and
         -- can now sit beside a withdrawn one.
         AND e.entry_status <> ALL (ARRAY['promotion-expired', 'not_accepted'])
     ) THEN
    outcome := 'denied';
    waitlist_entry_id := NULL;
    waitlist_position := NULL;
    capacity_override := false;
    denial_reason := 'dog was withdrawn or pulled from this class';
    RETURN NEXT;
    RETURN;
  END IF;

  -- MYK9-3749 (owner, 2026-12-30): a moved entry still holds its class for everyone
  -- (Move back returns the dog), so nobody can enter or waitlist the pair again.
  IF EXISTS (
       SELECT 1
       FROM public.entries e
       WHERE e.dog_id = p_dog_id
         AND e.class_id = p_class_id
         AND e.deleted_at IS NULL
         AND e.entry_status = 'moved'
     ) THEN
    outcome := 'denied';
    waitlist_entry_id := NULL;
    waitlist_position := NULL;
    capacity_override := false;
    denial_reason := 'dog was moved out of this class';
    RETURN NEXT;
    RETURN;
  END IF;

  -- MYK9-3749 (owner, 2026-12-29): an exhibitor may re-enter a class online after
  -- an offer ran out ('promotion-expired'), but not after the entry was declined.
  -- The unique index no longer refuses a declined one, so this does.
  -- No pending-payment exemption: a declined entry is normally unpaid.
  IF p_submission_source = 'self_service'
     AND NOT COALESCE(p_allow_override, false)
     AND EXISTS (
       SELECT 1
       FROM public.entries e
       WHERE e.dog_id = p_dog_id
         AND e.class_id = p_class_id
         AND e.deleted_at IS NULL
         AND e.entry_status = 'not_accepted'
     ) THEN
    outcome := 'denied';
    waitlist_entry_id := NULL;
    waitlist_position := NULL;
    capacity_override := false;
    denial_reason := 'dog entry in this class was declined';
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT COUNT(*)::integer
  INTO v_class_count
  FROM public.entries e
  WHERE e.class_id = p_class_id
    AND e.entry_status = ANY (public.spot_holding_entry_statuses())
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
      AND e.entry_status = ANY (public.spot_holding_entry_statuses())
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
            AND e.entry_status = ANY (public.spot_holding_entry_statuses())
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
            AND e.entry_status = ANY (public.spot_holding_entry_statuses())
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

CREATE OR REPLACE FUNCTION public.get_judge_day_capacity_live(
  p_judge_id uuid,
  p_show_id uuid,
  p_date date,
  p_exclude_auth_user_id uuid DEFAULT NULL,
  p_count_holds boolean DEFAULT true
)
RETURNS TABLE (
  judge_id uuid,
  show_date date,
  capacity integer,
  confirmed_count integer,
  waitlist_count integer,
  mail_in_reserved integer,
  available_spots integer,
  class_ids uuid[]
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_capacity integer;
  v_override integer;
  v_show_capacity integer;
  v_confirmed integer;
  v_waitlist integer;
  v_reserved integer;
  v_class_ids uuid[];
  v_mail_in_strategy text;
  v_mail_in_value integer;
  v_mail_in_auto_release boolean;
  v_mail_in_release_date date;
BEGIN
  SELECT COALESCE(ARRAY_AGG(DISTINCT ja.class_id), ARRAY[]::uuid[])
  INTO v_class_ids
  FROM public.judge_assignments ja
  JOIN public.classes c ON c.id = ja.class_id
  JOIN public.trials t ON t.id = c.trial_id
  WHERE ja.person_id = p_judge_id
    AND ja.show_id = p_show_id
    AND t.date = p_date
    AND ja.status = 'confirmed';

  SELECT
    s.default_judge_day_capacity,
    s.mail_in_strategy,
    s.mail_in_value,
    s.mail_in_auto_release,
    s.mail_in_release_date
  INTO
    v_show_capacity,
    v_mail_in_strategy,
    v_mail_in_value,
    v_mail_in_auto_release,
    v_mail_in_release_date
  FROM public.shows s
  WHERE s.id = p_show_id;

  SELECT MAX(ja.day_capacity_override)
  INTO v_override
  FROM public.judge_assignments ja
  JOIN public.classes c ON c.id = ja.class_id
  JOIN public.trials t ON t.id = c.trial_id
  WHERE ja.person_id = p_judge_id
    AND ja.show_id = p_show_id
    AND t.date = p_date
    AND ja.status = 'confirmed'
    AND ja.day_capacity_override IS NOT NULL;

  v_capacity := COALESCE(v_override, v_show_capacity, 125);

  v_reserved := 0;
  IF NOT (
    COALESCE(v_mail_in_auto_release, false)
    AND v_mail_in_release_date IS NOT NULL
    AND v_mail_in_release_date <= (now() AT TIME ZONE private.show_time_zone(p_show_id))::date
  ) THEN
    IF v_mail_in_strategy = 'fixed' THEN
      v_reserved := GREATEST(0, COALESCE(v_mail_in_value, 0));
    ELSIF v_mail_in_strategy = 'percentage' THEN
      v_reserved := GREATEST(0, FLOOR(v_capacity::numeric * COALESCE(v_mail_in_value, 0) / 100.0));
    END IF;
  END IF;

  SELECT COUNT(*)
  INTO v_confirmed
  FROM public.entries e
  WHERE e.class_id = ANY(v_class_ids)
    AND e.entry_status = ANY (public.spot_holding_entry_statuses())
    AND e.deleted_at IS NULL;

  -- MYK9-1012: a spot a cart holds at Pay is taken until the hold ends.
  IF p_count_holds THEN
    v_confirmed := v_confirmed + public.held_spot_count(v_class_ids, p_exclude_auth_user_id);
  END IF;

  SELECT COUNT(*)
  INTO v_waitlist
  FROM public.waitlist_entries we
  WHERE we.class_id = ANY(v_class_ids)
    AND we.status = 'waiting';

  judge_id := p_judge_id;
  show_date := p_date;
  capacity := v_capacity;
  confirmed_count := v_confirmed;
  waitlist_count := v_waitlist;
  mail_in_reserved := v_reserved;
  available_spots := GREATEST(0, v_capacity - v_confirmed - v_reserved);
  class_ids := v_class_ids;

  RETURN NEXT;
END;
$$;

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
      AND e.entry_status = ANY (public.spot_holding_entry_statuses())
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

CREATE OR REPLACE FUNCTION public.check_class_availability(p_class_id uuid)
RETURNS TABLE (
  available_spots integer,
  is_available boolean,
  waitlist_position integer,
  entry_limit integer,
  confirmed_count integer
) AS $$
DECLARE
  v_class_limit integer;
  v_confirmed_count integer;
  v_waitlist_count integer;
BEGIN
  SELECT c.max_entries
  INTO v_class_limit
  FROM public.classes c
  WHERE c.id = p_class_id;

  v_class_limit := COALESCE(v_class_limit, 0);

  SELECT COUNT(*)
  INTO v_confirmed_count
  FROM public.entries e
  WHERE e.class_id = p_class_id
    AND e.entry_status = ANY (public.spot_holding_entry_statuses())
    AND e.deleted_at IS NULL;

  SELECT COUNT(*)
  INTO v_waitlist_count
  FROM public.waitlist_entries we
  WHERE we.class_id = p_class_id
    AND we.status = 'waiting';

  available_spots := GREATEST(0, v_class_limit - v_confirmed_count);
  is_available := v_class_limit = 0 OR available_spots > 0;
  waitlist_position := v_waitlist_count + 1;
  entry_limit := v_class_limit;
  confirmed_count := v_confirmed_count;

  RETURN NEXT;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public;

CREATE OR REPLACE FUNCTION private.entries_server_capacity_override()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_capacity record;
BEGIN
  IF current_setting('myk9.entries_direct_write', true) IS DISTINCT FROM 'on' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.capacity_override := OLD.capacity_override;
    RETURN NEW;
  END IF;

  NEW.capacity_override := false;

  IF NEW.class_id IS NULL
     OR NEW.deleted_at IS NOT NULL
     -- The statuses that hold a spot (the one rule, MYK9-3747).
     OR NEW.entry_status IS NULL
     OR NOT (NEW.entry_status = ANY (public.spot_holding_entry_statuses()))
  THEN
    RETURN NEW;
  END IF;

  SELECT *
  INTO v_capacity
  FROM public.evaluate_entry_capacity(
    NEW.class_id,
    NEW.dog_id,
    NULL,
    NEW.handler_id,
    'show_desk',
    true
  );

  NEW.capacity_override := COALESCE(v_capacity.capacity_override, false);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE VIEW public.judge_day_summary (
  show_id, judge_id, judge_name, show_date, class_ids, class_names,
  confirmed_count, waitlist_count
)
WITH (security_invoker = true)
AS
SELECT ja.show_id,
    ja.person_id AS judge_id,
    (p.first_name || ' '::text) || p.last_name AS judge_name,
    t.date AS show_date,
    array_agg(DISTINCT c.id) AS class_ids,
    array_agg(DISTINCT c.name) AS class_names,
    count(DISTINCT e.id) FILTER (
      WHERE e.entry_status = ANY (public.spot_holding_entry_statuses()) AND e.deleted_at IS NULL
    ) + public.manager_held_spot_count(ja.show_id, array_agg(DISTINCT c.id)) AS confirmed_count,
    count(DISTINCT we.id) FILTER (WHERE we.status = 'waiting'::text) AS waitlist_count
FROM public.judge_assignments ja
JOIN public.people p ON p.id = ja.person_id
JOIN public.classes c ON c.id = ja.class_id
JOIN public.trials t ON t.id = c.trial_id
LEFT JOIN public.entries e ON e.class_id = c.id
LEFT JOIN public.waitlist_entries we ON we.class_id = c.id
WHERE ja.status = 'confirmed'::text
GROUP BY ja.show_id, ja.person_id, p.first_name, p.last_name, t.date;

-- Grants restated as they are applied today.
REVOKE ALL ON FUNCTION public.class_entry_availability(uuid[], uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.class_entry_availability(uuid[], uuid, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.evaluate_entry_capacity(uuid, uuid, uuid, uuid, text, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evaluate_entry_capacity(uuid, uuid, uuid, uuid, text, boolean, text) TO service_role;
REVOKE ALL ON FUNCTION public.notify_mail_in_waitlist_head(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_mail_in_waitlist_head(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.show_entry_total_remaining(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.show_entry_total_remaining(uuid, uuid, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.trial_entry_total_remaining(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trial_entry_total_remaining(uuid, uuid, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.get_judge_day_capacity_live(uuid, uuid, date, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_judge_day_capacity_live(uuid, uuid, date, uuid, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.promote_waitlist_entry_internal(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_waitlist_entry_internal(uuid, integer) TO service_role;
REVOKE ALL ON FUNCTION public.check_class_availability(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_class_availability(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION private.entries_server_capacity_override() FROM PUBLIC, anon, authenticated;

RESET lock_timeout;
