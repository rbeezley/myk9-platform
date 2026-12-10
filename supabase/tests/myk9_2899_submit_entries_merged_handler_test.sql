-- MYK9-2899 (migration 20261209204300): submit_show_entries reads a merged handler id as the kept
-- record before its ownership and capacity checks.
--
-- One published show and trial; Kim Kept (K, has a sign-in, owns the dogs) and Kim Merged (M, a
-- merged record: soft-deleted, merged_into_id = K). A cart or device still names M as the handler.
--   M1 an exhibitor (K) submits a line naming M: it is accepted (before the fix: refused at the
--      ownership check, "caller cannot assign handler") and the entry's handler is K
--   M2 an exhibitor's line naming M for a full class waitlists, and the wait-list row names K
--   M3 a site admin submitting a line naming M for a full class (no ownership check for staff):
--      the wait-list row names K, not M
--   M4 an id that was never merged is unchanged (a line naming K)
--   M5 a wait-list row written straight to the table with M's id and no signed-in caller (the
--      service role) lands on K, so no wait-list row keeps a merged id
--   M6 privacy (Codex rounds 1 and 3): an exhibitor who may not read K is refused on a wait-list
--      write naming M, and on a submission naming M, by messages that never name K (a wait-list
--      row never keeps M or shows K to them)
--   M7 MYK9-2903: promoting a wait-list row that still names M (a row left by an undo, or written
--      before the wait-list trigger) offers an entry under K
--   M8 MYK9-2903 (Richard 2026-12-10, "Drop it, fix checkout message"): rows written for the
--      exhibitor by staff (M3), the service role (M5) and a promote (M7) all read as K to the
--      exhibitor, as the merge itself does for rows it moves. Hiding K from the exhibitor is not
--      a goal: the merge moves the exhibitor's own entries and wait-list rows to K.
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
  SELECT ('00000000-0000-0000-0000-000002899' || p_suffix)::uuid
$f$;

-- ---------------------------------------------------------------------------
-- Fixtures: K (011, sign-in 012), M (013, merged into K), Ada the site admin (014, sign-in 015)
-- ---------------------------------------------------------------------------
INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-2899 Test Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Kim', 'Kept2899', 'myk9-2899-kept@example.test'),
       (pg_temp.id('016'), 'Other', 'Exhibitor2899', 'myk9-2899-other@example.test'),
       (pg_temp.id('014'), 'Ada', 'Admin2899', 'myk9-2899-admin@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (pg_temp.id('012'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'myk9-2899-kept@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
       (pg_temp.id('015'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'myk9-2899-admin@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
       (pg_temp.id('017'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'myk9-2899-other@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

DO $$
BEGIN
  IF (SELECT count(*) FROM public.people
       WHERE id IN (pg_temp.id('011'), pg_temp.id('014'), pg_temp.id('016')) AND auth_user_id IS NOT NULL) <> 3 THEN
    RAISE EXCEPTION 'FIXTURE handle_new_user did not adopt the seeded people by email';
  END IF;
END;
$$;

-- M is a merged record: soft-deleted and pointing at K (the postgres role may write merged_into_id).
INSERT INTO public.people (id, first_name, last_name, email, deleted_at, merged_into_id)
VALUES (pg_temp.id('013'), 'Kim', 'Merged2899', 'myk9-2899-merged@example.test', now(), pg_temp.id('011'));

INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id)
SELECT p.id, r.id, true, p.auth_user_id
FROM public.people p JOIN public.roles r ON r.name = 'site_admin'
WHERE p.id = pg_temp.id('014')
  AND NOT EXISTS (SELECT 1 FROM public.user_roles u WHERE u.user_id = p.id AND u.role_id = r.id);

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id('011'), pg_temp.id('012')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id('012'));

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity)
SELECT pg_temp.id('101'), 'MYK9-2899 Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today - 10)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, true, 125
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'MYK9-2899 Trial',
        (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC');

-- 301 has room; 302 and 303 are full (limit one, filled by another exhibitor's dog 409);
-- 304 is full too, for the direct wait-list write.
INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES
  (pg_temp.id('301'), pg_temp.id('201'), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 5, true),
  (pg_temp.id('302'), pg_temp.id('201'), 'Container Novice A', 'Container', 'Novice', 'upcoming', 'manual', 30, 1, true),
  (pg_temp.id('303'), pg_temp.id('201'), 'Exterior Novice A', 'Exterior', 'Novice', 'upcoming', 'manual', 30, 1, true),
  (pg_temp.id('304'), pg_temp.id('201'), 'Buried Novice A', 'Buried', 'Novice', 'upcoming', 'manual', 30, 1, true);


INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('401'), 'MYK9-2899 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('402'), 'MYK9-2899 Dog 2', 'Dos', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('403'), 'MYK9-2899 Dog 3', 'Tres', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('404'), 'MYK9-2899 Dog 4', 'Cuatro', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('409'), 'MYK9-2899 Dog 9', 'Nueve', 'Beagle', 'active', pg_temp.id('016'));
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.id('401'), 'UKC', 'UKC28990001', true),
       (pg_temp.id('402'), 'UKC', 'UKC28990002', true),
       (pg_temp.id('403'), 'UKC', 'UKC28990003', true),
       (pg_temp.id('404'), 'UKC', 'UKC28990004', true),
       (pg_temp.id('409'), 'UKC', 'UKC28990009', true);

INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, handler_id, entry_status,
                            payment_status, entry_fee)
SELECT pg_temp.id('5' || right(c, 2)), pg_temp.id('101'), pg_temp.id('201'), pg_temp.id(c),
       pg_temp.id('409'), pg_temp.id('016'), 'confirmed', 'pending', 30
FROM unnest(ARRAY['302', '303', '304']) AS c;

INSERT INTO public.enrollments (id, show_id, handler_id)
VALUES (pg_temp.id('801'), pg_temp.id('101'), pg_temp.id('011')),
       (pg_temp.id('802'), pg_temp.id('101'), pg_temp.id('016'));

-- ---------------------------------------------------------------------------
-- M1, M2, M4: the exhibitor (K's sign-in) submits lines that name M, then K
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', pg_temp.id('012')::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.id('012'), 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_result jsonb;
BEGIN
  v_result := public.submit_show_entries(
    pg_temp.id('101'), pg_temp.id('801'),
    jsonb_build_array(
      jsonb_build_object('dog_id', pg_temp.id('401'), 'class_id', pg_temp.id('301'),
                         'handler_id', pg_temp.id('013')),
      jsonb_build_object('dog_id', pg_temp.id('402'), 'class_id', pg_temp.id('302'),
                         'handler_id', pg_temp.id('013'))),
    pg_temp.id('901'), 'check');
  PERFORM pg_temp.expect_eq(
    (SELECT string_agg(o->>'class_id' || '=' || (o->>'outcome'), ', ' ORDER BY o->>'class_id')
       FROM jsonb_array_elements(v_result->'outcomes') o),
    pg_temp.id('301')::text || '=created, ' || pg_temp.id('302')::text || '=waitlisted',
    'M1/M2 a cart holding the merged id is accepted: the open class is entered, the full one waitlists');
END;
$$;

SELECT pg_temp.expect_eq(
  (SELECT e.handler_id::text FROM public.entries e
    WHERE e.dog_id = pg_temp.id('401') AND e.class_id = pg_temp.id('301')),
  pg_temp.id('011')::text, 'M1 the entry is under the kept record');
SELECT pg_temp.expect_eq(
  (SELECT w.handler_id::text FROM public.waitlist_entries w
    WHERE w.dog_id = pg_temp.id('402') AND w.class_id = pg_temp.id('302')),
  pg_temp.id('011')::text, 'M2 the wait-list row is under the kept record');

SELECT public.submit_show_entries(
  pg_temp.id('101'), pg_temp.id('801'),
  jsonb_build_array(jsonb_build_object('dog_id', pg_temp.id('403'), 'class_id', pg_temp.id('301'),
                                       'handler_id', pg_temp.id('011'))),
  pg_temp.id('902'), 'check');
SELECT pg_temp.expect_eq(
  (SELECT e.handler_id::text FROM public.entries e
    WHERE e.dog_id = pg_temp.id('403') AND e.class_id = pg_temp.id('301')),
  pg_temp.id('011')::text, 'M4 an id that was never merged is unchanged');

-- ---------------------------------------------------------------------------
-- M3: a site admin submits a stale handler for a full class
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', pg_temp.id('015')::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.id('015'), 'role', 'authenticated')::text, true);

SELECT public.submit_show_entries(
  pg_temp.id('101'), pg_temp.id('801'),
  jsonb_build_array(jsonb_build_object('dog_id', pg_temp.id('404'), 'class_id', pg_temp.id('303'),
                                       'handler_id', pg_temp.id('013'))),
  pg_temp.id('903'), 'check');
SELECT pg_temp.expect_eq(
  (SELECT w.handler_id::text FROM public.waitlist_entries w
    WHERE w.dog_id = pg_temp.id('404') AND w.class_id = pg_temp.id('303')),
  pg_temp.id('011')::text, 'M3 staff submitting a stale handler for a full class waitlists the kept record');

SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------------------
-- M5: a wait-list row written with M's id by any other path lands on K
-- ---------------------------------------------------------------------------
INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, handler_id, position, status)
SELECT pg_temp.id('304'), ep.id, pg_temp.id('401'), pg_temp.id('013'), 1, 'waiting'
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012');
SELECT pg_temp.expect_eq(
  (SELECT w.handler_id::text FROM public.waitlist_entries w
    WHERE w.dog_id = pg_temp.id('401') AND w.class_id = pg_temp.id('304')),
  pg_temp.id('011')::text, 'M5 a wait-list row written with the merged id lands on the kept record');
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.waitlist_entries w WHERE w.handler_id = pg_temp.id('013')),
  '0', 'M5 no wait-list row names the merged record');

-- ---------------------------------------------------------------------------
-- M6: the other exhibitor (016, sign-in 017) cannot read K
-- ---------------------------------------------------------------------------
INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id('016'), pg_temp.id('017')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id('017'));

SELECT set_config('request.jwt.claim.sub', pg_temp.id('017')::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.id('017'), 'role', 'authenticated')::text, true);

DO $$
BEGIN
  INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, handler_id, position, status)
  SELECT pg_temp.id('303'), ep.id, pg_temp.id('409'), pg_temp.id('013'), 2, 'waiting'
  FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('017');
  RAISE EXCEPTION 'FAIL M6 the wait-list write should have been refused';
EXCEPTION WHEN OTHERS THEN
  IF SQLSTATE <> '22023' OR SQLERRM LIKE '%' || pg_temp.id('011')::text || '%'
     OR SQLERRM LIKE '%' || pg_temp.id('013')::text || '%' THEN
    RAISE EXCEPTION 'FAIL M6 got % (%)', SQLSTATE, SQLERRM;
  END IF;
  RAISE NOTICE 'PASS M6 a caller who cannot read the kept record is refused, naming neither record';
END;
$$;
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.waitlist_entries w WHERE w.handler_id = pg_temp.id('013')),
  '0', 'M6 the refused write left no wait-list row naming the merged record');

DO $$
BEGIN
  PERFORM public.submit_show_entries(
    pg_temp.id('101'), pg_temp.id('802'),
    jsonb_build_array(jsonb_build_object('dog_id', pg_temp.id('409'), 'class_id', pg_temp.id('301'),
                                         'handler_id', pg_temp.id('013'))),
    pg_temp.id('904'), 'check');
  RAISE EXCEPTION 'FAIL M6 the submission should have been refused';
EXCEPTION WHEN OTHERS THEN
  IF SQLSTATE <> '42501' OR SQLERRM LIKE '%' || pg_temp.id('011')::text || '%'
     OR SQLERRM NOT LIKE '%' || pg_temp.id('013')::text || '%' THEN
    RAISE EXCEPTION 'FAIL M6 got % (%)', SQLSTATE, SQLERRM;
  END IF;
  RAISE NOTICE 'PASS M6 the ownership error names the id sent, not the kept record';
END;
$$;

SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------------------
-- M7: a wait-list row that still names M is promoted (the service role's path)
-- ---------------------------------------------------------------------------
-- The mapping trigger would put K on the row, so write it as an undo does (mapping off).
SELECT set_config('myk9.person_merge_undo', 'on', true);
INSERT INTO public.waitlist_entries (id, class_id, exhibitor_id, dog_id, handler_id, position, status)
SELECT pg_temp.id('701'), pg_temp.id('301'), ep.id, pg_temp.id('404'), pg_temp.id('013'), 1, 'waiting'
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012');
SELECT set_config('myk9.person_merge_undo', '', true);
SELECT pg_temp.expect_eq(
  (SELECT w.handler_id::text FROM public.waitlist_entries w WHERE w.id = pg_temp.id('701')),
  pg_temp.id('013')::text, 'M7 fixture: the wait-list row still names the merged record');

SELECT public.promote_waitlist_entry_internal(pg_temp.id('701'), NULL);
SELECT pg_temp.expect_eq(
  (SELECT e.handler_id::text FROM public.entries e
    JOIN public.waitlist_entries w ON w.promoted_entry_id = e.id
    WHERE w.id = pg_temp.id('701')),
  pg_temp.id('011')::text, 'M7 the promoted entry is under the kept record');

-- ---------------------------------------------------------------------------
-- M8: the exhibitor (K's sign-in) reads the staff, service-role and promote rows as K
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', pg_temp.id('012')::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.id('012'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

SELECT pg_temp.expect_eq(
  (SELECT w.handler_id::text FROM public.waitlist_entries w
    WHERE w.dog_id = pg_temp.id('404') AND w.class_id = pg_temp.id('303')),
  pg_temp.id('011')::text, 'M8 the exhibitor reads the staff-written wait-list row as the kept record');
SELECT pg_temp.expect_eq(
  (SELECT w.handler_id::text FROM public.waitlist_entries w
    WHERE w.dog_id = pg_temp.id('401') AND w.class_id = pg_temp.id('304')),
  pg_temp.id('011')::text, 'M8 the exhibitor reads the service-role wait-list row as the kept record');
SELECT pg_temp.expect_eq(
  (SELECT e.handler_id::text FROM public.entries e
    WHERE e.dog_id = pg_temp.id('404') AND e.class_id = pg_temp.id('301')),
  pg_temp.id('011')::text, 'M8 the exhibitor reads the promoted entry as the kept record');

RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claims', '', true);

ROLLBACK;
