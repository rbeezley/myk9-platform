-- MYK9-2710: public.financial_report_forms(show_id), the Financial Report's one money read.
-- Plan: docs/plan-financial-report-ledger.md. Owner decisions 1-8 (2026-12-05): money is
-- printed per form, from one read-only server function that either succeeds or fails.
-- Narrowed three times by the owner after Codex convergence (PR #4851 round 2, PR #4855
-- rounds 2 and 4): one all-or-nothing payload; no trial or per-method split; entries with
-- no form are listed, never accounted for; and any link the read cannot trust fails it.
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
--   forms: one object per entry form of the show. Each carries:
--     * form_id, confirmation_number, payer_id, payer_name, payment_status,
--       payment_method (each but form_id may be null), and entry_ids (always a list,
--       possibly empty). No trial is given: a form's money is the form's;
--     * desk money: the form's show_payments amounts summed with their signs (payments +,
--       refunds -, reversals either way), cash and check apart. Rows parented to one of the
--       form's entries count too (a late entry's payment before it had a form).
--       desk_paid_cents and desk_refunded_cents are the form's paid_amount and
--       refund_amount. desk_no_method_cents is the form's desk net less that ledger net,
--       signed: money the form records that no ledger row gives a method for (paid before
--       the ledger, secretary_paid / group_payment, or a refund recorded with no method).
--       Which of those it was is not guessed;
--     * card money: card_collected_cents is the fee of every entry of the form, deleted or
--       not, that a settled Stripe entry order lists (order_type 'entry'; 'succeeded', or
--       'refunded' once Stripe refunded it all); card_refunded_cents is the entries' Stripe
--       refund stamps; card_order_refunded_cents is those stamps plus the part of an
--       order's entry-fee refund no stamp accounts for (a refund made in the Stripe
--       dashboard, or an old order marked 'refunded' that records no amount: its whole
--       charge less any make-whole refund, as orderRefundReconciliation.ts reads it), when
--       the order names this form or all its entries are this form's; card_held_cents is
--       collected less all of that refunded;
--     * marked_paid_online: "Paid in Full: Online" records no amount, and none is
--       invented. The secretary marked the form settled, so it is never outstanding;
--     * owed_cents (the form's total_amount, the database's rule) and outstanding_cents:
--       owed less money received (desk net + the fees the database counts card-paid,
--       private.entry_is_card_paid), floored at zero for this form alone so one form's
--       surplus never cancels another's debt.
--
--   unmatched_refund_cents: entry-fee refunds made in the Stripe dashboard on an order
--   covering more than one form, naming none, that no entry stamp accounts for. Whose they
--   are is not known, so they are returned apart, never given to a form.
--
--   service_fee_refunded_cents: what Stripe refunded on an order beyond its entry fees
--   (entry_subtotal_cents): the platform fee. Entry money never includes the fee, so its
--   refund is returned apart and is not subtracted from any form.
--
--   formless_entry_ids: entries of the show with no form that are live, carry ledger rows,
--   or are listed by a settled card order (old desk late entries, and card entries whose
--   form has not been made). Their money is NOT included anywhere in this payload, desk or
--   card: the report names them and says so, rather than account for them. A card order
--   listing only such entries is left out whole.
--
-- REFUSED (23514, nothing reported) when a link cannot be trusted, from either side:
--   * a form of this show holding another show's entry, or an entry of this show on
--     another show's form;
--   * a settled entry order touching this show (by show_id, by an entry it lists, or by
--     the form it names) that belongs to another show, has no entry list (NULL), lists
--     another show's entry or an entry that does not exist, names another show's form or
--     a form other than the one its entries are on, lists an entry with no recorded fee,
--     or mixes entries with and without a form;
--   * an entry listed by two such orders.
-- An order whose entry list is empty is a recorded outcome, not a broken link: the webhook
-- writes one when a cart overflows completely or a payment link has no entry left, and
-- refunds it whole (make-whole). It holds no entry money, so the read passes over it.
-- An old order with no show_id is this show's when every entry it lists is this show's.
-- No order's amounts are compared with its entries' fees: that is an inference with
-- legitimate residues (chargeVerification.ts), so only recorded facts are checked.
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
  v_entry_ids uuid[];
  v_result jsonb;
BEGIN
  IF p_show_id IS NULL THEN
    RAISE EXCEPTION 'a show is required' USING ERRCODE = '22023';
  END IF;
  IF NOT ((SELECT public.is_site_admin()) OR (SELECT public.is_show_office_manager(p_show_id))) THEN
    RAISE EXCEPTION 'You can''t see this show''s money.' USING ERRCODE = '42501';
  END IF;

  -- Form links, both sides.
  IF EXISTS (SELECT 1
               FROM public.enrollments en
               JOIN public.entries e ON e.registration_id = en.id
              WHERE (en.show_id = p_show_id OR e.show_id = p_show_id)
                AND en.show_id IS DISTINCT FROM e.show_id) THEN
    RAISE EXCEPTION 'This show''s entry forms are linked to another show''s entries.'
      USING ERRCODE = '23514', HINT = 'Fix the links before reading the money; nothing was reported.';
  END IF;

  SELECT COALESCE(array_agg(e.id), '{}') INTO v_entry_ids
    FROM public.entries e WHERE e.show_id = p_show_id;

  -- Card order links, from every side that can reach this show.
  IF EXISTS (
    WITH touching AS (
      SELECT o.*
        FROM public.stripe_orders o
       WHERE o.order_type = 'entry'
         AND o.status IN ('succeeded', 'refunded')
         AND (o.show_id = p_show_id
              OR o.entry_ids && v_entry_ids
              OR o.enrollment_id IN (SELECT en.id FROM public.enrollments en
                                      WHERE en.show_id = p_show_id))
    )
    SELECT 1
      FROM touching o
     WHERE (o.show_id IS NOT NULL AND o.show_id <> p_show_id)
        OR o.entry_ids IS NULL
        OR (o.enrollment_id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM public.enrollments en
                             WHERE en.id = o.enrollment_id AND en.show_id = p_show_id))
        OR (o.enrollment_id IS NOT NULL
            AND EXISTS (SELECT 1 FROM public.entries e
                         WHERE e.id = ANY (o.entry_ids)
                           AND e.registration_id IS NOT NULL
                           AND e.registration_id <> o.enrollment_id))
        OR EXISTS (SELECT 1 FROM unnest(o.entry_ids) AS x(id)
                     LEFT JOIN public.entries e ON e.id = x.id
                    WHERE e.id IS NULL
                       OR e.show_id IS DISTINCT FROM p_show_id
                       OR e.entry_fee IS NULL)
        OR (EXISTS (SELECT 1 FROM public.entries e
                     WHERE e.id = ANY (o.entry_ids) AND e.registration_id IS NULL)
            AND EXISTS (SELECT 1 FROM public.entries e
                         WHERE e.id = ANY (o.entry_ids) AND e.registration_id IS NOT NULL))
    UNION ALL
    SELECT 1
      FROM touching o, unnest(o.entry_ids) AS x(id)
     GROUP BY x.id
    HAVING count(DISTINCT o.id) > 1
  ) THEN
    RAISE EXCEPTION 'This show''s card orders do not line up with its entries.'
      USING ERRCODE = '23514', HINT = 'Fix the orders before reading the money; nothing was reported.';
  END IF;

  WITH settled AS (
    -- The show's settled entry orders (every link checked above). An old order with no
    -- show_id is the show's when the entries it lists are.
    SELECT o.*
      FROM public.stripe_orders o
     WHERE o.order_type = 'entry'
       AND o.status IN ('succeeded', 'refunded')
       AND (o.show_id = p_show_id OR (o.show_id IS NULL AND o.entry_ids && v_entry_ids))
  ),
  sp AS (
    SELECT p.* FROM public.show_payments p WHERE p.show_id = p_show_id
  ),
  formless AS (
    SELECT e.id
      FROM public.entries e
     WHERE e.show_id = p_show_id
       AND e.registration_id IS NULL
       AND (e.deleted_at IS NULL
            OR EXISTS (SELECT 1 FROM sp WHERE sp.entry_id = e.id)
            OR EXISTS (SELECT 1 FROM settled o WHERE o.entry_ids @> ARRAY[e.id]))
  ),
  entry_money AS (
    SELECT e.registration_id AS u_form,
           array_agg(e.id ORDER BY e.created_at, e.id) AS ids,
           COALESCE(sum(round(e.entry_fee * 100)) FILTER (
             WHERE EXISTS (SELECT 1 FROM settled o WHERE o.entry_ids @> ARRAY[e.id])),
             0)::bigint AS card_collected,
           COALESCE(sum(round(e.refund_amount * 100)) FILTER (
             WHERE e.refund_amount IS NOT NULL
               AND EXISTS (SELECT 1 FROM settled o WHERE o.entry_ids @> ARRAY[e.id])),
             0)::bigint AS card_refunded,
           -- The fees the database counts card-paid (whole entries, unrefunded): what is no
           -- longer owed. The money actually held is card_held_cents.
           COALESCE(sum(round(e.entry_fee * 100)) FILTER (
             WHERE private.entry_is_card_paid(e.id, e.refund_amount)), 0)::bigint AS card_covered
      FROM public.entries e
      JOIN public.enrollments en ON en.id = e.registration_id AND en.show_id = p_show_id
     GROUP BY e.registration_id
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
    -- Each settled order listing form entries: what Stripe refunded, split into the
    -- entry-fee part no entry stamp accounts for, and the part beyond the entry fees (the
    -- service fee). An order listing only entries with no form is left out whole.
    SELECT o.id,
           o.enrollment_id,
           o.status,
           o.amount_cents,
           o.make_whole_refunded_cents,
           o.refunded_cents AS order_refunded,
           COALESCE(o.entry_subtotal_cents, sum(round(e.entry_fee * 100)), 0)::bigint AS subtotal,
           COALESCE(sum(round(e.refund_amount * 100)) FILTER (
             WHERE e.refund_amount IS NOT NULL), 0)::bigint AS stamped,
           count(DISTINCT e.registration_id) AS form_count,
           min(e.registration_id::text)::uuid AS only_form
      FROM settled o
      JOIN public.entries e ON e.id = ANY (o.entry_ids)
     WHERE e.registration_id IS NOT NULL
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
    -- form all its entries share. Otherwise it is nobody's.
    SELECT COALESCE(os.enrollment_id,
                    CASE WHEN os.form_count = 1 THEN os.only_form END) AS o_form,
           sum(os.entry_unmatched)::bigint AS unmatched
      FROM order_split os
     WHERE os.entry_unmatched > 0
     GROUP BY 1
  ),
  result AS (
    SELECT p.last_name AS r_last,
           p.first_name AS r_first,
           en.confirmation_number AS r_conf,
           en.id AS r_form,
           jsonb_build_object(
             'form_id', en.id,
             'confirmation_number', en.confirmation_number,
             'payer_id', p.id,
             'payer_name', NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
             'payment_status', en.payment_status,
             'payment_method', en.payment_method,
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
      FROM public.enrollments en
      LEFT JOIN public.people p ON p.id = en.handler_id
      LEFT JOIN entry_money em ON em.u_form = en.id
      LEFT JOIN ledger l ON l.u_form = en.id
      LEFT JOIN orders o ON o.o_form = en.id
      CROSS JOIN LATERAL (
        SELECT COALESCE(en.total_amount, 0)::bigint AS owed,
               round((COALESCE(en.paid_amount, 0) - COALESCE(en.refund_amount, 0)) * 100)::bigint
                 AS desk_net
      ) v
     WHERE en.show_id = p_show_id
  )
  SELECT jsonb_build_object(
           'forms', COALESCE((SELECT jsonb_agg(r.r_json ORDER BY r.r_last NULLS LAST,
                                                r.r_first NULLS LAST, r.r_conf, r.r_form)
                                FROM result r), '[]'::jsonb),
           'unmatched_refund_cents',
             COALESCE((SELECT sum(o.unmatched) FROM orders o WHERE o.o_form IS NULL), 0)::bigint,
           'service_fee_refunded_cents',
             COALESCE((SELECT sum(os.fee_refunded) FROM order_split os), 0)::bigint,
           'formless_entry_ids',
             COALESCE((SELECT jsonb_agg(f.id ORDER BY f.id) FROM formless f), '[]'::jsonb))
    INTO v_result;

  RETURN v_result;
END;
$$;

COMMENT ON FUNCTION public.financial_report_forms(uuid) IS
  'MYK9-2710: the Financial Report''s money as one jsonb payload: forms (one object per entry form of the show: desk money by method with one signed no-method figure, card money collected and refunded, owed and outstanding floored per form, payer), unmatched_refund_cents, service_fee_refunded_cents, and formless_entry_ids (entries with no form, whose money is not included). Fails (23514) on a form or card-order link it cannot trust. Read only. Site admins and the show''s office managers only (42501 otherwise).';

REVOKE ALL ON FUNCTION public.financial_report_forms(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.financial_report_forms(uuid) TO authenticated, service_role;
