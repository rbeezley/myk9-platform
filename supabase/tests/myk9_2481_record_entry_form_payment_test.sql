-- MYK9-2481: a desk payment named by its entry (a late entry the device saved before it synced).
-- Behavioural contract for 20261226203300_myk9_2481_record_entry_form_payment.sql.
--
-- Covers: grants (anon none, authenticated execute); a payment on a late entry the server gave a
-- form lands on that form once, with its client payment id; a replay of the same id records
-- nothing more; a replay with a changed check number is refused (record_enrollment_payment's own
-- rule, reached through this entry point); an unknown entry, an entry with no form and a missing
-- client payment id are refused 22023 and record nothing; a club admin without the secretary role
-- and a signed-in outsider are refused 42501, even on an entry with no form.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.
-- Runs in CI (scripts/qa/run-behavioral-sql-tests.sh) or locally with `pnpm qa:sql-local`.

BEGIN;

ALTER TABLE public.shows ALTER COLUMN online_entries_enabled SET DEFAULT true;

-- --- catalog ----------------------------------------------------------------
DO $$
BEGIN
  IF has_function_privilege('anon',
       'public.record_entry_form_payment(uuid, numeric, text, date, text, text, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon can execute record_entry_form_payment';
  END IF;
  IF NOT has_function_privilege('authenticated',
       'public.record_entry_form_payment(uuid, numeric, text, date, text, text, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL authenticated cannot execute record_entry_form_payment';
  END IF;
  RAISE NOTICE 'PASS record_entry_form_payment grants: anon none, authenticated execute';
END;
$$;

-- --- fixtures ---------------------------------------------------------------
INSERT INTO public.roles (id, name, description, is_system)
VALUES
  ('00000000-0000-0000-0000-000002481801', 'secretary', 'MYK9-2481 fixture', true),
  ('00000000-0000-0000-0000-000002481802', 'club_admin', 'MYK9-2481 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000002481c10', 'MYK9-2481 Club');
-- MYK9-3918: these clubs are approved, so their staff may enter any dog.
UPDATE public.clubs SET authorized_at = now() WHERE authorized_at IS NULL;

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date,
                          accept_check_payments, accept_cash_payments,
                          pre_entry_fee, day_of_show_fee)
SELECT '00000000-0000-0000-0000-000002481c11', 'MYK9-2481 Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       '00000000-0000-0000-0000-000002481c10', 'published',
       (today - 30)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, 30, 35
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES ('00000000-0000-0000-0000-000002481c21', '00000000-0000-0000-0000-000002481c11',
        'MYK9-2481 Trial', (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee)
VALUES ('00000000-0000-0000-0000-000002481c31', '00000000-0000-0000-0000-000002481c21',
        'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30);

-- The secretary (...b02), the club's admin without the secretary role (...b03), an outsider
-- with no role (...b04).
INSERT INTO public.people (id, first_name, last_name, email)
VALUES ('00000000-0000-0000-0000-000002481c02', 'MYK9-2481', 'Secretary',
        'myk9-2481-secretary@example.test'),
       ('00000000-0000-0000-0000-000002481c03', 'MYK9-2481', 'Club Admin',
        'myk9-2481-club-admin@example.test'),
       ('00000000-0000-0000-0000-000002481c04', 'MYK9-2481', 'Outsider',
        'myk9-2481-outsider@example.test');
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000002481b02', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2481-secretary@example.test', '', now(), now(),
   now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000002481b03', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2481-club-admin@example.test', '', now(), now(),
   now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000002481b04', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2481-outsider@example.test', '', now(), now(),
   now(), '{}', '{}', false, false, false);
UPDATE public.people SET auth_user_id = '00000000-0000-0000-0000-000002481b02'
 WHERE id = '00000000-0000-0000-0000-000002481c02';
UPDATE public.people SET auth_user_id = '00000000-0000-0000-0000-000002481b03'
 WHERE id = '00000000-0000-0000-0000-000002481c03';
UPDATE public.people SET auth_user_id = '00000000-0000-0000-0000-000002481b04'
 WHERE id = '00000000-0000-0000-0000-000002481c04';
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000002481c02', roles.id, '00000000-0000-0000-0000-000002481c10',
       true, '00000000-0000-0000-0000-000002481b02'
  FROM public.roles WHERE roles.name = 'secretary';
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000002481c03', roles.id, '00000000-0000-0000-0000-000002481c10',
       true, '00000000-0000-0000-0000-000002481b03'
  FROM public.roles WHERE roles.name = 'club_admin';

-- Exhibitor 1 owns dog 1; dog 2 has no owner, so its entry stays formless.
INSERT INTO public.people (id, first_name, last_name, email)
VALUES ('00000000-0000-0000-0000-000002481e01', 'MYK9-2481', 'Exhibitor',
        'myk9-2481-exhibitor@example.test');
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES ('00000000-0000-0000-0000-000002481d01', 'MYK9-2481 Dog 1', 'Cap', 'Beagle', 'active',
        '00000000-0000-0000-0000-000002481e01'),
       ('00000000-0000-0000-0000-000002481d02', 'MYK9-2481 Dog 2', 'Cap', 'Beagle', 'active',
        NULL);
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES ('00000000-0000-0000-0000-000002481d01', 'UKC', 'UKC248101', true),
       ('00000000-0000-0000-0000-000002481d02', 'UKC', 'UKC248102', true);

-- The form of entry 1, as a comparable line.
CREATE FUNCTION pg_temp.form2481() RETURNS text LANGUAGE sql AS $$
  SELECT COALESCE((
    SELECT format('paid=%s payments=%s',
                  COALESCE(en.paid_amount, 0)::numeric(10, 2),
                  COALESCE((SELECT string_agg(sp.amount::numeric(10, 2)::text || ':' ||
                                              COALESCE(sp.client_payment_id::text, 'none'),
                                              ',' ORDER BY sp.amount)
                              FROM public.show_payments sp
                             WHERE sp.enrollment_id = en.id AND sp.kind = 'payment'), 'none'))
      FROM public.entries e
      JOIN public.enrollments en ON en.id = e.registration_id
     WHERE e.id = '00000000-0000-0000-0000-000002481a01'),
    'none') $$;
GRANT EXECUTE ON FUNCTION pg_temp.form2481() TO authenticated;

-- --- the secretary's replicated late entries (pay at show) -------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002481b02', true);

INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, handler_id, handler,
                            entry_status, payment_status, payment_method, entry_fee,
                            is_day_of_show, submitted_at)
VALUES ('00000000-0000-0000-0000-000002481a01', '00000000-0000-0000-0000-000002481c11',
        '00000000-0000-0000-0000-000002481c21', '00000000-0000-0000-0000-000002481c31',
        '00000000-0000-0000-0000-000002481d01', '00000000-0000-0000-0000-000002481e01',
        'MYK9-2481 Handler', 'confirmed', 'pending', 'cash', 30, true, now()),
       ('00000000-0000-0000-0000-000002481a02', '00000000-0000-0000-0000-000002481c11',
        '00000000-0000-0000-0000-000002481c21', '00000000-0000-0000-0000-000002481c31',
        '00000000-0000-0000-0000-000002481d02', NULL,
        'MYK9-2481 Handler', 'confirmed', 'pending', 'cash', 30, true, now());

-- The device's queued payment, sent once the entry is on the server: $20 by check.
SELECT public.record_entry_form_payment(
  '00000000-0000-0000-0000-000002481a01', 20, 'check',
  (now() AT TIME ZONE 'UTC')::date, 'CHK-2481', NULL,
  '00000000-0000-0000-0000-000002481f01');

DO $$
BEGIN
  IF pg_temp.form2481() IS DISTINCT FROM
       'paid=20.00 payments=20.00:00000000-0000-0000-0000-000002481f01' THEN
    RAISE EXCEPTION 'FAIL the payment is not on the entry''s form once: [%]', pg_temp.form2481();
  END IF;
  RAISE NOTICE 'PASS a payment named by its entry lands on the form the server attached';
END;
$$;

-- The same queued payment sent again (its answer was lost): nothing more is recorded.
SELECT public.record_entry_form_payment(
  '00000000-0000-0000-0000-000002481a01', 20, 'check',
  (now() AT TIME ZONE 'UTC')::date, 'CHK-2481', NULL,
  '00000000-0000-0000-0000-000002481f01');

DO $$
BEGIN
  IF pg_temp.form2481() IS DISTINCT FROM
       'paid=20.00 payments=20.00:00000000-0000-0000-0000-000002481f01' THEN
    RAISE EXCEPTION 'FAIL a replay recorded the payment again: [%]', pg_temp.form2481();
  END IF;
  RAISE NOTICE 'PASS a replay of the same client payment id records nothing more';
END;
$$;

-- Refusals, each recording nothing.
DO $$
DECLARE
  v_state text;
  v_message text;
BEGIN
  -- The same id with another check number: record_enrollment_payment's own refusal.
  BEGIN
    PERFORM public.record_entry_form_payment(
      '00000000-0000-0000-0000-000002481a01', 20, 'check',
      (now() AT TIME ZONE 'UTC')::date, 'CHK-OTHER', NULL,
      '00000000-0000-0000-0000-000002481f01');
    RAISE EXCEPTION 'FAIL a replay with a changed check number was accepted';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT;
    IF v_state <> '22023' OR v_message NOT LIKE '%different received date or reference%' THEN
      RAISE EXCEPTION 'FAIL changed check number: % %', v_state, v_message;
    END IF;
  END;

  BEGIN
    PERFORM public.record_entry_form_payment(
      '00000000-0000-0000-0000-000002481a99', 20, 'cash', NULL, NULL, NULL,
      '00000000-0000-0000-0000-000002481f02');
    RAISE EXCEPTION 'FAIL a payment on an unknown entry was accepted';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT;
    IF v_state <> '22023' OR v_message NOT LIKE '%not found%' THEN
      RAISE EXCEPTION 'FAIL unknown entry: % %', v_state, v_message;
    END IF;
  END;

  BEGIN
    PERFORM public.record_entry_form_payment(
      '00000000-0000-0000-0000-000002481a02', 20, 'cash', NULL, NULL, NULL,
      '00000000-0000-0000-0000-000002481f03');
    RAISE EXCEPTION 'FAIL a payment on an entry with no form was accepted';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT;
    IF v_state <> '22023' OR v_message NOT LIKE '%has no entry form%' THEN
      RAISE EXCEPTION 'FAIL entry with no form: % %', v_state, v_message;
    END IF;
  END;

  BEGIN
    PERFORM public.record_entry_form_payment(
      '00000000-0000-0000-0000-000002481a01', 5, 'cash', NULL, NULL, NULL, NULL);
    RAISE EXCEPTION 'FAIL a payment with no client payment id was accepted';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT;
    IF v_state <> '22023' OR v_message NOT LIKE '%client payment id%' THEN
      RAISE EXCEPTION 'FAIL no client payment id: % %', v_state, v_message;
    END IF;
  END;

  IF pg_temp.form2481() IS DISTINCT FROM
       'paid=20.00 payments=20.00:00000000-0000-0000-0000-000002481f01' THEN
    RAISE EXCEPTION 'FAIL a refusal recorded money: [%]', pg_temp.form2481();
  END IF;
  RAISE NOTICE 'PASS changed reference, unknown entry, no form and no id are refused (22023)';
END;
$$;

-- Callers who may not record money: refused 42501, also on the formless entry (the permission
-- answer comes before anything is said about the form).
DO $$
DECLARE
  v_caller text;
  v_entry text;
  v_state text;
BEGIN
  FOREACH v_caller IN ARRAY ARRAY['00000000-0000-0000-0000-000002481b03',
                                  '00000000-0000-0000-0000-000002481b04'] LOOP
    PERFORM set_config('request.jwt.claim.sub', v_caller, true);
    FOREACH v_entry IN ARRAY ARRAY['00000000-0000-0000-0000-000002481a01',
                                   '00000000-0000-0000-0000-000002481a02'] LOOP
      BEGIN
        PERFORM public.record_entry_form_payment(
          v_entry::uuid, 10, 'cash', NULL, NULL, NULL, gen_random_uuid());
        RAISE EXCEPTION 'FAIL % recorded a payment on %', v_caller, v_entry;
      EXCEPTION WHEN others THEN
        GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE;
        IF v_state <> '42501' THEN
          RAISE EXCEPTION 'FAIL % on % was refused with % (expected 42501)', v_caller, v_entry, v_state;
        END IF;
      END;
    END LOOP;
  END LOOP;
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002481b02', true);
  IF pg_temp.form2481() IS DISTINCT FROM
       'paid=20.00 payments=20.00:00000000-0000-0000-0000-000002481f01' THEN
    RAISE EXCEPTION 'FAIL a refused caller recorded money: [%]', pg_temp.form2481();
  END IF;
  RAISE NOTICE 'PASS a club admin without the secretary role and an outsider are refused (42501)';
END;
$$;

RESET ROLE;

ROLLBACK;
