-- MYK9-3114: a secretary may delete a show only while no money has touched it.
--
-- soft_delete_show refused only when an entry was marked paid (or scored). A
-- club secretary could still delete a show with an exhibitor partway through
-- card checkout, a live Stripe order, desk cash or check money, an open payment
-- link, or entries that were paid and then refunded. Now any of those refuses
-- it with the same MK010 the dialog already handles, and delete_preview counts
-- them (new "money" field, folded into "blocking") so the dialog shows Delete
-- off with the reason before anyone presses it.
--
-- Unpaid entries still go with the show (owner decision, 2026-12-15).
-- Who may delete, the site-admin override and its audit row are unchanged.
-- Both function bodies are copied from 20261107024137_myk9_1596_admin_delete_override.sql;
-- only the MYK9-3114 lines are new.

BEGIN;

-- MYK9-3114: the money and checkout records that keep a show from being
-- deleted, beyond the paid entries private.is_blocking_entry already counts.
-- One predicate for soft_delete_show (after it locks the rows) and
-- delete_preview (the dialog's read), so the dialog and the refusal agree.
CREATE OR REPLACE FUNCTION private.count_show_money_blockers(p_show_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT (
    -- Entries that took money but are no longer marked paid: refunded, part
    -- refunded, or carrying a Stripe payment.
    (SELECT count(*) FROM public.entries e
      WHERE e.deleted_at IS NULL
        AND (
          e.show_id = p_show_id
          OR e.class_id IN (
            SELECT c.id FROM public.classes c
            JOIN public.trials t ON c.trial_id = t.id
            WHERE t.show_id = p_show_id
          )
        )
        AND e.payment_status IS DISTINCT FROM 'paid'
        AND (
          e.payment_status = 'refunded'
          OR e.stripe_payment_intent_id IS NOT NULL
          OR COALESCE(e.refund_amount, 0) > 0
        ))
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
    -- Carts past checkout, and any cart, in whatever status (an abandoned cart
    -- keeps its session), whose Stripe page may still be paid. link_cart_checkout
    -- sets expires_at to the page's own expiry; an hour of grace covers a
    -- payment made just before expiry whose webhook has not landed yet.
    + (SELECT count(*) FROM public.entry_carts ec
        WHERE ec.show_id = p_show_id
          AND (
            ec.status IN ('fulfilling', 'submitted', 'refund_pending')
            OR (
              ec.stripe_checkout_session_id IS NOT NULL
              AND COALESCE(ec.expires_at, 'infinity'::timestamptz) > now() - interval '1 hour'
            )
          ))
    -- Payment links already paid, or open and still payable. A link's Stripe
    -- page lives 23 hours from just before the row is written
    -- (stripe-payment-link LINK_LIFETIME_SECONDS); 25 hours adds the same grace.
    + (SELECT count(*) FROM public.entry_payment_links pl
        WHERE pl.show_id = p_show_id
          AND (
            pl.status = 'paid'
            OR (pl.status = 'open' AND pl.created_at > now() - interval '25 hours')
          ))
  )::integer;
$$;
COMMENT ON FUNCTION private.count_show_money_blockers(uuid) IS
  'MYK9-3114: money and checkout records (refunded or Stripe-touched entries, enrollments '
  'with money, desk payments, live Stripe orders, refund requests, carts with a payable or '
  'paid checkout, payable or paid payment links) that refuse soft_delete_show. Read by '
  'delete_preview too. Internal.';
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

  -- MYK9-3114: money or a checkout anywhere in the show refuses the delete, not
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
    RAISE EXCEPTION 'This show has payments or a checkout in progress. Cancel the show instead of deleting it.'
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

    -- MYK9-3114: the same money and checkout records soft_delete_show refuses on.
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

NOTIFY pgrst, 'reload schema';

COMMIT;
