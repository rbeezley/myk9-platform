-- MYK9-3826: the class combinations UKC Nosework forbids, refused like the ASCA Level C rule.
--
-- UKC Official Nosework Rulebook (effective 2020-01-01, revised 2021-10-15), Ch. 1 §13, within one
-- trial:
--   * not both the A and B sections of one class;
--   * not the A section of two classes in one element;
--   * not the B section of Advanced or higher with the A section of a lower level in that element.
-- Handler Discrimination counts as an element.
--
-- The MYK9-3686 triggers and hold_cart_spots (20261228052300) already call one conflict function
-- on every way in: online, mail-in, move-up, wait list, random draw, cart and Pay. This replaces
-- that function's rule with one that knows both registries. The functions keep their ASCA names.
-- reverse_move_up_entry removes the new entry before restoring the old one, and hold_cart_spots
-- reports 'ukc class rules' for a UKC line.
--
-- Deploy order: push before or with the front end, then deploy stripe-checkout (it words the new
-- reason; until then Pay says only that the class cannot be entered online). Existing rows are not
-- re-checked. Behavioral test: supabase/tests/myk9_3826_ukc_class_mix_test.sql.
-- Rollback: restore private.asca_level_c_conflict, private.refuse_asca_level_c and
--           public.hold_cart_spots from 20261228052300 and public.reverse_move_up_entry from
--           20261230043700, then drop private.class_pair_refused.

BEGIN;

SET LOCAL lock_timeout = '5s';

-- Whether a dog may not hold both classes in one trial. The class step applies the same rule.
CREATE FUNCTION private.class_pair_refused(
  p_registry text,
  p_element text,
  p_level text,
  p_section text,
  p_other_element text,
  p_other_level text,
  p_other_section text
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  WITH pair AS (
    SELECT
      lower(btrim(coalesce(p_element, ''))) AS element,
      lower(btrim(coalesce(p_level, ''))) AS level,
      upper(btrim(coalesce(p_section, ''))) AS section,
      lower(btrim(coalesce(p_other_element, ''))) AS other_element,
      lower(btrim(coalesce(p_other_level, ''))) AS other_level,
      upper(btrim(coalesce(p_other_section, ''))) AS other_section
  ), ranked AS (
    SELECT pair.*,
      -- Handler Discrimination calls its third level Excellent.
      pg_catalog.array_position(ladder, pg_catalog.replace(pair.level, 'excellent', 'superior')) AS rank,
      pg_catalog.array_position(
        ladder, pg_catalog.replace(pair.other_level, 'excellent', 'superior')
      ) AS other_rank
    FROM pair,
      (VALUES (ARRAY['novice', 'advanced', 'superior', 'master', 'elite'])) AS l(ladder)
  )
  SELECT coalesce(CASE p_registry
    WHEN 'ASCA' THEN level <> other_level AND 'C' IN (section, other_section)
    WHEN 'UKC' THEN
      element = other_element
      AND section IN ('A', 'B') AND other_section IN ('A', 'B')
      AND (
        level = other_level
        OR (section = 'A' AND other_section = 'A')
        OR (section = 'B' AND other_section = 'A' AND rank > other_rank)
        OR (section = 'A' AND other_section = 'B' AND other_rank > rank)
      )
    ELSE false
  END, false)
  FROM ranked;
$$;

REVOKE ALL ON FUNCTION private.class_pair_refused(text, text, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.asca_level_c_conflict(
  p_dog_id uuid,
  p_class_id uuid,
  p_exclude_entry_id uuid DEFAULT NULL,
  p_cart_id uuid DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_trial_id uuid;
  v_registry text;
  v_element text;
  v_level text;
  v_section text;
  v_other text;
BEGIN
  SELECT c.trial_id, t.registry_id, c.element, c.level, c.section
  INTO v_trial_id, v_registry, v_element, v_level, v_section
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  WHERE c.id = p_class_id
    AND t.registry_id IN ('ASCA', 'UKC');  -- MYK9-3826

  IF NOT FOUND OR p_dog_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Two writers for the same dog and trial take turns, so neither misses the other's row.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('ascalevelc:' || p_dog_id::text || ':' || v_trial_id::text)
  );

  -- The dog already holds this very class (paying for it, or a restore): the rule was met then.
  IF EXISTS (
    SELECT 1 FROM public.entries e
    WHERE e.dog_id = p_dog_id AND e.class_id = p_class_id AND e.deleted_at IS NULL
      AND e.id IS DISTINCT FROM p_exclude_entry_id
      AND private.asca_entry_holds(e.entry_status, e.check_in_status)
  ) THEN
    RETURN NULL;
  END IF;

  SELECT concat_ws(' ', c.element, c.level, nullif(c.section, ''))
  INTO v_other
  FROM public.classes c
  WHERE c.trial_id = v_trial_id
    AND c.id <> p_class_id
    -- MYK9-3826: the rule itself, per registry.
    AND private.class_pair_refused(
      v_registry, v_element, v_level, v_section, c.element, c.level, c.section
    )
    AND (
      EXISTS (
        SELECT 1 FROM public.entries e
        WHERE e.class_id = c.id AND e.dog_id = p_dog_id AND e.deleted_at IS NULL
          AND e.id IS DISTINCT FROM p_exclude_entry_id
          AND private.asca_entry_holds(e.entry_status, e.check_in_status)
      )
      OR EXISTS (
        SELECT 1 FROM public.cart_spot_holds h
        JOIN public.entry_cart_items hi ON hi.id = h.cart_item_id
        WHERE h.class_id = c.id AND hi.dog_id = p_dog_id
          AND h.released_at IS NULL AND h.expires_at > now()
      )
      OR EXISTS (
        SELECT 1 FROM public.waitlist_entries w
        WHERE w.class_id = c.id AND w.dog_id = p_dog_id AND w.status IN ('waiting', 'offered')
      )
      OR EXISTS (
        SELECT 1 FROM public.entry_draw_requests r
        WHERE r.class_id = c.id AND r.dog_id = p_dog_id AND r.status = 'requested'
      )
      OR EXISTS (
        SELECT 1 FROM public.entry_cart_items i
        WHERE i.cart_id = p_cart_id AND i.class_id = c.id AND i.dog_id = p_dog_id
      )
    )
  ORDER BY c.element, c.level, c.section
  LIMIT 1;

  RETURN v_other;
END;
$$;

COMMENT ON FUNCTION private.asca_level_c_conflict(uuid, uuid, uuid, uuid) IS
  'MYK9-3686, MYK9-3826: the class that keeps a dog out of p_class_id under the ASCA Level C or UKC class rules, or NULL.';

CREATE OR REPLACE FUNCTION private.refuse_asca_level_c()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_other text;
BEGIN
  IF TG_ARGV[0] = 'entry' THEN
    -- MYK9-3826: an upsert of a row that exists fires the INSERT trigger first. The UPDATE
    -- trigger judges it, so scoring or check-in sent that way is never refused here.
    IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM public.entries e WHERE e.id = NEW.id) THEN
      RETURN NEW;
    END IF;

    IF NEW.deleted_at IS NOT NULL
       OR NOT private.asca_entry_holds(NEW.entry_status, NEW.check_in_status) THEN
      RETURN NEW;
    END IF;
    -- Only a change that puts the dog into the class is judged: a new class or dog, or an ended
    -- row coming back. Scoring, check-in and payment writes on a held entry never are.
    IF TG_OP = 'UPDATE' THEN
      IF NEW.class_id IS NOT DISTINCT FROM OLD.class_id
         AND NEW.dog_id IS NOT DISTINCT FROM OLD.dog_id
         AND OLD.deleted_at IS NULL
         AND private.asca_entry_holds(OLD.entry_status, OLD.check_in_status) THEN
        RETURN NEW;
      END IF;
    END IF;
  END IF;

  v_other := private.asca_level_c_conflict(
    NEW.dog_id,
    NEW.class_id,
    CASE WHEN TG_ARGV[0] = 'entry' THEN NEW.id END,
    CASE WHEN TG_ARGV[0] = 'cart' THEN (pg_catalog.to_jsonb(NEW) ->> 'cart_id')::uuid END
  );

  IF v_other IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.classes c JOIN public.trials t ON t.id = c.trial_id
      WHERE c.id = NEW.class_id AND t.registry_id = 'UKC'
    ) THEN
      RAISE EXCEPTION 'UKC does not allow this class with % in the same trial, and this dog already has it.', v_other
        USING ERRCODE = '23514', HINT = 'ukc_class_mix';
    END IF;
    RAISE EXCEPTION 'ASCA does not allow a Level C class and a class of another level in the same trial. This dog already has % in this trial.', v_other
      USING ERRCODE = '23514', HINT = 'asca_level_c';
  END IF;
  RETURN NEW;
END;
$$;

-- Copied from 20261230043700 (MYK9-3749); only the order of the last two writes changed.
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

  -- MYK9-3826: the destination goes first, so the class rule judges the restored entry
  -- against what the dog will hold, not against the class it is leaving.
  UPDATE public.entries
  SET deleted_at = now()
  WHERE id = p_destination_entry_id;

  UPDATE public.entries
  SET entry_status = v_restored_status,
      check_in_status = v_restored_check_in
  WHERE id = v_source.id;

  RETURN v_source.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.reverse_move_up_entry(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reverse_move_up_entry(uuid) TO authenticated, service_role;

-- Copied from 20261228052300 (MYK9-3686); the change is marked MYK9-3826.
CREATE OR REPLACE FUNCTION public.hold_cart_spots(
  p_cart_id uuid,
  p_lease_id uuid,
  p_expires_at timestamptz,
  p_expected_updated_at timestamptz,
  p_checkout_session_id text DEFAULT NULL
)
RETURNS TABLE (
  outcome text,
  cart_item_id uuid,
  class_id uuid,
  dog_id uuid,
  allow_waitlist boolean,
  denial_reason text
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_status text;
  v_updated_at timestamptz;
  v_linked_session text;
  v_lease_until timestamptz;
  v_line record;
  v_capacity record;
  v_hold_id uuid;
  v_asca_conflict text;
  v_expires_at timestamptz;
  v_held uuid[] := ARRAY[]::uuid[];
  v_refused jsonb := '[]'::jsonb;
BEGIN
  IF p_cart_id IS NULL OR p_lease_id IS NULL OR p_expires_at IS NULL
     OR p_expected_updated_at IS NULL THEN
    RAISE EXCEPTION 'hold_cart_spots: cart, lease, expiry and the cart''s read stamp are required'
      USING ERRCODE = '22023';
  END IF;
  -- A Stripe Checkout page lives between 30 minutes and 24 hours.
  IF p_expires_at <= now() OR p_expires_at > now() + interval '24 hours' THEN
    RAISE EXCEPTION 'hold_cart_spots: expiry % is not within the next 24 hours', p_expires_at
      USING ERRCODE = '22023';
  END IF;

  v_lease_until := public.require_cart_checkout_lease(p_cart_id, p_lease_id);
  -- Not yet tied to a page: it ends with the lease.
  v_expires_at := CASE
    WHEN p_checkout_session_id IS NULL THEN LEAST(p_expires_at, v_lease_until)
    ELSE p_expires_at
  END;

  SELECT c.status, c.updated_at, c.stripe_checkout_session_id
    INTO v_status, v_updated_at, v_linked_session
  FROM public.entry_carts c
  WHERE c.id = p_cart_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hold_cart_spots: cart % not found', p_cart_id
      USING ERRCODE = 'P0002';
  END IF;
  IF v_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'hold_cart_spots: cart % is %, not active', p_cart_id, v_status
      USING ERRCODE = '55000';
  END IF;
  -- The cart this call holds for must be the cart the caller read (Codex P2 on
  -- #2755): an edit from another tab bumps updated_at and severs the page
  -- link, and holds tied to a page the cart no longer links would outlive
  -- end_cart_checkout and block other exhibitors until they expire.
  IF v_updated_at IS DISTINCT FROM p_expected_updated_at
     OR (p_checkout_session_id IS NOT NULL
         AND v_linked_session IS DISTINCT FROM p_checkout_session_id) THEN
    RETURN QUERY SELECT 'cart_changed'::text, NULL::uuid, NULL::uuid, NULL::uuid,
      NULL::boolean, NULL::text;
    RETURN;
  END IF;

  -- This Pay replaces any earlier one on the cart. Under the lease no other
  -- checkout is running, so the only page these could belong to is the one
  -- this Pay retired (or is re-holding).
  UPDATE public.cart_spot_holds h
     SET released_at = now(),
         release_reason = 'replaced'
   WHERE h.cart_id = p_cart_id
     AND h.released_at IS NULL;

  FOR v_line IN
    SELECT i.id, i.class_id, i.dog_id, public.class_allows_waitlist(cl.id) AS allow_waitlist
    FROM public.entry_cart_items i
    JOIN public.classes cl ON cl.id = i.class_id
    WHERE i.cart_id = p_cart_id
      AND i.entry_id IS NULL
    ORDER BY i.created_at, i.id
  LOOP
    -- The payment rule itself, under its locks (held until commit). No
    -- exhibitor: a full class answers 'denied' and writes no wait-list row.
    SELECT * INTO v_capacity
    FROM public.evaluate_entry_capacity(
      v_line.class_id, v_line.dog_id, NULL, NULL, 'self_service', false
    );

    -- MYK9-3686: the line may have been saved before the dog took a class it cannot sit beside.
    -- Asked after the capacity rule, so the show lock is always taken before the dog's.
    v_asca_conflict := private.asca_level_c_conflict(v_line.dog_id, v_line.class_id, NULL, p_cart_id);

    IF v_capacity.outcome = 'available' AND v_asca_conflict IS NULL THEN
      INSERT INTO public.cart_spot_holds (
        cart_id, cart_item_id, class_id, stripe_checkout_session_id, expires_at
      )
      VALUES (p_cart_id, v_line.id, v_line.class_id, p_checkout_session_id, v_expires_at)
      RETURNING id INTO v_hold_id;
      v_held := v_held || v_hold_id;
    ELSE
      v_refused := v_refused || jsonb_build_object(
        'cart_item_id', v_line.id,
        'class_id', v_line.class_id,
        'dog_id', v_line.dog_id,
        'allow_waitlist', v_line.allow_waitlist,
        'denial_reason', CASE
          -- MYK9-3826: the reason names the sport whose rule refused the line.
          WHEN v_asca_conflict IS NOT NULL THEN CASE
            WHEN EXISTS (
              SELECT 1 FROM public.classes c JOIN public.trials t ON t.id = c.trial_id
              WHERE c.id = v_line.class_id AND t.registry_id = 'UKC'
            ) THEN 'ukc class rules'
            ELSE 'asca level c'
          END
          ELSE v_capacity.denial_reason
        END
      );
    END IF;
  END LOOP;

  IF jsonb_array_length(v_refused) > 0 THEN
    -- All or nothing: a cart that cannot be entered whole holds nothing.
    DELETE FROM public.cart_spot_holds h WHERE h.id = ANY (v_held);
    RETURN QUERY
    SELECT 'refused'::text,
           (r ->> 'cart_item_id')::uuid,
           (r ->> 'class_id')::uuid,
           (r ->> 'dog_id')::uuid,
           (r ->> 'allow_waitlist')::boolean,
           r ->> 'denial_reason'
    FROM jsonb_array_elements(v_refused) AS r;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT 'held'::text, h.cart_item_id, h.class_id, i.dog_id,
         public.class_allows_waitlist(cl.id), NULL::text
  FROM public.cart_spot_holds h
  JOIN public.entry_cart_items i ON i.id = h.cart_item_id
  JOIN public.classes cl ON cl.id = h.class_id
  WHERE h.id = ANY (v_held)
  ORDER BY i.created_at, i.id;
END;
$$;

COMMENT ON FUNCTION public.hold_cart_spots(uuid, uuid, timestamptz, timestamptz, text) IS
  'MYK9-1012: under the cart''s checkout lease, hold a spot for every new line under '
  'evaluate_entry_capacity''s locks, or hold nothing and return the refused lines. Replaces '
  'the cart''s earlier holds. service_role only (stripe-checkout).';

REVOKE ALL ON FUNCTION public.hold_cart_spots(uuid, uuid, timestamptz, timestamptz, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hold_cart_spots(uuid, uuid, timestamptz, timestamptz, text) TO service_role;

COMMIT;
