-- MYK9-2953 (rework, part 2) behavioral contract: who may call the functions the first
-- role-matrix PR left uncovered, per role, with the refused calls proven to change nothing.
--
--   request_trial_packet_generation, request_trial_packet_print_reminders,
--   person_live_entry_class_ids, show_live_entry_person_ids, live_entry_person_class_pairs
--       -> internal only: no EXECUTE for anon or authenticated (catalog), and the call is
--          refused with "permission denied" for every client role.
--   create_show_managed_person / create_show_managed_dog
--       -> anon has no EXECUTE; an exhibitor and another club's secretary are refused;
--          the show's own secretary and a site admin create the row. Nothing persists for a refusal.
--   delete_show_managed_person
--       -> site admin only; a secretary of the show is refused; a person not managed through
--          the show is refused; a live person with a login is left untouched.
--   get_my_checkout_order
--       -> anon has no EXECUTE; the buyer reads the order; another exhibitor and a secretary
--          of the show get no row.
--   upsert_ringside_session
--       -> anon has no EXECUTE; missing, unknown and someone else's push subscription are refused;
--          a forged user_metadata claim or a stale passcode generation grants no show; a valid
--          passcode claim stores exactly one session row.
--
-- FINDING (MYK9-2977, reported not fixed here: tests only): public._account_ringside_show_id uses min(uuid),
-- which PostgreSQL 17 does not have, so upsert_ringside_session raises for an account whose route
-- does not name an at-show page it is entered in. These tests therefore call with an /at-show/<id> route.
--
-- validate_promo_code (named in the issue) no longer exists in the schema, so there is nothing to test.
-- Run with psql -X -v ON_ERROR_STOP=1 after migrations. All fixtures roll back.

BEGIN;

INSERT INTO public.clubs (id, name) VALUES
  ('00000000-0000-0000-0000-000000295361', 'MYK9-2953 Club X'),
  ('00000000-0000-0000-0000-000000295362', 'MYK9-2953 Club Y');
-- MYK9-3435: these staff act with no club named, which counts approved clubs only.
UPDATE public.clubs SET authorized_at = now()
 WHERE id IN ('00000000-0000-0000-0000-000000295361', '00000000-0000-0000-0000-000000295362');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000000295363', 'MYK9-2953 Show X', 'AKC', current_date, current_date + 1, '00000000-0000-0000-0000-000000295361', 'published');

INSERT INTO public.people (id, first_name, last_name, email) VALUES
  ('00000000-0000-0000-0000-000000295371', 'MYK9-2953', 'ExhibitorA', 'myk9-2953-ex-a@example.test'),
  ('00000000-0000-0000-0000-000000295372', 'MYK9-2953', 'ExhibitorB', 'myk9-2953-ex-b@example.test'),
  ('00000000-0000-0000-0000-000000295373', 'MYK9-2953', 'SecretaryX', 'myk9-2953-sec-x@example.test'),
  ('00000000-0000-0000-0000-000000295374', 'MYK9-2953', 'SecretaryY', 'myk9-2953-sec-y@example.test'),
  ('00000000-0000-0000-0000-000000295375', 'MYK9-2953', 'SiteAdmin', 'myk9-2953-admin2@example.test'),
  ('00000000-0000-0000-0000-000000295376', 'MYK9-2953', 'ManagedTarget', NULL),
  ('00000000-0000-0000-0000-000000295377', 'MYK9-2953', 'Unmanaged', NULL),
  -- Has a login but NO live entry and NO dog: only the login protects it from delete.
  ('00000000-0000-0000-0000-000000295378', 'MYK9-2953', 'LoginOnly', 'myk9-2953-login-only@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000000295381', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2953-ex-a@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000295382', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2953-ex-b@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000295383', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2953-sec-x@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000295384', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2953-sec-y@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000295385', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2953-admin2@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000295386', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2953-login-only@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

UPDATE public.people
SET auth_user_id = fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000000295371'::uuid, '00000000-0000-0000-0000-000000295381'::uuid),
  ('00000000-0000-0000-0000-000000295372'::uuid, '00000000-0000-0000-0000-000000295382'::uuid),
  ('00000000-0000-0000-0000-000000295373'::uuid, '00000000-0000-0000-0000-000000295383'::uuid),
  ('00000000-0000-0000-0000-000000295374'::uuid, '00000000-0000-0000-0000-000000295384'::uuid),
  ('00000000-0000-0000-0000-000000295375'::uuid, '00000000-0000-0000-0000-000000295385'::uuid),
  ('00000000-0000-0000-0000-000000295378'::uuid, '00000000-0000-0000-0000-000000295386'::uuid)
) AS fixture(person_id, auth_id)
WHERE public.people.id = fixture.person_id;

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT fixture.person_id, roles.id, fixture.club_id, true, fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000000295373'::uuid, '00000000-0000-0000-0000-000000295383'::uuid, '00000000-0000-0000-0000-000000295361'::uuid, 'secretary'::text),
  ('00000000-0000-0000-0000-000000295374'::uuid, '00000000-0000-0000-0000-000000295384'::uuid, '00000000-0000-0000-0000-000000295362'::uuid, 'secretary'::text),
  ('00000000-0000-0000-0000-000000295375'::uuid, '00000000-0000-0000-0000-000000295385'::uuid, NULL::uuid, 'site_admin'::text)
) AS fixture(person_id, auth_id, club_id, role_name)
JOIN public.roles ON roles.name = fixture.role_name;

INSERT INTO public.trials (id, show_id, name, date)
VALUES ('00000000-0000-0000-0000-000000295364', '00000000-0000-0000-0000-000000295363', 'MYK9-2953 Trial X', current_date);
INSERT INTO public.classes (id, trial_id, name, status)
VALUES ('00000000-0000-0000-0000-000000295365', '00000000-0000-0000-0000-000000295364', 'MYK9-2953 Class X', 'in_progress');
INSERT INTO public.dogs (id, call_name, breed, owner_id)
VALUES ('00000000-0000-0000-0000-000000295366', 'MYK9-2953 DogA', 'Beagle', '00000000-0000-0000-0000-000000295371');
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES ('00000000-0000-0000-0000-000000295366', 'AKC (American Kennel Club)', 'SR29530001', true);

-- A live entry for exhibitor A, and a SOFT-DELETED entry whose handler is the managed target,
-- which is what makes the target "managed through" the show yet safe to delete.
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, armband, is_in_ring, is_scored, deleted_at)
VALUES
  ('00000000-0000-0000-0000-000000295367', '00000000-0000-0000-0000-000000295366', '00000000-0000-0000-0000-000000295365',
   '00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295364', '00000000-0000-0000-0000-000000295371',
   'confirmed', '2953-1', false, false, NULL),
  ('00000000-0000-0000-0000-000000295368', '00000000-0000-0000-0000-000000295366', '00000000-0000-0000-0000-000000295365',
   '00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295364', '00000000-0000-0000-0000-000000295376',
   'confirmed', '2953-2', false, false, now()),
  -- The login-only person's entry is soft-deleted too, so it makes the person managed but protects nothing.
  ('00000000-0000-0000-0000-000000295369', '00000000-0000-0000-0000-000000295366', '00000000-0000-0000-0000-000000295365',
   '00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295364', '00000000-0000-0000-0000-000000295378',
   'confirmed', '2953-3', false, false, now());

-- Checkout order bought by exhibitor A.
INSERT INTO public.stripe_customers (id, person_id, stripe_customer_id)
VALUES ('00000000-0000-0000-0000-000000295391', '00000000-0000-0000-0000-000000295371', 'cus_myk9_2953_a');
INSERT INTO public.stripe_orders (id, customer_id, show_id, stripe_checkout_session_id, amount_cents)
VALUES ('00000000-0000-0000-0000-000000295392', '00000000-0000-0000-0000-000000295391', '00000000-0000-0000-0000-000000295363', 'cs_test_myk9_2953', 4200);

-- Push subscriptions: A's and B's own.
INSERT INTO public.push_subscriptions (id, user_id, endpoint)
VALUES
  ('00000000-0000-0000-0000-000000295393', '00000000-0000-0000-0000-000000295381', 'https://push.example.test/myk9-2953-a'),
  ('00000000-0000-0000-0000-000000295394', '00000000-0000-0000-0000-000000295382', 'https://push.example.test/myk9-2953-b');

-- A judge passcode for show X at a fixed generation.
INSERT INTO public.show_passcodes (id, show_id, role, passcode_hash, created_at)
VALUES ('00000000-0000-0000-0000-000000295395', '00000000-0000-0000-0000-000000295363', 'steward', 'myk9-2953-hash', '2020-01-02 03:04:05+00');

-- ---------------------------------------------------------------------------
-- Helpers (SECURITY INVOKER, so they run as whichever role is set).
-- ---------------------------------------------------------------------------
-- True only for SQLSTATE 42501 whose message starts with the given prefix.
CREATE FUNCTION pg_temp.refused(p_stmt text, p_prefix text)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE v_state text; v_msg text;
BEGIN
  BEGIN
    EXECUTE p_stmt;
    RETURN false;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    RETURN v_state IS NOT DISTINCT FROM '42501' AND v_msg LIKE p_prefix || '%';
  END;
END $$;

-- The same, for any SQLSTATE.
CREATE FUNCTION pg_temp.fails_with(p_stmt text, p_state text, p_prefix text)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE v_state text; v_msg text;
BEGIN
  BEGIN
    EXECUTE p_stmt;
    RETURN false;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    RETURN v_state IS NOT DISTINCT FROM p_state AND v_msg LIKE p_prefix || '%';
  END;
END $$;

-- The five internal-only functions: nobody on the client side may execute them.
CREATE FUNCTION pg_temp.assert_internal_only(p_role text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT * FROM (VALUES
      ('public.request_trial_packet_generation(text, text)', $q$SELECT public.request_trial_packet_generation('https://example.test', 'secret')$q$),
      ('public.request_trial_packet_print_reminders(text, text, text)', $q$SELECT public.request_trial_packet_print_reminders('morning-of', 'https://example.test', 'secret')$q$),
      ('public.person_live_entry_class_ids(uuid, uuid)', $q$SELECT public.person_live_entry_class_ids('00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295371')$q$),
      ('public.show_live_entry_person_ids(uuid)', $q$SELECT public.show_live_entry_person_ids('00000000-0000-0000-0000-000000295363')$q$),
      ('public.live_entry_person_class_pairs(uuid)', $q$SELECT * FROM public.live_entry_person_class_pairs('00000000-0000-0000-0000-000000295363')$q$)
    ) AS x(sig, stmt)
  LOOP
    -- Catalog first: the bodies also have their own refusals, so a missing REVOKE would hide.
    IF has_function_privilege(p_role, f.sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'FAIL % holds EXECUTE on %', p_role, f.sig;
    END IF;
    IF NOT pg_temp.refused(f.stmt, 'permission denied') THEN
      RAISE EXCEPTION 'FAIL % was not refused with permission denied on %', p_role, f.sig;
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- anon
-- ---------------------------------------------------------------------------
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claims', jsonb_build_object('role', 'anon')::text, true);
SELECT pg_temp.assert_internal_only('anon');

DO $$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT * FROM (VALUES
      ('public.create_show_managed_person(uuid, text, text, text, text)', $q$SELECT public.create_show_managed_person('00000000-0000-0000-0000-000000295363', 'A', 'B', NULL, NULL)$q$),
      ('public.create_show_managed_dog(uuid, uuid, text, text, text, text, text)', $q$SELECT public.create_show_managed_dog('00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295371', 'Rex', 'Beagle', NULL, NULL, NULL)$q$),
      ('public.delete_show_managed_person(uuid, uuid)', $q$SELECT public.delete_show_managed_person('00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295376')$q$),
      ('public.get_my_checkout_order(text)', $q$SELECT * FROM public.get_my_checkout_order('cs_test_myk9_2953')$q$),
      ('public.upsert_ringside_session(text, text, text[], text)', $q$SELECT * FROM public.upsert_ringside_session(NULL, 'https://push.example.test/myk9-2953-a', '{}', '/')$q$)
    ) AS x(sig, stmt)
  LOOP
    IF has_function_privilege('anon', f.sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'FAIL anon holds EXECUTE on %', f.sig;
    END IF;
    IF NOT pg_temp.refused(f.stmt, 'permission denied') THEN
      RAISE EXCEPTION 'FAIL anon was not refused with permission denied on %', f.sig;
    END IF;
  END LOOP;
END $$;
RESET ROLE;

-- ---------------------------------------------------------------------------
-- exhibitor A: the buyer. Refused everywhere they hold no authority; reads their own order.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000295381', true);
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-0000-0000-000000295381', 'role', 'authenticated')::text, true);
SELECT pg_temp.assert_internal_only('authenticated');

DO $$
BEGIN
  IF NOT pg_temp.refused($q$SELECT public.create_show_managed_person('00000000-0000-0000-0000-000000295363', 'Nope', 'Person', 'myk9-2953-new-a@example.test', NULL)$q$, 'Permission denied for show') THEN
    RAISE EXCEPTION 'FAIL exhibitor A could create a show-managed person';
  END IF;
  IF NOT pg_temp.refused($q$SELECT public.create_show_managed_dog('00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295371', 'Nope', 'Beagle', NULL, NULL, NULL)$q$, 'Permission denied for show') THEN
    RAISE EXCEPTION 'FAIL exhibitor A could create a show-managed dog';
  END IF;
  IF NOT pg_temp.refused($q$SELECT public.delete_show_managed_person('00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295376')$q$, 'Permission denied') THEN
    RAISE EXCEPTION 'FAIL exhibitor A could delete a show-managed person';
  END IF;

  -- The buyer reads their own order, and an unknown session answers no row.
  IF (SELECT count(*) FROM public.get_my_checkout_order('cs_test_myk9_2953')) IS DISTINCT FROM 1
     OR NOT EXISTS (SELECT 1 FROM public.get_my_checkout_order('cs_test_myk9_2953') o WHERE o.id = '00000000-0000-0000-0000-000000295392' AND o.amount_cents = 4200) THEN
    RAISE EXCEPTION 'FAIL the buyer cannot read their own checkout order';
  END IF;
  IF (SELECT count(*) FROM public.get_my_checkout_order('cs_test_unknown_2953')) IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'FAIL an unknown checkout session returned a row';
  END IF;

  -- Ringside session: no subscription, unknown subscription, someone else's subscription.
  IF NOT pg_temp.fails_with($q$SELECT * FROM public.upsert_ringside_session(NULL, NULL, '{}', '/')$q$, '22023', 'push subscription is required') THEN
    RAISE EXCEPTION 'FAIL a missing push subscription was accepted';
  END IF;
  IF NOT pg_temp.fails_with($q$SELECT * FROM public.upsert_ringside_session(NULL, 'https://push.example.test/unknown', '{}', '/')$q$, '22023', 'push subscription is required') THEN
    RAISE EXCEPTION 'FAIL an unknown push subscription was accepted';
  END IF;
  IF NOT pg_temp.refused($q$SELECT * FROM public.upsert_ringside_session(NULL, 'https://push.example.test/myk9-2953-b', '{}', '/')$q$, 'subscription does not belong to caller') THEN
    RAISE EXCEPTION 'FAIL exhibitor A used exhibitor B''s push subscription';
  END IF;
  -- No passcode claim: a signed-in account is granted only the show it is itself entered in
  -- (exhibitor A has one live entry in show X), and only as an exhibitor.
  IF (SELECT count(*) FROM public.upsert_ringside_session(NULL, 'https://push.example.test/myk9-2953-a', '{}', '/at-show/00000000-0000-0000-0000-000000295363')
       WHERE show_id = '00000000-0000-0000-0000-000000295363' AND role = 'exhibitor') IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'FAIL an entered account did not get its own show as an exhibitor';
  END IF;
END $$;

-- A claim placed in user_metadata (client-editable) is not a passcode claim.
SELECT set_config('request.jwt.claims', jsonb_build_object(
  'sub', '00000000-0000-0000-0000-000000295381', 'role', 'authenticated',
  'user_metadata', jsonb_build_object('kind', 'ringside_passcode', 'show_id', '00000000-0000-0000-0000-000000295363', 'ringside_role', 'steward')
)::text, true);
DO $$
BEGIN
  -- The forged steward claim is ignored: the account still gets only exhibitor access.
  IF (SELECT count(*) FROM public.upsert_ringside_session(NULL, 'https://push.example.test/myk9-2953-a', '{}', '/at-show/00000000-0000-0000-0000-000000295363')
       WHERE show_id = '00000000-0000-0000-0000-000000295363' AND role = 'exhibitor') IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'FAIL a forged user_metadata passcode claim raised the role';
  END IF;
END $$;

-- A passcode claim from a regenerated code (stale generation) is refused.
SELECT set_config('request.jwt.claims', jsonb_build_object(
  'sub', '00000000-0000-0000-0000-000000295381', 'role', 'authenticated',
  'app_metadata', jsonb_build_object('kind', 'ringside_passcode', 'show_id', '00000000-0000-0000-0000-000000295363',
                                     'ringside_role', 'steward', 'passcode_generation', '2019-01-01T00:00:00+00:00')
)::text, true);
DO $$
BEGIN
  IF NOT pg_temp.refused($q$SELECT * FROM public.upsert_ringside_session(NULL, 'https://push.example.test/myk9-2953-a', '{}', '/')$q$, 'Passcode has been regenerated') THEN
    RAISE EXCEPTION 'FAIL a stale passcode generation was accepted';
  END IF;
  -- A valid claim cannot be used with someone else's subscription.
END $$;

-- A valid current passcode claim, on A's own subscription, stores one session.
SELECT set_config('request.jwt.claims', jsonb_build_object(
  'sub', '00000000-0000-0000-0000-000000295381', 'role', 'authenticated',
  'app_metadata', jsonb_build_object('kind', 'ringside_passcode', 'show_id', '00000000-0000-0000-0000-000000295363',
                                     'ringside_role', 'steward', 'passcode_generation', '2020-01-02T03:04:05+00:00')
)::text, true);
DO $$
BEGIN
  IF NOT pg_temp.refused($q$SELECT * FROM public.upsert_ringside_session(NULL, 'https://push.example.test/myk9-2953-b', '{}', '/')$q$, 'subscription does not belong to caller') THEN
    RAISE EXCEPTION 'FAIL a valid passcode claim was usable with another user''s push subscription';
  END IF;
  IF (SELECT count(*) FROM public.upsert_ringside_session(NULL, 'https://push.example.test/myk9-2953-a', ARRAY['12'], '/')
       WHERE show_id = '00000000-0000-0000-0000-000000295363' AND role = 'steward') IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'FAIL a valid passcode claim did not register the ringside session';
  END IF;
END $$;
RESET ROLE;

-- ---------------------------------------------------------------------------
-- exhibitor B: unrelated exhibitor.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000295382', true);
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-0000-0000-000000295382', 'role', 'authenticated')::text, true);
SELECT pg_temp.assert_internal_only('authenticated');

DO $$
BEGIN
  IF (SELECT count(*) FROM public.get_my_checkout_order('cs_test_myk9_2953')) IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'FAIL exhibitor B can read exhibitor A''s checkout order';
  END IF;
  -- Not covered: an account entered in no active show. Its ringside lookup raises
  -- "function min(uuid) does not exist" (see the note at the top of this file).
  IF NOT pg_temp.refused($q$SELECT public.create_show_managed_person('00000000-0000-0000-0000-000000295363', 'Nope', 'Person', 'myk9-2953-new-b@example.test', NULL)$q$, 'Permission denied for show') THEN
    RAISE EXCEPTION 'FAIL exhibitor B could create a show-managed person';
  END IF;
  IF NOT pg_temp.refused($q$SELECT public.delete_show_managed_person('00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295376')$q$, 'Permission denied') THEN
    RAISE EXCEPTION 'FAIL exhibitor B could delete a show-managed person';
  END IF;
END $$;
RESET ROLE;

-- ---------------------------------------------------------------------------
-- secretary of ANOTHER club (Y): nothing in show X.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000295384', true);
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-0000-0000-000000295384', 'role', 'authenticated')::text, true);
SELECT pg_temp.assert_internal_only('authenticated');

DO $$
BEGIN
  IF NOT pg_temp.refused($q$SELECT public.create_show_managed_person('00000000-0000-0000-0000-000000295363', 'Nope', 'Person', 'myk9-2953-new-y@example.test', NULL)$q$, 'Permission denied for show') THEN
    RAISE EXCEPTION 'FAIL another club''s secretary could create a person in show X';
  END IF;
  IF NOT pg_temp.refused($q$SELECT public.create_show_managed_dog('00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295371', 'Nope', 'Beagle', NULL, NULL, NULL)$q$, 'Permission denied for show') THEN
    RAISE EXCEPTION 'FAIL another club''s secretary could create a dog in show X';
  END IF;
  IF NOT pg_temp.refused($q$SELECT public.delete_show_managed_person('00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295376')$q$, 'Permission denied') THEN
    RAISE EXCEPTION 'FAIL another club''s secretary could delete a person of show X';
  END IF;
  IF (SELECT count(*) FROM public.get_my_checkout_order('cs_test_myk9_2953')) IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'FAIL another club''s secretary can read a checkout order';
  END IF;
END $$;
RESET ROLE;

-- ---------------------------------------------------------------------------
-- secretary of show X: creates people and dogs, never deletes, sees no one's order.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000295383', true);
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-0000-0000-000000295383', 'role', 'authenticated')::text, true);
SELECT pg_temp.assert_internal_only('authenticated');

DO $$
DECLARE
  v_person uuid;
  v_dog uuid;
BEGIN
  v_person := public.create_show_managed_person('00000000-0000-0000-0000-000000295363', '  Sec  ', '  Made  ', ' myk9-2953-made@example.test ', '');
  IF v_person IS NULL THEN
    RAISE EXCEPTION 'FAIL the show secretary could not create a person';
  END IF;
  PERFORM set_config('myk9.made_person', v_person::text, true);

  IF NOT pg_temp.fails_with($q$SELECT public.create_show_managed_dog('00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295371', '  ', 'Beagle', NULL, NULL, NULL)$q$, '22023', 'a call name is required') THEN
    RAISE EXCEPTION 'FAIL a dog with no call name was created';
  END IF;
  v_dog := public.create_show_managed_dog('00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295371', 'Rex', ' Beagle ', NULL, NULL, NULL);
  IF v_dog IS NULL THEN
    RAISE EXCEPTION 'FAIL the show secretary could not create a dog';
  END IF;
  PERFORM set_config('myk9.made_dog', v_dog::text, true);

  -- Only a site admin deletes; the secretary is refused and the target survives.
  IF NOT pg_temp.refused($q$SELECT public.delete_show_managed_person('00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295376')$q$, 'Permission denied') THEN
    RAISE EXCEPTION 'FAIL a secretary could delete a show-managed person';
  END IF;
  IF (SELECT count(*) FROM public.get_my_checkout_order('cs_test_myk9_2953')) IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'FAIL the show secretary can read an exhibitor''s checkout order';
  END IF;
END $$;
RESET ROLE;

-- The rows the secretary made are exactly what was asked, trimmed.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.people WHERE id = current_setting('myk9.made_person')::uuid
                   AND first_name = 'Sec' AND last_name = 'Made' AND email = 'myk9-2953-made@example.test' AND phone IS NULL) THEN
    RAISE EXCEPTION 'FAIL the created person was not stored trimmed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.dogs WHERE id = current_setting('myk9.made_dog')::uuid
                   AND owner_id = '00000000-0000-0000-0000-000000295371' AND call_name = 'Rex' AND breed = 'Beagle') THEN
    RAISE EXCEPTION 'FAIL the created dog was not stored as asked';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- site admin: the only role that deletes, and only a person managed through the show.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000295385', true);
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-0000-0000-000000295385', 'role', 'authenticated')::text, true);
SELECT pg_temp.assert_internal_only('authenticated');

DO $$
BEGIN
  IF public.create_show_managed_person('00000000-0000-0000-0000-000000295363', 'Admin', 'Made', 'myk9-2953-admin-made@example.test', NULL) IS NULL THEN
    RAISE EXCEPTION 'FAIL the site admin could not create a show-managed person';
  END IF;

  -- A person with no entry or dog in the show is not managed through it.
  IF NOT pg_temp.refused($q$SELECT public.delete_show_managed_person('00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295377')$q$, 'Person') THEN
    RAISE EXCEPTION 'FAIL the site admin deleted a person not managed through the show';
  END IF;

  -- Site admin may create a dog for a person, and read a buyer's order.
  PERFORM public.create_show_managed_dog('00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295371', 'AdminRex2953', 'Beagle', NULL, NULL, NULL);
  IF (SELECT count(*) FROM public.get_my_checkout_order('cs_test_myk9_2953')) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'FAIL the site admin could not read the checkout order';
  END IF;

  -- A live person with a login (exhibitor A) is managed through the show but is never deleted.
  PERFORM public.delete_show_managed_person('00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295371');

  -- A person whose ONLY protection is the login (soft-deleted entry, no dogs) is never deleted either.
  PERFORM public.delete_show_managed_person('00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295378');

  -- The managed target with only a soft-deleted entry is deleted, stamped with the admin.
  PERFORM public.delete_show_managed_person('00000000-0000-0000-0000-000000295363', '00000000-0000-0000-0000-000000295376');
END $$;
RESET ROLE;

-- ---------------------------------------------------------------------------
-- Persisted state, read as the table owner.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  -- Refusals created nothing.
  IF EXISTS (SELECT 1 FROM public.people WHERE email IN ('myk9-2953-new-a@example.test', 'myk9-2953-new-b@example.test', 'myk9-2953-new-y@example.test')) THEN
    RAISE EXCEPTION 'FAIL a refused create_show_managed_person still inserted a person';
  END IF;
  IF (SELECT count(*) FROM public.dogs WHERE owner_id = '00000000-0000-0000-0000-000000295371' AND call_name IN ('Nope', '  ')) IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'FAIL a refused create_show_managed_dog still inserted a dog';
  END IF;
  -- Exactly the two permitted people and one dog were created.
  IF (SELECT count(*) FROM public.people WHERE email IN ('myk9-2953-made@example.test', 'myk9-2953-admin-made@example.test')) IS DISTINCT FROM 2
     OR (SELECT count(*) FROM public.dogs WHERE owner_id = '00000000-0000-0000-0000-000000295371' AND call_name = 'Rex') IS DISTINCT FROM 1
     OR (SELECT count(*) FROM public.dogs WHERE owner_id = '00000000-0000-0000-0000-000000295371' AND call_name = 'AdminRex2953' AND breed = 'Beagle') IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'FAIL the permitted creates did not persist exactly once';
  END IF;
  -- Delete: only the managed target went, stamped with the admin; everyone else is untouched.
  IF NOT EXISTS (SELECT 1 FROM public.people WHERE id = '00000000-0000-0000-0000-000000295376'
                   AND deleted_at IS NOT NULL AND deleted_by = '00000000-0000-0000-0000-000000295385') THEN
    RAISE EXCEPTION 'FAIL the managed target was not soft-deleted by the site admin';
  END IF;
  IF EXISTS (SELECT 1 FROM public.people WHERE id IN
       ('00000000-0000-0000-0000-000000295371', '00000000-0000-0000-0000-000000295377', '00000000-0000-0000-0000-000000295373', '00000000-0000-0000-0000-000000295378')
       AND deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'FAIL a delete touched a person it must not (login, unmanaged or secretary)';
  END IF;
  -- Ringside: exactly one session row, for A's subscription, from the valid claim only.
  IF (SELECT count(*) FROM public.ringside_sessions WHERE subscription_id IN
        ('00000000-0000-0000-0000-000000295393', '00000000-0000-0000-0000-000000295394')) IS DISTINCT FROM 1
     OR NOT EXISTS (SELECT 1 FROM public.ringside_sessions WHERE subscription_id = '00000000-0000-0000-0000-000000295393'
                      AND show_id = '00000000-0000-0000-0000-000000295363' AND role = 'steward'
                      AND favorited_armbands = ARRAY['12']) THEN
    RAISE EXCEPTION 'FAIL ringside sessions are not exactly the one valid claim''s row';
  END IF;
  -- The order is unchanged.
  IF (SELECT count(*) FROM public.stripe_orders WHERE id = '00000000-0000-0000-0000-000000295392' AND amount_cents = 4200) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'FAIL the checkout order changed';
  END IF;
END $$;

ROLLBACK;
