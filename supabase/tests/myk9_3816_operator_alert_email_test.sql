-- MYK9-3816: an urgent operator alert no phone received is due an email.
-- Migration: 20261230182700_myk9_3816_operator_alert_email_fallback.sql.
--
-- Covers: the 'email' due rule (only unemailed, over without reaching anyone, 3 minutes
-- old), the leased result write of emailed_at, a no_device row due a page again once a
-- site admin has a device, the device count, and the grants.

BEGIN;

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-00000038161a', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3816-admin@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-00000038161b', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3816-other@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false);

DO $$
DECLARE
  v_admin uuid := '00000000-0000-0000-0000-00000038161a';
  v_person uuid;
  v_new uuid;
  v_emailed uuid;
  v_fresh uuid;
  v_failed uuid;
  v_token uuid;
  v_modes text[];
  v_n integer;
BEGIN
  -- The site admins here are only this file's (rolled back).
  DELETE FROM public.push_subscriptions;

  SELECT p.id INTO v_person FROM public.people p WHERE p.auth_user_id = v_admin;
  IF v_person IS NULL THEN
    INSERT INTO public.people (first_name, last_name, email, auth_user_id)
    VALUES ('Ada', 'Admin', 'myk9-3816-admin@example.test', v_admin)
    RETURNING id INTO v_person;
  END IF;
  INSERT INTO public.user_roles (user_id, role_id, is_active)
  SELECT v_person, r.id, true FROM public.roles r WHERE r.name = 'site_admin';

  INSERT INTO public.operator_alerts
    (source, severity, title, urgent, page_kind, page_state, created_at)
  VALUES
    ('myk9-3816', 'error', 'no device', true, 'score_stuck', 'no_device', now() - interval '1 hour')
  RETURNING id INTO v_new;
  INSERT INTO public.operator_alerts
    (source, severity, title, urgent, page_kind, page_state, created_at, emailed_at)
  VALUES
    ('myk9-3816', 'error', 'emailed', true, 'dispute', 'no_device', now() - interval '1 hour', now())
  RETURNING id INTO v_emailed;
  INSERT INTO public.operator_alerts (source, severity, title, urgent, page_kind, page_state)
  VALUES ('myk9-3816', 'error', 'fresh', true, 'score_stuck', 'no_device')
  RETURNING id INTO v_fresh;
  INSERT INTO public.operator_alerts
    (source, severity, title, urgent, page_kind, page_state, page_attempts, created_at)
  VALUES
    ('myk9-3816', 'error', 'failed', true, 'dispute', 'failed', 4, now() - interval '1 hour')
  RETURNING id INTO v_failed;

  -- Only the unemailed, old, no-device row is due an email; a failed row is not until
  -- its last attempt.
  IF NOT EXISTS (SELECT 1 FROM public.operator_pages_due(200) WHERE alert_id = v_new AND mode = 'email')
     OR EXISTS (SELECT 1 FROM public.operator_pages_due(200)
                 WHERE alert_id IN (v_emailed, v_fresh, v_failed) AND mode = 'email') THEN
    RAISE EXCEPTION 'FAIL MYK9-3816: the email due list is wrong';
  END IF;
  UPDATE public.operator_alerts SET page_attempts = 5 WHERE id = v_failed;
  IF NOT EXISTS (SELECT 1 FROM public.operator_pages_due(200) WHERE alert_id = v_failed AND mode = 'email') THEN
    RAISE EXCEPTION 'FAIL MYK9-3816: a failed row out of attempts is not emailed';
  END IF;

  SET LOCAL ROLE service_role;
  SELECT c.lease_token INTO v_token FROM public.claim_operator_page(v_new, 'email') c;
  IF v_token IS NULL
     OR NOT public.finish_operator_page(v_new, v_token, p_emailed_at => now()) THEN
    RAISE EXCEPTION 'FAIL MYK9-3816: the email claim or write failed';
  END IF;
  IF EXISTS (SELECT 1 FROM public.claim_operator_page(v_new, 'email')) THEN
    RAISE EXCEPTION 'FAIL MYK9-3816: an emailed row was claimed again';
  END IF;
  RESET ROLE;

  IF NOT EXISTS (SELECT 1 FROM public.operator_alerts
                  WHERE id = v_new AND emailed_at IS NOT NULL AND email_attempts = 1
                    AND page_attempts = 0) THEN
    RAISE EXCEPTION 'FAIL MYK9-3816: the email claim did not count as an email attempt';
  END IF;

  -- A device set up later: the open no_device row is due a page again.
  IF EXISTS (SELECT 1 FROM public.operator_pages_due(200) WHERE alert_id = v_new AND mode = 'page') THEN
    RAISE EXCEPTION 'FAIL MYK9-3816: no_device retried with no device';
  END IF;
  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth)
  VALUES (v_admin, 'https://fcm.googleapis.com/fcm/send/myk9-3816', 'p', 'a');
  SELECT array_agg(mode) INTO v_modes FROM public.operator_pages_due(200) WHERE alert_id = v_new;
  IF v_modes IS DISTINCT FROM ARRAY['page'] THEN
    RAISE EXCEPTION 'FAIL MYK9-3816: expected a page retry, got %', v_modes;
  END IF;

  -- The count: a site admin only.
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT public.operator_page_device_count() INTO v_n;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-3816: device count %', v_n;
  END IF;
  RESET ROLE;

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000038161b', true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', '00000000-0000-0000-0000-00000038161b', 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.operator_page_device_count();
    RAISE EXCEPTION 'FAIL MYK9-3816: a non-admin read the device count';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  RESET ROLE;

  IF has_function_privilege('anon', 'public.operator_page_device_count()', 'EXECUTE')
     OR has_function_privilege('authenticated',
          'public.finish_operator_page(uuid, uuid, text, timestamptz, timestamptz, jsonb, timestamptz)',
          'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL MYK9-3816: a client role can execute a server function';
  END IF;
END;
$$;

ROLLBACK;
