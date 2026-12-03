-- MYK9-2672: an online entry keeps the handler's NAME.
--
-- The Classes step asks who handles a second dog in the same class (MYK9-2021)
-- and the exhibitor types a name, but the cart only carried handler_id, so the
-- paid entry landed with handler = NULL and Show Desk, the check-in sheet and
-- the catalog printed nothing (or "Unknown Handler"). The cart now carries the
-- name beside the id:
--
--   typed name          handler_id NULL, handler_name = what was typed
--   owner handles       handler_id = owner, handler_name = owner's name
--   Decide at the show  handler_id = owner, handler_name = owner's name (the
--                       trace MYK9-2031 reads; a typed name has no person id,
--                       so the two never look alike)
--
-- fulfill_cart_line writes entries.handler from the line's handler_name, else
-- from the person handler_id names (carts snapshotted before this column).
-- No money logic changes. No backfill (pre-launch test data).
--
-- Grants: entry_cart_items keeps its table-level grants (a new column inherits
-- them; the client writes it like handler_id). cart_fulfillment_lines stays
-- service_role only.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.entry_cart_items
  ADD COLUMN IF NOT EXISTS handler_name text;
ALTER TABLE public.entry_cart_items
  DROP CONSTRAINT IF EXISTS entry_cart_items_handler_name_length;
ALTER TABLE public.entry_cart_items
  ADD CONSTRAINT entry_cart_items_handler_name_length
  CHECK (handler_name IS NULL OR char_length(handler_name) <= 200);

ALTER TABLE public.cart_fulfillment_lines
  ADD COLUMN IF NOT EXISTS handler_name text;

COMMENT ON COLUMN public.entry_cart_items.handler_name IS
  'MYK9-2672: the handler name the exhibitor typed, or the owner''s name when the owner handles. Written to entries.handler at fulfillment.';
COMMENT ON COLUMN public.cart_fulfillment_lines.handler_name IS
  'MYK9-2672: snapshot of entry_cart_items.handler_name, written to entries.handler by fulfill_cart_line.';

-- Changing the name after checkout started must void that session, like a
-- handler_id change does (20260611220000): the Stripe session never saw it.
DROP TRIGGER IF EXISTS trg_cart_item_handler_name_sever_session ON public.entry_cart_items;
CREATE TRIGGER trg_cart_item_handler_name_sever_session
  AFTER UPDATE OF handler_name ON public.entry_cart_items
  FOR EACH ROW
  WHEN (OLD.handler_name IS DISTINCT FROM NEW.handler_name)
  EXECUTE FUNCTION public.cart_item_identity_change_sever_session();

-- From 20261004214700_myk9_964_replayable_cart_fulfillment.sql (its only
-- definition). Changed: handler_name joins both tuples, so the snapshot stays
-- immutable. The trigger itself is unchanged.
CREATE OR REPLACE FUNCTION public.cart_fulfillment_lines_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'cart fulfillment lines are money history and are never deleted'
      USING errcode = '42501';
  END IF;
  IF OLD.outcome IS NOT NULL THEN
    RAISE EXCEPTION 'cart line % already recorded %; a recorded outcome never changes',
      OLD.cart_item_id, OLD.outcome
      USING errcode = '42501';
  END IF;
  IF (NEW.stripe_checkout_session_id, NEW.cart_item_id, NEW.line_no, NEW.dog_id, NEW.class_id,
      NEW.trial_id, NEW.handler_id, NEW.handler_name, NEW.jump_height, NEW.special_requests,
      NEW.junior_fee_declared, NEW.existing_entry_id, NEW.line_amount_cents)
     IS DISTINCT FROM
     (OLD.stripe_checkout_session_id, OLD.cart_item_id, OLD.line_no, OLD.dog_id, OLD.class_id,
      OLD.trial_id, OLD.handler_id, OLD.handler_name, OLD.jump_height, OLD.special_requests,
      OLD.junior_fee_declared, OLD.existing_entry_id, OLD.line_amount_cents) THEN
    RAISE EXCEPTION 'the snapshot of cart line % never changes', OLD.cart_item_id
      USING errcode = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.cart_fulfillment_lines_immutable() FROM PUBLIC, anon, authenticated;

-- From 20261115061700_myk9_1988_waitlist_offer_refills_spot.sql (latest
-- definition; the only function that turns a waitlist row into an entry, for
-- the secretary's promote, the cron and the offer). Changed: the entry gets
-- its handler name from the person handler_id names.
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

  -- MYK9-2672: the offered entry carries the handler's name beside the id,
  -- the person handler_id names (a waitlist row has no typed-name column yet).
  INSERT INTO entries (dog_id, class_id, show_id, trial_id, entry_status, handler_id, handler)
  VALUES (v_wl.dog_id, v_wl.class_id, v_show_id, v_trial_id, 'pending-payment', v_wl.handler_id,
          (SELECT NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), '')
             FROM public.people p
            WHERE p.id = v_wl.handler_id))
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

-- From 20261005013700_myk9_963_unfulfilled_charge_refund.sql (latest
-- definition). Changed: the line snapshot also copies handler_name.
CREATE OR REPLACE FUNCTION public.begin_cart_fulfillment(
  p_cart_id uuid,
  p_session_id text,
  p_payment_intent_id text,
  p_line_amounts jsonb
)
RETURNS TABLE (outcome text, cart_status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_cart record;
  v_run public.cart_fulfillments%ROWTYPE;
  v_item_count integer;
  v_amount_count integer;
  v_priced_count integer;
BEGIN
  IF p_cart_id IS NULL OR p_session_id IS NULL OR p_payment_intent_id IS NULL
     OR p_line_amounts IS NULL OR jsonb_typeof(p_line_amounts) <> 'object' THEN
    RAISE EXCEPTION 'begin_cart_fulfillment: cart, session, intent and the line amounts are required'
      USING errcode = '22023';
  END IF;

  SELECT c.id, c.status, c.stripe_checkout_session_id, c.show_id, c.exhibitor_id
    INTO v_cart
    FROM public.entry_carts c
   WHERE c.id = p_cart_id
   FOR UPDATE;

  SELECT * INTO v_run
    FROM public.cart_fulfillments f
   WHERE f.stripe_checkout_session_id = p_session_id
   FOR UPDATE;
  IF v_run.stripe_checkout_session_id IS NOT NULL THEN
    IF v_run.cart_id IS NOT NULL AND v_run.cart_id IS DISTINCT FROM p_cart_id THEN
      RAISE EXCEPTION 'begin_cart_fulfillment: session % is being fulfilled for another cart', p_session_id
        USING errcode = '22023';
    END IF;
    RETURN QUERY SELECT
      CASE WHEN v_run.completed_at IS NULL THEN 'resumed' ELSE 'completed' END,
      v_cart.status::text;
    RETURN;
  END IF;

  -- MYK9-963 (Codex round 1 on #2758): a session whose charge is already
  -- queued as unfulfilled_charge is never fulfilled, whatever its cart says.
  -- Checked under the cart lock queue_unfulfilled_charge_refund also takes,
  -- after the run check: a run that began first is resumed (and the queue
  -- reports 'delivered' for it), so the two are exclusive in both orders.
  IF v_cart.id IS NULL
     OR v_cart.status IS DISTINCT FROM 'active'
     OR v_cart.stripe_checkout_session_id IS DISTINCT FROM p_session_id
     OR EXISTS (SELECT 1 FROM public.refund_requests r
                 WHERE r.stripe_checkout_session_id = p_session_id
                   AND r.kind = 'unfulfilled_charge') THEN
    RETURN QUERY SELECT 'not_claimable'::text, v_cart.status::text;
    RETURN;
  END IF;

  -- The verified amounts must price exactly the lines the cart holds now,
  -- each a whole, non-negative number of cents.
  SELECT count(*) INTO v_item_count
    FROM public.entry_cart_items i WHERE i.cart_id = p_cart_id;
  SELECT count(*) INTO v_amount_count FROM jsonb_object_keys(p_line_amounts);
  SELECT count(*) INTO v_priced_count
    FROM public.entry_cart_items i
   WHERE i.cart_id = p_cart_id
     AND jsonb_typeof(p_line_amounts -> i.id::text) = 'number'
     AND (p_line_amounts ->> i.id::text)::numeric >= 0
     AND (p_line_amounts ->> i.id::text)::numeric = trunc((p_line_amounts ->> i.id::text)::numeric);
  IF v_item_count = 0 OR v_amount_count <> v_item_count OR v_priced_count <> v_item_count THEN
    RAISE EXCEPTION 'begin_cart_fulfillment: the line amounts must price exactly the % line(s) of cart %',
      v_item_count, p_cart_id
      USING errcode = '22023';
  END IF;

  INSERT INTO public.cart_fulfillments (
    stripe_checkout_session_id, cart_id, show_id, exhibitor_id, stripe_payment_intent_id
  )
  VALUES (p_session_id, p_cart_id, v_cart.show_id, v_cart.exhibitor_id, p_payment_intent_id);

  INSERT INTO public.cart_fulfillment_lines (
    stripe_checkout_session_id, cart_item_id, line_no, dog_id, class_id, trial_id, handler_id, handler_name,
    jump_height, special_requests, junior_fee_declared, existing_entry_id, line_amount_cents
  )
  SELECT p_session_id, i.id,
         row_number() OVER (ORDER BY i.created_at, i.id)::integer,
         i.dog_id, i.class_id, cl.trial_id, i.handler_id, i.handler_name, i.jump_height, i.special_requests,
         i.junior_fee_declared, i.entry_id, (p_line_amounts ->> i.id::text)::integer
    FROM public.entry_cart_items i
    LEFT JOIN public.classes cl ON cl.id = i.class_id
   WHERE i.cart_id = p_cart_id;

  UPDATE public.entry_carts c
     SET status = 'fulfilling'
   WHERE c.id = p_cart_id;

  RETURN QUERY SELECT 'begun'::text, 'fulfilling'::text;
END;
$$;

REVOKE ALL ON FUNCTION public.begin_cart_fulfillment(uuid, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_cart_fulfillment(uuid, text, text, jsonb) TO service_role;

-- From 20261005031700_myk9_1012_hold_spots_at_pay.sql (latest definition).
-- Changed: a created entry gets its handler name.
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

  -- MYK9-2672: the entry carries the handler's NAME, not only the id. The typed
  -- name wins; otherwise the person the id names (a cart snapshotted before
  -- handler_name existed, or any line the client sent no name for). A failure
  -- here never costs the paid entry: the name is a display field, so anything
  -- but a transient error is logged and the entry stands.
  IF v_outcome = 'created_entry' AND v_entry IS NOT NULL THEN
    BEGIN
      UPDATE public.entries e
         SET handler = COALESCE(
               NULLIF(btrim(v_line.handler_name), ''),
               (SELECT NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), '')
                  FROM public.people p
                 WHERE p.id = v_line.handler_id)
             )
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
