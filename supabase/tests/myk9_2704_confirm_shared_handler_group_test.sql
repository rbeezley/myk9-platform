-- MYK9-2704 behavioral contract: confirm_shared_handler_group appends one signature atomically.
--
-- Sections:
--   A. the show's staff can confirm; the row is created when missing
--   B. two different signatures both survive; a duplicate is not appended twice
--   C. a signed-in user who manages nothing is refused, and nothing is written
--   D. anon cannot execute the function
-- Fixtures roll back.

BEGIN;

INSERT INTO public.roles (name, description, is_system)
VALUES ('secretary', 'MYK9-2704 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name) VALUES
  ('00000000-0000-0000-0000-000002704001', 'MYK9-2704 Club A');

INSERT INTO public.people (id, first_name, last_name, email, auth_user_id)
VALUES ('00000000-0000-0000-0000-000002704111', 'MYK9-2704', 'Secretary', 'myk9-2704-secretary@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000002704101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2704-secretary@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000002704102', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2704-exhibitor@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status) VALUES
  ('00000000-0000-0000-0000-000002704003', 'MYK9-2704 Show A', 'AKC', current_date, current_date, '00000000-0000-0000-0000-000002704001', 'published');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000002704111', role.id,
       '00000000-0000-0000-0000-000002704001', true,
       '00000000-0000-0000-0000-000002704101'
FROM public.roles AS role WHERE role.name = 'secretary';

-- A and B. The show's staff.
DO $$
DECLARE
  secretary uuid := '00000000-0000-0000-0000-000002704101';
  show_a uuid := '00000000-0000-0000-0000-000002704003';
  v jsonb;
  stored jsonb;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', secretary::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', secretary, 'role', 'authenticated')::text, true);

  v := public.confirm_shared_handler_group(show_a, 'c1|name:alice|e1,e3');
  IF v IS DISTINCT FROM '["c1|name:alice|e1,e3"]'::jsonb THEN
    RAISE EXCEPTION 'FAIL A staff confirm returned %', v;
  END IF;
  RAISE NOTICE 'PASS A staff can confirm; the row is created';

  v := public.confirm_shared_handler_group(show_a, 'c2|name:sam poe|e4,e5');
  IF v IS DISTINCT FROM '["c1|name:alice|e1,e3","c2|name:sam poe|e4,e5"]'::jsonb THEN
    RAISE EXCEPTION 'FAIL B the second signature did not keep the first: %', v;
  END IF;

  v := public.confirm_shared_handler_group(show_a, 'c1|name:alice|e1,e3');
  IF v IS DISTINCT FROM '["c1|name:alice|e1,e3","c2|name:sam poe|e4,e5"]'::jsonb THEN
    RAISE EXCEPTION 'FAIL B a duplicate was appended again: %', v;
  END IF;

  SELECT confirmed_shared_handlers INTO stored FROM public.show_close_notes WHERE show_id = show_a;
  IF stored IS DISTINCT FROM v THEN
    RAISE EXCEPTION 'FAIL B the stored list differs from the returned one: %', stored;
  END IF;

  BEGIN
    PERFORM public.confirm_shared_handler_group(show_a, '   ');
    RAISE EXCEPTION 'FAIL B a blank signature was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;

  RESET ROLE;
  RAISE NOTICE 'PASS B two signatures survive; a duplicate is not appended twice';
END;
$$;

-- C. A signed-in user who manages nothing is refused.
DO $$
DECLARE
  exhibitor uuid := '00000000-0000-0000-0000-000002704102';
  show_a uuid := '00000000-0000-0000-0000-000002704003';
  stored jsonb;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', exhibitor::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', exhibitor, 'role', 'authenticated')::text, true);

  BEGIN
    PERFORM public.confirm_shared_handler_group(show_a, 'c9|name:forged|x,y');
    RAISE EXCEPTION 'FAIL C a non-staff user confirmed a group';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  RESET ROLE;
  SELECT confirmed_shared_handlers INTO stored FROM public.show_close_notes WHERE show_id = show_a;
  IF stored @> '"c9|name:forged|x,y"'::jsonb THEN
    RAISE EXCEPTION 'FAIL C the refused signature was stored';
  END IF;
  RAISE NOTICE 'PASS C a user who manages nothing is refused and nothing is written';
END;
$$;

-- D. anon.
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.confirm_shared_handler_group(uuid, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL D anon can execute confirm_shared_handler_group';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.confirm_shared_handler_group(uuid, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL D authenticated cannot execute confirm_shared_handler_group';
  END IF;
  RAISE NOTICE 'PASS D anon cannot execute; authenticated can';
END;
$$;

ROLLBACK;
