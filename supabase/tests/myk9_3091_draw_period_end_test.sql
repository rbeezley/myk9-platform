-- MYK9-3091 (migration 20261215195700): the draw period end on a random-draw show.
--
-- 101 draw period over (yesterday 17:00), entries open; 102 draw period open (5 days), entries open;
-- 103 draw period end after the entry close; 104 no draw period end. Exhibitor A, the show secretary.
--
-- P1  private.show_draw_closes_at: own moment; held to the entry close; the entry close when unset
-- P2  an exhibitor's online request is refused after the draw period (55000), accepted during it
-- P3  the secretary still keys a mailed entry after the draw period, until the draw runs
-- P4  the draw is refused while the draw period is open (55000); runs after it, before entries close
-- P5  after the draw the show is first received and refuses draw requests; drawn order kept
-- P6  anon and authenticated cannot execute the helper
-- P7  a draw period end at or before entries open is ignored: the period ends with entries (Codex r1)
-- P8  show_draw_period_ended: true between the period end and the draw, false before and after
-- P9  after the draw the draw period end cannot change (55000); before it, it can
-- P10 the draw records the deadline it ran under: a default (entry close) deadline is written on the show
-- P11 an end at the opening minute itself is ignored (Codex r2)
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
    RAISE NOTICE 'PASS % (%)', p_label, p_state;
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL %: succeeded, expected SQLSTATE %', p_label, p_state;
END;
$f$;

CREATE FUNCTION pg_temp.id(p_suffix text)
RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-0000-0000-000003091' || p_suffix)::uuid
$f$;

CREATE FUNCTION pg_temp.profile_a() RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012')
$f$;

CREATE FUNCTION pg_temp.act_as(p_user uuid) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_user::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
END;
$f$;

-- Fixtures
INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3091 Draw Period Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'OwnerA3091', 'myk9-3091-a@example.test'),
       (pg_temp.id('013'), 'Sam', 'Secretary3091', 'myk9-3091-sec@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  (pg_temp.id('012'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3091-a@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  (pg_temp.id('014'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3091-sec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
UPDATE public.people SET auth_user_id = pg_temp.id('012') WHERE id = pg_temp.id('011');
UPDATE public.people SET auth_user_id = pg_temp.id('014') WHERE id = pg_temp.id('013');

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id('011'), pg_temp.id('012')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id('012'));

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('013'), r.id, pg_temp.id('021'), true, pg_temp.id('014')
FROM public.roles r
WHERE r.name = 'secretary';

-- 101: draw period ended yesterday, entries still open for 10 days.
-- 102: draw period ends in 5 days, entries close in 10.
-- 103: draw period end set AFTER the entry close (20 vs 10 days): held to the entry close.
-- 104: no draw period end: it ends with entries (the old behaviour), in 10 days.
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity, entry_method, draw_close_date, draw_close_time)
SELECT v.id, v.name, 'AKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today - 20)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, true, 125, 'random_draw',
       CASE WHEN v.draw_offset IS NULL THEN NULL
            ELSE (today + v.draw_offset)::timestamp AT TIME ZONE 'UTC' END,
       CASE WHEN v.draw_offset IS NULL THEN NULL ELSE TIME '17:00' END
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor,
     (VALUES (pg_temp.id('101'), 'MYK9-3091 Period Over', -1),
             (pg_temp.id('102'), 'MYK9-3091 Period Open', 5),
             (pg_temp.id('103'), 'MYK9-3091 Period Past Close', 20),
             (pg_temp.id('104'), 'MYK9-3091 No Period', NULL::integer)
     ) AS v(id, name, draw_offset);

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'T1', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC'),
       (pg_temp.id('202'), pg_temp.id('102'), 'T2', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC'),
       (pg_temp.id('203'), pg_temp.id('103'), 'T3', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC'),
       (pg_temp.id('204'), pg_temp.id('104'), 'T4', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES
  (pg_temp.id('301'), pg_temp.id('201'), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 1, true),
  (pg_temp.id('302'), pg_temp.id('202'), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 3, true);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('401'), 'MYK9-3091 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('402'), 'MYK9-3091 Dog 2', 'Dos', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('403'), 'MYK9-3091 Dog 3', 'Tres', 'Beagle', 'active', pg_temp.id('011'));

SELECT set_config('myk9.pa', pg_temp.profile_a()::text, true);

-- P1 the one rule: draw period end, held to the entry close, else the entry close
SELECT pg_temp.expect_eq(
  private.show_draw_closes_at(pg_temp.id('102'))::text,
  ((((now() AT TIME ZONE 'UTC')::date + 5) + TIME '17:00') AT TIME ZONE 'UTC' + INTERVAL '1 minute')::text,
  'P1a the draw period ends at its own moment');
SELECT pg_temp.expect_eq(
  private.show_draw_closes_at(pg_temp.id('103'))::text,
  ((((now() AT TIME ZONE 'UTC')::date + 10) + TIME '23:59') AT TIME ZONE 'UTC' + INTERVAL '1 minute')::text,
  'P1b a draw period end after the entry close is held to the entry close');
SELECT pg_temp.expect_eq(
  private.show_draw_closes_at(pg_temp.id('104'))::text,
  ((((now() AT TIME ZONE 'UTC')::date + 10) + TIME '23:59') AT TIME ZONE 'UTC' + INTERVAL '1 minute')::text,
  'P1c no draw period end: it ends with entries');

-- P2 online requests stop when the draw period ends
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(pg_temp.id('012'));
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, %L, %L)', pg_temp.id('301'), current_setting('myk9.pa')::uuid, pg_temp.id('401')),
  '55000', 'P2a an exhibitor cannot ask after the draw period ended, while entries are open');
SELECT pg_temp.expect_eq(
  (public.request_entry_draw(pg_temp.id('302'), current_setting('myk9.pa')::uuid, pg_temp.id('401'))).status,
  'requested', 'P2b an exhibitor can ask while the draw period is open');

-- P3 the secretary keys a mailed entry after the draw period, until the draw runs
SELECT pg_temp.act_as(pg_temp.id('014'));
SELECT pg_temp.expect_eq(
  (public.request_entry_draw(pg_temp.id('301'), current_setting('myk9.pa')::uuid, pg_temp.id('401'), NULL, NULL, 'mail_in')).status,
  'requested', 'P3 the secretary keys a mailed entry after the draw period ended');
SELECT public.request_entry_draw(pg_temp.id('301'), current_setting('myk9.pa')::uuid, pg_temp.id('402'), NULL, NULL, 'mail_in');

-- P4 the draw runs once the draw period ends, even with entries open; not before
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.run_entry_draw(%L)', pg_temp.id('102')),
  '55000', 'P4a the draw cannot run while the draw period is open');
SELECT pg_temp.expect_eq(
  (public.run_entry_draw(pg_temp.id('101')) ->> 'requests'),
  '2', 'P4b the draw runs after the draw period, before entries close');

-- P5 after the draw: first received until entries close; draw requests are closed
SELECT pg_temp.expect_eq(
  public.show_entry_phase(pg_temp.id('101')),
  -- MYK9-3412: this draw held no online entry, so it can still be undone, and the phase says so.
  'first_received_reversible', 'P5a the show takes entries first received after the draw');
SELECT pg_temp.act_as(pg_temp.id('012'));
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, %L, %L)', pg_temp.id('301'), current_setting('myk9.pa')::uuid, pg_temp.id('403')),
  '55000', 'P5b no draw requests after the draw');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT string_agg(r.status, ',' ORDER BY r.draw_position) FROM public.entry_draw_requests r
    WHERE r.class_id = pg_temp.id('301')),
  'drawn_in,waitlisted', 'P5c one place: one drawn in, one waiting in drawn order');
SELECT pg_temp.expect_eq(
  public.show_entry_phase(pg_temp.id('102')),
  'random_draw', 'P5d a show whose draw has not run is still in its draw phase');

-- P6 the helper is not callable by clients
SELECT pg_temp.expect_eq(
  (has_function_privilege('anon', 'private.show_draw_closes_at(uuid)', 'EXECUTE')
   OR has_function_privilege('authenticated', 'private.show_draw_closes_at(uuid)', 'EXECUTE'))::text,
  'false', 'P6 anon and authenticated cannot execute show_draw_closes_at');

-- P7 entries opening postponed past the draw period end: the period ends with entries instead
UPDATE public.shows
SET entry_open_date = ((now() AT TIME ZONE 'UTC')::date + 6)::timestamp AT TIME ZONE 'UTC',
    entry_close_date = ((now() AT TIME ZONE 'UTC')::date + 20)::timestamp AT TIME ZONE 'UTC'  -- MYK9-3070: keep 7+ days
WHERE id = pg_temp.id('102');
SELECT pg_temp.expect_eq(
  private.show_draw_closes_at(pg_temp.id('102'))::text,
  ((((now() AT TIME ZONE 'UTC')::date + 20) + TIME '23:59') AT TIME ZONE 'UTC' + INTERVAL '1 minute')::text,
  'P7 a draw period end before entries open is ignored');

-- P8 what the wizard asks
UPDATE public.shows
SET draw_close_date = ((now() AT TIME ZONE 'UTC')::date - 1)::timestamp AT TIME ZONE 'UTC'
WHERE id = pg_temp.id('104');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(pg_temp.id('012'));
SELECT pg_temp.expect_eq(
  public.show_draw_period_ended(pg_temp.id('104'))::text || '/' ||
  public.show_draw_period_ended(pg_temp.id('103'))::text || '/' ||
  public.show_draw_period_ended(pg_temp.id('101'))::text,
  'true/false/false', 'P8 ended before the draw; open period; draw already run');
RESET ROLE;

-- P9 the draw period end is locked once the draw has run
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.shows SET draw_close_date = NULL WHERE id = %L', pg_temp.id('101')),
  '55000', 'P9a the draw period end cannot change after the draw');
UPDATE public.shows SET draw_close_time = TIME '12:00' WHERE id = pg_temp.id('103');
SELECT pg_temp.expect_eq(
  (SELECT draw_close_time::text FROM public.shows WHERE id = pg_temp.id('103')),
  '12:00:00', 'P9b before the draw it can change');

-- P10 a draw that ran under the default deadline records it (here: a closed show with no draw period end)
UPDATE public.shows
SET entry_close_date = ((now() AT TIME ZONE 'UTC')::date - 1)::timestamp AT TIME ZONE 'UTC',
    entry_close_time = TIME '18:30', draw_close_date = NULL, draw_close_time = NULL
WHERE id = pg_temp.id('103');
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(pg_temp.id('014'));
SELECT public.run_entry_draw(pg_temp.id('103'));
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT (draw_close_date AT TIME ZONE 'UTC')::date::text || ' ' || draw_close_time::text
     FROM public.shows WHERE id = pg_temp.id('103')),
  ((now() AT TIME ZONE 'UTC')::date - 1)::text || ' 18:30:00',
  'P10a the draw wrote the deadline it ran under');
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.shows SET draw_close_date = NULL WHERE id = %L', pg_temp.id('103')),
  '55000', 'P10b and keeps it');

-- P11 a draw period end at the opening minute is ignored
UPDATE public.shows
SET entry_open_date = ((now() AT TIME ZONE 'UTC')::date + 4)::timestamp AT TIME ZONE 'UTC',
    entry_open_time = TIME '09:00',
    draw_close_date = ((now() AT TIME ZONE 'UTC')::date + 4)::timestamp AT TIME ZONE 'UTC',
    draw_close_time = TIME '09:00'
WHERE id = pg_temp.id('102');
SELECT pg_temp.expect_eq(
  private.show_draw_closes_at(pg_temp.id('102'))::text,
  ((((now() AT TIME ZONE 'UTC')::date + 20) + TIME '23:59') AT TIME ZONE 'UTC' + INTERVAL '1 minute')::text,
  'P11 an end at the opening minute is ignored');

ROLLBACK;
