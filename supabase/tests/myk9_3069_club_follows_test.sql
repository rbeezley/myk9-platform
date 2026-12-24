-- MYK9-3069 (migration 20261215154100): follow a club, get one email when its entries open.
--
-- One club (secretary 014, exhibitors 012 and 016) with following on, a second club with it off, and two published
-- shows for the first club: S1 opened 1 day ago and is open, S2 opens in 5 days.
--
-- F1 wiring: anon and authenticated cannot write any table; anon can execute only unfollow_club_by_token
-- F2 following is ON by default (MYK9-3111: new clubs get a row from a trigger); an exhibitor cannot change it (42501); the
--    secretary can turn it off (follow_club then refuses, 55000) and back on; no club lacks a settings row
-- F3 follow_club is idempotent, get_club_follow_state shows it, an account reads only its own follows
-- F4 the claim: a follower from before the window opened is claimed for S1 only (not S2); a second claim returns
--    nothing (no double send); a follower who joined AFTER the window opened is not claimed; email turned off is not
--    claimed; a club with following off is not claimed
-- F5 finish marks it sent and a later claim stays empty even after the lease; an unsent claim is retried after 15
--    minutes, at most 3 attempts in all
-- F6 moving S1's dates later never re-sends; a draft or cancelled show, or one whose window closed, is never claimed
-- F7 unfollow_club_by_token removes exactly that follow and answers the same for an unknown token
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

CREATE FUNCTION pg_temp.expect_sqlstate(p_sql text, p_state text, p_label text, p_hint text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $f$
DECLARE
  v_hint text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
    IF SQLSTATE <> p_state THEN
      RAISE EXCEPTION 'FAIL %: SQLSTATE % (%), expected %', p_label, SQLSTATE, SQLERRM, p_state;
    END IF;
    IF p_hint IS NOT NULL AND v_hint IS DISTINCT FROM p_hint THEN
      RAISE EXCEPTION 'FAIL %: hint %, expected %', p_label, v_hint, p_hint;
    END IF;
    RAISE NOTICE 'PASS % (%)', p_label, p_state;
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL %: succeeded, expected SQLSTATE %', p_label, p_state;
END;
$f$;

CREATE FUNCTION pg_temp.id(p_suffix text)
RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-0000-0000-000003069' || p_suffix)::uuid
$f$;

-- Act as a signed-in user for the rest of the current statement block (callers RESET ROLE afterwards).
CREATE FUNCTION pg_temp.as_user(p_suffix text)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pg_temp.id(p_suffix)::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', pg_temp.id(p_suffix), 'role', 'authenticated')::text, true);
END;
$f$;

CREATE FUNCTION pg_temp.as_service()
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'service_role')::text, true);
END;
$f$;

GRANT EXECUTE ON FUNCTION pg_temp.expect_eq(text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION pg_temp.expect_sqlstate(text, text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION pg_temp.id(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION pg_temp.as_service() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3069 Test Club', now()),
       (pg_temp.id('022'), 'MYK9-3069 Quiet Club', now());
UPDATE public.clubs SET is_demo = true WHERE id IN (pg_temp.id('021'), pg_temp.id('022'));

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'Exhibitor3069', 'myk9-3069-a@example.test'),
       (pg_temp.id('013'), 'Sam', 'Secretary3069', 'myk9-3069-sec@example.test'),
       (pg_temp.id('015'), 'Lee', 'Exhibitor3069', 'myk9-3069-b@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT pg_temp.id(v.s), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       v.email, '', now(), now(), now(), '{}', '{}', false, false, false
FROM (VALUES ('012', 'myk9-3069-a@example.test'),
             ('014', 'myk9-3069-sec@example.test'),
             ('016', 'myk9-3069-b@example.test')) AS v(s, email);
UPDATE public.people SET auth_user_id = pg_temp.id('012') WHERE id = pg_temp.id('011');
UPDATE public.people SET auth_user_id = pg_temp.id('014') WHERE id = pg_temp.id('013');
UPDATE public.people SET auth_user_id = pg_temp.id('016') WHERE id = pg_temp.id('015');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('013'), r.id, pg_temp.id('021'), true, pg_temp.id('014')
FROM public.roles r WHERE r.name = 'secretary';

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity)
SELECT v.id, v.name, 'AKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today + v.open_offset)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, true, 125
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor,
     (VALUES (pg_temp.id('101'), 'MYK9-3069 Open Show', -1),
             (pg_temp.id('102'), 'MYK9-3069 Later Show', 5)) AS v(id, name, open_offset);

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'MYK9-3069 Trial', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC'),
       (pg_temp.id('202'), pg_temp.id('102'), 'MYK9-3069 Trial 2', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC');

-- F1 wiring
SELECT pg_temp.expect_eq(
  (SELECT bool_or(has_table_privilege('anon', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE'))
   FROM unnest(ARRAY['club_follow_settings', 'club_follows', 'club_follow_alerts']) AS t)::text,
  'false', 'F1a anon has no privilege on any follow table');
SELECT pg_temp.expect_eq(
  (SELECT bool_or(has_table_privilege('authenticated', 'public.' || t, 'INSERT,UPDATE,DELETE'))
   FROM unnest(ARRAY['club_follow_settings', 'club_follows', 'club_follow_alerts']) AS t)::text,
  'false', 'F1b authenticated cannot write any follow table directly');
SELECT pg_temp.expect_eq(
  (has_function_privilege('anon', 'public.follow_club(uuid)', 'EXECUTE')
   OR has_function_privilege('anon', 'public.unfollow_club(uuid)', 'EXECUTE')
   OR has_function_privilege('anon', 'public.claim_club_follow_alerts(integer)', 'EXECUTE')
   OR has_function_privilege('authenticated', 'public.claim_club_follow_alerts(integer)', 'EXECUTE')
   OR has_function_privilege('authenticated', 'public.finish_club_follow_alert(uuid, uuid, boolean)', 'EXECUTE'))::text,
  'false', 'F1c anon cannot follow; only the service role claims or finishes alerts');
SELECT pg_temp.expect_eq(
  has_function_privilege('anon', 'public.unfollow_club_by_token(uuid)', 'EXECUTE')::text,
  'true', 'F1d anon can use the unsubscribe link');

-- F2 on by default (MYK9-3111)
SELECT pg_temp.expect_eq(
  (SELECT enabled::text FROM public.club_follow_settings WHERE club_id = pg_temp.id('021')),
  'true', 'F2a a new club has following on by default');
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.clubs c
   WHERE NOT EXISTS (SELECT 1 FROM public.club_follow_settings s WHERE s.club_id = c.id)),
  '0', 'F2e no club lacks a following setting');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_sqlstate(format($q$SELECT public.set_club_follow_enabled(%L, false)$q$, pg_temp.id('021')), '42501',
  'F2b an exhibitor cannot change following');
SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_eq(public.set_club_follow_enabled(pg_temp.id('021'), false)::text, 'false', 'F2f the secretary turns it off');
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_sqlstate(format($q$SELECT public.follow_club(%L)$q$, pg_temp.id('021')), '55000',
  'F2g a club with following off cannot be followed');
SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_eq(public.set_club_follow_enabled(pg_temp.id('021'), true)::text, 'true', 'F2c the secretary turns it back on');
RESET ROLE;

-- F2d a Ringside passcode (anonymous) session cannot follow
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.id('012'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
SELECT pg_temp.expect_sqlstate(format($q$SELECT public.follow_club(%L)$q$, pg_temp.id('021')), '42501',
  'F2d an anonymous session cannot follow');
RESET ROLE;

-- A second account already follows, so F3a can show an account reads only its own row. It joined AFTER S1 opened.
INSERT INTO public.club_follows (auth_user_id, club_id, created_at)
VALUES (pg_temp.id('016'), pg_temp.id('021'), now());

-- F3 following
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT public.follow_club(pg_temp.id('021'));
SELECT public.follow_club(pg_temp.id('021'));
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.club_follows)::text, '1', 'F3a following twice keeps one row and an account reads only its own');
SELECT pg_temp.expect_eq((SELECT following::text FROM public.get_club_follow_state(pg_temp.id('021'))), 'true', 'F3b state says following');
SELECT pg_temp.expect_eq((SELECT club_name FROM public.get_my_followed_clubs()), 'MYK9-3069 Test Club', 'F3c the settings list names the club');
RESET ROLE;

UPDATE public.club_follows SET created_at = now() - interval '10 days' WHERE auth_user_id = pg_temp.id('012');

-- MYK9-3435: a club whose approval is revoked sends no follow alerts.
UPDATE public.clubs SET authorized_at = NULL WHERE id = pg_temp.id('021');
SET LOCAL ROLE service_role;
SELECT pg_temp.as_service();
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.claim_club_follow_alerts(100))::text, '0', 'F4 pre an unapproved club claims no alerts');
RESET ROLE;
UPDATE public.clubs SET authorized_at = now() WHERE id = pg_temp.id('021');

-- F4 the claim
SET LOCAL ROLE service_role;
SELECT pg_temp.as_service();
CREATE TEMP TABLE claim1 AS SELECT * FROM public.claim_club_follow_alerts(100);
SELECT pg_temp.expect_eq((SELECT count(*) FROM claim1)::text, '1', 'F4a one alert: the early follower, the open show only');
SELECT pg_temp.expect_eq((SELECT show_id::text FROM claim1), pg_temp.id('101')::text, 'F4b it is the open show');
SELECT pg_temp.expect_eq((SELECT auth_user_id::text FROM claim1), pg_temp.id('012')::text, 'F4c it is the early follower, not the one who joined after');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.claim_club_follow_alerts(100))::text, '0', 'F4d a second claim returns nothing');
RESET ROLE;

UPDATE public.club_follows SET created_at = now() - interval '10 days' WHERE auth_user_id = pg_temp.id('016');
INSERT INTO public.notification_preferences (auth_user_id, email_enabled) VALUES (pg_temp.id('016'), false);
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.claim_club_follow_alerts(100))::text, '0', 'F4e email turned off means no alert');
RESET ROLE;
UPDATE public.club_follow_settings SET enabled = false WHERE club_id = pg_temp.id('021');
UPDATE public.club_follow_alerts SET claimed_at = now() - interval '1 hour', sent_at = NULL WHERE auth_user_id = pg_temp.id('012');
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.claim_club_follow_alerts(100))::text, '0', 'F4f a club with following off sends nothing');
RESET ROLE;
UPDATE public.club_follow_settings SET enabled = true WHERE club_id = pg_temp.id('021');

-- F5 retries and finishing
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.claim_club_follow_alerts(100))::text, '1', 'F5a an unsent claim older than 15 minutes is retried');
SELECT pg_temp.expect_eq((SELECT attempts::text FROM public.club_follow_alerts WHERE auth_user_id = pg_temp.id('012')), '2', 'F5b the retry counts as attempt 2');
RESET ROLE;
UPDATE public.club_follow_alerts SET claimed_at = now() - interval '1 hour' WHERE auth_user_id = pg_temp.id('012');
SET LOCAL ROLE service_role;
SELECT count(*) FROM public.claim_club_follow_alerts(100);
RESET ROLE;
UPDATE public.club_follow_alerts SET claimed_at = now() - interval '1 hour' WHERE auth_user_id = pg_temp.id('012');
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.claim_club_follow_alerts(100))::text, '0', 'F5c three attempts is the limit');
RESET ROLE;
UPDATE public.club_follow_alerts SET attempts = 1, claimed_at = now() - interval '1 hour' WHERE auth_user_id = pg_temp.id('012');
SET LOCAL ROLE service_role;
SELECT public.finish_club_follow_alert(pg_temp.id('101'), pg_temp.id('012'), true);
RESET ROLE;
UPDATE public.club_follow_alerts SET claimed_at = now() - interval '1 hour' WHERE auth_user_id = pg_temp.id('012');
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.claim_club_follow_alerts(100))::text, '0', 'F5d a sent alert is never claimed again');
RESET ROLE;

-- F6 dates move, closed or unpublished shows
-- Later, but still inside the 2-day eligibility window, so only the permanent (show, follower) row stops a re-send.
UPDATE public.shows SET entry_open_date = (now() AT TIME ZONE 'UTC')::date::timestamp AT TIME ZONE 'UTC'
 WHERE id = pg_temp.id('101');
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.claim_club_follow_alerts(100))::text, '0', 'F6a moving the open date never re-sends');
RESET ROLE;
UPDATE public.shows SET entry_open_date = ((now() AT TIME ZONE 'UTC')::date - 1)::timestamp AT TIME ZONE 'UTC',
                        status = 'draft' WHERE id = pg_temp.id('102');
UPDATE public.club_follows SET created_at = now() - interval '30 days';
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.claim_club_follow_alerts(100) WHERE show_id = pg_temp.id('102'))::text, '0', 'F6b a draft show is never claimed');
RESET ROLE;
UPDATE public.shows SET status = 'in_progress', entry_open_date = ((now() AT TIME ZONE 'UTC')::date - 1)::timestamp AT TIME ZONE 'UTC',
                        entry_close_date = ((now() AT TIME ZONE 'UTC')::date + 5)::timestamp AT TIME ZONE 'UTC'
 WHERE id = pg_temp.id('102');
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.claim_club_follow_alerts(100) WHERE show_id = pg_temp.id('102'))::text, '0', 'F6d a running show is never claimed even with its window open');
RESET ROLE;
UPDATE public.shows SET status = 'published', entry_close_date = ((now() AT TIME ZONE 'UTC')::date - 1)::timestamp AT TIME ZONE 'UTC'
 WHERE id = pg_temp.id('102');
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.claim_club_follow_alerts(100) WHERE show_id = pg_temp.id('102'))::text, '0', 'F6c a show whose window closed is never claimed');
RESET ROLE;

-- F7 unsubscribe by token
SELECT pg_temp.expect_eq(public.unfollow_club_by_token(gen_random_uuid())::text, 'true', 'F7a an unknown token answers the same');
SELECT public.unfollow_club_by_token((SELECT unsubscribe_token FROM public.club_follows WHERE auth_user_id = pg_temp.id('012')));
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.club_follows WHERE auth_user_id = pg_temp.id('012'))::text, '0', 'F7b the token removes that follow');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.club_follows WHERE auth_user_id = pg_temp.id('016'))::text, '1', 'F7c and no other');

-- F8 (MYK9-3111) the server follows when her entry exists. The client only records her tick.
INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee, max_entries)
VALUES (pg_temp.id('301'), pg_temp.id('201'), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 20),
       (pg_temp.id('302'), pg_temp.id('201'), 'Container Novice A', 'Container', 'Novice', 'upcoming', 'manual', 30, 20),
       (pg_temp.id('303'), pg_temp.id('201'), 'Buried Novice A', 'Buried', 'Novice', 'upcoming', 'manual', 30, 20);
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('401'), 'MYK9-3111 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('402'), 'MYK9-3111 Dog 2', 'Dos', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('403'), 'MYK9-3111 Dog 3', 'Tres', 'Beagle', 'active', pg_temp.id('015'));
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT pg_temp.id(s), 'AKC', 'SR3111' || s, true FROM unnest(ARRAY['401', '402', '403']) AS s;

SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM pg_trigger
    WHERE NOT tgisinternal AND tgname IN ('entries_apply_club_follow_intent',
          'waitlist_entries_apply_club_follow_intent', 'entry_draw_requests_apply_club_follow_intent'))::text,
  '3', 'F8a the entry, wait-list and draw triggers exist');
SELECT pg_temp.expect_eq(
  (SELECT bool_or(has_table_privilege(r, 'public.club_follow_intents', 'SELECT,INSERT,UPDATE,DELETE'))
   FROM unnest(ARRAY['anon', 'authenticated']) AS r)::text,
  'false', 'F8b nobody but the service role touches the ticks directly');

-- Her cart is being paid (card fulfilment has no signed-in user, so the cart names the payer).
INSERT INTO public.exhibitor_profiles (id, person_id, auth_user_id)
VALUES (pg_temp.id('801'), pg_temp.id('011'), pg_temp.id('012'))
ON CONFLICT (auth_user_id) DO UPDATE SET person_id = excluded.person_id;
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status)
SELECT pg_temp.id('811'), ep.id, pg_temp.id('101'), 'fulfilling' FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012');
INSERT INTO public.entry_cart_items (cart_id, dog_id, class_id, entry_fee_cents)
VALUES (pg_temp.id('811'), pg_temp.id('401'), pg_temp.id('301'), 3000),
       (pg_temp.id('811'), pg_temp.id('402'), pg_temp.id('302'), 3000);

-- F8c a tick alone follows nothing; an entry for her dog does, and consumes the tick
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT public.record_club_follow_intent(pg_temp.id('101'), true);
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.club_follows WHERE auth_user_id = pg_temp.id('012'))::text,
  '0', 'F8c a tick alone follows nothing');
SET LOCAL ROLE service_role;
SELECT pg_temp.as_service();
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status)
VALUES (pg_temp.id('701'), pg_temp.id('401'), pg_temp.id('301'), pg_temp.id('101'), pg_temp.id('201'), 'paid');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.club_follows WHERE auth_user_id = pg_temp.id('012') AND club_id = pg_temp.id('021'))::text || '/' ||
  (SELECT count(*) FROM public.club_follow_intents WHERE auth_user_id = pg_temp.id('012'))::text,
  '1/0', 'F8d her entry follows the club (even filed by the service role) and uses up the tick');

-- F8e an unticked box follows nothing; a different owner's tick is not used by someone else's dog
DELETE FROM public.club_follows WHERE auth_user_id = pg_temp.id('012');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT public.record_club_follow_intent(pg_temp.id('101'), true);
SELECT public.record_club_follow_intent(pg_temp.id('101'), false);
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT pg_temp.as_service();
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status)
VALUES (pg_temp.id('702'), pg_temp.id('402'), pg_temp.id('301'), pg_temp.id('101'), pg_temp.id('201'), 'paid');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.club_follows WHERE auth_user_id = pg_temp.id('012'))::text,
  '0', 'F8e an unticked box follows nothing');

-- F8f a tick for one account is never spent by another owner's dog
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT public.record_club_follow_intent(pg_temp.id('101'), true);
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT pg_temp.as_service();
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status)
VALUES (pg_temp.id('703'), pg_temp.id('403'), pg_temp.id('301'), pg_temp.id('101'), pg_temp.id('201'), 'paid');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.club_follows WHERE auth_user_id = pg_temp.id('012'))::text || '/' ||
  (SELECT count(*) FROM public.club_follow_intents WHERE auth_user_id = pg_temp.id('012'))::text,
  '0/1', 'F8f another owner''s entry neither follows nor uses her tick');

-- F8g a club with following off follows nothing; an old tick is ignored
UPDATE public.club_follow_settings SET enabled = false WHERE club_id = pg_temp.id('021');
SET LOCAL ROLE service_role;
SELECT pg_temp.as_service();
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status)
VALUES (pg_temp.id('704'), pg_temp.id('401'), pg_temp.id('302'), pg_temp.id('101'), pg_temp.id('201'), 'paid');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.club_follows WHERE auth_user_id = pg_temp.id('012'))::text,
  '0', 'F8g a club with following off follows nobody');
UPDATE public.club_follow_settings SET enabled = true WHERE club_id = pg_temp.id('021');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT public.record_club_follow_intent(pg_temp.id('101'), true);
RESET ROLE;
UPDATE public.club_follow_intents SET created_at = now() - interval '7 hours' WHERE auth_user_id = pg_temp.id('012');
SET LOCAL ROLE service_role;
SELECT pg_temp.as_service();
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status)
VALUES (pg_temp.id('705'), pg_temp.id('402'), pg_temp.id('302'), pg_temp.id('101'), pg_temp.id('201'), 'paid');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.club_follows WHERE auth_user_id = pg_temp.id('012'))::text,
  '0', 'F8h a tick older than 6 hours is ignored');

-- F8j someone else filing for her dog (a secretary) neither follows nor spends her tick
INSERT INTO public.club_follow_intents (auth_user_id, show_id) VALUES (pg_temp.id('012'), pg_temp.id('101'))
ON CONFLICT (auth_user_id, show_id) DO UPDATE SET created_at = now();
SELECT pg_temp.as_user('014');
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status)
VALUES (pg_temp.id('706'), pg_temp.id('401'), pg_temp.id('303'), pg_temp.id('101'), pg_temp.id('201'), 'confirmed');
SELECT pg_temp.as_service();
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.club_follows WHERE auth_user_id = pg_temp.id('012'))::text || '/' ||
  (SELECT count(*) FROM public.club_follow_intents WHERE auth_user_id = pg_temp.id('012'))::text,
  '0/1', 'F8j an entry filed by someone else neither follows nor spends her tick');

-- F8k her checkout was abandoned and a co-owner pays: the service-role entry does not spend her tick
DELETE FROM public.entry_carts WHERE id = pg_temp.id('811');
-- An earlier paid cart of hers stays on file next to the abandoned one.
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status)
SELECT pg_temp.id('813'), ep.id, pg_temp.id('101'), 'submitted' FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012');
INSERT INTO public.entry_cart_items (cart_id, dog_id, class_id, entry_fee_cents)
VALUES (pg_temp.id('813'), pg_temp.id('402'), pg_temp.id('301'), 3000);
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status)
SELECT pg_temp.id('812'), ep.id, pg_temp.id('101'), 'active' FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012');
INSERT INTO public.entry_cart_items (cart_id, dog_id, class_id, entry_fee_cents)
VALUES (pg_temp.id('812'), pg_temp.id('402'), pg_temp.id('303'), 3000);
SET LOCAL ROLE service_role;
SELECT pg_temp.as_service();
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status)
VALUES (pg_temp.id('707'), pg_temp.id('402'), pg_temp.id('303'), pg_temp.id('101'), pg_temp.id('201'), 'paid');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.club_follows WHERE auth_user_id = pg_temp.id('012'))::text || '/' ||
  (SELECT count(*) FROM public.club_follow_intents WHERE auth_user_id = pg_temp.id('012'))::text,
  '0/1', 'F8k a co-owner paying does not follow for her or spend her tick');

-- F8i a Ringside (anonymous) session cannot record a tick
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.id('012'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
SELECT pg_temp.expect_sqlstate(format($q$SELECT public.record_club_follow_intent(%L, true)$q$, pg_temp.id('101')), '42501',
  'F8i an anonymous session cannot record a tick');
RESET ROLE;

ROLLBACK;
