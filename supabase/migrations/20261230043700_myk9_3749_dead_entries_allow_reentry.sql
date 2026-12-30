-- MYK9-3749: a dog can be entered in a class again after its earlier entry ended
-- 'promotion-expired' (offer ran out) or 'not_accepted' (declined).
--
-- entries_dog_class_unique_idx exempted only 'withdrawn' and 'scratched', so those
-- dead rows blocked a new entry, for staff too. Who may add it again (owner,
-- 2026-12-29): staff after either; an exhibitor online only after an offer ran
-- out. A 'moved' row still holds its class (owner, 2026-12-30): Move back returns
-- the dog. Each body is the latest definition with only the MYK9-3749 lines
-- changed; grants are unchanged.

DROP INDEX public.entries_dog_class_unique_idx;
CREATE UNIQUE INDEX entries_dog_class_unique_idx
  ON public.entries (dog_id, class_id)
  WHERE deleted_at IS NULL
    AND entry_status <> ALL (ARRAY['withdrawn'::text, 'scratched'::text, 'promotion-expired'::text, 'not_accepted'::text]);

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
      AND e.entry_status <> ALL (ARRAY['withdrawn'::text, 'scratched'::text, 'promotion-expired'::text, 'not_accepted'::text])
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

CREATE OR REPLACE FUNCTION public.reverse_move_up_entry(
  p_destination_entry_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_dest             public.entries%ROWTYPE;
  v_source            public.entries%ROWTYPE;
  v_restored_status   text;
  v_restored_check_in text;
  v_status_before_move text;
BEGIN
  SELECT * INTO v_dest
  FROM public.entries
  WHERE id = p_destination_entry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'That entry no longer exists.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.can_manage_show(v_dest.show_id) THEN
    RAISE EXCEPTION 'You do not have permission to move entries in this show.'
      USING ERRCODE = '42501';
  END IF;

  IF v_dest.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'That entry has already been removed.' USING ERRCODE = '22023';
  END IF;

  IF v_dest.moved_from_entry_id IS NULL THEN
    RAISE EXCEPTION 'This entry was not created by a move-up, so there is nothing to move back.'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.entries successor
    WHERE successor.moved_from_entry_id = v_dest.id
      AND successor.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'This move-up has a newer successor and cannot be reversed.'
      USING ERRCODE = '22023';
  END IF;

  IF COALESCE(v_dest.is_scored, false)
     OR COALESCE(v_dest.is_in_ring, false)
     OR v_dest.scoring_started_at IS NOT NULL
     OR v_dest.ring_entry_time IS NOT NULL
     OR COALESCE(v_dest.result_status, 'pending') <> 'pending'
     OR v_dest.final_placement IS NOT NULL
     OR COALESCE(v_dest.points_earned, 0) <> 0
     OR COALESCE(v_dest.search_time_seconds, 0) <> 0
     OR COALESCE(v_dest.area1_time_seconds, 0) <> 0
     OR COALESCE(v_dest.area2_time_seconds, 0) <> 0
     OR COALESCE(v_dest.area3_time_seconds, 0) <> 0
     OR COALESCE(v_dest.area4_time_seconds, 0) <> 0
     OR COALESCE(v_dest.area5_time_seconds, 0) <> 0
     OR COALESCE(v_dest.element_time_seconds, 0) <> 0
     OR COALESCE(v_dest.total_faults, 0) <> 0
     OR COALESCE(v_dest.total_correct_finds, 0) <> 0
     OR COALESCE(v_dest.total_score, 0) <> 0
     OR COALESCE(v_dest.total_incorrect_finds, 0) <> 0
     OR COALESCE(v_dest.no_finish_count, 0) <> 0
     OR COALESCE(v_dest.points_possible, 0) <> 0
     OR v_dest.scoring_completed_at IS NOT NULL
     OR v_dest.check_in_status IN ('in-ring', 'completed') THEN
    RAISE EXCEPTION 'This run has already started, so the move-up can no longer be reversed.'
      USING ERRCODE = '22023';
  END IF;

  -- MYK9-2122: the destination itself holds a waiting class change request (it
  -- was moved here, then the exhibitor asked to change again). Reversing now
  -- would carry its waiting status onto the source and soft-delete the row that
  -- holds the class asked for, so the request is answered first.
  IF COALESCE(v_dest.entry_status, '') IN ('move-up-requested', 'move_up_requested')
     AND v_dest.class_change_target_class_id IS NOT NULL THEN
    RAISE EXCEPTION 'This entry has a class change request waiting. Accept or decline it first.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_source
  FROM public.entries
  WHERE id = v_dest.moved_from_entry_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_source.deleted_at IS NOT NULL
     OR COALESCE(v_source.entry_status, '') <> 'moved' THEN
    RAISE EXCEPTION 'The original entry is no longer there to restore.'
      USING ERRCODE = '22023';
  END IF;

  IF v_source.show_id IS DISTINCT FROM v_dest.show_id
     OR NOT public.can_manage_show(v_source.show_id) THEN
    RAISE EXCEPTION 'The original entry is no longer there to restore.'
      USING ERRCODE = '22023';
  END IF;

  v_restored_status := CASE
    WHEN COALESCE(v_dest.entry_status, '') IN ('', 'moved') THEN 'confirmed'
    ELSE v_dest.entry_status
  END;

  -- MYK9-2122: a class change request was waiting when THIS move began. The
  -- status before the move comes from the capture trigger's history, never from
  -- leftover request columns (see the header). move_up_entry folded the request
  -- to 'confirmed' on the destination; undoing the move puts it back to waiting,
  -- with the class asked for still set. No history row: restores as before.
  SELECT h.previous_status
    INTO v_status_before_move
    FROM public.entry_status_history h
   WHERE h.entry_id = v_source.id
     AND h.new_status = 'moved'
   ORDER BY h.changed_at DESC, h.id DESC
   LIMIT 1;

  IF v_restored_status = 'confirmed'
     AND v_status_before_move IN ('move-up-requested', 'move_up_requested')
     AND v_source.class_change_target_class_id IS NOT NULL THEN
    v_restored_status := 'move-up-requested';
  END IF;

  v_restored_check_in := CASE
    WHEN v_dest.check_in_status = 'checked-in'
      AND (SELECT trial_id FROM public.classes WHERE id = v_source.class_id)
          IS NOT DISTINCT FROM
          (SELECT trial_id FROM public.classes WHERE id = v_dest.class_id)
      AND COALESCE(v_source.check_in_status, 'no-status') = 'no-status'
    THEN 'checked-in'
    ELSE v_source.check_in_status
  END;

  UPDATE public.entries
  SET entry_status = v_restored_status,
      check_in_status = v_restored_check_in
  WHERE id = v_source.id;

  UPDATE public.entries
  SET deleted_at = now()
  WHERE id = p_destination_entry_id;

  RETURN v_source.id;
END;
$function$;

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
       -- MYK9-3749: declined and moved entries stay closed to the exhibitor.
      AND x.entry_status <> ALL (ARRAY['withdrawn'::text, 'scratched'::text, 'promotion-expired'::text])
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

CREATE OR REPLACE FUNCTION public.request_entry_draw(
  p_class_id uuid,
  p_exhibitor_id uuid,
  p_dog_id uuid,
  p_handler_id uuid DEFAULT NULL,
  p_handler_name text DEFAULT NULL,
  p_joined_via text DEFAULT 'online'
)
RETURNS public.entry_draw_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
  v_show_status text;
  v_method text;
  v_online boolean;
  v_open timestamptz;
  v_close timestamptz;
  v_open_time time;
  v_close_time time;
  v_opens timestamptz;
  v_closes timestamptz;
  v_draw_closes timestamptz;
  v_is_manager boolean;
  v_row public.entry_draw_requests;
BEGIN
  IF p_joined_via NOT IN ('online', 'mail_in') THEN
    RAISE EXCEPTION 'Invalid draw request channel';
  END IF;

  -- Take the show's draw lock before reading the method, so a concurrent method change
  -- (which takes the same lock in its trigger) cannot slip between the check and the insert.
  SELECT t.show_id INTO v_show_id
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  WHERE c.id = p_class_id AND c.deleted_at IS NULL AND t.deleted_at IS NULL;

  IF FOUND THEN
    PERFORM pg_advisory_xact_lock(hashtext('entry_draw:' || v_show_id::text));
  END IF;

  SELECT t.show_id, s.status, s.entry_method, s.online_entries_enabled,
         s.entry_open_date, s.entry_close_date, s.entry_open_time, s.entry_close_time
  INTO v_show_id, v_show_status, v_method, v_online, v_open, v_close, v_open_time, v_close_time
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  JOIN public.shows s ON s.id = t.show_id
  WHERE c.id = p_class_id
    AND c.deleted_at IS NULL
    AND t.deleted_at IS NULL
    AND s.deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'class % not found', p_class_id USING ERRCODE = 'P0002';
  END IF;

  v_is_manager := public.is_show_secretary(v_show_id) OR public.is_site_admin();

  IF NOT v_is_manager
     AND COALESCE(v_show_status <> ALL (ARRAY['published', 'upcoming']), true) THEN
    RAISE EXCEPTION 'class % not found', p_class_id USING ERRCODE = 'P0002';
  END IF;

  IF v_method <> 'random_draw' THEN
    RAISE EXCEPTION 'This show does not use a random draw' USING ERRCODE = '55000';
  END IF;

  IF COALESCE(v_show_status, '') NOT IN ('draft', 'published', 'upcoming') THEN
    RAISE EXCEPTION 'This show is not taking draw entries' USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.dogs d WHERE d.id = p_dog_id AND d.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'dog % not found', p_dog_id USING ERRCODE = 'P0002';
  END IF;

  IF p_joined_via = 'mail_in' AND NOT v_is_manager THEN
    RAISE EXCEPTION 'Only show secretaries may key mailed entries';
  END IF;

  -- MYK9-3072: a mailed entry for an owner with no myK9 account has no exhibitor profile. Only the secretary
  -- keys it, and the dog must have an owner on record, so the desk knows whose entry it is.
  IF p_exhibitor_id IS NULL THEN
    IF p_joined_via <> 'mail_in' OR NOT v_is_manager THEN
      RAISE EXCEPTION 'An exhibitor is required unless the secretary keys a mailed entry'
        USING ERRCODE = '22004';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.dogs d WHERE d.id = p_dog_id AND d.owner_id IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Add the dog''s owner before keying a mailed entry for an owner with no account'
        USING ERRCODE = '22004';
    END IF;
  END IF;

  IF NOT v_is_manager
     AND NOT (
       EXISTS (
         SELECT 1 FROM public.exhibitor_profiles ep
         WHERE ep.id = p_exhibitor_id AND ep.auth_user_id = (SELECT auth.uid())
       )
       AND EXISTS (
         SELECT 1 FROM public.dogs d
         WHERE d.id = p_dog_id
           AND (d.owner_id = public.get_my_person_id() OR d.co_owner_id = public.get_my_person_id())
       )
     ) THEN
    RAISE EXCEPTION 'Caller cannot enter this dog';
  END IF;

  IF p_exhibitor_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles ep WHERE ep.id = p_exhibitor_id) THEN
    RAISE EXCEPTION 'exhibitor % not found', p_exhibitor_id USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (SELECT 1 FROM public.draw_runs d WHERE d.show_id = v_show_id) THEN
    RAISE EXCEPTION 'The draw for this show has already run, so draw entries are closed'
      USING ERRCODE = '55000';
  END IF;

  -- A retry by the same exhibitor is a no-op.
  SELECT * INTO v_row
  FROM public.entry_draw_requests r
  WHERE r.class_id = p_class_id AND r.dog_id = p_dog_id AND r.status = 'requested';

  IF FOUND THEN
    IF v_row.exhibitor_id IS NOT DISTINCT FROM p_exhibitor_id THEN
      RETURN v_row;
    END IF;
    RAISE EXCEPTION 'This dog already has a draw entry in this class under another exhibitor. Contact the show secretary'
      USING ERRCODE = '42501';
  END IF;

  -- Only a mailed entry keyed by the secretary skips the window; a secretary's own online
  -- request follows the same rules as every exhibitor.
  IF p_joined_via <> 'mail_in' THEN
    SELECT w.opens_at, w.closes_at INTO v_opens, v_closes
    FROM private.show_entry_window(v_show_id, v_open, v_open_time, v_close, v_close_time) w;

    IF v_opens IS NOT NULL AND now() < v_opens THEN
      RAISE EXCEPTION 'entry period has not opened for show %', v_show_id USING ERRCODE = '42501';
    END IF;
    IF v_closes IS NOT NULL AND now() >= v_closes THEN
      RAISE EXCEPTION 'entry period has closed for show %', v_show_id USING ERRCODE = '42501';
    END IF;
    IF v_online IS NOT TRUE THEN
      RAISE EXCEPTION 'online entries are not open for show %', v_show_id USING ERRCODE = '42501';
    END IF;
    -- MYK9-3091: online draw requests stop when the draw period ends (the earlier of the show's own
    -- draw period end and the entry close). Worded for the exhibitor (55000 is shown as written).
    v_draw_closes := private.show_draw_closes_at(v_show_id);
    IF v_draw_closes IS NOT NULL AND now() >= v_draw_closes THEN
      RAISE EXCEPTION 'The draw period for this show has ended. The secretary runs the draw next; any places left after it are taken in the order received until entries close.'
        USING ERRCODE = '55000';
    END IF;
  END IF;

  IF NOT private.entry_draw_class_enterable(p_class_id, v_show_id) THEN
    RAISE EXCEPTION 'This class cannot be entered: it was cancelled, has started or has finished'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.entries e
    WHERE e.class_id = p_class_id AND e.dog_id = p_dog_id AND e.deleted_at IS NULL
      -- MYK9-3749: staff are held only by entries_dog_class_unique_idx's predicate;
      -- an exhibitor also stays out after a declined or moved entry.
      AND e.entry_status <> ALL (
        CASE WHEN v_is_manager
          THEN ARRAY['withdrawn', 'scratched', 'promotion-expired', 'not_accepted']
          ELSE ARRAY['withdrawn', 'scratched', 'promotion-expired']
        END
      )
  ) THEN
    RAISE EXCEPTION 'This dog already has an entry in this class' USING ERRCODE = '23505';
  END IF;

  -- MYK9-3072 (Codex PR 5293 r1): a request the draw could not file blocks every other request, since the
  -- wait-list waiver trigger raises inside the draw. Ask for the club's waivers here, as entries do.
  PERFORM private.check_entry_waivers(v_show_id, p_dog_id);

  INSERT INTO public.entry_draw_requests (
    show_id, class_id, exhibitor_id, dog_id, handler_id, handler_name, joined_via
  )
  VALUES (
    v_show_id, p_class_id, p_exhibitor_id, p_dog_id, p_handler_id,
    NULLIF(btrim(COALESCE(p_handler_name, '')), ''), p_joined_via
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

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

    IF EXISTS (
      SELECT 1
      FROM public.entries e
      WHERE e.dog_id = p_dog_id
        AND e.class_id = p_class_id
        AND e.deleted_at IS NULL
        AND e.entry_status = 'moved'
    ) THEN
      RAISE EXCEPTION 'This class cannot be waitlisted, because the dog was moved out of it. Use Move back on the new entry instead: %', v_class_label
        USING ERRCODE = '42501';
    END IF;

    v_waitlist_state := public.show_waitlist_state(v_show_id);
    IF v_waitlist_state = 'full' THEN
      RAISE EXCEPTION 'The waitlist is full. Raise the waitlist size in Waitlist settings to add this dog: %', v_class_label
        USING ERRCODE = '42501';
    ELSIF v_waitlist_state = 'closed' THEN
      RAISE EXCEPTION 'The waitlist has closed (it ends no later than entries do). Add this dog as a late entry instead: %', v_class_label
        USING ERRCODE = '42501';
    END IF;

    -- MYK9-3667: the desk has no profile to send (RLS), so a mail-in row takes the dog owner's.
    -- p.auth_user_id is the authority on whose sign-in a person is (get_my_person_id).
    IF p_joined_via = 'mail_in' AND p_exhibitor_id IS NULL THEN
      SELECT ep.id
      INTO p_exhibitor_id
      FROM public.dogs d
      JOIN public.people p ON p.id = d.owner_id
      JOIN public.exhibitor_profiles ep
        ON ep.person_id = p.id AND ep.auth_user_id = p.auth_user_id
      WHERE d.id = p_dog_id;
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
    ELSIF v_capacity.denial_reason = 'dog entry in this class was declined' THEN
      RAISE EXCEPTION 'This class cannot be entered online again after the entry was declined. Contact the show secretary: %', v_class_label
        USING ERRCODE = '42501';
    ELSIF v_capacity.denial_reason = 'dog was moved out of this class' THEN
      RAISE EXCEPTION 'This class cannot be entered online again after the dog was moved out of it. Ask the show secretary about moving it back: %', v_class_label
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

-- Execute decisions, restating the grants these functions already have.
REVOKE ALL ON FUNCTION public.move_up_entry(uuid, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.move_up_entry(uuid, uuid, uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.reverse_move_up_entry(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reverse_move_up_entry(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.evaluate_entry_capacity(uuid, uuid, uuid, uuid, text, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evaluate_entry_capacity(uuid, uuid, uuid, uuid, text, boolean, text) TO service_role;
REVOKE ALL ON FUNCTION public.request_own_entry_class_change(uuid, uuid, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_own_entry_class_change(uuid, uuid, text, integer) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.request_entry_draw(uuid, uuid, uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_entry_draw(uuid, uuid, uuid, uuid, text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.add_to_waitlist(uuid, uuid, uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_to_waitlist(uuid, uuid, uuid, uuid, text, text) TO authenticated, service_role;
