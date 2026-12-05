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
--     card_order_refunded_cents is what the orders say Stripe refunded, so a refund made in
--     the Stripe dashboard and never stamped on an entry can be shown apart;
--   * marked_paid_online: "Paid in Full: Online" (payment_status 'paid_online') records no
--     amount, and none is invented here (Codex round 2, point 3);
--   * owed_cents (the form's total_amount, the database's own rule) and outstanding_cents,
--     owed less money received (desk net + card money held), floored at zero for this form
--     alone so one form's surplus never cancels another's debt;
--   * the payer (the form's person) and the trials of its live entries (all its entries when
--     none is live), so a form spanning trials is known whatever is printed.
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
           COALESCE(sum(round(ue.entry_fee * 100)) FILTER (
             WHERE private.entry_is_card_paid(ue.id, ue.refund_amount)), 0)::bigint AS card_held,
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
           COALESCE(sum(round(sp.amount * 100)), 0)::bigint AS net
      FROM units u
      JOIN public.show_payments sp
        ON (u.u_form IS NOT NULL
            AND (sp.enrollment_id = u.u_form
                 OR sp.entry_id IN (SELECT e.id FROM public.entries e
                                     WHERE e.registration_id = u.u_form)))
        OR (u.u_entry IS NOT NULL AND sp.entry_id = u.u_entry)
     GROUP BY u.u_form, u.u_entry
  ),
  orders AS (
    -- What Stripe says it refunded, per form: an order counts toward the form it names, or,
    -- naming none, the form (or formless entry) of the first entry it lists.
    SELECT COALESCE(o.enrollment_id, first_entry.registration_id) AS o_form,
           CASE WHEN o.enrollment_id IS NULL AND first_entry.registration_id IS NULL
                THEN first_entry.id END AS o_entry,
           sum(o.refunded_cents)::bigint AS refunded
      FROM public.stripe_orders o
      LEFT JOIN LATERAL (
        SELECT e.id, e.registration_id
          FROM public.entries e
         WHERE e.id = ANY (o.entry_ids)
         ORDER BY e.created_at, e.id
         LIMIT 1
      ) first_entry ON true
     WHERE o.show_id = p_show_id
       AND o.status IN ('succeeded', 'refunded')
       AND o.refunded_cents > 0
     GROUP BY 1, 2
  )
  SELECT u.u_form,
         u.u_entry,
         en.confirmation_number,
         COALESCE(en.handler_id, fe.handler_id),
         NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
         COALESCE(en.payment_status, fe.payment_status),
         COALESCE(en.payment_method, fe.payment_method),
         CASE WHEN cardinality(em.live_trials) > 0 THEN em.live_trials ELSE em.all_trials END,
         COALESCE(em.ids, '{}'),
         CASE WHEN u.u_form IS NOT NULL THEN COALESCE(en.total_amount, 0)::bigint
              ELSE COALESCE(em.own_owed, 0) END,
         round(COALESCE(en.paid_amount, 0) * 100)::bigint,
         round(COALESCE(en.refund_amount, 0) * 100)::bigint,
         COALESCE(l.cash, 0),
         COALESCE(l.chk, 0),
         round((COALESCE(en.paid_amount, 0) - COALESCE(en.refund_amount, 0)) * 100)::bigint
           - CASE WHEN u.u_form IS NOT NULL THEN COALESCE(l.net, 0) ELSE 0 END,
         COALESCE(em.card_collected, 0),
         COALESCE(em.card_refunded, 0),
         COALESCE(o.refunded, 0),
         COALESCE(em.card_held, 0),
         COALESCE(en.payment_status = 'paid_online', false),
         GREATEST(
           CASE WHEN u.u_form IS NOT NULL THEN COALESCE(en.total_amount, 0)::bigint
                ELSE COALESCE(em.own_owed, 0) END
           - round((COALESCE(en.paid_amount, 0) - COALESCE(en.refund_amount, 0)) * 100)::bigint
           - CASE WHEN u.u_form IS NULL THEN COALESCE(l.net, 0) ELSE 0 END
           - COALESCE(em.card_held, 0),
           0)
    FROM units u
    LEFT JOIN public.enrollments en ON en.id = u.u_form
    LEFT JOIN public.entries fe ON fe.id = u.u_entry
    LEFT JOIN public.people p ON p.id = COALESCE(en.handler_id, fe.handler_id)
    LEFT JOIN entry_money em
      ON em.u_form IS NOT DISTINCT FROM u.u_form AND em.u_entry IS NOT DISTINCT FROM u.u_entry
    LEFT JOIN ledger l
      ON l.u_form IS NOT DISTINCT FROM u.u_form AND l.u_entry IS NOT DISTINCT FROM u.u_entry
    LEFT JOIN orders o
      ON o.o_form IS NOT DISTINCT FROM u.u_form AND o.o_entry IS NOT DISTINCT FROM u.u_entry
   ORDER BY p.last_name NULLS LAST, p.first_name NULLS LAST, en.confirmation_number, u.u_entry;
END;
$$;

COMMENT ON FUNCTION public.financial_report_forms(uuid) IS
  'MYK9-2710: the Financial Report''s money, one row per entry form of the show (and one per entry with no form): desk money by method from show_payments, the unsplit remainder of paid_amount - refund_amount, card money collected and refunded from settled Stripe orders and entry refund stamps, owed and outstanding (floored per form), payer and trials. Read only. Site admins and the show''s office managers only (42501 otherwise).';

REVOKE ALL ON FUNCTION public.financial_report_forms(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.financial_report_forms(uuid) TO authenticated, service_role;
