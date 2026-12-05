-- MYK9-2736: Pulls records a desk refund, or "No refund", for ONE check or cash class.
-- Behavioural contract for 20261205062700_myk9_2736_desk_refund_one_class.sql.
--
-- Fixture: forms of two $30 check classes, paid in full at the desk; one class removed.
-- Asserts:
--   1. a one-class refund refunds that class only: it is 'refunded', its sibling stays 'paid',
--      the form is partial_refund with refund_amount 30, and the ledger has one -30 check row
--      on the form naming the class;
--   2. a refund that is not exactly the class fee is refused (more, or part of it);
--   3. a second refund of the same class is refused;
--   4. "Payment Due" undoes it (the class reopens, the ledger nets to zero); paying again and
--      refunding the class again leaves it refunded and its sibling paid;
--   5. refused: a class still entered, a card-paid class, an entry with no form, a caller
--      without the record-payment right (42501), a class with "No refund" recorded, a class
--      linked to another show's form (42501, and that form's ledger is untouched), a move-up
--      destination (its money is on the entry it moved from);
--   6. "No refund" on a desk class saves the decision and reason, moves no money, and queues
--      the denial email to the owner and handler; on a refunded or unpaid class it is refused;
--      a card-paid class can still be denied;
--   7. a form-wide refund still turns every desk class refunded and names no class;
--   8. grants: the entry point is executable by authenticated, not anon; the core by neither;
--      the new column is readable by authenticated, not anon.
--
-- Not covered here: two overlapping sessions refunding one class. The entry point locks the
-- form, then the entry, then re-checks the class; a second caller waits and is refused by the
-- same check as case 3.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.

BEGIN;

INSERT INTO public.clubs (id, name) VALUES ('00000000-0000-0000-0000-000000273601', 'MYK9-2736 Club');
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000000273602', 'MYK9-2736 Show', 'AKC', current_date,
        current_date + 1, '00000000-0000-0000-0000-000000273601', 'published');
INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES ('00000000-0000-0000-0000-000000273603', '00000000-0000-0000-0000-000000273602',
        'MYK9-2736 Trial', current_date, 'AKC', 'Scent Work', 'America/Chicago');

INSERT INTO public.people (id, first_name, last_name, email, auth_user_id) VALUES
  ('00000000-0000-0000-0000-000000273611', 'Sue', 'Secretary', 'sue-2736@example.test', NULL),
  ('00000000-0000-0000-0000-000000273612', 'Ada', 'Owner', 'ada-2736@example.test', NULL),
  ('00000000-0000-0000-0000-000000273613', 'Pat', 'Handler', 'pat-2736@example.test', NULL);

-- Sue's sign-in, which a saved decision names (refund_decided_by).
INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
                        is_super_admin, is_sso_user, is_anonymous)
VALUES ('00000000-0000-0000-0000-000000273691', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'sue-2736@example.test', '', now(), now(), now(),
        '{}', '{}', false, false, false);

UPDATE public.people SET auth_user_id = '00000000-0000-0000-0000-000000273691'
 WHERE id = '00000000-0000-0000-0000-000000273611';

-- One form per person per show: each form's payer (...7<form digit>) has no email.
INSERT INTO public.people (id, first_name, last_name)
SELECT ('00000000-0000-0000-0000-00000027367' || d)::uuid, 'Payer', d
  FROM (VALUES ('1'), ('2'), ('3'), ('4'), ('5')) AS x(d);

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000000273611', id, '00000000-0000-0000-0000-000000273601',
       true, '00000000-0000-0000-0000-000000273691'
  FROM public.roles WHERE name = 'secretary';

INSERT INTO public.dogs (id, name, call_name, breed, owner_id)
VALUES ('00000000-0000-0000-0000-000000273621', 'Rosie Dog', 'Rosie', 'Beagle',
        '00000000-0000-0000-0000-000000273612');

ALTER TABLE public.entries DISABLE TRIGGER trg_entries_require_dog_registration;

-- Forms A (...31), B (...32), C (...33), D (...34), E (...35); Pat handles every class.
INSERT INTO public.enrollments (id, show_id, handler_id, payment_status, payment_method)
SELECT ('00000000-0000-0000-0000-0000002736' || f)::uuid, '00000000-0000-0000-0000-000000273602',
       ('00000000-0000-0000-0000-00000027367' || right(f, 1))::uuid, 'pending', 'check'
  FROM (VALUES ('31'), ('32'), ('33'), ('34'), ('35')) AS x(f);

-- a1 a2 on A, b1 b2 on B, c1 c2 on C, d1 d2 on D, e1 on E (never paid), f1 on no form.
INSERT INTO public.entries (id, show_id, trial_id, registration_id, dog_id, handler_id,
                            entry_status, payment_status, payment_method, entry_fee)
SELECT ('00000000-0000-0000-0000-0000002736' || x.e)::uuid,
       '00000000-0000-0000-0000-000000273602', '00000000-0000-0000-0000-000000273603',
       CASE WHEN x.f IS NULL THEN NULL ELSE ('00000000-0000-0000-0000-0000002736' || x.f)::uuid END,
       '00000000-0000-0000-0000-000000273621', '00000000-0000-0000-0000-000000273613',
       'submitted', 'pending', 'check', 30
  FROM (VALUES ('41', '31'), ('42', '31'), ('43', '32'), ('44', '32'), ('45', '33'),
               ('46', '33'), ('47', '34'), ('48', '34'), ('49', '35'), ('50', NULL)) AS x(e, f);

-- Another club's show, and its form F (...36); g1 (...51) is a removed, paid class on this
-- show whose form link points at that other show's form.
INSERT INTO public.clubs (id, name) VALUES ('00000000-0000-0000-0000-000000273604', 'MYK9-2736 Other Club');
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000000273605', 'MYK9-2736 Other Show', 'AKC', current_date,
        current_date + 1, '00000000-0000-0000-0000-000000273604', 'published');
INSERT INTO public.enrollments (id, show_id, handler_id, payment_status, payment_method)
VALUES ('00000000-0000-0000-0000-000000273636', '00000000-0000-0000-0000-000000273605',
        '00000000-0000-0000-0000-000000273671', 'paid', 'check');
INSERT INTO public.entries (id, show_id, trial_id, registration_id, dog_id, handler_id,
                            entry_status, payment_status, payment_method, entry_fee)
VALUES ('00000000-0000-0000-0000-000000273651', '00000000-0000-0000-0000-000000273602',
        '00000000-0000-0000-0000-000000273603', '00000000-0000-0000-0000-000000273636',
        '00000000-0000-0000-0000-000000273621', '00000000-0000-0000-0000-000000273613',
        'withdrawn', 'paid', 'check', 30);

-- e2 (...52) on form E: a withdrawn move-up destination whose run moved from e1.
INSERT INTO public.entries (id, show_id, trial_id, registration_id, dog_id, handler_id,
                            entry_status, payment_status, payment_method, entry_fee,
                            moved_from_entry_id)
VALUES ('00000000-0000-0000-0000-000000273652', '00000000-0000-0000-0000-000000273602',
        '00000000-0000-0000-0000-000000273603', '00000000-0000-0000-0000-000000273635',
        '00000000-0000-0000-0000-000000273621', '00000000-0000-0000-0000-000000273613',
        'withdrawn', 'paid', 'check', 30, '00000000-0000-0000-0000-000000273649');

CREATE TEMP TABLE t2736 (label text, got text, want text) ON COMMIT DROP;
GRANT ALL ON t2736 TO authenticated;

-- A form's money, and its classes as last-two-digits=status.
CREATE OR REPLACE FUNCTION pg_temp.form2736(p_form text) RETURNS text
LANGUAGE sql AS $$
  SELECT format('total=%s paid=%s refund=%s status=%s ', en.total_amount,
                COALESCE(en.paid_amount, 0)::numeric(10, 2),
                COALESCE(en.refund_amount, 0)::numeric(10, 2), en.payment_status)
         || (SELECT string_agg(right(e.id::text, 2) || '=' || e.payment_status, ' ' ORDER BY e.id)
               FROM public.entries e WHERE e.registration_id = en.id)
    FROM public.enrollments en WHERE en.id = ('00000000-0000-0000-0000-0000002736' || p_form)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.form2736(text) TO authenticated;

-- A form's ledger: net, and each refund row as amount/method/class.
CREATE OR REPLACE FUNCTION pg_temp.ledger2736(p_form text) RETURNS text
LANGUAGE sql AS $$
  SELECT 'net=' || COALESCE(sum(sp.amount), 0)::numeric(10, 2) || ' refunds='
         || COALESCE(string_agg(sp.amount::numeric(10, 2) || '/' || sp.method || '/'
                                || COALESCE(right(sp.for_entry_id::text, 2), 'form'), ','
                                ORDER BY sp.created_at, sp.id)
                       FILTER (WHERE sp.kind = 'refund'), 'none')
    FROM public.show_payments sp
   WHERE sp.enrollment_id = ('00000000-0000-0000-0000-0000002736' || p_form)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.ledger2736(text) TO authenticated;

-- Runs one statement; 'ok', or the refusal as sqlstate[:hint].
CREATE OR REPLACE FUNCTION pg_temp.try2736(p_sql text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE v_state text; v_hint text;
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_hint = PG_EXCEPTION_HINT;
  RETURN v_state || CASE WHEN COALESCE(v_hint, '') = '' THEN '' ELSE ':' || v_hint END;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.try2736(text) TO authenticated;

CREATE OR REPLACE FUNCTION pg_temp.refund2736(p_entry text, p_amount numeric DEFAULT 30)
RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.try2736(format(
    'SELECT public.record_entry_desk_refund(%L, %s, %L, NULL, %L)',
    ('00000000-0000-0000-0000-0000002736' || p_entry), p_amount, 'check', 'Check mailed')) $$;
GRANT EXECUTE ON FUNCTION pg_temp.refund2736(text, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION pg_temp.deny2736(p_entry text) RETURNS text
LANGUAGE sql AS $$
  SELECT pg_temp.try2736(format(
    'SELECT public.set_entry_refund_decision(%L, %L, %L)',
    ('00000000-0000-0000-0000-0000002736' || p_entry), 'denied', 'Pulled after the draw')) $$;
GRANT EXECUTE ON FUNCTION pg_temp.deny2736(text) TO authenticated;

-- Pay every form in full at the desk, as the secretary.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000273691', true);
SELECT public.record_enrollment_payment(('00000000-0000-0000-0000-0000002736' || f)::uuid,
                                        'payment', NULL, 'check', NULL, '2736', NULL)
  FROM (VALUES ('31'), ('32'), ('33'), ('34')) AS x(f);
RESET ROLE;

-- The removals, and a succeeded card order on d2 (fixture writes, as the table owner).
UPDATE public.entries SET entry_status = x.s
  FROM (VALUES ('41', 'withdrawn'), ('43', 'scratched'), ('45', 'absent'), ('48', 'withdrawn'),
               ('49', 'withdrawn'), ('50', 'withdrawn')) AS x(e, s)
 WHERE id = ('00000000-0000-0000-0000-0000002736' || x.e)::uuid;
UPDATE public.entries SET payment_status = 'paid'
 WHERE id = '00000000-0000-0000-0000-000000273650';
INSERT INTO public.stripe_customers (id, person_id, stripe_customer_id)
VALUES ('00000000-0000-0000-0000-000000273681', '00000000-0000-0000-0000-000000273613',
        'cus_myk9_2736');
INSERT INTO public.stripe_orders (id, customer_id, stripe_payment_intent_id,
                                  stripe_checkout_session_id, amount_cents, status, order_type,
                                  show_id, entry_ids)
VALUES ('00000000-0000-0000-0000-000000273682', '00000000-0000-0000-0000-000000273681',
        'pi_myk9_2736', 'cs_myk9_2736', 3000, 'succeeded', 'entry',
        '00000000-0000-0000-0000-000000273602',
        ARRAY['00000000-0000-0000-0000-000000273648'::uuid]);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000273691', true);

-- 1. One class refunded.
INSERT INTO t2736 SELECT '1a refund one class', pg_temp.refund2736('41'), 'ok';
INSERT INTO t2736 SELECT '1b only that class is refunded', pg_temp.form2736('31'),
  'total=3000 paid=60.00 refund=30.00 status=partial_refund 41=refunded 42=paid';
INSERT INTO t2736 SELECT '1c one refund row on the form naming the class', pg_temp.ledger2736('31'),
  'net=30.00 refunds=-30.00/check/41';

-- 2. Not the class fee.
INSERT INTO t2736 SELECT '2a more than the class fee is refused', pg_temp.refund2736('45', 31), '22023';
INSERT INTO t2736 SELECT '2b part of the class fee is refused', pg_temp.refund2736('45', 29), '22023';

-- 3. Twice.
INSERT INTO t2736 SELECT '3 a second refund of the class is refused', pg_temp.refund2736('41'),
  '22023:not_refundable';

-- 4. Payment Due undoes it; pay again; refund again.
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-000000273631', 'reversal');
INSERT INTO t2736 SELECT '4a Payment Due reopens the class', pg_temp.form2736('31'),
  'total=6000 paid=0.00 refund=0.00 status=pending 41=pending 42=pending';
INSERT INTO t2736 SELECT '4b the ledger nets to zero', split_part(pg_temp.ledger2736('31'), ' ', 1),
  'net=0.00';
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-000000273631', 'payment', NULL,
                                        'check', NULL, '2736b', NULL);
INSERT INTO t2736 SELECT '4c refund the class again', pg_temp.refund2736('41'), 'ok';
INSERT INTO t2736 SELECT '4d the class is refunded, its sibling paid', pg_temp.form2736('31'),
  'total=3000 paid=60.00 refund=30.00 status=partial_refund 41=refunded 42=paid';

-- 5. Refusals.
INSERT INTO t2736 SELECT '5a a class still entered', pg_temp.refund2736('42'), '22023';
INSERT INTO t2736 SELECT '5b a card-paid class', pg_temp.refund2736('48'), '22023:card_paid';
INSERT INTO t2736 SELECT '5c an entry with no form', pg_temp.refund2736('50'), '22023:no_entry_form';
INSERT INTO t2736 SELECT '5d an unpaid class', pg_temp.refund2736('49'), '22023:not_refundable';
INSERT INTO t2736 SELECT '5h a move-up destination', pg_temp.refund2736('52'), '22023:moved_up';
INSERT INTO t2736 SELECT '5f a class linked to another show''s form', pg_temp.refund2736('51'), '42501';
INSERT INTO t2736 SELECT '5g the other show''s form is untouched',
  (SELECT count(*)::text FROM public.show_payments
    WHERE enrollment_id = '00000000-0000-0000-0000-000000273636'), '0';

-- 6. "No refund" on a desk class.
INSERT INTO t2736 SELECT '6a No refund on a desk class', pg_temp.deny2736('43'), 'ok';
RESET ROLE;
INSERT INTO t2736 SELECT '1d the refund is the form''s, origin enrollment',
  (SELECT refund_origin || '/' || (refund_amount IS NULL) FROM public.entries
    WHERE id = '00000000-0000-0000-0000-000000273641'), 'enrollment/true';
INSERT INTO t2736 SELECT '6b the decision and reason are saved',
  (SELECT refund_decision || '/' || refund_decision_reason FROM public.entries
    WHERE id = '00000000-0000-0000-0000-000000273643'), 'denied/Pulled after the draw';
INSERT INTO t2736 SELECT '6c no money moved', pg_temp.form2736('32') || ' ' || pg_temp.ledger2736('32'),
  'total=6000 paid=60.00 refund=0.00 status=paid_by_check 43=paid 44=paid net=60.00 refunds=none';
INSERT INTO t2736 SELECT '6d the owner and handler are emailed',
  (SELECT string_agg(j.recipient_email, ',' ORDER BY j.recipient_email)
     FROM public.show_lifecycle_email_jobs j
    WHERE j.show_id = '00000000-0000-0000-0000-000000273602' AND j.step_type = 'refund_denied'),
  'ada-2736@example.test,pat-2736@example.test';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000273691', true);
INSERT INTO t2736 SELECT '6e a class with No refund cannot be refunded', pg_temp.refund2736('43'),
  '22023:already_decided';
INSERT INTO t2736 SELECT '6f a refunded class cannot be denied', pg_temp.deny2736('41'), '22023';
INSERT INTO t2736 SELECT '6g an unpaid class cannot be denied', pg_temp.deny2736('49'), '22023';
INSERT INTO t2736 SELECT '6h a card-paid class can still be denied', pg_temp.deny2736('48'), 'ok';

-- 7. A form-wide refund is unchanged.
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-000000273633', 'refund', 60,
                                        'check', NULL, NULL, 'Whole form');
INSERT INTO t2736 SELECT '7 a form refund still refunds every desk class and names none',
  pg_temp.form2736('33') || ' ' || pg_temp.ledger2736('33'),
  'total=0 paid=60.00 refund=60.00 status=refunded 45=refunded 46=refunded '
  || 'net=0.00 refunds=-60.00/check/form';

-- 5e. A caller without the record-payment right (a signed-in person with no role).
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000273699', true);
INSERT INTO t2736 SELECT '5e a caller without the right is refused', pg_temp.refund2736('47'), '42501';
RESET ROLE;

-- 8. Grants on the applied database.
INSERT INTO t2736 SELECT '8a the entry point: authenticated yes, anon no',
  concat_ws(',',
    has_function_privilege('authenticated',
      'public.record_entry_desk_refund(uuid, numeric, text, date, text)', 'EXECUTE'),
    has_function_privilege('anon',
      'public.record_entry_desk_refund(uuid, numeric, text, date, text)', 'EXECUTE')),
  't,f';
INSERT INTO t2736 SELECT '8b the core: no client role',
  concat_ws(',',
    has_function_privilege('authenticated',
      'private.record_enrollment_payment_core(uuid, text, numeric, text, date, text, text, uuid, uuid)',
      'EXECUTE'),
    has_function_privilege('anon',
      'private.record_enrollment_payment_core(uuid, text, numeric, text, date, text, text, uuid, uuid)',
      'EXECUTE')),
  'f,f';
INSERT INTO t2736 SELECT '8c the column: authenticated reads, anon does not',
  concat_ws(',',
    has_column_privilege('authenticated', 'public.show_payments', 'for_entry_id', 'SELECT'),
    has_column_privilege('anon', 'public.show_payments', 'for_entry_id', 'SELECT')),
  't,f';
INSERT INTO t2736 SELECT '8d the old eight-argument core is gone',
  (to_regprocedure('private.record_enrollment_payment_core(uuid, text, numeric, text, date, text, text, uuid)')
   IS NULL)::text, 'true';

DO $$
DECLARE r record; v_fail int := 0;
BEGIN
  FOR r IN SELECT * FROM t2736 ORDER BY label LOOP
    IF r.got IS DISTINCT FROM r.want THEN
      RAISE WARNING 'FAIL %: got %, want %', r.label, r.got, r.want;
      v_fail := v_fail + 1;
    ELSE
      RAISE NOTICE 'PASS %', r.label;
    END IF;
  END LOOP;
  IF v_fail > 0 THEN
    RAISE EXCEPTION 'FAIL MYK9-2736: % case(s) wrong', v_fail;
  END IF;
END;
$$;

ROLLBACK;
