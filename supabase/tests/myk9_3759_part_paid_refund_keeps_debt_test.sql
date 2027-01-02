-- MYK9-3759: money returned on a part-paid entry form never removes what is still owed.
-- Behavioural contract for 20261229234700_myk9_3759_part_paid_refund_keeps_debt.sql.
--
-- Owner decision (2026-12-29): a part-paid form owes its fees less the money held.
-- Every form below has $30 classes; every desk action goes through the public RPC as the
-- club's secretary. Asserts, per form:
--   A. $90, $60 paid, $10 returned by check: $40 due, all three classes unpaid, one -10 ledger
--      row; the Financial Report says $40 outstanding; the write's answer carries the pending
--      classes; "Paid in Full" then charges $40;
--   B. $90, $60 paid, all $60 returned: $90 due, classes unpaid;
--   C. "Other" ($10 returned with no desk method): $40 due and no refund ledger row;
--   D. $60 paid in full, a $30 class added, $10 returned: $40 due, no class refunded;
--   E. a FULLY PAID form is unchanged (MYK9-1961): every class refunded, nothing due;
--   F. "Paid in Full: Online" after a $30 part payment, no unpaid class: not part-paid, so a
--      refund still turns its classes refunded;
--   G. the same form with an unpaid class added: the refund leaves every class and the
--      paid_online status as they were, and the added class is still owed;
--   H. a pending $0 class (a move-up's new class) does not make form F's case part-paid;
--   I. a class already refunded on its own stays refunded through a part-paid refund;
--   J. "Payment Due" after a part-paid refund owes the whole form with the ledger at zero;
--   K. a caller without the record-payment right is refused and nothing moves;
--   L. no client role executes the core.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.

BEGIN;

INSERT INTO public.roles (id, name, description, is_system)
VALUES ('00000000-0000-0000-0000-000003759801', 'secretary', 'MYK9-3759 fixture', true)
ON CONFLICT (name) DO NOTHING;
INSERT INTO public.clubs (id, name) VALUES ('00000000-0000-0000-0000-000003759001', 'MYK9-3759 Club');
-- MYK9-3918: these clubs are approved, so their staff may enter any dog.
UPDATE public.clubs SET authorized_at = now() WHERE authorized_at IS NULL;
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id)
VALUES ('00000000-0000-0000-0000-000003759011', 'MYK9-3759 Show', 'AKC', current_date,
        current_date + 1, '00000000-0000-0000-0000-000003759001');
INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES ('00000000-0000-0000-0000-000003759021', '00000000-0000-0000-0000-000003759011',
        'MYK9-3759 Trial', current_date, 'AKC', 'Scent Work', 'America/Chicago');

INSERT INTO public.people (id, first_name, last_name, auth_user_id)
VALUES ('00000000-0000-0000-0000-000003759051', 'Club', 'Secretary',
        '00000000-0000-0000-0000-000003759151');
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000003759051', id, '00000000-0000-0000-0000-000003759001',
       true, '00000000-0000-0000-0000-000003759151'
  FROM public.roles WHERE name = 'secretary';

-- Form X is ...3759f0X, its payer ...3759b0X, its classes ...3759e<X><n>.
CREATE TEMP TABLE t3759_forms (f text, n int) ON COMMIT DROP;
INSERT INTO t3759_forms VALUES ('a', 3), ('b', 3), ('c', 3), ('d', 2), ('e', 2), ('f', 2),
                               ('1', 2), ('2', 2), ('3', 3), ('4', 3), ('5', 3);
INSERT INTO public.people (id, first_name, last_name)
SELECT ('00000000-0000-0000-0000-000003759b0' || f)::uuid, 'Payer', f FROM t3759_forms;
INSERT INTO public.enrollments (id, show_id, handler_id, payment_status, payment_method)
SELECT ('00000000-0000-0000-0000-000003759f0' || f)::uuid,
       '00000000-0000-0000-0000-000003759011',
       ('00000000-0000-0000-0000-000003759b0' || f)::uuid, 'pending', 'check'
  FROM t3759_forms;

CREATE OR REPLACE FUNCTION pg_temp.add3759(p_f text, p_n int, p_fee numeric DEFAULT 30)
RETURNS void
LANGUAGE sql AS $$
  INSERT INTO public.entries (id, show_id, trial_id, registration_id, entry_status,
                              payment_status, payment_method, entry_fee)
  VALUES (('00000000-0000-0000-0000-000003759e' || p_f || p_n)::uuid,
          '00000000-0000-0000-0000-000003759011', '00000000-0000-0000-0000-000003759021',
          ('00000000-0000-0000-0000-000003759f0' || p_f)::uuid, 'submitted', 'pending',
          'check', p_fee) $$;
SELECT pg_temp.add3759(f, i) FROM t3759_forms, generate_series(1, n) AS i;

CREATE TEMP TABLE t3759 (label text, got text, want text) ON COMMIT DROP;
GRANT ALL ON t3759 TO authenticated;

-- One form: its due (the shared rule), its money, its classes, its ledger refunds.
CREATE OR REPLACE FUNCTION pg_temp.form3759(p_f text) RETURNS text
LANGUAGE sql SECURITY DEFINER AS $$
  SELECT format('due=%s held=%s status=%s ', private.enrollment_due_cents(en.id),
                (COALESCE(en.paid_amount, 0) - COALESCE(en.refund_amount, 0))::numeric(10, 2),
                en.payment_status)
         || (SELECT string_agg(e.payment_status, ',' ORDER BY e.id)
               FROM public.entries e WHERE e.registration_id = en.id)
         || ' refunds=' || COALESCE((SELECT string_agg(sp.amount::numeric(10, 2)::text, ',')
                                       FROM public.show_payments sp
                                      WHERE sp.enrollment_id = en.id AND sp.kind = 'refund'), 'none')
    FROM public.enrollments en
   WHERE en.id = ('00000000-0000-0000-0000-000003759f0' || p_f)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.form3759(text) TO authenticated;

CREATE OR REPLACE FUNCTION pg_temp.act3759(p_f text, p_kind text, p_amount numeric DEFAULT NULL,
                                           p_method text DEFAULT 'check') RETURNS jsonb
LANGUAGE sql AS $$
  SELECT public.record_enrollment_payment(('00000000-0000-0000-0000-000003759f0' || p_f)::uuid,
                                          p_kind, p_amount, p_method, NULL, NULL, NULL) $$;
GRANT EXECUTE ON FUNCTION pg_temp.act3759(text, text, numeric, text) TO authenticated;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003759151', true);

-- A.
SELECT pg_temp.act3759('a', 'payment', 60);
INSERT INTO t3759 SELECT 'A1 $60 of $90 paid', pg_temp.form3759('a'),
  'due=3000 held=60.00 status=pending pending,pending,pending refunds=none';
INSERT INTO t3759 SELECT 'A2 the answer carries the unpaid classes',
  (SELECT r->>'payment_status' || '/' || (r->>'total_amount') || '/'
          || (SELECT string_agg(x->>'payment_status', ',') FROM jsonb_array_elements(r->'entries') x)
     FROM (SELECT pg_temp.act3759('a', 'refund', 10) AS r) q),
  'pending/9000/pending,pending,pending';
INSERT INTO t3759 SELECT 'A3 $10 returned leaves $40 due', pg_temp.form3759('a'),
  'due=4000 held=50.00 status=pending pending,pending,pending refunds=-10.00';
INSERT INTO t3759 SELECT 'A4 the Financial Report says $40 outstanding',
  (SELECT format('outstanding=%s refunded=%s', f->>'outstanding_cents', f->>'desk_refunded_cents')
     FROM jsonb_array_elements(
            public.financial_report_forms('00000000-0000-0000-0000-000003759011')->'forms') f
    WHERE f->>'form_id' = '00000000-0000-0000-0000-000003759f0a'),
  'outstanding=4000 refunded=1000';
SELECT pg_temp.act3759('a', 'payment');
INSERT INTO t3759 SELECT 'A5 Paid in Full then charges the $40', pg_temp.form3759('a'),
  'due=0 held=90.00 status=paid_by_check paid,paid,paid refunds=-10.00';

-- B.
SELECT pg_temp.act3759('b', 'payment', 60);
SELECT pg_temp.act3759('b', 'refund', 60);
INSERT INTO t3759 SELECT 'B all $60 returned leaves $90 due', pg_temp.form3759('b'),
  'due=9000 held=0.00 status=pending pending,pending,pending refunds=-60.00';

-- C.
SELECT pg_temp.act3759('c', 'payment', 60);
SELECT pg_temp.act3759('c', 'refund', 10, NULL);
INSERT INTO t3759 SELECT 'C returned some other way', pg_temp.form3759('c'),
  'due=4000 held=50.00 status=pending pending,pending,pending refunds=none';

-- D.
SELECT pg_temp.act3759('d', 'payment');
RESET ROLE;
SELECT pg_temp.add3759('d', 3);
INSERT INTO t3759 SELECT 'D1 a class added to a paid form', pg_temp.form3759('d'),
  'due=3000 held=60.00 status=pending paid,paid,pending refunds=none';
SET LOCAL ROLE authenticated;
SELECT pg_temp.act3759('d', 'refund', 10);
INSERT INTO t3759 SELECT 'D2 $10 returned keeps the added class owed', pg_temp.form3759('d'),
  'due=4000 held=50.00 status=pending pending,pending,pending refunds=-10.00';

-- E.
SELECT pg_temp.act3759('e', 'payment');
SELECT pg_temp.act3759('e', 'refund', 10);
INSERT INTO t3759 SELECT 'E a fully paid form is unchanged', pg_temp.form3759('e'),
  'due=-5000 held=50.00 status=partial_refund refunded,refunded refunds=-10.00';

-- F, G.
SELECT pg_temp.act3759(f, 'payment', 30) FROM (VALUES ('f'), ('1')) AS x(f);
SELECT public.mark_enrollment_paid_online(('00000000-0000-0000-0000-000003759f0' || f)::uuid)
  FROM (VALUES ('f'), ('1')) AS x(f);
SELECT pg_temp.act3759('f', 'refund', 10);
INSERT INTO t3759 SELECT 'F paid online with no unpaid class is not part-paid', pg_temp.form3759('f'),
  'due=-2000 held=20.00 status=partial_refund refunded,refunded refunds=-10.00';
RESET ROLE;
SELECT pg_temp.add3759('1', 3);
INSERT INTO t3759 SELECT 'G1 a class added to a paid-online form', pg_temp.form3759('1'),
  'due=6000 held=30.00 status=paid_online paid,paid,pending refunds=none';
SET LOCAL ROLE authenticated;
SELECT pg_temp.act3759('1', 'refund', 10);
INSERT INTO t3759 SELECT 'G2 the refund changes no class on it', pg_temp.form3759('1'),
  'due=7000 held=20.00 status=paid_online paid,paid,pending refunds=-10.00';

-- H. A move-up's new class is pending at $0; the form was paid online after a part payment.
SELECT pg_temp.act3759('2', 'payment', 30);
SELECT public.mark_enrollment_paid_online('00000000-0000-0000-0000-000003759f02');
RESET ROLE;
SELECT pg_temp.add3759('2', 3, 0);
INSERT INTO t3759 SELECT 'H1 a $0 class is pending on a paid-online form', pg_temp.form3759('2'),
  'due=3000 held=30.00 status=paid_online paid,paid,pending refunds=none';
SET LOCAL ROLE authenticated;
SELECT pg_temp.act3759('2', 'refund', 10);
INSERT INTO t3759 SELECT 'H2 a $0 class does not make it part-paid', pg_temp.form3759('2'),
  'due=-2000 held=20.00 status=partial_refund refunded,refunded,refunded refunds=-10.00';

-- I. Class 1 refunded on its own (Stripe stamp, as stripe-refund-entry writes it).
RESET ROLE;
SET LOCAL ROLE service_role;
UPDATE public.entries SET refund_amount = 30, refunded_at = now(), payment_status = 'refunded'
 WHERE id = '00000000-0000-0000-0000-000003759e31';
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT pg_temp.act3759('3', 'payment', 30);
SELECT pg_temp.act3759('3', 'refund', 10);
INSERT INTO t3759 SELECT 'I a class refunded on its own stays refunded', pg_temp.form3759('3'),
  'due=4000 held=20.00 status=pending refunded,pending,pending refunds=-10.00';

-- J.
SELECT pg_temp.act3759('4', 'payment', 60);
SELECT pg_temp.act3759('4', 'refund', 10);
SELECT pg_temp.act3759('4', 'reversal', NULL, NULL);
INSERT INTO t3759 SELECT 'J Payment Due owes the whole form, ledger at zero',
  pg_temp.form3759('4') || ' ledger=' || (SELECT sum(amount)::numeric(10, 2) FROM public.show_payments
     WHERE enrollment_id = '00000000-0000-0000-0000-000003759f04'),
  'due=9000 held=0.00 status=pending pending,pending,pending refunds=-10.00 ledger=0.00';

-- K.
SELECT pg_temp.act3759('5', 'payment', 60);
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003759199', true);
DO $$
BEGIN
  PERFORM pg_temp.act3759('5', 'refund', 10);
  RAISE EXCEPTION 'FAIL K: a caller without the record-payment right recorded a refund';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'PASS K refused';
END;
$$;
RESET ROLE;
INSERT INTO t3759 SELECT 'K nothing moved', pg_temp.form3759('5'),
  'due=3000 held=60.00 status=pending pending,pending,pending refunds=none';

-- L.
INSERT INTO t3759 SELECT 'L no client role executes the core',
  (SELECT string_agg(has_function_privilege(r,
     'private.record_enrollment_payment_core(uuid, text, numeric, text, date, text, text, uuid, uuid)',
     'EXECUTE')::text, ',') FROM unnest(ARRAY['anon', 'authenticated']) AS r),
  'false,false';

DO $$
DECLARE r record; v_fail int := 0;
BEGIN
  FOR r IN SELECT * FROM t3759 ORDER BY label LOOP
    IF r.got IS DISTINCT FROM r.want THEN
      RAISE WARNING 'FAIL %: got %, want %', r.label, r.got, r.want;
      v_fail := v_fail + 1;
    ELSE
      RAISE NOTICE 'PASS %', r.label;
    END IF;
  END LOOP;
  IF v_fail > 0 THEN
    RAISE EXCEPTION 'FAIL MYK9-3759: % case(s) wrong', v_fail;
  END IF;
END;
$$;

ROLLBACK;
