-- MYK9-3406 (migration 20261223164700): a mailed entry drawn in, or offered a wait-list spot, carries
-- its class fee on the owner's entry form, so the secretary can record the mailed check.
--
-- F1 a mailed draw entry drawn in for an owner with no account: the entry is priced and on the
--    owner's form, and the form owes the fee
-- F2 a part payment leaves the offer open
-- F3 the rest of the check pays the form: the entry is confirmed and the offer accepted
-- F4 an online draw winner is untouched: no fee, no form (checkout prices it)
-- F5 a first-received show's mail-in wait-list offer is priced onto the owner's existing form
-- F6 withdrawing a mail-in offer ends its entry, takes it off the form and clears its fee
-- F7 a mail-in offer for a dog with no owner on record is priced but stays formless
-- F8 an offer the owner's form already holds money for is settled and accepted at once
-- F9 a mail-in offer whose part payment was refunded is withdrawn, freeing its spot
-- F10 a mail-in offer made free is withdrawn, freeing its spot
-- F11 a part check on a form whose only entry is the offer keeps the offer: withdraw answers 'paid'
-- F12 with another entry on the form, the offer is withdrawn and the form keeps its money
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
  SELECT ('00000000-0000-0000-0000-000034063' || p_suffix)::uuid
$f$;

CREATE FUNCTION pg_temp.as_user(p_uid uuid) RETURNS void LANGUAGE sql AS $f$
  SELECT set_config('request.jwt.claim.sub', p_uid::text, true),
         set_config('request.jwt.claims',
           jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$f$;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3406 Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'OwnerF3406', 'myk9-3406-a@example.test'),
       (pg_temp.id('013'), 'Sam', 'SecretaryF3406', 'myk9-3406-sec@example.test'),
       (pg_temp.id('015'), 'Nora', 'NoAccountF3406', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (pg_temp.id('012'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3406-a@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  (pg_temp.id('014'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3406-sec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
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

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity, entry_method)
SELECT v.id, v.name, 'AKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today - 20)::timestamp AT TIME ZONE 'UTC', (today - 2)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 25, 35, true, true, 125, v.method
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor,
     (VALUES (pg_temp.id('101'), 'MYK9-3406 Draw', 'random_draw'),
             (pg_temp.id('102'), 'MYK9-3406 First', 'first_received')
     ) AS v(id, name, method);

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'T1', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC'),
       (pg_temp.id('202'), pg_temp.id('102'), 'T2', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC');

-- Class 301 has its own $30 fee; class 302 has none, so the show's $25 pre-entry fee applies.
INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee, max_entries, allow_waitlist)
VALUES (pg_temp.id('301'), pg_temp.id('201'), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 5, true),
       (pg_temp.id('302'), pg_temp.id('202'), 'Interior Novice B', 'Interior', 'Novice', 'upcoming', 'manual', NULL, 5, true);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('401'), 'MYK9-3406 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.id('015')),
       (pg_temp.id('402'), 'MYK9-3406 Dog 2', 'Dos', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('403'), 'MYK9-3406 Dog 3', 'Tres', 'Beagle', 'active', pg_temp.id('015')),
       (pg_temp.id('404'), 'MYK9-3406 Dog 4', 'Cuatro', 'Beagle', 'active', pg_temp.id('015')),
       (pg_temp.id('405'), 'MYK9-3406 Dog 5', 'Cinco', 'Beagle', 'active', NULL);

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.id('401'), 'AKC', 'SR34060001', true),
       (pg_temp.id('402'), 'AKC', 'SR34060002', true),
       (pg_temp.id('403'), 'AKC', 'SR34060003', true),
       (pg_temp.id('404'), 'AKC', 'SR34060004', true),
       (pg_temp.id('405'), 'AKC', 'SR34060005', true);

CREATE FUNCTION pg_temp.offer_entry(p_dog uuid, p_class uuid) RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT w.promoted_entry_id FROM public.waitlist_entries w
   WHERE w.dog_id = p_dog AND w.class_id = p_class AND w.promoted_entry_id IS NOT NULL
   ORDER BY w.created_at DESC LIMIT 1
$f$;

CREATE FUNCTION pg_temp.owner_form(p_show uuid, p_owner uuid) RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT en.id FROM public.enrollments en WHERE en.show_id = p_show AND en.handler_id = p_owner
$f$;

-- The draw: a mailed request for Nora's dog 401 (no account) and an online request for Pat's dog 402.
SELECT pg_temp.as_user(pg_temp.id('014'));
SELECT public.request_entry_draw(pg_temp.id('301'), NULL, pg_temp.id('401'), NULL, 'Nora N', 'mail_in');
INSERT INTO public.entry_draw_requests (show_id, class_id, exhibitor_id, dog_id, joined_via)
VALUES (pg_temp.id('101'), pg_temp.id('301'), pg_temp.profile(), pg_temp.id('402'), 'online');
SELECT public.run_entry_draw(pg_temp.id('101'));

-- F1
SELECT pg_temp.expect_eq(
  (SELECT e.entry_fee::numeric(10,2)::text FROM public.entries e
    WHERE e.id = pg_temp.offer_entry(pg_temp.id('401'), pg_temp.id('301'))),
  '30.00', 'F1a the drawn-in mailed entry carries the class fee');
SELECT pg_temp.expect_eq(
  (SELECT (e.registration_id = pg_temp.owner_form(pg_temp.id('101'), pg_temp.id('015')))::text
     FROM public.entries e WHERE e.id = pg_temp.offer_entry(pg_temp.id('401'), pg_temp.id('301'))),
  'true', 'F1b it is on the dog owner''s entry form');
SELECT pg_temp.expect_eq(
  (SELECT en.total_amount || '/' || en.payment_status FROM public.enrollments en
    WHERE en.id = pg_temp.owner_form(pg_temp.id('101'), pg_temp.id('015'))),
  '3000/pending', 'F1c the form owes the fee');

-- F4
SELECT pg_temp.expect_eq(
  (SELECT (e.entry_fee IS NULL AND e.registration_id IS NULL AND e.entry_status = 'pending-payment')::text
     FROM public.entries e WHERE e.id = pg_temp.offer_entry(pg_temp.id('402'), pg_temp.id('301'))),
  'true', 'F4 an online draw winner is left for checkout to price');

-- F2: a $10 check against the $30 fee.
SELECT public.record_enrollment_payment(
  pg_temp.owner_form(pg_temp.id('101'), pg_temp.id('015')), 'payment', 10, 'check', NULL, '1001');
SELECT pg_temp.expect_eq(
  (SELECT w.status || '/' || e.entry_status FROM public.waitlist_entries w
     JOIN public.entries e ON e.id = w.promoted_entry_id
    WHERE w.dog_id = pg_temp.id('401') AND w.class_id = pg_temp.id('301')),
  'offered/pending-payment', 'F2 a part payment leaves the offer open');

-- F3: "Paid in full" by check covers the rest. Nora's dog 401 already has armband 102 here
-- (MYK9-3834: the entry confirmed from inside the payment trigger must carry it).
INSERT INTO public.armbands (show_id, dog_id, armband_number, assigned_at, is_available)
VALUES (pg_temp.id('101'), pg_temp.id('401'), '102', now(), false);
SELECT public.record_enrollment_payment(
  pg_temp.owner_form(pg_temp.id('101'), pg_temp.id('015')), 'payment', NULL, 'check', NULL, '1002');
SELECT pg_temp.expect_eq(
  (SELECT w.status || '/' || e.entry_status || '/' || e.payment_status FROM public.waitlist_entries w
     JOIN public.entries e ON e.id = w.promoted_entry_id
    WHERE w.dog_id = pg_temp.id('401') AND w.class_id = pg_temp.id('301')),
  'accepted/confirmed/paid', 'F3a the paid check confirms the entry and accepts the offer');
SELECT pg_temp.expect_eq(
  (SELECT e.armband FROM public.entries e WHERE e.id = pg_temp.offer_entry(pg_temp.id('401'), pg_temp.id('301'))),
  '102', 'F3c the confirmed offer entry carries the dog''s show armband');
SELECT pg_temp.expect_eq(
  (SELECT en.paid_amount::numeric(10,2) || '/' || en.payment_status FROM public.enrollments en
    WHERE en.id = pg_temp.owner_form(pg_temp.id('101'), pg_temp.id('015'))),
  '30.00/paid_by_check', 'F3b the form is paid by check');

-- F5 / F6 / F7: a first-received show. Nora already has a form there (an earlier paid desk entry);
-- the desk files mailed wait-list rows for dogs 403 and 405, and the secretary offers them.
SELECT pg_temp.as_user(pg_temp.id('014'));
INSERT INTO public.entries (dog_id, class_id, show_id, trial_id, entry_status, entry_fee, payment_status, payment_method)
VALUES (pg_temp.id('404'), pg_temp.id('302'), pg_temp.id('102'), pg_temp.id('202'), 'confirmed', 25, 'pending', 'check');
INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, joined_via)
VALUES (pg_temp.id('302'), NULL, pg_temp.id('403'), 1, 'mail_in'),
       (pg_temp.id('302'), NULL, pg_temp.id('405'), 2, 'mail_in');

SELECT public.promote_waitlist_entry(
  (SELECT w.id FROM public.waitlist_entries w WHERE w.dog_id = pg_temp.id('403') AND w.class_id = pg_temp.id('302')));
SELECT pg_temp.expect_eq(
  (SELECT e.entry_fee::numeric(10,2) || '/' || (e.registration_id = pg_temp.owner_form(pg_temp.id('102'), pg_temp.id('015')))::text
     FROM public.entries e WHERE e.id = pg_temp.offer_entry(pg_temp.id('403'), pg_temp.id('302'))),
  '25.00/true', 'F5a a mail-in wait-list offer is priced at the show fee onto the owner''s existing form');
SELECT pg_temp.expect_eq(
  (SELECT en.total_amount::text FROM public.enrollments en
    WHERE en.id = pg_temp.owner_form(pg_temp.id('102'), pg_temp.id('015'))),
  '5000', 'F5b the form owes both classes');

SELECT public.promote_waitlist_entry(
  (SELECT w.id FROM public.waitlist_entries w WHERE w.dog_id = pg_temp.id('405') AND w.class_id = pg_temp.id('302')));
SELECT pg_temp.expect_eq(
  (SELECT e.entry_fee::numeric(10,2) || '/' || (e.registration_id IS NULL)::text
     FROM public.entries e WHERE e.id = pg_temp.offer_entry(pg_temp.id('405'), pg_temp.id('302'))),
  '25.00/true', 'F7 a dog with no owner on record is priced but stays formless');

-- F6: the withdraw RPC runs as the edge function (service_role).
SET LOCAL ROLE service_role;
SELECT public.withdraw_waitlist_offer_internal(
  (SELECT w.id FROM public.waitlist_entries w WHERE w.dog_id = pg_temp.id('403') AND w.class_id = pg_temp.id('302')),
  pg_temp.id('014'));
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT e.entry_status || '/' || (e.entry_fee IS NULL)::text || '/' || (e.registration_id IS NULL)::text
     FROM public.entries e WHERE e.id = pg_temp.offer_entry(pg_temp.id('403'), pg_temp.id('302'))),
  'not_accepted/true/true', 'F6a a withdrawn mail-in offer ends, off the form, with no fee');
SELECT pg_temp.expect_eq(
  (SELECT en.total_amount::text FROM public.enrollments en
    WHERE en.id = pg_temp.owner_form(pg_temp.id('102'), pg_temp.id('015'))),
  '2500', 'F6b the form owes only the class still entered');

-- F8: Pat's form on the first-received show already holds $50 against one $25 class (an
-- overpayment kept on the form). A mail-in offer for Pat's dog 402 is covered by it.
INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee, max_entries, allow_waitlist)
VALUES (pg_temp.id('303'), pg_temp.id('202'), 'Exterior Novice B', 'Exterior', 'Novice', 'upcoming', 'manual', NULL, 5, true),
       (pg_temp.id('304'), pg_temp.id('202'), 'Container Novice B', 'Container', 'Novice', 'upcoming', 'manual', NULL, 5, true);
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('406'), 'MYK9-3406 Dog 6', 'Seis', 'Beagle', 'active', pg_temp.id('011'));
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.id('406'), 'AKC', 'SR34060006', true);
INSERT INTO public.entries (dog_id, class_id, show_id, trial_id, entry_status, entry_fee, payment_status, payment_method)
VALUES (pg_temp.id('406'), pg_temp.id('303'), pg_temp.id('102'), pg_temp.id('202'), 'confirmed', 25, 'pending', 'check');
SELECT public.record_enrollment_payment(
  pg_temp.owner_form(pg_temp.id('102'), pg_temp.id('011')), 'payment', 50, 'check', NULL, '2001');
INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, joined_via)
VALUES (pg_temp.id('303'), pg_temp.profile(), pg_temp.id('402'), 1, 'mail_in');
SELECT public.promote_waitlist_entry(
  (SELECT w.id FROM public.waitlist_entries w WHERE w.dog_id = pg_temp.id('402') AND w.class_id = pg_temp.id('303')));
SELECT pg_temp.expect_eq(
  (SELECT w.status || '/' || e.entry_status || '/' || e.payment_status FROM public.waitlist_entries w
     JOIN public.entries e ON e.id = w.promoted_entry_id
    WHERE w.dog_id = pg_temp.id('402') AND w.class_id = pg_temp.id('303')),
  'accepted/confirmed/paid', 'F8 money the form already holds settles the offer, and it is accepted');
SELECT pg_temp.expect_eq(
  (SELECT (e.armband = a.armband_number)::text FROM public.entries e
     JOIN public.armbands a ON a.show_id = e.show_id AND a.dog_id = e.dog_id
    WHERE e.id = pg_temp.offer_entry(pg_temp.id('402'), pg_temp.id('303'))),
  'true', 'F8b a dog with no number yet is given one as its offer is accepted');

-- F9: Nora's dog 404 (on her form) is offered class 304, she sends a $10 check, the secretary
-- hands it back, then withdraws the offer.
INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, joined_via)
VALUES (pg_temp.id('304'), NULL, pg_temp.id('404'), 1, 'mail_in');
SELECT public.promote_waitlist_entry(
  (SELECT w.id FROM public.waitlist_entries w WHERE w.dog_id = pg_temp.id('404') AND w.class_id = pg_temp.id('304')));
SELECT public.record_enrollment_payment(
  pg_temp.owner_form(pg_temp.id('102'), pg_temp.id('015')), 'payment', 10, 'check', NULL, '3001');
SELECT public.record_enrollment_payment(
  pg_temp.owner_form(pg_temp.id('102'), pg_temp.id('015')), 'refund', 10, 'check', NULL, '3001');
SET LOCAL ROLE service_role;
SELECT public.withdraw_waitlist_offer_internal(
  (SELECT w.id FROM public.waitlist_entries w WHERE w.dog_id = pg_temp.id('404') AND w.class_id = pg_temp.id('304')),
  pg_temp.id('014'));
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT w.status || '/' || e.entry_status || '/' || (e.entry_fee IS NULL)::text || '/'
          || (e.registration_id IS NULL)::text
     FROM public.waitlist_entries w JOIN public.entries e ON e.id = w.promoted_entry_id
    WHERE w.dog_id = pg_temp.id('404') AND w.class_id = pg_temp.id('304')),
  'withdrawn/not_accepted/true/true', 'F9 a refunded mail-in offer is withdrawn and frees its spot');

-- F10: Nora's dog 404 is offered class 302's sibling 303, the secretary makes it free, then withdraws.
INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, joined_via)
VALUES (pg_temp.id('303'), NULL, pg_temp.id('404'), 1, 'mail_in');
SELECT public.promote_waitlist_entry(
  (SELECT w.id FROM public.waitlist_entries w WHERE w.dog_id = pg_temp.id('404') AND w.class_id = pg_temp.id('303')));
UPDATE public.entries SET comped = true, payment_status = 'waived'
 WHERE id = pg_temp.offer_entry(pg_temp.id('404'), pg_temp.id('303'));
SET LOCAL ROLE service_role;
SELECT public.withdraw_waitlist_offer_internal(
  (SELECT w.id FROM public.waitlist_entries w WHERE w.dog_id = pg_temp.id('404') AND w.class_id = pg_temp.id('303')),
  pg_temp.id('014'));
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT w.status || '/' || e.entry_status || '/' || (e.registration_id IS NULL)::text
     FROM public.waitlist_entries w JOIN public.entries e ON e.id = w.promoted_entry_id
    WHERE w.dog_id = pg_temp.id('404') AND w.class_id = pg_temp.id('303')),
  'withdrawn/not_accepted/true', 'F10 a mail-in offer made free is withdrawn and frees its spot');

-- F11: a new owner (no other entries on this show) sends a $10 part check for an offer.
INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('016'), 'Olive', 'SoloF3406', NULL);
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('407'), 'MYK9-3406 Dog 7', 'Siete', 'Beagle', 'active', pg_temp.id('016'));
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.id('407'), 'AKC', 'SR34060007', true);
INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, joined_via)
VALUES (pg_temp.id('302'), NULL, pg_temp.id('407'), 3, 'mail_in');
SELECT public.promote_waitlist_entry(
  (SELECT w.id FROM public.waitlist_entries w WHERE w.dog_id = pg_temp.id('407') AND w.class_id = pg_temp.id('302')));
SELECT public.record_enrollment_payment(
  pg_temp.owner_form(pg_temp.id('102'), pg_temp.id('016')), 'payment', 10, 'check', NULL, '4001');
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_eq(
  (SELECT public.withdraw_waitlist_offer_internal(
     (SELECT w.id FROM public.waitlist_entries w WHERE w.dog_id = pg_temp.id('407') AND w.class_id = pg_temp.id('302')),
     pg_temp.id('014')) ->> 'result'),
  'paid', 'F11a withdraw refuses while the form holds a part check and this is its only entry');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT w.status || '/' || e.entry_status || '/' || (e.registration_id IS NOT NULL)::text
     FROM public.waitlist_entries w JOIN public.entries e ON e.id = w.promoted_entry_id
    WHERE w.dog_id = pg_temp.id('407') AND w.class_id = pg_temp.id('302')),
  'offered/pending-payment/true', 'F11b the offer and its form stand');

-- F12: two more forms, each with another entry beside the offer. Quinn's holds a paid $25 desk
-- entry plus a mail-in offer. Olive's (F11) holds her $10 part check for the offer plus a second,
-- paid $25 desk entry. With another entry on the form, the offer is withdrawn and the form keeps
-- its money (as when a class is taken off a paid form): no per-entry split of the form's money.
INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('017'), 'Quinn', 'PaidF3406', NULL);
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('408'), 'MYK9-3406 Dog 8', 'Ocho', 'Beagle', 'active', pg_temp.id('017')),
       (pg_temp.id('409'), 'MYK9-3406 Dog 9', 'Nueve', 'Beagle', 'active', pg_temp.id('017')),
       (pg_temp.id('410'), 'MYK9-3406 Dog 10', 'Diez', 'Beagle', 'active', pg_temp.id('016'));
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.id('408'), 'AKC', 'SR34060008', true),
       (pg_temp.id('409'), 'AKC', 'SR34060009', true),
       (pg_temp.id('410'), 'AKC', 'SR34060010', true);
INSERT INTO public.entries (dog_id, class_id, show_id, trial_id, entry_status, entry_fee, payment_status, payment_method)
VALUES (pg_temp.id('408'), pg_temp.id('303'), pg_temp.id('102'), pg_temp.id('202'), 'confirmed', 25, 'pending', 'check'),
       (pg_temp.id('410'), pg_temp.id('303'), pg_temp.id('102'), pg_temp.id('202'), 'confirmed', 25, 'pending', 'check');
SELECT public.record_enrollment_payment(
  pg_temp.owner_form(pg_temp.id('102'), pg_temp.id('017')), 'payment', 25, 'check', NULL, '5001');
SELECT public.record_enrollment_payment(
  pg_temp.owner_form(pg_temp.id('102'), pg_temp.id('016')), 'payment', 25, 'check', NULL, '4002');
INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, joined_via)
VALUES (pg_temp.id('302'), NULL, pg_temp.id('409'), 4, 'mail_in');
SELECT public.promote_waitlist_entry(
  (SELECT w.id FROM public.waitlist_entries w WHERE w.dog_id = pg_temp.id('409') AND w.class_id = pg_temp.id('302')));
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_eq(
  (SELECT public.withdraw_waitlist_offer_internal(
     (SELECT w.id FROM public.waitlist_entries w WHERE w.dog_id = pg_temp.id('407') AND w.class_id = pg_temp.id('302')),
     pg_temp.id('014')) ->> 'result'),
  'withdrawn', 'F12a with another entry on the form, an offer with a part check is withdrawn');
SELECT pg_temp.expect_eq(
  (SELECT public.withdraw_waitlist_offer_internal(
     (SELECT w.id FROM public.waitlist_entries w WHERE w.dog_id = pg_temp.id('409') AND w.class_id = pg_temp.id('302')),
     pg_temp.id('014')) ->> 'result'),
  'withdrawn', 'F12b an unpaid offer beside a paid entry is withdrawn');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT en.total_amount || '/' || en.payment_status FROM public.enrollments en
    WHERE en.id = pg_temp.owner_form(pg_temp.id('102'), pg_temp.id('017'))),
  '2500/paid', 'F12c the form keeps its paid entry and its money');
SELECT pg_temp.expect_eq(
  (SELECT en.total_amount || '/' || ((en.paid_amount - COALESCE(en.refund_amount, 0)) * 100)::integer
     FROM public.enrollments en
    WHERE en.id = pg_temp.owner_form(pg_temp.id('102'), pg_temp.id('016'))),
  '2500/3500', 'F12d Olive''s form owes only her other entry and still holds all $35 she sent');
SELECT pg_temp.expect_eq(
  (SELECT e.entry_status || '/' || (e.registration_id IS NULL)::text
     FROM public.waitlist_entries w JOIN public.entries e ON e.id = w.promoted_entry_id
    WHERE w.dog_id = pg_temp.id('407') AND w.class_id = pg_temp.id('302')),
  'not_accepted/true', 'F12e the withdrawn offer leaves Olive''s form');

ROLLBACK;
