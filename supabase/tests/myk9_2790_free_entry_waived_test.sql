-- MYK9-2790: a club admin's "Free entry" (waived) submission no longer rolls back.
-- Behavioural contract for 20261205213900_myk9_2790_free_entry_waived_guard.sql.
--
-- People (Club X runs the show, Club Y runs no show here):
--   adminX   club admin of X, no secretary role anywhere (failed before MYK9-2632 too)
--   mixed    club admin of X AND secretary of Y (the MYK9-2632 case)
--   exhib    an exhibitor, signed in
--
-- Asserts:
--   F1 adminX's Free entry on a fresh form succeeds; the form reads '0 0.00 waived waived';
--   F2 mixed's Free entry on a fresh form succeeds the same way;
--   G1 adminX's hand UPDATE to 'waived' on a form that owes money is refused 42501;
--   G2 the exhibitor's hand UPDATE to 'waived' on her own form that owes money is refused 42501;
--   G3 a hand UPDATE to 'waived' on a pending form with no entries is refused 42501;
--   G4 a hand UPDATE to 'waived' on a form with one waived and one unpaid entry is refused 42501.
--
--   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/myk9_2790_free_entry_waived_test.sql
-- All fixtures roll back.

BEGIN;

ALTER TABLE public.shows ALTER COLUMN online_entries_enabled SET DEFAULT true;

INSERT INTO public.roles (id, name, description, is_system) VALUES
  ('00000000-0000-0000-0000-000002790901', 'secretary', 'MYK9-2790 fixture', true),
  ('00000000-0000-0000-0000-000002790902', 'club_admin', 'MYK9-2790 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name) VALUES
  ('00000000-0000-0000-0000-000002790a10', 'MYK9-2790 Club X'),
  ('00000000-0000-0000-0000-000002790a20', 'MYK9-2790 Club Y');
-- MYK9-3918: these clubs are approved, so their staff may enter any dog.
UPDATE public.clubs SET authorized_at = now() WHERE authorized_at IS NULL;

-- Entries open, show a month out: every entry is a 30.00 pre-entry.
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date,
                          accept_check_payments, accept_cash_payments,
                          pre_entry_fee, day_of_show_fee)
SELECT '00000000-0000-0000-0000-000002790a11', 'MYK9-2790 Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       '00000000-0000-0000-0000-000002790a10', 'published',
       (today - 30)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, 30, 35
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES ('00000000-0000-0000-0000-000002790a21', '00000000-0000-0000-0000-000002790a11',
        'MYK9-2790 Trial', (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee)
VALUES
  ('00000000-0000-0000-0000-000002790a31', '00000000-0000-0000-0000-000002790a21',
   'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30),
  ('00000000-0000-0000-0000-000002790a32', '00000000-0000-0000-0000-000002790a21',
   'Container Novice A', 'Container', 'Novice', 'upcoming', 'manual', 30);

INSERT INTO public.people (id, first_name, last_name, email) VALUES
  ('00000000-0000-0000-0000-000002790a01', 'Admin', 'X', 'myk9-2790-admin@example.test'),
  ('00000000-0000-0000-0000-000002790a02', 'Mixed', 'Staff', 'myk9-2790-mixed@example.test'),
  ('00000000-0000-0000-0000-000002790a03', 'Exhib', 'One', 'myk9-2790-exhib@example.test'),
  ('00000000-0000-0000-0000-000002790a04', 'Exhib', 'Two', 'myk9-2790-exhib2@example.test'),
  ('00000000-0000-0000-0000-000002790a05', 'Exhib', 'Three', 'myk9-2790-exhib3@example.test'),
  ('00000000-0000-0000-0000-000002790a06', 'Exhib', 'Four', 'myk9-2790-exhib4@example.test'),
  ('00000000-0000-0000-0000-000002790a07', 'Exhib', 'Five', 'myk9-2790-exhib5@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email,
       '', now(), now(), now(), '{}', '{}', false, false, false
FROM (VALUES
  ('00000000-0000-0000-0000-000002790b01'::uuid, 'myk9-2790-admin@example.test'),
  ('00000000-0000-0000-0000-000002790b02'::uuid, 'myk9-2790-mixed@example.test'),
  ('00000000-0000-0000-0000-000002790b03'::uuid, 'myk9-2790-exhib@example.test')
) AS u(id, email);

UPDATE public.people
SET auth_user_id = fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000002790a01'::uuid, '00000000-0000-0000-0000-000002790b01'::uuid),
  ('00000000-0000-0000-0000-000002790a02'::uuid, '00000000-0000-0000-0000-000002790b02'::uuid),
  ('00000000-0000-0000-0000-000002790a03'::uuid, '00000000-0000-0000-0000-000002790b03'::uuid)
) AS fixture(person_id, auth_id)
WHERE public.people.id = fixture.person_id;

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT g.uid, r.id, g.club_id, true, g.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000002790a01'::uuid, 'club_admin', '00000000-0000-0000-0000-000002790a10'::uuid,
   '00000000-0000-0000-0000-000002790b01'::uuid),
  ('00000000-0000-0000-0000-000002790a02', 'club_admin', '00000000-0000-0000-0000-000002790a10',
   '00000000-0000-0000-0000-000002790b02'),
  ('00000000-0000-0000-0000-000002790a02', 'secretary', '00000000-0000-0000-0000-000002790a20',
   '00000000-0000-0000-0000-000002790b02')
) AS g(uid, role_name, club_id, auth_id)
JOIN public.roles r ON r.name = g.role_name;

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id) VALUES
  ('00000000-0000-0000-0000-000002790a41', 'MYK9-2790 Dog One', 'One', 'Beagle', 'active',
   '00000000-0000-0000-0000-000002790a03'),
  ('00000000-0000-0000-0000-000002790a42', 'MYK9-2790 Dog Two', 'Two', 'Beagle', 'active',
   '00000000-0000-0000-0000-000002790a04'),
  ('00000000-0000-0000-0000-000002790a43', 'MYK9-2790 Dog Three', 'Three', 'Beagle', 'active',
   '00000000-0000-0000-0000-000002790a05'),
  ('00000000-0000-0000-0000-000002790a47', 'MYK9-2790 Dog Five', 'Five', 'Beagle', 'active',
   '00000000-0000-0000-0000-000002790a07');

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary) VALUES
  ('00000000-0000-0000-0000-000002790a41', 'UKC', 'UKC27900001', true),
  ('00000000-0000-0000-0000-000002790a42', 'UKC', 'UKC27900002', true),
  ('00000000-0000-0000-0000-000002790a43', 'UKC', 'UKC27900003', true),
  ('00000000-0000-0000-0000-000002790a47', 'UKC', 'UKC27900005', true);

-- Forms: 51 adminX's Free entry, 52 mixed's Free entry, 53 the exhibitor's form that owes
-- money, 54 a pending form with no entries, 55 a form with one waived and one unpaid entry.
INSERT INTO public.enrollments (id, show_id, handler_id, payment_status) VALUES
  ('00000000-0000-0000-0000-000002790a51', '00000000-0000-0000-0000-000002790a11',
   '00000000-0000-0000-0000-000002790a04', 'pending'),
  ('00000000-0000-0000-0000-000002790a52', '00000000-0000-0000-0000-000002790a11',
   '00000000-0000-0000-0000-000002790a05', 'pending'),
  ('00000000-0000-0000-0000-000002790a53', '00000000-0000-0000-0000-000002790a11',
   '00000000-0000-0000-0000-000002790a03', 'pending'),
  ('00000000-0000-0000-0000-000002790a54', '00000000-0000-0000-0000-000002790a11',
   '00000000-0000-0000-0000-000002790a06', 'pending'),
  ('00000000-0000-0000-0000-000002790a55', '00000000-0000-0000-0000-000002790a11',
   '00000000-0000-0000-0000-000002790a07', 'pending');

CREATE OR REPLACE FUNCTION pg_temp.form2790(p_id uuid)
RETURNS text LANGUAGE sql AS $$
  SELECT concat_ws(' ', total_amount, paid_amount, payment_status, payment_method)
    FROM public.enrollments WHERE id = p_id
$$;

-- hand(form, who): a hand UPDATE to 'waived' as that caller, RLS out of the way so only the
-- trigger can refuse. 'ok' or the SQLSTATE.
CREATE OR REPLACE FUNCTION pg_temp.hand2790(p_id uuid, p_auth uuid)
RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_auth::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', p_auth, 'role', 'authenticated')::text, true);
  BEGIN
    UPDATE public.enrollments SET payment_status = 'waived' WHERE id = p_id;
    RAISE EXCEPTION USING ERRCODE = 'P2790';  -- undo the change, report 'ok'
  EXCEPTION
    WHEN SQLSTATE 'P2790' THEN RETURN 'ok';
    WHEN OTHERS THEN RETURN SQLSTATE;
  END;
END;
$$;

CREATE TEMP TABLE t2790_expect (label text, got text, want text) ON COMMIT DROP;
GRANT ALL ON t2790_expect TO PUBLIC;

-- F1. adminX's Free entry on a fresh form.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002790b01', true);
SELECT public.submit_show_entries(
  '00000000-0000-0000-0000-000002790a11', '00000000-0000-0000-0000-000002790a51',
  jsonb_build_array(jsonb_build_object('dog_id', '00000000-0000-0000-0000-000002790a42',
    'class_id', '00000000-0000-0000-0000-000002790a31',
    'handler_name', 'Exhib Two', 'client_fee_cents', 3000)),
  '00000000-0000-0000-0000-000002790c01', 'waived');
RESET ROLE;
INSERT INTO t2790_expect
SELECT 'F1 a club admin''s Free entry on a fresh form reads waived',
       pg_temp.form2790('00000000-0000-0000-0000-000002790a51'), '0 0.00 waived waived';

-- F2. mixed's Free entry on a fresh form.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002790b02', true);
SELECT public.submit_show_entries(
  '00000000-0000-0000-0000-000002790a11', '00000000-0000-0000-0000-000002790a52',
  jsonb_build_array(jsonb_build_object('dog_id', '00000000-0000-0000-0000-000002790a43',
    'class_id', '00000000-0000-0000-0000-000002790a31',
    'handler_name', 'Exhib Three', 'client_fee_cents', 3000)),
  '00000000-0000-0000-0000-000002790c02', 'waived');
RESET ROLE;
INSERT INTO t2790_expect
SELECT 'F2 a club admin who is secretary elsewhere: Free entry reads waived',
       pg_temp.form2790('00000000-0000-0000-0000-000002790a52'), '0 0.00 waived waived';

-- Form 53 owes $30: adminX enters the exhibitor's dog to pay by check.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002790b01', true);
SELECT public.submit_show_entries(
  '00000000-0000-0000-0000-000002790a11', '00000000-0000-0000-0000-000002790a53',
  jsonb_build_array(jsonb_build_object('dog_id', '00000000-0000-0000-0000-000002790a41',
    'class_id', '00000000-0000-0000-0000-000002790a31',
    'handler_name', 'Exhib One', 'client_fee_cents', 3000)),
  '00000000-0000-0000-0000-000002790c03', 'check');
-- Form 55: one waived entry, then one to pay by check, so it owes $30.
SELECT public.submit_show_entries(
  '00000000-0000-0000-0000-000002790a11', '00000000-0000-0000-0000-000002790a55',
  jsonb_build_array(jsonb_build_object('dog_id', '00000000-0000-0000-0000-000002790a47',
    'class_id', '00000000-0000-0000-0000-000002790a32',
    'handler_name', 'Exhib Five', 'client_fee_cents', 3000)),
  '00000000-0000-0000-0000-000002790c04', 'waived');
RESET ROLE;
INSERT INTO t2790_expect
SELECT 'fixture: form 53 owes $30', pg_temp.form2790('00000000-0000-0000-0000-000002790a53'),
       '3000 0.00 pending check';
-- The waived-only form 55 is waived now; reopen it with an unpaid entry (service role writes
-- the entry; the derived reopen puts it back to pending).
SET LOCAL ROLE service_role;
INSERT INTO public.entries (dog_id, class_id, show_id, trial_id, registration_id,
                            entry_status, payment_status, payment_method, entry_fee)
VALUES ('00000000-0000-0000-0000-000002790a47', '00000000-0000-0000-0000-000002790a31',
        '00000000-0000-0000-0000-000002790a11', '00000000-0000-0000-0000-000002790a21',
        '00000000-0000-0000-0000-000002790a55', 'confirmed', 'pending', 'check', 30);
RESET ROLE;
INSERT INTO t2790_expect
SELECT 'fixture: form 55 holds a waived and an unpaid entry and is pending',
       (SELECT concat_ws(' ', total_amount, payment_status) FROM public.enrollments
         WHERE id = '00000000-0000-0000-0000-000002790a55'), '3000 pending';

INSERT INTO t2790_expect
SELECT 'G1 a club admin cannot hand-set waived on a form that owes money',
       pg_temp.hand2790('00000000-0000-0000-0000-000002790a53', '00000000-0000-0000-0000-000002790b01'),
       '42501';
INSERT INTO t2790_expect
SELECT 'G2 an exhibitor cannot hand-set waived on her own form that owes money',
       pg_temp.hand2790('00000000-0000-0000-0000-000002790a53', '00000000-0000-0000-0000-000002790b03'),
       '42501';
INSERT INTO t2790_expect
SELECT 'G3 nor on a pending form with no entries',
       pg_temp.hand2790('00000000-0000-0000-0000-000002790a54', '00000000-0000-0000-0000-000002790b01'),
       '42501';
INSERT INTO t2790_expect
SELECT 'G4 nor on a form with one waived and one unpaid entry',
       pg_temp.hand2790('00000000-0000-0000-0000-000002790a55', '00000000-0000-0000-0000-000002790b01'),
       '42501';

DO $$
DECLARE r record; v_fail int := 0;
BEGIN
  FOR r IN SELECT * FROM t2790_expect LOOP
    IF r.got IS DISTINCT FROM r.want THEN
      RAISE WARNING 'FAIL %: got %, want %', r.label, r.got, r.want;
      v_fail := v_fail + 1;
    ELSE
      RAISE NOTICE 'PASS %', r.label;
    END IF;
  END LOOP;
  IF v_fail > 0 THEN
    RAISE EXCEPTION 'FAIL MYK9-2790: % case(s) wrong', v_fail;
  END IF;
END;
$$;

ROLLBACK;
