-- MYK9-2886 (merge people, phase 4): person_merge_undo.
--
-- The same fixtures as the merge test (MYK9-2885): a site admin (A), Kim Kept (K) and Kim
-- Merged (M) with a sign-in each, Carl Contact (C, contact-only) and a past show. Asserts:
--   1. Only the service role may call it.
--   2. Two sign-ins: merge M into K, edit one moved dog, then undo. Every row nobody touched is
--      back exactly as before the merge (updated_at aside); the edited dog stays with K and is
--      listed as left in place; the merged record is restored; the other sign-in's ban is
--      lifted; a deleted duplicate (club membership) and a switched-off role come back; audit
--      lines are written; a second undo is refused.
--   3. Refusals: a missing reason, a non-admin actor, money in flight (re-checked inside the
--      transaction), and a kept record since merged into a third record. A merged record
--      cannot be restored around the undo (restore_person, the banner's Restore).
--   4. Contact-only: merge M into C and undo; C has no sign-in and its own email again, M has
--      its sign-in, email and profile back.
--
-- All fixtures roll back.

BEGIN;

SET LOCAL ROLE service_role;
UPDATE public.platform_settings SET person_merge_enabled = true WHERE id;
RESET ROLE;

INSERT INTO public.clubs (id, name) VALUES ('00000000-0000-0000-0000-000002886001', 'MYK9-2886 Club');

INSERT INTO public.people (id, first_name, last_name, email, phone)
VALUES
  ('00000000-0000-0000-0000-000002886010', 'Ada', 'Admin', 'myk9-2886-admin@example.test', NULL),
  ('00000000-0000-0000-0000-000002886011', 'Kim', 'Kept', 'myk9-2886-kept@example.test', NULL),
  ('00000000-0000-0000-0000-000002886012', 'Kim', 'Merged', 'myk9-2886-merged@example.test', '555-0101'),
  ('00000000-0000-0000-0000-000002886013', 'Carl', 'Contact', 'myk9-2886-contact@example.test', NULL),
  ('00000000-0000-0000-0000-000002886014', 'Pat', 'Plain', 'myk9-2886-plain@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous, last_sign_in_at
)
SELECT u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(),
       now(), now(), '{}', '{}', false, false, false, now()
FROM (VALUES
  ('00000000-0000-0000-0000-000002886100'::uuid, 'myk9-2886-admin@example.test'),
  ('00000000-0000-0000-0000-000002886101'::uuid, 'myk9-2886-kept@example.test'),
  ('00000000-0000-0000-0000-000002886102'::uuid, 'myk9-2886-merged@example.test'),
  ('00000000-0000-0000-0000-000002886104'::uuid, 'myk9-2886-plain@example.test')
) AS u(id, email);

DO $$
BEGIN
  IF (SELECT count(*) FROM public.people
      WHERE id::text LIKE '00000000-0000-0000-0000-00000288601%' AND auth_user_id IS NOT NULL) <> 4 THEN
    RAISE EXCEPTION 'FIXTURE handle_new_user did not adopt the seeded people by email';
  END IF;
END;
$$;

INSERT INTO auth.sessions (id, user_id, created_at, updated_at)
VALUES (gen_random_uuid(), '00000000-0000-0000-0000-000002886102', now(), now());

INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id, club_id)
SELECT p.id, r.id, x.active, p.auth_user_id, x.club_id
FROM (VALUES
  ('00000000-0000-0000-0000-000002886010'::uuid, 'site_admin', NULL::uuid, true),
  ('00000000-0000-0000-0000-000002886011'::uuid, 'exhibitor', NULL::uuid, true),
  ('00000000-0000-0000-0000-000002886011'::uuid, 'judge', '00000000-0000-0000-0000-000002886001'::uuid, false),
  ('00000000-0000-0000-0000-000002886012'::uuid, 'exhibitor', NULL::uuid, true),
  ('00000000-0000-0000-0000-000002886012'::uuid, 'judge', '00000000-0000-0000-0000-000002886001'::uuid, true),
  ('00000000-0000-0000-0000-000002886012'::uuid, 'secretary', '00000000-0000-0000-0000-000002886001'::uuid, true)
) AS x(person_id, role_name, club_id, active)
JOIN public.people p ON p.id = x.person_id
JOIN public.roles r ON r.name = x.role_name
WHERE NOT EXISTS (
  SELECT 1 FROM public.user_roles u
  WHERE u.user_id = p.id AND u.role_id = r.id AND u.club_id IS NOT DISTINCT FROM x.club_id
);

INSERT INTO public.club_members (club_id, person_id, membership_status)
VALUES
  ('00000000-0000-0000-0000-000002886001', '00000000-0000-0000-0000-000002886011', 'active'),
  ('00000000-0000-0000-0000-000002886001', '00000000-0000-0000-0000-000002886012', 'active');

INSERT INTO public.user_milestones (user_id, milestone_key, achieved_at, tip_dismissed)
VALUES
  ('00000000-0000-0000-0000-000002886101', 'first_entry', now() - interval '2 days', false),
  ('00000000-0000-0000-0000-000002886102', 'first_entry', now() - interval '40 days', true);

-- A show well in the past (no show-day block).
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000002886002', 'MYK9-2886 Show', 'AKC',
        current_date - 30, current_date - 29, '00000000-0000-0000-0000-000002886001', 'published');
INSERT INTO public.trials (id, show_id, name, date)
VALUES ('00000000-0000-0000-0000-000002886003', '00000000-0000-0000-0000-000002886002',
        'MYK9-2886 Trial', current_date - 30);
INSERT INTO public.classes (id, trial_id, name, status)
VALUES ('00000000-0000-0000-0000-000002886004', '00000000-0000-0000-0000-000002886003', 'Container Novice', 'upcoming');

INSERT INTO public.dogs (id, name, call_name, breed, owner_id)
VALUES
  ('00000000-0000-0000-0000-000002886020', 'Rex', 'Rex', 'Beagle', '00000000-0000-0000-0000-000002886011'),
  ('00000000-0000-0000-0000-000002886022', 'Bolt', 'Bolt', 'Collie', '00000000-0000-0000-0000-000002886012');

GRANT INSERT ON public.entries TO service_role;
SET LOCAL ROLE service_role;
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT d.id, 'AKC (American Kennel Club)', 'SR' || upper(substr(md5(d.id::text), 1, 8)), true
FROM public.dogs d WHERE d.id::text LIKE '00000000-0000-0000-0000-00000288602%';
INSERT INTO public.entries (
  id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, armband,
  is_in_ring, is_scored, entry_fee, payment_status, payment_method
)
VALUES
  ('00000000-0000-0000-0000-000002886030', '00000000-0000-0000-0000-000002886020',
   '00000000-0000-0000-0000-000002886004', '00000000-0000-0000-0000-000002886002',
   '00000000-0000-0000-0000-000002886003', '00000000-0000-0000-0000-000002886011',
   'confirmed', 101, false, false, 30, 'paid', 'cash'),
  ('00000000-0000-0000-0000-000002886031', '00000000-0000-0000-0000-000002886022',
   '00000000-0000-0000-0000-000002886004', '00000000-0000-0000-0000-000002886002',
   '00000000-0000-0000-0000-000002886003', '00000000-0000-0000-0000-000002886012',
   'confirmed', 102, false, false, 35, 'paid', 'cash');
RESET ROLE;

-- Exhibitor profiles for both sign-ins, a finished cart on the merged profile.
INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT p.id, p.auth_user_id
FROM public.people p
WHERE p.id IN ('00000000-0000-0000-0000-000002886011', '00000000-0000-0000-0000-000002886012')
  AND NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = p.auth_user_id);
UPDATE public.exhibitor_profiles SET onboarded_roles = ARRAY['judge']
WHERE auth_user_id = '00000000-0000-0000-0000-000002886102';
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status)
SELECT '00000000-0000-0000-0000-000002886040', ep.id, '00000000-0000-0000-0000-000002886002', 'submitted'
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = '00000000-0000-0000-0000-000002886102';

-- One message thread each for the same show.
INSERT INTO public.show_message_threads (id, show_id, participant_id)
VALUES
  ('00000000-0000-0000-0000-000002886050', '00000000-0000-0000-0000-000002886002', '00000000-0000-0000-0000-000002886101'),
  ('00000000-0000-0000-0000-000002886051', '00000000-0000-0000-0000-000002886002', '00000000-0000-0000-0000-000002886102');
INSERT INTO public.show_messages (thread_id, show_id, sender_id, body)
VALUES ('00000000-0000-0000-0000-000002886051', '00000000-0000-0000-0000-000002886002',
        '00000000-0000-0000-0000-000002886102', 'From the other account');


-- Every row the merge can touch for these people, as comparable JSON (updated_at aside).
CREATE FUNCTION pg_temp.myk9_2886_snap()
RETURNS TABLE (k text, v jsonb)
LANGUAGE sql
AS $$
  SELECT 'people ' || t.id, to_jsonb(t.*) - 'updated_at' - 'version' FROM public.people t
  WHERE t.id::text LIKE '00000000-0000-0000-0000-00000288601%'
  UNION ALL SELECT 'dogs ' || t.id, to_jsonb(t.*) - 'updated_at' - 'version' FROM public.dogs t
  WHERE t.id::text LIKE '00000000-0000-0000-0000-00000288602%'
  UNION ALL SELECT 'entries ' || t.id, to_jsonb(t.*) - 'updated_at' - 'version' FROM public.entries t
  WHERE t.id::text LIKE '00000000-0000-0000-0000-00000288603%'
  UNION ALL SELECT 'user_roles ' || t.id, to_jsonb(t.*) - 'updated_at' - 'version' FROM public.user_roles t
  WHERE t.user_id::text LIKE '00000000-0000-0000-0000-00000288601%'
  UNION ALL SELECT 'club_members ' || t.id, to_jsonb(t.*) - 'updated_at' - 'version' FROM public.club_members t
  WHERE t.person_id::text LIKE '00000000-0000-0000-0000-00000288601%'
  UNION ALL SELECT 'user_milestones ' || t.user_id || t.milestone_key, to_jsonb(t.*) - 'updated_at'
  FROM public.user_milestones t WHERE t.user_id::text LIKE '00000000-0000-0000-0000-00000288610%'
  UNION ALL SELECT 'exhibitor_profiles ' || t.id, to_jsonb(t.*) - 'updated_at' - 'version'
  FROM public.exhibitor_profiles t WHERE t.auth_user_id::text LIKE '00000000-0000-0000-0000-00000288610%'
  UNION ALL SELECT 'entry_carts ' || t.id, to_jsonb(t.*) - 'updated_at' - 'version' FROM public.entry_carts t
  WHERE t.id = '00000000-0000-0000-0000-000002886040'
  UNION ALL SELECT 'people_private ' || t.person_id, to_jsonb(t.*) - 'updated_at' FROM public.people_private t
  WHERE t.person_id::text LIKE '00000000-0000-0000-0000-00000288601%'
  UNION ALL SELECT 'auth.users ' || t.id, jsonb_build_object('banned_until', t.banned_until) FROM auth.users t
  WHERE t.id::text LIKE '00000000-0000-0000-0000-00000288610%'
$$;

CREATE FUNCTION pg_temp.myk9_2886_merge(p_kept uuid, p_merged uuid)
RETURNS uuid
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN (public.person_merge_run(p_kept, p_merged, '00000000-0000-0000-0000-000002886010',
                                  'She asked in ticket 12') ->> 'merge_id')::uuid;
END;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.myk9_2886_merge(uuid, uuid) TO service_role;

-- Runs the undo as the caller and returns the error text with its hint, or '' on success.
CREATE FUNCTION pg_temp.myk9_2886_try(p_merge uuid, p_actor uuid, p_reason text)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  v_hint text;
BEGIN
  PERFORM public.person_merge_undo(p_merge, p_actor, p_reason);
  RETURN '';
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
  RETURN SQLERRM || ' [' || coalesce(nullif(v_hint, ''), SQLSTATE) || ']';
END;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.myk9_2886_try(uuid, uuid, text) TO service_role;

CREATE FUNCTION pg_temp.myk9_2886_refused(p_merge uuid, p_actor uuid, p_reason text, p_want text, p_label text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_got text := pg_temp.myk9_2886_try(p_merge, p_actor, p_reason);
BEGIN
  IF position(p_want IN v_got) = 0 THEN
    RAISE EXCEPTION 'FAIL %: want an error containing [%], got [%]', p_label, p_want, v_got;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.myk9_2886_refused(uuid, uuid, text, text, text) TO service_role;

CREATE TEMP TABLE myk9_2886_vars (merge_id uuid, result jsonb);
GRANT ALL ON myk9_2886_vars TO service_role;

-- ============================================================================
-- 1. Who may run it.
-- ============================================================================
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.person_merge_undo(uuid, uuid, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.person_merge_undo(uuid, uuid, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon or authenticated can execute person_merge_undo';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.person_merge_undo(uuid, uuid, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL the service role cannot execute person_merge_undo';
  END IF;
  RAISE NOTICE 'PASS only the service role can undo a merge';
END;
$$;

-- ============================================================================
-- 2. Two sign-ins: merge, edit one moved dog, undo.
-- ============================================================================
CREATE TEMP TABLE myk9_2886_before AS SELECT * FROM pg_temp.myk9_2886_snap();

SAVEPOINT two_sign_ins;
SET LOCAL ROLE service_role;
INSERT INTO myk9_2886_vars (merge_id)
SELECT pg_temp.myk9_2886_merge('00000000-0000-0000-0000-000002886011', '00000000-0000-0000-0000-000002886012');
RESET ROLE;

-- Someone edits the merged dog after the merge: it must stay with the kept record.
UPDATE public.dogs SET call_name = 'Bolty' WHERE id = '00000000-0000-0000-0000-000002886022';
-- And a dog is added to the kept record after the merge: undo cannot tell whose it is, so it
-- stays and is reported.
INSERT INTO public.dogs (id, name, call_name, breed, owner_id, created_at)
VALUES ('00000000-0000-0000-0000-000002886025', 'Pip', 'Pip', 'Collie',
        '00000000-0000-0000-0000-000002886011', now() + interval '1 minute');
-- And an admin grants the kept record a role (roles carry granted_at, not created_at).
INSERT INTO public.user_roles (id, user_id, role_id, is_active, auth_user_id, granted_at)
SELECT '00000000-0000-0000-0000-000002886026', p.id, r.id, true, p.auth_user_id, now() + interval '2 minutes'
FROM public.people p, public.roles r
WHERE p.id = '00000000-0000-0000-0000-000002886011' AND r.name = 'judge';

SET LOCAL ROLE service_role;
SELECT pg_temp.myk9_2886_refused((SELECT merge_id FROM myk9_2886_vars), '00000000-0000-0000-0000-000002886010',
  '   ', 'reason_required', 'a blank reason refuses');
SELECT pg_temp.myk9_2886_refused((SELECT merge_id FROM myk9_2886_vars), '00000000-0000-0000-0000-000002886014',
  'Merged by mistake', 'Only a site admin', 'a non-admin actor refuses');
UPDATE myk9_2886_vars SET result = public.person_merge_undo(merge_id, '00000000-0000-0000-0000-000002886010',
  'Merged by mistake');
RESET ROLE;

DO $$
DECLARE
  r jsonb := (SELECT result FROM myk9_2886_vars);
  m constant uuid := '00000000-0000-0000-0000-000002886012';
  v_diff text;
BEGIN
  -- Everything except the edited dog is exactly as before the merge.
  SELECT string_agg(k, ', ') INTO v_diff FROM (
    (SELECT k, v FROM myk9_2886_before EXCEPT SELECT k, v FROM pg_temp.myk9_2886_snap())
    UNION
    (SELECT k, v FROM pg_temp.myk9_2886_snap() EXCEPT SELECT k, v FROM myk9_2886_before)
  ) d WHERE k NOT IN ('dogs 00000000-0000-0000-0000-000002886022', 'dogs 00000000-0000-0000-0000-000002886025',
                     'user_roles 00000000-0000-0000-0000-000002886026');
  IF v_diff IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL untouched rows differ from before the merge: %', v_diff;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.dogs WHERE id = '00000000-0000-0000-0000-000002886022'
                 AND owner_id = '00000000-0000-0000-0000-000002886011' AND call_name = 'Bolty') THEN
    RAISE EXCEPTION 'FAIL the dog edited after the merge did not stay with the kept record';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r -> 'left_in_place') x
                 WHERE x ->> 'table' = 'dogs' AND x -> 'row_id' ->> 'id' = '00000000-0000-0000-0000-000002886022') THEN
    RAISE EXCEPTION 'FAIL the edited dog is not listed as left in place: %', r -> 'left_in_place';
  END IF;
  IF jsonb_array_length(r -> 'left_in_place') <> 1 THEN
    RAISE EXCEPTION 'FAIL only the edited dog should be left in place: %', r -> 'left_in_place';
  END IF;
  IF r -> 'left_in_place' -> 0 ->> 'label' IS DISTINCT FROM 'Bolty' THEN
    RAISE EXCEPTION 'FAIL the left-in-place dog is not named: %', r -> 'left_in_place';
  END IF;
  -- Newest first: the role granted after the merge, then the dog added after it, and nothing else.
  IF jsonb_array_length(r -> 'added_since') <> 2
     OR r -> 'added_since' -> 0 ->> 'table' <> 'user_roles'
     OR r -> 'added_since' -> 0 -> 'row_id' ->> 'id' <> '00000000-0000-0000-0000-000002886026'
     OR r -> 'added_since' -> 0 ->> 'label' <> 'judge'
     OR r -> 'added_since' -> 1 -> 'row_id' ->> 'id' <> '00000000-0000-0000-0000-000002886025'
     OR r -> 'added_since' -> 1 ->> 'label' <> 'Pip'
     OR r -> 'added_since' -> 1 ->> 'column' <> 'owner_id' THEN
    RAISE EXCEPTION 'FAIL the role and dog added after the merge are not reported (and only they): %', r -> 'added_since';
  END IF;
  -- The report is kept with the merge, so the person page can show it after a refresh.
  IF (SELECT undo_report FROM public.person_merges WHERE id = (SELECT merge_id FROM myk9_2886_vars))
     IS DISTINCT FROM jsonb_build_object('restored', r -> 'restored', 'left_in_place', r -> 'left_in_place',
                                         'added_since', r -> 'added_since',
                                         'sign_in_restored', r -> 'sign_in_restored') THEN
    RAISE EXCEPTION 'FAIL the undo report is not kept with the merge';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.dogs WHERE id = '00000000-0000-0000-0000-000002886025'
                 AND owner_id = '00000000-0000-0000-0000-000002886011') THEN
    RAISE EXCEPTION 'FAIL the dog added after the merge did not stay with the kept record';
  END IF;
  IF NOT (r ->> 'sign_in_restored')::boolean THEN
    RAISE EXCEPTION 'FAIL the other sign-in''s ban was not lifted';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.people WHERE id = m AND deleted_at IS NULL AND merged_into_id IS NULL
                 AND auth_user_id = '00000000-0000-0000-0000-000002886102') THEN
    RAISE EXCEPTION 'FAIL the merged record is not restored with its sign-in';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.person_merges WHERE id = (SELECT merge_id FROM myk9_2886_vars)
                 AND undone_at IS NOT NULL AND undone_by_person_id = '00000000-0000-0000-0000-000002886010'
                 AND undo_reason = 'Merged by mistake') THEN
    RAISE EXCEPTION 'FAIL the merge is not marked undone';
  END IF;
  IF EXISTS (SELECT 1 FROM public.person_merge_moves WHERE merge_id = (SELECT merge_id FROM myk9_2886_vars)
             AND undo_result IS NULL) THEN
    RAISE EXCEPTION 'FAIL a logged change has no undo result';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.activity_log WHERE metadata ->> 'event' = 'person_merge_undone'
                 AND metadata ->> 'merge_id' = (SELECT merge_id FROM myk9_2886_vars)::text) THEN
    RAISE EXCEPTION 'FAIL no activity_log line for the undo';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.permission_audit_log WHERE action LIKE 'person_merge_undo_role%'
                 AND new_value ->> 'merge_id' = (SELECT merge_id FROM myk9_2886_vars)::text) THEN
    RAISE EXCEPTION 'FAIL no permission_audit_log line for the roles that went back';
  END IF;
  RAISE NOTICE 'PASS undo restores every untouched row, leaves the edited one and lists it';
END;
$$;

SET LOCAL ROLE service_role;
SELECT pg_temp.myk9_2886_refused((SELECT merge_id FROM myk9_2886_vars), '00000000-0000-0000-0000-000002886010',
  'Again', 'undo_done', 'a second undo is refused');
RESET ROLE;
ROLLBACK TO SAVEPOINT two_sign_ins;
DELETE FROM myk9_2886_vars;

-- ============================================================================
-- 3. Refusals inside the transaction.
-- ============================================================================
SAVEPOINT refusals;
SET LOCAL ROLE service_role;
INSERT INTO myk9_2886_vars (merge_id)
SELECT pg_temp.myk9_2886_merge('00000000-0000-0000-0000-000002886011', '00000000-0000-0000-0000-000002886012');
RESET ROLE;

SAVEPOINT pending;
UPDATE public.entries SET payment_status = 'pending', payment_method = NULL
WHERE id = '00000000-0000-0000-0000-000002886031';
SET LOCAL ROLE service_role;
SELECT pg_temp.myk9_2886_refused((SELECT merge_id FROM myk9_2886_vars), '00000000-0000-0000-0000-000002886010',
  'Merged by mistake', 'undo_blocked', 'money in flight blocks the undo');
RESET ROLE;
ROLLBACK TO SAVEPOINT pending;

-- The ordinary restore cannot bring back a merged record; only undo can.
DO $$
BEGIN
  BEGIN
    UPDATE public.people SET deleted_at = NULL, deleted_by = NULL
    WHERE id = '00000000-0000-0000-0000-000002886012';
    RAISE EXCEPTION 'FAIL a merged record was restored without undoing the merge';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%Undo the merge%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS a merged record cannot be restored around the undo';
END;
$$;

-- The kept record is then merged into Pat Plain: the first merge cannot be undone until that one is.
SAVEPOINT chain;
UPDATE public.user_roles SET is_active = false
WHERE user_id = '00000000-0000-0000-0000-000002886014';
SET LOCAL ROLE service_role;
SELECT pg_temp.myk9_2886_merge('00000000-0000-0000-0000-000002886014', '00000000-0000-0000-0000-000002886011');
SELECT pg_temp.myk9_2886_refused((SELECT merge_id FROM myk9_2886_vars), '00000000-0000-0000-0000-000002886010',
  'Merged by mistake', 'merged into another record', 'a kept record merged on into a third record refuses');
RESET ROLE;
ROLLBACK TO SAVEPOINT chain;
ROLLBACK TO SAVEPOINT refusals;
DELETE FROM myk9_2886_vars;

-- ============================================================================
-- 4. Contact-only: Kim Merged into Carl Contact, then undo.
-- ============================================================================
SAVEPOINT contact_only;
SET LOCAL ROLE service_role;
INSERT INTO myk9_2886_vars (merge_id)
SELECT pg_temp.myk9_2886_merge('00000000-0000-0000-0000-000002886013', '00000000-0000-0000-0000-000002886012');
UPDATE myk9_2886_vars SET result = public.person_merge_undo(merge_id, '00000000-0000-0000-0000-000002886010',
  'Wrong Kim');
RESET ROLE;
DO $$
DECLARE
  r jsonb := (SELECT result FROM myk9_2886_vars);
BEGIN
  IF jsonb_array_length(r -> 'left_in_place') <> 0 THEN
    RAISE EXCEPTION 'FAIL nothing should be left in place: %', r -> 'left_in_place';
  END IF;
  IF jsonb_array_length(r -> 'added_since') <> 0 THEN
    RAISE EXCEPTION 'FAIL nothing was added after this merge: %', r -> 'added_since';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.people WHERE id = '00000000-0000-0000-0000-000002886013'
                 AND auth_user_id IS NULL AND email = 'myk9-2886-contact@example.test') THEN
    RAISE EXCEPTION 'FAIL the contact-only record did not give back the sign-in and its email';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.people WHERE id = '00000000-0000-0000-0000-000002886012'
                 AND auth_user_id = '00000000-0000-0000-0000-000002886102'
                 AND email = 'myk9-2886-merged@example.test' AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'FAIL the merged record did not get its sign-in back';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = '00000000-0000-0000-0000-000002886102'
                 AND person_id = '00000000-0000-0000-0000-000002886012') THEN
    RAISE EXCEPTION 'FAIL the profile did not go back with the sign-in';
  END IF;
  RAISE NOTICE 'PASS a contact-only merge undoes: the sign-in, its email and its profile go back';
END;
$$;
ROLLBACK TO SAVEPOINT contact_only;

-- ============================================================================
-- Every person-linked table the merge moves or dedupes is either in the undo report (it has a
-- created_at, granted_at or achieved_at) or left out on purpose by name. A new table with some
-- other date column must be added to one or the other, never dropped silently.
-- ============================================================================
DO $$
DECLARE
  v_missing text;
BEGIN
  SELECT string_agg(DISTINCT m.table_name, ', ') INTO v_missing
  FROM private.person_merge_column_map m
  WHERE m.rule IN ('moves', 'dedupes') AND m.refers_to IN ('person', 'sign_in', 'exhibitor_profile')
    AND private.person_merge_made_at_column(m.table_name) IS NULL
    AND m.table_name <> ALL (private.person_merge_report_skips());
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL mapped tables the undo report cannot date: %', v_missing;
  END IF;
  RAISE NOTICE 'PASS every moved or deduped table is in the undo report or skipped by name';
END $$;

ROLLBACK;
