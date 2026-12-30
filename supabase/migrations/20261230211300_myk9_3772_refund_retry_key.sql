-- MYK9-3772: money returned on an entry form is recorded once, however often it is sent.
--
-- THE BUG. The secretary records $10 returned, the connection drops before the answer arrives,
-- the dialog says it may not be saved, and they press Record again: the form shows $20
-- returned. private.record_enrollment_payment_core accepted client_payment_id only for a
-- payment, whose key sits on its show_payments row. A cash or check refund has a ledger row
-- but "Other" (method NULL: Stripe, other) writes none, so a refund's key had nowhere to live.
--
-- WHAT CHANGES.
--   1. private.enrollment_refund_keys: one row per refund sent with a key, for cash, check and
--      Other alike, holding what the refund was (form, amount, method, class, received date).
--      Written only by the core (SECURITY INVOKER, reached through SECURITY DEFINER wrappers).
--   2. private.record_enrollment_payment_core (from 20261229234700, the latest definition; its
--      body is unchanged apart from the marked MYK9-3772 blocks): a refund may carry
--      p_client_payment_id. A key already recorded for the same form, amount, method and class
--      answers from the form as it stands and writes nothing. The same key with any of those
--      different, or a key a payment used, is refused (22023). A changed received date is
--      refused with the MYK9-1936 wording the app already reads as "may already be saved".
--      A payment's key may not be one a refund used. A reversal never takes a key. The key is
--      locked for the transaction (pg_advisory_xact_lock) before either table is read, so one
--      key sent at once for two forms, or as a payment and a refund, is recorded at most once.
--
-- WHAT DOES NOT. Payments, "Payment Due", the part-paid rule (MYK9-3759), one-class refunds
-- (record_entry_desk_refund sends no key), public.record_enrollment_payment (it already passes
-- the key through and locks the form first). A refund with no key behaves exactly as before.
--
-- ORDER. This goes live before the app sends a key with a refund: the old core refuses one.
--
-- Behavioural test: supabase/tests/myk9_3772_refund_retry_key_test.sql.

CREATE TABLE IF NOT EXISTS private.enrollment_refund_keys (
  client_payment_id uuid PRIMARY KEY,
  enrollment_id uuid NOT NULL REFERENCES public.enrollments (id) ON DELETE CASCADE,
  amount numeric(10, 2) NOT NULL CHECK (amount > 0),
  method text CHECK (method IN ('cash', 'check')),
  received_on date NOT NULL,
  for_entry_id uuid,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS enrollment_refund_keys_enrollment_id_idx
  ON private.enrollment_refund_keys (enrollment_id);

COMMENT ON TABLE private.enrollment_refund_keys IS
  'Retry keys of entry-form refunds (MYK9-3772): one row per refund recorded with a client_payment_id, for cash, check and Other. Written only by private.record_enrollment_payment_core, so a resent refund is recorded once.';

REVOKE ALL ON private.enrollment_refund_keys FROM PUBLIC, anon, authenticated;
GRANT ALL ON private.enrollment_refund_keys TO service_role;
ALTER TABLE private.enrollment_refund_keys ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.record_enrollment_payment_core(
  p_enrollment_id uuid,
  p_kind text,
  p_amount numeric DEFAULT NULL,
  p_method text DEFAULT NULL,
  p_received_on date DEFAULT NULL,
  p_reference text DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_client_payment_id uuid DEFAULT NULL,
  p_for_entry_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
  v_paid numeric;
  v_refunded numeric;
  v_net numeric;
  v_card numeric;
  v_total_cents integer;
  v_status text;
  v_total_due numeric;
  v_amount numeric;
  v_tz text;
  v_today date;
  v_received date;
  v_entry_status text;
  v_group record;
  v_existing public.show_payments%ROWTYPE;
  v_reopen_cents integer;
  v_class_fee numeric;
  v_desk_held numeric;
  v_part_paid boolean := false;
  v_payment_found boolean := false;
  v_refund_key_found boolean := false;
  v_refund_key private.enrollment_refund_keys%ROWTYPE;
BEGIN
  IF p_kind NOT IN ('payment', 'refund', 'reversal') OR p_kind IS NULL THEN
    RAISE EXCEPTION 'unsupported payment kind: %', p_kind USING ERRCODE = '22023';
  END IF;

  SELECT e.show_id, COALESCE(e.paid_amount, 0), COALESCE(e.refund_amount, 0),
         e.total_amount, e.payment_status, e.card_covered_cents / 100.0
    INTO v_show_id, v_paid, v_refunded, v_total_cents, v_status, v_card
    FROM public.enrollments e
   WHERE e.id = p_enrollment_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'enrollment % not found', p_enrollment_id USING ERRCODE = '22023';
  END IF;

  -- MYK9-2806: a refund for ONE class of this form. Only a cash or check refund of exactly
  -- that class's fee (owner, 2026-12-04: a part refund stays on the form's Partial Refund).
  -- The entry is read under the form lock above, so two refunds of one class serialize.
  IF p_for_entry_id IS NOT NULL THEN
    IF p_kind <> 'refund' THEN
      RAISE EXCEPTION 'only a refund names one class' USING ERRCODE = '22023';
    END IF;
    IF p_method IS NULL OR p_method NOT IN ('cash', 'check') THEN
      RAISE EXCEPTION 'a one-class refund is cash or check, got %', p_method USING ERRCODE = '22023';
    END IF;
    SELECT en.entry_fee INTO v_class_fee
      FROM public.entries en
     WHERE en.id = p_for_entry_id
       AND en.registration_id = p_enrollment_id
       AND en.deleted_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'entry % is not on entry form %', p_for_entry_id, p_enrollment_id
        USING ERRCODE = '22023';
    END IF;
    IF COALESCE(v_class_fee, 0) <= 0 OR p_amount IS DISTINCT FROM round(v_class_fee, 2) THEN
      RAISE EXCEPTION 'a one-class refund is the class fee (%), got %', v_class_fee, p_amount
        USING ERRCODE = '22023';
    END IF;
  END IF;

  -- IDEMPOTENT RETRY. A payment or refund sent with a key that was already
  -- recorded came from an earlier call whose answer never arrived (or whose
  -- caller failed after it): answer from the enrollment as it stands and write
  -- nothing, so the money is not added twice. The same key for different money
  -- is a caller bug, refused. Checked after the enrollment lock, so two
  -- concurrent calls with one key are serialized.
  -- MYK9-3772: a refund's key lives in private.enrollment_refund_keys, for cash,
  -- check and "Other" alike ("Other" writes no ledger row to hold it). A payment's
  -- key stays on its show_payments row. One key never names both.
  IF p_client_payment_id IS NOT NULL THEN
    IF p_kind = 'reversal' THEN
      RAISE EXCEPTION 'client_payment_id is not accepted for a reversal' USING ERRCODE = '22023';
    END IF;
    -- MYK9-3772 (Codex 6219 r1): the enrollment lock above serializes one key on ONE form. The
    -- same key sent at once for two forms, or as a payment and a refund, takes different
    -- enrollment locks and lives in two tables, so lock the key itself before reading either:
    -- the second call then sees the first one's row and is refused.
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('myk9.client_payment_id:' || p_client_payment_id::text, 0));
    SELECT * INTO v_existing FROM public.show_payments sp
     WHERE sp.client_payment_id = p_client_payment_id;
    v_payment_found := FOUND;
    SELECT * INTO v_refund_key FROM private.enrollment_refund_keys k
     WHERE k.client_payment_id = p_client_payment_id;
    v_refund_key_found := FOUND;

    IF p_kind = 'payment' THEN
      IF v_refund_key_found THEN
        RAISE EXCEPTION 'client_payment_id % was already used for a different payment',
          p_client_payment_id USING ERRCODE = '22023';
      END IF;
      IF v_payment_found THEN
        IF v_existing.enrollment_id IS DISTINCT FROM p_enrollment_id
           OR v_existing.kind <> 'payment'
           OR v_existing.method IS DISTINCT FROM p_method
           OR (p_amount IS NOT NULL AND v_existing.amount <> p_amount) THEN
          RAISE EXCEPTION 'client_payment_id % was already used for a different payment',
            p_client_payment_id USING ERRCODE = '22023';
        END IF;
        -- MYK9-773: the entries as they stand, so a retry answers like a record.
        RETURN private.enrollment_payment_answer(p_enrollment_id);
      END IF;
    ELSE -- MYK9-3772: refund
      IF v_payment_found OR (v_refund_key_found AND (
           v_refund_key.enrollment_id IS DISTINCT FROM p_enrollment_id
           OR v_refund_key.amount IS DISTINCT FROM p_amount
           OR v_refund_key.method IS DISTINCT FROM p_method
           OR v_refund_key.for_entry_id IS DISTINCT FROM p_for_entry_id)) THEN
        RAISE EXCEPTION 'client_payment_id % was already used for a different refund',
          p_client_payment_id USING ERRCODE = '22023';
      END IF;
      IF v_refund_key_found THEN
        -- The wrapper's MYK9-1936 wording: the refund IS recorded, with its first date.
        IF p_received_on IS NOT NULL AND v_refund_key.received_on <> p_received_on THEN
          RAISE EXCEPTION 'client_payment_id % was already saved with a different received date or reference',
            p_client_payment_id USING ERRCODE = '22023';
        END IF;
        RETURN private.enrollment_payment_answer(p_enrollment_id);
      END IF;
    END IF;
  END IF;

  -- NET RECEIVED: the ONE figure every branch below reads. paid_amount is the
  -- gross ever received and refund_amount the cumulative amount handed back,
  -- both on the enrollment. Read from the enrollment, not summed from the
  -- ledger, on purpose: an enrollment paid before the ledger existed has no
  -- rows, and a Stripe/other refund is recorded on the enrollment but never in
  -- the ledger (it is not box money). The enrollment columns hold both.
  v_net := v_paid - v_refunded;
  -- MYK9-1961: a refunded entry is not in total_amount. A payment never reopens it (owner,
  -- 2026-11-13), so a payment is judged on total_amount alone. "Payment Due" reopens the
  -- ones this form's refund closed (MYK9-773), so it is judged on total_amount plus them.
  v_reopen_cents := private.enrollment_reopen_cents(p_enrollment_id);
  -- MYK9-1637: CARD MONEY (v_card) is held too, but it is not desk money: it counts toward
  -- what is received ("Paid in Full", the status) and never toward what the desk may hand
  -- back (owner, 2026-11-01: card money is refunded only through Stripe).

  v_tz := private.show_time_zone(v_show_id);
  v_today := (now() AT TIME ZONE v_tz)::date;
  v_received := COALESCE(p_received_on, v_today);
  IF v_received > v_today THEN
    RAISE EXCEPTION 'received date % is after today (%) on the show''s calendar', v_received, v_today
      USING ERRCODE = '22023';
  END IF;

  IF p_kind = 'payment' THEN
    IF p_method IS NULL OR p_method NOT IN ('cash', 'check') THEN
      RAISE EXCEPTION 'a payment is recorded as cash or check, got %', p_method
        USING ERRCODE = '22023';
    END IF;
    -- What is due: the enrollment's total (cents) when it has one, otherwise the
    -- sum of its live entries' fees -- the rule enrollmentGrouping.ts applies.
    v_total_due := COALESCE(
      v_total_cents / 100.0,
      (SELECT sum(en.entry_fee) FROM public.entries en
        WHERE en.registration_id = p_enrollment_id AND en.deleted_at IS NULL)
    );
    -- NULL amount = "Paid in Full": whatever is still due after refunds.
    v_amount := COALESCE(p_amount, GREATEST(COALESCE(v_total_due, 0) - v_net - v_card, 0));
    IF v_amount < 0 OR v_amount <> round(v_amount, 2) THEN
      RAISE EXCEPTION 'invalid payment amount %', v_amount USING ERRCODE = '22023';
    END IF;
    IF p_amount IS NOT NULL AND p_amount <= 0 THEN
      RAISE EXCEPTION 'a payment amount must be greater than zero' USING ERRCODE = '22023';
    END IF;

    IF v_amount > 0 THEN
      INSERT INTO public.show_payments
        (show_id, enrollment_id, kind, amount, method, received_on, reference, note,
         recorded_by, client_payment_id)
      VALUES
        (v_show_id, p_enrollment_id, 'payment', v_amount, p_method, v_received,
         NULLIF(btrim(p_reference), ''), NULLIF(btrim(p_note), ''), auth.uid(),
         p_client_payment_id);
    END IF;

    v_paid := v_paid + v_amount;
    v_net := v_net + v_amount;
    v_status := CASE
      WHEN v_total_due IS NOT NULL AND v_net + v_card >= v_total_due THEN 'paid_by_' || p_method
      ELSE 'pending'
    END;

    UPDATE public.enrollments
       SET paid_amount = v_paid,
           payment_status = v_status,
           payment_reference = CASE
             WHEN NULLIF(btrim(p_reference), '') IS NOT NULL THEN btrim(p_reference)
             ELSE payment_reference END,
           check_number = CASE
             WHEN p_method = 'check' AND NULLIF(btrim(p_reference), '') IS NOT NULL
               THEN btrim(p_reference)
             ELSE check_number END,
           updated_at = now()
     WHERE id = p_enrollment_id;

    v_entry_status := CASE WHEN v_status = 'pending' THEN 'pending' ELSE 'paid' END;

  ELSIF p_kind = 'refund' THEN
    IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN
      RAISE EXCEPTION 'invalid refund amount %', p_amount USING ERRCODE = '22023';
    END IF;
    -- Capped by what is still held, so two $30 refunds of a $50 payment are
    -- refused the second time.
    IF p_amount > v_net THEN
      RAISE EXCEPTION 'refund % exceeds the % still held (% paid, % already refunded)',
        p_amount, v_net, v_paid, v_refunded USING ERRCODE = '22023';
    END IF;
    -- NULL method = refunded some other way (Stripe, other): not box money, so
    -- the enrollment records it and the ledger does not.
    IF p_method IS NOT NULL AND p_method NOT IN ('cash', 'check') THEN
      RAISE EXCEPTION 'a desk refund is cash or check, got %', p_method USING ERRCODE = '22023';
    END IF;

    -- MYK9-2806 (Codex 4877 r3): WHOSE MONEY. A one-class refund comes out of the check and
    -- cash money the form's ledger holds: its rows' signed sum, payments less refunds and
    -- reversals, counting a row parented to one of the form's entries (a late entry's payment
    -- before it had a form), as public.financial_report_forms reads it. Money the form records
    -- with no ledger row (secretary_paid, group_payment, paid before the ledger) and card
    -- money are never desk money, so they cannot fund it. The cap above (net received) still
    -- applies, so a refund recorded another way is not handed back twice.
    IF p_for_entry_id IS NOT NULL THEN
      SELECT COALESCE(sum(sp.amount), 0) INTO v_desk_held
        FROM public.show_payments sp
       WHERE sp.enrollment_id = p_enrollment_id
          OR (sp.enrollment_id IS NULL
              AND sp.entry_id IN (SELECT en.id FROM public.entries en
                                   WHERE en.registration_id = p_enrollment_id));
      IF p_amount > v_desk_held THEN
        RAISE EXCEPTION 'the form holds % in check and cash, less than the % class fee',
          v_desk_held, p_amount
          USING ERRCODE = '22023', HINT = 'no_desk_money';
      END IF;
    END IF;

    IF p_method IS NOT NULL THEN
      -- MYK9-2806: a one-class refund names its class in for_entry_id; the parent stays the form.
      INSERT INTO public.show_payments
        (show_id, enrollment_id, kind, amount, method, received_on, reference, note, recorded_by,
         for_entry_id)
      VALUES
        (v_show_id, p_enrollment_id, 'refund', -p_amount, p_method, v_received,
         NULLIF(btrim(p_reference), ''), NULLIF(btrim(p_note), ''), auth.uid(), p_for_entry_id);
    END IF;

    -- MYK9-3772: the refund's retry key, whatever its method, so a resend is answered above.
    IF p_client_payment_id IS NOT NULL THEN
      INSERT INTO private.enrollment_refund_keys
        (client_payment_id, enrollment_id, amount, method, received_on, for_entry_id)
      VALUES
        (p_client_payment_id, p_enrollment_id, p_amount, p_method, v_received, p_for_entry_id);
    END IF;

    -- MYK9-3759: PART-PAID, judged before this refund: the money received does not cover what
    -- the form owes AND a class with a fee is unpaid. Both tests are needed: "Paid in Full:
    -- Online" records no amount, so its form has a due though every class on it is paid. A $0
    -- class does not count: a move-up's new class is pending at $0.
    v_part_paid := p_for_entry_id IS NULL
      AND private.enrollment_due_cents(p_enrollment_id) > 0
      AND EXISTS (SELECT 1
                    FROM public.entries en
                   WHERE en.registration_id = p_enrollment_id
                     AND en.deleted_at IS NULL
                     AND en.payment_status = 'pending'
                     AND en.entry_fee > 0
                     AND en.comped IS NOT TRUE
                     AND en.refund_amount IS NULL
                     AND NOT private.entry_is_card_paid(en.id, en.refund_amount));

    UPDATE public.enrollments
       -- 'refunded' once nothing is held, card money included; refund_amount accumulates.
       -- MYK9-3759: a part-paid form still owes, so it reads 'pending' ('paid_online' stays).
       SET payment_status = CASE WHEN v_part_paid AND v_status = 'paid_online' THEN v_status
                                 WHEN v_part_paid THEN 'pending'
                                 WHEN p_amount = v_net AND v_card = 0 THEN 'refunded'
                                 ELSE 'partial_refund' END,
           refund_amount = v_refunded + p_amount,
           refund_notes = NULLIF(btrim(p_note), ''),
           refunded_at = now(),
           updated_at = now()
     WHERE id = p_enrollment_id;

    -- MYK9-3759: on a part-paid form the refund closes no class: every open desk class is
    -- 'pending', as a part payment leaves them, so its fee stays owed. NULL = leave the
    -- classes alone: a 'paid_online' form's classes were paid with money it has no amount for.
    v_entry_status := CASE WHEN v_part_paid AND v_status = 'paid_online' THEN NULL
                           WHEN v_part_paid THEN 'pending'
                           ELSE 'refunded' END;

  ELSE -- reversal: "Payment Due" -- nothing was received after all.
    -- Net every (method, day) group this enrollment recorded back to zero ON THE
    -- DAY IT WAS RECORDED, so undoing a mail-in check does not take money out
    -- of today's desk total, and undoing a desk payment does. A legacy
    -- paid_amount with no ledger rows has nothing to reverse here; the
    -- enrollment still resets, exactly as before the ledger.
    FOR v_group IN
      SELECT sp.method, sp.received_on, sum(sp.amount) AS net
        FROM public.show_payments sp
       WHERE sp.enrollment_id = p_enrollment_id
       GROUP BY sp.method, sp.received_on
      HAVING sum(sp.amount) <> 0
    LOOP
      INSERT INTO public.show_payments
        (show_id, enrollment_id, kind, amount, method, received_on, reference, note, recorded_by)
      VALUES
        (v_show_id, p_enrollment_id, 'reversal', -v_group.net, v_group.method,
         v_group.received_on, NULL, NULLIF(btrim(p_note), ''), auth.uid());
    END LOOP;

    -- Net received goes to zero on the enrollment too: nothing paid, nothing
    -- handed back. Clearing only paid_amount would leave a refund_amount that
    -- makes the net negative, and the next "Paid in Full" would charge it.
    UPDATE public.enrollments
       SET paid_amount = 0,
           refund_amount = NULL,
           refund_notes = NULL,
           refunded_at = NULL,
           -- MYK9-1637: card money is untouched, so a form it still covers stays paid.
           payment_status = CASE WHEN v_card > 0
                                  AND v_card * 100 >= v_total_cents + v_reopen_cents
                                 THEN 'paid' ELSE 'pending' END,
           updated_at = now()
     WHERE id = p_enrollment_id;

    v_entry_status := CASE WHEN v_card > 0
                            AND v_card * 100 >= v_total_cents + v_reopen_cents
                           THEN 'paid' ELSE 'pending' END;
  END IF;

  -- The entries cascade (MYK9-773 rule): one place, shared with
  -- mark_enrollment_paid_online. Only "Payment Due" reopens the entries the form refunded.
  -- MYK9-2806: a one-class refund turns only that class 'refunded', with origin 'enrollment',
  -- so "Payment Due" reopens it like any form refund (owner, 2026-12-04). Its siblings keep
  -- their status. A card-paid class is the card's, never the desk's.
  IF p_for_entry_id IS NOT NULL THEN
    PERFORM set_config('myk9.entry_refund_origin', 'enrollment', true);
    UPDATE public.entries
       SET payment_status = 'refunded',
           updated_at = now()
     WHERE id = p_for_entry_id
       AND NOT private.entry_is_card_paid(id, refund_amount);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'entry % is paid by card; its refund goes through the card', p_for_entry_id
        USING ERRCODE = '22023', HINT = 'card_paid';
    END IF;
    PERFORM set_config('myk9.entry_refund_origin', '', true);
  ELSIF v_entry_status IS NOT NULL THEN
    PERFORM private.cascade_enrollment_entry_payment_status(
      p_enrollment_id, v_entry_status, p_kind = 'reversal');
  END IF;

  RETURN private.enrollment_payment_answer(p_enrollment_id);
END;
$$;

-- Unchanged grants, restated for the grant contract: no client role runs the core.
REVOKE ALL ON FUNCTION private.record_enrollment_payment_core(uuid, text, numeric, text, date, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION private.record_enrollment_payment_core(uuid, text, numeric, text, date, text, text, uuid, uuid) IS
  'The desk money core (MYK9-677/773/1637/1961): one cash or check payment, refund or "Payment Due" reversal on an entry form, and the entries cascade. MYK9-2806: p_for_entry_id refunds exactly one class''s fee from the form''s check and cash ledger money, names the class on the ledger row, and turns only that class refunded. MYK9-3759: a form refund on a part-paid form marks no class refunded, so the unpaid fees stay owed. MYK9-3772: p_client_payment_id makes a payment or a refund (cash, check or Other) record once; a reused key for different money is refused.';
