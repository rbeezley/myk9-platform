-- MYK9-2725: the entries cascade keeps an entry paid while the form's desk money covers it.
-- Behavioural contract for 20261205014700_myk9_2725_allocation_aware_cascade.sql.
--
-- Fixture: one form, two $30 classes owed, $30 paid by cash (part-paid, pending). Then:
--   1. Add entry with Cash received ($30, through submit_show_entries): the new entry is
--      paid; the form still owes $30 and stays pending; the two older entries stay pending
--      (a payment pays the entries it is for, never a sibling it was not for);
--   2. a later partial Record payment ($10 cash) does not set that entry back to pending;
--   3. a later Record payment that still leaves the form part-paid ($5) does not promote a
--      pending sibling either;
--   4. "Paid in Full" pays every entry, as before;
--   5. "Payment Due" nets the desk money to zero, so no entry is covered: all pending;
--   6. a paid entry the money no longer covers is pending again: two paid $30 entries on a
--      form holding $30 keep the older one paid and set the newer one pending;
--   7. the changed functions keep their grants (no client role executes them);
--   8. Add entry with Cash received after "Paid in Full: Online" marked an older class paid
--      (no desk money behind it): the money goes to the new class, which is paid, and the
--      older class is pending (Codex round 1, P1);
--   9. "Payment Due" sets a paid $0 class pending too: it covers nothing (Codex round 1, P2).
--
--   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/myk9_2725_allocation_aware_cascade_test.sql
-- All fixtures roll back.

BEGIN;

ALTER TABLE public.shows ALTER COLUMN online_entries_enabled SET DEFAULT true;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000002725a10', 'MYK9-2725 Club');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date,
                          accept_check_payments, accept_cash_payments,
                          pre_entry_fee, day_of_show_fee)
SELECT '00000000-0000-0000-0000-000002725a11', 'MYK9-2725 Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       '00000000-0000-0000-0000-000002725a10', 'published',
       (today - 30)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, 30, 35
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES ('00000000-0000-0000-0000-000002725a21', '00000000-0000-0000-0000-000002725a11',
        'MYK9-2725 Trial', (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee)
VALUES
  ('00000000-0000-0000-0000-000002725a31', '00000000-0000-0000-0000-000002725a21',
   'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30),
  ('00000000-0000-0000-0000-000002725a32', '00000000-0000-0000-0000-000002725a21',
   'Container Novice A', 'Container', 'Novice', 'upcoming', 'manual', 30),
  ('00000000-0000-0000-0000-000002725a33', '00000000-0000-0000-0000-000002725a21',
   'Exterior Novice A', 'Exterior', 'Novice', 'upcoming', 'manual', 30),
  ('00000000-0000-0000-0000-000002725a34', '00000000-0000-0000-0000-000002725a21',
   'Buried Novice A', 'Buried', 'Novice', 'upcoming', 'manual', 30),
  ('00000000-0000-0000-0000-000002725a35', '00000000-0000-0000-0000-000002725a21',
   'Interior Advanced A', 'Interior', 'Advanced', 'upcoming', 'manual', 30);

INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  ('00000000-0000-0000-0000-000002725a01', 'MYK9-2725', 'Exhibitor', 'myk9-2725-exhibitor@example.test'),
  ('00000000-0000-0000-0000-000002725a02', 'MYK9-2725', 'Secretary', 'myk9-2725-secretary@example.test'),
  ('00000000-0000-0000-0000-000002725a03', 'MYK9-2725', 'Second', 'myk9-2725-second@example.test'),
  ('00000000-0000-0000-0000-000002725a04', 'MYK9-2725', 'Third', 'myk9-2725-third@example.test'),
  ('00000000-0000-0000-0000-000002725a05', 'MYK9-2725', 'Fourth', 'myk9-2725-fourth@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000002725b02', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2725-secretary@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false);

UPDATE public.people SET auth_user_id = '00000000-0000-0000-0000-000002725b02'
 WHERE id = '00000000-0000-0000-0000-000002725a02';

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000002725a02', roles.id,
       '00000000-0000-0000-0000-000002725a10', true,
       '00000000-0000-0000-0000-000002725b02'
FROM public.roles WHERE roles.name = 'secretary';

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES ('00000000-0000-0000-0000-000002725a41', 'MYK9-2725 Dog', 'Ledger', 'Beagle', 'active',
        '00000000-0000-0000-0000-000002725a01');

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES ('00000000-0000-0000-0000-000002725a41', 'UKC', 'UKC27250001', true);

-- Form A: the acceptance fixture. Form B: case 6 (two paid entries, money for one).
-- Form C: case 8 (an older entry marked paid online, then Add entry with Cash received).
-- Form D: case 9 (a paid $0 entry, then Payment Due).
INSERT INTO public.enrollments (id, show_id, handler_id, payment_status, payment_method)
VALUES
  ('00000000-0000-0000-0000-000002725a53', '00000000-0000-0000-0000-000002725a11',
   '00000000-0000-0000-0000-000002725a04', 'pending', 'cash'),
  ('00000000-0000-0000-0000-000002725a54', '00000000-0000-0000-0000-000002725a11',
   '00000000-0000-0000-0000-000002725a05', 'pending', 'cash'),
  ('00000000-0000-0000-0000-000002725a51', '00000000-0000-0000-0000-000002725a11',
   '00000000-0000-0000-0000-000002725a01', 'pending', 'cash'),
  ('00000000-0000-0000-0000-000002725a52', '00000000-0000-0000-0000-000002725a11',
   '00000000-0000-0000-0000-000002725a03', 'pending', 'cash');

-- Form A's two older $30 classes, entered first (created_at fixed so the order is known).
INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, registration_id,
                            entry_status, payment_status, payment_method, entry_fee, created_at)
VALUES
  ('00000000-0000-0000-0000-000002725e01', '00000000-0000-0000-0000-000002725a11',
   '00000000-0000-0000-0000-000002725a21', '00000000-0000-0000-0000-000002725a31',
   '00000000-0000-0000-0000-000002725a41', '00000000-0000-0000-0000-000002725a51',
   'submitted', 'pending', 'cash', 30, now() - interval '2 days'),
  ('00000000-0000-0000-0000-000002725e02', '00000000-0000-0000-0000-000002725a11',
   '00000000-0000-0000-0000-000002725a21', '00000000-0000-0000-0000-000002725a32',
   '00000000-0000-0000-0000-000002725a41', '00000000-0000-0000-0000-000002725a51',
   'submitted', 'pending', 'cash', 30, now() - interval '2 days' + interval '1 minute');

-- Form B: two $30 entries, both paid, older and newer.
INSERT INTO public.entries (id, show_id, trial_id, registration_id,
                            entry_status, payment_status, payment_method, entry_fee, created_at)
VALUES
  ('00000000-0000-0000-0000-000002725f01', '00000000-0000-0000-0000-000002725a11',
   '00000000-0000-0000-0000-000002725a21', '00000000-0000-0000-0000-000002725a52',
   'submitted', 'pending', 'cash', 30, now() - interval '2 days'),
  ('00000000-0000-0000-0000-000002725f02', '00000000-0000-0000-0000-000002725a11',
   '00000000-0000-0000-0000-000002725a21', '00000000-0000-0000-0000-000002725a52',
   'submitted', 'pending', 'cash', 30, now() - interval '1 day');

-- Form C: one $30 class, entered first. Form D: a $0 class and a $30 class.
INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, registration_id,
                            entry_status, payment_status, payment_method, entry_fee, created_at)
VALUES
  ('00000000-0000-0000-0000-000002725c01', '00000000-0000-0000-0000-000002725a11',
   '00000000-0000-0000-0000-000002725a21', '00000000-0000-0000-0000-000002725a34',
   '00000000-0000-0000-0000-000002725a41', '00000000-0000-0000-0000-000002725a53',
   'submitted', 'pending', 'cash', 30, now() - interval '2 days');
INSERT INTO public.entries (id, show_id, trial_id, registration_id,
                            entry_status, payment_status, payment_method, entry_fee, created_at)
VALUES
  ('00000000-0000-0000-0000-000002725d01', '00000000-0000-0000-0000-000002725a11',
   '00000000-0000-0000-0000-000002725a21', '00000000-0000-0000-0000-000002725a54',
   'submitted', 'pending', 'cash', 0, now() - interval '2 days'),
  ('00000000-0000-0000-0000-000002725d02', '00000000-0000-0000-0000-000002725a11',
   '00000000-0000-0000-0000-000002725a21', '00000000-0000-0000-0000-000002725a54',
   'submitted', 'pending', 'cash', 30, now() - interval '1 day');

CREATE TEMP TABLE t2725_expect (label text, got text, want text) ON COMMIT DROP;
GRANT ALL ON t2725_expect TO authenticated;

-- One form's money and its entries' statuses, entries in the order they were entered.
CREATE OR REPLACE FUNCTION pg_temp.state2725(p_id uuid) RETURNS text
LANGUAGE sql AS $$
  SELECT format('total=%s paid=%s status=%s entries=%s', en.total_amount,
                COALESCE(en.paid_amount, 0)::numeric(10, 2), en.payment_status,
                (SELECT string_agg(e.payment_status, ',' ORDER BY e.created_at, e.id)
                   FROM public.entries e
                  WHERE e.registration_id = p_id AND e.deleted_at IS NULL))
    FROM public.enrollments en WHERE en.id = p_id $$;
GRANT EXECUTE ON FUNCTION pg_temp.state2725(uuid) TO authenticated;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002725b02', true);

-- Part-paid: $30 of $60.
SELECT public.record_enrollment_payment(
  '00000000-0000-0000-0000-000002725a51', 'payment', 30, 'cash', NULL, NULL, NULL);
INSERT INTO t2725_expect
SELECT '0 the fixture form is part-paid',
       pg_temp.state2725('00000000-0000-0000-0000-000002725a51'),
       'total=6000 paid=30.00 status=pending entries=pending,pending';

-- 1. Add entry with Cash received, as the desk's Add entry sends it.
SELECT public.submit_show_entries(
  '00000000-0000-0000-0000-000002725a11', '00000000-0000-0000-0000-000002725a51',
  jsonb_build_array(jsonb_build_object(
    'dog_id', '00000000-0000-0000-0000-000002725a41',
    'class_id', '00000000-0000-0000-0000-000002725a33',
    'handler_name', 'MYK9-2725 Exhibitor', 'client_fee_cents', 3000)),
  '00000000-0000-0000-0000-000002725a61', 'cash',
  jsonb_build_object('method', 'cash'));
INSERT INTO t2725_expect
SELECT '1 Add entry + Cash received on a part-paid form leaves that entry paid',
       pg_temp.state2725('00000000-0000-0000-0000-000002725a51'),
       'total=9000 paid=60.00 status=pending entries=pending,pending,paid';

-- 2. A later partial Record payment.
SELECT public.record_enrollment_payment(
  '00000000-0000-0000-0000-000002725a51', 'payment', 10, 'cash', NULL, NULL, NULL);
INSERT INTO t2725_expect
SELECT '2 a later partial Record payment does not set that entry back to pending',
       pg_temp.state2725('00000000-0000-0000-0000-000002725a51'),
       'total=9000 paid=70.00 status=pending entries=pending,pending,paid';

-- 3. Another part payment: $75 held, $30 of it already paying the add-on.
SELECT public.record_enrollment_payment(
  '00000000-0000-0000-0000-000002725a51', 'payment', 5, 'check', NULL, '2725', NULL);
INSERT INTO t2725_expect
SELECT '3 a part payment promotes no pending sibling',
       pg_temp.state2725('00000000-0000-0000-0000-000002725a51'),
       'total=9000 paid=75.00 status=pending entries=pending,pending,paid';

-- 4. Paid in Full.
SELECT public.record_enrollment_payment(
  '00000000-0000-0000-0000-000002725a51', 'payment', NULL, 'cash', NULL, NULL, NULL);
INSERT INTO t2725_expect
SELECT '4 Paid in Full pays every entry',
       pg_temp.state2725('00000000-0000-0000-0000-000002725a51'),
       'total=9000 paid=90.00 status=paid_by_cash entries=paid,paid,paid';

-- 5. Payment Due.
SELECT public.record_enrollment_payment(
  '00000000-0000-0000-0000-000002725a51', 'reversal', NULL, NULL, NULL, NULL, NULL);
INSERT INTO t2725_expect
SELECT '5 Payment Due leaves no entry covered',
       pg_temp.state2725('00000000-0000-0000-0000-000002725a51'),
       'total=9000 paid=0.00 status=pending entries=pending,pending,pending';

-- 6. Form B: both entries paid (as a secretary marks them), $30 held for $60 owed. The
-- next part payment's cascade keeps the older entry, which the money covers, and sets the
-- newer one pending.
UPDATE public.entries SET payment_status = 'paid'
 WHERE registration_id = '00000000-0000-0000-0000-000002725a52';
SELECT public.record_enrollment_payment(
  '00000000-0000-0000-0000-000002725a52', 'payment', 30, 'cash', NULL, NULL, NULL);
SELECT public.record_enrollment_payment(
  '00000000-0000-0000-0000-000002725a52', 'reversal', NULL, NULL, NULL, NULL, NULL);
SELECT public.record_enrollment_payment(
  '00000000-0000-0000-0000-000002725a52', 'payment', 20, 'cash', NULL, NULL, NULL);
UPDATE public.entries SET payment_status = 'paid'
 WHERE registration_id = '00000000-0000-0000-0000-000002725a52';
SELECT public.record_enrollment_payment(
  '00000000-0000-0000-0000-000002725a52', 'payment', 10, 'cash', NULL, NULL, NULL);
INSERT INTO t2725_expect
SELECT '6 a paid entry the money no longer covers is pending; the covered one stays paid',
       pg_temp.state2725('00000000-0000-0000-0000-000002725a52'),
       'total=6000 paid=30.00 status=pending entries=paid,pending';

-- 8. Form C: "Paid in Full: Online" marks the older class paid with no desk money. Add entry
-- with Cash received then pays the new class, never the older one.
SELECT public.mark_enrollment_paid_online('00000000-0000-0000-0000-000002725a53');
SELECT public.submit_show_entries(
  '00000000-0000-0000-0000-000002725a11', '00000000-0000-0000-0000-000002725a53',
  jsonb_build_array(jsonb_build_object(
    'dog_id', '00000000-0000-0000-0000-000002725a41',
    'class_id', '00000000-0000-0000-0000-000002725a35',
    'handler_name', 'MYK9-2725 Third', 'client_fee_cents', 3000)),
  '00000000-0000-0000-0000-000002725a62', 'cash',
  jsonb_build_object('method', 'cash'));
INSERT INTO t2725_expect
SELECT '8 a received payment covers the entries it was taken for first',
       pg_temp.state2725('00000000-0000-0000-0000-000002725a53'),
       'total=6000 paid=30.00 status=pending entries=pending,paid';

-- 9. Form D: Paid in Full ($30), then Payment Due. The $0 class is not kept paid.
SELECT public.record_enrollment_payment(
  '00000000-0000-0000-0000-000002725a54', 'payment', NULL, 'cash', NULL, NULL, NULL);
SELECT public.record_enrollment_payment(
  '00000000-0000-0000-0000-000002725a54', 'reversal', NULL, NULL, NULL, NULL, NULL);
INSERT INTO t2725_expect
SELECT '9 Payment Due sets a $0 paid entry pending too',
       pg_temp.state2725('00000000-0000-0000-0000-000002725a54'),
       'total=3000 paid=0.00 status=pending entries=pending,pending';

RESET ROLE;

-- 7. Grants.
INSERT INTO t2725_expect
SELECT '7 no client role executes the cascade or the payment core',
       concat_ws(',',
         has_function_privilege('anon',
           'private.cascade_enrollment_entry_payment_status(uuid, text, boolean)', 'EXECUTE'),
         has_function_privilege('authenticated',
           'private.cascade_enrollment_entry_payment_status(uuid, text, boolean)', 'EXECUTE'),
         has_function_privilege('anon',
           'private.record_enrollment_payment_core(uuid, text, numeric, text, date, text, text, uuid)',
           'EXECUTE')),
       'f,f,f';

DO $$
DECLARE r record; v_fail int := 0;
BEGIN
  FOR r IN SELECT * FROM t2725_expect ORDER BY label LOOP
    IF r.got IS DISTINCT FROM r.want THEN
      RAISE WARNING 'FAIL %: got %, want %', r.label, r.got, r.want;
      v_fail := v_fail + 1;
    ELSE
      RAISE NOTICE 'PASS %', r.label;
    END IF;
  END LOOP;
  IF v_fail > 0 THEN
    RAISE EXCEPTION 'FAIL MYK9-2725: % cascade case(s) wrong', v_fail;
  END IF;
END;
$$;

ROLLBACK;
