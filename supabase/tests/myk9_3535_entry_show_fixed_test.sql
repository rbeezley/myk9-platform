-- MYK9-3535 (migration 20261224225300): only a site admin may move an entry to
-- another show.
--
-- Asserted here, for a secretary of two clubs who manages both shows:
--   * moving a paid entry, or an unpaid one, to the other show is refused
--     (MK020) and the entry stays where it was;
--   * clearing an entry's show is refused too;
--   * an update that re-sends the same show still saves, and so does a class
--     change inside the show;
-- and a site admin and service_role can still move an entry.
--
-- All fixtures roll back. Run with psql -X -v ON_ERROR_STOP=1 after migrations.

BEGIN;

INSERT INTO public.people (id, auth_user_id, first_name, last_name, email)
VALUES
  ('00000000-0000-0000-0000-000003535011', NULL, 'MYK9-3535', 'Secretary', 'myk9-3535-sec@example.test'),
  ('00000000-0000-0000-0000-000003535013', NULL, 'MYK9-3535', 'Admin', 'myk9-3535-adm@example.test'),
  ('00000000-0000-0000-0000-000003535014', NULL, 'MYK9-3535', 'Exhibitor', 'myk9-3535-exh@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000003535101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-3535-sec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000003535103', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-3535-adm@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

INSERT INTO public.clubs (id, name, authorized_at)
VALUES
  ('00000000-0000-0000-0000-000003535021', 'MYK9-3535 Club A', now()),
  ('00000000-0000-0000-0000-000003535022', 'MYK9-3535 Club B', now());

INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, granted_at, granted_by, auth_user_id)
SELECT '00000000-0000-0000-0000-000003535011', r.id, c.id, NULL, true, now(),
       '00000000-0000-0000-0000-000003535011', '00000000-0000-0000-0000-000003535101'
FROM public.roles r
CROSS JOIN public.clubs c
WHERE r.name = 'secretary'
  AND c.id IN ('00000000-0000-0000-0000-000003535021', '00000000-0000-0000-0000-000003535022');

INSERT INTO public.user_roles (user_id, auth_user_id, role_id, is_active)
SELECT '00000000-0000-0000-0000-000003535013', '00000000-0000-0000-0000-000003535103', r.id, true
FROM public.roles r WHERE r.name = 'site_admin';

-- Show 1 (club A) has trial 1 with classes 1 and 3; show 2 (club B) has trial 2 with class 2.
INSERT INTO public.shows (id, name, organization, start_date, end_date, status, club_id)
VALUES
  ('00000000-0000-0000-0000-000003535031', 'MYK9-3535 Show 1', 'AKC', current_date, current_date, 'draft', '00000000-0000-0000-0000-000003535021'),
  ('00000000-0000-0000-0000-000003535032', 'MYK9-3535 Show 2', 'AKC', current_date, current_date, 'draft', '00000000-0000-0000-0000-000003535022');

INSERT INTO public.trials (id, show_id, name, date)
VALUES
  ('00000000-0000-0000-0000-000003535041', '00000000-0000-0000-0000-000003535031', 'MYK9-3535 Trial 1', current_date),
  ('00000000-0000-0000-0000-000003535042', '00000000-0000-0000-0000-000003535032', 'MYK9-3535 Trial 2', current_date);

INSERT INTO public.classes (id, trial_id, name)
VALUES
  ('00000000-0000-0000-0000-000003535051', '00000000-0000-0000-0000-000003535041', 'MYK9-3535 Class 1'),
  ('00000000-0000-0000-0000-000003535052', '00000000-0000-0000-0000-000003535042', 'MYK9-3535 Class 2'),
  ('00000000-0000-0000-0000-000003535053', '00000000-0000-0000-0000-000003535041', 'MYK9-3535 Class 3');

INSERT INTO public.dogs (id, call_name, breed, owner_id)
SELECT ('00000000-0000-0000-0000-00000353506' || n)::uuid, 'MYK9-3535 Dog ' || n, 'Border Collie',
       '00000000-0000-0000-0000-000003535014'
FROM generate_series(1, 4) AS n;

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, registered_name)
SELECT ('00000000-0000-0000-0000-00000353506' || n)::uuid, 'AKC', 'SW3535' || lpad(n::text, 2, '0'), 'MYK9-3535 Dog ' || n
FROM generate_series(1, 4) AS n;

-- Money rows are written by the payment service. Entries 1-3 paid, 4 unpaid; all in show 1.
SET LOCAL ROLE service_role;

INSERT INTO public.entries (id, class_id, trial_id, show_id, dog_id, payment_status, is_scored, result_status, entry_fee)
SELECT ('00000000-0000-0000-0000-00000353508' || n)::uuid,
       '00000000-0000-0000-0000-000003535051', '00000000-0000-0000-0000-000003535041',
       '00000000-0000-0000-0000-000003535031', ('00000000-0000-0000-0000-00000353506' || n)::uuid,
       CASE WHEN n = 4 THEN 'pending' ELSE 'paid' END, false, 'pending', 30
FROM generate_series(1, 4) AS n;

RESET ROLE;

-- 1. The two-club secretary.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003535101', true);
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000003535101","role":"authenticated"}', true);

DO $$
DECLARE
  v_entry uuid;
  v_label text;
  v_rows integer;
  v_show_1 constant uuid := '00000000-0000-0000-0000-000003535031';
BEGIN
  FOR v_entry, v_label IN
    SELECT * FROM (VALUES
      ('00000000-0000-0000-0000-000003535081'::uuid, 'paid entry'),
      ('00000000-0000-0000-0000-000003535084'::uuid, 'unpaid entry')
    ) AS e(id, label)
  LOOP
    BEGIN
      UPDATE public.entries
         SET show_id = '00000000-0000-0000-0000-000003535032',
             trial_id = '00000000-0000-0000-0000-000003535042',
             class_id = '00000000-0000-0000-0000-000003535052'
       WHERE id = v_entry;
      RAISE EXCEPTION 'FAIL % moved to another show', v_label;
    EXCEPTION WHEN SQLSTATE 'MK020' THEN
      NULL;
    END;
    IF (SELECT show_id FROM public.entries WHERE id = v_entry) IS DISTINCT FROM v_show_1 THEN
      RAISE EXCEPTION 'FAIL % changed show', v_label;
    END IF;
  END LOOP;

  BEGIN
    UPDATE public.entries SET show_id = NULL WHERE id = '00000000-0000-0000-0000-000003535081';
    RAISE EXCEPTION 'FAIL a paid entry''s show was cleared';
  EXCEPTION WHEN SQLSTATE 'MK020' THEN
    NULL;
  END;

  UPDATE public.entries SET show_id = v_show_1, armband = '101'
   WHERE id = '00000000-0000-0000-0000-000003535081';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'FAIL an entry no longer saves with the same show';
  END IF;

  UPDATE public.entries SET class_id = '00000000-0000-0000-0000-000003535053'
   WHERE id = '00000000-0000-0000-0000-000003535081';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'FAIL a class change inside the show no longer saves';
  END IF;

  RAISE NOTICE 'PASS MYK9-3535 a secretary cannot move an entry to another show';
END;
$$;

-- 2. A site admin can still move an entry.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003535103', true);
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000003535103","role":"authenticated"}', true);

DO $$
DECLARE
  v_rows integer;
BEGIN
  UPDATE public.entries
     SET show_id = '00000000-0000-0000-0000-000003535032',
         trial_id = '00000000-0000-0000-0000-000003535042',
         class_id = '00000000-0000-0000-0000-000003535052'
   WHERE id = '00000000-0000-0000-0000-000003535082';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'FAIL the site admin could not move an entry';
  END IF;
  RAISE NOTICE 'PASS MYK9-3535 a site admin can move an entry';
END;
$$;

-- 3. So can service_role.
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claims', '', true);

DO $$
DECLARE
  v_rows integer;
BEGIN
  UPDATE public.entries
     SET show_id = '00000000-0000-0000-0000-000003535032',
         trial_id = '00000000-0000-0000-0000-000003535042',
         class_id = '00000000-0000-0000-0000-000003535052'
   WHERE id = '00000000-0000-0000-0000-000003535083';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'FAIL service_role could not move an entry';
  END IF;
  RAISE NOTICE 'PASS MYK9-3535 service_role can move an entry';
END;
$$;

RESET ROLE;
ROLLBACK;
