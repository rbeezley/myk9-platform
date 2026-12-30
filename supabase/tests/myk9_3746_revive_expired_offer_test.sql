-- MYK9-3746 (migration 20261229234700): a late payment revives an expired wait-list offer only
-- while the spot is still free, decided by revive_expired_waitlist_claim.
--
--   R1  Offer ran out, spot free: entry confirmed + paid, offer row 'accepted'.
--   R2  Spot refilled by a replacement that already paid (offer 'accepted') or a new entry:
--       'spot_filled', nothing written, no wait-list row added.
--   R3  A class with no limit and another open offer: nothing is oversold, so it revives.
--   R4  A withdrawn or declined offer: never.
--   R5  The dog has another live entry in the class: 'dog_reentered'.
--   R6  The class has finished: 'class_closed'.
--   R7  An expiry that stopped half way (entry expired, offer still 'offered') still revives.
--   R8  A second call on a revived entry: 'not_claimable'. No linked offer: 'offer_not_found'.
--   E1  close_waitlist_offer: the entry and the offer row end together, expired or declined.
--   E2  A decline takes over an entry the expiry job already ended.
--   E3  A paid entry: 'paid', nothing written.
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

-- One class per case: 301..308. Limit 1 except 303 (no limit).
INSERT INTO public.classes (id, trial_id, name, status, status_source, max_entries, allow_waitlist)
SELECT pg_temp.fid((300 + n)::text), pg_temp.fid('201'), 'Class ' || n,
       CASE WHEN n = 6 THEN 'completed' ELSE 'upcoming' END, 'manual',
       CASE WHEN n = 3 THEN 0 ELSE 1 END, true
FROM generate_series(1, 10) AS n;

INSERT INTO public.dogs (id, call_name, breed, owner_id)
SELECT pg_temp.fid((400 + n)::text), 'Dog' || (400 + n), 'Beagle', pg_temp.fid('011')
FROM generate_series(1, 9) AS n;
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, registered_name)
SELECT pg_temp.fid((400 + n)::text), 'AKC', 'SW3746' || n, 'Dog ' || n || ' Formally'
FROM generate_series(1, 9) AS n;

-- 601..608: the expired offers' entries, dog 40n in class 30n.
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, payment_status)
SELECT pg_temp.fid((600 + n)::text), pg_temp.fid((400 + n)::text), pg_temp.fid((300 + n)::text),
       pg_temp.fid('101'), pg_temp.fid('201'), 'promotion-expired', 'pending'
FROM generate_series(1, 8) AS n;

INSERT INTO public.waitlist_entries (
  id, class_id, exhibitor_id, dog_id, position, status, joined_via,
  offered_at, offer_expires_at, promoted_entry_id
)
SELECT pg_temp.fid((500 + v.n)::text), pg_temp.fid((300 + v.n)::text), ep.id,
       pg_temp.fid((400 + v.n)::text), 1, v.status, 'online',
       now() - interval '3 days', now() - interval '1 day', pg_temp.fid((600 + v.n)::text)
FROM public.exhibitor_profiles ep
CROSS JOIN (VALUES (1, 'expired'), (2, 'expired'), (3, 'expired'), (4, 'withdrawn'),
                   (5, 'expired'), (6, 'expired'), (7, 'offered'), (8, 'declined')) AS v(n, status)
WHERE ep.auth_user_id = pg_temp.fid('021');

-- 610 is dog 408's expired claim on class 310.
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, payment_status)
VALUES (pg_temp.fid('610'), pg_temp.fid('408'), pg_temp.fid('310'), pg_temp.fid('101'),
        pg_temp.fid('201'), 'promotion-expired', 'pending');
INSERT INTO public.waitlist_entries (
  id, class_id, exhibitor_id, dog_id, position, status, joined_via,
  offered_at, offer_expires_at, promoted_entry_id
)
SELECT pg_temp.fid('510'), pg_temp.fid('310'), ep.id, pg_temp.fid('408'), 1, 'expired', 'online',
       now() - interval '3 days', now() - interval '1 day', pg_temp.fid('610')
FROM public.exhibitor_profiles ep
WHERE ep.auth_user_id = pg_temp.fid('021');

-- 302: a replacement dog took the only spot and paid. 303: another offer is open (no limit).
-- 305: dog 405 entered the class again. Today's unique index refuses that second row; the
-- re-entry change will exempt 'promotion-expired', so the index is dropped here (rolled back).
DROP INDEX public.entries_dog_class_unique_idx;
SET LOCAL ROLE service_role;
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, payment_status)
VALUES
  (pg_temp.fid('702'), pg_temp.fid('409'), pg_temp.fid('302'), pg_temp.fid('101'),
   pg_temp.fid('201'), 'confirmed', 'paid'),
  (pg_temp.fid('703'), pg_temp.fid('409'), pg_temp.fid('303'), pg_temp.fid('101'),
   pg_temp.fid('201'), 'pending-payment', 'pending'),
  (pg_temp.fid('710'), pg_temp.fid('409'), pg_temp.fid('310'), pg_temp.fid('101'),
   pg_temp.fid('201'), 'pending-payment', 'pending'),
  (pg_temp.fid('705'), pg_temp.fid('405'), pg_temp.fid('305'), pg_temp.fid('101'),
   pg_temp.fid('201'), 'confirmed', 'paid');

-- The replacements came from the wait list: 302's has paid ('accepted'), 303's and 310's offers
-- are still open. 310 has a limit of one, so its open offer holds the only spot.
RESET ROLE;
INSERT INTO public.waitlist_entries (
  id, class_id, exhibitor_id, dog_id, position, status, joined_via,
  offered_at, offer_expires_at, promoted_entry_id
)
SELECT pg_temp.fid((500 + v.n)::text), pg_temp.fid(v.class), ep.id, pg_temp.fid('409'), 2, v.status,
       'online', now() - interval '1 hour', now() + interval '1 day', pg_temp.fid((700 + v.m)::text)
FROM public.exhibitor_profiles ep
CROSS JOIN (VALUES (12, '302', 'accepted', 2), (13, '303', 'offered', 3),
                   (20, '310', 'offered', 10)) AS v(n, class, status, m)
WHERE ep.auth_user_id = pg_temp.fid('021');
SET LOCAL ROLE service_role;

SELECT pg_temp.expect_eq(public.revive_expired_waitlist_claim(pg_temp.fid('601'), 'pi_1'),
  'revived', 'R1 free spot revives');
SELECT pg_temp.expect_eq(
  (SELECT entry_status || '/' || payment_status || '/' || stripe_payment_intent_id
     FROM public.entries WHERE id = pg_temp.fid('601')),
  'confirmed/paid/pi_1', 'R1 entry stamped');
SELECT pg_temp.expect_eq(
  (SELECT status FROM public.waitlist_entries WHERE id = pg_temp.fid('501')),
  'accepted', 'R1 offer accepted');
SELECT pg_temp.expect_eq(public.revive_expired_waitlist_claim(pg_temp.fid('601'), 'pi_1'),
  'offer_closed', 'R8 second call writes nothing');

SELECT pg_temp.expect_eq(public.revive_expired_waitlist_claim(pg_temp.fid('602'), 'pi_2'),
  'spot_filled', 'R2 refilled spot');
SELECT pg_temp.expect_eq(
  (SELECT entry_status || '/' || payment_status FROM public.entries WHERE id = pg_temp.fid('602')),
  'promotion-expired/pending', 'R2 entry untouched');
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.waitlist_entries WHERE class_id = pg_temp.fid('302')),
  '2', 'R2 no wait-list row added');

SELECT pg_temp.expect_eq(public.revive_expired_waitlist_claim(pg_temp.fid('603'), 'pi_3'),
  'revived', 'R3 no limit, another offer open');
SELECT pg_temp.expect_eq(public.revive_expired_waitlist_claim(pg_temp.fid('610'), 'pi_10'),
  'spot_filled', 'R2 an open offer holds the only spot');
SELECT pg_temp.expect_eq(public.revive_expired_waitlist_claim(pg_temp.fid('604'), 'pi_4'),
  'offer_withdrawn', 'R4 withdrawn');
SELECT pg_temp.expect_eq(public.revive_expired_waitlist_claim(pg_temp.fid('608'), 'pi_8'),
  'offer_closed', 'R4 declined');
SELECT pg_temp.expect_eq(public.revive_expired_waitlist_claim(pg_temp.fid('605'), 'pi_5'),
  'dog_reentered', 'R5 dog entered again');
SELECT pg_temp.expect_eq(public.revive_expired_waitlist_claim(pg_temp.fid('606'), 'pi_6'),
  'class_closed', 'R6 class finished');
SELECT pg_temp.expect_eq(public.revive_expired_waitlist_claim(pg_temp.fid('607'), 'pi_7'),
  'revived', 'R7 half-finished expiry');
SELECT pg_temp.expect_eq(public.revive_expired_waitlist_claim(pg_temp.fid('799'), 'pi_9'),
  'offer_not_found', 'R8 no linked offer');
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

SELECT pg_temp.expect_eq(
  (SELECT prosecdef::text FROM pg_proc
    WHERE oid = 'public.revive_expired_waitlist_claim(uuid, text)'::regprocedure),
  'true', 'A1 security definer');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_sqlstate(
  'SELECT public.revive_expired_waitlist_claim(gen_random_uuid(), ''pi'')', '42501',
  'A1 authenticated refused');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pg_temp.expect_sqlstate(
  'SELECT public.revive_expired_waitlist_claim(gen_random_uuid(), ''pi'')', '42501',
  'A1 anon refused');
RESET ROLE;

ROLLBACK;
