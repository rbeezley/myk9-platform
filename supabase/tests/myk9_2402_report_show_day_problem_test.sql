-- MYK9-2402 (PR2b): public.report_show_day_problem.
-- Migration: 20261204043900_myk9_2402_report_show_day_problem.sql.
--
-- Covers: anon refused; score_stuck with a NULL show refused; an unknown kind refused;
-- a caller with no role at the show refused (both kinds); a role at the show accepted
-- (site admin, assigned judge, steward passcode for this show, not another show's);
-- short_download with a NULL show allowed for any signed-in caller (platform-level row
-- with no page_show_id); the row is urgent, keyed by kind, show and show-local day, and
-- the insert trigger posts it to page-operator exactly once. One page per key per day
-- (owner decision 2026-12-03): the same key twice pages once, from any identity; a resolved
-- row the same day still answers already_open; the next show-local day pages again; the
-- key's day is the show's timezone, read from live trials only (a soft-deleted trial never
-- picks the day; a show whose only trial is deleted falls back to America/New_York). A judge
-- who can score at the show reports, whether the assignment names the show or only the class; a
-- deleted class or trial never authorizes one.
--
-- Posts are observed in net.http_request_queue (pg_net only enqueues; nothing leaves the
-- rolled-back transaction). Vault secrets are created in-transaction when absent.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'edge_function_base_url') THEN
    PERFORM vault.create_secret('http://127.0.0.1:9/functions/v1', 'edge_function_base_url');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'push_webhook_secret') THEN
    PERFORM vault.create_secret('myk9-2402-test-secret', 'push_webhook_secret');
  END IF;
END;
$$;

CREATE FUNCTION pg_temp.page_posts(p_alert_id uuid) RETURNS integer
LANGUAGE sql AS $$
  SELECT count(*)::integer
  FROM net.http_request_queue q
  WHERE q.url LIKE '%/page-operator'
    AND convert_from(q.body, 'UTF8')::jsonb ->> 'alert_id' = p_alert_id::text
$$;

CREATE FUNCTION pg_temp.all_page_posts() RETURNS integer
LANGUAGE sql AS $$
  SELECT count(*)::integer FROM net.http_request_queue q WHERE q.url LIKE '%/page-operator'
$$;

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', p_uid::text, 'role', 'authenticated')::text, true);
END;
$$;

CREATE FUNCTION pg_temp.act_as_passcode(p_uid uuid, p_show uuid, p_role text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_uid::text,
    'role', 'authenticated',
    'is_anonymous', true,
    'app_metadata', jsonb_build_object(
      'kind', 'ringside_passcode', 'show_id', p_show, 'ringside_role', p_role,
      'passcode_generation', '2026-10-10T00:00:00Z'))::text, true);
END;
$$;

GRANT EXECUTE ON FUNCTION pg_temp.act_as(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.act_as_passcode(uuid, uuid, text) TO anon, authenticated;

-- People: A site admin; N signed in, no role anywhere; J a judge assigned at the show; K a judge
-- whose assignment names only the class (show_id NULL), the shape ringside scoring accepts.
INSERT INTO public.people (id, first_name, last_name, email, auth_user_id)
VALUES
  ('00000000-0000-0000-0000-0000002402a1', 'Report', 'AdminA', 'myk9-2402-r-a@example.test', NULL),
  ('00000000-0000-0000-0000-0000002402a2', 'Report', 'NobodyN', 'myk9-2402-r-n@example.test', NULL),
  ('00000000-0000-0000-0000-0000002402a3', 'Report', 'JudgeJ', 'myk9-2402-r-j@example.test', NULL),
  ('00000000-0000-0000-0000-0000002402a4', 'Report', 'JudgeK', 'myk9-2402-r-k@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-0000002402b1', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2402-r-a@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-0000002402b2', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2402-r-n@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-0000002402b3', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2402-r-j@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-0000002402b5', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2402-r-k@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  -- A ringside passcode session: an anonymous user with no people row.
  ('00000000-0000-0000-0000-0000002402b4', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', NULL, '', NULL, now(), now(),
   '{}', '{}', false, false, true);

UPDATE public.people p
   SET auth_user_id = v.auth_user
  FROM (VALUES
    ('00000000-0000-0000-0000-0000002402a1'::uuid, '00000000-0000-0000-0000-0000002402b1'::uuid),
    ('00000000-0000-0000-0000-0000002402a2'::uuid, '00000000-0000-0000-0000-0000002402b2'::uuid),
    ('00000000-0000-0000-0000-0000002402a3'::uuid, '00000000-0000-0000-0000-0000002402b3'::uuid),
    ('00000000-0000-0000-0000-0000002402a4'::uuid, '00000000-0000-0000-0000-0000002402b5'::uuid)
  ) AS v(person, auth_user)
 WHERE p.id = v.person;

INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-0000002402a1'::uuid, r.id, true,
       '00000000-0000-0000-0000-0000002402b1'::uuid
  FROM public.roles r WHERE r.name = 'site_admin';

INSERT INTO public.clubs (id, name) VALUES
  ('00000000-0000-0000-0000-0000002402c1', 'MYK9-2402 Report Club');
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status) VALUES
  ('00000000-0000-0000-0000-0000002402d1', 'MYK9-2402 Report Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-0000002402c1', 'published'),
  ('00000000-0000-0000-0000-0000002402d2', 'MYK9-2402 Other Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-0000002402c1', 'published'),
  ('00000000-0000-0000-0000-0000002402d3', 'MYK9-2402 Deleted Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-0000002402c1', 'published'),
  ('00000000-0000-0000-0000-0000002402d4', 'MYK9-2402 Deleted Trial Show', 'AKC', current_date,
   current_date, '00000000-0000-0000-0000-0000002402c1', 'published');
-- Show d1 runs at UTC+14, so its show-local day is often not the UTC or New York day; show d2
-- has no trial and falls back to America/New_York.
INSERT INTO public.trials (id, show_id, name, date, registry_id, timezone) VALUES
  ('00000000-0000-0000-0000-0000002402e1', '00000000-0000-0000-0000-0000002402d1',
   'MYK9-2402 Report Trial', current_date, 'AKC', 'Pacific/Kiritimati');
-- Soft-deleted trials never pick the show-local day. Show d1's deleted trial sorts first (an
-- earlier date) in Pacific/Pago_Pago, 25 hours behind Kiritimati, so it always names another
-- day. Show d4's only trial is deleted, in whichever of Kiritimati or Pago_Pago is on a
-- different day from New York right now, so the fallback is visible whatever the hour.
INSERT INTO public.trials (id, show_id, name, date, registry_id, timezone, deleted_at) VALUES
  ('00000000-0000-0000-0000-0000002402e0', '00000000-0000-0000-0000-0000002402d1',
   'MYK9-2402 Deleted Trial', current_date - 1, 'AKC', 'Pacific/Pago_Pago', now()),
  ('00000000-0000-0000-0000-0000002402e4', '00000000-0000-0000-0000-0000002402d4',
   'MYK9-2402 Only Trial Deleted', current_date, 'AKC',
   CASE WHEN (now() AT TIME ZONE 'Pacific/Kiritimati')::date
             <> (now() AT TIME ZONE 'America/New_York')::date
        THEN 'Pacific/Kiritimati' ELSE 'Pacific/Pago_Pago' END,
   now());
INSERT INTO public.classes (id, trial_id, name, status, element, level, section) VALUES
  ('00000000-0000-0000-0000-0000002402f1', '00000000-0000-0000-0000-0000002402e1',
   'Interior Novice A', 'upcoming', 'Interior', 'Novice', 'A'),
  ('00000000-0000-0000-0000-0000002402f2', '00000000-0000-0000-0000-0000002402e1',
   'Exterior Novice A', 'upcoming', 'Exterior', 'Novice', 'A');
INSERT INTO public.judge_assignments (person_id, show_id, trial_id, class_id, status, confirmed_at)
VALUES ('00000000-0000-0000-0000-0000002402a3', '00000000-0000-0000-0000-0000002402d1',
        '00000000-0000-0000-0000-0000002402e1', '00000000-0000-0000-0000-0000002402f1',
        'confirmed', now()),
       -- K: class only, the shape ringside_update_entry authorizes a judge by.
       ('00000000-0000-0000-0000-0000002402a4', NULL, NULL,
        '00000000-0000-0000-0000-0000002402f2', 'confirmed', now());
INSERT INTO public.show_passcodes (show_id, role, passcode_hash, created_at, person_id) VALUES
  ('00000000-0000-0000-0000-0000002402d1', 'steward', 'myk9-2402-r-steward-1',
   '2026-10-10T00:00:00Z', NULL),
  ('00000000-0000-0000-0000-0000002402d2', 'steward', 'myk9-2402-r-steward-2',
   '2026-10-10T00:00:00Z', NULL);

-- anon: refused.
SET LOCAL ROLE anon;
DO $$
BEGIN
  BEGIN
    PERFORM public.report_show_day_problem('short_download', NULL);
    RAISE EXCEPTION 'FAIL MYK9-2402: anon reported a show-day problem';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'PASS MYK9-2402 anon is refused';
END;
$$;
RESET ROLE;

-- Signed in with no role: argument checks and the role check.
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b2');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM public.report_show_day_problem('score_stuck', NULL);
    RAISE EXCEPTION 'FAIL MYK9-2402: score_stuck with no show was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM public.report_show_day_problem('refund_html', NULL);
    RAISE EXCEPTION 'FAIL MYK9-2402: an unknown kind was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM public.report_show_day_problem('score_stuck', '00000000-0000-0000-0000-0000002402d1');
    RAISE EXCEPTION 'FAIL MYK9-2402: score_stuck without a role at the show was accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.report_show_day_problem('short_download', '00000000-0000-0000-0000-0000002402d1');
    RAISE EXCEPTION 'FAIL MYK9-2402: short_download for a show without a role was accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'PASS MYK9-2402 bad arguments and a missing show role are refused';
END;
$$;
RESET ROLE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.operator_alerts WHERE source = 'report_show_day_problem') THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a refused call left an alert row';
  END IF;
END;
$$;

CREATE TEMPORARY TABLE myk9_2402_report (step text PRIMARY KEY, value text) ON COMMIT DROP;
GRANT SELECT, INSERT ON myk9_2402_report TO authenticated;
INSERT INTO myk9_2402_report VALUES ('base', pg_temp.all_page_posts()::text);
CREATE FUNCTION pg_temp.new_posts() RETURNS integer LANGUAGE sql AS $$
  SELECT pg_temp.all_page_posts() - (SELECT value::integer FROM myk9_2402_report WHERE step = 'base')
$$;

CREATE FUNCTION pg_temp.day_in(p_tz text) RETURNS text LANGUAGE sql AS $$
  SELECT to_char((now() AT TIME ZONE p_tz)::date, 'YYYY-MM-DD')
$$;
CREATE FUNCTION pg_temp.platform_key() RETURNS text LANGUAGE sql AS $$
  SELECT 'short_download:platform:' || pg_temp.day_in('America/New_York')
$$;

-- short_download with no show: any signed-in caller (here the site admin, who needs no role
-- for a platform row), one platform-level row. Then the same caller reports a show: the key
-- names the show, so the platform report does not swallow it.
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b1');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  INSERT INTO myk9_2402_report VALUES
    ('platform', public.report_show_day_problem('short_download', NULL)),
    ('show_after_platform',
     public.report_show_day_problem('short_download', '00000000-0000-0000-0000-0000002402d2'));
END;
$$;
RESET ROLE;

DO $$
DECLARE
  v_row public.operator_alerts;
BEGIN
  IF (SELECT value FROM myk9_2402_report WHERE step = 'platform') IS DISTINCT FROM 'reported' THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a null-show short download returned % (expected reported)',
      (SELECT value FROM myk9_2402_report WHERE step = 'platform');
  END IF;
  IF (SELECT value FROM myk9_2402_report WHERE step = 'show_after_platform') IS DISTINCT FROM 'reported' THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a platform report swallowed the same caller''s show report (%)',
      (SELECT value FROM myk9_2402_report WHERE step = 'show_after_platform');
  END IF;
  SELECT * INTO v_row FROM public.operator_alerts
   WHERE source = 'report_show_day_problem' AND dedupe_key = pg_temp.platform_key();
  IF NOT FOUND OR NOT v_row.urgent OR v_row.page_kind <> 'short_download'
     OR v_row.page_show_id IS NOT NULL OR v_row.page_state <> 'pending'
     OR v_row.resolved_at IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: platform row is wrong: %', to_jsonb(v_row);
  END IF;
  IF pg_temp.page_posts(v_row.id) <> 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the insert trigger posted % times (expected 1)', pg_temp.page_posts(v_row.id);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.operator_alerts
     WHERE source = 'report_show_day_problem'
       AND dedupe_key = 'short_download:00000000-0000-0000-0000-0000002402d2:'
         || pg_temp.day_in('America/New_York')
  ) THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a show with no trial is not keyed by the New York day';
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 platform short download: one urgent row keyed by day, paged once; a show report by the same caller still reports';
END;
$$;

-- The same key again, from the same caller and from a different identity: already_open, one
-- row, no page.
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b1');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  INSERT INTO myk9_2402_report VALUES
    ('same_caller', public.report_show_day_problem('short_download', NULL));
END;
$$;
RESET ROLE;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b2');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  INSERT INTO myk9_2402_report VALUES
    ('other_caller', public.report_show_day_problem('short_download', NULL));
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM myk9_2402_report
       WHERE step IN ('same_caller', 'other_caller') AND value = 'already_open') <> 2 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a repeat of an open key did not answer already_open';
  END IF;
  IF (SELECT count(*) FROM public.operator_alerts
       WHERE source = 'report_show_day_problem' AND dedupe_key = pg_temp.platform_key()) <> 1
     OR pg_temp.new_posts() <> 2 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the same key twice made a second row or page (% posts)',
      pg_temp.new_posts();
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 the same key twice pages once, whoever calls';
END;
$$;

-- The owner resolves the alert; a report the same show-local day still answers already_open
-- and pages nobody, and the key index refuses a second row even when written directly.
UPDATE public.operator_alerts SET resolved_at = now()
 WHERE source = 'report_show_day_problem' AND dedupe_key = pg_temp.platform_key();
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b2');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  INSERT INTO myk9_2402_report VALUES
    ('after_resolve', public.report_show_day_problem('short_download', NULL));
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT value FROM myk9_2402_report WHERE step = 'after_resolve') IS DISTINCT FROM 'already_open' THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a resolved key re-paged the same day (%)',
      (SELECT value FROM myk9_2402_report WHERE step = 'after_resolve');
  END IF;
  IF (SELECT count(*) FROM public.operator_alerts
       WHERE source = 'report_show_day_problem' AND dedupe_key = pg_temp.platform_key()) <> 1
     OR pg_temp.new_posts() <> 2 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a resolved key made a second row or page (% posts)', pg_temp.new_posts();
  END IF;
  BEGIN
    INSERT INTO public.operator_alerts (source, severity, title, dedupe_key)
    VALUES ('report_show_day_problem', 'error', 'duplicate', pg_temp.platform_key());
    RAISE EXCEPTION 'FAIL MYK9-2402: the key index allowed a second row for a resolved key';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  RAISE NOTICE 'PASS MYK9-2402 a resolved row the same day still answers already_open';
END;
$$;

-- The next show-local day is a new key and pages again. now() is fixed inside the
-- transaction, so the existing row is moved to yesterday instead.
UPDATE public.operator_alerts
   SET dedupe_key = 'short_download:platform:'
       || to_char((now() AT TIME ZONE 'America/New_York')::date - 1, 'YYYY-MM-DD')
 WHERE source = 'report_show_day_problem' AND dedupe_key = pg_temp.platform_key();
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b2');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  INSERT INTO myk9_2402_report VALUES
    ('next_day', public.report_show_day_problem('short_download', NULL));
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT value FROM myk9_2402_report WHERE step = 'next_day') IS DISTINCT FROM 'reported'
     OR pg_temp.new_posts() <> 3 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the next show-local day did not page (%, % posts)',
      (SELECT value FROM myk9_2402_report WHERE step = 'next_day'), pg_temp.new_posts();
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 the next show-local day pages again';
END;
$$;

-- A soft-deleted show has no role for anyone, a site admin included.
UPDATE public.shows SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-0000002402d3';
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b1');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM public.report_show_day_problem('score_stuck', '00000000-0000-0000-0000-0000002402d3');
    RAISE EXCEPTION 'FAIL MYK9-2402: a report for a soft-deleted show was accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'PASS MYK9-2402 a soft-deleted show is refused';
END;
$$;
RESET ROLE;

-- A role at the show: site admin, assigned judge, steward passcode for THIS show.
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b1');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  INSERT INTO myk9_2402_report VALUES
    ('admin', public.report_show_day_problem('score_stuck', '00000000-0000-0000-0000-0000002402d1'));
END;
$$;
RESET ROLE;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b3');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  INSERT INTO myk9_2402_report VALUES
    ('judge', public.report_show_day_problem('short_download', '00000000-0000-0000-0000-0000002402d1'));
END;
$$;
RESET ROLE;
SELECT pg_temp.act_as_passcode('00000000-0000-0000-0000-0000002402b4',
  '00000000-0000-0000-0000-0000002402d2', 'steward');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM public.report_show_day_problem('score_stuck', '00000000-0000-0000-0000-0000002402d1');
    RAISE EXCEPTION 'FAIL MYK9-2402: another show''s passcode reported for this show';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  INSERT INTO myk9_2402_report VALUES
    ('passcode', public.report_show_day_problem('score_stuck', '00000000-0000-0000-0000-0000002402d2'));
END;
$$;
RESET ROLE;

DO $$
DECLARE
  v_row public.operator_alerts;
BEGIN
  IF (SELECT count(*) FROM myk9_2402_report
       WHERE step IN ('admin', 'judge', 'passcode') AND value = 'reported') <> 3 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a caller with a show role was not accepted';
  END IF;
  SELECT * INTO v_row FROM public.operator_alerts
   WHERE source = 'report_show_day_problem'
     AND dedupe_key = 'score_stuck:00000000-0000-0000-0000-0000002402d1:'
       || pg_temp.day_in('Pacific/Kiritimati');
  IF NOT FOUND OR NOT v_row.urgent OR v_row.page_kind <> 'score_stuck'
     OR v_row.page_show_id IS DISTINCT FROM '00000000-0000-0000-0000-0000002402d1'::uuid THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the score_stuck row is wrong (a deleted trial may have picked the day): %; keys %',
      to_jsonb(v_row),
      (SELECT array_agg(dedupe_key) FROM public.operator_alerts
        WHERE source = 'report_show_day_problem' AND dedupe_key LIKE 'score_stuck:%2402d1%');
  END IF;
  IF pg_temp.page_posts(v_row.id) <> 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the score_stuck row posted % times', pg_temp.page_posts(v_row.id);
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 a show role reports; the row names the verified show and its show-local day';
END;
$$;

-- A judge whose assignment names only the class (show_id NULL) can score there, so can report.
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b5');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  INSERT INTO myk9_2402_report VALUES
    ('class_judge', public.report_show_day_problem('score_stuck', '00000000-0000-0000-0000-0000002402d1'));
EXCEPTION WHEN insufficient_privilege THEN
  RAISE EXCEPTION 'FAIL MYK9-2402: a judge assigned by class only (show_id NULL) was refused';
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT value FROM myk9_2402_report WHERE step = 'class_judge') NOT IN ('reported', 'already_open') THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the class-only judge''s report returned %',
      (SELECT value FROM myk9_2402_report WHERE step = 'class_judge');
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 a judge assigned by class only reports, like one assigned by show';
END;
$$;

-- A show whose only trial is soft-deleted falls back to the New York day.
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b1');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  INSERT INTO myk9_2402_report VALUES
    ('deleted_trial_show',
     public.report_show_day_problem('short_download', '00000000-0000-0000-0000-0000002402d4'));
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT value FROM myk9_2402_report WHERE step = 'deleted_trial_show') IS DISTINCT FROM 'reported' THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the deleted-trial show report returned %',
      (SELECT value FROM myk9_2402_report WHERE step = 'deleted_trial_show');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.operator_alerts
     WHERE source = 'report_show_day_problem'
       AND dedupe_key = 'short_download:00000000-0000-0000-0000-0000002402d4:'
         || pg_temp.day_in('America/New_York')
  ) THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a show whose only trial is deleted did not fall back to the New York day: %',
      (SELECT array_agg(dedupe_key) FROM public.operator_alerts
        WHERE source = 'report_show_day_problem' AND dedupe_key LIKE '%2402d4%');
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 a deleted trial never picks the day; with none live the New York day is used';
END;
$$;

-- A deleted class or trial never authorizes a judge (soft_delete_class and soft_delete_trial keep
-- the assignment row). K's only class is deleted: refused. Then K's class is live again but its
-- trial is deleted: K is refused, and so is J, whose assignment names the show but whose class
-- and trial are in that deleted trial.
UPDATE public.classes SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-0000002402f2';
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b5');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  PERFORM public.report_show_day_problem('score_stuck', '00000000-0000-0000-0000-0000002402d1');
  RAISE EXCEPTION 'FAIL MYK9-2402: a judge whose only class is deleted reported for the show';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END;
$$;
RESET ROLE;
UPDATE public.classes SET deleted_at = NULL WHERE id = '00000000-0000-0000-0000-0000002402f2';
UPDATE public.trials SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-0000002402e1';
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b5');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  PERFORM public.report_show_day_problem('score_stuck', '00000000-0000-0000-0000-0000002402d1');
  RAISE EXCEPTION 'FAIL MYK9-2402: a class-only judge whose trial is deleted reported for the show';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END;
$$;
RESET ROLE;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b3');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  PERFORM public.report_show_day_problem('score_stuck', '00000000-0000-0000-0000-0000002402d1');
  RAISE EXCEPTION 'FAIL MYK9-2402: a judge whose assigned trial is deleted reported for the show';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END;
$$;
RESET ROLE;
DO $$
BEGIN
  RAISE NOTICE 'PASS MYK9-2402 a deleted class or trial never authorizes a judge';
END;
$$;

-- The shared judge predicate, exercised through the PUBLIC surfaces only (authenticated has no USAGE
-- on schema private): ringside_update_entry (class-scoped) and report_show_day_problem (show-wide).
-- A refusal is asserted by its exact SQLSTATE AND message, so a lookup or permission error cannot
-- satisfy it. The trial is live again. J is assigned to F1, K to F2 (class only), N to nothing.
UPDATE public.trials SET deleted_at = NULL WHERE id = '00000000-0000-0000-0000-0000002402e1';
UPDATE public.ringside_containment
   SET state = 'armed', tripped_at = NULL, trip_conflict_delta = NULL, trip_reason = NULL;
-- Scoring classes run (as 1863's fixture): a manual status keeps the recompute from re-deriving it.
UPDATE public.classes SET status = 'in_progress', status_source = 'manual'
 WHERE id IN ('00000000-0000-0000-0000-0000002402f1', '00000000-0000-0000-0000-0000002402f2');
INSERT INTO public.dogs (id, name, call_name, breed) VALUES
  ('00000000-0000-0000-0000-0000002402a5', 'MYK9-2402 Dog One', 'One', 'Beagle'),
  ('00000000-0000-0000-0000-0000002402a6', 'MYK9-2402 Dog Two', 'Two', 'Beagle');
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary) VALUES
  ('00000000-0000-0000-0000-0000002402a5', 'AKC', 'SR2402001', true),
  ('00000000-0000-0000-0000-0000002402a6', 'AKC', 'SR2402002', true);
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, armband, run_order, check_in_status)
VALUES
  ('00000000-0000-0000-0000-0000002402e5', '00000000-0000-0000-0000-0000002402a5',
   '00000000-0000-0000-0000-0000002402f1', '00000000-0000-0000-0000-0000002402d1',
   '00000000-0000-0000-0000-0000002402e1', 'confirmed', '1', 1, 'no-status'),
  ('00000000-0000-0000-0000-0000002402e6', '00000000-0000-0000-0000-0000002402a6',
   '00000000-0000-0000-0000-0000002402f2', '00000000-0000-0000-0000-0000002402d1',
   '00000000-0000-0000-0000-0000002402e1', 'confirmed', '2', 1, 'no-status');

-- Check in, then score: 'ok', or the SQLSTATE and message of the refusal.
CREATE FUNCTION pg_temp.try_score(p_entry uuid) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM public.ringside_update_entry(p_entry, jsonb_build_object('check_in_status', 'checked-in'), NULL);
  PERFORM public.ringside_update_entry(
    p_entry,
    jsonb_build_object('is_scored', true, 'result_status', 'qualified', 'search_time_seconds', 30),
    NULL);
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE || ':' || SQLERRM;
END;
$$;
-- The report: 'ok', or the SQLSTATE and message of the refusal.
CREATE FUNCTION pg_temp.try_report() RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM public.report_show_day_problem('score_stuck', '00000000-0000-0000-0000-0000002402d1');
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE || ':' || SQLERRM;
END;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.try_score(uuid), pg_temp.try_report() TO authenticated;

-- K (class only, F2): scores F2's entry, refused on F1's.
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b5');
SET LOCAL ROLE authenticated;
INSERT INTO myk9_2402_report VALUES
  ('k_f2', pg_temp.try_score('00000000-0000-0000-0000-0000002402e6')),
  ('k_f1', pg_temp.try_score('00000000-0000-0000-0000-0000002402e5'));
RESET ROLE;
-- J (F1): scores F1's entry, refused on F2's.
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b3');
SET LOCAL ROLE authenticated;
INSERT INTO myk9_2402_report VALUES
  ('j_f1', pg_temp.try_score('00000000-0000-0000-0000-0000002402e5')),
  ('j_f2', pg_temp.try_score('00000000-0000-0000-0000-0000002402e6'));
RESET ROLE;
-- N (no assignment): refused on both entries and by the report.
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b2');
SET LOCAL ROLE authenticated;
INSERT INTO myk9_2402_report VALUES
  ('n_f1', pg_temp.try_score('00000000-0000-0000-0000-0000002402e5')),
  ('n_f2', pg_temp.try_score('00000000-0000-0000-0000-0000002402e6')),
  ('n_report', pg_temp.try_report());
RESET ROLE;
-- N now holds a trial-only assignment (no class, no show_id): still refused by both.
INSERT INTO public.judge_assignments (person_id, show_id, trial_id, class_id, status, confirmed_at)
VALUES ('00000000-0000-0000-0000-0000002402a2', NULL, '00000000-0000-0000-0000-0000002402e1', NULL,
        'confirmed', now());
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b2');
SET LOCAL ROLE authenticated;
INSERT INTO myk9_2402_report VALUES
  ('n_trial_f1', pg_temp.try_score('00000000-0000-0000-0000-0000002402e5')),
  ('n_trial_report', pg_temp.try_report());
RESET ROLE;
DO $$
DECLARE
  v_step text;
BEGIN
  FOREACH v_step IN ARRAY ARRAY['k_f2', 'j_f1'] LOOP
    IF (SELECT value FROM myk9_2402_report WHERE step = v_step) IS DISTINCT FROM 'ok' THEN
      RAISE EXCEPTION 'FAIL MYK9-2402: % was not authorized to score their own class: %',
        v_step, (SELECT value FROM myk9_2402_report WHERE step = v_step);
    END IF;
  END LOOP;
  FOREACH v_step IN ARRAY ARRAY['k_f1', 'j_f2', 'n_f1', 'n_f2', 'n_trial_f1'] LOOP
    IF (SELECT value FROM myk9_2402_report WHERE step = v_step)
       NOT LIKE '42501:Not authorized to update entry %' THEN
      RAISE EXCEPTION 'FAIL MYK9-2402: % was not refused by ringside_update_entry: %',
        v_step, (SELECT value FROM myk9_2402_report WHERE step = v_step);
    END IF;
  END LOOP;
  FOREACH v_step IN ARRAY ARRAY['n_report', 'n_trial_report'] LOOP
    IF (SELECT value FROM myk9_2402_report WHERE step = v_step) IS DISTINCT FROM '42501:Permission denied' THEN
      RAISE EXCEPTION 'FAIL MYK9-2402: % was not refused by the report: %',
        v_step, (SELECT value FROM myk9_2402_report WHERE step = v_step);
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS MYK9-2402 the shared judge predicate: class-scoped for scoring, show-wide for the report, no trial-only grant';
END;
$$;

-- MYK9-2785: the shared predicate counts a LIVE person only. J's person record is soft-deleted;
-- soft_delete_person keeps the assignment and the auth_user_id link. J is refused on F1's entry,
-- the class J scored above, and by the report.
UPDATE public.people SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-0000002402a3';
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b3');
SET LOCAL ROLE authenticated;
INSERT INTO myk9_2402_report VALUES
  ('deleted_j_f1', pg_temp.try_score('00000000-0000-0000-0000-0000002402e5')),
  ('deleted_j_report', pg_temp.try_report());
RESET ROLE;
UPDATE public.people SET deleted_at = NULL WHERE id = '00000000-0000-0000-0000-0000002402a3';
DO $$
BEGIN
  IF (SELECT value FROM myk9_2402_report WHERE step = 'deleted_j_f1')
     NOT LIKE '42501:Not authorized to update entry %' THEN
    RAISE EXCEPTION 'FAIL MYK9-2785: a deleted judge was not refused by ringside_update_entry: %',
      (SELECT value FROM myk9_2402_report WHERE step = 'deleted_j_f1');
  END IF;
  IF (SELECT value FROM myk9_2402_report WHERE step = 'deleted_j_report') IS DISTINCT FROM '42501:Permission denied' THEN
    RAISE EXCEPTION 'FAIL MYK9-2785: a deleted judge was not refused by the report: %',
      (SELECT value FROM myk9_2402_report WHERE step = 'deleted_j_report');
  END IF;
  RAISE NOTICE 'PASS MYK9-2785 a deleted judge''s account is refused by the shared judge predicate';
END;
$$;

ROLLBACK;
