-- MYK9-3772: money returned on an entry form is recorded once, however often it is sent.
-- Behavioural contract for 20261230211300_myk9_3772_refund_retry_key.sql and
-- 20261230234100_myk9_3772_refund_retry_notes.sql (cases N and O).
--
-- Every form below has three $30 classes and $60 paid by check; every desk action goes through
-- the public RPC as the club's secretary. Asserts:
--   A. a $10 CASH refund sent twice with one key: $10 returned, one -10 ledger row, one key;
--   B. the same for a CHECK refund;
--   C. the same for "Other" (no desk method): $10 returned, no ledger row, one key;
--   D. the retry's answer is the form as it stands, after a payment recorded since the refund
--      (status, money, its classes), and the retry writes nothing;
--   E. the same key with a different amount is refused and nothing moves;
--   F. the same key with a different method (cash to check, check to Other) is refused;
--   G. the same key on another form is refused, and that form is untouched;
--   H. the same key with a changed received date is refused with the MYK9-1936 wording;
--   I. a payment's key sent with a refund, and a refund's key sent with a payment, are refused;
--   J. "Payment Due" never takes a key;
--   K. a refund with no key still records every time (unchanged);
--   L. no client role reads or writes the key table, and RLS is on;
--   N. (Codex PR 6231) a check refund resent with a changed check number or note is refused
--      with the MYK9-1936 wording and writes nothing; resent as first typed it answers;
--   O. the same for an "Other" refund's note;
--   M. the core locks the KEY (not the form) before reading it. Two forms, or a payment and a
--      refund, sent at once with one key would otherwise each take only their own form's lock.
--      The two-session proof is scripts/qa/refund-key-concurrency.sh; this is its static half.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.

BEGIN;

INSERT INTO public.roles (id, name, description, is_system)
VALUES ('00000000-0000-0000-0000-000003772801', 'secretary', 'MYK9-3772 fixture', true)
ON CONFLICT (name) DO NOTHING;
INSERT INTO public.clubs (id, name) VALUES ('00000000-0000-0000-0000-000003772001', 'MYK9-3772 Club');
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id)
VALUES ('00000000-0000-0000-0000-000003772011', 'MYK9-3772 Show', 'AKC', current_date,
        current_date + 1, '00000000-0000-0000-0000-000003772001');
INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES ('00000000-0000-0000-0000-000003772021', '00000000-0000-0000-0000-000003772011',
        'MYK9-3772 Trial', current_date, 'AKC', 'Scent Work', 'America/Chicago');

INSERT INTO public.people (id, first_name, last_name, auth_user_id)
VALUES ('00000000-0000-0000-0000-000003772051', 'Club', 'Secretary',
        '00000000-0000-0000-0000-000003772151');
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000003772051', id, '00000000-0000-0000-0000-000003772001',
       true, '00000000-0000-0000-0000-000003772151'
  FROM public.roles WHERE name = 'secretary';

-- Form X is ...3772f0X, its payer ...3772b0X, its classes ...3772e<X><n>.
CREATE TEMP TABLE t3772_forms (f text) ON COMMIT DROP;
INSERT INTO t3772_forms VALUES ('a'), ('b'), ('c'), ('d'), ('e'), ('f'), ('1'), ('2'), ('3'), ('4'), ('5');
GRANT SELECT ON t3772_forms TO authenticated;
INSERT INTO public.people (id, first_name, last_name)
SELECT ('00000000-0000-0000-0000-000003772b0' || f)::uuid, 'Payer', f FROM t3772_forms;
INSERT INTO public.enrollments (id, show_id, handler_id, payment_status, payment_method)
SELECT ('00000000-0000-0000-0000-000003772f0' || f)::uuid,
       '00000000-0000-0000-0000-000003772011',
       ('00000000-0000-0000-0000-000003772b0' || f)::uuid, 'pending', 'check'
  FROM t3772_forms;
INSERT INTO public.entries (id, show_id, trial_id, registration_id, entry_status,
                            payment_status, payment_method, entry_fee)
SELECT ('00000000-0000-0000-0000-000003772e' || f || i)::uuid,
       '00000000-0000-0000-0000-000003772011', '00000000-0000-0000-0000-000003772021',
       ('00000000-0000-0000-0000-000003772f0' || f)::uuid, 'submitted', 'pending', 'check', 30
  FROM t3772_forms, generate_series(1, 3) AS i;

CREATE TEMP TABLE t3772 (label text, got text, want text) ON COMMIT DROP;
GRANT ALL ON t3772 TO authenticated;

-- One form: its money, its ledger refunds, its refund keys.
CREATE OR REPLACE FUNCTION pg_temp.form3772(p_f text) RETURNS text
LANGUAGE sql SECURITY DEFINER AS $$
  SELECT format('paid=%s returned=%s status=%s refunds=%s keys=%s',
                COALESCE(en.paid_amount, 0)::numeric(10, 2),
                COALESCE(en.refund_amount, 0)::numeric(10, 2), en.payment_status,
                COALESCE((SELECT string_agg(sp.method || ':' || sp.amount::numeric(10, 2)::text, ','
                                            ORDER BY sp.created_at, sp.id)
                            FROM public.show_payments sp
                           WHERE sp.enrollment_id = en.id AND sp.kind = 'refund'), 'none'),
                (SELECT count(*) FROM private.enrollment_refund_keys k
                  WHERE k.enrollment_id = en.id))
    FROM public.enrollments en
   WHERE en.id = ('00000000-0000-0000-0000-000003772f0' || p_f)::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.form3772(text) TO authenticated;

-- Key N is ...3772c0N.
CREATE OR REPLACE FUNCTION pg_temp.act3772(p_f text, p_kind text, p_amount numeric,
                                           p_method text, p_key text DEFAULT NULL,
                                           p_received date DEFAULT NULL) RETURNS jsonb
LANGUAGE sql AS $$
  SELECT public.record_enrollment_payment(
    ('00000000-0000-0000-0000-000003772f0' || p_f)::uuid, p_kind, p_amount, p_method,
    p_received, NULL, NULL,
    CASE WHEN p_key IS NULL THEN NULL ELSE ('00000000-0000-0000-0000-000003772c0' || p_key)::uuid END) $$;
GRANT EXECUTE ON FUNCTION pg_temp.act3772(text, text, numeric, text, text, date) TO authenticated;

-- The refusal's text, or 'recorded' when the call went through.
CREATE OR REPLACE FUNCTION pg_temp.try3772(p_f text, p_kind text, p_amount numeric,
                                           p_method text, p_key text,
                                           p_received date DEFAULT NULL) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act3772(p_f, p_kind, p_amount, p_method, p_key, p_received);
  RETURN 'recorded';
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN regexp_replace(SQLERRM, '[0-9a-f-]{36}', '<key>');
END;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.try3772(text, text, numeric, text, text, date) TO authenticated;

-- A refund with a check number and a note; the refusal's text, or 'recorded'.
CREATE OR REPLACE FUNCTION pg_temp.note3772(p_f text, p_method text, p_key text,
                                            p_reference text, p_note text) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM public.record_enrollment_payment(
    ('00000000-0000-0000-0000-000003772f0' || p_f)::uuid, 'refund', 10, p_method, NULL,
    p_reference, p_note, ('00000000-0000-0000-0000-000003772c0' || p_key)::uuid);
  RETURN 'recorded';
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN regexp_replace(SQLERRM, '[0-9a-f-]{36}', '<key>');
END;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.note3772(text, text, text, text, text) TO authenticated;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003772151', true);

SELECT pg_temp.act3772(f, 'payment', 60, 'check') FROM t3772_forms;

-- A, B, C: each refund sent twice with one key.
SELECT pg_temp.act3772('a', 'refund', 10, 'cash', '1');
SELECT pg_temp.act3772('a', 'refund', 10, 'cash', '1');
INSERT INTO t3772 SELECT 'A cash refund sent twice is recorded once', pg_temp.form3772('a'),
  'paid=60.00 returned=10.00 status=pending refunds=cash:-10.00 keys=1';

SELECT pg_temp.act3772('b', 'refund', 10, 'check', '2');
SELECT pg_temp.act3772('b', 'refund', 10, 'check', '2');
INSERT INTO t3772 SELECT 'B check refund sent twice is recorded once', pg_temp.form3772('b'),
  'paid=60.00 returned=10.00 status=pending refunds=check:-10.00 keys=1';

SELECT pg_temp.act3772('c', 'refund', 10, NULL, '3');
SELECT pg_temp.act3772('c', 'refund', 10, NULL, '3');
INSERT INTO t3772 SELECT 'C Other refund sent twice is recorded once', pg_temp.form3772('c'),
  'paid=60.00 returned=10.00 status=pending refunds=none keys=1';

-- D. $10 returned (key 7), then $40 paid, which settles the form; then the refund is resent.
SELECT pg_temp.act3772('3', 'refund', 10, 'cash', '7');
SELECT pg_temp.act3772('3', 'payment', 40, 'check');
INSERT INTO t3772 SELECT 'D1 the retry answers with the form as it stands now',
  (SELECT format('%s/%s/%s/%s', r->>'payment_status', r->>'paid_amount', r->>'refund_amount',
                 (SELECT string_agg(x->>'payment_status', ',' ORDER BY x->>'id')
                    FROM jsonb_array_elements(r->'entries') x))
     FROM (SELECT pg_temp.act3772('3', 'refund', 10, 'cash', '7') AS r) q),
  'paid_by_check/100.00/10.00/paid,paid,paid';

-- E.
INSERT INTO t3772 SELECT 'E1 the same key with another amount is refused',
  pg_temp.try3772('a', 'refund', 20, 'cash', '1'),
  'client_payment_id <key> was already used for a different refund';

-- F.
INSERT INTO t3772 SELECT 'F1 the same key with check instead of cash is refused',
  pg_temp.try3772('a', 'refund', 10, 'check', '1'),
  'client_payment_id <key> was already used for a different refund';
INSERT INTO t3772 SELECT 'F2 the same key as Other instead of check is refused',
  pg_temp.try3772('b', 'refund', 10, NULL, '2'),
  'client_payment_id <key> was already used for a different refund';
INSERT INTO t3772 SELECT 'F3 the same key as cash instead of Other is refused',
  pg_temp.try3772('c', 'refund', 10, 'cash', '3'),
  'client_payment_id <key> was already used for a different refund';

-- G.
INSERT INTO t3772 SELECT 'G1 the same key on another form is refused',
  pg_temp.try3772('d', 'refund', 10, 'cash', '1'),
  'client_payment_id <key> was already used for a different refund';

-- H. Received yesterday on the show's calendar, retried as the day before.
SELECT pg_temp.act3772('e', 'refund', 10, 'cash', '4',
                       (now() AT TIME ZONE 'America/Chicago')::date - 1);
INSERT INTO t3772 SELECT 'H1 a changed received date is refused as maybe saved',
  pg_temp.try3772('e', 'refund', 10, 'cash', '4',
                  (now() AT TIME ZONE 'America/Chicago')::date - 2),
  'client_payment_id <key> was already saved with a different received date or reference';
INSERT INTO t3772 SELECT 'H2 the same date retried answers without a write',
  pg_temp.try3772('e', 'refund', 10, 'cash', '4',
                  (now() AT TIME ZONE 'America/Chicago')::date - 1),
  'recorded';

-- I. Key 5 is a payment's; key 1 is a refund's.
SELECT pg_temp.act3772('f', 'payment', 10, 'cash', '5');
INSERT INTO t3772 SELECT 'I1 a payment''s key sent with a refund is refused',
  pg_temp.try3772('f', 'refund', 10, 'cash', '5'),
  'client_payment_id <key> was already used for a different refund';
INSERT INTO t3772 SELECT 'I2 a refund''s key sent with a payment is refused',
  pg_temp.try3772('a', 'payment', 10, 'cash', '1'),
  'client_payment_id <key> was already used for a different payment';

-- J.
INSERT INTO t3772 SELECT 'J Payment Due never takes a key',
  pg_temp.try3772('1', 'reversal', NULL, NULL, '6'),
  'client_payment_id is not accepted for a reversal';

-- K.
SELECT pg_temp.act3772('2', 'refund', 10, 'cash');
SELECT pg_temp.act3772('2', 'refund', 10, 'cash');
INSERT INTO t3772 SELECT 'K a refund with no key records every time', pg_temp.form3772('2'),
  'paid=60.00 returned=20.00 status=pending refunds=cash:-10.00,cash:-10.00 keys=0';

-- N. Check 1001 returned (key 8), the answer lost; resent with the check number corrected.
INSERT INTO t3772 SELECT 'N1 the first check refund records',
  pg_temp.note3772('4', 'check', '8', '1001', 'Handed back at the desk'), 'recorded';
INSERT INTO t3772 SELECT 'N2 a changed check number is refused as maybe saved',
  pg_temp.note3772('4', 'check', '8', '1010', 'Handed back at the desk'),
  'client_payment_id <key> was already saved with a different received date or reference';
INSERT INTO t3772 SELECT 'N3 a changed note is refused as maybe saved',
  pg_temp.note3772('4', 'check', '8', '1001', 'Mailed to the exhibitor'),
  'client_payment_id <key> was already saved with a different received date or reference';
INSERT INTO t3772 SELECT 'N4 resent as first typed (spaces trimmed) answers without a write',
  pg_temp.note3772('4', 'check', '8', ' 1001 ', 'Handed back at the desk '), 'recorded';

-- O. An Other refund (key 9) with a note, resent with the note changed.
INSERT INTO t3772 SELECT 'O1 the first Other refund records',
  pg_temp.note3772('5', NULL, '9', NULL, 'Returned by Venmo'), 'recorded';
INSERT INTO t3772 SELECT 'O2 a changed note on an Other refund is refused as maybe saved',
  pg_temp.note3772('5', NULL, '9', NULL, 'Returned by Zelle'),
  'client_payment_id <key> was already saved with a different received date or reference';

RESET ROLE;

-- Nothing moved on the refused calls.
INSERT INTO t3772 SELECT 'E2 F G H nothing moved on form a', pg_temp.form3772('a'),
  'paid=60.00 returned=10.00 status=pending refunds=cash:-10.00 keys=1';
INSERT INTO t3772 SELECT 'F4 nothing moved on form b', pg_temp.form3772('b'),
  'paid=60.00 returned=10.00 status=pending refunds=check:-10.00 keys=1';
INSERT INTO t3772 SELECT 'F5 nothing moved on form c', pg_temp.form3772('c'),
  'paid=60.00 returned=10.00 status=pending refunds=none keys=1';
INSERT INTO t3772 SELECT 'G2 the other form is untouched', pg_temp.form3772('d'),
  'paid=60.00 returned=0.00 status=pending refunds=none keys=0';
INSERT INTO t3772 SELECT 'H3 nothing moved on form e', pg_temp.form3772('e'),
  'paid=60.00 returned=10.00 status=pending refunds=cash:-10.00 keys=1';
INSERT INTO t3772 SELECT 'I3 nothing moved on form f', pg_temp.form3772('f'),
  'paid=70.00 returned=0.00 status=pending refunds=none keys=0';
INSERT INTO t3772 SELECT 'D2 the retry wrote nothing on form 3', pg_temp.form3772('3'),
  'paid=100.00 returned=10.00 status=paid_by_check refunds=cash:-10.00 keys=1';
INSERT INTO t3772 SELECT 'J2 nothing moved on form 1', pg_temp.form3772('1'),
  'paid=60.00 returned=0.00 status=pending refunds=none keys=0';

INSERT INTO t3772 SELECT 'N5 nothing moved on form 4, and the first check number stands',
  pg_temp.form3772('4') || ' ref=' || (SELECT string_agg(sp.reference || '/' || sp.note, ',')
    FROM public.show_payments sp
   WHERE sp.enrollment_id = '00000000-0000-0000-0000-000003772f04'::uuid AND sp.kind = 'refund'),
  'paid=60.00 returned=10.00 status=pending refunds=check:-10.00 keys=1 ref=1001/Handed back at the desk';
INSERT INTO t3772 SELECT 'O3 nothing moved on form 5, and the first note stands',
  pg_temp.form3772('5') || ' note=' || (SELECT refund_notes FROM public.enrollments
   WHERE id = '00000000-0000-0000-0000-000003772f05'),
  'paid=60.00 returned=10.00 status=pending refunds=none keys=1 note=Returned by Venmo';

-- L.
INSERT INTO t3772 SELECT 'L1 no client role touches the key table',
  (SELECT string_agg(has_table_privilege(r, 'private.enrollment_refund_keys',
                                         'SELECT,INSERT,UPDATE,DELETE')::text, ',' ORDER BY r)
     FROM unnest(ARRAY['anon', 'authenticated']) AS r),
  'false,false';
INSERT INTO t3772 SELECT 'L2 RLS is on for the key table',
  (SELECT relrowsecurity::text FROM pg_class
    WHERE oid = 'private.enrollment_refund_keys'::regclass),
  'true';

-- M. The lock is taken before the key tables are read (source order in the installed body).
INSERT INTO t3772 SELECT 'M the core locks the key before reading it',
  (SELECT (strpos(src, 'pg_advisory_xact_lock(pg_catalog.hashtextextended(''myk9.client_payment_id:'' || p_client_payment_id::text') > 0
           AND strpos(src, 'pg_advisory_xact_lock') < strpos(src, 'FROM public.show_payments sp')
           AND strpos(src, 'pg_advisory_xact_lock') < strpos(src, 'FROM private.enrollment_refund_keys'))::text
     FROM (SELECT p.prosrc AS src FROM pg_proc p
            WHERE p.oid = 'private.record_enrollment_payment_core(uuid, text, numeric, text, date, text, text, uuid, uuid)'::regprocedure) q),
  'true';

DO $$
DECLARE r record; v_fail int := 0;
BEGIN
  FOR r IN SELECT * FROM t3772 ORDER BY label LOOP
    IF r.got IS DISTINCT FROM r.want THEN
      RAISE WARNING 'FAIL %: got %, want %', r.label, r.got, r.want;
      v_fail := v_fail + 1;
    ELSE
      RAISE NOTICE 'PASS %', r.label;
    END IF;
  END LOOP;
  IF v_fail > 0 THEN
    RAISE EXCEPTION 'FAIL MYK9-3772: % case(s) wrong', v_fail;
  END IF;
END;
$$;

ROLLBACK;
