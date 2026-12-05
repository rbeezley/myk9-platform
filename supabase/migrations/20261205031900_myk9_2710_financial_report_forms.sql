-- MYK9-2710: public.financial_report_forms(show_id), the Financial Report's one money read.
-- Plan: docs/plan-financial-report-ledger.md. Owner decisions 1-8 (2026-12-05): money is
-- printed per form, from one read-only server function that either succeeds or fails, and
-- covers deleted entries, entries with no form yet, and every refund.
--
-- WHY. A desk payment or refund is recorded on the entry form (enrollments.paid_amount,
-- refund_amount, and one show_payments row per payment), never on the entry. The report
-- summed per-entry lines, so a desk refund, a form paid by another method than its entries
-- record, and a refunded-then-repaid form all printed wrong. This read returns the form's
-- money as the form holds it; the report prints it once per form.
--
-- ONE ROW PER ENTRY FORM on the show, and one per entry with no form (a card entry whose
-- checkout has not synced, an old desk late entry). Each row carries:
--   * desk money by method: the form's show_payments amounts summed with their signs
--     (payments +, refunds -, reversals either way), cash and check apart. Rows parented to
--     one of the form's entries count too (a late entry's payment before it had a form).
--     desk_unsplit_cents is the form's desk net (paid_amount - refund_amount) less that
--     ledger net: negative is a refund recorded with no method ("refunded another way"),
--     positive is money with no ledger row (paid before the ledger, or recorded as
--     secretary_paid / group_payment);
--   * card money: card_collected_cents is the fee of every entry, deleted or not, that a
--     settled Stripe order lists ('succeeded', or 'refunded' once Stripe refunded it all);
--     card_refunded_cents is the entries' Stripe refund stamps (entries.refund_amount);
--     card_order_refunded_cents is the stamps plus the part of an order's Stripe refund that
--     no entry stamp accounts for (a refund made in the Stripe dashboard), reconciled within
--     each order first, so it can be shown apart. An order covering entries of more than one
--     form (a secretary's payment link) that has such a remainder cannot say whose it is: it
--     comes back on its own row, with no form and no entry;
--     card_held_cents is the card money still held: collected less all of that refunded;
--   * desk_paid_cents and desk_refunded_cents: the form's paid_amount and refund_amount; for
--     an entry with no form, the same two figures from its own ledger rows (a reversal of a
--     payment lowers paid, a reversal of a refund lowers refunded);
--   * marked_paid_online: "Paid in Full: Online" (payment_status 'paid_online') records no
--     amount, and none is invented here (Codex round 2, point 3). The secretary marked the
--     form settled, so it is never outstanding;
--   * owed_cents (the form's total_amount, the database's own rule) and outstanding_cents,
--     owed less money received (desk net + the fees the database counts card-paid,
--     private.entry_is_card_paid), floored at zero for this form alone so one form's
--     surplus never cancels another's debt;
--   * the payer (the form's person) and the trials of its live entries (all its entries when
--     none is live), so a form spanning trials is known whatever is printed. An entry with
--     no form that a card order lists has no payer yet: the checkout stores the dog's
--     handler on the entry, who may not be who paid.
--
-- ACCESS. The caller must be allowed to read the show's payments ledger: a site admin or an
-- office manager of the show (the show_payments read rule). Anyone else gets 42501.
--
-- MONEY. Read only: nothing is written, no refund is created or queued, no Stripe call.

CREATE OR REPLACE FUNCTION public.financial_report_forms(p_show_id uuid)
RETURNS TABLE (
  form_id uuid,
  entry_id uuid,
  confirmation_number text,
  payer_id uuid,
  payer_name text,
  payment_status text,
  payment_method text,
  trial_ids uuid[],
  entry_ids uuid[],
  owed_cents bigint,
  desk_paid_cents bigint,
  desk_refunded_cents bigint,
  desk_cash_cents bigint,
  desk_check_cents bigint,
  desk_unsplit_cents bigint,
  card_collected_cents bigint,
  card_refunded_cents bigint,
  card_order_refunded_cents bigint,
  card_held_cents bigint,
  marked_paid_online boolean,
  outstanding_cents bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_show_id IS NULL THEN
    RAISE EXCEPTION 'a show is required' USING ERRCODE = '22023';
  END IF;
  IF NOT ((SELECT public.is_site_admin()) OR (SELECT public.is_show_office_manager(p_show_id))) THEN
    RAISE EXCEPTION 'You can''t see this show''s money.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH units AS (
    -- An entry form of the show.
    SELECT en.id AS u_form, NULL::uuid AS u_entry
      FROM public.enrollments en
     WHERE en.show_id = p_show_id
    UNION ALL
    -- An entry with no form that carries money or is live.
    SELECT NULL::uuid, e.id
      FROM public.entries e
     WHERE e.show_id = p_show_id
       AND e.registration_id IS NULL
       AND (e.deleted_at IS NULL
            OR EXISTS (SELECT 1 FROM public.show_payments sp WHERE sp.entry_id = e.id)
            OR EXISTS (SELECT 1 FROM public.stripe_orders o
                        WHERE o.status IN ('succeeded', 'refunded')
                          AND o.entry_ids @> ARRAY[e.id]))
  ),
  unit_entries AS (
    SELECT u.u_form, u.u_entry, e.*
      FROM units u
      JOIN public.entries e
        ON (u.u_form IS NOT NULL AND e.registration_id = u.u_form)
        OR (u.u_entry IS NOT NULL AND e.id = u.u_entry)
  ),
  entry_money AS (
    SELECT ue.u_form, ue.u_entry,
           array_agg(ue.id ORDER BY ue.created_at, ue.id) AS ids,
           COALESCE(array_agg(DISTINCT ue.trial_id) FILTER (WHERE ue.deleted_at IS NULL
                                                             AND ue.trial_id IS NOT NULL),
                    '{}') AS live_trials,
           COALESCE(array_agg(DISTINCT ue.trial_id) FILTER (WHERE ue.trial_id IS NOT NULL),
                    '{}') AS all_trials,
           COALESCE(sum(round(ue.entry_fee * 100)) FILTER (
             WHERE EXISTS (SELECT 1 FROM public.stripe_orders o
                            WHERE o.status IN ('succeeded', 'refunded')
                              AND o.entry_ids @> ARRAY[ue.id])), 0)::bigint AS card_collected,
           COALESCE(sum(round(ue.refund_amount * 100)) FILTER (
             WHERE ue.refund_amount IS NOT NULL
               AND EXISTS (SELECT 1 FROM public.stripe_orders o
                            WHERE o.status IN ('succeeded', 'refunded')
                              AND o.entry_ids @> ARRAY[ue.id])), 0)::bigint AS card_refunded,
           -- The fees the database counts card-paid (whole entries, unrefunded), for what is
           -- still owed; the money actually held is card_held_cents in the result.
           COALESCE(sum(round(ue.entry_fee * 100)) FILTER (
             WHERE private.entry_is_card_paid(ue.id, ue.refund_amount)), 0)::bigint AS card_covered,
           bool_or(EXISTS (SELECT 1 FROM public.stripe_orders o
                            WHERE o.status IN ('succeeded', 'refunded')
                              AND o.entry_ids @> ARRAY[ue.id])) AS any_card,
           -- A formless entry owes its own fee by the form rule (private.enrollment_owed_cents).
           COALESCE(sum(round(ue.entry_fee * 100)) FILTER (
             WHERE ue.deleted_at IS NULL
               AND ue.payment_status IS DISTINCT FROM 'waived'
               AND ue.payment_status IS DISTINCT FROM 'refunded'
               AND ue.payment_status IS DISTINCT FROM 'partial_refund'
               AND ue.comped IS NOT TRUE
               AND ue.refund_amount IS NULL), 0)::bigint AS own_owed
      FROM unit_entries ue
     GROUP BY ue.u_form, ue.u_entry
  ),
  ledger AS (
    SELECT u.u_form, u.u_entry,
           COALESCE(sum(round(sp.amount * 100)) FILTER (WHERE sp.method = 'cash'), 0)::bigint AS cash,
           COALESCE(sum(round(sp.amount * 100)) FILTER (WHERE sp.method = 'check'), 0)::bigint AS chk,
           COALESCE(sum(round(sp.amount * 100)), 0)::bigint AS net,
           -- Gross figures, for an entry with no form (a form has paid_amount, refund_amount).
           COALESCE(sum(round(sp.amount * 100)) FILTER (
             WHERE sp.kind = 'payment' OR (sp.kind = 'reversal' AND sp.amount < 0)), 0)::bigint AS paid,
           COALESCE(-sum(round(sp.amount * 100)) FILTER (
             WHERE sp.kind = 'refund' OR (sp.kind = 'reversal' AND sp.amount > 0)), 0)::bigint AS refunded
      FROM units u
      JOIN public.show_payments sp
        ON (u.u_form IS NOT NULL
            AND (sp.enrollment_id = u.u_form
                 OR sp.entry_id IN (SELECT e.id FROM public.entries e
                                     WHERE e.registration_id = u.u_form)))
        OR (u.u_entry IS NOT NULL AND sp.entry_id = u.u_entry)
     GROUP BY u.u_form, u.u_entry
  ),
  order_parts AS (
    -- Each settled order of the show: what Stripe says it refunded, less the refund stamps of
    -- the entries it lists, so a refund is counted once whichever way it was recorded.
    SELECT o.id,
           o.enrollment_id,
           GREATEST(o.refunded_cents
                    - COALESCE(sum(round(e.refund_amount * 100)) FILTER (
                        WHERE e.refund_amount IS NOT NULL), 0), 0)::bigint AS unmatched,
           count(DISTINCT COALESCE(e.registration_id, e.id)) AS unit_count,
           (array_agg(e.registration_id ORDER BY e.created_at, e.id))[1] AS first_form,
           (array_agg(e.id ORDER BY e.created_at, e.id))[1] AS first_entry
      FROM public.stripe_orders o
      LEFT JOIN public.entries e ON e.id = ANY (o.entry_ids)
     WHERE o.show_id = p_show_id
       AND o.status IN ('succeeded', 'refunded')
       AND o.refunded_cents > 0
     GROUP BY o.id, o.enrollment_id, o.refunded_cents
  ),
  orders AS (
    -- The unmatched remainder goes to the form the order names, or, naming none, to the one
    -- form (or formless entry) all its entries share. Otherwise it is nobody's: o_lost.
    SELECT CASE WHEN op.enrollment_id IS NOT NULL THEN op.enrollment_id
                WHEN op.unit_count = 1 THEN op.first_form END AS o_form,
           CASE WHEN op.enrollment_id IS NULL AND op.unit_count = 1 AND op.first_form IS NULL
                THEN op.first_entry END AS o_entry,
           (op.enrollment_id IS NULL AND op.unit_count <> 1) AS o_lost,
           sum(op.unmatched)::bigint AS unmatched
      FROM order_parts op
     WHERE op.unmatched > 0
     GROUP BY 1, 2, 3
  ),
  result AS (
  SELECT p.last_name AS r_last, p.first_name AS r_first,
         u.u_form,
         u.u_entry,
         en.confirmation_number,
         p.id AS r_payer,
         NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), '') AS r_payer_name,
         COALESCE(en.payment_status, fe.payment_status) AS r_status,
         COALESCE(en.payment_method, fe.payment_method) AS r_method,
         COALESCE(CASE WHEN cardinality(em.live_trials) > 0 THEN em.live_trials
                       ELSE em.all_trials END, '{}') AS r_trials,
         COALESCE(em.ids, '{}') AS r_entries,
         CASE WHEN u.u_form IS NOT NULL THEN COALESCE(en.total_amount, 0)::bigint
              ELSE COALESCE(em.own_owed, 0) END AS r_owed,
         CASE WHEN u.u_form IS NOT NULL THEN round(COALESCE(en.paid_amount, 0) * 100)::bigint
              ELSE COALESCE(l.paid, 0) END AS r_desk_paid,
         CASE WHEN u.u_form IS NOT NULL THEN round(COALESCE(en.refund_amount, 0) * 100)::bigint
              ELSE COALESCE(l.refunded, 0) END AS r_desk_refunded,
         COALESCE(l.cash, 0) AS r_cash,
         COALESCE(l.chk, 0) AS r_check,
         round((COALESCE(en.paid_amount, 0) - COALESCE(en.refund_amount, 0)) * 100)::bigint
           - CASE WHEN u.u_form IS NOT NULL THEN COALESCE(l.net, 0) ELSE 0 END AS r_unsplit,
         COALESCE(em.card_collected, 0) AS r_card_collected,
         COALESCE(em.card_refunded, 0) AS r_card_refunded,
         COALESCE(em.card_refunded, 0) + COALESCE(o.unmatched, 0) AS r_card_order_refunded,
         COALESCE(em.card_collected, 0) - COALESCE(em.card_refunded, 0) - COALESCE(o.unmatched, 0) AS r_card_held,
         COALESCE(en.payment_status = 'paid_online', false) AS r_online,
         CASE WHEN en.payment_status = 'paid_online' THEN 0::bigint ELSE GREATEST(
           CASE WHEN u.u_form IS NOT NULL THEN COALESCE(en.total_amount, 0)::bigint
                ELSE COALESCE(em.own_owed, 0) END
           - round((COALESCE(en.paid_amount, 0) - COALESCE(en.refund_amount, 0)) * 100)::bigint
           - CASE WHEN u.u_form IS NULL THEN COALESCE(l.net, 0) ELSE 0 END
           - COALESCE(em.card_covered, 0),
           0) END AS r_outstanding
    FROM units u
    LEFT JOIN public.enrollments en ON en.id = u.u_form
    LEFT JOIN public.entries fe ON fe.id = u.u_entry
    LEFT JOIN entry_money em
      ON em.u_form IS NOT DISTINCT FROM u.u_form AND em.u_entry IS NOT DISTINCT FROM u.u_entry
    LEFT JOIN public.people p
      ON p.id = CASE WHEN u.u_form IS NOT NULL THEN en.handler_id
                     WHEN em.any_card THEN NULL
                     ELSE fe.handler_id END
    LEFT JOIN ledger l
      ON l.u_form IS NOT DISTINCT FROM u.u_form AND l.u_entry IS NOT DISTINCT FROM u.u_entry
    LEFT JOIN orders o
      ON NOT o.o_lost
     AND o.o_form IS NOT DISTINCT FROM u.u_form AND o.o_entry IS NOT DISTINCT FROM u.u_entry
  UNION ALL
  -- Stripe refunds on orders spanning forms that no entry stamp accounts for: one row, no
  -- form, no entry, no payer, so the money is shown and never given to the wrong person.
  SELECT NULL::text, NULL::text,
         NULL::uuid, NULL::uuid, NULL::text, NULL::uuid, NULL::text, NULL::text, NULL::text,
         '{}'::uuid[], '{}'::uuid[], 0::bigint, 0::bigint, 0::bigint, 0::bigint, 0::bigint,
         0::bigint, 0::bigint, 0::bigint, sum(o.unmatched)::bigint, -sum(o.unmatched)::bigint,
         false, 0::bigint
    FROM orders o
   WHERE o.o_lost
  HAVING sum(o.unmatched) > 0
  )
  SELECT r.u_form, r.u_entry, r.confirmation_number, r.r_payer, r.r_payer_name, r.r_status,
         r.r_method, r.r_trials, r.r_entries, r.r_owed, r.r_desk_paid, r.r_desk_refunded,
         r.r_cash, r.r_check, r.r_unsplit, r.r_card_collected, r.r_card_refunded,
         r.r_card_order_refunded, r.r_card_held, r.r_online, r.r_outstanding
    FROM result r
   ORDER BY (r.u_form IS NULL AND r.u_entry IS NULL), r.r_last NULLS LAST, r.r_first NULLS LAST,
            r.confirmation_number, r.u_entry;
END;
$$;

COMMENT ON FUNCTION public.financial_report_forms(uuid) IS
  'MYK9-2710: the Financial Report''s money, one row per entry form of the show (and one per entry with no form): desk money by method from show_payments, the unsplit remainder of paid_amount - refund_amount, card money collected and refunded from settled Stripe orders and entry refund stamps, owed and outstanding (floored per form), payer and trials. Read only. Site admins and the show''s office managers only (42501 otherwise).';

REVOKE ALL ON FUNCTION public.financial_report_forms(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.financial_report_forms(uuid) TO authenticated, service_role;
