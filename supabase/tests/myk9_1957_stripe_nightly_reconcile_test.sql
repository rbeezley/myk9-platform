-- MYK9-1957: the nightly Stripe reconciliation's database half, against the real triggers,
-- table and RPCs (20261129033100_myk9_1957_stripe_nightly_reconcile.sql).
--
-- Asserts:
--   1. platform_settings.stripe_livemode_since is stamped when stripe_livemode is switched
--      on, is never written by a client, survives an unrelated update, and the switch back
--      to test mode is refused (MK957) unless the SQL-session escape is set, which also
--      clears the stamp;
--   2. private.stripe_reconciliation_status holds one row with scheduled_at and no result
--      yet, has RLS on and forced, and no privilege for anon, authenticated or service_role;
--   3. record_stripe_reconciliation_result refuses a non-object or an unknown status, stores
--      a result with finished_at, and a second call replaces it (still one row);
--      stripe_reconciliation_last_result reads it back; a result with unknown pending
--      refund ids (null or absent) keeps the stored ones, and [] replaces them;
--   4. both RPCs are service_role only (proacl);
--   5. nightly-stripe-reconcile runs at 03:30 UTC, posts to cron-stripe-reconcile and reads
--      its secrets from Vault.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.

BEGIN;

-- format('%s', boolean) prints t / f.
CREATE TEMP TABLE t1957_expect (label text, got text, want text) ON COMMIT DROP;

-- ── 0. A known start: test mode, no cutover ──────────────────────────────────────────────
SET LOCAL myk9.allow_stripe_livemode_revert = 'on';
SET LOCAL ROLE service_role;
UPDATE public.platform_settings SET stripe_livemode = false WHERE id = true;
RESET ROLE;
SET LOCAL myk9.allow_stripe_livemode_revert = 'off';

-- ── 1. The cutover stamp and the one-way switch ──────────────────────────────────────────
SET LOCAL ROLE service_role;
UPDATE public.platform_settings SET stripe_livemode_since = '2020-01-01' WHERE id = true;
RESET ROLE;

INSERT INTO t1957_expect
SELECT '1a a client cannot write the stamp in test mode',
       format('live=%s since=%s', stripe_livemode, COALESCE(stripe_livemode_since::text, 'null')),
       'live=f since=null'
  FROM public.platform_settings WHERE id = true;

SET LOCAL ROLE service_role;
UPDATE public.platform_settings SET stripe_livemode = true WHERE id = true;
RESET ROLE;

INSERT INTO t1957_expect
SELECT '1b switching live on stamps the cutover',
       format('live=%s stamped_now=%s', stripe_livemode, stripe_livemode_since = now()),
       'live=t stamped_now=t'
  FROM public.platform_settings WHERE id = true;

SET LOCAL ROLE service_role;
UPDATE public.platform_settings
   SET platform_fee_percent = platform_fee_percent,
       stripe_livemode_since = '2020-01-01'
 WHERE id = true;
RESET ROLE;

INSERT INTO t1957_expect
SELECT '1c an unrelated update, or a write to the stamp, keeps the cutover',
       format('live=%s stamped_now=%s', stripe_livemode, stripe_livemode_since = now()),
       'live=t stamped_now=t'
  FROM public.platform_settings WHERE id = true;

DO $$
DECLARE v_outcome text;
BEGIN
  BEGIN
    SET LOCAL ROLE service_role;
    UPDATE public.platform_settings SET stripe_livemode = false WHERE id = true;
    v_outcome := 'allowed';
  EXCEPTION WHEN SQLSTATE 'MK957' THEN
    v_outcome := 'MK957';
  END;
  RESET ROLE;
  INSERT INTO t1957_expect
  SELECT '1d switching back to test mode is refused',
         format('%s live=%s', v_outcome, ps.stripe_livemode),
         'MK957 live=t'
    FROM public.platform_settings ps WHERE ps.id = true;
END;
$$;

SET LOCAL myk9.allow_stripe_livemode_revert = 'on';
SET LOCAL ROLE service_role;
UPDATE public.platform_settings SET stripe_livemode = false WHERE id = true;
RESET ROLE;
SET LOCAL myk9.allow_stripe_livemode_revert = 'off';

INSERT INTO t1957_expect
SELECT '1e the SQL-session escape reverts and clears the cutover',
       format('live=%s since=%s', stripe_livemode, COALESCE(stripe_livemode_since::text, 'null')),
       'live=f since=null'
  FROM public.platform_settings WHERE id = true;

-- ── 2. The status table ──────────────────────────────────────────────────────────────────
INSERT INTO t1957_expect
SELECT '2a one row, scheduled, no result yet',
       format('rows=%s scheduled=%s result=%s finished=%s', count(*),
              bool_and(scheduled_at IS NOT NULL), bool_and(result IS NULL),
              bool_and(finished_at IS NULL)),
       'rows=1 scheduled=t result=t finished=t'
  FROM private.stripe_reconciliation_status;

INSERT INTO t1957_expect
SELECT '2b RLS on and forced',
       format('rls=%s force=%s', c.relrowsecurity, c.relforcerowsecurity),
       'rls=t force=t'
  FROM pg_class c
 WHERE c.oid = 'private.stripe_reconciliation_status'::regclass;

INSERT INTO t1957_expect
SELECT '2c no table privilege for ' || r.role,
       format('select=%s insert=%s update=%s delete=%s',
              has_table_privilege(r.role, 'private.stripe_reconciliation_status', 'SELECT'),
              has_table_privilege(r.role, 'private.stripe_reconciliation_status', 'INSERT'),
              has_table_privilege(r.role, 'private.stripe_reconciliation_status', 'UPDATE'),
              has_table_privilege(r.role, 'private.stripe_reconciliation_status', 'DELETE')),
       'select=f insert=f update=f delete=f'
  FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS r(role);

-- ── 3. The RPCs ──────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_outcomes text := '';
  v_bad jsonb;
BEGIN
  FOREACH v_bad IN ARRAY ARRAY['[]'::jsonb, '{"status": "maybe"}'::jsonb, '{}'::jsonb, NULL]
  LOOP
    BEGIN
      SET LOCAL ROLE service_role;
      PERFORM public.record_stripe_reconciliation_result(v_bad);
      v_outcomes := v_outcomes || 'stored ';
    EXCEPTION WHEN SQLSTATE '22023' THEN
      v_outcomes := v_outcomes || '22023 ';
    END;
    RESET ROLE;
  END LOOP;
  INSERT INTO t1957_expect
  VALUES ('3a a non-object, an unknown status and a missing status are refused',
          btrim(v_outcomes), '22023 22023 22023 22023');
END;
$$;

DO $$
DECLARE v_before jsonb; v_after jsonb;
BEGIN
  SET LOCAL ROLE service_role;
  v_before := public.stripe_reconciliation_last_result();
  PERFORM public.record_stripe_reconciliation_result('{"status": "fail", "error": "x"}'::jsonb);
  PERFORM public.record_stripe_reconciliation_result(
    '{"status": "warn", "differences": 2, "unresolved_refund_ids": ["re_1"]}'::jsonb);
  v_after := public.stripe_reconciliation_last_result();
  RESET ROLE;

  INSERT INTO t1957_expect
  VALUES ('3b before the first run the result reads back empty',
          format('scheduled=%s result=%s', v_before ? 'scheduled_at',
                 jsonb_typeof(v_before -> 'result')),
          'scheduled=t result=null');
  INSERT INTO t1957_expect
  VALUES ('3c the second result replaces the first and reads back with finished_at',
          format('status=%s pending=%s finished_now=%s rows=%s',
                 v_after #>> '{result,status}', v_after #>> '{result,unresolved_refund_ids,0}',
                 (v_after ->> 'finished_at')::timestamptz = now(),
                 (SELECT count(*) FROM private.stripe_reconciliation_status)),
          'status=warn pending=re_1 finished_now=t rows=1');
END;
$$;

DO $$
DECLARE v_null jsonb; v_absent jsonb; v_empty jsonb;
BEGIN
  SET LOCAL ROLE service_role;
  PERFORM public.record_stripe_reconciliation_result(
    '{"status": "fail", "error": "previous result unreadable", "unresolved_refund_ids": null}'::jsonb);
  v_null := public.stripe_reconciliation_last_result();
  PERFORM public.record_stripe_reconciliation_result('{"status": "fail"}'::jsonb);
  v_absent := public.stripe_reconciliation_last_result();
  PERFORM public.record_stripe_reconciliation_result(
    '{"status": "ok", "unresolved_refund_ids": []}'::jsonb);
  v_empty := public.stripe_reconciliation_last_result();
  RESET ROLE;

  INSERT INTO t1957_expect
  VALUES ('3d unknown pending refund ids (null or absent) keep the stored ones; [] replaces them',
          format('null=%s/%s absent=%s empty=%s',
                 v_null #>> '{result,status}', v_null #> '{result,unresolved_refund_ids}',
                 v_absent #> '{result,unresolved_refund_ids}',
                 v_empty #> '{result,unresolved_refund_ids}'),
          'null=fail/["re_1"] absent=["re_1"] empty=[]');
END;
$$;

-- ── 4. Grants ────────────────────────────────────────────────────────────────────────────
INSERT INTO t1957_expect
SELECT '4 ' || f.sig || ' is service_role only',
       format('public=%s anon=%s authenticated=%s service_role=%s',
              COALESCE((SELECT bool_or(g.grantee = 0) FROM pg_proc p
                        CROSS JOIN LATERAL aclexplode(p.proacl) g
                        WHERE p.oid = f.sig::regprocedure AND g.privilege_type = 'EXECUTE'),
                       false),
              has_function_privilege('anon', f.sig, 'EXECUTE'),
              has_function_privilege('authenticated', f.sig, 'EXECUTE'),
              has_function_privilege('service_role', f.sig, 'EXECUTE')),
       'public=f anon=f authenticated=f service_role=t'
  FROM (VALUES ('public.record_stripe_reconciliation_result(jsonb)'),
               ('public.stripe_reconciliation_last_result()')) AS f(sig);

INSERT INTO t1957_expect
SELECT '4 the cutover trigger function has no client grant',
       format('anon=%s authenticated=%s',
              has_function_privilege('anon', 'public.stamp_stripe_livemode_cutover()', 'EXECUTE'),
              has_function_privilege('authenticated', 'public.stamp_stripe_livemode_cutover()',
                                     'EXECUTE')),
       'anon=f authenticated=f';

-- ── 5. The schedule ──────────────────────────────────────────────────────────────────────
INSERT INTO t1957_expect
SELECT '5 nightly-stripe-reconcile at 03:30 UTC, Vault secrets, cron-stripe-reconcile',
       format('jobs=%s schedule=%s active=%s secret=%s url=%s',
              count(*), max(j.schedule), bool_and(j.active),
              bool_and(j.command LIKE '%name = ''stripe_reconcile_cron_secret''%'
                       AND j.command LIKE '%vault.decrypted_secrets%'),
              bool_and(j.command LIKE '%/cron-stripe-reconcile''%')),
       'jobs=1 schedule=30 3 * * * active=t secret=t url=t'
  FROM cron.job j
 WHERE j.jobname = 'nightly-stripe-reconcile';

DO $$
DECLARE r record; v_fail int := 0;
BEGIN
  FOR r IN SELECT * FROM t1957_expect LOOP
    IF r.got IS DISTINCT FROM r.want THEN
      RAISE WARNING 'FAIL %: got %, want %', r.label, r.got, r.want;
      v_fail := v_fail + 1;
    ELSE
      RAISE NOTICE 'PASS %', r.label;
    END IF;
  END LOOP;
  IF v_fail > 0 THEN
    RAISE EXCEPTION 'FAIL MYK9-1957: % stripe reconciliation case(s) wrong', v_fail;
  END IF;
END;
$$;

ROLLBACK;
