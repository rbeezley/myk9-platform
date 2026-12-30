-- MYK9-3746 (migration 20261230021700): close_waitlist_offer ends the entry and the offer row in
-- one transaction.
--
--   E1  Expired or declined: both rows end together.
--   E2  A decline takes over an entry and row the expiry job already ended.
--   E3  A paid entry: 'paid', nothing written. Other statuses are refused.
--   A1  SECURITY DEFINER, EXECUTE for service_role only.
--
-- All fixtures roll back. Run with psql -X -v ON_ERROR_STOP=1 after migrations.

BEGIN;

CREATE FUNCTION pg_temp.expect_eq(p_actual text, p_expected text, p_label text)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FAIL %: got %, expected %', p_label, p_actual, p_expected;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$f$;

CREATE FUNCTION pg_temp.expect_sqlstate(p_sql text, p_state text, p_label text)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> p_state THEN
      RAISE EXCEPTION 'FAIL %: SQLSTATE % (%), expected %', p_label, SQLSTATE, SQLERRM, p_state;
    END IF;
    RAISE NOTICE 'PASS % (% %)', p_label, p_state, SQLERRM;
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL %: succeeded, expected SQLSTATE %', p_label, p_state;
END;
$f$;

-- Fixture ids: 00000000-0000-0000-0000-000003746<nnn>.
CREATE FUNCTION pg_temp.fid(p_suffix text)
RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-0000-0000-000003746' || p_suffix)::uuid
$f$;

INSERT INTO public.clubs (id, name) VALUES (pg_temp.fid('001'), 'MYK9-3746 Club');
INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.fid('011'), 'MYK9-3746', 'Exhibitor', 'myk9-3746-exh@example.test');
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (pg_temp.fid('021'), '00000000-0000-0000-0000-000000000000', 'authenticated',
        'authenticated', 'myk9-3746-exh@example.test', '', now(), now(), now(), '{}', '{}',
        false, false, false);
UPDATE public.people SET auth_user_id = pg_temp.fid('021') WHERE id = pg_temp.fid('011');
INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.fid('011'), pg_temp.fid('021')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles
                  WHERE auth_user_id = pg_temp.fid('021'));

INSERT INTO public.shows (id, name, organization, start_date, end_date, status, club_id)
VALUES (pg_temp.fid('101'), 'MYK9-3746 Show', 'AKC',
        current_date + 30, current_date + 30, 'draft', pg_temp.fid('001'));
INSERT INTO public.trials (id, show_id, name, date, timezone)
VALUES (pg_temp.fid('201'), pg_temp.fid('101'), 'Saturday Trial', current_date + 30,
        'America/Chicago');

INSERT INTO public.classes (id, trial_id, name, status, status_source, max_entries, allow_waitlist)
VALUES (pg_temp.fid('309'), pg_temp.fid('201'), 'Class 9', 'upcoming', 'manual', 1, true);

INSERT INTO public.dogs (id, call_name, breed, owner_id)
SELECT pg_temp.fid((400 + n)::text), 'Dog' || (400 + n), 'Beagle', pg_temp.fid('011')
FROM generate_series(1, 4) AS n;
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, registered_name)
SELECT pg_temp.fid((400 + n)::text), 'AKC', 'SW3746' || n, 'Dog ' || n || ' Formally'
FROM generate_series(1, 4) AS n;

SET LOCAL ROLE service_role;

-- 901..904: offers to close, all in class 309 (a direct insert ignores its limit).
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, payment_status)
SELECT pg_temp.fid((800 + n)::text), pg_temp.fid((400 + n)::text), pg_temp.fid('309'),
       pg_temp.fid('101'), pg_temp.fid('201'),
       CASE WHEN n = 3 THEN 'promotion-expired' ELSE 'pending-payment' END,
       CASE WHEN n = 4 THEN 'paid' ELSE 'pending' END
FROM generate_series(1, 4) AS n;
INSERT INTO public.waitlist_entries (
  id, class_id, exhibitor_id, dog_id, position, status, joined_via,
  offered_at, offer_expires_at, promoted_entry_id
)
SELECT pg_temp.fid((900 + n)::text), pg_temp.fid('309'), ep.id, pg_temp.fid((400 + n)::text), n,
       CASE WHEN n = 3 THEN 'expired' ELSE 'offered' END, 'online',
       now() - interval '1 day', now() + interval '1 day', pg_temp.fid((800 + n)::text)
FROM public.exhibitor_profiles ep
CROSS JOIN generate_series(1, 4) AS n
WHERE ep.auth_user_id = pg_temp.fid('021');

CREATE FUNCTION pg_temp.offer_state(p_n integer)
RETURNS text LANGUAGE sql AS $f$
  SELECT e.entry_status || '/' || we.status
  FROM public.waitlist_entries we
  JOIN public.entries e ON e.id = we.promoted_entry_id
  WHERE we.id = pg_temp.fid((900 + p_n)::text)
$f$;

SELECT pg_temp.expect_eq(public.close_waitlist_offer(pg_temp.fid('901'), 'expired'),
  'closed', 'E1 expiry closes');
SELECT pg_temp.expect_eq(pg_temp.offer_state(1), 'promotion-expired/expired', 'E1 expiry state');
SELECT pg_temp.expect_eq(public.close_waitlist_offer(pg_temp.fid('902'), 'declined'),
  'closed', 'E1 decline closes');
SELECT pg_temp.expect_eq(pg_temp.offer_state(2), 'not_accepted/declined', 'E1 decline state');
SELECT pg_temp.expect_eq(public.close_waitlist_offer(pg_temp.fid('903'), 'declined'),
  'closed', 'E2 decline after the expiry job');
SELECT pg_temp.expect_eq(pg_temp.offer_state(3), 'not_accepted/declined', 'E2 state');
SELECT pg_temp.expect_eq(public.close_waitlist_offer(pg_temp.fid('904'), 'expired'),
  'paid', 'E3 paid entry');
SELECT pg_temp.expect_eq(pg_temp.offer_state(4), 'pending-payment/offered', 'E3 untouched');
SELECT pg_temp.expect_sqlstate(
  'SELECT public.close_waitlist_offer(gen_random_uuid(), ''accepted'')', '22023',
  'E3 other statuses refused');
RESET ROLE;

SELECT pg_temp.expect_eq(
  (SELECT prosecdef::text FROM pg_proc
    WHERE oid = 'public.close_waitlist_offer(uuid, text)'::regprocedure),
  'true', 'A1 close security definer');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_sqlstate(
  'SELECT public.close_waitlist_offer(gen_random_uuid(), ''expired'')', '42501',
  'A1 close authenticated refused');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pg_temp.expect_sqlstate(
  'SELECT public.close_waitlist_offer(gen_random_uuid(), ''expired'')', '42501',
  'A1 close anon refused');
RESET ROLE;

ROLLBACK;
