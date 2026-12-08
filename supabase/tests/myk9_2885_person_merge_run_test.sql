-- MYK9-2885 (merge people, phase 3): person_merge_run, the merge itself.
--
-- Fixtures: a site admin (A), Kim Kept (K) and Kim Merged (M) both with a sign-in, Carl Contact
-- (C, contact-only) and a show. Asserts:
--   1. Only the service role may call it; it refuses while switched off, without a reason, for
--      an actor who is not a site admin, and on every block re-checked inside the transaction
--      (an entry waiting for payment; both records enrolled in the same show).
--   2. Two sign-ins: dogs, entries, carts and roles move; the kept record's equal role is kept
--      and a switched-off one turns back on while the merged copy is switched off; a club
--      membership both hold is removed from the merged record (whole row logged); two
--      volunteer offers for one show stop the merge; milestones combine; show chat stays with the sign-in that wrote it; blank
--      fields fill; the fulfillment row is untouched; the merged record is retired with
--      merged_into_id; the other sign-in is banned and signed out; every logged row's hash
--      matches the row; show money totals are unchanged; audit lines are written.
--   3. A contact-only kept record takes the merged record's sign-in, email and profile.
--
-- All fixtures roll back.

BEGIN;

SET LOCAL ROLE service_role;
UPDATE public.platform_settings SET person_merge_enabled = true WHERE id;
RESET ROLE;

INSERT INTO public.clubs (id, name) VALUES ('00000000-0000-0000-0000-000002885001', 'MYK9-2885 Club');

INSERT INTO public.people (id, first_name, last_name, email, phone)
VALUES
  ('00000000-0000-0000-0000-000002885010', 'Ada', 'Admin', 'myk9-2885-admin@example.test', NULL),
  ('00000000-0000-0000-0000-000002885011', 'Kim', 'Kept', 'myk9-2885-kept@example.test', NULL),
  ('00000000-0000-0000-0000-000002885012', 'Kim', 'Merged', 'myk9-2885-merged@example.test', '555-0101'),
  ('00000000-0000-0000-0000-000002885013', 'Carl', 'Contact', 'myk9-2885-contact@example.test', NULL),
  ('00000000-0000-0000-0000-000002885014', 'Pat', 'Plain', 'myk9-2885-plain@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous, last_sign_in_at
)
SELECT u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(),
       now(), now(), '{}', '{}', false, false, false, now()
FROM (VALUES
  ('00000000-0000-0000-0000-000002885100'::uuid, 'myk9-2885-admin@example.test'),
  ('00000000-0000-0000-0000-000002885101'::uuid, 'myk9-2885-kept@example.test'),
  ('00000000-0000-0000-0000-000002885102'::uuid, 'myk9-2885-merged@example.test'),
  ('00000000-0000-0000-0000-000002885104'::uuid, 'myk9-2885-plain@example.test')
) AS u(id, email);

DO $$
BEGIN
  IF (SELECT count(*) FROM public.people
      WHERE id::text LIKE '00000000-0000-0000-0000-00000288501%' AND auth_user_id IS NOT NULL) <> 4 THEN
    RAISE EXCEPTION 'FIXTURE handle_new_user did not adopt the seeded people by email';
  END IF;
END;
$$;

INSERT INTO auth.sessions (id, user_id, created_at, updated_at)
VALUES (gen_random_uuid(), '00000000-0000-0000-0000-000002885102', now(), now());

INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id, club_id)
SELECT p.id, r.id, x.active, p.auth_user_id, x.club_id
FROM (VALUES
  ('00000000-0000-0000-0000-000002885010'::uuid, 'site_admin', NULL::uuid, true),
  ('00000000-0000-0000-0000-000002885011'::uuid, 'exhibitor', NULL::uuid, true),
  ('00000000-0000-0000-0000-000002885011'::uuid, 'judge', '00000000-0000-0000-0000-000002885001'::uuid, false),
  ('00000000-0000-0000-0000-000002885012'::uuid, 'exhibitor', NULL::uuid, true),
  ('00000000-0000-0000-0000-000002885012'::uuid, 'judge', '00000000-0000-0000-0000-000002885001'::uuid, true),
  ('00000000-0000-0000-0000-000002885012'::uuid, 'secretary', '00000000-0000-0000-0000-000002885001'::uuid, true)
) AS x(person_id, role_name, club_id, active)
JOIN public.people p ON p.id = x.person_id
JOIN public.roles r ON r.name = x.role_name
WHERE NOT EXISTS (
  SELECT 1 FROM public.user_roles u
  WHERE u.user_id = p.id AND u.role_id = r.id AND u.club_id IS NOT DISTINCT FROM x.club_id
);

INSERT INTO public.club_members (club_id, person_id, membership_status)
VALUES
  ('00000000-0000-0000-0000-000002885001', '00000000-0000-0000-0000-000002885011', 'active'),
  ('00000000-0000-0000-0000-000002885001', '00000000-0000-0000-0000-000002885012', 'active');

INSERT INTO public.user_milestones (user_id, milestone_key, achieved_at, tip_dismissed)
VALUES
  ('00000000-0000-0000-0000-000002885101', 'first_entry', now() - interval '2 days', false),
  ('00000000-0000-0000-0000-000002885102', 'first_entry', now() - interval '40 days', true);

-- A show well in the past (no show-day block).
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000002885002', 'MYK9-2885 Show', 'AKC',
        current_date - 30, current_date - 29, '00000000-0000-0000-0000-000002885001', 'published');
INSERT INTO public.trials (id, show_id, name, date)
VALUES ('00000000-0000-0000-0000-000002885003', '00000000-0000-0000-0000-000002885002',
        'MYK9-2885 Trial', current_date - 30);
INSERT INTO public.classes (id, trial_id, name, status)
VALUES ('00000000-0000-0000-0000-000002885004', '00000000-0000-0000-0000-000002885003', 'Container Novice', 'upcoming');

INSERT INTO public.dogs (id, name, call_name, breed, owner_id)
VALUES
  ('00000000-0000-0000-0000-000002885020', 'Rex', 'Rex', 'Beagle', '00000000-0000-0000-0000-000002885011'),
  ('00000000-0000-0000-0000-000002885022', 'Bolt', 'Bolt', 'Collie', '00000000-0000-0000-0000-000002885012');

GRANT INSERT ON public.entries TO service_role;
SET LOCAL ROLE service_role;
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT d.id, 'AKC (American Kennel Club)', 'SR' || upper(substr(md5(d.id::text), 1, 8)), true
FROM public.dogs d WHERE d.id::text LIKE '00000000-0000-0000-0000-00000288502%';
INSERT INTO public.entries (
  id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, armband,
  is_in_ring, is_scored, entry_fee, payment_status, payment_method
)
VALUES
  ('00000000-0000-0000-0000-000002885030', '00000000-0000-0000-0000-000002885020',
   '00000000-0000-0000-0000-000002885004', '00000000-0000-0000-0000-000002885002',
   '00000000-0000-0000-0000-000002885003', '00000000-0000-0000-0000-000002885011',
   'confirmed', 101, false, false, 30, 'paid', 'cash'),
  ('00000000-0000-0000-0000-000002885031', '00000000-0000-0000-0000-000002885022',
   '00000000-0000-0000-0000-000002885004', '00000000-0000-0000-0000-000002885002',
   '00000000-0000-0000-0000-000002885003', '00000000-0000-0000-0000-000002885012',
   'confirmed', 102, false, false, 35, 'paid', 'cash');
RESET ROLE;

-- Exhibitor profiles for both sign-ins, a finished cart on the merged profile.
INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT p.id, p.auth_user_id
FROM public.people p
WHERE p.id IN ('00000000-0000-0000-0000-000002885011', '00000000-0000-0000-0000-000002885012')
  AND NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = p.auth_user_id);
UPDATE public.exhibitor_profiles SET onboarded_roles = ARRAY['judge']
WHERE auth_user_id = '00000000-0000-0000-0000-000002885102';
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status)
SELECT '00000000-0000-0000-0000-000002885040', ep.id, '00000000-0000-0000-0000-000002885002', 'submitted'
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = '00000000-0000-0000-0000-000002885102';

-- One message thread each for the same show.
INSERT INTO public.show_message_threads (id, show_id, participant_id)
VALUES
  ('00000000-0000-0000-0000-000002885050', '00000000-0000-0000-0000-000002885002', '00000000-0000-0000-0000-000002885101'),
  ('00000000-0000-0000-0000-000002885051', '00000000-0000-0000-0000-000002885002', '00000000-0000-0000-0000-000002885102');
INSERT INTO public.show_messages (thread_id, show_id, sender_id, body)
VALUES ('00000000-0000-0000-0000-000002885051', '00000000-0000-0000-0000-000002885002',
        '00000000-0000-0000-0000-000002885102', 'From the other account');

CREATE TEMP TABLE myk9_2885_money AS
SELECT show_id, sum(entry_fee) AS fees, count(*) AS n FROM public.entries
WHERE show_id = '00000000-0000-0000-0000-000002885002' GROUP BY show_id;
GRANT SELECT ON myk9_2885_money TO service_role;

-- Runs the merge as the service role and returns the error text, or '' on success.
CREATE FUNCTION pg_temp.myk9_2885_try(p_kept uuid, p_merged uuid, p_actor uuid, p_reason text)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  v_hint text;
BEGIN
  PERFORM public.person_merge_run(p_kept, p_merged, p_actor, p_reason);
  RETURN '';
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
  RETURN SQLERRM || ' [' || coalesce(nullif(v_hint, ''), SQLSTATE) || ']';
END;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.myk9_2885_try(uuid, uuid, uuid, text) TO service_role;

CREATE FUNCTION pg_temp.myk9_2885_refused(p_kept uuid, p_merged uuid, p_actor uuid, p_reason text,
                                          p_want text, p_label text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_got text := pg_temp.myk9_2885_try(p_kept, p_merged, p_actor, p_reason);
BEGIN
  IF position(p_want IN v_got) = 0 THEN
    RAISE EXCEPTION 'FAIL %: want an error containing [%], got [%]', p_label, p_want, v_got;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.myk9_2885_refused(uuid, uuid, uuid, text, text, text) TO service_role;

-- ============================================================================
-- 1. Who may run it, and what refuses it.
-- ============================================================================
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.person_merge_run(uuid, uuid, uuid, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.person_merge_run(uuid, uuid, uuid, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon or authenticated can execute person_merge_run';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.person_merge_run(uuid, uuid, uuid, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL the service role cannot execute person_merge_run';
  END IF;
  RAISE NOTICE 'PASS only the service role can run a merge';
END;
$$;

SAVEPOINT switched_off;
SET LOCAL ROLE service_role;
UPDATE public.platform_settings SET person_merge_enabled = false WHERE id;
SELECT pg_temp.myk9_2885_refused('00000000-0000-0000-0000-000002885011', '00000000-0000-0000-0000-000002885012',
  '00000000-0000-0000-0000-000002885010', 'She asked in ticket 12', 'merge_switched_off', 'switched off refuses');
RESET ROLE;
ROLLBACK TO SAVEPOINT switched_off;

SET LOCAL ROLE service_role;
SELECT pg_temp.myk9_2885_refused('00000000-0000-0000-0000-000002885011', '00000000-0000-0000-0000-000002885012',
  '00000000-0000-0000-0000-000002885010', '   ', 'reason_required', 'a blank reason refuses');
SELECT pg_temp.myk9_2885_refused('00000000-0000-0000-0000-000002885011', '00000000-0000-0000-0000-000002885012',
  '00000000-0000-0000-0000-000002885014', 'She asked in ticket 12', 'Only a site admin', 'a non-admin actor refuses');
RESET ROLE;

SAVEPOINT pending;
UPDATE public.entries SET payment_status = 'pending', payment_method = NULL
WHERE id = '00000000-0000-0000-0000-000002885031';
SET LOCAL ROLE service_role;
SELECT pg_temp.myk9_2885_refused('00000000-0000-0000-0000-000002885011', '00000000-0000-0000-0000-000002885012',
  '00000000-0000-0000-0000-000002885010', 'She asked in ticket 12', 'merge_blocked',
  'a block is checked again inside the merge');
RESET ROLE;
ROLLBACK TO SAVEPOINT pending;

SAVEPOINT enrolled;
INSERT INTO public.enrollments (show_id, handler_id)
VALUES ('00000000-0000-0000-0000-000002885002', '00000000-0000-0000-0000-000002885011'),
       ('00000000-0000-0000-0000-000002885002', '00000000-0000-0000-0000-000002885012');
SET LOCAL ROLE service_role;
SELECT pg_temp.myk9_2885_refused('00000000-0000-0000-0000-000002885011', '00000000-0000-0000-0000-000002885012',
  '00000000-0000-0000-0000-000002885010', 'She asked in ticket 12', 'enrolled in the same show',
  'two enrollments in one show refuse');
RESET ROLE;
ROLLBACK TO SAVEPOINT enrolled;

SAVEPOINT shared_volunteer;
INSERT INTO public.volunteers (show_id, person_id, name, self_offered)
VALUES ('00000000-0000-0000-0000-000002885002', '00000000-0000-0000-0000-000002885011', 'Kim Kept', true),
       ('00000000-0000-0000-0000-000002885002', '00000000-0000-0000-0000-000002885012', 'Kim Merged', true);
SET LOCAL ROLE service_role;
SELECT pg_temp.myk9_2885_refused('00000000-0000-0000-0000-000002885011', '00000000-0000-0000-0000-000002885012',
  '00000000-0000-0000-0000-000002885010', 'She asked in ticket 12', 'merge_blocked',
  'a duplicate other rows depend on stops the merge');
RESET ROLE;
-- The preview shows the same block, from the same shared check.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM private.person_merge_blocks('00000000-0000-0000-0000-000002885011',
                   '00000000-0000-0000-0000-000002885012', '00000000-0000-0000-0000-000002885010') b
                 WHERE b.code = 'shared_volunteers') THEN
    RAISE EXCEPTION 'FAIL the shared blocks check does not name the duplicate volunteer offer';
  END IF;
  RAISE NOTICE 'PASS the preview''s blocks name a duplicate other rows depend on';
END;
$$;
ROLLBACK TO SAVEPOINT shared_volunteer;

-- ============================================================================
-- 2. Two sign-ins: Kim Merged into Kim Kept.
-- ============================================================================
SAVEPOINT two_sign_ins;
SET LOCAL ROLE service_role;
DO $$
DECLARE
  e text := pg_temp.myk9_2885_try('00000000-0000-0000-0000-000002885011', '00000000-0000-0000-0000-000002885012',
    '00000000-0000-0000-0000-000002885010', 'She asked in support ticket 12');
BEGIN
  IF e <> '' THEN
    RAISE EXCEPTION 'FAIL the merge did not run: %', e;
  END IF;
END;
$$;
RESET ROLE;
DO $$
DECLARE
  k constant uuid := '00000000-0000-0000-0000-000002885011';
  m constant uuid := '00000000-0000-0000-0000-000002885012';
  v_merge public.person_merges%ROWTYPE;
BEGIN
  SELECT * INTO v_merge FROM public.person_merges WHERE merged_person_id = m AND undone_at IS NULL;
  IF v_merge.id IS NULL OR v_merge.other_auth_user_id <> '00000000-0000-0000-0000-000002885102' THEN
    RAISE EXCEPTION 'FAIL no person_merges row naming the other sign-in: %', to_jsonb(v_merge);
  END IF;

  IF (SELECT owner_id FROM public.dogs WHERE id = '00000000-0000-0000-0000-000002885022') <> k
     OR (SELECT handler_id FROM public.entries WHERE id = '00000000-0000-0000-0000-000002885031') <> k THEN
    RAISE EXCEPTION 'FAIL the dog or entry did not move';
  END IF;

  IF (SELECT ep.person_id FROM public.entry_carts c JOIN public.exhibitor_profiles ep ON ep.id = c.exhibitor_id
      WHERE c.id = '00000000-0000-0000-0000-000002885040') <> k THEN
    RAISE EXCEPTION 'FAIL the cart did not move to the kept profile';
  END IF;

  -- Roles: exhibitor once, judge turned back on, secretary moved.
  IF (SELECT count(*) FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = k AND r.name = 'exhibitor') <> 1 THEN
    RAISE EXCEPTION 'FAIL the kept record holds the exhibitor role more than once';
  END IF;
  IF NOT (SELECT ur.is_active FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
          WHERE ur.user_id = k AND r.name = 'judge') THEN
    RAISE EXCEPTION 'FAIL the kept judge role did not turn back on';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
                 WHERE ur.user_id = k AND r.name = 'secretary'
                   AND ur.auth_user_id = '00000000-0000-0000-0000-000002885101') THEN
    RAISE EXCEPTION 'FAIL the secretary role did not move with the kept sign-in';
  END IF;
  IF EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = m
             AND ur.auth_user_id = '00000000-0000-0000-0000-000002885101') THEN
    RAISE EXCEPTION 'FAIL a role left with the merged record now carries the kept sign-in';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.permission_audit_log WHERE user_id = k
                 AND action = 'person_merge_role_moved' AND new_value ->> 'merge_id' = v_merge.id::text) THEN
    RAISE EXCEPTION 'FAIL no permission_audit_log line for the moved role';
  END IF;

  IF (SELECT count(*) FROM public.club_members WHERE club_id = '00000000-0000-0000-0000-000002885001'
      AND person_id IN (k, m)) <> 1
     OR NOT EXISTS (SELECT 1 FROM public.person_merge_moves WHERE merge_id = v_merge.id
                    AND table_name = 'club_members' AND action = 'dedupe' AND new_value = 'deleted'
                    AND (detail -> 'old_row' ->> 'person_id')::uuid = m) THEN
    RAISE EXCEPTION 'FAIL the club membership both held still counts twice, or was not logged whole';
  END IF;

  IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = m AND is_active) THEN
    RAISE EXCEPTION 'FAIL a role left with the merged record is still active';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.person_merge_moves WHERE merge_id = v_merge.id
                 AND table_name = 'user_roles' AND action = 'fill'
                 AND detail -> 'old_row' ? 'deactivated_at') THEN
    RAISE EXCEPTION 'FAIL the turned-on role''s whole previous state was not logged';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.user_milestones WHERE user_id = '00000000-0000-0000-0000-000002885101'
                 AND milestone_key = 'first_entry' AND tip_dismissed
                 AND achieved_at < now() - interval '39 days') THEN
    RAISE EXCEPTION 'FAIL milestones did not combine (earliest, dismissed)';
  END IF;

  IF (SELECT participant_id FROM public.show_message_threads WHERE id = '00000000-0000-0000-0000-000002885051')
     <> '00000000-0000-0000-0000-000002885102' THEN
    RAISE EXCEPTION 'FAIL show chat did not stay with the sign-in that wrote it';
  END IF;

  IF (SELECT phone FROM public.people WHERE id = k) IS DISTINCT FROM '555-0101' THEN
    RAISE EXCEPTION 'FAIL the blank phone was not filled';
  END IF;
  IF NOT ((SELECT onboarded_roles FROM public.exhibitor_profiles WHERE person_id = k
           AND auth_user_id = '00000000-0000-0000-0000-000002885101') @> ARRAY['judge']) THEN
    RAISE EXCEPTION 'FAIL the kept profile did not take the other profile''s onboarded roles';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.people WHERE id = m AND merged_into_id = k AND deleted_at IS NOT NULL
                 AND auth_user_id = '00000000-0000-0000-0000-000002885102') THEN
    RAISE EXCEPTION 'FAIL the merged record is not retired into the kept record (keeping its sign-in)';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = '00000000-0000-0000-0000-000002885102'
                 AND banned_until > now() + interval '50 years')
     OR EXISTS (SELECT 1 FROM auth.sessions WHERE user_id = '00000000-0000-0000-0000-000002885102') THEN
    RAISE EXCEPTION 'FAIL the other sign-in is not banned and signed out';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = '00000000-0000-0000-0000-000002885102') THEN
    RAISE EXCEPTION 'FAIL the other sign-in was deleted';
  END IF;

  IF EXISTS (SELECT 1 FROM public.entries e JOIN myk9_2885_money b ON b.show_id = e.show_id
             GROUP BY b.show_id, b.fees, b.n HAVING sum(e.entry_fee) <> b.fees OR count(*) <> b.n) THEN
    RAISE EXCEPTION 'FAIL the show''s money totals changed';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.activity_log WHERE record_type = 'person' AND record_id = k
                 AND metadata ->> 'event' = 'person_merged') THEN
    RAISE EXCEPTION 'FAIL no activity_log line for the merge';
  END IF;

  RAISE NOTICE 'PASS two sign-ins: everything moves, collisions settle, the other sign-in is turned off';
END;
$$;

-- Hashes, checked per table with the real row.
DO $$
DECLARE
  v_log record;
  v_pk record;
  v_hash text;
BEGIN
  FOR v_log IN
    SELECT mv.table_name, mv.row_id, mv.row_hash FROM public.person_merge_moves mv
    JOIN public.person_merges pm ON pm.id = mv.merge_id
    WHERE pm.merged_person_id = '00000000-0000-0000-0000-000002885012' AND mv.table_name <> 'auth.users'
  LOOP
    SELECT * INTO v_pk FROM private.person_merge_pk('public.' || v_log.table_name, 1);
    EXECUTE format('SELECT md5(to_jsonb(t.*)::text) FROM public.%I t WHERE %s', v_log.table_name, v_pk.where_expr)
      INTO v_hash USING v_log.row_id::jsonb;
    -- A retired duplicate is gone, so its hash is the empty one.
    IF coalesce(v_hash, md5('')) IS DISTINCT FROM v_log.row_hash THEN
      RAISE EXCEPTION 'FAIL %.% hash % does not match the row (%)', v_log.table_name, v_log.row_id, v_log.row_hash, v_hash;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS every logged row''s hash matches the row';
END;
$$;
ROLLBACK TO SAVEPOINT two_sign_ins;

-- ============================================================================
-- 3. A contact-only kept record: Kim Merged into Carl Contact takes the sign-in.
-- ============================================================================
SAVEPOINT contact_only;
SET LOCAL ROLE service_role;
DO $$
DECLARE
  e text := pg_temp.myk9_2885_try('00000000-0000-0000-0000-000002885013', '00000000-0000-0000-0000-000002885012',
    '00000000-0000-0000-0000-000002885010', 'Typed in twice by the secretary');
BEGIN
  IF e <> '' THEN
    RAISE EXCEPTION 'FAIL the merge did not run: %', e;
  END IF;
END;
$$;
RESET ROLE;
DO $$
DECLARE
  c constant uuid := '00000000-0000-0000-0000-000002885013';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.people WHERE id = c
                 AND auth_user_id = '00000000-0000-0000-0000-000002885102'
                 AND email = 'myk9-2885-merged@example.test') THEN
    RAISE EXCEPTION 'FAIL the kept record did not take the sign-in and its email';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = '00000000-0000-0000-0000-000002885102'
                 AND person_id = c) THEN
    RAISE EXCEPTION 'FAIL the sign-in''s profile did not move to the kept record';
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id = '00000000-0000-0000-0000-000002885102' AND banned_until IS NOT NULL) THEN
    RAISE EXCEPTION 'FAIL the only sign-in was banned';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
                 WHERE ur.user_id = c AND r.name = 'secretary'
                   AND ur.auth_user_id = '00000000-0000-0000-0000-000002885102') THEN
    RAISE EXCEPTION 'FAIL the roles did not follow the sign-in';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.people WHERE id = '00000000-0000-0000-0000-000002885012'
                 AND merged_into_id = c AND auth_user_id IS NULL AND deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'FAIL the merged record is not retired without its sign-in';
  END IF;
  RAISE NOTICE 'PASS a contact-only kept record takes the sign-in, its email and its profile';
END;
$$;
ROLLBACK TO SAVEPOINT contact_only;

ROLLBACK;
