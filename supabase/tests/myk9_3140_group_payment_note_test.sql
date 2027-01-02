-- MYK9-3140 behavioral contract for 20261220064300_myk9_3140_group_payment_note.sql.
--
-- A club or group payment recorded through submit_show_entries keeps its own batch reference
-- on its own ledger row:
--   1. p_payment->>'note' lands on the show_payments row's note; the reference stays NULL and
--      the form's check number is not filled from it;
--   2. a second club-paid submission onto the same form under another batch adds its own row
--      with its own note, and the first row's note is unchanged;
--   3. a blank note is stored as NULL.
--
--   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/myk9_3140_group_payment_note_test.sql
-- All fixtures roll back.

BEGIN;

-- Online entries ON for the fixture show, as in myk9_677_submit_entries_payment_test.sql
-- (MYK9-979); transaction-local, restored by the ROLLBACK below.
ALTER TABLE public.shows ALTER COLUMN online_entries_enabled SET DEFAULT true;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000003140a10', 'MYK9-3140 Submit Club');
-- MYK9-3918: these clubs are approved, so their staff may enter any dog.
UPDATE public.clubs SET authorized_at = now() WHERE authorized_at IS NULL;

-- Entries open, show a month out: every entry is a 30.00 pre-entry.
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date,
                          accept_check_payments, accept_cash_payments,
                          pre_entry_fee, day_of_show_fee)
SELECT '00000000-0000-0000-0000-000003140a11', 'MYK9-3140 Submit Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       '00000000-0000-0000-0000-000003140a10', 'published',
       (today - 30)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, 30, 35
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES ('00000000-0000-0000-0000-000003140a21', '00000000-0000-0000-0000-000003140a11',
        'MYK9-3140 Trial', (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee)
VALUES
  ('00000000-0000-0000-0000-000003140a31', '00000000-0000-0000-0000-000003140a21',
   'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30),
  ('00000000-0000-0000-0000-000003140a32', '00000000-0000-0000-0000-000003140a21',
   'Container Novice A', 'Container', 'Novice', 'upcoming', 'manual', 30),
  ('00000000-0000-0000-0000-000003140a33', '00000000-0000-0000-0000-000003140a21',
   'Exterior Novice A', 'Exterior', 'Novice', 'upcoming', 'manual', 30);

INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  ('00000000-0000-0000-0000-000003140a01', 'MYK9-3140', 'Exhibitor', 'myk9-3140-exhibitor@example.test'),
  ('00000000-0000-0000-0000-000003140a02', 'MYK9-3140', 'Secretary', 'myk9-3140-secretary@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000003140b01', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3140-exhibitor@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000003140b02', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3140-secretary@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false);

UPDATE public.people
SET auth_user_id = fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000003140a01'::uuid, '00000000-0000-0000-0000-000003140b01'::uuid),
  ('00000000-0000-0000-0000-000003140a02'::uuid, '00000000-0000-0000-0000-000003140b02'::uuid)
) AS fixture(person_id, auth_id)
WHERE public.people.id = fixture.person_id;

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000003140a02', roles.id,
       '00000000-0000-0000-0000-000003140a10', true,
       '00000000-0000-0000-0000-000003140b02'
FROM public.roles WHERE roles.name = 'secretary';

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES ('00000000-0000-0000-0000-000003140a41', 'MYK9-3140 Dog', 'Ledger', 'Beagle', 'active',
        '00000000-0000-0000-0000-000003140a01');

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES ('00000000-0000-0000-0000-000003140a41', 'UKC', 'UKC31400001', true);

INSERT INTO public.enrollments (id, show_id, handler_id, payment_status)
VALUES ('00000000-0000-0000-0000-000003140a51', '00000000-0000-0000-0000-000003140a11',
        '00000000-0000-0000-0000-000003140a01', 'pending');

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_rows integer;
  v_notes text[];
  v_refs integer;
  v_check_number text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003140b02', true);

  -- 1. a club-paid check with its batch reference in the note.
  PERFORM public.submit_show_entries(
    '00000000-0000-0000-0000-000003140a11', '00000000-0000-0000-0000-000003140a51',
    jsonb_build_array(jsonb_build_object(
      'dog_id', '00000000-0000-0000-0000-000003140a41',
      'class_id', '00000000-0000-0000-0000-000003140a31',
      'handler_name', 'MYK9-3140 Exhibitor', 'client_fee_cents', 3000)),
    '00000000-0000-0000-0000-000003140a61', 'check',
    jsonb_build_object('method', 'check', 'received_on', NULL, 'reference', NULL,
                       'note', 'Club or group reference: Club batch 7'));

  SELECT count(*), array_agg(note ORDER BY created_at, id), count(reference)
    INTO v_rows, v_notes, v_refs
    FROM public.show_payments WHERE enrollment_id = '00000000-0000-0000-0000-000003140a51';
  SELECT check_number INTO v_check_number
    FROM public.enrollments WHERE id = '00000000-0000-0000-0000-000003140a51';
  IF v_rows <> 1 OR v_notes IS DISTINCT FROM ARRAY['Club or group reference: Club batch 7']
     OR v_refs <> 0 OR v_check_number IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL case 1: rows %, notes %, references %, check number %',
      v_rows, v_notes, v_refs, v_check_number;
  END IF;
  RAISE NOTICE 'PASS a club or group payment keeps its batch reference in its own note';

  -- 2. a second club-paid submission onto the same form, another batch.
  PERFORM public.submit_show_entries(
    '00000000-0000-0000-0000-000003140a11', '00000000-0000-0000-0000-000003140a51',
    jsonb_build_array(jsonb_build_object(
      'dog_id', '00000000-0000-0000-0000-000003140a41',
      'class_id', '00000000-0000-0000-0000-000003140a32',
      'handler_name', 'MYK9-3140 Exhibitor', 'client_fee_cents', 3000)),
    '00000000-0000-0000-0000-000003140a62', 'check',
    jsonb_build_object('method', 'check', 'note', '  Club or group reference: Club batch 8  '));

  SELECT count(*), count(reference) INTO v_rows, v_refs
    FROM public.show_payments WHERE enrollment_id = '00000000-0000-0000-0000-000003140a51';
  SELECT array_agg(note ORDER BY client_payment_id) INTO v_notes
    FROM public.show_payments WHERE enrollment_id = '00000000-0000-0000-0000-000003140a51';
  SELECT check_number INTO v_check_number
    FROM public.enrollments WHERE id = '00000000-0000-0000-0000-000003140a51';
  IF v_rows <> 2
     OR v_notes IS DISTINCT FROM ARRAY['Club or group reference: Club batch 7', 'Club or group reference: Club batch 8']
     OR v_refs <> 0 OR v_check_number IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL case 2: rows %, notes %, references %, check number %',
      v_rows, v_notes, v_refs, v_check_number;
  END IF;
  RAISE NOTICE 'PASS a second batch on the same form keeps both payments'' own references';

  -- 3. a blank note is none.
  PERFORM public.submit_show_entries(
    '00000000-0000-0000-0000-000003140a11', '00000000-0000-0000-0000-000003140a51',
    jsonb_build_array(jsonb_build_object(
      'dog_id', '00000000-0000-0000-0000-000003140a41',
      'class_id', '00000000-0000-0000-0000-000003140a33',
      'handler_name', 'MYK9-3140 Exhibitor', 'client_fee_cents', 3000)),
    '00000000-0000-0000-0000-000003140a63', 'cash',
    jsonb_build_object('method', 'cash', 'note', '   '));

  SELECT count(*) INTO v_rows FROM public.show_payments
   WHERE client_payment_id = '00000000-0000-0000-0000-000003140a63' AND note IS NULL;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'FAIL case 3: a blank note was not stored as NULL (% rows)', v_rows;
  END IF;
  RAISE NOTICE 'PASS a blank note is stored as none';
END;
$$;

ROLLBACK;
