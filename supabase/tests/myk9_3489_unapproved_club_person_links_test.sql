-- MYK9-3489: an unapproved club cannot put a person it did not add on its role, member or
-- officer lists unless they asked. An approved club is the positive control.

BEGIN;

INSERT INTO public.roles (name, description, is_system) VALUES
  ('secretary', 'MYK9-3489 fixture', true),
  ('club_admin', 'MYK9-3489 fixture', true),
  ('judge', 'MYK9-3489 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name, authorized_at) VALUES
  ('00000000-0000-0000-0000-000003489c01', 'MYK9-3489 New Club', NULL),
  ('00000000-0000-0000-0000-000003489c02', 'MYK9-3489 Approved Club', now());

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status) VALUES
  ('00000000-0000-0000-0000-000003489d01', 'MYK9-3489 Draft', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000003489c01', 'draft'),
  ('00000000-0000-0000-0000-000003489d02', 'MYK9-3489 Approved Draft', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000003489c02', 'draft');

INSERT INTO public.people (id, first_name, last_name, email) VALUES
  ('00000000-0000-0000-0000-000003489b01', 'MYK9-3489', 'Founder',  'myk9-3489-founder@example.test'),
  ('00000000-0000-0000-0000-000003489b02', 'MYK9-3489', 'Approved', 'myk9-3489-approved@example.test'),
  ('00000000-0000-0000-0000-000003489b03', 'MYK9-3489', 'Other',    'myk9-3489-other@example.test');
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous, last_sign_in_at
)
SELECT v.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       v.email, '', now(), now(), now(), '{}', '{}', false, false, false, now()
FROM (VALUES
  ('00000000-0000-0000-0000-000003489a01', 'myk9-3489-founder@example.test'),
  ('00000000-0000-0000-0000-000003489a02', 'myk9-3489-approved@example.test'),
  ('00000000-0000-0000-0000-000003489a03', 'myk9-3489-other@example.test')
) AS v(id, email);

UPDATE public.people p SET auth_user_id = f.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000003489b01'::uuid, '00000000-0000-0000-0000-000003489a01'::uuid),
  ('00000000-0000-0000-0000-000003489b02'::uuid, '00000000-0000-0000-0000-000003489a02'::uuid),
  ('00000000-0000-0000-0000-000003489b03'::uuid, '00000000-0000-0000-0000-000003489a03'::uuid)
) AS f(person_id, auth_id)
WHERE p.id = f.person_id;

-- A person the founder typed in (no account yet).
INSERT INTO public.people (id, first_name, last_name, email, created_by) VALUES
  ('00000000-0000-0000-0000-000003489b11', 'MYK9-3489', 'MailIn', 'myk9-3489-mailin@example.test',
   '00000000-0000-0000-0000-000003489a01');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT g.person_id, r.id, g.club_id, true, g.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000003489b01'::uuid, '00000000-0000-0000-0000-000003489c01'::uuid,
   '00000000-0000-0000-0000-000003489a01'::uuid),
  ('00000000-0000-0000-0000-000003489b02'::uuid, '00000000-0000-0000-0000-000003489c02'::uuid,
   '00000000-0000-0000-0000-000003489a02'::uuid)
) AS g(person_id, club_id, auth_id)
CROSS JOIN public.roles r
WHERE r.name IN ('club_admin', 'secretary');

-- Someone else with an account (never asked), one who asked to join, one who asked for a role.
INSERT INTO public.people (id, first_name, last_name, email) VALUES
  ('00000000-0000-0000-0000-000003489b04', 'MYK9-3489', 'Joiner', 'myk9-3489-joiner@example.test'),
  ('00000000-0000-0000-0000-000003489b05', 'MYK9-3489', 'Asker',  'myk9-3489-asker@example.test'),
  ('00000000-0000-0000-0000-000003489b06', 'MYK9-3489', 'Boss',   'myk9-3489-boss@example.test');
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous, last_sign_in_at
)
SELECT v.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       v.email, '', now(), now(), now(), '{}', '{}', false, false, false, now()
FROM (VALUES
  ('00000000-0000-0000-0000-000003489a04', 'myk9-3489-joiner@example.test'),
  ('00000000-0000-0000-0000-000003489a05', 'myk9-3489-asker@example.test'),
  ('00000000-0000-0000-0000-000003489a06', 'myk9-3489-boss@example.test')
) AS v(id, email);
UPDATE public.people p SET auth_user_id = f.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000003489b04'::uuid, '00000000-0000-0000-0000-000003489a04'::uuid),
  ('00000000-0000-0000-0000-000003489b05'::uuid, '00000000-0000-0000-0000-000003489a05'::uuid),
  ('00000000-0000-0000-0000-000003489b06'::uuid, '00000000-0000-0000-0000-000003489a06'::uuid)
) AS f(person_id, auth_id)
WHERE p.id = f.person_id;

INSERT INTO public.club_membership_requests (auth_user_id, club_id, person_id, status) VALUES
  ('00000000-0000-0000-0000-000003489a04', '00000000-0000-0000-0000-000003489c01',
   '00000000-0000-0000-0000-000003489b04', 'pending');
INSERT INTO public.role_requests (auth_user_id, person_id, requested_role, requested_scope, club_id, requester_note) VALUES
  ('00000000-0000-0000-0000-000003489a05', '00000000-0000-0000-0000-000003489b05', 'secretary', 'club',
   '00000000-0000-0000-0000-000003489c01', 'fixture'),
  ('00000000-0000-0000-0000-000003489a06', '00000000-0000-0000-0000-000003489b06', 'club_admin', 'club',
   '00000000-0000-0000-0000-000003489c01', 'fixture');

-- Runs one statement as the current role and reports whether it was refused for authority.
CREATE FUNCTION pg_temp.refused(p_sql text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN false;
EXCEPTION WHEN insufficient_privilege THEN
  RETURN true;
END;
$$;

DO $$
DECLARE
  founder  uuid := '00000000-0000-0000-0000-000003489a01';
  approved uuid := '00000000-0000-0000-0000-000003489a02';
  new_club text := '00000000-0000-0000-0000-000003489c01';
  ok_club  text := '00000000-0000-0000-0000-000003489c02';
  other_person text := '00000000-0000-0000-0000-000003489b03';
  typed_person text := '00000000-0000-0000-0000-000003489b11';
  joiner text := '00000000-0000-0000-0000-000003489b04';
  asker  text := '00000000-0000-0000-0000-000003489b05';
  admin_asker text := '00000000-0000-0000-0000-000003489b06';
  admin_rpc text := 'SELECT public.grant_club_admin(%L, %L)';
  sec_rpc text := 'SELECT public.grant_club_secretary(%L, %L)';
  member text := 'INSERT INTO public.club_members (club_id, person_id, membership_status) VALUES (%L, %L, ''active'')';
  officer text := 'INSERT INTO public.club_officers (club_id, person_id, position) VALUES (%L, %L, ''president'')';
  target text;
  statement text;
BEGIN
  -- A password confirmed just now, which the role RPCs ask for.
  PERFORM set_config('request.jwt.claims', json_build_object(
    'sub', founder, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch FROM now())::bigint))
  )::text, true);
  PERFORM set_config('request.jwt.claim.sub', founder::text, true);
  SET LOCAL ROLE authenticated;

  IF NOT pg_temp.refused(format(admin_rpc, new_club, other_person)) THEN
    RAISE EXCEPTION 'FAIL MYK9-3489: unapproved club made a stranger its admin';
  END IF;
  IF NOT pg_temp.refused(format(sec_rpc, other_person, new_club)) THEN
    RAISE EXCEPTION 'FAIL MYK9-3489: unapproved club made a stranger its secretary';
  END IF;
  IF NOT pg_temp.refused(format(member, new_club, other_person)) THEN
    RAISE EXCEPTION 'FAIL MYK9-3489: unapproved club added a stranger to its roster';
  END IF;
  IF NOT pg_temp.refused(format(officer, new_club, other_person)) THEN
    RAISE EXCEPTION 'FAIL MYK9-3489: unapproved club named a stranger as officer';
  END IF;

  -- A typed officer name links no one. A person the founder typed in, and herself, are allowed.
  EXECUTE format('INSERT INTO public.club_officers (club_id, display_name, position) VALUES (%L, ''Typed Name'', ''secretary'')', new_club);
  EXECUTE format(member, new_club, typed_person);
  EXECUTE format(officer, new_club, '00000000-0000-0000-0000-000003489b01');
  IF NOT pg_temp.refused(format(
       'UPDATE public.club_members SET person_id = %L WHERE club_id = %L AND person_id = %L',
       other_person, new_club, typed_person)) THEN
    RAISE EXCEPTION 'FAIL MYK9-3489: unapproved club repointed a roster row at a stranger';
  END IF;

  -- Someone who does not run the club is refused by row security, not by this rule, so the
  -- refusal says nothing about who asked to join.
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003489a03', true);
  PERFORM set_config('request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-000003489a03","role":"authenticated"}', true);
  SET LOCAL ROLE authenticated;
  FOREACH target IN ARRAY ARRAY[joiner, asker, other_person] LOOP
    FOREACH statement IN ARRAY ARRAY[member, officer] LOOP
      BEGIN
        EXECUTE format(statement, new_club, target);
        RAISE EXCEPTION 'FAIL MYK9-3489: an outsider wrote to a club list';
      EXCEPTION WHEN insufficient_privilege THEN
        IF SQLERRM NOT LIKE '%row-level security%' THEN
          RAISE EXCEPTION 'FAIL MYK9-3489: an outsider got a different refusal: %', SQLERRM;
        END IF;
      END;
    END LOOP;
  END LOOP;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', founder::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object(
    'sub', founder, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch FROM now())::bigint))
  )::text, true);
  SET LOCAL ROLE authenticated;

  -- A current request: a roster request covers the roster and officers, a role request covers
  -- that one role.
  EXECUTE format(officer, new_club, joiner);  -- asking, not yet a member
  RESET ROLE;
  DELETE FROM public.club_officers WHERE person_id = joiner::uuid;
  SET LOCAL ROLE authenticated;
  EXECUTE format(member, new_club, joiner);
  RESET ROLE;
  UPDATE public.club_membership_requests SET status = 'approved' WHERE person_id = joiner::uuid;
  SET LOCAL ROLE authenticated;
  EXECUTE format(officer, new_club, joiner);  -- a current member, request already answered
  IF NOT pg_temp.refused(format(sec_rpc, joiner, new_club)) THEN
    RAISE EXCEPTION 'FAIL MYK9-3489: a roster request was taken as a request for a role';
  END IF;
  IF NOT pg_temp.refused(format(admin_rpc, new_club, asker)) THEN
    RAISE EXCEPTION 'FAIL MYK9-3489: a secretary request was taken as a request to be admin';
  END IF;
  IF NOT pg_temp.refused(format(sec_rpc, admin_asker, new_club)) THEN
    RAISE EXCEPTION 'FAIL MYK9-3489: an admin request was taken as a request to be secretary';
  END IF;
  EXECUTE format(sec_rpc, asker, new_club);
  EXECUTE format(admin_rpc, new_club, admin_asker);

  -- Once answered, a request does not allow the link to be brought back.
  RESET ROLE;
  UPDATE public.role_requests SET status = 'approved' WHERE club_id = new_club::uuid;
  UPDATE public.club_membership_requests SET status = 'approved' WHERE club_id = new_club::uuid;
  UPDATE public.user_roles SET is_active = false
    WHERE user_id = asker::uuid AND club_id = new_club::uuid;
  DELETE FROM public.club_officers WHERE person_id = joiner::uuid;
  UPDATE public.club_members SET membership_status = 'resigned' WHERE person_id = joiner::uuid;
  SET LOCAL ROLE authenticated;

  IF NOT pg_temp.refused(format(sec_rpc, asker, new_club)) THEN
    RAISE EXCEPTION 'FAIL MYK9-3489: an answered request restored an ended role';
  END IF;
  IF NOT pg_temp.refused(format(
       'UPDATE public.club_members SET membership_status = ''active'' WHERE club_id = %L AND person_id = %L',
       new_club, joiner)) THEN
    RAISE EXCEPTION 'FAIL MYK9-3489: an ended membership was restored without a new request';
  END IF;
  IF NOT pg_temp.refused(format(officer, new_club, joiner)) THEN
    RAISE EXCEPTION 'FAIL MYK9-3489: a former member was named an officer';
  END IF;

  -- An approved club is unaffected.
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', json_build_object(
    'sub', approved, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch FROM now())::bigint))
  )::text, true);
  PERFORM set_config('request.jwt.claim.sub', approved::text, true);
  SET LOCAL ROLE authenticated;

  EXECUTE format(admin_rpc, ok_club, other_person);
  EXECUTE format(sec_rpc, other_person, ok_club);
  EXECUTE format(member, ok_club, other_person);
  EXECUTE format(officer, ok_club, other_person);

  RESET ROLE;
  RAISE NOTICE 'PASS MYK9-3489 an unapproved club lists only people it typed in or who asked';
END;
$$;

ROLLBACK;
