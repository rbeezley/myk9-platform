-- Behavioral and catalog contract for MYK9-3226:
--   20261221061300_myk9_3226_show_announcements_rls_initplan.sql
--   20261221061700_myk9_3226_rls_advisor_cleanup.sql
--
-- Those migrations restate eight tables' policies so the Supabase performance advisor
-- stops reporting auth_rls_initplan and multiple_permissive_policies, without changing
-- who can read or write. This file checks both halves:
--   A. the catalog: no advisor initplan pattern, no permissive overlap except the one
--      platform_settings keeps on purpose, and the exact policy inventory;
--   B. the two merges that changed a role set (dogs INSERT and push_subscriptions, TO
--      public folded into TO authenticated), with an allowed and a denied case for
--      every arm, so a policy that admitted or refused everything fails here.
-- The other merges are OR-unions of two policies on the same role and command, and
-- their reads are already exercised by myk9_3064_club_waivers_test.sql,
-- myk9_3045_entry_draw_intake_test.sql, show_officials_label_not_permission_test.sql,
-- show_announcements_scope_test.sql and anonymous_session_read_scope_test.sql.
--
-- All fixtures roll back.

BEGIN;

-- ---------------------------------------------------------------------------
-- A1. No policy on these tables matches the advisor's auth_rls_initplan test: an
--     auth.<fn>() or current_setting() call that is not directly inside a SELECT.
--     Same text test the advisor runs (splinter 0003), applied to USING and CHECK.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  offenders text;
BEGIN
  SELECT string_agg(format('%s.%s', p.tablename, p.policyname), ', ' ORDER BY p.tablename, p.policyname)
  INTO offenders
  FROM pg_policies p
  CROSS JOIN LATERAL (VALUES (coalesce(p.qual, '')), (coalesce(p.with_check, ''))) AS expr(sql)
  WHERE p.schemaname = 'public'
    AND p.tablename IN ('show_announcements', 'platform_settings', 'sync_conflicts',
                        'club_waiver_versions', 'dogs', 'entry_draw_requests',
                        'push_subscriptions', 'show_officials')
    AND (
         (expr.sql LIKE '%auth.uid()%' AND lower(expr.sql) NOT LIKE '%select auth.uid()%')
      OR (expr.sql LIKE '%auth.jwt()%' AND lower(expr.sql) NOT LIKE '%select auth.jwt()%')
      OR (expr.sql LIKE '%auth.role()%' AND lower(expr.sql) NOT LIKE '%select auth.role()%')
      OR (expr.sql LIKE '%auth.email()%' AND lower(expr.sql) NOT LIKE '%select auth.email()%')
      OR (expr.sql LIKE '%current_setting(%' AND lower(expr.sql) NOT LIKE '%select current_setting(%')
    );

  IF offenders IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL auth_rls_initplan pattern still present on: %', offenders;
  END IF;
  RAISE NOTICE 'PASS A1 no initplan advisor pattern on the eight tables';
END;
$$;

-- ---------------------------------------------------------------------------
-- A2. At most one permissive policy per table, role and command, except the
--     platform_settings SELECT pair that platformSettingsAnonFeeReadContract.test.ts
--     keeps separate on purpose.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  overlap_list text;
BEGIN
  WITH expanded AS (
    SELECT p.tablename, p.policyname, r.role_name, c.command
    FROM pg_policies p
    CROSS JOIN LATERAL unnest(
      CASE WHEN 'public' = ANY (p.roles) THEN ARRAY['anon', 'authenticated']::name[] ELSE p.roles END
    ) AS r(role_name)
    CROSS JOIN LATERAL unnest(
      CASE WHEN p.cmd = 'ALL' THEN ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] ELSE ARRAY[p.cmd] END
    ) AS c(command)
    WHERE p.schemaname = 'public'
      AND p.permissive = 'PERMISSIVE'
      AND p.tablename IN ('show_announcements', 'platform_settings', 'sync_conflicts',
                          'club_waiver_versions', 'dogs', 'entry_draw_requests',
                          'push_subscriptions', 'show_officials')
  )
  SELECT string_agg(format('%s|%s|%s (%s)', tablename, role_name, command, names), ', ')
  INTO overlap_list
  FROM (
    SELECT tablename, role_name, command, string_agg(policyname, ' + ' ORDER BY policyname) AS names
    FROM expanded
    GROUP BY tablename, role_name, command
    HAVING count(*) > 1
  ) grouped
  WHERE format('%s|%s|%s', tablename, role_name, command) <> 'platform_settings|authenticated|SELECT';

  IF overlap_list IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL multiple permissive policies remain: %', overlap_list;
  END IF;
  RAISE NOTICE 'PASS A2 no permissive overlap except the deliberate platform_settings SELECT pair';
END;
$$;

-- ---------------------------------------------------------------------------
-- A3. Exact inventory: name, command and roles, so a dropped or widened policy fails.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  actual text;
  expected text := concat_ws(E'\n',
    'club_waiver_versions|club_waiver_versions_select|SELECT|{authenticated}',
    'dogs|dogs_delete|DELETE|{authenticated}',
    'dogs|dogs_insert|INSERT|{authenticated}',
    'dogs|dogs_select|SELECT|{authenticated}',
    'dogs|dogs_update|UPDATE|{authenticated}',
    'entry_draw_requests|entry_draw_requests_select|SELECT|{authenticated}',
    'platform_settings|platform_settings_fee_read_anon|SELECT|{anon}',
    'platform_settings|platform_settings_fee_read_anonymous_session|SELECT|{authenticated}',
    'platform_settings|platform_settings_select|SELECT|{authenticated}',
    'platform_settings|platform_settings_update|UPDATE|{authenticated}',
    'push_subscriptions|push_subscriptions_user_access|ALL|{authenticated}',
    'show_officials|show_officials_delete|DELETE|{authenticated}',
    'show_officials|show_officials_insert|INSERT|{authenticated}',
    'show_officials|show_officials_select|SELECT|{authenticated}',
    'show_officials|show_officials_update|UPDATE|{authenticated}',
    'sync_conflicts|sync_conflicts_delete|DELETE|{authenticated}',
    'sync_conflicts|sync_conflicts_insert|INSERT|{authenticated}',
    'sync_conflicts|sync_conflicts_select|SELECT|{authenticated}',
    'sync_conflicts|sync_conflicts_update|UPDATE|{authenticated}'
  );
BEGIN
  SELECT string_agg(format('%s|%s|%s|%s', tablename, policyname, cmd, roles::text), E'\n'
                    ORDER BY tablename, policyname)
  INTO actual
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename IN ('platform_settings', 'sync_conflicts', 'club_waiver_versions', 'dogs',
                      'entry_draw_requests', 'push_subscriptions', 'show_officials')
    -- MYK9-3436 restrictions; myk9_3436_account_only_writes_test.sql owns those.
    AND policyname NOT LIKE 'account\_only\_%';

  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'FAIL policy inventory changed. Expected: % Actual: %', expected, actual;
  END IF;

  -- show_officials writes stay site-admin only, on both sides of UPDATE.
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'show_officials'
      AND policyname IN ('show_officials_insert', 'show_officials_update', 'show_officials_delete')
      AND (coalesce(qual, with_check) IS DISTINCT FROM '( SELECT is_site_admin() AS is_site_admin)'
           OR coalesce(with_check, qual) IS DISTINCT FROM '( SELECT is_site_admin() AS is_site_admin)')
  ) THEN
    RAISE EXCEPTION 'FAIL a show_officials write policy is not exactly is_site_admin()';
  END IF;
  RAISE NOTICE 'PASS A3 policy inventory and show_officials write predicates';
END;
$$;

-- ---------------------------------------------------------------------------
-- B fixtures: a secretary, a deactivated secretary, and two exhibitors.
-- ---------------------------------------------------------------------------
INSERT INTO public.roles (name, description, is_system)
VALUES ('secretary', 'myk9_3226 fixture', true), ('exhibitor', 'myk9_3226 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000032260c01', 'Advisor Cleanup Club');
-- MYK9-3435: the secretary below adds a dog for an exhibitor, which needs an approved club.
UPDATE public.clubs SET authorized_at = now() WHERE id = '00000000-0000-0000-0000-000032260c01';

INSERT INTO public.people (id, first_name, last_name, email, auth_user_id) VALUES
  ('00000000-0000-0000-0000-000032260b01', 'Advisor', 'Secretary', 'advisor-sec@example.test', NULL),
  ('00000000-0000-0000-0000-000032260b02', 'Advisor', 'ExSecretary', 'advisor-exsec@example.test', NULL),
  ('00000000-0000-0000-0000-000032260b03', 'Advisor', 'Exhibitor', 'advisor-exhibitor@example.test', NULL),
  ('00000000-0000-0000-0000-000032260b04', 'Advisor', 'Other', 'advisor-other@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000032260101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'advisor-sec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000032260102', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'advisor-exsec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000032260103', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'advisor-exhibitor@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000032260104', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'advisor-other@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

UPDATE public.people AS person
SET auth_user_id = fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000032260b01'::uuid, '00000000-0000-0000-0000-000032260101'::uuid),
  ('00000000-0000-0000-0000-000032260b02'::uuid, '00000000-0000-0000-0000-000032260102'::uuid),
  ('00000000-0000-0000-0000-000032260b03'::uuid, '00000000-0000-0000-0000-000032260103'::uuid),
  ('00000000-0000-0000-0000-000032260b04'::uuid, '00000000-0000-0000-0000-000032260104'::uuid)
) AS fixture(person_id, auth_id)
WHERE person.id = fixture.person_id
  AND person.auth_user_id IS DISTINCT FROM fixture.auth_id;

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT fixture.person_id, roles.id, fixture.club_id, fixture.is_active, fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000032260b01'::uuid, 'secretary', '00000000-0000-0000-0000-000032260c01'::uuid, true,  '00000000-0000-0000-0000-000032260101'::uuid),
  ('00000000-0000-0000-0000-000032260b02'::uuid, 'secretary', '00000000-0000-0000-0000-000032260c01'::uuid, false, '00000000-0000-0000-0000-000032260102'::uuid),
  ('00000000-0000-0000-0000-000032260b03'::uuid, 'exhibitor', NULL::uuid,                                    true,  '00000000-0000-0000-0000-000032260103'::uuid)
) AS fixture(person_id, role_name, club_id, is_active, auth_id)
JOIN public.roles ON roles.name = fixture.role_name;

-- A subscription the other exhibitor already holds, inserted as the migration owner.
INSERT INTO public.push_subscriptions (id, user_id, endpoint)
VALUES ('00000000-0000-0000-0000-000032260e01', '00000000-0000-0000-0000-000032260104',
        'https://push.example.test/other');

-- ---------------------------------------------------------------------------
-- B1. dogs INSERT: every arm of the merged policy, allowed and denied.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  secretary  uuid := '00000000-0000-0000-0000-000032260101';
  ex_sec     uuid := '00000000-0000-0000-0000-000032260102';
  exhibitor  uuid := '00000000-0000-0000-0000-000032260103';
  exhibitor_person uuid := '00000000-0000-0000-0000-000032260b03';
  other_person     uuid := '00000000-0000-0000-0000-000032260b04';
  denied boolean;
BEGIN
  SET LOCAL ROLE authenticated;

  -- Owner arm: an exhibitor adds their own dog.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', exhibitor, 'role', 'authenticated')::text, true);
  INSERT INTO public.dogs (id, call_name, breed, owner_id)
  VALUES ('00000000-0000-0000-0000-000032260d01', 'Advisor Own Dog', 'Poodle', exhibitor_person);

  -- MYK9-3435: there is no co-owner arm.
  denied := false;
  BEGIN
    INSERT INTO public.dogs (id, call_name, breed, owner_id, co_owner_id)
    VALUES ('00000000-0000-0000-0000-000032260d02', 'Advisor Co-owned Dog', 'Poodle', other_person, exhibitor_person);
  EXCEPTION WHEN insufficient_privilege THEN
    denied := true;
  END;
  IF NOT denied THEN
    RAISE EXCEPTION 'FAIL a co-owner inserted a dog owned by someone else';
  END IF;

  -- No staff role, not an owner: refused.
  denied := false;
  BEGIN
    INSERT INTO public.dogs (id, call_name, breed, owner_id)
    VALUES ('00000000-0000-0000-0000-000032260d03', 'Advisor Stranger Dog', 'Poodle', other_person);
  EXCEPTION WHEN insufficient_privilege THEN
    denied := true;
  END;
  IF NOT denied THEN
    RAISE EXCEPTION 'FAIL an exhibitor inserted a dog owned by someone else';
  END IF;

  -- Staff-role arm: an active secretary adds a dog for an exhibitor.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', secretary, 'role', 'authenticated')::text, true);
  INSERT INTO public.dogs (id, call_name, breed, owner_id)
  VALUES ('00000000-0000-0000-0000-000032260d04', 'Advisor Secretary Dog', 'Poodle', other_person);

  -- A deactivated secretary is refused the same insert.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', ex_sec, 'role', 'authenticated')::text, true);
  denied := false;
  BEGIN
    INSERT INTO public.dogs (id, call_name, breed, owner_id)
    VALUES ('00000000-0000-0000-0000-000032260d05', 'Advisor ExSecretary Dog', 'Poodle', other_person);
  EXCEPTION WHEN insufficient_privilege THEN
    denied := true;
  END;
  IF NOT denied THEN
    RAISE EXCEPTION 'FAIL a deactivated secretary inserted a dog for someone else';
  END IF;

  RESET ROLE;
  IF (SELECT count(*) FROM public.dogs WHERE id IN (
        '00000000-0000-0000-0000-000032260d01',
        '00000000-0000-0000-0000-000032260d04')) <> 2 THEN
    RAISE EXCEPTION 'FAIL the two allowed dog inserts did not both persist';
  END IF;
  RAISE NOTICE 'PASS B1 dogs INSERT: owner and approved secretary allowed; co-owner, stranger and deactivated secretary refused';
END;
$$;

-- ---------------------------------------------------------------------------
-- B2. push_subscriptions: owner only, for every command; anon holds no privilege.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  exhibitor uuid := '00000000-0000-0000-0000-000032260103';
  other     uuid := '00000000-0000-0000-0000-000032260104';
  n integer;
  denied boolean;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', exhibitor, 'role', 'authenticated')::text, true);

  INSERT INTO public.push_subscriptions (id, user_id, endpoint)
  VALUES ('00000000-0000-0000-0000-000032260e02', exhibitor, 'https://push.example.test/own');

  SELECT count(*) INTO n FROM public.push_subscriptions;
  IF n <> 1 THEN
    RAISE EXCEPTION 'FAIL exhibitor sees % push subscriptions, expected only their own', n;
  END IF;

  UPDATE public.push_subscriptions SET endpoint = 'https://push.example.test/own-2'
  WHERE id = '00000000-0000-0000-0000-000032260e02';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN
    RAISE EXCEPTION 'FAIL exhibitor could not update their own push subscription';
  END IF;

  UPDATE public.push_subscriptions SET endpoint = 'https://push.example.test/taken'
  WHERE id = '00000000-0000-0000-0000-000032260e01';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL exhibitor updated another user''s push subscription';
  END IF;

  DELETE FROM public.push_subscriptions WHERE id = '00000000-0000-0000-0000-000032260e01';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN
    RAISE EXCEPTION 'FAIL exhibitor deleted another user''s push subscription';
  END IF;

  denied := false;
  BEGIN
    INSERT INTO public.push_subscriptions (user_id, endpoint)
    VALUES (other, 'https://push.example.test/forged');
  EXCEPTION WHEN insufficient_privilege THEN
    denied := true;
  END;
  IF NOT denied THEN
    RAISE EXCEPTION 'FAIL exhibitor inserted a push subscription for another user';
  END IF;

  DELETE FROM public.push_subscriptions WHERE id = '00000000-0000-0000-0000-000032260e02';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN
    RAISE EXCEPTION 'FAIL exhibitor could not delete their own push subscription';
  END IF;

  RESET ROLE;
  IF NOT EXISTS (SELECT 1 FROM public.push_subscriptions
                 WHERE id = '00000000-0000-0000-0000-000032260e01'
                   AND endpoint = 'https://push.example.test/other') THEN
    RAISE EXCEPTION 'FAIL the other user''s push subscription changed';
  END IF;

  IF has_table_privilege('anon', 'public.push_subscriptions', 'SELECT,INSERT,UPDATE,DELETE')
     OR has_table_privilege('anon', 'public.dogs', 'INSERT') THEN
    RAISE EXCEPTION 'FAIL anon holds a privilege on push_subscriptions or dogs INSERT';
  END IF;
  RAISE NOTICE 'PASS B2 push_subscriptions owner-only for every command; anon has no privilege';
END;
$$;

ROLLBACK;
