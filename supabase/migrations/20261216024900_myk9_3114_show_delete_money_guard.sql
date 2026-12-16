-- MYK9-3114: a secretary may delete a show only while no money has touched it.
--
-- soft_delete_show refused only when an entry was marked paid (or scored). A
-- club secretary could still delete a show with a live Stripe order, desk cash
-- or check money, a refund request, a paid payment link, a cart being
-- fulfilled, or entries that were paid and then refunded. Now any of those
-- refuses it with the same MK010 the dialog already handles, and delete_preview
-- counts them (new "money" field, folded into "blocking") so the dialog shows
-- Delete off with the reason before anyone presses it.
--
-- A Stripe page still open when the show is deleted is not a blocker (see
-- private.count_show_money_blockers): if it is paid later, the payment webhook
-- queues the full charge for refund approval with the new reason show_deleted,
-- which queue_unfulfilled_charge_refund now accepts.
--
-- Unpaid entries still go with the show (owner decision, 2026-12-15).
-- Who may delete, the site-admin override and its audit row are unchanged.
-- Both function bodies are copied from 20261107024137_myk9_1596_admin_delete_override.sql;
-- only the MYK9-3114 lines are new.

BEGIN;

-- MYK9-3114: the money records that keep a show from being deleted, beyond the
-- paid entries private.is_blocking_entry already counts. One predicate for
-- soft_delete_show (after it locks the rows) and delete_preview (the dialog's
-- read), so the dialog and the refusal agree.
--
-- RECORDED money only. Whether a Stripe page that is still open will be paid
-- (a cart's checkout, a detached old page, a payment link with a delayed method,
-- a webhook still in flight) cannot be known from these rows, and guessing it
-- from elapsed time leaves gaps either way (Codex rounds 1-2). Money that
-- arrives after the delete is caught where it lands instead: a cart payment for
-- a deleted show queues its full charge for refund approval (reason
-- show_deleted, below and in stripe-webhook), and a payment link for deleted
-- entries refunds the invalid portion the same way (entryPaymentRequest.ts
-- never stamps a deleted entry), and a desk payment on a deleted show is
-- refused (record_enrollment_payment, below).
CREATE OR REPLACE FUNCTION private.count_show_money_blockers(p_show_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT (
    -- Entries that took money: refunded, part refunded, or carrying a Stripe
    -- payment. A live entry marked paid is already counted by the paid-entry
    -- check; a deleted entry is counted here whatever its status, so deleting
    -- a refunded entry first does not hide its money.
    (SELECT count(*) FROM public.entries e
      WHERE (
          e.show_id = p_show_id
          OR e.class_id IN (
            SELECT c.id FROM public.classes c
            JOIN public.trials t ON c.trial_id = t.id
            WHERE t.show_id = p_show_id
          )
        )
        AND (
          e.payment_status = 'refunded'
          OR e.stripe_payment_intent_id IS NOT NULL
          OR COALESCE(e.refund_amount, 0) > 0
          OR (e.deleted_at IS NOT NULL AND e.payment_status = 'paid')
        )
        AND (e.deleted_at IS NOT NULL OR e.payment_status IS DISTINCT FROM 'paid'))
    -- Entry forms with money received or refunded.
    + (SELECT count(*) FROM public.enrollments en
        WHERE en.show_id = p_show_id
          AND (
            COALESCE(en.paid_amount, 0) > 0
            OR COALESCE(en.refund_amount, 0) > 0
            OR en.payment_status NOT IN ('pending', 'waived')
          ))
    -- Desk cash and check money, payments and refunds alike.
    + (SELECT count(*) FROM public.show_payments sp WHERE sp.show_id = p_show_id)
    -- Card orders that are under way or took money, named by the show or
    -- through one of its enrollments (as hard_delete_show reads them).
    + (SELECT count(*) FROM public.stripe_orders so
        WHERE (
            so.show_id = p_show_id
            OR so.enrollment_id IN (
              SELECT en.id FROM public.enrollments en WHERE en.show_id = p_show_id
            )
          )
          AND so.status NOT IN ('failed', 'cancelled'))
    -- Refunds owed or settled for money taken outside an order or paid entry
    -- (an old checkout page paid after the cart changed, an overflow, a
    -- payment link), whatever their status: money moved.
    + (SELECT count(*) FROM public.refund_requests rr
        WHERE rr.show_id = p_show_id
          OR rr.cart_id IN (
            SELECT ec.id FROM public.entry_carts ec WHERE ec.show_id = p_show_id
          )
          OR rr.entry_payment_link_id IN (
            SELECT pl.id FROM public.entry_payment_links pl WHERE pl.show_id = p_show_id
          ))
    -- Carts the payment webhook has taken over (being fulfilled, fulfilled,
    -- or holding a charge to refund).
    + (SELECT count(*) FROM public.entry_carts ec
        WHERE ec.show_id = p_show_id
          AND ec.status IN ('fulfilling', 'submitted', 'refund_pending'))
    -- Payment links already paid.
    + (SELECT count(*) FROM public.entry_payment_links pl
        WHERE pl.show_id = p_show_id
          AND pl.status = 'paid')
    -- Card checkouts the webhook began fulfilling, finished or not. Keyed by
    -- show, so they count even after the exhibitor removes the cart.
    + (SELECT count(*) FROM public.cart_fulfillments cf WHERE cf.show_id = p_show_id)
  )::integer;
$$;
COMMENT ON FUNCTION private.count_show_money_blockers(uuid) IS
  'MYK9-3114: recorded money (refunded or Stripe-touched entries, enrollments with money, '
  'desk payments, live Stripe orders, refund requests, carts taken over by the webhook, '
  'card fulfillments, paid payment links; deleted entries included) that refuses soft_delete_show. Read by delete_preview too. Internal.';
REVOKE ALL ON FUNCTION private.count_show_money_blockers(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.soft_delete_show(p_show_id uuid, p_override boolean DEFAULT false, p_reason text DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_club_id UUID;
  v_show_exists BOOLEAN := FALSE;
  v_rows_affected INT;
  v_blocked INT;
  v_now TIMESTAMPTZ := NOW();
  v_user_id UUID := auth.uid();
  v_reason text;
  v_paid_count integer := 0;
  v_retained_count integer := 0;
  v_money integer := 0;
BEGIN
  -- MYK9-923: the exclusive parent gate, before the existence check and the
  -- cascade take their snapshots. Entry inserts under this show hold it shared.
  PERFORM private.entry_parent_gate('show', p_show_id, true);

  SELECT s.club_id, TRUE
  INTO v_club_id, v_show_exists
  FROM public.shows s
  WHERE s.id = p_show_id
    AND s.deleted_at IS NULL;

  IF NOT COALESCE(v_show_exists, FALSE) THEN
    RAISE EXCEPTION 'Show not found or already deleted' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    (v_club_id IS NOT NULL AND (SELECT public.is_club_admin(v_club_id)))
    OR (v_club_id IS NOT NULL AND (SELECT public.is_trial_secretary(v_club_id)))
    OR (SELECT public.is_site_admin())
    OR (SELECT public.is_platform_admin())
  ) THEN
    RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
  END IF;

  PERFORM private.require_override_allowed(p_override);
  -- MYK9-1596: an override needs a typed reason (22023 when blank); null otherwise.
  v_reason := private.require_override_reason(p_override, p_reason);

  -- MYK9-3114: recorded money anywhere in the show refuses the delete, not
  -- only an entry marked paid. Lock first, then count, so the check and the
  -- tombstone are one decision: FOR UPDATE on the show row waits for (and
  -- blocks) any insert that references it (a new order, cart, desk payment or
  -- payment link takes FOR KEY SHARE on it), and locking the existing money
  -- rows of this show waits for a concurrent status change (a cart getting a
  -- Stripe session, an order succeeding, a desk payment on an enrollment). A
  -- refund request names the show, a cart or a link by foreign key, so a new
  -- one waits on those locks too.
  PERFORM 1 FROM public.shows s WHERE s.id = p_show_id FOR UPDATE;
  PERFORM 1 FROM public.entry_carts ec WHERE ec.show_id = p_show_id FOR UPDATE;
  PERFORM 1 FROM public.entry_payment_links pl WHERE pl.show_id = p_show_id FOR UPDATE;
  PERFORM 1 FROM public.enrollments en WHERE en.show_id = p_show_id FOR UPDATE;
  PERFORM 1 FROM public.stripe_orders so
  WHERE so.show_id = p_show_id
     OR so.enrollment_id IN (SELECT en.id FROM public.enrollments en WHERE en.show_id = p_show_id)
  FOR UPDATE;
  PERFORM 1 FROM public.refund_requests rr
  WHERE rr.show_id = p_show_id
     OR rr.cart_id IN (SELECT ec.id FROM public.entry_carts ec WHERE ec.show_id = p_show_id)
     OR rr.entry_payment_link_id IN (
       SELECT pl.id FROM public.entry_payment_links pl WHERE pl.show_id = p_show_id
     )
  FOR UPDATE;
  v_money := private.count_show_money_blockers(p_show_id);
  IF v_money > 0 AND p_override IS NOT TRUE THEN
    RAISE EXCEPTION 'This show has payments on record. Cancel the show instead of deleting it.'
      USING ERRCODE = 'MK010',
            DETAIL = format('scope=show money_records=%s', v_money);
  END IF;

  -- Entries FIRST, and the guard is the RETURNING of this very statement: it
  -- judges exactly the rows being tombstoned, including one a concurrent
  -- transaction committed just before the statement's snapshot or updated while
  -- it ran (EvalPlanQual re-reads the updated row). A raise rolls everything back.
  WITH tombstoned AS (
    UPDATE public.entries e
    SET deleted_at = v_now, deleted_by = v_user_id, updated_at = v_now
    WHERE e.deleted_at IS NULL
      AND (
        e.show_id = p_show_id
        OR e.class_id IN (
          SELECT c.id FROM public.classes c
          JOIN public.trials t ON c.trial_id = t.id
          WHERE t.show_id = p_show_id
        )
      )
    RETURNING private.is_blocking_entry(e.payment_status, e.is_scored, e.scoring_completed_at, e.result_status) AS blocking,
      e.id AS entry_id, e.payment_status, e.entry_fee, e.refund_amount, e.stripe_payment_intent_id
  )
  SELECT count(*) FILTER (WHERE blocking)::integer,
         count(*) FILTER (WHERE payment_status = 'paid')::integer,
         count(*) FILTER (WHERE stripe_payment_intent_id IS NOT NULL
                            AND payment_status IN ('paid', 'refunded')
                            AND COALESCE(entry_fee, 0) - COALESCE(refund_amount, 0) > 0)::integer
  INTO v_blocked, v_paid_count, v_retained_count
  FROM tombstoned;
  PERFORM private.raise_if_blocked('show', v_blocked, p_override);

  UPDATE public.classes
  SET deleted_at = v_now, deleted_by = v_user_id, updated_at = v_now
  WHERE trial_id IN (
    SELECT id FROM public.trials WHERE show_id = p_show_id
  )
  AND deleted_at IS NULL;

  UPDATE public.trials
  SET deleted_at = v_now, deleted_by = v_user_id, updated_at = v_now
  WHERE show_id = p_show_id
  AND deleted_at IS NULL;

  UPDATE public.shows
  SET deleted_at = v_now, deleted_by = v_user_id, updated_at = v_now
  WHERE id = p_show_id
  AND deleted_at IS NULL;

  GET DIAGNOSTICS v_rows_affected = ROW_COUNT;

  -- A concurrent delete between the existence check and here.
  IF v_rows_affected = 0 THEN
    RAISE EXCEPTION 'Show not found or already deleted' USING ERRCODE = 'P0002';
  END IF;

  -- MYK9-1596: the override is on the record, in this transaction.
  IF p_override IS TRUE THEN
    PERFORM private.record_delete_override('show', p_show_id, v_reason, v_now, v_paid_count, v_retained_count);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.delete_preview(p_scope text, p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_parent uuid;
  v_found boolean := false;
  v_person_id uuid;
  v_trials integer := 0;
  v_classes integer := 0;
  v_entries integer := 0;
  v_shows integer := 0;
  v_dogs integer := 0;
  v_paid integer := 0;
  v_scored integer := 0;
  v_blocking integer := 0;
  v_paid_amount numeric := 0;
  v_stripe_retained integer := 0;
  v_stripe_retained_amount numeric := 0;
  v_money integer := 0;
BEGIN
  IF p_scope = 'show' THEN
    -- soft_delete_show: found (P0002) first, then the club/site gate (42501).
    SELECT s.club_id, TRUE INTO v_parent, v_found
    FROM public.shows s
    WHERE s.id = p_id AND s.deleted_at IS NULL;

    IF NOT COALESCE(v_found, FALSE) THEN
      RAISE EXCEPTION 'Show not found or already deleted' USING ERRCODE = 'P0002';
    END IF;

    IF NOT (
      (v_parent IS NOT NULL AND (SELECT public.is_club_admin(v_parent)))
      OR (v_parent IS NOT NULL AND (SELECT public.is_trial_secretary(v_parent)))
      OR (SELECT public.is_site_admin())
      OR (SELECT public.is_platform_admin())
    ) THEN
      RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
    END IF;

    SELECT count(*)::integer INTO v_trials
    FROM public.trials t
    WHERE t.show_id = p_id AND t.deleted_at IS NULL;

    SELECT count(*)::integer INTO v_classes
    FROM public.classes c
    WHERE c.trial_id IN (SELECT t.id FROM public.trials t WHERE t.show_id = p_id)
      AND c.deleted_at IS NULL;

    SELECT count(*)::integer,
           count(*) FILTER (WHERE e.payment_status = 'paid')::integer,
           count(*) FILTER (WHERE e.is_scored IS TRUE OR e.scoring_completed_at IS NOT NULL
                              OR (e.result_status IS NOT NULL AND e.result_status <> 'pending'))::integer,
           count(*) FILTER (WHERE private.is_blocking_entry(e.payment_status, e.is_scored, e.scoring_completed_at, e.result_status))::integer,
           COALESCE(sum(e.entry_fee) FILTER (WHERE e.payment_status = 'paid'), 0),
           count(*) FILTER (WHERE e.stripe_payment_intent_id IS NOT NULL
                              AND e.payment_status IN ('paid', 'refunded')
                              AND COALESCE(e.entry_fee, 0) - COALESCE(e.refund_amount, 0) > 0)::integer,
           COALESCE(sum(GREATEST(COALESCE(e.entry_fee, 0) - COALESCE(e.refund_amount, 0), 0))
                      FILTER (WHERE e.stripe_payment_intent_id IS NOT NULL
                                AND e.payment_status IN ('paid', 'refunded')), 0)
    INTO v_entries, v_paid, v_scored, v_blocking, v_paid_amount, v_stripe_retained, v_stripe_retained_amount
    FROM public.entries e
    WHERE e.deleted_at IS NULL
      AND (
        e.show_id = p_id
        OR e.class_id IN (
          SELECT c.id FROM public.classes c
          JOIN public.trials t ON c.trial_id = t.id
          WHERE t.show_id = p_id
        )
      );

    -- MYK9-3114: the same money records soft_delete_show refuses on.
    v_money := private.count_show_money_blockers(p_id);
    v_blocking := v_blocking + v_money;

  ELSIF p_scope = 'trial' THEN
    SELECT t.show_id, TRUE INTO v_parent, v_found
    FROM public.trials t
    WHERE t.id = p_id AND t.deleted_at IS NULL;

    IF NOT COALESCE(v_found, FALSE) THEN
      RAISE EXCEPTION 'Trial not found or already deleted' USING ERRCODE = 'P0002';
    END IF;

    IF NOT (SELECT public.can_manage_show(v_parent)) THEN
      RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
    END IF;

    SELECT count(*)::integer INTO v_classes
    FROM public.classes c
    WHERE c.trial_id = p_id AND c.deleted_at IS NULL;

    SELECT count(*)::integer,
           count(*) FILTER (WHERE e.payment_status = 'paid')::integer,
           count(*) FILTER (WHERE e.is_scored IS TRUE OR e.scoring_completed_at IS NOT NULL
                              OR (e.result_status IS NOT NULL AND e.result_status <> 'pending'))::integer,
           count(*) FILTER (WHERE private.is_blocking_entry(e.payment_status, e.is_scored, e.scoring_completed_at, e.result_status))::integer,
           COALESCE(sum(e.entry_fee) FILTER (WHERE e.payment_status = 'paid'), 0),
           count(*) FILTER (WHERE e.stripe_payment_intent_id IS NOT NULL
                              AND e.payment_status IN ('paid', 'refunded')
                              AND COALESCE(e.entry_fee, 0) - COALESCE(e.refund_amount, 0) > 0)::integer,
           COALESCE(sum(GREATEST(COALESCE(e.entry_fee, 0) - COALESCE(e.refund_amount, 0), 0))
                      FILTER (WHERE e.stripe_payment_intent_id IS NOT NULL
                                AND e.payment_status IN ('paid', 'refunded')), 0)
    INTO v_entries, v_paid, v_scored, v_blocking, v_paid_amount, v_stripe_retained, v_stripe_retained_amount
    FROM public.entries e
    WHERE e.deleted_at IS NULL
      AND (
        e.trial_id = p_id
        OR e.class_id IN (SELECT c.id FROM public.classes c WHERE c.trial_id = p_id)
      );

  ELSIF p_scope = 'class' THEN
    SELECT c.trial_id INTO v_parent
    FROM public.classes c
    WHERE c.id = p_id AND c.deleted_at IS NULL;

    IF v_parent IS NULL THEN
      RAISE EXCEPTION 'Class not found or already deleted' USING ERRCODE = 'P0002';
    END IF;

    IF NOT (
      (SELECT public.is_platform_admin())
      OR (SELECT public.can_manage_trial(v_parent))
    ) THEN
      RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
    END IF;

    SELECT count(*)::integer,
           count(*) FILTER (WHERE e.payment_status = 'paid')::integer,
           count(*) FILTER (WHERE e.is_scored IS TRUE OR e.scoring_completed_at IS NOT NULL
                              OR (e.result_status IS NOT NULL AND e.result_status <> 'pending'))::integer,
           count(*) FILTER (WHERE private.is_blocking_entry(e.payment_status, e.is_scored, e.scoring_completed_at, e.result_status))::integer,
           COALESCE(sum(e.entry_fee) FILTER (WHERE e.payment_status = 'paid'), 0),
           count(*) FILTER (WHERE e.stripe_payment_intent_id IS NOT NULL
                              AND e.payment_status IN ('paid', 'refunded')
                              AND COALESCE(e.entry_fee, 0) - COALESCE(e.refund_amount, 0) > 0)::integer,
           COALESCE(sum(GREATEST(COALESCE(e.entry_fee, 0) - COALESCE(e.refund_amount, 0), 0))
                      FILTER (WHERE e.stripe_payment_intent_id IS NOT NULL
                                AND e.payment_status IN ('paid', 'refunded')), 0)
    INTO v_entries, v_paid, v_scored, v_blocking, v_paid_amount, v_stripe_retained, v_stripe_retained_amount
    FROM public.entries e
    WHERE e.class_id = p_id AND e.deleted_at IS NULL;

  ELSIF p_scope = 'entry' THEN
    SELECT COALESCE(e.show_id, t.show_id), TRUE INTO v_parent, v_found
    FROM public.entries e
    LEFT JOIN public.classes c ON c.id = e.class_id
    LEFT JOIN public.trials t ON t.id = COALESCE(e.trial_id, c.trial_id)
    WHERE e.id = p_id AND e.deleted_at IS NULL;

    IF NOT COALESCE(v_found, FALSE) THEN
      RAISE EXCEPTION 'Entry not found or already deleted' USING ERRCODE = 'P0002';
    END IF;

    IF NOT (SELECT public.can_manage_show(v_parent)) THEN
      RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
    END IF;

    -- The entry itself: nothing else goes with it, so "entries" stays 0.
    SELECT (e.payment_status = 'paid')::integer,
           (e.is_scored IS TRUE OR e.scoring_completed_at IS NOT NULL
              OR (e.result_status IS NOT NULL AND e.result_status <> 'pending'))::integer,
           private.is_blocking_entry(e.payment_status, e.is_scored, e.scoring_completed_at, e.result_status)::integer
    INTO v_paid, v_scored, v_blocking
    FROM public.entries e
    WHERE e.id = p_id;
    v_paid := COALESCE(v_paid, 0);
    v_scored := COALESCE(v_scored, 0);
    v_blocking := COALESCE(v_blocking, 0);

  ELSIF p_scope = 'dog' THEN
    -- soft_delete_dog: a live row (P0002), then owner, co-owner or platform
    -- admin (42501).
    SELECT public.get_my_person_id() INTO v_person_id;

    IF NOT EXISTS (SELECT 1 FROM public.dogs d WHERE d.id = p_id AND d.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'Dog not found or already deleted' USING ERRCODE = 'P0002';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.dogs d
      WHERE d.id = p_id
        AND d.deleted_at IS NULL
        AND (
          d.owner_id = v_person_id
          OR d.co_owner_id = v_person_id
          OR (SELECT public.is_platform_admin())
        )
    ) THEN
      RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
    END IF;

    SELECT count(*)::integer,
           count(*) FILTER (WHERE e.payment_status = 'paid')::integer,
           count(*) FILTER (WHERE e.is_scored IS TRUE OR e.scoring_completed_at IS NOT NULL
                              OR (e.result_status IS NOT NULL AND e.result_status <> 'pending'))::integer
    INTO v_entries, v_paid, v_scored
    FROM public.entries e
    WHERE e.dog_id = p_id AND e.deleted_at IS NULL;

    v_blocking := private.count_dog_blocking_entries(p_id);

  ELSIF p_scope = 'person' THEN
    -- soft_delete_person: "not found" (P0002) first, then the gate (42501).
    IF NOT EXISTS (SELECT 1 FROM public.people p WHERE p.id = p_id AND p.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'Person not found or already deleted' USING ERRCODE = 'P0002';
    END IF;

    -- MYK9-934: site admin or self only, as soft_delete_person.
    IF NOT (
      (SELECT public.is_site_admin())
      OR EXISTS (
        SELECT 1 FROM public.people p
        WHERE p.id = p_id
          AND p.auth_user_id = (SELECT auth.uid())
          AND p.deleted_at IS NULL
      )
    ) THEN
      RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
    END IF;

    -- Same row set as the owns-dogs trigger (prevent_orphaning_dogs_on_person_delete).
    SELECT count(*)::integer INTO v_dogs
    FROM public.dogs d
    WHERE d.owner_id = p_id AND d.deleted_at IS NULL;
    v_blocking := v_dogs;

  ELSIF p_scope = 'club' THEN
    -- soft_delete_club: "not found" (P0002) first, then site admin only (42501).
    IF NOT EXISTS (SELECT 1 FROM public.clubs c WHERE c.id = p_id AND c.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'Club not found or already deleted' USING ERRCODE = 'P0002';
    END IF;

    IF NOT (SELECT public.is_platform_admin()) THEN
      RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
    END IF;

    SELECT count(*)::integer INTO v_shows
    FROM public.shows s
    WHERE s.club_id = p_id AND s.deleted_at IS NULL;
    v_blocking := v_shows;

  ELSE
    RAISE EXCEPTION 'Unknown delete scope %', p_scope USING ERRCODE = '22023';
  END IF;

  RETURN jsonb_build_object(
    'scope', p_scope,
    'trials', v_trials,
    'classes', v_classes,
    'entries', v_entries,
    'shows', v_shows,
    'dogs', v_dogs,
    'paid', v_paid,
    'scored', v_scored,
    'blocking', v_blocking,
    'paid_amount', v_paid_amount,
    'stripe_retained', v_stripe_retained,
    'stripe_retained_amount', v_stripe_retained_amount,
    'money', v_money
  );
END;
$function$;

COMMENT ON FUNCTION public.soft_delete_show(uuid, boolean, text) IS
  'Soft-deletes a show and everything under it. A paid or scored entry, or any money or '
  'checkout record (private.count_show_money_blockers, MYK9-3114), refuses it (MK010) '
  'unless a site admin passes p_override => true WITH a non-blank p_reason; the override '
  'is recorded in activity_log (who, when, why, the money) and issues no refund.';

REVOKE ALL ON FUNCTION public.soft_delete_show(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_show(uuid, boolean, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.delete_preview(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_preview(text, uuid) TO authenticated, service_role;

-- MYK9-3114: queue_unfulfilled_charge_refund accepts reason show_deleted. Body
-- copied from 20261005013700_myk9_963_unfulfilled_charge_refund.sql (its only
-- definition); only the reason list changes.
CREATE OR REPLACE FUNCTION public.queue_unfulfilled_charge_refund(
  p_session_id text,
  p_payment_intent_id text,
  p_amount_cents integer,
  p_reason text,
  p_cart_id uuid DEFAULT NULL,
  p_show_id uuid DEFAULT NULL,
  p_detail jsonb DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  outcome text,
  refund_request_id uuid,
  request_status text,
  amount_cents integer,
  reason text,
  stripe_payment_intent_id text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_cart_id uuid;
  v_show_id uuid;
  v_req public.refund_requests%ROWTYPE;
  v_id uuid;
BEGIN
  IF p_session_id IS NULL OR p_payment_intent_id IS NULL
     OR p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'queue_unfulfilled_charge_refund: session, intent and a positive amount are required'
      USING errcode = '22023';
  END IF;
  IF p_reason IS NULL OR p_reason NOT IN (
       'no_cart', 'cart_classes_not_in_show', 'paid_amount_mismatch',
       'cart_not_claimable', 'stale_checkout',
       -- MYK9-3114: a cart paid for a show deleted since.
       'show_deleted') THEN
    RAISE EXCEPTION 'queue_unfulfilled_charge_refund: unknown reason %', p_reason
      USING errcode = '22023';
  END IF;

  -- Lock order everywhere: entry_carts row first.
  IF p_cart_id IS NOT NULL THEN
    SELECT c.id INTO v_cart_id
      FROM public.entry_carts c
     WHERE c.id = p_cart_id
     FOR UPDATE;
  END IF;

  SELECT * INTO v_req
    FROM public.refund_requests r
   WHERE r.stripe_checkout_session_id = p_session_id
     AND r.kind = 'unfulfilled_charge'
     AND r.stripe_payment_intent_id = p_payment_intent_id;
  IF v_req.id IS NOT NULL THEN
    RETURN QUERY SELECT 'already_queued'::text, v_req.id, v_req.status, v_req.amount_cents,
      v_req.reason, v_req.stripe_payment_intent_id;
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public.refund_requests r
              WHERE r.stripe_checkout_session_id = p_session_id
                 OR r.stripe_payment_intent_id = p_payment_intent_id) THEN
    RETURN QUERY SELECT 'other_request'::text, NULL::uuid, NULL::text, NULL::integer,
      NULL::text, NULL::text;
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public.stripe_orders o
              WHERE o.stripe_checkout_session_id = p_session_id)
     OR EXISTS (SELECT 1 FROM public.cart_fulfillments f
                 WHERE f.stripe_checkout_session_id = p_session_id)
     OR EXISTS (SELECT 1 FROM public.entries e
                 WHERE e.stripe_payment_intent_id = p_payment_intent_id) THEN
    RETURN QUERY SELECT 'delivered'::text, NULL::uuid, NULL::text, NULL::integer,
      NULL::text, NULL::text;
    RETURN;
  END IF;

  IF p_show_id IS NOT NULL THEN
    SELECT s.id INTO v_show_id FROM public.shows s WHERE s.id = p_show_id;
  END IF;

  INSERT INTO public.refund_requests (
    kind, stripe_checkout_session_id, stripe_payment_intent_id, amount_cents,
    reason, cart_id, show_id, detail
  )
  VALUES (
    'unfulfilled_charge', p_session_id, p_payment_intent_id, p_amount_cents,
    p_reason, v_cart_id, v_show_id,
    COALESCE(p_detail, '{}'::jsonb)
      || jsonb_strip_nulls(jsonb_build_object('cart_id', p_cart_id, 'show_id', p_show_id))
  )
  -- No conflict target: either unique index (once per (session, kind), or
  -- one LIVE request per session / per payment intent, section 5) makes
  -- this a no-op, reported from what is there.
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_id;

  -- ON CONFLICT DO NOTHING may have yielded to ANOTHER row: report a request
  -- as ours only when it is this session's unfulfilled_charge on this intent.
  SELECT * INTO v_req
    FROM public.refund_requests r
   WHERE r.stripe_checkout_session_id = p_session_id
     AND r.kind = 'unfulfilled_charge'
     AND r.stripe_payment_intent_id = p_payment_intent_id;
  IF v_req.id IS NULL THEN
    RETURN QUERY SELECT 'other_request'::text, NULL::uuid, NULL::text, NULL::integer,
      NULL::text, NULL::text;
    RETURN;
  END IF;
  RETURN QUERY SELECT
    CASE WHEN v_id IS NULL THEN 'already_queued' ELSE 'queued' END,
    v_req.id, v_req.status, v_req.amount_cents, v_req.reason, v_req.stripe_payment_intent_id;
END;
$$;

REVOKE ALL ON FUNCTION public.queue_unfulfilled_charge_refund(text, text, integer, text, uuid, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_unfulfilled_charge_refund(text, text, integer, text, uuid, uuid, jsonb)
  TO service_role;


-- record_enrollment_payment, re-created from 20261126061937 with one change:
-- a payment is refused once its show is deleted. A desk screen opened before the
-- delete could otherwise record money on a deleted show. The show row is locked
-- FOR SHARE BEFORE the enrollment lock, in the order soft_delete_show takes them
-- (show, then enrollments), so the two serialize without a lock-order deadlock.
-- Refunds and reversals stay allowed: money already taken must still be
-- returnable after a site admin's override delete.
CREATE OR REPLACE FUNCTION public.record_enrollment_payment(
  p_enrollment_id uuid,
  p_kind text,
  p_amount numeric DEFAULT NULL,
  p_method text DEFAULT NULL,
  p_received_on date DEFAULT NULL,
  p_reference text DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_client_payment_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
BEGIN
  SELECT e.show_id INTO v_show_id FROM public.enrollments e WHERE e.id = p_enrollment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'enrollment % not found', p_enrollment_id USING ERRCODE = '22023';
  END IF;

  -- SECURITY DEFINER drops RLS, so the record predicate is restated here.
  IF NOT private.can_record_show_payment(v_show_id) THEN
    RAISE EXCEPTION 'not authorized to record payments for enrollment %', p_enrollment_id
      USING ERRCODE = '42501';
  END IF;

  -- MYK9-3114: no new money on a deleted show. FOR SHARE waits for a delete in
  -- flight and then re-reads deleted_at.
  IF p_kind = 'payment' THEN
    PERFORM 1 FROM public.shows s
     WHERE s.id = v_show_id AND s.deleted_at IS NULL
       FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'This show was deleted, so a payment cannot be recorded on it.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  -- MYK9-1936: this enrollment's payment already recorded under this id, but sent again
  -- with a changed received date or check number. Answering "saved" would keep the old
  -- ones, so refuse and let the person look at the payment that is there. A NULL date is
  -- the "today" default and is not compared; the reference is compared as the core
  -- stores it. A row on another enrollment is left to the core's own refusal.
  -- Take the enrollment lock the core takes, first, so a retry overlapping a first call
  -- that is still committing waits for it and then sees its row (the core re-locks the
  -- same row in this transaction, which is a no-op).
  IF p_client_payment_id IS NOT NULL THEN
    PERFORM 1 FROM public.enrollments e WHERE e.id = p_enrollment_id FOR UPDATE;
  END IF;

  IF p_client_payment_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.show_payments sp
     WHERE sp.client_payment_id = p_client_payment_id
       AND sp.enrollment_id = p_enrollment_id
       AND ((p_received_on IS NOT NULL AND sp.received_on <> p_received_on)
            OR sp.reference IS DISTINCT FROM NULLIF(btrim(p_reference), ''))
  ) THEN
    RAISE EXCEPTION 'client_payment_id % was already saved with a different received date or reference',
      p_client_payment_id USING ERRCODE = '22023';
  END IF;

  RETURN private.record_enrollment_payment_core(
    p_enrollment_id, p_kind, p_amount, p_method, p_received_on, p_reference, p_note,
    p_client_payment_id
  );
END;
$$;
COMMENT ON FUNCTION public.record_enrollment_payment(uuid, text, numeric, text, date, text, text, uuid) IS
  'MYK9-677: the only writer of an enrollment''s cash/check money. Every branch reads one net-received figure, paid_amount - refund_amount (the enrollment columns, which also cover pre-ledger payments and non-desk refunds). kind=payment (amount NULL = pay fee - net), refund (capped at net; refund_amount accumulates; method NULL = not desk money, no ledger row), reversal ("Payment Due": nets the ledger to zero per method and day, and the enrollment to paid 0 / no refund). A payment may carry p_client_payment_id: a retry with a key already recorded writes nothing and returns the enrollment; MYK9-1936: a retry of that key on this enrollment with a different received date or reference is refused (this entry point only; the core is unchanged). Updates paid_amount, payment_status and the entries cascade atomically; MYK9-773: entries the enrollment refunded (refund_origin = enrollment) follow a later payment or reversal, entry-level refunds never do, and the answer carries every entry''s resulting payment_status. Restates the record predicate (site admin, or show office manager holding the secretary role). MYK9-3114: a payment on a deleted show is refused (show locked FOR SHARE before the enrollment).';

REVOKE ALL ON FUNCTION public.record_enrollment_payment(uuid, text, numeric, text, date, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_enrollment_payment(uuid, text, numeric, text, date, text, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_enrollment_payment(uuid, text, numeric, text, date, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_enrollment_payment(uuid, text, numeric, text, date, text, text, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
