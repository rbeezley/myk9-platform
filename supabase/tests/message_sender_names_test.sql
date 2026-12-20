-- get_message_sender_names (MYK9-3245): an exhibitor must see the secretary's name on replies
-- WITHOUT gaining any read access to people rows.
--
-- Asserts: the participant and the show's secretary get both senders' names for their own
-- thread; another exhibitor, another club's secretary and a user with no thread get zero rows
-- (not an error) for it; mixed thread lists return only the readable threads' senders; the
-- exhibitor still cannot SELECT the secretary's people row; anon is refused by the grant.
-- All fixtures roll back.

BEGIN;

-- ---------------------------------------------------------------------------
-- Fixtures. Two clubs, each with its own secretary and show. Club B's show
-- carries a private thread the club A secretary must never read.
-- ---------------------------------------------------------------------------
INSERT INTO public.clubs (id, name)
VALUES
  ('00000000-0000-0000-0000-00000000aa01', 'Message Isolation Club A'),
  ('00000000-0000-0000-0000-00000000bb01', 'Message Isolation Club B');

-- Order and shape here are dictated by `handle_new_user()`, the trigger on
-- auth.users. It adopts an existing person by matching `LOWER(email)` where
-- `auth_user_id IS NULL`; anything else and it INSERTS a fresh people row carrying
-- the new auth id, which then collides with `people_auth_user_id_key UNIQUE
-- (auth_user_id)`. So people come FIRST, carrying an email and a null auth link, and
-- the trigger fills the link in. Setting `people.auth_user_id` directly looks
-- equivalent and is not -- `people.auth_user_id` has no FK, so nothing objects until
-- the trigger fires.
INSERT INTO public.people (id, first_name, last_name, email, auth_user_id)
VALUES
  ('00000000-0000-0000-0000-00000000aa11', 'Msg', 'Secretary A',
   'msg-secretary-a@example.test', NULL),
  ('00000000-0000-0000-0000-00000000bb11', 'Msg', 'Secretary B',
   'msg-secretary-b@example.test', NULL),
  ('00000000-0000-0000-0000-00000000ee11', 'Msg', 'Exhibitor One',
   'msg-exhibitor-one@example.test', NULL),
  ('00000000-0000-0000-0000-00000000ee12', 'Msg', 'Exhibitor Two',
   'msg-exhibitor-two@example.test', NULL);

-- `show_message_threads.participant_id` and `show_messages.sender_id` are FKs to
-- auth.users, so these identities must exist before any thread or message is inserted.
INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data, is_super_admin, is_sso_user, is_anonymous)
VALUES
  ('00000000-0000-0000-0000-00000000aa21','00000000-0000-0000-0000-000000000000','authenticated',
   'authenticated','msg-secretary-a@example.test','', now(), now(), now(), '{}','{}', false, false, false),
  ('00000000-0000-0000-0000-00000000bb21','00000000-0000-0000-0000-000000000000','authenticated',
   'authenticated','msg-secretary-b@example.test','', now(), now(), now(), '{}','{}', false, false, false),
  ('00000000-0000-0000-0000-00000000ee21','00000000-0000-0000-0000-000000000000','authenticated',
   'authenticated','msg-exhibitor-one@example.test','', now(), now(), now(), '{}','{}', false, false, false),
  ('00000000-0000-0000-0000-00000000ee22','00000000-0000-0000-0000-000000000000','authenticated',
   'authenticated','msg-exhibitor-two@example.test','', now(), now(), now(), '{}','{}', false, false, false);

-- Guard the assumption the rest of the file rests on: if the trigger ever stops
-- adopting by email, every identity below would silently belong to a different person.
DO $adopt$
BEGIN
  IF (SELECT auth_user_id FROM public.people WHERE id = '00000000-0000-0000-0000-00000000aa11')
     IS DISTINCT FROM '00000000-0000-0000-0000-00000000aa21'::uuid THEN
    RAISE EXCEPTION 'FAIL handle_new_user did not adopt the seeded person by email';
  END IF;
END $adopt$;

INSERT INTO public.club_members (club_id, person_id, membership_status)
VALUES
  ('00000000-0000-0000-0000-00000000aa01', '00000000-0000-0000-0000-00000000aa11', 'active'),
  ('00000000-0000-0000-0000-00000000bb01', '00000000-0000-0000-0000-00000000bb11', 'active');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-00000000aa11', id, '00000000-0000-0000-0000-00000000aa01', true,
       '00000000-0000-0000-0000-00000000aa21'
FROM public.roles WHERE name = 'secretary';

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-00000000bb11', id, '00000000-0000-0000-0000-00000000bb01', true,
       '00000000-0000-0000-0000-00000000bb21'
FROM public.roles WHERE name = 'secretary';

INSERT INTO public.shows (id, name, organization, start_date, end_date, status, club_id)
VALUES
  ('00000000-0000-0000-0000-00000000aa02', 'Club A Show', 'AKC', now(), now(), 'published',
   '00000000-0000-0000-0000-00000000aa01'),
  ('00000000-0000-0000-0000-00000000bb02', 'Club B Show', 'AKC', now(), now(), 'published',
   '00000000-0000-0000-0000-00000000bb01');

INSERT INTO public.show_message_threads (id, show_id, participant_id)
VALUES
  ('00000000-0000-0000-0000-00000000aa03', '00000000-0000-0000-0000-00000000aa02',
   '00000000-0000-0000-0000-00000000ee21'),
  ('00000000-0000-0000-0000-00000000bb03', '00000000-0000-0000-0000-00000000bb02',
   '00000000-0000-0000-0000-00000000ee22');

INSERT INTO public.show_messages (id, show_id, thread_id, sender_id, body)
VALUES
  ('00000000-0000-0000-0000-00000000aa04', '00000000-0000-0000-0000-00000000aa02',
   '00000000-0000-0000-0000-00000000aa03', '00000000-0000-0000-0000-00000000aa21',
   'CLUB A PRIVATE BODY'),
  ('00000000-0000-0000-0000-00000000bb04', '00000000-0000-0000-0000-00000000bb02',
   '00000000-0000-0000-0000-00000000bb03', '00000000-0000-0000-0000-00000000bb21',
   'CLUB B PRIVATE BODY'),
  ('00000000-0000-0000-0000-00000000aa05', '00000000-0000-0000-0000-00000000aa02',
   '00000000-0000-0000-0000-00000000aa03', '00000000-0000-0000-0000-00000000ee21',
   'Exhibitor reply');


DO $$
DECLARE
  sec_a uuid := '00000000-0000-0000-0000-00000000aa21';
  sec_b uuid := '00000000-0000-0000-0000-00000000bb21';
  exh_1 uuid := '00000000-0000-0000-0000-00000000ee21';
  exh_2 uuid := '00000000-0000-0000-0000-00000000ee22';
  thread_a uuid := '00000000-0000-0000-0000-00000000aa03';
  thread_b uuid := '00000000-0000-0000-0000-00000000bb03';
  names text[];
  n integer;
BEGIN
  SET LOCAL ROLE authenticated;

  -- 1. Exhibitor 1 reads their own thread: both the secretary and themselves are named.
  PERFORM set_config('request.jwt.claim.sub', exh_1::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', exh_1, 'role', 'authenticated')::text, true);
  SELECT array_agg(r.sender_name ORDER BY r.sender_name) INTO names
    FROM public.get_message_sender_names(ARRAY[thread_a]) r;
  IF names IS DISTINCT FROM ARRAY['Msg Exhibitor One', 'Msg Secretary A'] THEN
    RAISE EXCEPTION 'FAIL exhibitor did not get both names for own thread: %', names;
  END IF;

  -- 2. Still no direct read of the secretary's people row (no new access).
  SELECT count(*) INTO n FROM public.people WHERE auth_user_id = sec_a;
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL exhibitor can read the secretary people row directly (%)', n;
  END IF;

  -- 3. Another club's thread, alone or mixed with their own, adds nothing.
  SELECT count(*) INTO n FROM public.get_message_sender_names(ARRAY[thread_b]);
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL exhibitor 1 got names from another exhibitor thread (%)', n;
  END IF;
  SELECT array_agg(r.sender_name ORDER BY r.sender_name) INTO names
    FROM public.get_message_sender_names(ARRAY[thread_a, thread_b]) r;
  IF names IS DISTINCT FROM ARRAY['Msg Exhibitor One', 'Msg Secretary A'] THEN
    RAISE EXCEPTION 'FAIL mixed thread list leaked a name: %', names;
  END IF;

  -- 4. Exhibitor 2 cannot name the senders of exhibitor 1's thread.
  PERFORM set_config('request.jwt.claim.sub', exh_2::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', exh_2, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO n FROM public.get_message_sender_names(ARRAY[thread_a]);
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL exhibitor 2 got names from exhibitor 1 thread (%)', n;
  END IF;

  -- 5. Secretary A names the senders of their own show's thread, and nothing of club B's.
  PERFORM set_config('request.jwt.claim.sub', sec_a::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', sec_a, 'role', 'authenticated')::text, true);
  SELECT array_agg(r.sender_name ORDER BY r.sender_name) INTO names
    FROM public.get_message_sender_names(ARRAY[thread_a, thread_b]) r;
  IF names IS DISTINCT FROM ARRAY['Msg Exhibitor One', 'Msg Secretary A'] THEN
    RAISE EXCEPTION 'FAIL secretary A names are wrong or cross the club boundary: %', names;
  END IF;
  SELECT count(*) INTO n FROM public.get_message_sender_names(ARRAY[thread_b]);
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL secretary A got club B names (%)', n;
  END IF;

  -- 6. Secretary B cannot name club A's senders.
  PERFORM set_config('request.jwt.claim.sub', sec_b::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', sec_b, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO n FROM public.get_message_sender_names(ARRAY[thread_a]);
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL secretary B got club A names (%)', n;
  END IF;

  -- 7. A signed-in user with no thread, and a null / empty list, get zero rows.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000cc99', true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', '00000000-0000-0000-0000-00000000cc99', 'role', 'authenticated')::text, true);
  SELECT count(*) INTO n FROM public.get_message_sender_names(ARRAY[thread_a, thread_b]);
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL unrelated user got names (%)', n;
  END IF;
  SELECT count(*) INTO n FROM public.get_message_sender_names(NULL);
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL null thread list returned rows (%)', n;
  END IF;

  RAISE NOTICE 'PASS get_message_sender_names names only senders in threads the caller may read';
END;
$$;

-- 8. Guests are refused by the grant, not by the body.
RESET ROLE;
SET LOCAL ROLE anon;

DO $$
BEGIN
  BEGIN
    PERFORM public.get_message_sender_names(
      ARRAY['00000000-0000-0000-0000-00000000aa03'::uuid]);
    RAISE EXCEPTION 'FAIL anon executed get_message_sender_names';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  RAISE NOTICE 'PASS anon cannot execute get_message_sender_names';
END;
$$;

RESET ROLE;
ROLLBACK;
