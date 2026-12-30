-- MYK9-3746: closing a wait-list offer (expired or declined) is one transaction. The two writes,
-- the entry and then the wait-list row, were separate requests and could stop between them.
--
-- A payment that settles after its offer closed never brings the entry back: stripe-webhook queues
-- it for refund approval (owner, 2026-12-29), so this migration needs no revival function.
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

NOTIFY pgrst, 'reload schema';

COMMIT;
