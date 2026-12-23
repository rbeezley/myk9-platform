-- MYK9-3406: a mailed entry drawn in by the random draw, or offered a wait-list spot, can be paid
-- by check.
--
-- THE BUG. promote_waitlist_entry_internal created every offer's entry with no fee and no entry
-- form, because a card offer is priced by checkout and gets its form from the checkout sync. A
-- mail-in offer is never paid by card: the secretary records the mailed check. With no fee and no
-- form, Entry Forms showed "$0, Paid in full", the Financial Report listed the dog under "Entries
-- with no entry form", and there was nowhere to record the check.
--
-- What changes (mail-in offers only; card offers are untouched)
--   1. promote_waitlist_entry_internal prices a mail-in offer's entry with the one pricing rule,
--      private.price_entry_fee (regular pre-entry price; the early-discount rule applies), and
--      puts it on the dog owner's entry form for the show (private.entry_form_for, the owner rule
--      of every desk entry, MYK9-1930) AFTER the offer row names the entry, so money the form
--      already holds settles it and 2 accepts it. A dog with no owner on record stays formless,
--      as a desk entry does. The form's total follows through trg_entries_refresh_enrollment_total.
--      Copied from its LATEST definition, 20261222175300 (MYK9-3355); changes marked MYK9-3406.
--   2. private.entries_accept_paid_mail_in_offer, AFTER UPDATE OF payment_status on entries: when
--      a mail-in offer's entry becomes paid (the form's "Record check payment", or held money that
--      covers it), the entry is confirmed and its offer accepted, as the card path's webhook does
--      for a paid card offer (payFinishPaymentLine, resolvePaidWaitlistOffers). The offer then
--      leaves the Offered list.
--   3. withdraw_waitlist_offer_internal: withdrawing a mail-in offer ends its entry whatever its
--      unpaid status (pending, a refunded part check, made free), takes it off the form and clears
--      its fee, so the form neither owes it nor pays it in a later cascade. When the form has
--      received more than its other entries owe (money recorded for this offer), the offer stands
--      (answered 'paid'), judged under the form's lock: the secretary hands that money back first.
--      Copied from its LATEST definition, 20261005152300 (MYK9-1001).
--   4. Backfill: every open mail-in offer whose entry has no fee and no form gets both, as 1.
--
-- MONEY. Nothing here records a payment, creates or queues a refund, calls Stripe, or writes
-- paid_amount, refund_amount, refund_requests or a payout. Fees and form totals only.
--
-- Grants: no new table. Every function keeps its ACL; the new trigger function is revoked from
-- PUBLIC and every API role.

BEGIN;

SET LOCAL lock_timeout = '5s';

-- Copied from 20261222175300 (MYK9-3355); the changes are marked MYK9-3406.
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


-- ---------------------------------------------------------------------------
-- 2. A paid mail-in offer is accepted.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.entries_accept_paid_mail_in_offer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_offer uuid;
BEGIN
  SELECT we.id
    INTO v_offer
    FROM public.waitlist_entries we
   WHERE we.promoted_entry_id = NEW.id
     AND we.joined_via = 'mail_in'
     AND we.status = 'offered'
   ORDER BY we.id
   LIMIT 1
     FOR UPDATE;
  IF v_offer IS NULL THEN
    RETURN NULL;
  END IF;

  -- The status the card path gives a paid offer's entry (payFinishPaymentLine).
  UPDATE public.entries
     SET entry_status = 'confirmed',
         updated_at = now()
   WHERE id = NEW.id
     AND entry_status = 'pending-payment';

  UPDATE public.waitlist_entries
     SET status = 'accepted',
         updated_at = now()
   WHERE id = v_offer
     AND status = 'offered';

  RETURN NULL;
END;
$$;
COMMENT ON FUNCTION private.entries_accept_paid_mail_in_offer() IS
  'MYK9-3406: AFTER UPDATE OF payment_status on entries. A mail-in wait-list offer''s entry that becomes paid (a check recorded on its entry form) is confirmed and its offer accepted, as the card webhook does for a paid card offer.';
REVOKE ALL ON FUNCTION private.entries_accept_paid_mail_in_offer() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_entries_accept_paid_mail_in_offer ON public.entries;
CREATE TRIGGER trg_entries_accept_paid_mail_in_offer
  AFTER UPDATE OF payment_status ON public.entries
  FOR EACH ROW
  WHEN (NEW.payment_status = 'paid'
        AND OLD.payment_status IS DISTINCT FROM 'paid'
        AND NEW.entry_status = 'pending-payment'
        AND NEW.deleted_at IS NULL)
  EXECUTE FUNCTION private.entries_accept_paid_mail_in_offer();

-- ---------------------------------------------------------------------------
-- 3. Withdrawing a mail-in offer ends its entry and takes it off the form.
-- Copied from 20261005152300 (MYK9-1001); the change is marked MYK9-3406.
-- ---------------------------------------------------------------------------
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

    -- MYK9-3406: a mail-in offer's entry leaves its form below. If the form has received more
    -- money (desk net plus card) than its OTHER live entries owe, some of it was recorded for
    -- this offer, and taking the entry off would leave that money on a form that no longer
    -- shows it as owed (or, with no other entry, not on Entry Forms at all). The offer then
    -- stands, answered 'paid': the secretary hands the money back on the form first. Read
    -- under the form's lock, so two withdrawals on one form are judged one after the other.
    -- "Other entries owe" counts what enrollment_owed_cents counts plus the entries only the
    -- form's own refund turned 'refunded' (enrollment_reopen_cents' rule): a desk refund on
    -- the form cascades 'refunded' to every desk entry on it, so handing back the offer's
    -- part check must not make the other entries' fees look unowed (Codex round 4).
    IF v_wl.joined_via = 'mail_in' THEN
      SELECT e.registration_id INTO v_form
        FROM public.entries e WHERE e.id = v_wl.promoted_entry_id;
      IF v_form IS NOT NULL THEN
        PERFORM 1 FROM public.enrollments en WHERE en.id = v_form FOR UPDATE;
        IF (SELECT (COALESCE(en.paid_amount, 0) - COALESCE(en.refund_amount, 0)) * 100
                   + en.card_covered_cents
              FROM public.enrollments en WHERE en.id = v_form)
           > (SELECT COALESCE(round(sum(o.entry_fee) * 100), 0)
                FROM public.entries o
               WHERE o.registration_id = v_form
                 AND o.id <> v_wl.promoted_entry_id
                 AND o.deleted_at IS NULL
                 AND o.comped IS NOT TRUE
                 AND o.refund_amount IS NULL
                 AND (COALESCE(o.payment_status, '') NOT IN ('waived', 'refunded', 'partial_refund')
                      OR (o.payment_status = 'refunded'
                          AND o.refund_origin = 'enrollment'
                          AND o.refunded_at IS NULL
                          AND NOT private.entry_is_card_paid(o.id, o.refund_amount)))) THEN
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

  -- The entry the offer created ends the way the expiry path ends it
  -- (expireWaitlistOffer's expirePromotedEntry): promotion-expired, only while
  -- still pending and unpaid.
  -- MYK9-3406: a mail-in offer's entry also leaves its form and drops its fee, so the form
  -- neither owes for it nor carries it into a later payment's cascade or settle. Any unpaid
  -- status ends it (pending, a refunded part check, made free): only a paid one is kept, and
  -- that was answered 'paid' above. A card offer keeps the MYK9-1001 rule.
  IF v_wl.promoted_entry_id IS NOT NULL THEN
    IF v_wl.joined_via = 'mail_in' THEN
      UPDATE public.entries
      SET entry_status = 'promotion-expired',
          entry_fee = NULL,
          registration_id = NULL,
          updated_at = now()
      WHERE id = v_wl.promoted_entry_id
        AND entry_status = 'pending-payment'
        AND payment_status IS DISTINCT FROM 'paid';
    ELSE
      UPDATE public.entries
      SET entry_status = 'promotion-expired'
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

-- ---------------------------------------------------------------------------
-- 4. Backfill: open mail-in offers made before this migration get their fee and form.
-- ---------------------------------------------------------------------------
DO $backfill$
DECLARE
  v_row record;
  v_fee numeric;
  v_form uuid;
  v_done integer := 0;
BEGIN
  FOR v_row IN
    SELECT e.id AS entry_id, e.show_id, e.class_id, d.owner_id
      FROM public.waitlist_entries we
      JOIN public.entries e ON e.id = we.promoted_entry_id
      LEFT JOIN public.dogs d ON d.id = e.dog_id
     WHERE we.joined_via = 'mail_in'
       AND we.status = 'offered'
       AND e.entry_status = 'pending-payment'
       AND e.deleted_at IS NULL
       AND e.entry_fee IS NULL
       AND e.registration_id IS NULL
       AND e.show_id IS NOT NULL
       AND e.class_id IS NOT NULL
     ORDER BY e.id
  LOOP
    SELECT priced.fee INTO v_fee
      FROM private.price_entry_fee(v_row.show_id, v_row.class_id, false, false) priced;
    v_form := CASE WHEN v_row.owner_id IS NULL THEN NULL
                   ELSE private.entry_form_for(v_row.show_id, v_row.owner_id, 'pending', NULL) END;
    UPDATE public.entries
       SET entry_fee = v_fee,
           registration_id = v_form,
           updated_at = now()
     WHERE id = v_row.entry_id;
    v_done := v_done + 1;
  END LOOP;
  RAISE NOTICE 'MYK9-3406 backfill: % open mail-in offer entries priced', v_done;
END;
$backfill$;

REVOKE ALL ON FUNCTION public.promote_waitlist_entry_internal(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_waitlist_entry_internal(uuid, integer) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
