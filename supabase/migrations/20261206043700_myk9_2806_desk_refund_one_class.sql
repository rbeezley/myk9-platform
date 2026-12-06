-- MYK9-2806: Pulls records a desk refund for ONE check or cash class.
-- Plan: docs/archive/plan-pulls-desk-refund-per-class.md (items 1 to 4). Owner decisions 2026-12-04 on
-- MYK9-2736: (2) whole class fee only, a part refund stays on the form's Partial Refund;
-- (4) after a decision a pull or withdrawal stays on Pulls showing it; (5) "Payment Due" on the
-- form undoes the one-class refund too. Storage per MYK9-2710 decision 9: the refund is a
-- show_payments row whose parent is the FORM, with the class named in its own column. Split
-- from MYK9-2736 (PR #4877) after Codex round 3; this version answers its three findings:
--   * WHOSE MONEY. A one-class refund draws only on the check and cash money the form's ledger
--     actually holds (show_payments, net of refunds and reversals), never on money the form
--     records without a ledger row (secretary_paid, group_payment, paid before the ledger, or
--     card money), and never beyond the form's net received. The class itself must have been
--     settled at the desk (the rule "No refund" uses, 20261205062700, plus a form already
--     partly refunded by an earlier class refund).
--   * THE ANSWER. The write's answer (private.enrollment_payment_answer, shared by every desk
--     write) now carries the form's total_amount and card_covered_cents, so the screen's
--     balance is the server's after a class refund takes the fee out of what the form owes.
--   * THE REPORT. public.financial_report_forms (MYK9-2710, applied) sums a form's ledger rows
--     with their signs, so the refund row is counted once, at the form.
--
-- WHAT CHANGES
--   1. show_payments.for_entry_id (nullable): the class a one-class refund was for. The row's
--      parent is still the form (show_payments_one_parent holds).
--   2. private.record_enrollment_payment_core (from 20261114013900, the latest definition; its
--      body is unchanged apart from the marked MYK9-2806 blocks) gains p_for_entry_id (default
--      NULL, so every existing caller is unchanged). With it, kind 'refund' must be cash or
--      check, exactly that class's fee, within the form's desk ledger money; the ledger row
--      names the class; and only that entry turns 'refunded' (origin 'enrollment') instead of
--      the form-wide cascade. "Payment Due" is unchanged: it nets the ledger to zero and
--      reopens every entry the form refunded, this one included.
--   3. public.record_entry_desk_refund(entry, amount, method, received_on, note): the Pulls
--      entry point. It authorizes like record_enrollment_payment, locks the form and then the
--      entry, and only then checks the class. Two secretaries refunding one class: the second
--      waits, then is refused.
--   4. private.enrollment_payment_answer (from 20260926124700) adds total_amount and
--      card_covered_cents.
--   5. public.set_entry_refund_decision (from 20261205062700): "No refund" also accepts the
--      paid sibling, with no method of its own, of a one-class refund on its form.
--
-- MONEY. No Stripe call, no refund_requests row, no refunds.create. The desk refund is a
-- ledger row and the enrollment's refund_amount, as a form refund is today.
--
-- Behavioural test: supabase/tests/myk9_2806_desk_refund_one_class_test.sql.

-- ---------------------------------------------------------------------------
-- 1. The class a one-class refund was for.
-- ---------------------------------------------------------------------------
ALTER TABLE public.show_payments
  ADD COLUMN IF NOT EXISTS for_entry_id uuid REFERENCES public.entries(id) ON DELETE SET NULL;

-- Only a one-class REFUND names a class, and only on a form's row.
ALTER TABLE public.show_payments
  DROP CONSTRAINT IF EXISTS show_payments_for_entry_refund_only;
ALTER TABLE public.show_payments
  ADD CONSTRAINT show_payments_for_entry_refund_only
  CHECK (for_entry_id IS NULL OR (kind = 'refund' AND enrollment_id IS NOT NULL));

CREATE INDEX IF NOT EXISTS idx_show_payments_for_entry_id
  ON public.show_payments (for_entry_id) WHERE for_entry_id IS NOT NULL;

COMMENT ON COLUMN public.show_payments.for_entry_id IS
  'MYK9-2806: the class a one-class desk refund was for. The row''s parent stays the entry form (enrollment_id), so the form''s ledger counts it once; this only labels the dog.';

-- Table grants are unchanged (live 2026-12-06: SELECT to authenticated under RLS, all to
-- service_role, nothing to anon); a new column inherits them. Restated so this migration
-- carries the decision.
REVOKE ALL ON public.show_payments FROM PUBLIC, anon;
GRANT SELECT ON public.show_payments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.show_payments TO service_role;

-- ---------------------------------------------------------------------------
-- 2. The answer every desk write returns, with the form's total and card money.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.enrollment_payment_answer(p_enrollment_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', e.id,
    'payment_status', e.payment_status,
    'paid_amount', e.paid_amount,
    'payment_reference', e.payment_reference,
    'refund_amount', e.refund_amount,
    'refund_notes', e.refund_notes,
    'refunded_at', e.refunded_at,
    -- MYK9-2806: what the form owes (cents) and the card money it holds, as the write left
    -- them, so the screen's balance is the server's.
    'total_amount', e.total_amount,
    'card_covered_cents', e.card_covered_cents,
    -- MYK9-773: every entry as it stands; the client applies these.
    'entries', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                         'id', en.id, 'payment_status', en.payment_status) ORDER BY en.id),
                       '[]'::jsonb)
                  FROM public.entries en WHERE en.registration_id = e.id)
  )
  FROM public.enrollments e
 WHERE e.id = p_enrollment_id;
$$;
REVOKE ALL ON FUNCTION private.enrollment_payment_answer(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The money core (from 20261114013900), with p_for_entry_id. A new argument, so the old
-- eight-argument function is dropped; its callers name it only inside function bodies,
-- positionally, and an eight-argument call takes the default.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS private.record_enrollment_payment_core(uuid, text, numeric, text, date, text, text, uuid);

CREATE FUNCTION private.record_enrollment_payment_core(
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

  -- IDEMPOTENT RETRY. A payment sent with a key that already has a row was
  -- recorded by an earlier call whose answer never arrived (or whose caller
  -- failed after it): answer from the enrollment as it stands and write
  -- nothing, so paid_amount is not added twice. The same key for a different
  -- payment is a caller bug, refused. Checked after the enrollment lock, so two
  -- concurrent calls with one key are serialized.
  IF p_client_payment_id IS NOT NULL THEN
    IF p_kind <> 'payment' THEN
      RAISE EXCEPTION 'client_payment_id is only accepted for a payment' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_existing FROM public.show_payments sp
     WHERE sp.client_payment_id = p_client_payment_id;
    IF FOUND THEN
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

    UPDATE public.enrollments
       -- 'refunded' once nothing is held, card money included; refund_amount accumulates.
       SET payment_status = CASE WHEN p_amount = v_net AND v_card = 0 THEN 'refunded'
                                 ELSE 'partial_refund' END,
           refund_amount = v_refunded + p_amount,
           refund_notes = NULLIF(btrim(p_note), ''),
           refunded_at = now(),
           updated_at = now()
     WHERE id = p_enrollment_id;

    v_entry_status := 'refunded';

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
  ELSE
    PERFORM private.cascade_enrollment_entry_payment_status(
      p_enrollment_id, v_entry_status, p_kind = 'reversal');
  END IF;

  RETURN private.enrollment_payment_answer(p_enrollment_id);
END;
$$;
REVOKE ALL ON FUNCTION private.record_enrollment_payment_core(uuid, text, numeric, text, date, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION private.record_enrollment_payment_core(uuid, text, numeric, text, date, text, text, uuid, uuid) IS
  'The desk money core (MYK9-677/773/1637/1961): one cash or check payment, refund or "Payment Due" reversal on an entry form, and the entries cascade. MYK9-2806: p_for_entry_id refunds exactly one class''s fee from the form''s check and cash ledger money, names the class on the ledger row, and turns only that class refunded.';

-- ---------------------------------------------------------------------------
-- 4. Pulls: refund one class settled at the desk.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_entry_desk_refund(
  p_entry_id uuid,
  p_amount numeric,
  p_method text,
  p_received_on date DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
  v_form_id uuid;
  v_entry public.entries%ROWTYPE;
  v_form_show_id uuid;
  v_form_status text;
BEGIN
  SELECT e.show_id, e.registration_id INTO v_show_id, v_form_id
    FROM public.entries e
   WHERE e.id = p_entry_id AND e.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'entry % not found', p_entry_id USING ERRCODE = '22023';
  END IF;

  -- SECURITY DEFINER drops RLS, so the record predicate is restated (MYK9-2520's rule, as
  -- record_enrollment_payment does).
  IF NOT private.can_record_show_payment(v_show_id) THEN
    RAISE EXCEPTION 'not authorized to record payments for entry %', p_entry_id
      USING ERRCODE = '42501';
  END IF;

  IF v_form_id IS NULL THEN
    RAISE EXCEPTION 'entry % is not on an entry form', p_entry_id
      USING ERRCODE = '22023', HINT = 'no_entry_form';
  END IF;

  -- The form first, then the entry: the order the core and the entries trigger take them.
  SELECT en.show_id, en.payment_status INTO v_form_show_id, v_form_status
    FROM public.enrollments en WHERE en.id = v_form_id FOR UPDATE;
  SELECT * INTO v_entry FROM public.entries e WHERE e.id = p_entry_id FOR UPDATE;

  -- Re-checked under the locks: the entry may have moved form or been deleted meanwhile.
  IF v_entry.deleted_at IS NOT NULL OR v_entry.registration_id IS DISTINCT FROM v_form_id
     OR v_entry.show_id IS DISTINCT FROM v_show_id THEN
    RAISE EXCEPTION 'entry % changed while the refund was saved; try again', p_entry_id
      USING ERRCODE = '40001';
  END IF;

  -- The money moves on the form's show, so the form must belong to the show the caller was
  -- authorized for: a class linked to another show's form is refused, never refunded there.
  IF v_form_show_id IS DISTINCT FROM v_show_id THEN
    RAISE EXCEPTION 'entry % is on an entry form for another show', p_entry_id
      USING ERRCODE = '42501';
  END IF;

  IF COALESCE(v_entry.entry_status, '') NOT IN ('scratched', 'withdrawn', 'absent') THEN
    RAISE EXCEPTION 'entry % is not a pull, withdrawal, removal or no-show', p_entry_id
      USING ERRCODE = '22023';
  END IF;

  -- A move-up destination is money-neutral: its run's money is on the entry it moved from
  -- (MYK9-639), so a class refund here would refund money this row never held.
  IF v_entry.moved_from_entry_id IS NOT NULL THEN
    RAISE EXCEPTION 'entry % is a move-up; its money is on the entry it moved from', p_entry_id
      USING ERRCODE = '22023', HINT = 'moved_up';
  END IF;

  IF v_entry.refund_decision = 'denied' THEN
    RAISE EXCEPTION 'entry % already has "No refund" recorded', p_entry_id
      USING ERRCODE = '22023', HINT = 'already_decided';
  END IF;

  IF COALESCE(v_entry.payment_status, '') <> 'paid'
     OR COALESCE(v_entry.refund_amount, 0) > 0
     OR v_entry.refunded_at IS NOT NULL
     OR v_entry.comped IS TRUE THEN
    RAISE EXCEPTION 'entry % is not a paid, unrefunded class', p_entry_id
      USING ERRCODE = '22023', HINT = 'not_refundable';
  END IF;

  IF private.entry_is_card_paid(v_entry.id, v_entry.refund_amount) THEN
    RAISE EXCEPTION 'entry % is paid by card; its refund goes through the card', p_entry_id
      USING ERRCODE = '22023', HINT = 'card_paid';
  END IF;

  -- MYK9-2806 (Codex 4877 r3): the class was settled at the desk, by the rule "No refund"
  -- uses (20261205062700): its own method is check or cash, or it names none (or the card it
  -- signed up with, which entry_is_card_paid says did not pay it) and its form was settled by
  -- check or cash. A form an earlier class refund left partial_refund still counts: its
  -- remaining money is checked against the ledger by the core. A class paid by a group
  -- payment, marked paid by the secretary, or waived has no desk payment behind it.
  IF NOT (
    COALESCE(v_entry.payment_method, '') IN ('check', 'cash')
    OR (COALESCE(v_entry.payment_method, 'online') = 'online'
        AND COALESCE(v_form_status, '') IN ('paid_by_check', 'paid_by_cash', 'partial_refund'))
  ) THEN
    RAISE EXCEPTION 'entry % was not settled at the desk by check or cash', p_entry_id
      USING ERRCODE = '22023', HINT = 'not_desk_paid';
  END IF;

  RETURN private.record_enrollment_payment_core(
    v_form_id, 'refund', p_amount, p_method, p_received_on, NULL, p_note, NULL, p_entry_id
  );
END;
$$;

COMMENT ON FUNCTION public.record_entry_desk_refund(uuid, numeric, text, date, text) IS
  'MYK9-2806: Pulls "Record refund" for one class settled by check or cash. Refunds exactly the class fee from its entry form''s check and cash ledger money (one show_payments row on the form, for_entry_id = the class), turns only that class refunded, leaves its siblings alone, and answers with the form as the server left it (total_amount included). Refuses a class that is not removed, a move-up destination, not paid, already refunded, denied, comped, card-paid, not settled at the desk, on no form, on another show''s form, or whose form''s ledger holds less than the fee. No Stripe call.';

REVOKE ALL ON FUNCTION public.record_entry_desk_refund(uuid, numeric, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_entry_desk_refund(uuid, numeric, text, date, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. "No refund" on the paid sibling of a one-class refund (Codex 4933 r1). From
-- 20261205062700, the latest definition; only the marked arm of the status test is new.
-- A one-class refund leaves the form partial_refund, which the desk arm did not accept for a
-- class with no method of its own, so the sibling could be refunded but not declined.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_entry_refund_decision(
  p_entry_id uuid,
  p_decision text,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
  v_club_id uuid;
  v_entry_status text;
  v_payment_method text;
  v_payment_status text;
  v_refund_amount numeric;
  v_refund_decision text;
  v_form_status text;
  v_reason text := btrim(coalesce(p_reason, ''), E' \t\r\n');
BEGIN
  IF p_decision <> 'denied' THEN
    RAISE EXCEPTION 'unsupported refund decision: %', p_decision
      USING ERRCODE = '22023';
  END IF;

  IF v_reason = '' THEN
    RAISE EXCEPTION 'a denied refund needs a reason'
      USING ERRCODE = '22023';
  END IF;

  SELECT e.show_id,
         s.club_id,
         e.entry_status,
         e.payment_method,
         e.payment_status,
         e.refund_amount,
         e.refund_decision,
         en.payment_status
    INTO v_show_id,
         v_club_id,
         v_entry_status,
         v_payment_method,
         v_payment_status,
         v_refund_amount,
         v_refund_decision,
         v_form_status
    FROM public.entries e
    JOIN public.shows s ON s.id = e.show_id
    LEFT JOIN public.enrollments en ON en.id = e.registration_id
   WHERE e.id = p_entry_id
     AND e.deleted_at IS NULL
     FOR UPDATE OF e;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'entry % not found', p_entry_id
      USING ERRCODE = '22023';
  END IF;

  IF NOT (
    public.is_site_admin()
    OR public.is_show_secretary(v_show_id)
    OR (v_club_id IS NOT NULL AND public.is_club_admin(v_club_id))
  ) THEN
    RAISE EXCEPTION 'not authorized to decide refund for entry %', p_entry_id
      USING ERRCODE = '42501';
  END IF;

  -- A removed class that is paid and unrefunded (every arm COALESCEs because three-valued logic
  -- fails OPEN here), and whose payment was by card (the arm `refundToDecideRemoval` counts) or,
  -- MYK9-2736, settled at the desk: check or cash on the class, or no method on the class and a
  -- form settled by check or cash. Group, secretary-marked and waived classes stay refused.
  IF COALESCE(v_payment_status, '') <> 'paid'
     OR COALESCE(v_refund_amount, 0) > 0
     OR COALESCE(v_entry_status, '') NOT IN ('scratched', 'withdrawn', 'absent')
     OR NOT (
       COALESCE(v_payment_method, '') IN ('online', 'check', 'cash')
       OR (v_payment_method IS NULL
           AND COALESCE(v_form_status, '') IN ('paid_by_check', 'paid_by_cash'))
       -- MYK9-2806 (Codex 4933 r1): a one-class desk refund leaves its form partial_refund and
       -- its siblings paid. A sibling with no method of its own is still desk-settled when a
       -- class refund on this form (a ledger row naming a class) is what made it partial.
       OR (v_payment_method IS NULL
           AND v_form_status = 'partial_refund'
           AND EXISTS (SELECT 1 FROM public.show_payments sp
                        JOIN public.entries e2 ON e2.id = p_entry_id
                       WHERE sp.enrollment_id = e2.registration_id
                         AND sp.for_entry_id IS NOT NULL))
     ) THEN
    RAISE EXCEPTION 'entry % is not an unresolved paid pull, withdrawal, removal or no-show', p_entry_id
      USING ERRCODE = '22023';
  END IF;

  -- Already denied (a double click, a second tab): the first denial and its email stand.
  IF v_refund_decision = 'denied' THEN
    RETURN;
  END IF;

  UPDATE public.entries
     SET refund_decision = 'denied',
         refund_decision_reason = v_reason,
         refund_decided_at = now(),
         refund_decided_by = auth.uid(),
         updated_at = now()
   WHERE id = p_entry_id;

  -- Telling the exhibitor must never block recording the decision.
  BEGIN
    PERFORM public.queue_refund_denied_email(p_entry_id, auth.uid());
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'set_entry_refund_decision: could not queue the denial email: % (%)',
      SQLERRM, SQLSTATE;
  END;
END;
$$;

COMMENT ON FUNCTION public.set_entry_refund_decision(uuid, text, text) IS
  'MYK9-2249/2736/2806: records a person''s explicit "Deny refund" (card) or "No refund" (settled by check or cash, including the paid sibling of a one-class desk refund; never a group, secretary-marked or waived payment) WITH the reason typed (required, non-blank) for a removed, paid, unrefunded class, and queues one held refund_denied email each for the dog''s owner and the entry''s handler (never the caller). Moves no money.';

REVOKE EXECUTE ON FUNCTION public.set_entry_refund_decision(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_entry_refund_decision(uuid, text, text)
  TO authenticated, service_role;
