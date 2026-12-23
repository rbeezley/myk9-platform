-- MYK9-2650: replace_show_committee saves a show's Event Committee in one transaction.
--   1. "Change for this show": club members by position and name, plus a typed name, in the
--      draft's order; linked members keep person_id; a second copy is refused (P0001)
--   2. replace: kept rows keep their ids and are re-numbered, a missing row is removed, a new
--      linked member is added
--   3. a failed save writes nothing: a duplicate name (23505), a row someone else removed
--      (P0002), a club member whose name no longer matches (P0002), a malformed list (22023)
--   4. "use the club's committee" (NULL) drops the show's rows and the club's list prints again
--   5. another show of the same club keeps its own list through a replace and a clear
--   6. RLS/authorization: a club member and another club's admin get 42501 and change nothing;
--      the club admin may save; anon has no EXECUTE
-- Every FAIL raises SQLSTATE MYK9F, so a handler for an expected refusal (P0001, P0002, 22023)
-- can never swallow a failed assertion. All fixtures roll back.

BEGIN;

INSERT INTO public.clubs (id, name)
VALUES
  ('00000000-0000-0000-0000-000000265001', 'Replace Committee Club'),
  ('00000000-0000-0000-0000-000000265002', 'Replace Committee Other Club');
-- MYK9-3411: staff read the shared people/dog directory only for an approved club.
UPDATE public.clubs SET authorized_at = now() WHERE id IN ('00000000-0000-0000-0000-000000265001', '00000000-0000-0000-0000-000000265002');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES
  ('00000000-0000-0000-0000-000000265003', 'Replace Committee Show', 'Replace Committee Club',
   CURRENT_DATE + 30, CURRENT_DATE + 31, '00000000-0000-0000-0000-000000265001', 'published'),
  ('00000000-0000-0000-0000-000000265004', 'Replace Committee Other Show', 'Replace Committee Club',
   CURRENT_DATE + 60, CURRENT_DATE + 61, '00000000-0000-0000-0000-000000265001', 'published');

-- People go in before auth.users so handle_new_user adopts each one by email.
INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  ('00000000-0000-0000-0000-000000265011', 'Rep', 'Admin', 'myk9-2650-admin@example.test'),
  ('00000000-0000-0000-0000-000000265012', 'Rep', 'OtherAdmin', 'myk9-2650-other@example.test'),
  ('00000000-0000-0000-0000-000000265013', 'Rep', 'Member', 'myk9-2650-member@example.test'),
  ('00000000-0000-0000-0000-000000265016', 'Rep', 'Secretary', 'myk9-2650-secretary@example.test'),
  ('00000000-0000-0000-0000-000000265014', 'Linda', 'Linked', 'linda-2650@example.test'),
  ('00000000-0000-0000-0000-000000265017', 'Olive', 'Override', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT v.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       v.email, '', now(), now(), now(), '{}', '{}', false, false, false
FROM (VALUES
  ('00000000-0000-0000-0000-000000265601', 'myk9-2650-admin@example.test'),
  ('00000000-0000-0000-0000-000000265602', 'myk9-2650-other@example.test'),
  ('00000000-0000-0000-0000-000000265603', 'myk9-2650-member@example.test'),
  ('00000000-0000-0000-0000-000000265604', 'myk9-2650-secretary@example.test')
) AS v(id, email);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.people
    WHERE id IN ('00000000-0000-0000-0000-000000265011', '00000000-0000-0000-0000-000000265012',
                 '00000000-0000-0000-0000-000000265013', '00000000-0000-0000-0000-000000265016')
      AND auth_user_id IS NULL
  ) THEN
    RAISE EXCEPTION 'FIXTURE handle_new_user did not adopt the seeded people by email';
  END IF;
END;
$$;

INSERT INTO public.club_members (club_id, person_id, membership_status)
VALUES ('00000000-0000-0000-0000-000000265001', '00000000-0000-0000-0000-000000265013', 'active');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT fixture.person_id, r.id, fixture.club_id, true, fixture.auth_id
FROM (
  VALUES
    ('00000000-0000-0000-0000-000000265011'::uuid, '00000000-0000-0000-0000-000000265601'::uuid,
     '00000000-0000-0000-0000-000000265001'::uuid, 'club_admin'),
    ('00000000-0000-0000-0000-000000265012'::uuid, '00000000-0000-0000-0000-000000265602'::uuid,
     '00000000-0000-0000-0000-000000265002'::uuid, 'club_admin'),
    ('00000000-0000-0000-0000-000000265016'::uuid, '00000000-0000-0000-0000-000000265604'::uuid,
     '00000000-0000-0000-0000-000000265001'::uuid, 'secretary')
) AS fixture(person_id, auth_id, club_id, role_name)
JOIN public.roles r ON r.name = fixture.role_name;

-- The club's list as get_show_committee prints it: Linda Linked (0), Sam Typed (1).
INSERT INTO public.club_committee_members (club_id, person_id, display_name, sort_order)
VALUES
  ('00000000-0000-0000-0000-000000265001', '00000000-0000-0000-0000-000000265014', NULL, 1),
  ('00000000-0000-0000-0000-000000265001', NULL, 'Sam Typed', 2);

-- The other show's own list, which no call below may touch.
INSERT INTO public.show_committee_members (show_id, display_name, sort_order)
VALUES ('00000000-0000-0000-0000-000000265004', 'Other Show Member', 0);

-- The show's own list as "name:sort_order,..." in order, read as the postgres owner.
CREATE FUNCTION pg_temp.show_list() RETURNS text LANGUAGE sql AS $$
  SELECT COALESCE(string_agg(
    COALESCE(NULLIF(btrim(concat_ws(' ', pe.first_name, pe.last_name)), ''), m.display_name)
      || ':' || m.sort_order,
    ',' ORDER BY m.sort_order, m.created_at, m.id), '')
  FROM public.show_committee_members m
  LEFT JOIN public.people pe ON pe.id = m.person_id
  WHERE m.show_id = '00000000-0000-0000-0000-000000265003';
$$;
GRANT EXECUTE ON FUNCTION pg_temp.show_list() TO authenticated;

-- 1. The secretary copies the club's list with edits: Sam first, a typed name, then Linda.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000265604', true);

DO $$
DECLARE
  shw constant uuid := '00000000-0000-0000-0000-000000265003';
  n integer;
BEGIN
  n := public.replace_show_committee(
    shw,
    '[{"club_position": 1, "name": "Sam Typed"}, {"display_name": " Kim Typed "},
      {"club_position": 0, "name": "Linda Linked"}]'::jsonb,
    true
  );
  IF n <> 3 THEN
    RAISE EXCEPTION 'FAIL the copy returned % rows, expected 3', n USING ERRCODE = 'MYK9F';
  END IF;
  IF pg_temp.show_list() IS DISTINCT FROM 'Sam Typed:0,Kim Typed:1,Linda Linked:2' THEN
    RAISE EXCEPTION 'FAIL the copied list is %', pg_temp.show_list() USING ERRCODE = 'MYK9F';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.show_committee_members
    WHERE show_id = shw AND person_id = '00000000-0000-0000-0000-000000265014'
      AND display_name IS NULL
  ) THEN
    RAISE EXCEPTION 'FAIL the linked club member lost their person_id' USING ERRCODE = 'MYK9F';
  END IF;

  BEGIN
    PERFORM public.replace_show_committee(
      shw, '[{"club_position": 0, "name": "Linda Linked"}]'::jsonb, true);
    RAISE EXCEPTION 'FAIL a second copy from the club was accepted' USING ERRCODE = 'MYK9F';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN NULL;
  END;
  IF pg_temp.show_list() IS DISTINCT FROM 'Sam Typed:0,Kim Typed:1,Linda Linked:2' THEN
    RAISE EXCEPTION 'FAIL a refused copy changed the list to %', pg_temp.show_list() USING ERRCODE = 'MYK9F';
  END IF;
  RAISE NOTICE 'PASS the club copy keeps order, person_id and typed names; a second copy is refused';
END;
$$;

-- 2. Reorder, remove and add in one call: Linda first, Olive (linked) added, Kim removed.
DO $$
DECLARE
  shw constant uuid := '00000000-0000-0000-0000-000000265003';
  linda uuid;
  sam uuid;
BEGIN
  SELECT id INTO linda FROM public.show_committee_members
  WHERE show_id = shw AND person_id = '00000000-0000-0000-0000-000000265014';
  SELECT id INTO sam FROM public.show_committee_members
  WHERE show_id = shw AND display_name = 'Sam Typed';

  PERFORM public.replace_show_committee(
    shw,
    jsonb_build_array(
      jsonb_build_object('id', linda),
      jsonb_build_object('person_id', '00000000-0000-0000-0000-000000265017'),
      jsonb_build_object('id', sam)
    )
  );
  IF pg_temp.show_list() IS DISTINCT FROM 'Linda Linked:0,Olive Override:1,Sam Typed:2' THEN
    RAISE EXCEPTION 'FAIL the replaced list is %', pg_temp.show_list() USING ERRCODE = 'MYK9F';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.show_committee_members WHERE id = linda AND sort_order = 0)
     OR NOT EXISTS (SELECT 1 FROM public.show_committee_members WHERE id = sam AND sort_order = 2)
  THEN
    RAISE EXCEPTION 'FAIL a kept member did not keep its row' USING ERRCODE = 'MYK9F';
  END IF;
  RAISE NOTICE 'PASS one call reorders, removes and adds, keeping the kept rows';
END;
$$;

-- 3. A failed save writes nothing.
DO $$
DECLARE
  shw constant uuid := '00000000-0000-0000-0000-000000265003';
  before text := pg_temp.show_list();
  linda uuid;
BEGIN
  SELECT id INTO linda FROM public.show_committee_members
  WHERE show_id = shw AND person_id = '00000000-0000-0000-0000-000000265014';

  -- The last element fails after the delete and the first insert have run.
  BEGIN
    PERFORM public.replace_show_committee(
      shw,
      jsonb_build_array(
        jsonb_build_object('id', linda),
        jsonb_build_object('display_name', 'New One'),
        jsonb_build_object('display_name', 'new one')
      )
    );
    RAISE EXCEPTION 'FAIL the same typed name twice was accepted' USING ERRCODE = 'MYK9F';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  IF pg_temp.show_list() IS DISTINCT FROM before THEN
    RAISE EXCEPTION 'FAIL a failed save left % (was %)', pg_temp.show_list(), before USING ERRCODE = 'MYK9F';
  END IF;

  BEGIN
    PERFORM public.replace_show_committee(
      shw,
      jsonb_build_array(
        jsonb_build_object('id', linda),
        jsonb_build_object('id', '00000000-0000-0000-0000-000000265999')
      )
    );
    RAISE EXCEPTION 'FAIL a row that is not the show''s was accepted' USING ERRCODE = 'MYK9F';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL;
  END;

  BEGIN
    PERFORM public.replace_show_committee(
      shw, '[{"club_position": 0, "name": "Linda Linked"}]'::jsonb, false);
    RAISE EXCEPTION 'FAIL club_position was accepted outside a copy' USING ERRCODE = 'MYK9F';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;

  BEGIN
    PERFORM public.replace_show_committee(shw, '[{"display_name": "A", "id": "x"}]'::jsonb);
    RAISE EXCEPTION 'FAIL an element naming two kinds was accepted' USING ERRCODE = 'MYK9F';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;

  BEGIN
    PERFORM public.replace_show_committee(shw, '{"display_name": "A"}'::jsonb);
    RAISE EXCEPTION 'FAIL a non-array list was accepted' USING ERRCODE = 'MYK9F';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;

  IF pg_temp.show_list() IS DISTINCT FROM before THEN
    RAISE EXCEPTION 'FAIL a refused save left % (was %)', pg_temp.show_list(), before USING ERRCODE = 'MYK9F';
  END IF;
  RAISE NOTICE 'PASS a failed or refused save leaves the list exactly as it was';
END;
$$;

-- 6. RLS: a plain club member and another club's admin cannot save; nothing changes.
DO $$
DECLARE
  shw constant uuid := '00000000-0000-0000-0000-000000265003';
  who text;
BEGIN
  FOREACH who IN ARRAY ARRAY['00000000-0000-0000-0000-000000265603',
                             '00000000-0000-0000-0000-000000265602'] LOOP
    PERFORM set_config('request.jwt.claim.sub', who, true);
    BEGIN
      PERFORM public.replace_show_committee(shw, NULL);
      RAISE EXCEPTION 'FAIL % cleared a committee of a show they do not manage', who USING ERRCODE = 'MYK9F';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      PERFORM public.replace_show_committee(shw, '[{"display_name": "Intruder"}]'::jsonb);
      RAISE EXCEPTION 'FAIL % replaced a committee of a show they do not manage', who USING ERRCODE = 'MYK9F';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000265604', true);
  RAISE NOTICE 'PASS a non-manager gets 42501 from replace_show_committee';
END;
$$;

RESET ROLE;
DO $$
BEGIN
  IF pg_temp.show_list() IS DISTINCT FROM 'Linda Linked:0,Olive Override:1,Sam Typed:2' THEN
    RAISE EXCEPTION 'FAIL a refused non-manager call changed the list to %', pg_temp.show_list() USING ERRCODE = 'MYK9F';
  END IF;
  IF has_function_privilege('anon', 'public.replace_show_committee(uuid, jsonb, boolean)', 'EXECUTE')
  THEN
    RAISE EXCEPTION 'FAIL anon can execute replace_show_committee' USING ERRCODE = 'MYK9F';
  END IF;
  RAISE NOTICE 'PASS non-manager calls changed nothing; anon has no EXECUTE';
END;
$$;

-- 4. The club admin chooses "use the club's committee": the club's list prints again.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000265601', true);

DO $$
DECLARE
  shw constant uuid := '00000000-0000-0000-0000-000000265003';
  names text;
BEGIN
  IF public.replace_show_committee(shw, NULL) <> 0 THEN
    RAISE EXCEPTION 'FAIL "use the club''s committee" did not return 0' USING ERRCODE = 'MYK9F';
  END IF;
  IF pg_temp.show_list() <> '' THEN
    RAISE EXCEPTION 'FAIL the show still has rows: %', pg_temp.show_list() USING ERRCODE = 'MYK9F';
  END IF;
  SELECT string_agg(c.name, ',' ORDER BY c.sort_order) INTO names
  FROM public.get_show_committee(shw) c;
  IF names IS DISTINCT FROM 'Linda Linked,Sam Typed' THEN
    RAISE EXCEPTION 'FAIL the club list did not print again: %', names USING ERRCODE = 'MYK9F';
  END IF;

  -- A copy whose club member no longer has that name is refused, and writes nothing.
  BEGIN
    PERFORM public.replace_show_committee(
      shw, '[{"display_name": "Kim"}, {"club_position": 1, "name": "Someone Else"}]'::jsonb, true);
    RAISE EXCEPTION 'FAIL a copy with a stale club name was accepted' USING ERRCODE = 'MYK9F';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL;
  END;
  IF pg_temp.show_list() <> '' THEN
    RAISE EXCEPTION 'FAIL a refused copy left rows: %', pg_temp.show_list() USING ERRCODE = 'MYK9F';
  END IF;
  RAISE NOTICE 'PASS "use the club''s committee" drops the show list; a stale copy is refused';
END;
$$;

-- 5. The other show's list survived the replacements and the clear above.
RESET ROLE;
DO $$
BEGIN
  IF (SELECT string_agg(display_name || ':' || sort_order, ',')
      FROM public.show_committee_members
      WHERE show_id = '00000000-0000-0000-0000-000000265004') IS DISTINCT FROM 'Other Show Member:0'
  THEN
    RAISE EXCEPTION 'FAIL replacing or clearing one show touched another show''s committee' USING ERRCODE = 'MYK9F';
  END IF;
  RAISE NOTICE 'PASS another show''s committee is untouched by a replace and a clear';
END;
$$;

ROLLBACK;
