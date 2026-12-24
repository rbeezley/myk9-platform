-- MYK9-3441 (migration 20261224084500): once money is recorded on a show, only
-- a site admin may change its host club.
--
-- Asserted here, for a secretary of both clubs:
--   * a show with no money, or with only an unpaid entry, still moves;
--   * a show with a paid entry, a desk payment or a card order under way is
--     refused (MK019) and keeps its club;
--   * an update that re-sends the same club still saves;
-- and a site admin and service_role can still move a show with money.
--
-- All fixtures roll back. Run with psql -X -v ON_ERROR_STOP=1 after migrations.

BEGIN;

INSERT INTO public.people (id, auth_user_id, first_name, last_name, email)
VALUES
  ('00000000-0000-0000-0000-000003441011', NULL, 'MYK9-3441', 'Secretary', 'myk9-3441-sec@example.test'),
  ('00000000-0000-0000-0000-000003441013', NULL, 'MYK9-3441', 'Admin', 'myk9-3441-adm@example.test'),
  ('00000000-0000-0000-0000-000003441014', NULL, 'MYK9-3441', 'Exhibitor', 'myk9-3441-exh@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000003441101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-3441-sec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000003441103', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-3441-adm@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

INSERT INTO public.clubs (id, name, authorized_at)
VALUES
  ('00000000-0000-0000-0000-000003441021', 'MYK9-3441 Club A', now()),
  ('00000000-0000-0000-0000-000003441022', 'MYK9-3441 Club B', now());

INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, granted_at, granted_by, auth_user_id)
SELECT '00000000-0000-0000-0000-000003441011', r.id, c.id, NULL, true, now(),
       '00000000-0000-0000-0000-000003441011', '00000000-0000-0000-0000-000003441101'
FROM public.roles r
CROSS JOIN public.clubs c
WHERE r.name = 'secretary'
  AND c.id IN ('00000000-0000-0000-0000-000003441021', '00000000-0000-0000-0000-000003441022');

INSERT INTO public.user_roles (user_id, auth_user_id, role_id, is_active)
SELECT '00000000-0000-0000-0000-000003441013', '00000000-0000-0000-0000-000003441103', r.id, true
FROM public.roles r WHERE r.name = 'site_admin';

-- S0 no entries, S1 unpaid entry, S2 paid entry, S3 desk payment, S4 card order.
INSERT INTO public.shows (id, name, organization, start_date, end_date, status, club_id)
SELECT ('00000000-0000-0000-0000-00000344103' || n)::uuid, 'MYK9-3441 Show ' || n, 'AKC',
       current_date, current_date, 'draft', '00000000-0000-0000-0000-000003441021'
FROM generate_series(0, 4) AS n;

INSERT INTO public.trials (id, show_id, name, date)
SELECT ('00000000-0000-0000-0000-00000344104' || n)::uuid, ('00000000-0000-0000-0000-00000344103' || n)::uuid,
       'MYK9-3441 Trial ' || n, current_date
FROM generate_series(1, 2) AS n;

INSERT INTO public.classes (id, trial_id, name)
SELECT ('00000000-0000-0000-0000-00000344105' || n)::uuid, ('00000000-0000-0000-0000-00000344104' || n)::uuid,
       'MYK9-3441 Class ' || n
FROM generate_series(1, 2) AS n;

INSERT INTO public.dogs (id, call_name, breed, owner_id)
SELECT ('00000000-0000-0000-0000-00000344106' || n)::uuid, 'MYK9-3441 Dog ' || n, 'Border Collie',
       '00000000-0000-0000-0000-000003441014'
FROM generate_series(1, 2) AS n;

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, registered_name)
SELECT ('00000000-0000-0000-0000-00000344106' || n)::uuid, 'AKC', 'SW3441' || lpad(n::text, 2, '0'), 'MYK9-3441 Dog ' || n
FROM generate_series(1, 2) AS n;

-- Money rows are written by the payment service.
SET LOCAL ROLE service_role;

INSERT INTO public.entries (id, class_id, trial_id, show_id, dog_id, payment_status, is_scored, result_status, entry_fee)
VALUES
  ('00000000-0000-0000-0000-000003441081', '00000000-0000-0000-0000-000003441051', '00000000-0000-0000-0000-000003441041', '00000000-0000-0000-0000-000003441031', '00000000-0000-0000-0000-000003441061', 'pending', false, 'pending', 30),
  ('00000000-0000-0000-0000-000003441082', '00000000-0000-0000-0000-000003441052', '00000000-0000-0000-0000-000003441042', '00000000-0000-0000-0000-000003441032', '00000000-0000-0000-0000-000003441062', 'paid', false, 'pending', 30);

INSERT INTO public.enrollments (id, show_id, handler_id, payment_status)
VALUES ('00000000-0000-0000-0000-000003441093', '00000000-0000-0000-0000-000003441033',
        '00000000-0000-0000-0000-000003441014', 'pending');
INSERT INTO public.show_payments (show_id, enrollment_id, kind, amount, method, received_on)
VALUES ('00000000-0000-0000-0000-000003441033', '00000000-0000-0000-0000-000003441093',
        'payment', 25, 'cash', current_date);

INSERT INTO public.stripe_orders (id, amount_cents, status, show_id, order_type)
VALUES ('00000000-0000-0000-0000-000003441094', 3000, 'pending', '00000000-0000-0000-0000-000003441034', 'entry');

RESET ROLE;

-- 1. The two-club secretary.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003441101', true);
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000003441101","role":"authenticated"}', true);

DO $$
DECLARE
  v_show uuid;
  v_label text;
  v_rows integer;
  v_club_a constant uuid := '00000000-0000-0000-0000-000003441021';
  v_club_b constant uuid := '00000000-0000-0000-0000-000003441022';
BEGIN
  FOR v_show, v_label IN
    SELECT * FROM (VALUES
      ('00000000-0000-0000-0000-000003441032'::uuid, 'paid entry'),
      ('00000000-0000-0000-0000-000003441033'::uuid, 'desk payment'),
      ('00000000-0000-0000-0000-000003441034'::uuid, 'card order')
    ) AS money(id, label)
  LOOP
    BEGIN
      UPDATE public.shows SET club_id = v_club_b WHERE id = v_show;
      RAISE EXCEPTION 'FAIL % did not stop the move', v_label;
    EXCEPTION WHEN SQLSTATE 'MK019' THEN
      NULL;
    END;
    IF (SELECT club_id FROM public.shows WHERE id = v_show) IS DISTINCT FROM v_club_a THEN
      RAISE EXCEPTION 'FAIL % show changed club', v_label;
    END IF;

    UPDATE public.shows SET club_id = v_club_a, name = name || ' saved' WHERE id = v_show;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN
      RAISE EXCEPTION 'FAIL % show no longer saves with the same club', v_label;
    END IF;
  END LOOP;

  FOR v_show IN
    SELECT unnest(ARRAY['00000000-0000-0000-0000-000003441030',
                        '00000000-0000-0000-0000-000003441031']::uuid[])
  LOOP
    UPDATE public.shows SET club_id = v_club_b WHERE id = v_show;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 OR (SELECT club_id FROM public.shows WHERE id = v_show) IS DISTINCT FROM v_club_b THEN
      RAISE EXCEPTION 'FAIL show % with no money did not move', v_show;
    END IF;
  END LOOP;

  RAISE NOTICE 'PASS MYK9-3441 a show with money keeps its club; one without still moves';
END;
$$;

-- 2. A site admin can still move a show with money.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003441103', true);
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000003441103","role":"authenticated"}', true);

DO $$
DECLARE
  v_rows integer;
BEGIN
  UPDATE public.shows SET club_id = '00000000-0000-0000-0000-000003441022'
  WHERE id = '00000000-0000-0000-0000-000003441032';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'FAIL the site admin could not move a show with money';
  END IF;
  RAISE NOTICE 'PASS MYK9-3441 a site admin can move a show with money';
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
  UPDATE public.shows SET club_id = '00000000-0000-0000-0000-000003441022'
  WHERE id = '00000000-0000-0000-0000-000003441033';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'FAIL service_role could not move a show with money';
  END IF;
  RAISE NOTICE 'PASS MYK9-3441 service_role can move a show with money';
END;
$$;

RESET ROLE;
ROLLBACK;
