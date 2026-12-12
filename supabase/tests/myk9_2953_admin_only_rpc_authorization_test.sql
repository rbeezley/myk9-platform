-- MYK9-2953 behavioral contract: SECURITY DEFINER functions that exist only for
-- the site admin (deleted-entity listings, operator alerts, health run, Vault
-- secret audit) must answer per role:
--   anon              -> no EXECUTE (insufficient_privilege)
--   exhibitor         -> listings return zero rows; resolve/health raise 42501
--   club secretary    -> same as exhibitor (club authority is not site authority)
--   site admin        -> sees deleted rows, resolves alerts (resolved_by stamped)
--   authenticated     -> no EXECUTE on the service_role-only Vault audit functions
-- All fixtures roll back.

BEGIN;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000000295321', 'MYK9-2953 Admin RPC Club');

INSERT INTO public.people (id, first_name, last_name, email, auth_user_id)
VALUES
  ('00000000-0000-0000-0000-000000295331', 'MYK9-2953', 'Exhibitor', 'myk9-2953-exhibitor@example.test', NULL),
  ('00000000-0000-0000-0000-000000295332', 'MYK9-2953', 'Secretary', 'myk9-2953-secretary@example.test', NULL),
  ('00000000-0000-0000-0000-000000295333', 'MYK9-2953', 'Admin', 'myk9-2953-admin@example.test', NULL),
  ('00000000-0000-0000-0000-000000295334', 'MYK9-2953', 'Deleted Person', 'myk9-2953-deleted@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000000295341', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2953-exhibitor@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000295342', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2953-secretary@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000295343', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2953-admin@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

UPDATE public.people
SET auth_user_id = fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000000295331'::uuid, '00000000-0000-0000-0000-000000295341'::uuid),
  ('00000000-0000-0000-0000-000000295332'::uuid, '00000000-0000-0000-0000-000000295342'::uuid),
  ('00000000-0000-0000-0000-000000295333'::uuid, '00000000-0000-0000-0000-000000295343'::uuid)
) AS fixture(person_id, auth_id)
WHERE public.people.id = fixture.person_id;

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT fixture.person_id, roles.id, fixture.club_id, true, fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000000295332'::uuid, '00000000-0000-0000-0000-000000295342'::uuid, '00000000-0000-0000-0000-000000295321'::uuid, 'secretary'::text),
  ('00000000-0000-0000-0000-000000295333'::uuid, '00000000-0000-0000-0000-000000295343'::uuid, NULL::uuid, 'site_admin'::text)
) AS fixture(person_id, auth_id, club_id, role_name)
JOIN public.roles ON roles.name = fixture.role_name;

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES
  ('00000000-0000-0000-0000-000000295322', 'MYK9-2953 Deleted Show', 'AKC', current_date, current_date + 1, '00000000-0000-0000-0000-000000295321', 'published'),
  ('00000000-0000-0000-0000-000000295323', 'MYK9-2953 Live Show', 'AKC', current_date, current_date + 1, '00000000-0000-0000-0000-000000295321', 'published');

UPDATE public.shows SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-000000295322';
UPDATE public.people SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-000000295334';

INSERT INTO public.trials (id, show_id, name, date)
VALUES ('00000000-0000-0000-0000-000000295324', '00000000-0000-0000-0000-000000295323', 'MYK9-2953 Trial', current_date);

INSERT INTO public.classes (id, trial_id, name, status, deleted_at)
VALUES
  ('00000000-0000-0000-0000-000000295325', '00000000-0000-0000-0000-000000295324', 'MYK9-2953 Live Class', 'in_progress', NULL),
  ('00000000-0000-0000-0000-000000295326', '00000000-0000-0000-0000-000000295324', 'MYK9-2953 Deleted Class', 'in_progress', now());

INSERT INTO public.dogs (id, call_name, breed, owner_id, deleted_at)
VALUES
  ('00000000-0000-0000-0000-000000295327', 'MYK9-2953 Live Dog', 'Beagle', '00000000-0000-0000-0000-000000295331', NULL),
  ('00000000-0000-0000-0000-000000295328', 'MYK9-2953 Deleted Dog', 'Beagle', '00000000-0000-0000-0000-000000295331', now());

INSERT INTO public.operator_alerts (id, source, severity, title)
VALUES ('00000000-0000-0000-0000-000000295351', 'myk9-2953-test', 'warn', 'MYK9-2953 alert');

-- Already resolved by someone else at a fixed past time: a repeat resolve must
-- not overwrite it (now() is constant inside this transaction, so the same-admin
-- double call cannot tell a lost "resolved_at IS NULL" guard from a no-op).
INSERT INTO public.operator_alerts (id, source, severity, title, resolved_at, resolved_by)
VALUES (
  '00000000-0000-0000-0000-000000295352', 'myk9-2953-test', 'info', 'MYK9-2953 pre-resolved alert',
  timestamptz '2020-01-02 03:04:05+00', '00000000-0000-0000-0000-000000295341'
);

-- ---------------------------------------------------------------------------
-- anon: no EXECUTE on any of them, no table read.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE anon;

DO $$
DECLARE
  v_call text;
  v_denied boolean;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'anon')::text, true);

  -- Catalog check first: an in-body 42501 raise must not pass for a missing grant.
  IF has_function_privilege('anon', 'public.resolve_operator_alert(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.run_system_health_check_now()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.get_deleted_classes()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.get_deleted_dogs()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.get_deleted_shows()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.get_deleted_people()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.list_cron_vault_secret_refs()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.audit_cron_vault_secrets()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon holds EXECUTE on an admin-only function';
  END IF;

  FOREACH v_call IN ARRAY ARRAY[
    'SELECT * FROM public.get_deleted_shows()',
    'SELECT * FROM public.get_deleted_people()',
    'SELECT * FROM public.get_deleted_classes()',
    'SELECT * FROM public.get_deleted_dogs()',
    'SELECT public.resolve_operator_alert(''00000000-0000-0000-0000-000000295351'')',
    'SELECT public.run_system_health_check_now()',
    'SELECT * FROM public.list_cron_vault_secret_refs()',
    'SELECT * FROM public.audit_cron_vault_secrets()',
    'SELECT * FROM public.operator_alerts'
  ]
  LOOP
    v_denied := false;
    BEGIN
      EXECUTE v_call;
    EXCEPTION WHEN insufficient_privilege THEN
      v_denied := SQLERRM LIKE 'permission denied%';
    END;
    IF NOT v_denied THEN
      RAISE EXCEPTION 'FAIL anon was not refused at the privilege layer: %', v_call;
    END IF;
  END LOOP;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- exhibitor and club secretary: empty listings, refused actions.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_caller uuid;
  v_label text;
  v_rows integer;
  v_call text;
  v_denied boolean;
BEGIN
  FOREACH v_caller IN ARRAY ARRAY[
    '00000000-0000-0000-0000-000000295341'::uuid,
    '00000000-0000-0000-0000-000000295342'::uuid
  ]
  LOOP
    v_label := CASE WHEN v_caller = '00000000-0000-0000-0000-000000295341'::uuid THEN 'exhibitor' ELSE 'secretary' END;
    PERFORM set_config('request.jwt.claim.sub', v_caller::text, true);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_caller, 'role', 'authenticated')::text, true);

    SELECT count(*) INTO v_rows FROM public.get_deleted_shows();
    IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL % saw % deleted shows', v_label, v_rows; END IF;
    SELECT count(*) INTO v_rows FROM public.get_deleted_people();
    IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL % saw % deleted people', v_label, v_rows; END IF;
    SELECT count(*) INTO v_rows FROM public.get_deleted_classes();
    IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL % saw % deleted classes', v_label, v_rows; END IF;
    SELECT count(*) INTO v_rows FROM public.get_deleted_dogs();
    IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL % saw % deleted dogs', v_label, v_rows; END IF;

    SELECT count(*) INTO v_rows FROM public.operator_alerts;
    IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL % read % operator alerts', v_label, v_rows; END IF;

    FOREACH v_call IN ARRAY ARRAY[
      'SELECT public.resolve_operator_alert(''00000000-0000-0000-0000-000000295351'')',
      'SELECT public.run_system_health_check_now()'
    ]
    LOOP
      v_denied := false;
      BEGIN
        EXECUTE v_call;
      EXCEPTION WHEN insufficient_privilege THEN
        -- Must be the function's own refusal: a missing grant would hide a
        -- broken site-admin path behind the same SQLSTATE.
        v_denied := SQLERRM IN ('Permission denied', 'Not authorized to run system health checks');
      END;
      IF NOT v_denied THEN
        RAISE EXCEPTION 'FAIL % was not refused by the function body: %', v_label, v_call;
      END IF;
    END LOOP;

    -- The Vault audit functions are service_role only: no EXECUTE at all.
    FOREACH v_call IN ARRAY ARRAY[
      'SELECT * FROM public.list_cron_vault_secret_refs()',
      'SELECT * FROM public.audit_cron_vault_secrets()'
    ]
    LOOP
      v_denied := false;
      BEGIN
        EXECUTE v_call;
      EXCEPTION WHEN insufficient_privilege THEN
        v_denied := SQLERRM LIKE 'permission denied%';
      END;
      IF NOT v_denied THEN
        RAISE EXCEPTION 'FAIL % reached a service_role-only function: %', v_label, v_call;
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- The alert is still unresolved after the refused attempts.
RESET ROLE;

DO $$
BEGIN
  IF (SELECT resolved_at FROM public.operator_alerts WHERE id = '00000000-0000-0000-0000-000000295351') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL a non-admin resolved an operator alert';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- site admin: sees tombstones (and only tombstones), resolves alerts, cannot
-- write the alert table directly, still cannot call the service_role-only audit.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  admin_id CONSTANT uuid := '00000000-0000-0000-0000-000000295343';
  v_rows integer;
  v_resolved public.operator_alerts;
  v_again public.operator_alerts;
  v_denied boolean;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', admin_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', admin_id, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_rows FROM public.get_deleted_shows()
  WHERE id = '00000000-0000-0000-0000-000000295322';
  IF v_rows <> 1 THEN RAISE EXCEPTION 'FAIL site admin cannot list the deleted show'; END IF;
  SELECT count(*) INTO v_rows FROM public.get_deleted_shows()
  WHERE id = '00000000-0000-0000-0000-000000295323';
  IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL deleted-shows listing leaked a live show'; END IF;
  SELECT count(*) INTO v_rows FROM public.get_deleted_people()
  WHERE id = '00000000-0000-0000-0000-000000295334';
  IF v_rows <> 1 THEN RAISE EXCEPTION 'FAIL site admin cannot list the deleted person'; END IF;
  SELECT count(*) INTO v_rows FROM public.get_deleted_people()
  WHERE id = '00000000-0000-0000-0000-000000295331';
  IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL deleted-people listing leaked a live person'; END IF;

  SELECT count(*) INTO v_rows FROM public.get_deleted_classes()
  WHERE id = '00000000-0000-0000-0000-000000295326';
  IF v_rows <> 1 THEN RAISE EXCEPTION 'FAIL site admin cannot list the deleted class'; END IF;
  SELECT count(*) INTO v_rows FROM public.get_deleted_classes()
  WHERE id = '00000000-0000-0000-0000-000000295325';
  IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL deleted-classes listing leaked a live class'; END IF;
  SELECT count(*) INTO v_rows FROM public.get_deleted_dogs()
  WHERE id = '00000000-0000-0000-0000-000000295328';
  IF v_rows <> 1 THEN RAISE EXCEPTION 'FAIL site admin cannot list the deleted dog'; END IF;
  SELECT count(*) INTO v_rows FROM public.get_deleted_dogs()
  WHERE id = '00000000-0000-0000-0000-000000295327';
  IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL deleted-dogs listing leaked a live dog'; END IF;

  SELECT count(*) INTO v_rows FROM public.operator_alerts
  WHERE id = '00000000-0000-0000-0000-000000295351';
  IF v_rows <> 1 THEN RAISE EXCEPTION 'FAIL site admin cannot read operator alerts'; END IF;

  -- The site admin must clear the authorization gate. On an unseeded database
  -- the call then stops at "not configured" (or succeeds): anything but 42501.
  BEGIN
    PERFORM public.run_system_health_check_now();
  EXCEPTION WHEN raise_exception THEN
    -- Only the documented unseeded-database stop is acceptable; any other
    -- failure (including 42501) propagates and fails the test.
    IF SQLERRM <> 'Health check trigger is not configured' THEN
      RAISE;
    END IF;
  END;

  -- Direct writes stay closed even for the site admin: the RPC is the only path.
  v_denied := false;
  BEGIN
    UPDATE public.operator_alerts SET title = 'tampered'
    WHERE id = '00000000-0000-0000-0000-000000295351';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_denied := v_rows = 0;
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION 'FAIL site admin could UPDATE operator_alerts directly'; END IF;
  IF (SELECT title FROM public.operator_alerts WHERE id = '00000000-0000-0000-0000-000000295351') <> 'MYK9-2953 alert' THEN
    RAISE EXCEPTION 'FAIL direct operator_alerts update changed the row';
  END IF;

  v_resolved := public.resolve_operator_alert('00000000-0000-0000-0000-000000295351');
  IF v_resolved.resolved_at IS NULL OR v_resolved.resolved_by IS DISTINCT FROM admin_id THEN
    RAISE EXCEPTION 'FAIL resolve did not stamp resolved_at/resolved_by: %', v_resolved;
  END IF;

  -- Idempotent, and an unknown id is a not-found, not a silent success.
  v_again := public.resolve_operator_alert('00000000-0000-0000-0000-000000295351');
  IF v_again.resolved_at IS DISTINCT FROM v_resolved.resolved_at
     OR v_again.resolved_by IS DISTINCT FROM admin_id THEN
    RAISE EXCEPTION 'FAIL second resolve changed the resolution metadata: % vs %', v_again, v_resolved;
  END IF;
  SELECT * INTO v_again FROM public.operator_alerts
  WHERE id = '00000000-0000-0000-0000-000000295351';
  IF v_again.resolved_at IS DISTINCT FROM v_resolved.resolved_at
     OR v_again.resolved_by IS DISTINCT FROM admin_id THEN
    RAISE EXCEPTION 'FAIL resolution was not persisted unchanged: % vs %', v_again, v_resolved;
  END IF;
  -- An alert someone else already resolved keeps its original metadata.
  v_again := public.resolve_operator_alert('00000000-0000-0000-0000-000000295352');
  IF v_again.resolved_at IS DISTINCT FROM timestamptz '2020-01-02 03:04:05+00'
     OR v_again.resolved_by IS DISTINCT FROM '00000000-0000-0000-0000-000000295341'::uuid THEN
    RAISE EXCEPTION 'FAIL resolving an already-resolved alert overwrote it: %', v_again;
  END IF;
  SELECT * INTO v_again FROM public.operator_alerts WHERE id = '00000000-0000-0000-0000-000000295352';
  IF v_again.resolved_at IS DISTINCT FROM timestamptz '2020-01-02 03:04:05+00'
     OR v_again.resolved_by IS DISTINCT FROM '00000000-0000-0000-0000-000000295341'::uuid THEN
    RAISE EXCEPTION 'FAIL already-resolved alert was overwritten in the table: %', v_again;
  END IF;

  v_denied := false;
  BEGIN
    PERFORM public.resolve_operator_alert('00000000-0000-0000-0000-0000002953ff');
  EXCEPTION WHEN no_data_found THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION 'FAIL resolving an unknown alert id did not raise'; END IF;

  v_denied := false;
  BEGIN
    PERFORM * FROM public.list_cron_vault_secret_refs();
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := SQLERRM LIKE 'permission denied%';
  END;
  IF NOT v_denied THEN RAISE EXCEPTION 'FAIL site admin reached the service_role-only Vault audit'; END IF;
END $$;

RESET ROLE;

ROLLBACK;
