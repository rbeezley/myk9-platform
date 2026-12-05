-- MYK9-2736: Pulls records "No refund" for a removed class paid at the desk (check or cash).
-- Behavioural contract for 20261205062700_myk9_2736_desk_no_refund.sql.
--
-- Fixture: forms of two $30 check classes, paid in full at the desk; classes removed.
-- Asserts:
--   1. "No refund" on a removed desk class saves the decision and reason, moves no money
--      (the form and its ledger are unchanged), and queues the denial email to the owner and
--      the handler;
--   2. a second call is a no-op: the first reason stands and no second email is queued;
--   3. refused (22023): a class still entered, a refunded class, an unpaid class, a class paid
--      by a group payment or marked paid by the secretary (no card, check or cash behind it,
--      even on a form settled by check), and a class with no method whose form is not settled
--      at the desk;
--   3h. a class with no method on a form settled by check may be denied;
--   4. a card-paid class can still be denied (MYK9-2249 unchanged);
--   5. a caller without the right is refused (42501);
--   6. grants: authenticated may execute, anon may not.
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
  FROM (VALUES ('1'), ('2'), ('3'), ('4')) AS x(d);

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000000273611', id, '00000000-0000-0000-0000-000000273601',
       true, '00000000-0000-0000-0000-000000273691'
  FROM public.roles WHERE name = 'secretary';

INSERT INTO public.dogs (id, name, call_name, breed, owner_id)
VALUES ('00000000-0000-0000-0000-000000273621', 'Rosie Dog', 'Rosie', 'Beagle',
        '00000000-0000-0000-0000-000000273612');

ALTER TABLE public.entries DISABLE TRIGGER trg_entries_require_dog_registration;

-- Forms A (...31), B (...32), C (...33, never paid), D (...34); Pat handles every class.
INSERT INTO public.enrollments (id, show_id, handler_id, payment_status, payment_method)
SELECT ('00000000-0000-0000-0000-0000002736' || f)::uuid, '00000000-0000-0000-0000-000000273602',
       ('00000000-0000-0000-0000-00000027367' || right(f, 1))::uuid, 'pending', 'check'
  FROM (VALUES ('31'), ('32'), ('33'), ('34')) AS x(f);

-- a1 a2 on A, b1 b2 on B, c1 on C; d1 (...50) on no form, paid by card and withdrawn
-- (a paid online entry is created only by the payment service, 20260611270000).
INSERT INTO public.entries (id, show_id, trial_id, registration_id, dog_id, handler_id,
                            entry_status, payment_status, payment_method, entry_fee)
SELECT ('00000000-0000-0000-0000-0000002736' || x.e)::uuid,
       '00000000-0000-0000-0000-000000273602', '00000000-0000-0000-0000-000000273603',
       ('00000000-0000-0000-0000-0000002736' || x.f)::uuid,
       '00000000-0000-0000-0000-000000273621', '00000000-0000-0000-0000-000000273613',
       'submitted', 'pending', 'check', 30
  FROM (VALUES ('41', '31'), ('42', '31'), ('43', '32'), ('44', '32'), ('45', '33')) AS x(e, f);

-- On form D: g1 (...46) by group payment, s1 (...47) marked paid by the secretary, n1 (...48)
-- with no method; n2 (...49) with no method on no form.
INSERT INTO public.entries (id, show_id, trial_id, registration_id, dog_id, handler_id,
                            entry_status, payment_status, payment_method, entry_fee)
SELECT ('00000000-0000-0000-0000-0000002736' || x.e)::uuid,
       '00000000-0000-0000-0000-000000273602', '00000000-0000-0000-0000-000000273603',
       x.f::uuid, '00000000-0000-0000-0000-000000273621',
       '00000000-0000-0000-0000-000000273613', 'submitted', x.p, x.m, 30
  FROM (VALUES ('46', '00000000-0000-0000-0000-000000273634', 'pending', 'group_payment'),
               ('47', '00000000-0000-0000-0000-000000273634', 'pending', 'secretary_paid'),
               ('48', '00000000-0000-0000-0000-000000273634', 'pending', NULL),
               ('49', NULL, 'paid', NULL)) AS x(e, f, p, m);

SET LOCAL ROLE service_role;
INSERT INTO public.entries (id, show_id, trial_id, dog_id, handler_id, entry_status,
                            payment_status, payment_method, entry_fee)
VALUES ('00000000-0000-0000-0000-000000273650', '00000000-0000-0000-0000-000000273602',
        '00000000-0000-0000-0000-000000273603', '00000000-0000-0000-0000-000000273621',
        '00000000-0000-0000-0000-000000273613', 'withdrawn', 'paid', 'online', 30);
RESET ROLE;

CREATE TEMP TABLE t2736 (label text, got text, want text) ON COMMIT DROP;
GRANT ALL ON t2736 TO authenticated;

-- A form's money and ledger, and its classes as last-two-digits=status.
CREATE OR REPLACE FUNCTION pg_temp.form2736(p_form text) RETURNS text
LANGUAGE sql AS $$
  SELECT format('total=%s paid=%s refund=%s status=%s ', en.total_amount,
                COALESCE(en.paid_amount, 0)::numeric(10, 2),
                COALESCE(en.refund_amount, 0)::numeric(10, 2), en.payment_status)
         || (SELECT string_agg(right(e.id::text, 2) || '=' || e.payment_status, ' ' ORDER BY e.id)
               FROM public.entries e WHERE e.registration_id = en.id)
         || (SELECT format(' ledger=%s/%s', count(*), COALESCE(sum(sp.amount), 0)::numeric(10, 2))
               FROM public.show_payments sp WHERE sp.enrollment_id = en.id)
    FROM public.enrollments en WHERE en.id = ('00000000-0000-0000-0000-0000002736' || p_form)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.form2736(text) TO authenticated;

-- Runs one statement; 'ok', or the refusal's sqlstate.
CREATE OR REPLACE FUNCTION pg_temp.try2736(p_sql text) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.try2736(text) TO authenticated;

CREATE OR REPLACE FUNCTION pg_temp.deny2736(p_entry text, p_reason text DEFAULT 'Pulled after the draw')
RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.try2736(format(
    'SELECT public.set_entry_refund_decision(%L, %L, %L)',
    ('00000000-0000-0000-0000-0000002736' || p_entry), 'denied', p_reason)) $$;
GRANT EXECUTE ON FUNCTION pg_temp.deny2736(text, text) TO authenticated;

-- Pay forms A and B in full at the desk, as the secretary; refund all of B.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000273691', true);
SELECT public.record_enrollment_payment(('00000000-0000-0000-0000-0000002736' || f)::uuid,
                                        'payment', NULL, 'check', NULL, '2736', NULL)
  FROM (VALUES ('31'), ('32'), ('34')) AS x(f);
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-000000273632', 'refund', 60,
                                        'check', NULL, NULL, 'Whole form');
RESET ROLE;

-- The removals (fixture writes, as the table owner).
UPDATE public.entries SET entry_status = 'withdrawn'
 WHERE id IN ('00000000-0000-0000-0000-000000273641', '00000000-0000-0000-0000-000000273643',
              '00000000-0000-0000-0000-000000273645', '00000000-0000-0000-0000-000000273646',
              '00000000-0000-0000-0000-000000273647', '00000000-0000-0000-0000-000000273648',
              '00000000-0000-0000-0000-000000273649');

CREATE TEMP TABLE before2736 ON COMMIT DROP AS SELECT pg_temp.form2736('31') AS form_a;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000273691', true);

-- 0. The fixture: form D is settled by check and its classes are paid.
INSERT INTO t2736 SELECT '0 form D settled by check', split_part(pg_temp.form2736('34'), ' ledger', 1),
  'total=9000 paid=90.00 refund=0.00 status=paid_by_check 46=paid 47=paid 48=paid';

-- 1. "No refund" on a desk class.
INSERT INTO t2736 SELECT '1a No refund on a removed desk class', pg_temp.deny2736('41'), 'ok';

-- 2. Again, with another reason.
INSERT INTO t2736 SELECT '2a a second call succeeds', pg_temp.deny2736('41', 'Second tab'), 'ok';

-- 3. Refusals.
INSERT INTO t2736 SELECT '3a a class still entered', pg_temp.deny2736('42'), '22023';
INSERT INTO t2736 SELECT '3b a refunded class', pg_temp.deny2736('43'), '22023';
INSERT INTO t2736 SELECT '3c an unpaid class', pg_temp.deny2736('45'), '22023';

INSERT INTO t2736 SELECT '3e a group-paid class', pg_temp.deny2736('46'), '22023';
INSERT INTO t2736 SELECT '3f a secretary-marked class', pg_temp.deny2736('47'), '22023';
INSERT INTO t2736 SELECT '3g no method and no desk-settled form', pg_temp.deny2736('49'), '22023';
INSERT INTO t2736 SELECT '3h no method on a form settled by check', pg_temp.deny2736('48'), 'ok';

-- 4. Card-paid.
INSERT INTO t2736 SELECT '4 a card-paid class can still be denied', pg_temp.deny2736('50'), 'ok';

-- 5. A caller without the right (a signed-in person with no role).
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000273699', true);
INSERT INTO t2736 SELECT '5 a caller without the right is refused', pg_temp.deny2736('41'), '42501';
RESET ROLE;

INSERT INTO t2736 SELECT '1b the decision, first reason and decider are saved',
  (SELECT refund_decision || '/' || refund_decision_reason || '/' || refund_decided_by
     FROM public.entries WHERE id = '00000000-0000-0000-0000-000000273641'),
  'denied/Pulled after the draw/00000000-0000-0000-0000-000000273691';
INSERT INTO t2736 SELECT '1c no money moved', pg_temp.form2736('31'),
  (SELECT form_a FROM before2736);
INSERT INTO t2736 SELECT '1d the class is still paid',
  (SELECT payment_status || '/' || COALESCE(refund_amount, 0)::text FROM public.entries
    WHERE id = '00000000-0000-0000-0000-000000273641'), 'paid/0';
INSERT INTO t2736 SELECT '1e the owner and handler are emailed once each',
  (SELECT string_agg(j.recipient_email, ',' ORDER BY j.recipient_email)
     FROM public.show_lifecycle_email_jobs j
    WHERE j.show_id = '00000000-0000-0000-0000-000000273602' AND j.step_type = 'refund_denied'
      AND j.entry_changes -> 0 ->> 'entry_id' = '00000000-0000-0000-0000-000000273641'),
  'ada-2736@example.test,pat-2736@example.test';
INSERT INTO t2736 SELECT '3d refused classes keep no decision',
  (SELECT count(*)::text FROM public.entries
    WHERE id IN ('00000000-0000-0000-0000-000000273642', '00000000-0000-0000-0000-000000273643',
                 '00000000-0000-0000-0000-000000273645', '00000000-0000-0000-0000-000000273646',
                 '00000000-0000-0000-0000-000000273647', '00000000-0000-0000-0000-000000273649')
      AND refund_decision IS NOT NULL), '0';

-- 6. Grants on the applied database.
INSERT INTO t2736 SELECT '6 authenticated yes, anon no',
  concat_ws(',',
    has_function_privilege('authenticated',
      'public.set_entry_refund_decision(uuid, text, text)', 'EXECUTE'),
    has_function_privilege('anon',
      'public.set_entry_refund_decision(uuid, text, text)', 'EXECUTE')),
  't,f';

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
