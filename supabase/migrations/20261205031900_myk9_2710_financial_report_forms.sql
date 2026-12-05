-- MYK9-2710: public.financial_report_forms(show_id), the Financial Report's one money read.
-- Plan: docs/plan-financial-report-ledger.md. Owner decisions 1-8 (2026-12-05): money is
-- printed per form, from one read-only server function that either succeeds or fails.
-- Restructured after Codex round 2 (PR #4851, owner's choice "restructure and narrow"):
-- one all-or-nothing payload, and no money is inferred for old entries with no form.
--
-- WHY. A desk payment or refund is recorded on the entry form (enrollments.paid_amount,
-- refund_amount, and one show_payments row per payment), never on the entry. The report
-- summed per-entry lines, so a desk refund, a form paid by another method than its entries
-- record, and a refunded-then-repaid form all printed wrong. This read returns the form's
-- money as the form holds it; the report prints it once per form.
--
-- ONE PAYLOAD. The function returns a single jsonb value, never a set of rows, so a
-- PostgREST max_rows limit can never cut a whole-show total short: the read arrives whole
-- or fails. Its keys:
--
--   forms: one object per entry form of the show, and one per card entry with no form yet
--   (a checkout that has not synced). Each carries:
--     * form_id (null for a card entry with no form), entry_id (null for a form),
--       confirmation_number, payer_id, payer_name, payment_status, payment_method (each may
--       be null), and entry_ids (always a list, possibly empty). No trial is given: a
--       form's money is the form's, and is never split across trials (owner, 2026-12-05,
--       after Codex convergence on PR #4855);
--     * desk money by method: the form's show_payments amounts summed with their signs
--       (payments +, refunds -, reversals either way), cash and check apart. Rows parented
--       to one of the form's entries count too (a late entry's payment before it had a
--       form). desk_paid_cents and desk_refunded_cents are the form's paid_amount and
--       refund_amount. desk_no_method_cents is the form's desk net less that ledger net,
--       signed: money the form records that no ledger row gives a method for (paid before
--       the ledger, secretary_paid / group_payment, or a refund recorded with no method).
--       It is one figure: which of those it was is not guessed. A card entry with no form
--       has no desk money;
--     * card money: card_collected_cents is the fee of every entry, deleted or not, that a
--       settled Stripe entry order lists (order_type 'entry'; 'succeeded', or 'refunded'
--       once Stripe refunded it all); card_refunded_cents is the entries' Stripe refund stamps; and
--       card_order_refunded_cents is those stamps plus the part of an order's entry-fee
--       refund no stamp accounts for (a refund made in the Stripe dashboard, or an old
--       order marked 'refunded' that records no amount: its whole charge less any
--       make-whole refund, as orderRefundReconciliation.ts reads it), when the
--       order names this form or all its entries share it; card_held_cents is collected
--       less all of that refunded;
--     * marked_paid_online: "Paid in Full: Online" records no amount, and none is
--       invented. The secretary marked the form settled, so it is never outstanding;
--     * owed_cents (the form's total_amount, the database's rule) and outstanding_cents:
--       owed less money received (desk net + the fees the database counts card-paid,
--       private.entry_is_card_paid), floored at zero for this form alone so one form's
--       surplus never cancels another's debt. A card entry with no form owes its own fee
--       by the same rule, and is covered when its order is settled;
--     * the payer is the form's person. A card entry with no form has none yet: the
--       checkout stores the dog's handler on the entry, who may not be who paid.
--
--   unmatched_refund_cents: entry-fee refunds made in the Stripe dashboard on an order
--   covering entries of more than one form, naming none, that no entry stamp accounts
--   for. Whose they are is not known, so they are returned apart, never given to a form.
--
--   service_fee_refunded_cents: what Stripe refunded on an order beyond its entry fees
--   (entry_subtotal_cents): the platform fee. Entry money never includes the fee, so its
--   refund is returned apart and is not subtracted from any form.
--
--   formless_desk_entry_ids: entries of the show with no form and no settled card order
--   that are live or carry desk ledger rows (old desk late entries; since MYK9-1930 the
--   server gives every new one a form). Their money is NOT included anywhere in this
--   payload: the report names them and says so, rather than guess an amount.
--
-- LINKS. A form of this show holding another show's entry, or a card order of this show
-- listing one, fails the read (23514): no partial or foreign totals. An old card order
-- with no show_id counts for this show when every entry it lists is this show's.
--
-- ACCESS. The caller must be allowed to read the show's payments ledger: a site admin or an
-- office manager of the show (the show_payments read rule). Anyone else gets 42501.
--
-- MONEY. Read only: nothing is written, no refund is created or queued, no Stripe call.

CREATE OR REPLACE FUNCTION public.financial_report_forms(p_show_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF p_show_id IS NULL THEN
    RAISE EXCEPTION 'a show is required' USING ERRCODE = '22023';
  END IF;
  IF NOT ((SELECT public.is_site_admin()) OR (SELECT public.is_show_office_manager(p_show_id))) THEN
    RAISE EXCEPTION 'You can''t see this show''s money.' USING ERRCODE = '42501';
  END IF;

  -- A form of this show holding another show's entry, or this show's card order listing
  -- another show's entry, is a broken link (hard_delete_show refuses the same). The read
  -- fails rather than print another show's money or a total missing part of its own.
  IF EXISTS (SELECT 1
               FROM public.enrollments en
               JOIN public.entries e ON e.registration_id = en.id
              WHERE en.show_id = p_show_id
                AND e.show_id IS DISTINCT FROM p_show_id)
     OR EXISTS (SELECT 1
                  FROM public.stripe_orders o
                  JOIN public.entries e ON e.id = ANY (o.entry_ids)
                 WHERE o.show_id = p_show_id
                   AND o.order_type = 'entry'
                   AND o.status IN ('succeeded', 'refunded')
                   AND e.show_id IS DISTINCT FROM p_show_id) THEN
    RAISE EXCEPTION 'This show''s entry forms or card orders are linked to another show''s entries.'
      USING ERRCODE = '23514',
            HINT = 'Fix the links before reading the money; nothing was reported.';
  END IF;

  WITH settled AS (
    -- The show's settled entry orders. An old order with no show_id is the show's when every
    -- entry it lists is this show's (as My Payments recovers it).
    SELECT o.*
      FROM public.stripe_orders o
     WHERE o.status IN ('succeeded', 'refunded')
       AND o.order_type = 'entry'
       AND (o.show_id = p_show_id
            OR (o.show_id IS NULL
                AND cardinality(o.entry_ids) > 0
                AND NOT EXISTS (SELECT 1 FROM unnest(o.entry_ids) AS x(id)
                                 WHERE NOT EXISTS (SELECT 1 FROM public.entries e
                                                    WHERE e.id = x.id
                                                      AND e.show_id = p_show_id))))
  ),
  sp AS (
    SELECT p.* FROM public.show_payments p WHERE p.show_id = p_show_id
  ),
  formless AS (
    SELECT e.id,
           EXISTS (SELECT 1 FROM settled o WHERE o.entry_ids @> ARRAY[e.id]) AS on_card
      FROM public.entries e
     WHERE e.show_id = p_show_id
       AND e.registration_id IS NULL
       AND (e.deleted_at IS NULL
            OR EXISTS (SELECT 1 FROM sp WHERE sp.entry_id = e.id)
            OR EXISTS (SELECT 1 FROM settled o WHERE o.entry_ids @> ARRAY[e.id]))
  ),
  units AS (
    SELECT en.id AS u_form, NULL::uuid AS u_entry
      FROM public.enrollments en
     WHERE en.show_id = p_show_id
    UNION ALL
    SELECT NULL::uuid, f.id FROM formless f WHERE f.on_card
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
           COALESCE(sum(round(ue.entry_fee * 100)) FILTER (
             WHERE EXISTS (SELECT 1 FROM settled o WHERE o.entry_ids @> ARRAY[ue.id])),
             0)::bigint AS card_collected,
           COALESCE(sum(round(ue.refund_amount * 100)) FILTER (
             WHERE ue.refund_amount IS NOT NULL
               AND EXISTS (SELECT 1 FROM settled o WHERE o.entry_ids @> ARRAY[ue.id])),
             0)::bigint AS card_refunded,
           -- The fees the database counts card-paid (whole entries, unrefunded): what is no
           -- longer owed. The money actually held is card_held_cents.
           COALESCE(sum(round(ue.entry_fee * 100)) FILTER (
             WHERE private.entry_is_card_paid(ue.id, ue.refund_amount)), 0)::bigint AS card_covered,
           -- A card entry with no form owes its own fee by the form rule
           -- (private.enrollment_owed_cents).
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
    -- The show's ledger rows, each on its form: a row parented to the form, or to one of the
    -- form's entries (a late entry's payment before it had a form).
    SELECT COALESCE(sp.enrollment_id, e.registration_id) AS u_form,
           COALESCE(sum(round(sp.amount * 100)) FILTER (WHERE sp.method = 'cash'), 0)::bigint AS cash,
           COALESCE(sum(round(sp.amount * 100)) FILTER (WHERE sp.method = 'check'), 0)::bigint AS chk,
           COALESCE(sum(round(sp.amount * 100)), 0)::bigint AS net
      FROM sp
      LEFT JOIN public.entries e ON sp.enrollment_id IS NULL AND e.id = sp.entry_id
     WHERE COALESCE(sp.enrollment_id, e.registration_id) IS NOT NULL
     GROUP BY 1
  ),
  order_parts AS (
    -- Each settled order with a refund: what Stripe refunded, split into the entry-fee part
    -- no entry stamp accounts for, and the part beyond the entry fees (the service fee).
    SELECT o.id,
           o.enrollment_id,
           o.status,
           o.amount_cents,
           o.make_whole_refunded_cents,
           o.refunded_cents AS order_refunded,
           COALESCE(o.entry_subtotal_cents,
                    sum(round(e.entry_fee * 100)) FILTER (WHERE e.id IS NOT NULL), 0)::bigint AS subtotal,
           COALESCE(sum(round(e.refund_amount * 100)) FILTER (
             WHERE e.refund_amount IS NOT NULL), 0)::bigint AS stamped,
           count(DISTINCT COALESCE(e.registration_id, e.id)) AS unit_count,
           (array_agg(e.registration_id ORDER BY e.created_at, e.id))[1] AS first_form,
           (array_agg(e.id ORDER BY e.created_at, e.id))[1] AS first_entry
      FROM settled o
      LEFT JOIN public.entries e ON e.id = ANY (o.entry_ids)
     GROUP BY o.id, o.enrollment_id, o.status, o.amount_cents, o.make_whole_refunded_cents,
              o.refunded_cents, o.entry_subtotal_cents
  ),
  order_refunds AS (
    -- What Stripe refunded after the sale, as orderRefundReconciliation.ts resolves it: the
    -- larger of the order's figure and the entries' stamps; for an old order marked
    -- 'refunded' that records neither, the whole charge less any make-whole refund.
    SELECT op.*,
           CASE WHEN GREATEST(op.order_refunded, op.stamped) > 0
                  THEN GREATEST(op.order_refunded, op.stamped)
                WHEN op.status = 'refunded'
                  THEN GREATEST(op.amount_cents - op.make_whole_refunded_cents, 0)
                ELSE 0 END::bigint AS refunded_cents
      FROM order_parts op
  ),
  order_split AS (
    SELECT op.*,
           LEAST(GREATEST(op.refunded_cents - op.stamped, 0),
                 GREATEST(op.subtotal - op.stamped, 0)) AS entry_unmatched,
           GREATEST(op.refunded_cents - GREATEST(op.subtotal, op.stamped), 0) AS fee_refunded
      FROM order_refunds op
     WHERE op.refunded_cents > 0
  ),
  orders AS (
    -- An entry-fee remainder goes to the form the order names, or, naming none, to the one
    -- form (or formless card entry) all its entries share. Otherwise it is nobody's.
    SELECT CASE WHEN os.enrollment_id IS NOT NULL THEN os.enrollment_id
                WHEN os.unit_count = 1 THEN os.first_form END AS o_form,
           CASE WHEN os.enrollment_id IS NULL AND os.unit_count = 1 AND os.first_form IS NULL
                THEN os.first_entry END AS o_entry,
           (os.enrollment_id IS NULL AND os.unit_count <> 1) AS o_lost,
           sum(os.entry_unmatched)::bigint AS unmatched
      FROM order_split os
     WHERE os.entry_unmatched > 0
     GROUP BY 1, 2, 3
  ),
  result AS (
    SELECT p.last_name AS r_last,
           p.first_name AS r_first,
           en.confirmation_number AS r_conf,
           u.u_entry AS r_entry,
           jsonb_build_object(
             'form_id', u.u_form,
             'entry_id', u.u_entry,
             'confirmation_number', en.confirmation_number,
             'payer_id', p.id,
             'payer_name', NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
             'payment_status', COALESCE(en.payment_status, fe.payment_status),
             'payment_method', COALESCE(en.payment_method, fe.payment_method),
             'entry_ids', to_jsonb(COALESCE(em.ids, '{}')),
             'owed_cents', v.owed,
             'desk_paid_cents', round(COALESCE(en.paid_amount, 0) * 100)::bigint,
             'desk_refunded_cents', round(COALESCE(en.refund_amount, 0) * 100)::bigint,
             'desk_cash_cents', COALESCE(l.cash, 0),
             'desk_check_cents', COALESCE(l.chk, 0),
             'desk_no_method_cents', v.desk_net - COALESCE(l.net, 0),
             'card_collected_cents', COALESCE(em.card_collected, 0),
             'card_refunded_cents', COALESCE(em.card_refunded, 0),
             'card_order_refunded_cents', COALESCE(em.card_refunded, 0) + COALESCE(o.unmatched, 0),
             'card_held_cents', COALESCE(em.card_collected, 0) - COALESCE(em.card_refunded, 0)
                                - COALESCE(o.unmatched, 0),
             'marked_paid_online', COALESCE(en.payment_status = 'paid_online', false),
             'outstanding_cents',
               CASE WHEN en.payment_status = 'paid_online' THEN 0
                    ELSE GREATEST(v.owed - v.desk_net - COALESCE(em.card_covered, 0), 0) END
           ) AS r_json
      FROM units u
      LEFT JOIN public.enrollments en ON en.id = u.u_form
      LEFT JOIN public.entries fe ON fe.id = u.u_entry
      LEFT JOIN public.people p ON p.id = en.handler_id
      LEFT JOIN entry_money em
        ON em.u_form IS NOT DISTINCT FROM u.u_form AND em.u_entry IS NOT DISTINCT FROM u.u_entry
      LEFT JOIN ledger l ON l.u_form = u.u_form
      LEFT JOIN orders o
        ON NOT o.o_lost
       AND o.o_form IS NOT DISTINCT FROM u.u_form AND o.o_entry IS NOT DISTINCT FROM u.u_entry
      CROSS JOIN LATERAL (
        SELECT CASE WHEN u.u_form IS NOT NULL THEN COALESCE(en.total_amount, 0)::bigint
                    ELSE COALESCE(em.own_owed, 0) END AS owed,
               round((COALESCE(en.paid_amount, 0) - COALESCE(en.refund_amount, 0)) * 100)::bigint
                 AS desk_net
      ) v
  )
  SELECT jsonb_build_object(
           'forms', COALESCE((SELECT jsonb_agg(r.r_json ORDER BY r.r_last NULLS LAST,
                                                r.r_first NULLS LAST, r.r_conf, r.r_entry)
                                FROM result r), '[]'::jsonb),
           'unmatched_refund_cents',
             COALESCE((SELECT sum(o.unmatched) FROM orders o WHERE o.o_lost), 0)::bigint,
           'service_fee_refunded_cents',
             COALESCE((SELECT sum(os.fee_refunded) FROM order_split os), 0)::bigint,
           'formless_desk_entry_ids',
             COALESCE((SELECT jsonb_agg(f.id ORDER BY f.id) FROM formless f WHERE NOT f.on_card),
                      '[]'::jsonb))
    INTO v_result;

  RETURN v_result;
END;
$$;

COMMENT ON FUNCTION public.financial_report_forms(uuid) IS
  'MYK9-2710: the Financial Report''s money as one jsonb payload: forms (one object per entry form of the show, and per card entry with no form yet: desk money by method, card money collected and refunded, owed and outstanding floored per form, payer), unmatched_refund_cents, service_fee_refunded_cents, and formless_desk_entry_ids (old entries with no form, whose money is not included). Read only. Site admins and the show''s office managers only (42501 otherwise).';

REVOKE ALL ON FUNCTION public.financial_report_forms(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.financial_report_forms(uuid) TO authenticated, service_role;
