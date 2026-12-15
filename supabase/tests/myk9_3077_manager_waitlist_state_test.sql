-- MYK9-3077: get_show_waitlist_state_for_manager (migration 20261215163700) gives the secretary
-- the gate's own wait-list answer, the limit and the dogs counted.
--
--   1. ACL: SECURITY DEFINER, empty search_path, authenticated may execute, anon and PUBLIC may not.
--   2. The manager sees the gate's answer: open under the limit, full at it (waiting and offered
--      count, withdrawn does not, a deleted class does not).
--   3. The answer is the gate's: it equals show_waitlist_state for every case.
--   4. A past closing day reads closed.
--   5. Someone who does not manage the show gets no rows.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.

BEGIN;

CREATE FUNCTION pg_temp.uid(kind int, n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-0000-0000-00003077' || lpad(kind::text, 2, '0') || lpad(n::text, 2, '0'))::uuid
$$;

CREATE FUNCTION pg_temp.expect_eq(p_actual text, p_expected text, p_label text)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FAIL %: got %, expected %', p_label, p_actual, p_expected;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$f$;

CREATE FUNCTION pg_temp.act_as(p_auth_user uuid) RETURNS void LANGUAGE sql AS $f$
  SELECT set_config('request.jwt.claim.sub', p_auth_user::text, true);
  SELECT set_config('request.jwt.claims',
    format('{"sub":"%s","role":"authenticated"}', p_auth_user), true);
$f$;

-- state|limit|taken as the manager reads it ('none' when no row comes back).
CREATE FUNCTION pg_temp.manager_read() RETURNS text LANGUAGE sql AS $f$
  SELECT COALESCE(
    (SELECT s.waitlist_state || '|' || COALESCE(s.waitlist_limit::text, 'null') || '|' || s.waitlist_taken
       FROM public.get_show_waitlist_state_for_manager(pg_temp.uid(1, 1)) s),
    'none')
$f$;

DO $$
DECLARE
  v_fn constant text := 'public.get_show_waitlist_state_for_manager(uuid)';
BEGIN
  PERFORM pg_temp.expect_eq(
    (SELECT p.prosecdef || ' ' || array_to_string(p.proconfig, ',')
       FROM pg_proc p WHERE p.oid = v_fn::regprocedure),
    'true search_path=""', '1 SECURITY DEFINER with an empty search_path');
  PERFORM pg_temp.expect_eq(
    has_function_privilege('anon', v_fn, 'EXECUTE') || ' ' || has_function_privilege('authenticated', v_fn, 'EXECUTE'),
    'false true', '1 authenticated may call it, anon may not');
  PERFORM pg_temp.expect_eq(
    (SELECT count(*)::text FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = v_fn::regprocedure AND a.grantee = 0),
    '0', '1 PUBLIC holds no EXECUTE');
END;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
INSERT INTO public.clubs (id, name, authorized_at) VALUES (pg_temp.uid(90, 1), 'MYK9-3077 Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.uid(90, 1);

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.uid(91, 1), 'Sam', 'MYK9-3077', 'myk9-3077-sam@example.test'),
       (pg_temp.uid(91, 2), 'Ozzy', 'MYK9-3077', 'myk9-3077-ozzy@example.test'),
       (pg_temp.uid(91, 3), 'Dee', 'MYK9-3077', 'myk9-3077-dee@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email,
       '', now(), now(), now(), '{}', '{}', false, false, false
FROM (VALUES (pg_temp.uid(92, 1), 'myk9-3077-sam@example.test'),
             (pg_temp.uid(92, 2), 'myk9-3077-ozzy@example.test'),
             (pg_temp.uid(92, 3), 'myk9-3077-dee@example.test')) AS u (id, email);
UPDATE public.people p SET auth_user_id = pg_temp.uid(92, 1) WHERE p.id = pg_temp.uid(91, 1);
UPDATE public.people p SET auth_user_id = pg_temp.uid(92, 3) WHERE p.id = pg_temp.uid(91, 3);

-- Sam manages the show (club_admin of its club). Ozzy has no role.
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.uid(91, 1), r.id, pg_temp.uid(90, 1), true, pg_temp.uid(92, 1)
FROM public.roles r WHERE r.name = 'club_admin';

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, pre_entry_fee, allow_waitlist,
                          default_judge_day_capacity, waitlist_limit)
SELECT pg_temp.uid(1, 1), 'MYK9-3077 Show', 'AKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.uid(90, 1), 'published',
       (today - 10)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       30, true, 125, 2
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.uid(2, 1), pg_temp.uid(1, 1), 'MYK9-3077 Trial',
        (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Scent Work', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES
  (pg_temp.uid(3, 1), pg_temp.uid(2, 1), 'MYK9-3077 C1', 'Buried', 'Novice', 'upcoming', 'manual', 30, 1, NULL),
  (pg_temp.uid(3, 2), pg_temp.uid(2, 1), 'MYK9-3077 C2', 'Container', 'Novice', 'upcoming', 'manual', 30, 1, NULL),
  (pg_temp.uid(3, 3), pg_temp.uid(2, 1), 'MYK9-3077 C3', 'Interior', 'Novice', 'upcoming', 'manual', 30, 1, NULL);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
SELECT pg_temp.uid(93, n), 'MYK9-3077 Dog ' || n, 'D' || n, 'Beagle', 'active', pg_temp.uid(91, 3)
FROM generate_series(1, 4) n;
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT pg_temp.uid(93, n), 'AKC', 'SR3077000' || n, true FROM generate_series(1, 4) n;

SELECT set_config('request.jwt.claim.sub', pg_temp.uid(92, 3)::text, true);
INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.uid(91, 3), pg_temp.uid(92, 3)
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.uid(92, 3));

-- One waiting row so far (limit 2).
INSERT INTO public.waitlist_entries (id, class_id, exhibitor_id, dog_id, position, joined_via, status)
SELECT pg_temp.uid(8, 1), pg_temp.uid(3, 1), ep.id, pg_temp.uid(93, 1), 1, 'online', 'waiting'
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.uid(92, 3);

-- ---------------------------------------------------------------------------
-- 2 + 3. The manager's read is the gate's answer
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(pg_temp.uid(92, 1));
DO $$
BEGIN
  PERFORM pg_temp.expect_eq(pg_temp.manager_read(), 'open|2|1', '2 one of two: open');
END;
$$;
RESET ROLE;

INSERT INTO public.waitlist_entries (id, class_id, exhibitor_id, dog_id, position, joined_via, status)
SELECT pg_temp.uid(8, 2), pg_temp.uid(3, 2), ep.id, pg_temp.uid(93, 2), 1, 'online', 'offered'
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.uid(92, 3);

SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(pg_temp.uid(92, 1));
DO $$
BEGIN
  PERFORM pg_temp.expect_eq(pg_temp.manager_read(), 'full|2|2', '2 waiting plus offered reach the limit: full');
  PERFORM set_config('myk9.manager_state',
    (SELECT s.waitlist_state FROM public.get_show_waitlist_state_for_manager(pg_temp.uid(1, 1)) s), true);
END;
$$;
RESET ROLE;
-- The gate itself (service_role only) answers the same.
SELECT pg_temp.expect_eq(current_setting('myk9.manager_state'),
  public.show_waitlist_state(pg_temp.uid(1, 1)), '3 the manager sees the same answer as the gate');

-- A withdrawn row and a deleted class do not count.
UPDATE public.waitlist_entries SET status = 'withdrawn' WHERE id = pg_temp.uid(8, 2);
INSERT INTO public.waitlist_entries (id, class_id, exhibitor_id, dog_id, position, joined_via, status)
SELECT pg_temp.uid(8, 3), pg_temp.uid(3, 3), ep.id, pg_temp.uid(93, 3), 1, 'online', 'waiting'
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.uid(92, 3);
UPDATE public.classes SET deleted_at = now() WHERE id = pg_temp.uid(3, 3);

SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(pg_temp.uid(92, 1));
DO $$
BEGIN
  PERFORM pg_temp.expect_eq(pg_temp.manager_read(), 'open|2|1', '2 withdrawn rows and deleted classes do not count');
END;
$$;
RESET ROLE;

-- ---------------------------------------------------------------------------
-- 4. Closed
-- ---------------------------------------------------------------------------
UPDATE public.shows SET waitlist_close_date = (now() - interval '2 days'), waitlist_limit = NULL
 WHERE id = pg_temp.uid(1, 1);
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(pg_temp.uid(92, 1));
DO $$
BEGIN
  PERFORM pg_temp.expect_eq(pg_temp.manager_read(), 'closed|null|1', '4 a past closing day reads closed');
END;
$$;

-- The closing moment it returns agrees with the gate: closed exactly when now() has passed it.
DO $$
BEGIN
  PERFORM pg_temp.expect_eq(
    (SELECT (s.waitlist_closes_at IS NOT NULL AND now() >= s.waitlist_closes_at)::text
       FROM public.get_show_waitlist_state_for_manager(pg_temp.uid(1, 1)) s),
    'true', '4 closes_at is in the past when the gate says closed');
END;
$$;
RESET ROLE;
UPDATE public.shows SET waitlist_close_date = (now() + interval '2 days') WHERE id = pg_temp.uid(1, 1);
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(pg_temp.uid(92, 1));
DO $$
BEGIN
  PERFORM pg_temp.expect_eq(
    (SELECT (s.waitlist_state = 'open' AND s.waitlist_closes_at > now())::text
       FROM public.get_show_waitlist_state_for_manager(pg_temp.uid(1, 1)) s),
    'true', '4 closes_at is ahead while the gate says open');
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. An outsider
-- ---------------------------------------------------------------------------
SELECT pg_temp.act_as(pg_temp.uid(92, 2));
DO $$
BEGIN
  PERFORM pg_temp.expect_eq(pg_temp.manager_read(), 'none', '5 someone who does not manage the show gets no rows');
END;
$$;
RESET ROLE;

ROLLBACK;
