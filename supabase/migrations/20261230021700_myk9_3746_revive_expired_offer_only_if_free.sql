-- MYK9-3746: a payment that settles after its wait-list offer expired revives the entry only
-- while the spot is still free.
--
-- stripe-webhook used to decide this itself: it revived unless another wait-list row for the class
-- was still 'offered'. A replacement that had already paid, a new entry, a show or trial total
-- limit and a judge's day limit were all invisible to it, so a class could be oversold. It also
-- read, then wrote, with nothing held in between.
--
-- The decision and the write now share one transaction, under the same locks an entry or an offer
-- takes, and ask evaluate_entry_capacity, the one rule for whether a spot is free.
--
-- Answers 'revived' (entry paid and confirmed, offer 'accepted') or why not. Anything but
-- 'revived' leaves every row untouched and the webhook queues the charge for refund approval.
--
-- It also closes an offer (expired or declined) in one transaction. The two writes, the entry and
-- then the wait-list row, were separate requests and could stop between them.
BEGIN;

-- The database half of expireWaitlistOffer, after its Stripe pages are closed. 'paid' means the
-- entry was paid or confirmed meanwhile and nothing changed.
CREATE OR REPLACE FUNCTION public.close_waitlist_offer(
  p_waitlist_entry_id uuid,
  p_terminal_status text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_entry_id uuid;
BEGIN
  IF p_terminal_status IS NULL OR p_terminal_status NOT IN ('expired', 'declined') THEN
    RAISE EXCEPTION 'invalid terminal status: %', p_terminal_status USING ERRCODE = '22023';
  END IF;

  SELECT we.promoted_entry_id
  INTO v_entry_id
  FROM public.waitlist_entries we
  WHERE we.id = p_waitlist_entry_id
  FOR UPDATE;

  IF v_entry_id IS NOT NULL THEN
    -- MYK9-3739: a declined offer's entry is 'not_accepted'; only one that ran out of time stays
    -- 'promotion-expired'. A decline also takes over an entry the expiry job ended first.
    UPDATE public.entries
    SET entry_status =
      CASE p_terminal_status WHEN 'declined' THEN 'not_accepted' ELSE 'promotion-expired' END
    WHERE id = v_entry_id
      AND payment_status = 'pending'
      AND (
        entry_status = 'pending-payment'
        OR (p_terminal_status = 'declined' AND entry_status = 'promotion-expired')
      );

    IF NOT FOUND AND EXISTS (
      SELECT 1
      FROM public.entries e
      WHERE e.id = v_entry_id
        AND (e.payment_status = 'paid' OR e.entry_status = 'confirmed')
    ) THEN
      RETURN 'paid';
    END IF;
  END IF;

  UPDATE public.waitlist_entries
  SET status = p_terminal_status,
      updated_at = now()
  WHERE id = p_waitlist_entry_id
    -- A decline that arrives just after the expiry job takes the offer row over with the entry.
    AND (status = 'offered' OR (p_terminal_status = 'declined' AND status = 'expired'));

  RETURN 'closed';
END;
$$;
REVOKE ALL ON FUNCTION public.close_waitlist_offer(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.close_waitlist_offer(uuid, text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.revive_expired_waitlist_claim(
  p_entry_id uuid,
  p_payment_intent_id text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_offer public.waitlist_entries%ROWTYPE;
  v_entry public.entries%ROWTYPE;
  v_show_id uuid;
  v_class_status text;
  v_outcome text;
BEGIN
  -- Lock order as in promote_waitlist_entry_internal: show, offer, offer row, then (inside
  -- evaluate_entry_capacity) class and judge day.
  SELECT t.show_id
  INTO v_show_id
  FROM public.waitlist_entries we
  JOIN public.classes c ON c.id = we.class_id
  JOIN public.trials t ON t.id = c.trial_id
  WHERE we.promoted_entry_id = p_entry_id;

  IF v_show_id IS NULL THEN
    RETURN 'offer_not_found';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('showcapacity:' || v_show_id::text));

  SELECT we.*
  INTO v_offer
  FROM public.waitlist_entries we
  WHERE we.promoted_entry_id = p_entry_id;

  PERFORM pg_advisory_xact_lock(hashtext(v_offer.id::text));

  SELECT we.*
  INTO v_offer
  FROM public.waitlist_entries we
  WHERE we.id = v_offer.id
  FOR UPDATE;

  -- The offer may have been deleted or re-pointed while this waited for the locks.
  IF NOT FOUND OR v_offer.promoted_entry_id IS DISTINCT FROM p_entry_id THEN
    RETURN 'offer_not_found';
  END IF;

  -- Only an offer that ran out of time may come back. 'offered' is an expiry that stopped after
  -- the entry and before the offer row. A withdrawn (MYK9-1001) or declined (MYK9-3739) offer
  -- never does.
  IF v_offer.status = 'withdrawn' THEN
    RETURN 'offer_withdrawn';
  END IF;
  IF v_offer.status NOT IN ('expired', 'offered') THEN
    RETURN 'offer_closed';
  END IF;

  SELECT e.*
  INTO v_entry
  FROM public.entries e
  WHERE e.id = p_entry_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_entry.deleted_at IS NOT NULL
     OR v_entry.entry_status IS DISTINCT FROM 'promotion-expired'
     OR v_entry.payment_status IS DISTINCT FROM 'pending' THEN
    RETURN 'not_claimable';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.entries e
    WHERE e.dog_id = v_entry.dog_id
      AND e.class_id = v_entry.class_id
      AND e.id <> p_entry_id
      AND e.deleted_at IS NULL
      AND e.entry_status <> ALL (
        ARRAY['withdrawn', 'scratched', 'cancelled', 'promotion-expired', 'not_accepted', 'moved']
      )
  ) THEN
    RETURN 'dog_reentered';
  END IF;

  SELECT c.status INTO v_class_status FROM public.classes c WHERE c.id = v_entry.class_id;
  IF v_class_status IN ('in_progress', 'completed', 'cancelled') THEN
    RETURN 'class_closed';
  END IF;

  -- No exhibitor id: a full class answers 'denied' and no wait-list row is written.
  SELECT capacity.outcome
  INTO v_outcome
  FROM public.evaluate_entry_capacity(
    v_entry.class_id,
    v_entry.dog_id,
    NULL,
    v_entry.handler_id,
    CASE WHEN v_offer.joined_via = 'mail_in' THEN 'organizer' ELSE 'self_service' END
  ) AS capacity;

  IF v_outcome IS DISTINCT FROM 'available' THEN
    RETURN 'spot_filled';
  END IF;

  UPDATE public.entries
  SET entry_status = 'confirmed',
      payment_status = 'paid',
      payment_method = 'online',
      stripe_payment_intent_id = p_payment_intent_id
  WHERE id = p_entry_id;

  UPDATE public.waitlist_entries
  SET status = 'accepted',
      updated_at = now()
  WHERE id = v_offer.id;

  RETURN 'revived';
END;
$$;
REVOKE ALL ON FUNCTION public.revive_expired_waitlist_claim(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revive_expired_waitlist_claim(uuid, text)
  TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
