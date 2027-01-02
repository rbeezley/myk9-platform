-- MYK9-2789: an offline desk late entry that arrives paid is refused, in plain words, when the
-- person syncing it may not record money on the show.
-- Behavioural contract for 20261206021300_myk9_2789_refuse_unrecordable_desk_money.sql.
--
-- The INSERT is shaped like submitOfflineLateEntry's replicated row (no registration_id).
--   (1) a club admin with no secretary grant, paid cash $30: refused 42501 with the MYK9-2520
--       sentence and hint; no entry, no form, no ledger row, no confirmation number taken;
--   (2) the same for a dog with no owner (the entry-level ledger path) and for paid check and
--       secretary_paid;
--   (3) a club admin of this club who is secretary of ANOTHER club (MYK9-2632): refused;
--   (4) the club admin's pay-at-show (pending) and waived entries still save;
--   (5) the show's secretary's same paid cash insert records the money once;
--   (6) a signed-in person who cannot manage the show still gets the RLS refusal, not this one;
--   (7) the seed session (postgres, no person) is untouched.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.
-- Runs in CI (scripts/qa/run-behavioral-sql-tests.sh) or locally with `pnpm qa:sql-local`.

BEGIN;

ALTER TABLE public.shows ALTER COLUMN online_entries_enabled SET DEFAULT true;

-- --- catalog ----------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgrelid = 'public.entries'::regclass
                    AND tgname = 'trg_zy_entries_refuse_unrecordable_desk_money'
                    AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'FAIL the MYK9-2789 trigger is missing';
  END IF;
  IF has_function_privilege('authenticated', 'private.entries_refuse_unrecordable_desk_money()', 'EXECUTE')
     OR has_function_privilege('anon', 'private.entries_refuse_unrecordable_desk_money()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL the MYK9-2789 trigger function is executable by a client role';
  END IF;
  -- Fires before the form is attached, so a refused insert never takes a confirmation number.
  IF 'trg_zy_entries_refuse_unrecordable_desk_money' >= 'trg_zz_entries_attach_entry_form' THEN
    RAISE EXCEPTION 'FAIL the refusal sorts after the form attach trigger';
  END IF;
  RAISE NOTICE 'PASS trigger present, not callable by clients, fires before the form attach';
END;
$$;

-- --- fixtures ---------------------------------------------------------------
INSERT INTO public.roles (id, name, description, is_system)
VALUES
  ('00000000-0000-0000-0000-000002789801', 'secretary', 'MYK9-2789 fixture', true),
  ('00000000-0000-0000-0000-000002789802', 'club_admin', 'MYK9-2789 fixture', true)
ON CONFLICT (name) DO NOTHING;

-- c10: the show's club. c20: another club.
INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000002789c10', 'MYK9-2789 Club'),
       ('00000000-0000-0000-0000-000002789c20', 'MYK9-2789 Other Club');
-- MYK9-3918: these clubs are approved, so their staff may enter any dog.
UPDATE public.clubs SET authorized_at = now() WHERE authorized_at IS NULL;

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date,
                          accept_check_payments, accept_cash_payments,
                          pre_entry_fee, day_of_show_fee)
SELECT '00000000-0000-0000-0000-000002789c11', 'MYK9-2789 Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       '00000000-0000-0000-0000-000002789c10', 'published',
       (today - 30)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, 30, 35
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES ('00000000-0000-0000-0000-000002789c21', '00000000-0000-0000-0000-000002789c11',
        'MYK9-2789 Trial', (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee)
VALUES ('00000000-0000-0000-0000-000002789c31', '00000000-0000-0000-0000-000002789c21',
        'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30);

-- Staff: b02 the show's secretary; b03 the club's admin, no secretary grant; b05 the club's
-- admin who is secretary of the other club; b04 a signed-in person with no role.
INSERT INTO public.people (id, first_name, last_name, email)
SELECT ('00000000-0000-0000-0000-000002789c0' || n)::uuid, 'MYK9-2789', 'Staff ' || n,
       'myk9-2789-staff-' || n || '@example.test'
  FROM generate_series(2, 5) AS n;
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT ('00000000-0000-0000-0000-000002789b0' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'myk9-2789-staff-' || n || '@example.test', '', now(),
       now(), now(), '{}', '{}', false, false, false
  FROM generate_series(2, 5) AS n;
UPDATE public.people p
   SET auth_user_id = ('00000000-0000-0000-0000-000002789b0' || right(p.id::text, 1))::uuid
 WHERE p.id IN ('00000000-0000-0000-0000-000002789c02', '00000000-0000-0000-0000-000002789c03',
                '00000000-0000-0000-0000-000002789c04', '00000000-0000-0000-0000-000002789c05');
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT g.person::uuid, r.id, g.club::uuid, true, g.auth::uuid
  FROM (VALUES
    ('00000000-0000-0000-0000-000002789c02', 'secretary', '00000000-0000-0000-0000-000002789c10',
     '00000000-0000-0000-0000-000002789b02'),
    ('00000000-0000-0000-0000-000002789c03', 'club_admin', '00000000-0000-0000-0000-000002789c10',
     '00000000-0000-0000-0000-000002789b03'),
    ('00000000-0000-0000-0000-000002789c05', 'club_admin', '00000000-0000-0000-0000-000002789c10',
     '00000000-0000-0000-0000-000002789b05'),
    ('00000000-0000-0000-0000-000002789c05', 'secretary', '00000000-0000-0000-0000-000002789c20',
     '00000000-0000-0000-0000-000002789b05')
  ) AS g(person, role, club, auth)
  JOIN public.roles r ON r.name = g.role;

-- One exhibitor and one dog per case: people ...e<nn>, dogs ...d<nn>, entries ...a<nn>.
-- Dog 9 has no owner.
CREATE FUNCTION pg_temp.e(p_n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-000002789e' || lpad(p_n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.d(p_n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-000002789d' || lpad(p_n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.en(p_n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-0000-0000-000002789a' || lpad(p_n::text, 2, '0'))::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.e(int), pg_temp.d(int), pg_temp.en(int) TO authenticated, service_role;

INSERT INTO public.people (id, first_name, last_name, email)
SELECT pg_temp.e(n), 'MYK9-2789', 'Exhibitor ' || n, 'myk9-2789-exhibitor-' || n || '@example.test'
  FROM generate_series(1, 12) AS n;
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
SELECT pg_temp.d(n), 'MYK9-2789 Dog ' || n, 'Cap', 'Beagle', 'active',
       CASE WHEN n = 9 THEN NULL ELSE pg_temp.e(n) END
  FROM generate_series(1, 12) AS n;
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT pg_temp.d(n), 'UKC', 'UKC2789' || lpad(n::text, 2, '0'), true
  FROM generate_series(1, 12) AS n;

-- A desk INSERT shaped like submitOfflineLateEntry's replicated row.
CREATE FUNCTION pg_temp.desk_insert(
  p_n int, p_status text, p_method text, p_fee numeric
) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, handler_id, handler,
                              entry_status, payment_status, payment_method, entry_fee,
                              payment_reference, is_day_of_show, submitted_at)
  VALUES (pg_temp.en(p_n), '00000000-0000-0000-0000-000002789c11',
          '00000000-0000-0000-0000-000002789c21', '00000000-0000-0000-0000-000002789c31',
          pg_temp.d(p_n), CASE WHEN p_n = 9 THEN NULL ELSE pg_temp.e(p_n) END, 'MYK9-2789 Handler',
          'confirmed', p_status, p_method, p_fee, 'R-2789', true, now()) $$;
GRANT EXECUTE ON FUNCTION pg_temp.desk_insert(int, text, text, numeric) TO authenticated, service_role;

-- Everything a refused insert could have left, for one case.
CREATE FUNCTION pg_temp.left_behind(p_n int) RETURNS text LANGUAGE sql AS $$
  SELECT format('entries=%s forms=%s payments=%s',
    (SELECT count(*) FROM public.entries WHERE id = pg_temp.en(p_n) OR dog_id = pg_temp.d(p_n)),
    (SELECT count(*) FROM public.enrollments
      WHERE show_id = '00000000-0000-0000-0000-000002789c11' AND handler_id = pg_temp.e(p_n)),
    (SELECT count(*) FROM public.show_payments
      WHERE show_id = '00000000-0000-0000-0000-000002789c11'
        AND (entry_id = pg_temp.en(p_n) OR client_payment_id = pg_temp.en(p_n)))) $$;

-- The insert, as caller p_auth, expected refused with the plain sentence and hint.
CREATE FUNCTION pg_temp.expect_refused(p_auth text, p_n int, p_method text, p_label text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_state text;
  v_message text;
  v_hint text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_auth, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', p_auth, 'role', 'authenticated', 'app_metadata', '{}'::json)::text, true);
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM pg_temp.desk_insert(p_n, 'paid', p_method, 30);
    RESET ROLE;
    RAISE EXCEPTION 'FAIL %: the paid % insert was accepted', p_label, p_method;
  EXCEPTION WHEN insufficient_privilege THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT,
                            v_hint = PG_EXCEPTION_HINT;
  END;
  RESET ROLE;
  IF v_state <> '42501'
     OR v_message <> 'You can''t record a payment for this club''s show.'
     OR v_hint IS DISTINCT FROM 'desk_payment_not_allowed' THEN
    RAISE EXCEPTION 'FAIL %: refused with [%] [%] [%]', p_label, v_state, v_message, v_hint;
  END IF;
  IF pg_temp.left_behind(p_n) <> 'entries=0 forms=0 payments=0' THEN
    RAISE EXCEPTION 'FAIL %: the refusal left %', p_label, pg_temp.left_behind(p_n);
  END IF;
  RAISE NOTICE 'PASS %: refused 42501 in plain words, nothing left', p_label;
END;
$$;

CREATE TEMP TABLE t2789_seq ON COMMIT DROP AS
  SELECT last_value, is_called FROM public.registration_confirmation_seq;

-- (1) (2) (3) refused.
SELECT pg_temp.expect_refused('00000000-0000-0000-0000-000002789b03', 1, 'cash',
  '(1) club admin with no secretary grant, paid cash');
SELECT pg_temp.expect_refused('00000000-0000-0000-0000-000002789b03', 2, 'check',
  '(2) club admin with no secretary grant, paid check');
SELECT pg_temp.expect_refused('00000000-0000-0000-0000-000002789b03', 3, 'secretary_paid',
  '(2) club admin with no secretary grant, secretary_paid');
SELECT pg_temp.expect_refused('00000000-0000-0000-0000-000002789b03', 9, 'cash',
  '(2) club admin with no secretary grant, paid cash, dog with no owner');
SELECT pg_temp.expect_refused('00000000-0000-0000-0000-000002789b05', 4, 'cash',
  '(3) club admin here who is secretary of another club, paid cash');

DO $$
BEGIN
  IF (SELECT last_value FROM public.registration_confirmation_seq)
       IS DISTINCT FROM (SELECT last_value FROM t2789_seq)
     OR (SELECT is_called FROM public.registration_confirmation_seq)
       IS DISTINCT FROM (SELECT is_called FROM t2789_seq) THEN
    RAISE EXCEPTION 'FAIL a refused insert took a confirmation number';
  END IF;
  RAISE NOTICE 'PASS the refused inserts took no confirmation number';
END;
$$;

-- (4) the club admin's entries that carry no money still save.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002789b03', true);
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000002789b03","role":"authenticated","app_metadata":{}}', true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.desk_insert(5, 'pending', 'cash', 30);
SELECT pg_temp.desk_insert(6, 'waived', 'waived', 0);
RESET ROLE;

-- (5) the show's secretary's same paid cash insert.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002789b02', true);
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000002789b02","role":"authenticated","app_metadata":{}}', true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.desk_insert(7, 'paid', 'cash', 30);
RESET ROLE;

-- (6) a signed-in person who cannot manage the show.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002789b04', true);
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000002789b04","role":"authenticated","app_metadata":{}}', true);
DO $$
DECLARE
  v_message text;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.desk_insert(8, 'paid', 'cash', 30);
  RAISE EXCEPTION 'FAIL a person who cannot manage the show inserted an entry';
EXCEPTION WHEN insufficient_privilege THEN
  GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
  IF v_message NOT LIKE '%row-level security%' THEN
    RAISE EXCEPTION 'FAIL a person who cannot manage the show got [%], not the RLS refusal', v_message;
  END IF;
  RAISE NOTICE 'PASS a person who cannot manage the show gets the RLS refusal';
END;
$$;
RESET ROLE;
SELECT set_config('request.jwt.claims', '', true);
SELECT set_config('request.jwt.claim.sub', '', true);

-- (7) the seed session (postgres, no person): untouched.
SELECT pg_temp.desk_insert(10, 'paid', 'cash', 30);

DO $$
DECLARE
  v_form record;
BEGIN
  -- (4)
  SELECT en.payment_status, en.total_amount, COALESCE(en.paid_amount, 0) AS paid
    INTO v_form
    FROM public.enrollments en
   WHERE en.show_id = '00000000-0000-0000-0000-000002789c11' AND en.handler_id = pg_temp.e(5);
  IF NOT FOUND OR v_form.payment_status <> 'pending' OR v_form.total_amount <> 3000
     OR v_form.paid <> 0 THEN
    RAISE EXCEPTION 'FAIL (4) the club admin''s pay-at-show entry: %', v_form;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.entries WHERE id = pg_temp.en(6)) THEN
    RAISE EXCEPTION 'FAIL (4) the club admin''s waived entry was not saved';
  END IF;
  RAISE NOTICE 'PASS (4) the club admin''s pay-at-show and waived entries still save';

  -- (5) recorded once: one form-parented payment row keyed on the entry, form paid by cash.
  SELECT en.payment_status, en.total_amount, COALESCE(en.paid_amount, 0) AS paid
    INTO v_form
    FROM public.enrollments en
   WHERE en.show_id = '00000000-0000-0000-0000-000002789c11' AND en.handler_id = pg_temp.e(7);
  IF NOT FOUND OR v_form.payment_status <> 'paid_by_cash' OR v_form.paid <> 30
     OR (SELECT count(*) FROM public.show_payments
          WHERE show_id = '00000000-0000-0000-0000-000002789c11' AND kind = 'payment'
            AND (entry_id = pg_temp.en(7) OR client_payment_id = pg_temp.en(7))) <> 1
     OR (SELECT sum(amount) FROM public.show_payments
          WHERE show_id = '00000000-0000-0000-0000-000002789c11' AND kind = 'payment'
            AND (entry_id = pg_temp.en(7) OR client_payment_id = pg_temp.en(7))) <> 30 THEN
    RAISE EXCEPTION 'FAIL (5) the secretary''s paid cash entry: form %, %', v_form,
      pg_temp.left_behind(7);
  END IF;
  RAISE NOTICE 'PASS (5) the show''s secretary''s paid cash entry records the money once';

  -- (7)
  IF NOT EXISTS (SELECT 1 FROM public.entries WHERE id = pg_temp.en(10)) THEN
    RAISE EXCEPTION 'FAIL (7) the seed session''s paid entry was refused';
  END IF;
  RAISE NOTICE 'PASS (7) the seed session is untouched';
END;
$$;

ROLLBACK;
