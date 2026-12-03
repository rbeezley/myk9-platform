-- MYK9-2402 (PR2b): public.report_show_day_problem.
-- Migration: 20261203201700_myk9_2402_report_show_day_problem.sql.
--
-- Covers: anon refused; score_stuck with a NULL show refused; an unknown kind refused;
-- a caller with no role at the show refused (both kinds); a role at the show accepted
-- (site admin, assigned judge, steward passcode for this show, not another show's);
-- short_download with a NULL show allowed for any signed-in caller (platform-level row
-- with no page_show_id); the row is urgent, keyed by kind and show with no date, and the
-- insert trigger posts it to page-operator exactly once; a second report keeps one row
-- and does not page again; the per-caller-and-kind rate limit.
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

-- People: A site admin; N signed in, no role anywhere; J a judge assigned at the show.
INSERT INTO public.people (id, first_name, last_name, email, auth_user_id)
VALUES
  ('00000000-0000-0000-0000-0000002402a1', 'Report', 'AdminA', 'myk9-2402-r-a@example.test', NULL),
  ('00000000-0000-0000-0000-0000002402a2', 'Report', 'NobodyN', 'myk9-2402-r-n@example.test', NULL),
  ('00000000-0000-0000-0000-0000002402a3', 'Report', 'JudgeJ', 'myk9-2402-r-j@example.test', NULL);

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
  -- A ringside passcode session: an anonymous user with no people row.
  ('00000000-0000-0000-0000-0000002402b4', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', NULL, '', NULL, now(), now(),
   '{}', '{}', false, false, true);

UPDATE public.people p
   SET auth_user_id = v.auth_user
  FROM (VALUES
    ('00000000-0000-0000-0000-0000002402a1'::uuid, '00000000-0000-0000-0000-0000002402b1'::uuid),
    ('00000000-0000-0000-0000-0000002402a2'::uuid, '00000000-0000-0000-0000-0000002402b2'::uuid),
    ('00000000-0000-0000-0000-0000002402a3'::uuid, '00000000-0000-0000-0000-0000002402b3'::uuid)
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
   '00000000-0000-0000-0000-0000002402c1', 'published');
INSERT INTO public.trials (id, show_id, name, date, registry_id) VALUES
  ('00000000-0000-0000-0000-0000002402e1', '00000000-0000-0000-0000-0000002402d1',
   'MYK9-2402 Report Trial', current_date, 'AKC');
INSERT INTO public.classes (id, trial_id, name, status, element, level, section) VALUES
  ('00000000-0000-0000-0000-0000002402f1', '00000000-0000-0000-0000-0000002402e1',
   'Interior Novice A', 'upcoming', 'Interior', 'Novice', 'A');
INSERT INTO public.judge_assignments (person_id, show_id, trial_id, class_id, status, confirmed_at)
VALUES ('00000000-0000-0000-0000-0000002402a3', '00000000-0000-0000-0000-0000002402d1',
        '00000000-0000-0000-0000-0000002402e1', '00000000-0000-0000-0000-0000002402f1',
        'confirmed', now());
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
  IF EXISTS (SELECT 1 FROM public.show_day_problem_reports) THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a refused call used up the rate limit';
  END IF;
END;
$$;

CREATE TEMPORARY TABLE myk9_2402_report (step text PRIMARY KEY, value text) ON COMMIT DROP;
GRANT SELECT, INSERT ON myk9_2402_report TO authenticated;
INSERT INTO myk9_2402_report VALUES ('base', pg_temp.all_page_posts()::text);
CREATE FUNCTION pg_temp.new_posts() RETURNS integer LANGUAGE sql AS $$
  SELECT pg_temp.all_page_posts() - (SELECT value::integer FROM myk9_2402_report WHERE step = 'base')
$$;

-- short_download with no show: any signed-in caller (here the site admin, who needs no role
-- for a platform row), one platform-level row. Then the same caller reports a show: the
-- ledger is keyed on the dedupe key, so the platform report does not swallow it.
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
   WHERE source = 'report_show_day_problem' AND dedupe_key = 'short_download:platform';
  IF NOT v_row.urgent OR v_row.page_kind <> 'short_download' OR v_row.page_show_id IS NOT NULL
     OR v_row.page_state <> 'pending' OR v_row.resolved_at IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: platform row is wrong: %', to_jsonb(v_row);
  END IF;
  IF pg_temp.page_posts(v_row.id) <> 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the insert trigger posted % times (expected 1)', pg_temp.page_posts(v_row.id);
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 platform short download: one urgent row, paged once; a show report by the same caller still reports';
END;
$$;

-- Per-caller limit, isolated from the per-key window: the alert is aged past 30 minutes while
-- the caller's ledger row is fresh, so only the 5-minute caller limit can refuse the repeat.
UPDATE public.operator_alerts SET created_at = now() - interval '1 hour'
 WHERE source = 'report_show_day_problem' AND dedupe_key = 'short_download:platform';
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b1');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  INSERT INTO myk9_2402_report VALUES
    ('limited', public.report_show_day_problem('short_download', NULL));
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT value FROM myk9_2402_report WHERE step = 'limited') IS DISTINCT FROM 'rate_limited' THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a repeat inside 5 minutes was not rate limited (%)',
      (SELECT value FROM myk9_2402_report WHERE step = 'limited');
  END IF;
  IF pg_temp.new_posts() <> 2 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a caller-limited repeat paged again (% posts)', pg_temp.new_posts();
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 a repeat from the same caller and key is rate limited';
END;
$$;
-- Back inside the per-key window for the steps below.
UPDATE public.operator_alerts SET created_at = now()
 WHERE source = 'report_show_day_problem' AND dedupe_key = 'short_download:platform';

-- Per-key limit: after the owner resolves the alert, a second identity reporting the same
-- key within 30 minutes is limited and posts no page.
UPDATE public.operator_alerts SET resolved_at = now()
 WHERE source = 'report_show_day_problem' AND dedupe_key = 'short_download:platform';
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b2');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  INSERT INTO myk9_2402_report VALUES
    ('new_identity', public.report_show_day_problem('short_download', NULL));
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT value FROM myk9_2402_report WHERE step = 'new_identity') IS DISTINCT FROM 'rate_limited' THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a new identity re-paged a resolved key inside 30 minutes (%)',
      (SELECT value FROM myk9_2402_report WHERE step = 'new_identity');
  END IF;
  IF (SELECT count(*) FROM public.operator_alerts
       WHERE source = 'report_show_day_problem' AND dedupe_key = 'short_download:platform') <> 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a new identity inserted a second platform row';
  END IF;
  IF pg_temp.new_posts() <> 2 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: expected 2 page posts so far (platform, show d2), saw %', pg_temp.new_posts();
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 a new identity cannot re-page a resolved key inside 30 minutes';
END;
$$;

-- After 30 minutes a report for a resolved key is a new incident and pages again.
UPDATE public.operator_alerts SET created_at = now() - interval '1 hour'
 WHERE source = 'report_show_day_problem' AND dedupe_key = 'short_download:platform';
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b2');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  INSERT INTO myk9_2402_report VALUES
    ('after_window', public.report_show_day_problem('short_download', NULL));
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT value FROM myk9_2402_report WHERE step = 'after_window') IS DISTINCT FROM 'reported'
     OR pg_temp.new_posts() <> 3 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a report after the window did not page (%, % posts)',
      (SELECT value FROM myk9_2402_report WHERE step = 'after_window'), pg_temp.new_posts();
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 a new incident after 30 minutes pages again';
END;
$$;

-- Dedupe: an alert still open past the window is kept, not duplicated, and never pages again.
UPDATE public.operator_alerts SET created_at = now() - interval '2 hours'
 WHERE source = 'report_show_day_problem' AND dedupe_key = 'short_download:platform'
   AND resolved_at IS NULL;
UPDATE public.show_day_problem_reports SET last_reported_at = now() - interval '10 minutes';
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000002402b3');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  INSERT INTO myk9_2402_report VALUES
    ('again', public.report_show_day_problem('short_download', NULL));
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT value FROM myk9_2402_report WHERE step = 'again') IS DISTINCT FROM 'already_open' THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a report on an open key returned % (expected already_open)',
      (SELECT value FROM myk9_2402_report WHERE step = 'again');
  END IF;
  IF (SELECT count(*) FROM public.operator_alerts
       WHERE source = 'report_show_day_problem' AND dedupe_key = 'short_download:platform'
         AND resolved_at IS NULL) <> 1 OR pg_temp.new_posts() <> 3 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: an open key was duplicated or paged again';
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 a report on an open key keeps one row and does not page again';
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
   WHERE source = 'report_show_day_problem' AND dedupe_key = 'score_stuck:00000000-0000-0000-0000-0000002402d1';
  IF NOT FOUND OR NOT v_row.urgent OR v_row.page_kind <> 'score_stuck'
     OR v_row.page_show_id IS DISTINCT FROM '00000000-0000-0000-0000-0000002402d1'::uuid THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the score_stuck row is wrong: %', to_jsonb(v_row);
  END IF;
  IF pg_temp.page_posts(v_row.id) <> 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the score_stuck row posted % times', pg_temp.page_posts(v_row.id);
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 a show role reports; the row names the verified show';
END;
$$;

ROLLBACK;
