-- MYK9-2845: the payout run's own start/finish record, against the real table and RPCs
-- (20261207024300_myk9_2845_payout_run_record.sql).
--
-- Asserts:
--   1. private.payout_run_status holds one row, has RLS on and forced, and no privilege for
--      anon, authenticated or service_role;
--   2. record_payout_run_started stores a start and clears the last finish;
--      record_payout_run_finished lands only on the start it echoes, stores ok / error with
--      the error's reason, and refuses a missing start or outcome;
--      payout_run_last_result reads the row back;
--   3. the three RPCs are service_role only (proacl).
--   4. nightly-show-payouts still runs at 02:00 UTC from Vault secrets, posts to
--      cron-process-payouts, and marks its request with x-payout-trigger: schedule.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.

BEGIN;

CREATE TEMP TABLE t2845_expect (label text, got text, want text) ON COMMIT DROP;

-- ── 1. The table ─────────────────────────────────────────────────────────────────────────
INSERT INTO t2845_expect
SELECT '1a one row, RLS on and forced',
       format('rows=%s rls=%s forced=%s',
              (SELECT count(*) FROM private.payout_run_status), c.relrowsecurity,
              c.relforcerowsecurity),
       'rows=1 rls=t forced=t'
  FROM pg_class c
 WHERE c.oid = 'private.payout_run_status'::regclass;

INSERT INTO t2845_expect
SELECT '1b no table privilege for ' || r.role,
       format('select=%s insert=%s update=%s delete=%s',
              has_table_privilege(r.role, 'private.payout_run_status', 'SELECT'),
              has_table_privilege(r.role, 'private.payout_run_status', 'INSERT'),
              has_table_privilege(r.role, 'private.payout_run_status', 'UPDATE'),
              has_table_privilege(r.role, 'private.payout_run_status', 'DELETE')),
       'select=f insert=f update=f delete=f'
  FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS r(role);

-- ── 2. The RPCs ──────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_first timestamptz;
  v_second timestamptz;
  v_stale boolean;
  v_landed boolean;
  v_running jsonb;
  v_done jsonb;
  v_failed jsonb;
  v_refusals text := '';
BEGIN
  SET LOCAL ROLE service_role;
  v_first := public.record_payout_run_started();
  PERFORM public.record_payout_run_finished(v_first, true, NULL);
  v_second := public.record_payout_run_started();
  v_running := public.payout_run_last_result();
  -- The first run's finish arriving late must not land on the second run.
  v_stale := public.record_payout_run_finished(v_first, false, 'late');
  v_landed := public.record_payout_run_finished(v_second, true, 'ignored on success');
  v_done := public.payout_run_last_result();
  PERFORM public.record_payout_run_started();
  PERFORM public.record_payout_run_finished(
    (public.payout_run_last_result() ->> 'started_at')::timestamptz, false,
    '  Eligible-shows query failed  ');
  v_failed := public.payout_run_last_result();
  BEGIN
    PERFORM public.record_payout_run_finished(NULL, true);
    v_refusals := v_refusals || 'stored ';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_refusals := v_refusals || '22023 ';
  END;
  BEGIN
    PERFORM public.record_payout_run_finished(v_second, NULL);
    v_refusals := v_refusals || 'stored ';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    v_refusals := v_refusals || '22023 ';
  END;
  RESET ROLE;

  INSERT INTO t2845_expect
  VALUES ('2a a new start clears the last finish',
          format('started=%s finished=%s outcome=%s',
                 (v_running ->> 'started_at')::timestamptz = v_second,
                 v_running ->> 'finished_at', v_running ->> 'outcome'),
          'started=t finished= outcome=');
  INSERT INTO t2845_expect
  VALUES ('2b an older run''s finish does not land on the newer start',
          format('stale=%s landed=%s', v_stale, v_landed), 'stale=f landed=t');
  INSERT INTO t2845_expect
  VALUES ('2c a clean finish reads back ok with no reason',
          format('outcome=%s detail=%s finished=%s', v_done ->> 'outcome', v_done ->> 'detail',
                 (v_done ->> 'finished_at') IS NOT NULL),
          'outcome=ok detail= finished=t');
  INSERT INTO t2845_expect
  VALUES ('2d an error finish keeps its trimmed reason',
          format('outcome=%s detail=%s', v_failed ->> 'outcome', v_failed ->> 'detail'),
          'outcome=error detail=Eligible-shows query failed');
  INSERT INTO t2845_expect
  VALUES ('2e a missing start or outcome is refused', btrim(v_refusals), '22023 22023');
END;
$$;

-- ── 3. Grants ────────────────────────────────────────────────────────────────────────────
INSERT INTO t2845_expect
SELECT '3 ' || f.sig || ' is service_role only',
       format('public=%s anon=%s authenticated=%s service_role=%s',
              COALESCE((SELECT bool_or(g.grantee = 0) FROM pg_proc p
                        CROSS JOIN LATERAL aclexplode(p.proacl) g
                        WHERE p.oid = f.sig::regprocedure AND g.privilege_type = 'EXECUTE'),
                       false),
              has_function_privilege('anon', f.sig, 'EXECUTE'),
              has_function_privilege('authenticated', f.sig, 'EXECUTE'),
              has_function_privilege('service_role', f.sig, 'EXECUTE')),
       'public=f anon=f authenticated=f service_role=t'
  FROM (VALUES ('public.record_payout_run_started()'),
               ('public.record_payout_run_finished(timestamptz,boolean,text)'),
               ('public.payout_run_last_result()')) AS f(sig);

-- ── 4. The schedule ──────────────────────────────────────────────────────────────────────
INSERT INTO t2845_expect
SELECT '4 nightly-show-payouts at 02:00 UTC, Vault secrets, marked as the scheduled request',
       format('jobs=%s schedule=%s active=%s secret=%s url=%s trigger=%s',
              count(*), max(j.schedule), bool_and(j.active),
              bool_and(j.command LIKE '%name = ''payout_cron_secret''%'
                       AND j.command LIKE '%vault.decrypted_secrets%'),
              bool_and(j.command LIKE '%/cron-process-payouts''%'),
              bool_and(j.command LIKE '%''x-payout-trigger'', ''schedule''%')),
       'jobs=1 schedule=0 2 * * * active=t secret=t url=t trigger=t'
  FROM cron.job j
 WHERE j.jobname = 'nightly-show-payouts';

DO $$
DECLARE r record; v_fail int := 0;
BEGIN
  FOR r IN SELECT * FROM t2845_expect LOOP
    IF r.got IS DISTINCT FROM r.want THEN
      RAISE WARNING 'FAIL %: got %, want %', r.label, r.got, r.want;
      v_fail := v_fail + 1;
    ELSE
      RAISE NOTICE 'PASS %', r.label;
    END IF;
  END LOOP;
  IF v_fail > 0 THEN
    RAISE EXCEPTION 'FAIL MYK9-2845: % payout run record case(s) wrong', v_fail;
  END IF;
END;
$$;

ROLLBACK;
