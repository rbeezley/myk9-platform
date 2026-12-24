-- MYK9-3442: the private presence topic `presence:show:<showId>` admits only staff of that show
-- (20261224094500). Realtime authorizes a private join by reading and writing realtime.messages
-- as the caller with `realtime.topic` set, so this does the same. All fixtures roll back.

BEGIN;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000034420c01', 'Presence Test Club'),
       ('00000000-0000-0000-0000-000034420c02', 'Presence Other Club');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          accept_check_payments, accept_cash_payments)
VALUES ('00000000-0000-0000-0000-000034420510', 'Presence Test Show', 'AKC',
        current_date + 10, current_date + 11, '00000000-0000-0000-0000-000034420c01',
        'published', true, true),
       ('00000000-0000-0000-0000-000034420511', 'Presence Other Show', 'AKC',
        current_date + 10, current_date + 11, '00000000-0000-0000-0000-000034420c02',
        'published', true, true);

INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data, is_super_admin, is_sso_user, is_anonymous)
VALUES
  ('00000000-0000-0000-0000-000034420001','00000000-0000-0000-0000-000000000000','authenticated',
   'authenticated','presence-admin@example.test','', now(), now(), now(), '{}','{}', false, false, false),
  ('00000000-0000-0000-0000-000034420002','00000000-0000-0000-0000-000000000000','authenticated',
   'authenticated','presence-exhibitor@example.test','', now(), now(), now(), '{}','{}', false, false, false),
  ('00000000-0000-0000-0000-000034420003','00000000-0000-0000-0000-000000000000','authenticated',
   'authenticated', NULL,'', now(), now(), now(), '{}','{}', false, false, true);

INSERT INTO public.people (id, first_name, last_name, email, auth_user_id)
VALUES ('00000000-0000-0000-0000-000034420101', 'Presence', 'Judge',
        'presence-judge@example.test', NULL);

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT p.id, r.id, '00000000-0000-0000-0000-000034420c01', true,
       '00000000-0000-0000-0000-000034420001'
FROM public.roles r, public.people p
WHERE r.name = 'club_admin' AND p.auth_user_id = '00000000-0000-0000-0000-000034420001';

INSERT INTO public.show_passcodes (show_id, role, passcode_hash, created_at, person_id)
VALUES ('00000000-0000-0000-0000-000034420510', 'judge', 'presence-judge-hash',
        '2026-01-01T00:00:00Z', '00000000-0000-0000-0000-000034420101'),
       ('00000000-0000-0000-0000-000034420510', 'exhibitor', 'presence-exhibitor-hash',
        '2026-01-01T00:00:00Z', NULL);

-- One stored presence row per show, so a read refusal is a real filter and not an empty table.
INSERT INTO realtime.messages (topic, extension)
VALUES ('presence:show:00000000-0000-0000-0000-000034420510', 'presence'),
       ('presence:show:00000000-0000-0000-0000-000034420511', 'presence');

CREATE FUNCTION pg_temp.assert_presence(p_label text, p_show text, p_allowed boolean)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_topic text := 'presence:show:' || p_show;
  v_read boolean;
  v_wrote boolean := true;
BEGIN
  PERFORM set_config('realtime.topic', v_topic, true);
  SELECT EXISTS (SELECT 1 FROM realtime.messages m WHERE m.topic = v_topic) INTO v_read;
  BEGIN
    INSERT INTO realtime.messages (topic, extension) VALUES (v_topic, 'presence');
  EXCEPTION WHEN insufficient_privilege THEN
    v_wrote := false;
  END;
  IF v_read IS DISTINCT FROM p_allowed OR v_wrote IS DISTINCT FROM p_allowed THEN
    RAISE EXCEPTION '%: expected allowed=%, got read=% track=%', p_label, p_allowed, v_read, v_wrote;
  END IF;
END;
$$;

-- Manager of the show's club: in for their show, out of another club's.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000034420001","role":"authenticated"}', true);
SELECT pg_temp.assert_presence('club admin, own show',
  '00000000-0000-0000-0000-000034420510', true);
SELECT pg_temp.assert_presence('club admin, other club',
  '00000000-0000-0000-0000-000034420511', false);

-- A signed-in exhibitor.
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000034420002","role":"authenticated"}', true);
SELECT pg_temp.assert_presence('exhibitor account',
  '00000000-0000-0000-0000-000034420510', false);

-- A judge passcode session: in for its show only.
SELECT set_config('request.jwt.claims', json_build_object(
  'sub', '00000000-0000-0000-0000-000034420003',
  'role', 'authenticated',
  'is_anonymous', true,
  'app_metadata', json_build_object(
    'kind', 'ringside_passcode',
    'show_id', '00000000-0000-0000-0000-000034420510',
    'ringside_role', 'judge',
    'ringside_person_id', '00000000-0000-0000-0000-000034420101',
    'passcode_generation', '2026-01-01T00:00:00Z'))::text, true);
SELECT pg_temp.assert_presence('judge passcode, own show',
  '00000000-0000-0000-0000-000034420510', true);
SELECT pg_temp.assert_presence('judge passcode, other show',
  '00000000-0000-0000-0000-000034420511', false);

-- An exhibitor passcode session.
SELECT set_config('request.jwt.claims', json_build_object(
  'sub', '00000000-0000-0000-0000-000034420003',
  'role', 'authenticated',
  'is_anonymous', true,
  'app_metadata', json_build_object(
    'kind', 'ringside_passcode',
    'show_id', '00000000-0000-0000-0000-000034420510',
    'ringside_role', 'exhibitor',
    'passcode_generation', '2026-01-01T00:00:00Z'))::text, true);
SELECT pg_temp.assert_presence('exhibitor passcode',
  '00000000-0000-0000-0000-000034420510', false);

-- Signed out.
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SELECT pg_temp.assert_presence('signed out',
  '00000000-0000-0000-0000-000034420510', false);

ROLLBACK;
