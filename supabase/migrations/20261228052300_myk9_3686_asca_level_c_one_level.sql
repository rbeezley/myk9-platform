-- MYK9-3686: an ASCA dog may not hold a Level C class and a class of another level in one trial.
--
-- ASCA Scent Detection rules (June 2026) §5.2.6, §6.2.6, §7.2.6, §8.2.4: "Dogs may not compete in
-- Novice Level C element class and any other element class (different level) in one trial." A base
-- class and a Level C class of the SAME level are allowed, and so are two levels with no Level C.
--
-- What holds a class: an entry that is still on (not withdrawn, declined, expired, moved, absent or
-- pulled), a waiting or offered wait-list row, a random-draw request, and a spot a cart holds while
-- its card payment is open.
--
-- The entry wizard says so before anyone picks the class; these triggers are the rule every other
-- path meets. Each holding is checked against all the others when it is created, so no conflicting
-- pair can be left for a wait-list offer or the draw to trip over. A payable cart line is checked
-- against them and against the other lines of its cart when it is added, and again at Pay
-- (hold_cart_spots), so a card is not charged for a line saved before the conflict arose.
--
-- Deploy order: push before or with the front end. Nothing existing is rewritten or re-checked.
-- Behavioral test: supabase/tests/myk9_3686_asca_level_c_one_level_test.sql.
-- Rollback: drop the six triggers below, restore hold_cart_spots from 20261005184700, then drop
--           private.refuse_asca_level_c(), private.asca_level_c_conflict(uuid, uuid, uuid, uuid) and
--           private.asca_entry_holds(text, text).

BEGIN;

SET LOCAL lock_timeout = '5s';

-- Whether an entry still keeps the dog in its class. The class step applies the same list.
CREATE FUNCTION private.asca_entry_holds(p_entry_status text, p_check_in_status text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT coalesce(p_entry_status, '') <> ALL (ARRAY[
      'withdrawn', 'scratched', 'cancelled', 'moved', 'not_accepted', 'rejected',
      'promotion-expired', 'absent'])
    AND p_check_in_status IS DISTINCT FROM 'pulled';
$$;

REVOKE ALL ON FUNCTION private.asca_entry_holds(text, text) FROM PUBLIC, anon, authenticated;

-- The name of a class the dog holds in p_class_id's trial that p_class_id may not join, or NULL.
CREATE FUNCTION private.asca_level_c_conflict(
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
  v_level text;
  v_level_c boolean;
  v_other text;
BEGIN
  SELECT c.trial_id, lower(c.level), upper(coalesce(c.section, '')) = 'C'
  INTO v_trial_id, v_level, v_level_c
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  WHERE c.id = p_class_id
    AND t.registry_id = 'ASCA';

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
    AND lower(c.level) IS DISTINCT FROM v_level
    AND (v_level_c OR upper(coalesce(c.section, '')) = 'C')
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
  'MYK9-3686: the class that keeps a dog out of p_class_id under the ASCA Level C rule, or NULL.';

REVOKE ALL ON FUNCTION private.asca_level_c_conflict(uuid, uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;

-- TG_ARGV[0] says which table this is: it decides what to leave out of the check.
CREATE FUNCTION private.refuse_asca_level_c()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_other text;
BEGIN
  IF TG_ARGV[0] = 'entry' THEN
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
    RAISE EXCEPTION 'ASCA does not allow a Level C class and a class of another level in the same trial. This dog already has % in this trial.', v_other
      USING ERRCODE = '23514', HINT = 'asca_level_c';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.refuse_asca_level_c() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER entries_refuse_asca_level_c
  BEFORE INSERT ON public.entries
  FOR EACH ROW EXECUTE FUNCTION private.refuse_asca_level_c('entry');

CREATE TRIGGER entries_refuse_asca_level_c_change
  BEFORE UPDATE OF class_id, dog_id, deleted_at, entry_status, check_in_status ON public.entries
  FOR EACH ROW EXECUTE FUNCTION private.refuse_asca_level_c('entry');

CREATE TRIGGER waitlist_entries_refuse_asca_level_c
  BEFORE INSERT ON public.waitlist_entries
  FOR EACH ROW
  WHEN (NEW.status IN ('waiting', 'offered'))
  EXECUTE FUNCTION private.refuse_asca_level_c('waitlist');

CREATE TRIGGER entry_draw_requests_refuse_asca_level_c
  BEFORE INSERT ON public.entry_draw_requests
  FOR EACH ROW
  WHEN (NEW.status = 'requested')
  EXECUTE FUNCTION private.refuse_asca_level_c('draw');

CREATE TRIGGER entry_cart_items_refuse_asca_level_c
  BEFORE INSERT ON public.entry_cart_items
  FOR EACH ROW EXECUTE FUNCTION private.refuse_asca_level_c('cart');

CREATE TRIGGER entry_cart_items_refuse_asca_level_c_change
  BEFORE UPDATE OF class_id, dog_id ON public.entry_cart_items
  FOR EACH ROW
  WHEN (NEW.class_id IS DISTINCT FROM OLD.class_id OR NEW.dog_id IS DISTINCT FROM OLD.dog_id)
  EXECUTE FUNCTION private.refuse_asca_level_c('cart');

-- Copied from 20261005184700 (MYK9-1019); the changes are marked MYK9-3686.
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
          WHEN v_asca_conflict IS NOT NULL THEN 'asca level c'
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
