-- MYK9-2520: a desk payment the caller may not record is refused in plain words.
-- Behavioural contract for 20261201183700_myk9_2520_refuse_desk_payment_without_record_right.sql.
--
-- Asserts, each as the real caller, PostgREST-shaped (`authenticated`):
--   1. a secretary of ANOTHER club submitting secretary_paid for an exhibitor at this show is
--      refused 42501, "You can't record a payment for this club's show.", HINT
--      desk_payment_not_allowed; no entry, no form change and no submission record is left;
--   2. the same for group_payment, and for cash with p_payment (the staff flow's
--      "Cash received");
--   3. a club admin of THIS show's club without the secretary role, an office manager of the
--      show, is refused the same way for secretary_paid: the rule is the record-money right,
--      not the office-manager one, and the form is unchanged;
--   4. a secretary of THIS show's club submitting secretary_paid is recorded as before: the
--      entry is 'paid' and the form's paid_amount grows by the fee;
--   5. an exhibitor's own 'check' (not paid yet) is not refused: the entry is pending and the
--      form owes, with no money recorded.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.
-- Runs in CI (scripts/qa/run-behavioral-sql-tests.sh) or locally with `pnpm qa:sql-local`.

BEGIN;

-- Same reason as myk9_677_submit_entries_payment_test.sql: the fixture show takes online
-- entries. Transaction-local; the ROLLBACK restores the column default.
ALTER TABLE public.shows ALTER COLUMN online_entries_enabled SET DEFAULT true;

-- Schema-only databases carry no seeded roles; match entries_insert_show_scope_test.sql.
INSERT INTO public.roles (id, name, description, is_system)
VALUES ('00000000-0000-0000-0000-000000002a81', 'secretary', 'MYK9-2520 fixture', true)
ON CONFLICT (name) DO NOTHING;
INSERT INTO public.roles (id, name, description, is_system)
VALUES ('00000000-0000-0000-0000-000000002a82', 'club_admin', 'MYK9-2520 fixture', true)
ON CONFLICT (name) DO NOTHING;

-- Club A runs the show; club B is another club.
INSERT INTO public.clubs (id, name)
VALUES
  ('00000000-0000-0000-0000-000000002a10', 'MYK9-2520 Club A'),
  ('00000000-0000-0000-0000-000000002b10', 'MYK9-2520 Club B');
-- MYK9-3918: these clubs are approved, so their staff may enter any dog.
UPDATE public.clubs SET authorized_at = now() WHERE authorized_at IS NULL;

-- Entries open, show a month out: every entry is a 30.00 pre-entry.
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date,
                          accept_check_payments, accept_cash_payments,
                          pre_entry_fee, day_of_show_fee)
SELECT '00000000-0000-0000-0000-000000002a11', 'MYK9-2520 Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       '00000000-0000-0000-0000-000000002a10', 'published',
       (today - 30)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, 30, 35
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES ('00000000-0000-0000-0000-000000002a21', '00000000-0000-0000-0000-000000002a11',
        'MYK9-2520 Trial', (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee)
VALUES ('00000000-0000-0000-0000-000000002a31', '00000000-0000-0000-0000-000000002a21',
        'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30);

-- e1 the exhibitor who signs in (owns d1), e2 a mail-in exhibitor (owns d2),
-- sa the secretary of club A, sb the secretary of club B.
INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  ('00000000-0000-0000-0000-000000002ae1', 'MYK9-2520', 'Exhibitor', 'myk9-2520-exhibitor@example.test'),
  ('00000000-0000-0000-0000-000000002ae2', 'MYK9-2520', 'MailIn', 'myk9-2520-mailin@example.test'),
  ('00000000-0000-0000-0000-000000002aa5', 'MYK9-2520', 'SecretaryA', 'myk9-2520-secretary-a@example.test'),
  ('00000000-0000-0000-0000-000000002ab5', 'MYK9-2520', 'SecretaryB', 'myk9-2520-secretary-b@example.test'),
  ('00000000-0000-0000-0000-000000002ac9', 'MYK9-2520', 'AdminA', 'myk9-2520-admin-a@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000000002be1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2520-exhibitor@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000002ba5', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2520-secretary-a@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000002bb5', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2520-secretary-b@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000002bc9', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2520-admin-a@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false);

UPDATE public.people
SET auth_user_id = fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000000002ae1'::uuid, '00000000-0000-0000-0000-000000002be1'::uuid),
  ('00000000-0000-0000-0000-000000002aa5'::uuid, '00000000-0000-0000-0000-000000002ba5'::uuid),
  ('00000000-0000-0000-0000-000000002ab5'::uuid, '00000000-0000-0000-0000-000000002bb5'::uuid),
  ('00000000-0000-0000-0000-000000002ac9'::uuid, '00000000-0000-0000-0000-000000002bc9'::uuid)
) AS fixture(person_id, auth_id)
WHERE public.people.id = fixture.person_id;

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT fixture.person_id, roles.id, fixture.club_id, true, fixture.auth_id
FROM public.roles,
     (VALUES
       ('00000000-0000-0000-0000-000000002aa5'::uuid, '00000000-0000-0000-0000-000000002a10'::uuid,
        '00000000-0000-0000-0000-000000002ba5'::uuid),
       ('00000000-0000-0000-0000-000000002ab5'::uuid, '00000000-0000-0000-0000-000000002b10'::uuid,
        '00000000-0000-0000-0000-000000002bb5'::uuid)
     ) AS fixture(person_id, club_id, auth_id)
WHERE roles.name = 'secretary';

-- The club admin of club A, with no secretary role.
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000000002ac9', roles.id,
       '00000000-0000-0000-0000-000000002a10', true, '00000000-0000-0000-0000-000000002bc9'
FROM public.roles
WHERE roles.name = 'club_admin';

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES
  ('00000000-0000-0000-0000-000000002ad1', 'MYK9-2520 Dog 1', 'One', 'Beagle', 'active',
   '00000000-0000-0000-0000-000000002ae1'),
  ('00000000-0000-0000-0000-000000002ad2', 'MYK9-2520 Dog 2', 'Two', 'Beagle', 'active',
   '00000000-0000-0000-0000-000000002ae2');

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES
  ('00000000-0000-0000-0000-000000002ad1', 'UKC', 'UKC25200001', true),
  ('00000000-0000-0000-0000-000000002ad2', 'UKC', 'UKC25200002', true);

-- f1 the signed-in exhibitor's form, f2 the mail-in exhibitor's.
INSERT INTO public.enrollments (id, show_id, handler_id, payment_status)
VALUES
  ('00000000-0000-0000-0000-000000002af1', '00000000-0000-0000-0000-000000002a11',
   '00000000-0000-0000-0000-000000002ae1', 'pending'),
  ('00000000-0000-0000-0000-000000002af2', '00000000-0000-0000-0000-000000002a11',
   '00000000-0000-0000-0000-000000002ae2', 'pending');

-- `handle_new_user` adopts the pre-seeded people row by email and creates the exhibitor
-- profile itself (see submit_entries_started_class_test.sql); without it case 4 would fail
-- on "registration does not belong to the caller" for the wrong reason.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.exhibitor_profiles
     WHERE person_id = '00000000-0000-0000-0000-000000002ae1'
  ) THEN
    RAISE EXCEPTION 'FAIL setup: the exhibitor has no exhibitor profile';
  END IF;
END;
$$;

-- One form's money and entries, as one comparable line.
CREATE FUNCTION pg_temp.form2520(p_form uuid) RETURNS text
LANGUAGE sql AS $$
  SELECT format('paid=%s status=%s method=%s entries=%s ledger=%s',
                COALESCE(en.paid_amount, 0)::numeric(10, 2), en.payment_status,
                COALESCE(en.payment_method, 'none'),
                (SELECT COALESCE(string_agg(e.payment_status, ',' ORDER BY e.id), 'none')
                   FROM public.entries e
                  WHERE e.registration_id = en.id AND e.deleted_at IS NULL),
                (SELECT count(*) FROM public.show_payments sp WHERE sp.enrollment_id = en.id))
    FROM public.enrollments en
   WHERE en.id = p_form $$;

CREATE TEMP TABLE t2520_refusals (label text, sqlstate text, message text, hint text)
  ON COMMIT DROP;
GRANT ALL ON t2520_refusals TO authenticated;

-- 1 and 2. The secretary of club B, at club A's show, for the mail-in exhibitor.
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_state text;
  v_message text;
  v_hint text;
  v_case record;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000002bb5', true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', '00000000-0000-0000-0000-000000002bb5',
                       'role', 'authenticated')::text, true);

  FOR v_case IN
    SELECT *
      FROM (VALUES
        ('secretary_paid', 'secretary_paid', NULL::jsonb, '00000000-0000-0000-0000-000000002ac1'::uuid),
        ('group_payment', 'group_payment', NULL::jsonb, '00000000-0000-0000-0000-000000002ac2'::uuid),
        ('cash received', 'cash', jsonb_build_object('method', 'cash'),
         '00000000-0000-0000-0000-000000002ac3'::uuid)
      ) AS c(label, method, payment, submission_id)
  LOOP
    v_state := NULL;
    v_message := NULL;
    v_hint := NULL;
    BEGIN
      PERFORM public.submit_show_entries(
        '00000000-0000-0000-0000-000000002a11', '00000000-0000-0000-0000-000000002af2',
        jsonb_build_array(jsonb_build_object(
          'dog_id', '00000000-0000-0000-0000-000000002ad2',
          'class_id', '00000000-0000-0000-0000-000000002a31',
          'handler_name', 'MYK9-2520 MailIn', 'client_fee_cents', 3000)),
        v_case.submission_id, v_case.method, v_case.payment);
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT,
                              v_hint = PG_EXCEPTION_HINT;
    END;
    INSERT INTO t2520_refusals VALUES (v_case.label, v_state, v_message, v_hint);
  END LOOP;
END;
$$;

RESET ROLE;
DO $$
DECLARE
  v_row record;
  v_form text;
BEGIN
  FOR v_row IN SELECT * FROM t2520_refusals LOOP
    IF v_row.sqlstate IS DISTINCT FROM '42501'
       OR v_row.message IS DISTINCT FROM 'You can''t record a payment for this club''s show.'
       OR v_row.hint IS DISTINCT FROM 'desk_payment_not_allowed' THEN
      RAISE EXCEPTION 'FAIL another club''s secretary, %: got state %, message [%], hint [%]',
        v_row.label, v_row.sqlstate, v_row.message, v_row.hint;
    END IF;
    RAISE NOTICE 'PASS another club''s secretary is refused %, in plain words', v_row.label;
  END LOOP;
  IF (SELECT count(*) FROM t2520_refusals) <> 3 THEN
    RAISE EXCEPTION 'FAIL expected 3 refusal cases, got %', (SELECT count(*) FROM t2520_refusals);
  END IF;

  v_form := pg_temp.form2520('00000000-0000-0000-0000-000000002af2');
  IF v_form IS DISTINCT FROM 'paid=0.00 status=pending method=online entries=none ledger=0' THEN
    RAISE EXCEPTION 'FAIL the refused submissions left something on the form: %', v_form;
  END IF;
  IF EXISTS (SELECT 1 FROM public.entries e
              WHERE e.show_id = '00000000-0000-0000-0000-000000002a11') THEN
    RAISE EXCEPTION 'FAIL a refused submission left an entry on the show';
  END IF;
  IF EXISTS (SELECT 1 FROM public.entry_submissions es
              WHERE es.id IN ('00000000-0000-0000-0000-000000002ac1',
                              '00000000-0000-0000-0000-000000002ac2',
                              '00000000-0000-0000-0000-000000002ac3')) THEN
    RAISE EXCEPTION 'FAIL a refused submission was recorded as done';
  END IF;
  RAISE NOTICE 'PASS a refused submission leaves no entry, no form change and no record';
END;
$$;

-- 3. A club admin of club A (no secretary role) is an office manager of this show, yet is
-- refused: the rule is the record-money right, not ownership or the office-manager one.
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_state text;
  v_message text;
  v_hint text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000002bc9', true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', '00000000-0000-0000-0000-000000002bc9',
                       'role', 'authenticated')::text, true);
  IF NOT public.is_show_office_manager('00000000-0000-0000-0000-000000002a11') THEN
    RAISE EXCEPTION 'FAIL setup: the club admin is not an office manager of the show';
  END IF;
  BEGIN
    PERFORM public.submit_show_entries(
      '00000000-0000-0000-0000-000000002a11', '00000000-0000-0000-0000-000000002af2',
      jsonb_build_array(jsonb_build_object(
        'dog_id', '00000000-0000-0000-0000-000000002ad2',
        'class_id', '00000000-0000-0000-0000-000000002a31',
        'handler_name', 'MYK9-2520 MailIn', 'client_fee_cents', 3000)),
      '00000000-0000-0000-0000-000000002ac6', 'secretary_paid');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT,
                            v_hint = PG_EXCEPTION_HINT;
  END;
  INSERT INTO t2520_refusals VALUES ('club admin', v_state, v_message, v_hint);
END;
$$;

RESET ROLE;
DO $$
DECLARE
  v_row record := (SELECT r FROM t2520_refusals r WHERE label = 'club admin');
  v_form text := pg_temp.form2520('00000000-0000-0000-0000-000000002af2');
BEGIN
  IF v_row.sqlstate IS DISTINCT FROM '42501'
     OR v_row.message IS DISTINCT FROM 'You can''t record a payment for this club''s show.'
     OR v_row.hint IS DISTINCT FROM 'desk_payment_not_allowed' THEN
    RAISE EXCEPTION 'FAIL club admin without the secretary role: got state %, message [%], hint [%]',
      v_row.sqlstate, v_row.message, v_row.hint;
  END IF;
  IF v_form IS DISTINCT FROM 'paid=0.00 status=pending method=online entries=none ledger=0' THEN
    RAISE EXCEPTION 'FAIL the club admin''s refusal changed the form: %', v_form;
  END IF;
  RAISE NOTICE 'PASS a club admin without the secretary role is refused secretary_paid';
END;
$$;

-- 4. The secretary of club A records secretary_paid as before.
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_result jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000002ba5', true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', '00000000-0000-0000-0000-000000002ba5',
                       'role', 'authenticated')::text, true);
  v_result := public.submit_show_entries(
    '00000000-0000-0000-0000-000000002a11', '00000000-0000-0000-0000-000000002af2',
    jsonb_build_array(jsonb_build_object(
      'dog_id', '00000000-0000-0000-0000-000000002ad2',
      'class_id', '00000000-0000-0000-0000-000000002a31',
      'handler_name', 'MYK9-2520 MailIn', 'client_fee_cents', 3000)),
    '00000000-0000-0000-0000-000000002ac4', 'secretary_paid');
  IF jsonb_array_length(v_result->'entries') <> 1 THEN
    RAISE EXCEPTION 'FAIL this club''s secretary: expected one entry, got %', v_result;
  END IF;
END;
$$;

RESET ROLE;
DO $$
DECLARE
  v_form text := pg_temp.form2520('00000000-0000-0000-0000-000000002af2');
BEGIN
  IF v_form IS DISTINCT FROM 'paid=30.00 status=paid method=secretary_paid entries=paid ledger=0' THEN
    RAISE EXCEPTION 'FAIL this club''s secretary: form reads %', v_form;
  END IF;
  RAISE NOTICE 'PASS this club''s secretary records secretary_paid as before: %', v_form;
END;
$$;

-- 5. The exhibitor's own check, not paid yet: not refused, the form owes.
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  v_result jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000002be1', true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', '00000000-0000-0000-0000-000000002be1',
                       'role', 'authenticated')::text, true);
  v_result := public.submit_show_entries(
    '00000000-0000-0000-0000-000000002a11', '00000000-0000-0000-0000-000000002af1',
    jsonb_build_array(jsonb_build_object(
      'dog_id', '00000000-0000-0000-0000-000000002ad1',
      'class_id', '00000000-0000-0000-0000-000000002a31',
      'handler_name', 'MYK9-2520 Exhibitor', 'client_fee_cents', 3000)),
    '00000000-0000-0000-0000-000000002ac5', 'check');
  IF jsonb_array_length(v_result->'entries') <> 1 THEN
    RAISE EXCEPTION 'FAIL the exhibitor''s check: expected one entry, got %', v_result;
  END IF;
END;
$$;

RESET ROLE;
DO $$
DECLARE
  v_form text := pg_temp.form2520('00000000-0000-0000-0000-000000002af1');
BEGIN
  IF v_form IS DISTINCT FROM 'paid=0.00 status=pending method=check entries=pending ledger=0' THEN
    RAISE EXCEPTION 'FAIL the exhibitor''s check: form reads %', v_form;
  END IF;
  RAISE NOTICE 'PASS an exhibitor''s check is taken and the form owes: %', v_form;
END;
$$;

ROLLBACK;
