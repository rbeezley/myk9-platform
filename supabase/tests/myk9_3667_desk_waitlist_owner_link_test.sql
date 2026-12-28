-- MYK9-3667 (migration 20261228041300): a waitlist spot added at the desk belongs to the owner's
-- account.
--
-- One published show, one trial, one full class. Ann has a myK9 account, Ben has none, Cam's
-- exhibitor profile is not their own sign-in. A site admin adds each dog as the desk does: a
-- mail-in row with no exhibitor.
--
-- D1 Ann's row carries Ann's profile and stays mail-in
-- D2 Ben's row is queued with no profile
-- D3 Cam's row is queued with no profile: the profile is not Cam's sign-in
-- D4 Ann reads the row as herself and reads nobody else's
-- D5 Ann cannot make a mail-in row herself
--
-- All fixtures roll back. Run with psql -X -v ON_ERROR_STOP=1 after migrations.
-- Runs in CI (scripts/qa/run-behavioral-sql-tests.sh) or locally with `pnpm qa:sql-local`.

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

CREATE FUNCTION pg_temp.id(p_suffix text)
RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-0000-0000-000003667' || p_suffix)::uuid
$f$;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3667 Test Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

-- 011 Ann, 012 Ben, 013 Cam, 014 the site admin, 015 whoever signs in to Cam's profile.
INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Ann', 'Owner3667', 'myk9-3667-ann@example.test'),
       (pg_temp.id('012'), 'Ben', 'Owner3667', 'myk9-3667-ben@example.test'),
       (pg_temp.id('013'), 'Cam', 'Owner3667', 'myk9-3667-cam@example.test'),
       (pg_temp.id('014'), 'Sam', 'Admin3667', 'myk9-3667-admin@example.test'),
       (pg_temp.id('015'), 'Dee', 'Other3667', 'myk9-3667-dee@example.test');

-- People first, so handle_new_user adopts the row by email and creates the exhibitor profile.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT pg_temp.id(u.auth), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'myk9-3667-' || u.who || '@example.test', '', now(), now(), now(), '{}', '{}',
       false, false, false
FROM (VALUES ('911', 'ann'), ('914', 'admin'), ('915', 'dee')) AS u(auth, who);
UPDATE public.people SET auth_user_id = pg_temp.id('911') WHERE id = pg_temp.id('011');
UPDATE public.people SET auth_user_id = pg_temp.id('914') WHERE id = pg_temp.id('014');
UPDATE public.people SET auth_user_id = pg_temp.id('915') WHERE id = pg_temp.id('015');

INSERT INTO public.user_roles (user_id, auth_user_id, role_id, is_active)
SELECT pg_temp.id('014'), pg_temp.id('914'), r.id, true FROM public.roles r WHERE r.name = 'site_admin';

-- A profile left pointing at Cam by another sign-in (the server can write one; a client cannot).
UPDATE public.exhibitor_profiles SET person_id = pg_temp.id('013')
 WHERE auth_user_id = pg_temp.id('915');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity)
SELECT pg_temp.id('101'), 'MYK9-3667 Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today - 10)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, true, 125
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'MYK9-3667 Trial',
        (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES (pg_temp.id('301'), pg_temp.id('201'), 'Interior Novice A', 'Interior', 'Novice',
        'upcoming', 'manual', 30, 1, true);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('401'), 'MYK9-3667 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('402'), 'MYK9-3667 Dog 2', 'Dos', 'Beagle', 'active', pg_temp.id('012')),
       (pg_temp.id('403'), 'MYK9-3667 Dog 3', 'Tres', 'Beagle', 'active', pg_temp.id('013'));
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.id('401'), 'UKC', 'UKC36670001', true),
       (pg_temp.id('402'), 'UKC', 'UKC36670002', true),
       (pg_temp.id('403'), 'UKC', 'UKC36670003', true);

-- ---------------------------------------------------------------------------
-- The desk adds all three
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', pg_temp.id('914')::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.id('914'), 'role', 'authenticated')::text, true);

SELECT public.add_to_waitlist(pg_temp.id('301'), NULL, pg_temp.id(d), NULL, 'mail_in')
FROM unnest(ARRAY['401', '402', '403']) AS d;

CREATE FUNCTION pg_temp.row_of(p_dog text)
RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT format('%s %s', w.joined_via,
                COALESCE((SELECT p.first_name FROM public.exhibitor_profiles ep
                            JOIN public.people p ON p.id = ep.person_id
                           WHERE ep.id = w.exhibitor_id), 'unlinked'))
  FROM public.waitlist_entries w WHERE w.dog_id = pg_temp.id(p_dog)
$f$;

SELECT pg_temp.expect_eq(pg_temp.row_of('401'), 'mail_in Ann',
                         'D1 an owner with an account gets the spot, still mail-in');
SELECT pg_temp.expect_eq(pg_temp.row_of('402'), 'mail_in unlinked',
                         'D2 an owner with no account is still queued');
SELECT pg_temp.expect_eq(pg_temp.row_of('403'), 'mail_in unlinked',
                         'D3 a profile that is not the owner''s sign-in is not used');

-- ---------------------------------------------------------------------------
-- D4-D5: Ann
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', pg_temp.id('911')::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.id('911'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_seen text;
  v_out text := 'allowed';
BEGIN
  SELECT string_agg(w.dog_id::text, ',' ORDER BY w.dog_id) INTO v_seen
  FROM public.waitlist_entries w
  WHERE w.class_id = '00000000-0000-0000-0000-000003667301';
  IF v_seen IS DISTINCT FROM '00000000-0000-0000-0000-000003667401' THEN
    RAISE EXCEPTION 'FAIL D4: Ann reads %', v_seen;
  END IF;
  RAISE NOTICE 'PASS D4 the owner reads their spot and nobody else''s';

  BEGIN
    PERFORM public.add_to_waitlist('00000000-0000-0000-0000-000003667301', NULL,
                                   '00000000-0000-0000-0000-000003667401', NULL, 'mail_in');
  EXCEPTION WHEN OTHERS THEN
    v_out := SQLERRM;
  END;
  IF v_out IS DISTINCT FROM 'Only show secretaries may create mail-in waitlist rows' THEN
    RAISE EXCEPTION 'FAIL D5: got %', v_out;
  END IF;
  RAISE NOTICE 'PASS D5 an exhibitor cannot make a mail-in row';
END;
$$;

ROLLBACK;
