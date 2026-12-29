-- MYK9-3736: a withdrawn wait-list offer no longer waits for review.
--
-- THE BUG. withdraw_waitlist_offer_internal ended the offer's unpaid entry as
-- 'promotion-expired', the status of an offer that ran out of time. The secretary's lists keep
-- that status in "waiting for review" on purpose, so the entry the secretary had just withdrawn
-- came back with an Accept button and counted against closing the show.
--
-- What changes: an offer closed as 'withdrawn' (mail-in or card) ends its entry 'not_accepted'.
-- An offer closed as 'expired' still ends 'promotion-expired'. Rows already withdrawn are not
-- rewritten (pre-launch; Reject this entry clears one).
--
-- A payment that settles after the withdrawal is still refused: 'not_accepted' is in the
-- webhook's INACTIVE_ENTRY_STATUSES, so the charge goes to the refund queue for approval.
--
-- Copied from 20261223164700 (MYK9-3406); changes marked MYK9-3736. No new table; the ACL is
-- restated unchanged.

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.withdraw_waitlist_offer_internal(
  p_waitlist_entry_id uuid,
  p_actor_auth_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_wl public.waitlist_entries%ROWTYPE;
  v_entry_status text;
  v_payment_status text;
  v_new_status text;
  v_updated integer;
  v_message text;
  v_event_id uuid;
  v_notified boolean := false;
  v_form uuid;
BEGIN
  SELECT * INTO v_wl
  FROM public.waitlist_entries
  WHERE id = p_waitlist_entry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'not_found', 'status', NULL, 'notified', false);
  END IF;
  IF v_wl.status = 'accepted' THEN
    RETURN jsonb_build_object('result', 'paid', 'status', v_wl.status, 'notified', false);
  END IF;

  -- Money that landed wins: the offer stays for the webhook to resolve.
  IF v_wl.promoted_entry_id IS NOT NULL THEN
    SELECT e.entry_status, e.payment_status
    INTO v_entry_status, v_payment_status
    FROM public.entries e
    WHERE e.id = v_wl.promoted_entry_id
    FOR UPDATE;

    IF v_payment_status = 'paid' OR v_entry_status = 'confirmed' THEN
      RETURN jsonb_build_object('result', 'paid', 'status', v_wl.status, 'notified', false);
    END IF;

    -- MYK9-3406: a mail-in offer's entry leaves its form below. The one case refused is a form
    -- that holds money (desk net plus card) and has no other live entry: taking the offer off
    -- would leave money on a form Entry Forms no longer lists (it groups forms by their
    -- entries). The offer then stands, answered 'paid': the secretary hands the money back on
    -- the form first. With another entry on the form, the form stays listed and keeps its
    -- money, as when a class is taken off a paid form (MYK9-1961: held money covers what the
    -- form owes). The form's money is not split per entry: a desk refund cascades 'refunded' to
    -- every desk entry, so no rule can tell which entry a payment was for (Codex rounds 3-5).
    -- Read under the form's lock, so two withdrawals on one form are judged one after the other.
    IF v_wl.joined_via = 'mail_in' THEN
      SELECT e.registration_id INTO v_form
        FROM public.entries e WHERE e.id = v_wl.promoted_entry_id;
      IF v_form IS NOT NULL THEN
        PERFORM 1 FROM public.enrollments en WHERE en.id = v_form FOR UPDATE;
        IF (SELECT (COALESCE(en.paid_amount, 0) - COALESCE(en.refund_amount, 0)) * 100
                   + en.card_covered_cents
              FROM public.enrollments en WHERE en.id = v_form) > 0
           AND NOT EXISTS (SELECT 1
                             FROM public.entries o
                            WHERE o.registration_id = v_form
                              AND o.id <> v_wl.promoted_entry_id
                              AND o.deleted_at IS NULL) THEN
          RETURN jsonb_build_object('result', 'paid', 'status', v_wl.status, 'notified', false);
        END IF;
      END IF;
    END IF;
  END IF;

  -- A deadline already past closes as the expiry it is, except a mail-in
  -- offer: the expiry job keeps those open past the deadline on purpose (it
  -- never expires them), so a secretary closing one is always withdrawing it.
  v_new_status := CASE
    WHEN v_wl.joined_via = 'mail_in' THEN 'withdrawn'
    WHEN v_wl.offer_expires_at IS NOT NULL AND v_wl.offer_expires_at <= now() THEN 'expired'
    ELSE 'withdrawn'
  END;

  -- THE guard: only an offer still open is closed, so only one call ever makes
  -- this transition and only that call writes the notices below.
  UPDATE public.waitlist_entries
  SET status = v_new_status,
      updated_at = now()
  WHERE id = p_waitlist_entry_id
    AND status = 'offered';
  GET DIAGNOSTICS v_updated = ROW_COUNT;

  IF v_updated = 0 THEN
    RETURN jsonb_build_object('result', 'already_closed', 'status', v_wl.status, 'notified', false);
  END IF;

  -- The entry the offer created ends only while still pending and unpaid.
  -- MYK9-3736: a WITHDRAWN offer's entry is 'not_accepted' (what Reject stores):
  -- the secretary has decided, so nothing is left to review or accept. An offer
  -- that ran out of time ('expired') stays 'promotion-expired', which the
  -- secretary reviews.
  -- MYK9-3406: a mail-in offer's entry also leaves its form and drops its fee, so the form
  -- neither owes for it nor carries it into a later payment's cascade or settle. Any unpaid
  -- status ends it (pending, a refunded part check, made free): only a paid one is kept, and
  -- that was answered 'paid' above. A card offer keeps the MYK9-1001 rule.
  IF v_wl.promoted_entry_id IS NOT NULL THEN
    IF v_wl.joined_via = 'mail_in' THEN
      UPDATE public.entries
      SET entry_status = CASE v_new_status WHEN 'withdrawn' THEN 'not_accepted' ELSE 'promotion-expired' END,
          entry_fee = NULL,
          registration_id = NULL,
          updated_at = now()
      WHERE id = v_wl.promoted_entry_id
        AND entry_status = 'pending-payment'
        AND payment_status IS DISTINCT FROM 'paid';
    ELSE
      UPDATE public.entries
      SET entry_status = CASE v_new_status WHEN 'withdrawn' THEN 'not_accepted' ELSE 'promotion-expired' END
      WHERE id = v_wl.promoted_entry_id
        AND entry_status = 'pending-payment'
        AND payment_status = 'pending';
    END IF;
  END IF;

  -- This call made the transition, so it alone tells the exhibitor. A failed
  -- notice rolls back only this sub-block, never the withdrawal.
  BEGIN
    IF v_new_status = 'withdrawn' THEN
      v_message := public.send_waitlist_withdrawal_message_internal(
        p_waitlist_entry_id, p_actor_auth_user_id
      );
    END IF;
    -- Email/push only where push-trigger-waitlist will deliver it: its
    -- shouldDeliverWaitlistEvent never sends for a mail-in row, so none is
    -- queued for one (the row is closed, unpaid and on this cycle, which are
    -- its other rules).
    IF v_wl.joined_via IS DISTINCT FROM 'mail_in' THEN
      v_event_id := public.enqueue_waitlist_notification_event(p_waitlist_entry_id, v_new_status);
    END IF;
    -- Told = a notice that will actually reach them was written.
    v_notified := coalesce(v_message = 'sent', false) OR v_event_id IS NOT NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'withdraw_waitlist_offer_internal: notice for % failed: %',
      p_waitlist_entry_id, SQLERRM;
    v_message := NULL;
    v_event_id := NULL;
    v_notified := false;
  END;

  RETURN jsonb_build_object(
    'result', v_new_status,
    'status', v_new_status,
    'notified', v_notified,
    'message', v_message,
    'event_id', v_event_id,
    'event_type', CASE WHEN v_event_id IS NULL THEN NULL ELSE v_new_status END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.withdraw_waitlist_offer_internal(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.withdraw_waitlist_offer_internal(uuid, uuid)
  TO service_role;

COMMIT;
