-- MYK9-3412 (migration 20261223183700): undo a random draw once, and run it only against the checked list.
--
-- U1 a list that differs from the waiting entries refuses the draw; the matching list runs it
-- U2 only the secretary may read or undo, and a reason is required; anon cannot execute or read
-- U3 refused: an online entry in the draw
-- U4 refused: money recorded
-- U5 refused: an offer withdrawn since the draw
-- U6 refused: an entry made since the draw
-- U7 refused: more than 48 hours after the draw
-- U8 undo puts every request back to waiting, leaves no offer, live entry or amount owed, and keeps the run
-- U9 the secretary can add a missed mailed entry and run again
-- U10 the second draw cannot be undone
-- U11 refused: an open cart
-- U12 the entry phase says whether that draw could still be undone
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

CREATE FUNCTION pg_temp.id(p_suffix text)
RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-0000-0000-000034123' || p_suffix)::uuid
$f$;

CREATE FUNCTION pg_temp.as_user(p_uid uuid) RETURNS void LANGUAGE sql AS $f$
  SELECT set_config('request.jwt.claim.sub', p_uid::text, true),
         set_config('request.jwt.claims',
           jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$f$;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3412 Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'OwnerF3412', 'myk9-3412-a@example.test'),
       (pg_temp.id('013'), 'Sam', 'SecretaryF3412', 'myk9-3412-sec@example.test'),
       (pg_temp.id('015'), 'Nora', 'NoAccountF3412', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (pg_temp.id('012'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3412-a@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  (pg_temp.id('014'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3412-sec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
UPDATE public.people SET auth_user_id = pg_temp.id('012') WHERE id = pg_temp.id('011');
UPDATE public.people SET auth_user_id = pg_temp.id('014') WHERE id = pg_temp.id('013');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('013'), r.id, pg_temp.id('021'), true, pg_temp.id('014')
FROM public.roles r
WHERE r.name = 'secretary';

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id('011'), pg_temp.id('012')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id('012'));

CREATE FUNCTION pg_temp.profile() RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012')
$f$;

-- One paper draw show, one class with two places, so of three mailed entries one waits.
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity, entry_method)
SELECT pg_temp.id('101'), 'MYK9-3412 Draw', 'AKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today - 20)::timestamp AT TIME ZONE 'UTC', (today - 2)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 25, 35, true, true, 125, 'random_draw'
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'T1', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee, max_entries, allow_waitlist)
VALUES (pg_temp.id('301'), pg_temp.id('201'), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 2, true);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('401'), 'MYK9-3412 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.id('015')),
       (pg_temp.id('402'), 'MYK9-3412 Dog 2', 'Dos', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('403'), 'MYK9-3412 Dog 3', 'Tres', 'Beagle', 'active', pg_temp.id('015')),
       (pg_temp.id('404'), 'MYK9-3412 Dog 4', 'Cuatro', 'Beagle', 'active', pg_temp.id('015')),
       (pg_temp.id('405'), 'MYK9-3412 Dog 5', 'Cinco', 'Beagle', 'active', NULL);

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.id('401'), 'AKC', 'SR34120001', true),
       (pg_temp.id('402'), 'AKC', 'SR34120002', true),
       (pg_temp.id('403'), 'AKC', 'SR34120003', true),
       (pg_temp.id('404'), 'AKC', 'SR34120004', true),
       (pg_temp.id('405'), 'AKC', 'SR34120005', true);

CREATE FUNCTION pg_temp.expect_error(p_sql text, p_state text, p_message text, p_label text)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = p_state AND SQLERRM LIKE p_message THEN
      RAISE NOTICE 'PASS %', p_label;
      RETURN;
    END IF;
    RAISE EXCEPTION 'FAIL %: got % %', p_label, SQLSTATE, SQLERRM;
  END;
  RAISE EXCEPTION 'FAIL %: no error', p_label;
END;
$f$;

CREATE FUNCTION pg_temp.waiting_ids() RETURNS uuid[] LANGUAGE sql STABLE AS $f$
  SELECT ARRAY(SELECT r.id FROM public.entry_draw_requests r
                WHERE r.show_id = pg_temp.id('101') AND r.status = 'requested' ORDER BY r.id)
$f$;

CREATE FUNCTION pg_temp.blocker() RETURNS text LANGUAGE sql VOLATILE AS $f$
  SELECT public.entry_draw_undo_status(pg_temp.id('101')) ->> 'blocker'
$f$;

CREATE FUNCTION pg_temp.undo_sql() RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT format('SELECT public.undo_entry_draw(%L, %L)', pg_temp.id('101'), 'A mailed entry was missed')
$f$;

SELECT pg_temp.as_user(pg_temp.id('014'));
SELECT public.request_entry_draw(pg_temp.id('301'), NULL, pg_temp.id(d), NULL, 'Nora N', 'mail_in')
  FROM unnest(ARRAY['401', '403', '404']) AS d;

-- U1
SELECT pg_temp.expect_error(
  format('SELECT public.run_entry_draw(%L, %L::uuid[])', pg_temp.id('101'), (pg_temp.waiting_ids())[1:2]),
  '55000', 'The entries changed since you checked the list%', 'U1a a short list is refused');
SELECT public.run_entry_draw(pg_temp.id('101'), pg_temp.waiting_ids());
SELECT pg_temp.expect_eq(
  (SELECT d.drawn_in_count || '/' || d.waitlisted_count FROM public.draw_runs d WHERE d.show_id = pg_temp.id('101')),
  '2/1', 'U1b the checked list runs: two places, one waits');

-- U12: the phase says the draw can still be undone.
SELECT pg_temp.expect_eq(
  public.show_entry_phase(pg_temp.id('101')), 'first_received_reversible', 'U12a reversible after the draw');

-- U2
SELECT pg_temp.expect_eq(pg_temp.blocker(), NULL, 'U2a a clean paper draw can be undone');
SELECT pg_temp.expect_error(
  format('SELECT public.undo_entry_draw(%L, %L)', pg_temp.id('101'), '   '),
  '22023', 'Say why%', 'U2b a reason is required');
SELECT pg_temp.as_user(pg_temp.id('012'));
SELECT pg_temp.expect_error(pg_temp.undo_sql(), '42501', 'Only the show secretary%', 'U2c an exhibitor cannot undo');
SELECT pg_temp.expect_error(
  format('SELECT public.entry_draw_undo_status(%L)', pg_temp.id('101')),
  '42501', 'Only the show secretary%', 'U2d an exhibitor cannot read the status');
SELECT pg_temp.as_user(pg_temp.id('014'));
SELECT pg_temp.expect_eq(
  (has_function_privilege('anon', 'public.undo_entry_draw(uuid, text)', 'EXECUTE')
   OR has_function_privilege('anon', 'public.entry_draw_undo_status(uuid)', 'EXECUTE')
   OR has_function_privilege('anon', 'public.run_entry_draw(uuid, uuid[])', 'EXECUTE')
   OR has_table_privilege('anon', 'public.draw_run_undos', 'SELECT')
   OR has_table_privilege('authenticated', 'public.draw_run_undos', 'INSERT, UPDATE, DELETE'))::text,
  'false', 'U2e anon has nothing and authenticated cannot write the record');

-- U3
SAVEPOINT s;
UPDATE public.entry_draw_requests SET joined_via = 'online', exhibitor_id = pg_temp.profile()
 WHERE show_id = pg_temp.id('101') AND dog_id = pg_temp.id('404');
SELECT pg_temp.expect_error(pg_temp.undo_sql(), '55000', '%included online entries%', 'U3 online entry');
SELECT pg_temp.expect_eq(
  public.show_entry_phase(pg_temp.id('101')), 'first_received', 'U12c a draw with an online entry is permanent');
ROLLBACK TO SAVEPOINT s;

-- U4: a part check on an offered entry's form.
SELECT public.record_enrollment_payment(
  (SELECT en.id FROM public.enrollments en WHERE en.show_id = pg_temp.id('101')), 'payment', 10, 'check', NULL, '1001');
SELECT pg_temp.expect_error(pg_temp.undo_sql(), '55000', 'Money has been recorded%', 'U4 money');
ROLLBACK TO SAVEPOINT s;

-- U11: an exhibitor's open cart.
INSERT INTO public.entry_carts (show_id, exhibitor_id, status)
VALUES (pg_temp.id('101'), pg_temp.profile(), 'active');
SELECT pg_temp.expect_error(pg_temp.undo_sql(), '55000', '%open cart%', 'U11 open cart');
ROLLBACK TO SAVEPOINT s;

-- U5
SELECT public.withdraw_waitlist_offer_internal(
  (SELECT w.id FROM public.waitlist_entries w WHERE w.status = 'offered' AND w.class_id = pg_temp.id('301') LIMIT 1),
  pg_temp.id('014'));
SELECT pg_temp.expect_error(pg_temp.undo_sql(), '55000', 'Entries have changed%', 'U5 offer withdrawn');
ROLLBACK TO SAVEPOINT s;

-- U6
INSERT INTO public.entries (dog_id, class_id, show_id, trial_id, entry_status, entry_fee, payment_status, payment_method)
VALUES (pg_temp.id('402'), pg_temp.id('301'), pg_temp.id('101'), pg_temp.id('201'), 'confirmed', 30, 'pending', 'check');
SELECT pg_temp.expect_error(pg_temp.undo_sql(), '55000', 'Entries have changed%', 'U6 a later entry');
ROLLBACK TO SAVEPOINT s;

-- U7: the whole draw moved 49 hours back.
UPDATE public.draw_runs SET run_at = run_at - interval '49 hours' WHERE show_id = pg_temp.id('101');
UPDATE public.waitlist_entries SET created_at = created_at - interval '49 hours' WHERE class_id = pg_temp.id('301');
SELECT pg_temp.expect_error(pg_temp.undo_sql(), '55000', '%within 48 hours%', 'U7 too late');
SELECT pg_temp.expect_eq(
  public.show_entry_phase(pg_temp.id('101')), 'first_received', 'U12d permanent once the window passed');
ROLLBACK TO SAVEPOINT s;

-- U8
SELECT public.undo_entry_draw(pg_temp.id('101'), ' A mailed entry was missed ');
SELECT pg_temp.expect_eq(cardinality(pg_temp.waiting_ids())::text, '3', 'U8a every request waits again');
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.waitlist_entries w WHERE w.class_id = pg_temp.id('301')),
  '0', 'U8b no offer or wait-list row is left');
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.entries e WHERE e.class_id = pg_temp.id('301') AND e.deleted_at IS NULL),
  '0', 'U8c no live entry is left');
SELECT pg_temp.expect_eq(
  (SELECT en.total_amount || '/' || en.payment_status FROM public.enrollments en WHERE en.show_id = pg_temp.id('101')),
  '0/pending', 'U8d the form owes nothing');
SELECT pg_temp.expect_eq(
  (SELECT u.reason || '/' || u.drawn_in_count || '/' || (u.undone_by = pg_temp.id('014'))::text
     FROM public.draw_run_undos u WHERE u.show_id = pg_temp.id('101'))
   || '/' || (SELECT count(*) FROM public.draw_runs d WHERE d.show_id = pg_temp.id('101')),
  'A mailed entry was missed/2/true/0', 'U8e the first draw and its reason are kept, and no run stands');
SELECT pg_temp.expect_eq(public.show_entry_phase(pg_temp.id('101')), 'random_draw', 'U8f the show is before its draw again');

-- U9
SELECT public.request_entry_draw(pg_temp.id('301'), pg_temp.profile(), pg_temp.id('402'), NULL, 'Pat', 'mail_in');
SELECT public.run_entry_draw(pg_temp.id('101'), pg_temp.waiting_ids());
SELECT pg_temp.expect_eq(
  (SELECT d.request_count || '/' || d.drawn_in_count || '/' || d.waitlisted_count
     FROM public.draw_runs d WHERE d.show_id = pg_temp.id('101')),
  '4/2/2', 'U9 the fixed list draws again');

SELECT pg_temp.expect_eq(
  public.show_entry_phase(pg_temp.id('101')), 'first_received', 'U12b permanent once the one undo is used');

-- U10
SELECT pg_temp.expect_error(pg_temp.undo_sql(), '55000', '%only once%', 'U10 once only');

ROLLBACK;
