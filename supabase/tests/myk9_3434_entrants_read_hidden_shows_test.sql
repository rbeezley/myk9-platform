-- MYK9-3434 behavioral contract: after a published show goes back to draft, someone with an entry,
-- wait list place or draw request on it still reads the show, its trial and its class. Nobody else
-- does, a never-published draft stays hidden from its own entrants, and anon reads neither.
-- All fixtures roll back.

BEGIN;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000000343401', 'MYK9-3434 Club');

-- Shows start published (the trigger stamps first_public_at); H goes back to draft below.
-- N is born a draft, so it has no stamp.
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES
  ('00000000-0000-0000-0000-000000343411', 'MYK9-3434 H', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000343401', 'published'),
  ('00000000-0000-0000-0000-000000343412', 'MYK9-3434 N', 'AKC', current_date + 10, current_date + 11, '00000000-0000-0000-0000-000000343401', 'draft');

INSERT INTO public.trials (id, show_id, name, date)
VALUES
  ('00000000-0000-0000-0000-000000343421', '00000000-0000-0000-0000-000000343411', 'MYK9-3434 trial', current_date + 10),
  ('00000000-0000-0000-0000-000000343422', '00000000-0000-0000-0000-000000343412', 'MYK9-3434 trial', current_date + 10);

INSERT INTO public.classes (id, trial_id, name)
VALUES
  ('00000000-0000-0000-0000-000000343431', '00000000-0000-0000-0000-000000343421', 'MYK9-3434 H class'),
  ('00000000-0000-0000-0000-000000343432', '00000000-0000-0000-0000-000000343422', 'MYK9-3434 N class');

-- 101 entered (handler), 102 owns the entered dog, 103 co-owns it, 104 waits, 105 is in the draw,
-- 106 has only a deleted entry, 107 entered nothing, 108 entered N only.
INSERT INTO public.people (id, first_name, last_name, email)
SELECT ('00000000-0000-0000-0000-000000343' || n)::uuid, 'MYK9-3434', n::text,
       'myk9-3434-' || n || '@example.test'
  FROM generate_series(101, 108) AS n;

-- The sign-up trigger links each account to its person by email.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT ('00000000-0000-0000-0000-000000343' || (n + 100))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'myk9-3434-' || n || '@example.test', '', now(), now(), now(), '{}', '{}', false, false, false
  FROM generate_series(101, 108) AS n;

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT ('00000000-0000-0000-0000-000000343' || n)::uuid,
       ('00000000-0000-0000-0000-000000343' || (n + 100))::uuid
  FROM generate_series(104, 105) AS n
ON CONFLICT (auth_user_id) DO NOTHING;

INSERT INTO public.dogs (id, name, call_name, breed, owner_id, co_owner_id)
VALUES
  ('00000000-0000-0000-0000-000000343501', 'Owned', 'Owned', 'Beagle', '00000000-0000-0000-0000-000000343102', '00000000-0000-0000-0000-000000343103'),
  ('00000000-0000-0000-0000-000000343504', 'Waiting', 'Waiting', 'Beagle', '00000000-0000-0000-0000-000000343104', NULL),
  ('00000000-0000-0000-0000-000000343505', 'Drawn', 'Drawn', 'Beagle', '00000000-0000-0000-0000-000000343105', NULL),
  ('00000000-0000-0000-0000-000000343506', 'Deleted', 'Deleted', 'Beagle', '00000000-0000-0000-0000-000000343106', NULL),
  ('00000000-0000-0000-0000-000000343508', 'Never', 'Never', 'Beagle', '00000000-0000-0000-0000-000000343108', NULL);

INSERT INTO public.dog_registrations (dog_id, organization, registration_number)
SELECT d.id, 'AKC', 'MYK9-3434-' || right(d.id::text, 3)
  FROM public.dogs d WHERE d.id::text LIKE '00000000-0000-0000-0000-000000343%';

INSERT INTO public.entries (id, dog_id, class_id, trial_id, show_id, handler_id, entry_status, deleted_at)
VALUES
  ('00000000-0000-0000-0000-000000343601', '00000000-0000-0000-0000-000000343501', '00000000-0000-0000-0000-000000343431', '00000000-0000-0000-0000-000000343421', '00000000-0000-0000-0000-000000343411', '00000000-0000-0000-0000-000000343101', 'confirmed', NULL),
  ('00000000-0000-0000-0000-000000343606', '00000000-0000-0000-0000-000000343506', '00000000-0000-0000-0000-000000343431', '00000000-0000-0000-0000-000000343421', '00000000-0000-0000-0000-000000343411', '00000000-0000-0000-0000-000000343106', 'confirmed', now()),
  ('00000000-0000-0000-0000-000000343608', '00000000-0000-0000-0000-000000343508', '00000000-0000-0000-0000-000000343432', '00000000-0000-0000-0000-000000343422', '00000000-0000-0000-0000-000000343412', '00000000-0000-0000-0000-000000343108', 'confirmed', NULL);

INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, status)
SELECT '00000000-0000-0000-0000-000000343431', ep.id, '00000000-0000-0000-0000-000000343504', 1, 'waiting'
  FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = '00000000-0000-0000-0000-000000343204';

INSERT INTO public.entry_draw_requests (show_id, class_id, exhibitor_id, dog_id, joined_via, status)
SELECT '00000000-0000-0000-0000-000000343411', '00000000-0000-0000-0000-000000343431', ep.id, '00000000-0000-0000-0000-000000343505', 'online', 'requested'
  FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = '00000000-0000-0000-0000-000000343205';

UPDATE public.shows SET status = 'draft' WHERE id = '00000000-0000-0000-0000-000000343411';

-- What the signed-in caller reads, as "shows/trials/classes" counts for one show.
CREATE FUNCTION pg_temp.visible(p_show uuid) RETURNS text
LANGUAGE sql SECURITY INVOKER AS $$
  SELECT (SELECT count(*) FROM public.shows WHERE id = p_show)::text || '/'
      || (SELECT count(*) FROM public.trials WHERE show_id = p_show)::text || '/'
      || (SELECT count(*) FROM public.classes c WHERE c.id IN (
            '00000000-0000-0000-0000-000000343431', '00000000-0000-0000-0000-000000343432')
          AND c.trial_id = CASE WHEN p_show = '00000000-0000-0000-0000-000000343411'
            THEN '00000000-0000-0000-0000-000000343421'::uuid
            ELSE '00000000-0000-0000-0000-000000343422'::uuid END)::text
$$;

SET LOCAL ROLE authenticated;
DO $$
DECLARE
  f record;
  auth_id text;
  got text;
BEGIN
  FOR f IN
    SELECT * FROM (VALUES
      (101, '343411', '1/1/1', 'handler'),
      (102, '343411', '1/1/1', 'owner'),
      (103, '343411', '1/1/1', 'co-owner'),
      (104, '343411', '1/1/1', 'wait list'),
      (105, '343411', '1/1/1', 'draw'),
      (106, '343411', '0/0/0', 'deleted entry'),
      (107, '343411', '0/0/0', 'no entry'),
      (108, '343411', '0/0/0', 'entrant of another show'),
      (108, '343412', '0/0/0', 'entrant of a never-published draft')
    ) AS v(person, show_suffix, expected, who)
  LOOP
    auth_id := '00000000-0000-0000-0000-000000343' || (f.person + 100);
    PERFORM set_config('request.jwt.claim.sub', auth_id, true);
    PERFORM set_config('request.jwt.claims',
      jsonb_build_object('sub', auth_id, 'role', 'authenticated')::text, true);
    got := pg_temp.visible(('00000000-0000-0000-0000-000000' || f.show_suffix)::uuid);
    IF got IS DISTINCT FROM f.expected THEN
      RAISE EXCEPTION 'FAIL %: expected %, got %', f.who, f.expected, got;
    END IF;
    RAISE NOTICE 'PASS % reads %', f.who, got;
  END LOOP;
END;
$$;
RESET ROLE;

-- A withdrawn draw request (void, never drawn) no longer counts.
UPDATE public.entry_draw_requests SET status = 'void'
 WHERE show_id = '00000000-0000-0000-0000-000000343411';
-- No new self-service entry, wait list place or draw request on the hidden show, by an entrant or
-- anyone else who is not its staff. An upsert of an existing entry is still an update.
DO $$
DECLARE
  attempt record;
  got_hint text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000343205', true);
  PERFORM set_config('request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-000000343205","role":"authenticated"}', true);
  IF EXISTS (SELECT 1 FROM private.get_my_entered_hidden_show_ids()) THEN
    RAISE EXCEPTION 'FAIL a withdrawn draw request still opens the hidden show';
  END IF;
  RAISE NOTICE 'PASS withdrawn draw request reads nothing';

  FOR attempt IN
    SELECT * FROM (VALUES
      ('entry', $q$INSERT INTO public.entries (id, dog_id, class_id, trial_id, show_id, handler_id, entry_status)
        VALUES ('00000000-0000-0000-0000-000000343609', '00000000-0000-0000-0000-000000343505', '00000000-0000-0000-0000-000000343431', '00000000-0000-0000-0000-000000343421', '00000000-0000-0000-0000-000000343411', '00000000-0000-0000-0000-000000343105', 'submitted')$q$),
      ('wait list place', $q$INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, status)
        SELECT '00000000-0000-0000-0000-000000343431', ep.id, '00000000-0000-0000-0000-000000343505', 2, 'waiting'
          FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = '00000000-0000-0000-0000-000000343205'$q$),
      ('draw request', $q$INSERT INTO public.entry_draw_requests (show_id, class_id, exhibitor_id, dog_id, joined_via, status)
        SELECT '00000000-0000-0000-0000-000000343411', '00000000-0000-0000-0000-000000343431', ep.id, '00000000-0000-0000-0000-000000343505', 'online', 'requested'
          FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = '00000000-0000-0000-0000-000000343205'$q$)
    ) AS v(what, stmt)
  LOOP
    got_hint := NULL;
    BEGIN
      EXECUTE attempt.stmt;
    EXCEPTION WHEN check_violation THEN
      GET STACKED DIAGNOSTICS got_hint = PG_EXCEPTION_HINT;
    END;
    IF got_hint IS DISTINCT FROM 'show_not_published' THEN
      RAISE EXCEPTION 'FAIL new % on a hidden show was not refused (hint %)', attempt.what, got_hint;
    END IF;
    RAISE NOTICE 'PASS new % is refused', attempt.what;
  END LOOP;

  INSERT INTO public.entries (id, dog_id, class_id, trial_id, show_id, handler_id, entry_status)
  VALUES ('00000000-0000-0000-0000-000000343601', '00000000-0000-0000-0000-000000343501', '00000000-0000-0000-0000-000000343431', '00000000-0000-0000-0000-000000343421', '00000000-0000-0000-0000-000000343411', '00000000-0000-0000-0000-000000343101', 'confirmed')
  ON CONFLICT (id) DO NOTHING;
  RAISE NOTICE 'PASS an upsert of an existing entry is not refused';
END;
$$;

SET LOCAL ROLE anon;
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
  IF EXISTS (SELECT 1 FROM public.shows WHERE id::text LIKE '00000000-0000-0000-0000-000000343%') THEN
    RAISE EXCEPTION 'FAIL anon reads a hidden show';
  END IF;
  RAISE NOTICE 'PASS anon reads neither show';
END;
$$;
RESET ROLE;

DO $$
BEGIN
  IF has_function_privilege('anon', 'private.get_my_entered_hidden_show_ids()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon can execute get_my_entered_hidden_show_ids()';
  END IF;
  RAISE NOTICE 'PASS anon cannot execute the helper';
END;
$$;

ROLLBACK;
