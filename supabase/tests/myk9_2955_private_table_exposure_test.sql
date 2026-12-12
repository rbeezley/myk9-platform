-- MYK9-2955 behavioral contract: the service-role-only tables that hold personal
-- data, IP addresses, phone numbers, stored email bodies and error logs are not
-- readable or writable by ANY client role, and the one client-readable credential
-- table (calendar_feed_tokens) shows each person only their own row.
--
--   login_attempts, frontend_logs, sms_opt_in_attempts, sms_proximity_sends,
--   email_log_contents -> anon, an exhibitor, a club secretary and a site admin each
--     get "permission denied" (42501) on SELECT, INSERT, UPDATE, DELETE and TRUNCATE,
--     hold no table privilege in the catalog, and cannot use frontend_logs_id_seq.
--     Anonymous sign-ins run as `authenticated`, so the exhibitor case also covers them.
--   calendar_feed_tokens -> the owner reads their own row; a secretary and a site admin
--     (privileged roles) see none of another person's tokens; anon is denied.
--
-- Every refusal is paired with seeded rows that exist, a catalog check (an in-body or RLS
-- refusal would look the same), and a final check as the table owner that no row changed.
-- All fixtures roll back. Run with psql -X -v ON_ERROR_STOP=1 after migrations.

BEGIN;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000000295501', 'MYK9-2955 Club');

INSERT INTO public.people (id, first_name, last_name, email, auth_user_id)
VALUES
  ('00000000-0000-0000-0000-000000295511', 'MYK9-2955', 'Exhibitor', 'myk9-2955-exhibitor@example.test', NULL),
  ('00000000-0000-0000-0000-000000295512', 'MYK9-2955', 'Secretary', 'myk9-2955-secretary@example.test', NULL),
  ('00000000-0000-0000-0000-000000295513', 'MYK9-2955', 'Admin', 'myk9-2955-admin@example.test', NULL),
  ('00000000-0000-0000-0000-000000295514', 'MYK9-2955', 'Other', 'myk9-2955-other@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000000295521', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2955-exhibitor@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000295522', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2955-secretary@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000295523', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2955-admin@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000295524', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2955-other@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

UPDATE public.people
SET auth_user_id = fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000000295511'::uuid, '00000000-0000-0000-0000-000000295521'::uuid),
  ('00000000-0000-0000-0000-000000295512'::uuid, '00000000-0000-0000-0000-000000295522'::uuid),
  ('00000000-0000-0000-0000-000000295513'::uuid, '00000000-0000-0000-0000-000000295523'::uuid),
  ('00000000-0000-0000-0000-000000295514'::uuid, '00000000-0000-0000-0000-000000295524'::uuid)
) AS fixture(person_id, auth_id)
WHERE public.people.id = fixture.person_id;

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT fixture.person_id, roles.id, fixture.club_id, true, fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000000295512'::uuid, '00000000-0000-0000-0000-000000295522'::uuid, '00000000-0000-0000-0000-000000295501'::uuid, 'secretary'::text),
  ('00000000-0000-0000-0000-000000295513'::uuid, '00000000-0000-0000-0000-000000295523'::uuid, NULL::uuid, 'site_admin'::text)
) AS fixture(person_id, auth_id, club_id, role_name)
JOIN public.roles ON roles.name = fixture.role_name;

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000000295502', 'MYK9-2955 Show', 'AKC', current_date, current_date + 1, '00000000-0000-0000-0000-000000295501', 'published');

INSERT INTO public.trials (id, show_id, name, date)
VALUES ('00000000-0000-0000-0000-000000295503', '00000000-0000-0000-0000-000000295502', 'MYK9-2955 Trial', current_date);

INSERT INTO public.classes (id, trial_id, name, status)
VALUES ('00000000-0000-0000-0000-000000295504', '00000000-0000-0000-0000-000000295503', 'MYK9-2955 Class', 'in_progress');

INSERT INTO public.dogs (id, call_name, breed, owner_id)
VALUES ('00000000-0000-0000-0000-000000295505', 'MYK9-2955 Dog', 'Beagle', '00000000-0000-0000-0000-000000295511');

-- trg_entries_require_dog_registration refuses an entry whose dog holds no registration
-- for the trial's registry; this file is about something else, so give the dog an AKC number.
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES ('00000000-0000-0000-0000-000000295505', 'AKC (American Kennel Club)', 'SR29550001', true);

INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, armband, is_in_ring, is_scored)
VALUES ('00000000-0000-0000-0000-000000295506', '00000000-0000-0000-0000-000000295505', '00000000-0000-0000-0000-000000295504',
        '00000000-0000-0000-0000-000000295502', '00000000-0000-0000-0000-000000295503', '00000000-0000-0000-0000-000000295511',
        'confirmed', '2955-1', false, false);

-- Personal data in every service-only table, so "sees 0 rows" can never be vacuous.
INSERT INTO public.login_attempts (id, ip_address, success, passcode_prefix, user_agent)
VALUES ('00000000-0000-0000-0000-000000295531', '203.0.113.55', false, 'ABC', 'myk9-2955-agent');

INSERT INTO public.frontend_logs (level, message, user_id, session_id, page_url)
VALUES (3, 'myk9-2955 error with personal context', '00000000-0000-0000-0000-000000295521', 'myk9-2955-session', 'https://example.test/private');

INSERT INTO public.sms_opt_in_attempts (id, auth_user_id, phone_e164)
VALUES ('00000000-0000-0000-0000-000000295532', '00000000-0000-0000-0000-000000295521', '+15555550155');

INSERT INTO public.sms_proximity_sends (auth_user_id, entry_id)
VALUES ('00000000-0000-0000-0000-000000295521', '00000000-0000-0000-0000-000000295506');

INSERT INTO public.email_log (id, recipient_email, email_type, show_id)
VALUES ('00000000-0000-0000-0000-000000295533', 'myk9-2955-exhibitor@example.test', 'test', '00000000-0000-0000-0000-000000295502');
INSERT INTO public.email_log_contents (email_log_id, subject, html)
VALUES ('00000000-0000-0000-0000-000000295533', 'MYK9-2955 private subject', '<p>MYK9-2955 private body</p>');

-- Two people's feed tokens: the exhibitor's and an unrelated person's.
INSERT INTO public.calendar_feed_tokens (id, user_id, show_id, token)
VALUES
  ('00000000-0000-0000-0000-000000295541', '00000000-0000-0000-0000-000000295521', '00000000-0000-0000-0000-000000295502', repeat('a', 64)),
  ('00000000-0000-0000-0000-000000295542', '00000000-0000-0000-0000-000000295524', '00000000-0000-0000-0000-000000295502', repeat('b', 64));

-- Seeded rows are really there (as the table owner).
DO $$
BEGIN
  IF (SELECT count(*) FROM public.login_attempts WHERE ip_address = '203.0.113.55') IS DISTINCT FROM 1
     OR (SELECT count(*) FROM public.frontend_logs WHERE session_id = 'myk9-2955-session') IS DISTINCT FROM 1
     OR (SELECT count(*) FROM public.sms_opt_in_attempts WHERE phone_e164 = '+15555550155') IS DISTINCT FROM 1
     OR (SELECT count(*) FROM public.sms_proximity_sends WHERE entry_id = '00000000-0000-0000-0000-000000295506') IS DISTINCT FROM 1
     OR (SELECT count(*) FROM public.email_log_contents WHERE subject = 'MYK9-2955 private subject') IS DISTINCT FROM 1
     OR (SELECT count(*) FROM public.calendar_feed_tokens WHERE show_id = '00000000-0000-0000-0000-000000295502') IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'FAIL fixture rows were not seeded';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- One check for every client role: every operation on every service-only table
-- is refused with the privilege error, and the catalog agrees.
-- ---------------------------------------------------------------------------
CREATE FUNCTION pg_temp.assert_service_only(p_role text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  t record;
  v_stmt text;
  v_state text;
  v_msg text;
BEGIN
  FOR t IN
    SELECT * FROM (VALUES
      ('login_attempts', 'created_at'),
      ('frontend_logs', 'created_at'),
      ('sms_opt_in_attempts', 'attempted_at'),
      ('sms_proximity_sends', 'sent_at'),
      ('email_log_contents', 'created_at')
    ) AS x(tbl, col)
  LOOP
    -- Catalog first: an RLS or in-body refusal would otherwise look like a missing grant.
    IF has_table_privilege(p_role, 'public.' || t.tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       OR has_any_column_privilege(p_role, 'public.' || t.tbl, 'SELECT,INSERT,UPDATE,REFERENCES') THEN
      RAISE EXCEPTION 'FAIL % holds a table or column privilege on %', p_role, t.tbl;
    END IF;

    FOREACH v_stmt IN ARRAY ARRAY[
      format('SELECT count(*) FROM public.%I', t.tbl),
      format('INSERT INTO public.%I DEFAULT VALUES', t.tbl),
      format('UPDATE public.%I SET %I = %I', t.tbl, t.col, t.col),
      format('DELETE FROM public.%I', t.tbl),
      format('TRUNCATE public.%I', t.tbl)
    ]
    LOOP
      v_state := NULL;
      v_msg := NULL;
      BEGIN
        EXECUTE v_stmt;
      EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
      END;
      IF v_state IS DISTINCT FROM '42501' OR v_msg IS NULL OR v_msg NOT LIKE 'permission denied%' THEN
        RAISE EXCEPTION 'FAIL % was not refused with permission denied on [%]: state %, message %',
          p_role, v_stmt, coalesce(v_state, 'none (statement succeeded)'), coalesce(v_msg, 'none');
      END IF;
    END LOOP;
  END LOOP;

  -- The log id sequence must not be usable to probe or burn ids either.
  IF has_sequence_privilege(p_role, 'public.frontend_logs_id_seq', 'USAGE,SELECT,UPDATE') THEN
    RAISE EXCEPTION 'FAIL % holds a privilege on frontend_logs_id_seq', p_role;
  END IF;
END $$;

-- anon
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claims', jsonb_build_object('role', 'anon')::text, true);
SELECT pg_temp.assert_service_only('anon');

DO $$
DECLARE v_denied boolean := false;
BEGIN
  BEGIN
    PERFORM count(*) FROM public.calendar_feed_tokens;
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := SQLERRM LIKE 'permission denied%';
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'FAIL anon could read calendar_feed_tokens';
  END IF;
END $$;
RESET ROLE;

-- exhibitor (an anonymous sign-in is the same database role)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000295521', true);
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-0000-0000-000000295521', 'role', 'authenticated')::text, true);
SELECT pg_temp.assert_service_only('authenticated');

DO $$
BEGIN
  -- Positive control on the one readable credential table: exactly their own row, own secret.
  IF (SELECT count(*) FROM public.calendar_feed_tokens) IS DISTINCT FROM 1
     OR NOT EXISTS (SELECT 1 FROM public.calendar_feed_tokens WHERE id = '00000000-0000-0000-0000-000000295541' AND token = repeat('a', 64))
     OR EXISTS (SELECT 1 FROM public.calendar_feed_tokens WHERE user_id IS DISTINCT FROM '00000000-0000-0000-0000-000000295521'::uuid) THEN
    RAISE EXCEPTION 'FAIL exhibitor must read exactly their own calendar feed token row';
  END IF;
END $$;
RESET ROLE;

-- club secretary: privileged, but not for another person's credentials or logs
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000295522', true);
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-0000-0000-000000295522', 'role', 'authenticated')::text, true);
SELECT pg_temp.assert_service_only('authenticated');

DO $$
BEGIN
  IF (SELECT count(*) FROM public.calendar_feed_tokens) IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'FAIL a club secretary can read other people''s calendar feed tokens';
  END IF;
END $$;
RESET ROLE;

-- site admin
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000295523', true);
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-0000-0000-000000295523', 'role', 'authenticated')::text, true);
SELECT pg_temp.assert_service_only('authenticated');

DO $$
BEGIN
  IF (SELECT count(*) FROM public.calendar_feed_tokens) IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'FAIL a site admin can read other people''s calendar feed tokens';
  END IF;
END $$;
RESET ROLE;

-- ---------------------------------------------------------------------------
-- The only role that may use these tables can, and nothing above changed a row.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE service_role;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.login_attempts WHERE ip_address = '203.0.113.55') IS DISTINCT FROM 1
     OR (SELECT count(*) FROM public.frontend_logs WHERE session_id = 'myk9-2955-session') IS DISTINCT FROM 1
     OR (SELECT count(*) FROM public.sms_opt_in_attempts WHERE phone_e164 = '+15555550155') IS DISTINCT FROM 1
     OR (SELECT count(*) FROM public.sms_proximity_sends WHERE entry_id = '00000000-0000-0000-0000-000000295506') IS DISTINCT FROM 1
     OR (SELECT count(*) FROM public.email_log_contents WHERE subject = 'MYK9-2955 private subject' AND html = '<p>MYK9-2955 private body</p>') IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'FAIL service_role cannot read the seeded rows unchanged (or a client role changed them)';
  END IF;
END $$;
RESET ROLE;

DO $$
BEGIN
  IF (SELECT count(*) FROM public.login_attempts) < 1
     OR (SELECT count(*) FROM public.frontend_logs) < 1
     OR (SELECT count(*) FROM public.sms_opt_in_attempts) < 1
     OR (SELECT count(*) FROM public.sms_proximity_sends) < 1
     OR (SELECT count(*) FROM public.email_log_contents) < 1
     OR (SELECT count(*) FROM public.calendar_feed_tokens WHERE show_id = '00000000-0000-0000-0000-000000295502') IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'FAIL a refused statement still emptied or changed a private table';
  END IF;
END $$;

ROLLBACK;
