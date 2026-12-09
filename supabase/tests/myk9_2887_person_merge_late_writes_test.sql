-- MYK9-2887 (merge people, phase 5): late writes after a merge.
--
-- The same fixtures as the merge and undo tests: a site admin (A), Kim Kept (K), Kim Merged (M)
-- with a sign-in each, Carl Contact and Pat Plain (P), and a past show. Asserts:
--   1. Nobody but the database runs the nightly check.
--   2. After merging M into K, the merge's own changes bumped the replication version of the
--      moved dog and entry, so a device that was offline pulls them on its next sync.
--   3. A late write that still names M (a device's queued new dog, a new day-of entry, a new
--      enrollment, an edit that sets an entry's handler) lands on K. A second enrollment naming
--      M collides with K's, and person_live_id (signed-in callers only) says where M went.
--   4. After K is merged on into P, a late write naming M lands on P (merges of merges).
--   5. Undo still puts rows back on M (the mapping steps aside during an undo), and once undone
--      a write naming M stays on M.
--   6. The nightly check finds a row that slipped past (written with the mapping off), raises one
--      open operator alert, refreshes it rather than adding a second, and resolves it once fixed.
--
-- All fixtures roll back.

BEGIN;

SET LOCAL ROLE service_role;
UPDATE public.platform_settings SET person_merge_enabled = true WHERE id;
RESET ROLE;

INSERT INTO public.clubs (id, name) VALUES ('00000000-0000-0000-0000-000002887001', 'MYK9-2887 Club');

INSERT INTO public.people (id, first_name, last_name, email, phone)
VALUES
  ('00000000-0000-0000-0000-000002887010', 'Ada', 'Admin', 'myk9-2887-admin@example.test', NULL),
  ('00000000-0000-0000-0000-000002887011', 'Kim', 'Kept', 'myk9-2887-kept@example.test', NULL),
  ('00000000-0000-0000-0000-000002887012', 'Kim', 'Merged', 'myk9-2887-merged@example.test', '555-0101'),
  ('00000000-0000-0000-0000-000002887013', 'Carl', 'Contact', 'myk9-2887-contact@example.test', NULL),
  ('00000000-0000-0000-0000-000002887014', 'Pat', 'Plain', 'myk9-2887-plain@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous, last_sign_in_at
)
SELECT u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(),
       now(), now(), '{}', '{}', false, false, false, now()
FROM (VALUES
  ('00000000-0000-0000-0000-000002887100'::uuid, 'myk9-2887-admin@example.test'),
  ('00000000-0000-0000-0000-000002887101'::uuid, 'myk9-2887-kept@example.test'),
  ('00000000-0000-0000-0000-000002887102'::uuid, 'myk9-2887-merged@example.test'),
  ('00000000-0000-0000-0000-000002887104'::uuid, 'myk9-2887-plain@example.test')
) AS u(id, email);

DO $$
BEGIN
  IF (SELECT count(*) FROM public.people
      WHERE id::text LIKE '00000000-0000-0000-0000-00000288701%' AND auth_user_id IS NOT NULL) <> 4 THEN
    RAISE EXCEPTION 'FIXTURE handle_new_user did not adopt the seeded people by email';
  END IF;
END;
$$;

INSERT INTO auth.sessions (id, user_id, created_at, updated_at)
VALUES (gen_random_uuid(), '00000000-0000-0000-0000-000002887102', now(), now());

INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id, club_id)
SELECT p.id, r.id, x.active, p.auth_user_id, x.club_id
FROM (VALUES
  ('00000000-0000-0000-0000-000002887010'::uuid, 'site_admin', NULL::uuid, true),
  ('00000000-0000-0000-0000-000002887011'::uuid, 'exhibitor', NULL::uuid, true),
  ('00000000-0000-0000-0000-000002887011'::uuid, 'judge', '00000000-0000-0000-0000-000002887001'::uuid, false),
  ('00000000-0000-0000-0000-000002887012'::uuid, 'exhibitor', NULL::uuid, true),
  ('00000000-0000-0000-0000-000002887012'::uuid, 'judge', '00000000-0000-0000-0000-000002887001'::uuid, true),
  ('00000000-0000-0000-0000-000002887012'::uuid, 'secretary', '00000000-0000-0000-0000-000002887001'::uuid, true)
) AS x(person_id, role_name, club_id, active)
JOIN public.people p ON p.id = x.person_id
JOIN public.roles r ON r.name = x.role_name
WHERE NOT EXISTS (
  SELECT 1 FROM public.user_roles u
  WHERE u.user_id = p.id AND u.role_id = r.id AND u.club_id IS NOT DISTINCT FROM x.club_id
);

INSERT INTO public.club_members (club_id, person_id, membership_status)
VALUES
  ('00000000-0000-0000-0000-000002887001', '00000000-0000-0000-0000-000002887011', 'active'),
  ('00000000-0000-0000-0000-000002887001', '00000000-0000-0000-0000-000002887012', 'active');

INSERT INTO public.user_milestones (user_id, milestone_key, achieved_at, tip_dismissed)
VALUES
  ('00000000-0000-0000-0000-000002887101', 'first_entry', now() - interval '2 days', false),
  ('00000000-0000-0000-0000-000002887102', 'first_entry', now() - interval '40 days', true);

-- A show well in the past (no show-day block).
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000002887002', 'MYK9-2887 Show', 'AKC',
        current_date - 30, current_date - 29, '00000000-0000-0000-0000-000002887001', 'published');
INSERT INTO public.trials (id, show_id, name, date)
VALUES ('00000000-0000-0000-0000-000002887003', '00000000-0000-0000-0000-000002887002',
        'MYK9-2887 Trial', current_date - 30);
INSERT INTO public.classes (id, trial_id, name, status)
VALUES ('00000000-0000-0000-0000-000002887004', '00000000-0000-0000-0000-000002887003', 'Container Novice', 'upcoming');

INSERT INTO public.dogs (id, name, call_name, breed, owner_id)
VALUES
  ('00000000-0000-0000-0000-000002887020', 'Rex', 'Rex', 'Beagle', '00000000-0000-0000-0000-000002887011'),
  ('00000000-0000-0000-0000-000002887022', 'Bolt', 'Bolt', 'Collie', '00000000-0000-0000-0000-000002887012');

GRANT INSERT ON public.entries TO service_role;
SET LOCAL ROLE service_role;
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT d.id, 'AKC (American Kennel Club)', 'SR' || upper(substr(md5(d.id::text), 1, 8)), true
FROM public.dogs d WHERE d.id::text LIKE '00000000-0000-0000-0000-00000288702%';
INSERT INTO public.entries (
  id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, armband,
  is_in_ring, is_scored, entry_fee, payment_status, payment_method
)
VALUES
  ('00000000-0000-0000-0000-000002887030', '00000000-0000-0000-0000-000002887020',
   '00000000-0000-0000-0000-000002887004', '00000000-0000-0000-0000-000002887002',
   '00000000-0000-0000-0000-000002887003', '00000000-0000-0000-0000-000002887011',
   'confirmed', 101, false, false, 30, 'paid', 'cash'),
  ('00000000-0000-0000-0000-000002887031', '00000000-0000-0000-0000-000002887022',
   '00000000-0000-0000-0000-000002887004', '00000000-0000-0000-0000-000002887002',
   '00000000-0000-0000-0000-000002887003', '00000000-0000-0000-0000-000002887012',
   'confirmed', 102, false, false, 35, 'paid', 'cash');
RESET ROLE;

-- Exhibitor profiles for both sign-ins, a finished cart on the merged profile.
INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT p.id, p.auth_user_id
FROM public.people p
WHERE p.id IN ('00000000-0000-0000-0000-000002887011', '00000000-0000-0000-0000-000002887012')
  AND NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = p.auth_user_id);
UPDATE public.exhibitor_profiles SET onboarded_roles = ARRAY['judge']
WHERE auth_user_id = '00000000-0000-0000-0000-000002887102';
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status)
SELECT '00000000-0000-0000-0000-000002887040', ep.id, '00000000-0000-0000-0000-000002887002', 'submitted'
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = '00000000-0000-0000-0000-000002887102';

-- One message thread each for the same show.
INSERT INTO public.show_message_threads (id, show_id, participant_id)
VALUES
  ('00000000-0000-0000-0000-000002887050', '00000000-0000-0000-0000-000002887002', '00000000-0000-0000-0000-000002887101'),
  ('00000000-0000-0000-0000-000002887051', '00000000-0000-0000-0000-000002887002', '00000000-0000-0000-0000-000002887102');
INSERT INTO public.show_messages (thread_id, show_id, sender_id, body)
VALUES ('00000000-0000-0000-0000-000002887051', '00000000-0000-0000-0000-000002887002',
        '00000000-0000-0000-0000-000002887102', 'From the other account');



CREATE TEMP TABLE myk9_2887_vars (merge_id uuid, chain_id uuid, result jsonb);
GRANT ALL ON myk9_2887_vars TO service_role;

-- ============================================================================
-- 1. Who may run the check.
-- ============================================================================
DO $$
BEGIN
  IF has_function_privilege('anon', 'private.person_merge_late_write_check()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.person_merge_late_write_check()', 'EXECUTE')
     OR has_function_privilege('service_role', 'private.person_merge_late_write_check()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL a client role can run the nightly late-write check';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'person-merge-late-writes'
                 AND command ILIKE '%person_merge_late_write_check%') THEN
    RAISE EXCEPTION 'FAIL the nightly late-write check is not scheduled';
  END IF;
  RAISE NOTICE 'PASS only the database runs the nightly check, and it is scheduled';
END;
$$;

-- ============================================================================
-- 2. Merge M into K: moved rows get a new replication version.
-- ============================================================================
CREATE TEMP TABLE myk9_2887_versions AS
SELECT 'dog' AS k, version FROM public.dogs WHERE id = '00000000-0000-0000-0000-000002887022'
UNION ALL SELECT 'entry', version FROM public.entries WHERE id = '00000000-0000-0000-0000-000002887031';

SET LOCAL ROLE service_role;
INSERT INTO myk9_2887_vars (merge_id)
SELECT (public.person_merge_run('00000000-0000-0000-0000-000002887011', '00000000-0000-0000-0000-000002887012', '00000000-0000-0000-0000-000002887010', 'She asked in ticket 12') ->> 'merge_id')::uuid;
RESET ROLE;

DO $$
BEGIN
  IF (SELECT version FROM public.dogs WHERE id = '00000000-0000-0000-0000-000002887022')
     <= (SELECT version FROM myk9_2887_versions WHERE k = 'dog')
     OR (SELECT version FROM public.entries WHERE id = '00000000-0000-0000-0000-000002887031')
     <= (SELECT version FROM myk9_2887_versions WHERE k = 'entry') THEN
    RAISE EXCEPTION 'FAIL the merge did not bump the replication version of the moved dog and entry';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.people WHERE id = '00000000-0000-0000-0000-000002887012' AND deleted_at IS NOT NULL AND merged_into_id = '00000000-0000-0000-0000-000002887011') THEN
    RAISE EXCEPTION 'FAIL the merged record is not retired and pointing at the kept one';
  END IF;
  RAISE NOTICE 'PASS a merge gives devices new versions of every moved row';
END;
$$;

-- ============================================================================
-- 3. Late writes naming M land on K.
-- ============================================================================
SET LOCAL ROLE service_role;
INSERT INTO public.dogs (id, name, call_name, breed, owner_id)
VALUES ('00000000-0000-0000-0000-000002887025', 'Late', 'Late', 'Collie', '00000000-0000-0000-0000-000002887012');
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES ('00000000-0000-0000-0000-000002887025', 'AKC (American Kennel Club)', 'SRLATE2887', true);
INSERT INTO public.entries (
  id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, armband,
  is_in_ring, is_scored, entry_fee, payment_status, payment_method
)
VALUES ('00000000-0000-0000-0000-000002887035', '00000000-0000-0000-0000-000002887025',
        '00000000-0000-0000-0000-000002887004', '00000000-0000-0000-0000-000002887002',
        '00000000-0000-0000-0000-000002887003', '00000000-0000-0000-0000-000002887012', 'confirmed', 105, false, false, 30, 'paid', 'cash');
UPDATE public.entries SET handler_id = '00000000-0000-0000-0000-000002887012' WHERE id = '00000000-0000-0000-0000-000002887030';
INSERT INTO public.enrollments (id, show_id, handler_id)
VALUES ('00000000-0000-0000-0000-000002887060', '00000000-0000-0000-0000-000002887002', '00000000-0000-0000-0000-000002887012');
RESET ROLE;

DO $$
BEGIN
  IF (SELECT owner_id FROM public.dogs WHERE id = '00000000-0000-0000-0000-000002887025') IS DISTINCT FROM '00000000-0000-0000-0000-000002887011' THEN
    RAISE EXCEPTION 'FAIL a late new dog naming the merged owner did not land on the kept record';
  END IF;
  IF (SELECT handler_id FROM public.entries WHERE id = '00000000-0000-0000-0000-000002887035') IS DISTINCT FROM '00000000-0000-0000-0000-000002887011' THEN
    RAISE EXCEPTION 'FAIL a late new entry naming the merged handler did not land on the kept record';
  END IF;
  IF (SELECT handler_id FROM public.entries WHERE id = '00000000-0000-0000-0000-000002887030') IS DISTINCT FROM '00000000-0000-0000-0000-000002887011' THEN
    RAISE EXCEPTION 'FAIL a late edit setting the merged handler did not land on the kept record';
  END IF;
  IF (SELECT handler_id FROM public.enrollments WHERE id = '00000000-0000-0000-0000-000002887060') IS DISTINCT FROM '00000000-0000-0000-0000-000002887011' THEN
    RAISE EXCEPTION 'FAIL a late enrollment naming the merged handler did not land on the kept record';
  END IF;
  RAISE NOTICE 'PASS late writes naming the merged record land on the kept record';
END;
$$;

-- The kept record now has an enrollment for the show. A second late enrollment naming M maps
-- onto K and collides; the client then asks where M went (person_live_id) to find K's row.
DO $$
BEGIN
  BEGIN
    INSERT INTO public.enrollments (show_id, handler_id)
    VALUES ('00000000-0000-0000-0000-000002887002', '00000000-0000-0000-0000-000002887012');
    RAISE EXCEPTION 'FAIL a second enrollment for the kept record did not collide';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;
  IF has_function_privilege('anon', 'public.person_live_id(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.person_live_id(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL person_live_id must be for signed-in callers only';
  END IF;
  RAISE NOTICE 'PASS a second late enrollment naming the merged record collides with the kept one';
END;
$$;

-- person_live_id answers only to a caller who may already read the kept record.
CREATE FUNCTION pg_temp.myk9_2887_live_id_as(p_auth uuid, p_person uuid)
RETURNS uuid
LANGUAGE plpgsql
AS $$
DECLARE
  v uuid;
BEGIN
  PERFORM set_config('request.jwt.claims',
                     jsonb_build_object('sub', p_auth, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  v := public.person_live_id(p_person);
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v;
END;
$$;

DO $$
BEGIN
  -- Kim Kept's own sign-in (also a secretary since the merge) gets the mapping.
  IF pg_temp.myk9_2887_live_id_as('00000000-0000-0000-0000-000002887101', '00000000-0000-0000-0000-000002887012') IS DISTINCT FROM '00000000-0000-0000-0000-000002887011' THEN
    RAISE EXCEPTION 'FAIL the kept record''s own sign-in does not get the mapping';
  END IF;
  -- Pat Plain, an unrelated exhibitor, learns nothing: the id comes back unchanged.
  IF pg_temp.myk9_2887_live_id_as('00000000-0000-0000-0000-000002887104', '00000000-0000-0000-0000-000002887012') IS DISTINCT FROM '00000000-0000-0000-0000-000002887012' THEN
    RAISE EXCEPTION 'FAIL an unrelated signed-in user learned where the merged record went';
  END IF;
  IF pg_temp.myk9_2887_live_id_as('00000000-0000-0000-0000-000002887104', '00000000-0000-0000-0000-000002887011') IS DISTINCT FROM '00000000-0000-0000-0000-000002887011' THEN
    RAISE EXCEPTION 'FAIL a live id must come back unchanged';
  END IF;
  RAISE NOTICE 'PASS person_live_id maps an old id only for a caller who may read the kept record';
END;
$$;

-- ============================================================================
-- 6 (first, while M is merged). The nightly check.
-- ============================================================================
DO $$
DECLARE
  r jsonb := private.person_merge_late_write_check();
BEGIN
  IF (r ->> 'total')::int <> 0 THEN
    RAISE EXCEPTION 'FAIL the check found stale rows after a clean merge: %', r;
  END IF;
END;
$$;

-- A row that slipped past: written with the mapping stepped aside.
SELECT set_config('myk9.person_merge_undo', 'on', true);
UPDATE public.dogs SET owner_id = '00000000-0000-0000-0000-000002887012' WHERE id = '00000000-0000-0000-0000-000002887025';
SELECT set_config('myk9.person_merge_undo', '', true);

DO $$
DECLARE
  r jsonb := private.person_merge_late_write_check();
  r2 jsonb := private.person_merge_late_write_check();
BEGIN
  IF (r ->> 'total')::int <> 1
     OR NOT (r -> 'columns') @> '[{"table": "dogs", "column": "owner_id", "rows": 1}]'::jsonb THEN
    RAISE EXCEPTION 'FAIL the check did not find the one stale dog: %', r;
  END IF;
  IF (SELECT count(*) FROM public.operator_alerts
      WHERE source = 'person-merge-late-writes' AND resolved_at IS NULL) <> 1 THEN
    RAISE EXCEPTION 'FAIL the check did not keep exactly one open alert';
  END IF;
  IF (SELECT severity FROM public.operator_alerts
      WHERE source = 'person-merge-late-writes' AND resolved_at IS NULL) <> 'warn' THEN
    RAISE EXCEPTION 'FAIL the late-write alert is not a warning';
  END IF;
  RAISE NOTICE 'PASS the nightly check raises one alert for a row that still names a merged record';
END;
$$;

UPDATE public.dogs SET owner_id = '00000000-0000-0000-0000-000002887011' WHERE id = '00000000-0000-0000-0000-000002887025';
DO $$
BEGIN
  PERFORM private.person_merge_late_write_check();
  IF EXISTS (SELECT 1 FROM public.operator_alerts
             WHERE source = 'person-merge-late-writes' AND resolved_at IS NULL) THEN
    RAISE EXCEPTION 'FAIL the alert stayed open after the row was fixed';
  END IF;
  RAISE NOTICE 'PASS the alert resolves once nothing names a merged record';
END;
$$;

-- ============================================================================
-- 4. Merges of merges: K merged on into P.
-- ============================================================================
SAVEPOINT chain;
SET LOCAL ROLE service_role;
SELECT public.person_merge_run('00000000-0000-0000-0000-000002887014', '00000000-0000-0000-0000-000002887011', '00000000-0000-0000-0000-000002887010', 'Pat is Kim too');
INSERT INTO public.dogs (id, name, call_name, breed, owner_id)
VALUES ('00000000-0000-0000-0000-000002887026', 'Later', 'Later', 'Collie', '00000000-0000-0000-0000-000002887012');
RESET ROLE;
DO $$
BEGIN
  IF (SELECT merged_into_id FROM public.people WHERE id = '00000000-0000-0000-0000-000002887011') IS DISTINCT FROM '00000000-0000-0000-0000-000002887014' THEN
    RAISE EXCEPTION 'FIXTURE the second merge did not retire K into P';
  END IF;
  IF (SELECT owner_id FROM public.dogs WHERE id = '00000000-0000-0000-0000-000002887026') IS DISTINCT FROM '00000000-0000-0000-0000-000002887014' THEN
    RAISE EXCEPTION 'FAIL a late write naming M did not follow M -> K -> P';
  END IF;
  RAISE NOTICE 'PASS a late write follows a merge of a merge to the live record';
END;
$$;
ROLLBACK TO SAVEPOINT chain;

-- ============================================================================
-- 5. Undo still puts rows back on M, and then M stays M.
-- ============================================================================
SET LOCAL ROLE service_role;
UPDATE myk9_2887_vars SET result = public.person_merge_undo(merge_id, '00000000-0000-0000-0000-000002887010', 'Two people after all');
RESET ROLE;

DO $$
BEGIN
  IF (SELECT owner_id FROM public.dogs WHERE id = '00000000-0000-0000-0000-000002887022') IS DISTINCT FROM '00000000-0000-0000-0000-000002887012' THEN
    RAISE EXCEPTION 'FAIL undo did not put the merged dog back on the merged record: %',
      (SELECT result FROM myk9_2887_vars);
  END IF;
  IF (SELECT handler_id FROM public.entries WHERE id = '00000000-0000-0000-0000-000002887031') IS DISTINCT FROM '00000000-0000-0000-0000-000002887012' THEN
    RAISE EXCEPTION 'FAIL undo did not put the merged entry back on the merged record';
  END IF;
  IF coalesce(current_setting('myk9.person_merge_undo', true), '') = 'on' THEN
    RAISE EXCEPTION 'FAIL the undo left the mapping switched off for the rest of the transaction';
  END IF;
  RAISE NOTICE 'PASS undo puts rows back on the merged record despite the mapping';
END;
$$;

SET LOCAL ROLE service_role;
INSERT INTO public.dogs (id, name, call_name, breed, owner_id)
VALUES ('00000000-0000-0000-0000-000002887027', 'Mine', 'Mine', 'Collie', '00000000-0000-0000-0000-000002887012');
RESET ROLE;
DO $$
BEGIN
  IF (SELECT owner_id FROM public.dogs WHERE id = '00000000-0000-0000-0000-000002887027') IS DISTINCT FROM '00000000-0000-0000-0000-000002887012' THEN
    RAISE EXCEPTION 'FAIL a write naming a record whose merge was undone was moved';
  END IF;
  RAISE NOTICE 'PASS once a merge is undone, writes naming that record stay on it';
END;
$$;

ROLLBACK;
