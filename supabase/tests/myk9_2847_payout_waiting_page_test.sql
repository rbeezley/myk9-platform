-- MYK9-2847: the daily "payout waiting for your approval" page, one urgent operator_alerts row
-- per payout and day through MYK9-2402's insert trigger.
-- Migration: 20261207051300_myk9_2847_payout_waiting_page.sql.
--
-- Covers:
--   1. page_payout_waiting() stores one urgent payout_waiting row for the payout's show and
--      posts one page; the email reminder's row (MYK9-2182) is not touched.
--   2. A second call within 20 hours (a re-run after a failed email) answers already_paged
--      and posts nothing, also after the page row was resolved on the board, and whatever
--      its key says (a row from before midnight UTC still blocks).
--   3. A paged payout_waiting row is never due the 30-minute "still open" reminder; a dispute
--      in the same state is (control).
--   4. The next reminder (the last page over 20 hours ago) pages again with a new row, and
--      resolves the older open row; also on the same UTC date.
--   5. Leaving awaiting_approval (here: the run claims it to send; the trigger is the one
--      route every exit takes, MYK9-2182) resolves the payout's open page row, so no retry pages; a call
--      for a payout no longer waiting answers not_waiting and stores nothing.
--   6. Only service_role may execute page_payout_waiting().
--
-- Posts are observed in net.http_request_queue, as in myk9_2402_operator_page_channel_test.sql;
-- nothing leaves the database inside this rolled-back transaction.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'edge_function_base_url') THEN
    PERFORM vault.create_secret('http://127.0.0.1:9/functions/v1', 'edge_function_base_url');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'push_webhook_secret') THEN
    PERFORM vault.create_secret('myk9-2847-test-secret', 'push_webhook_secret');
  END IF;
END;
$$;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000002847001', 'MYK9-2847 fixture club');

-- Shows 2847020..2847023, each with one waiting payout 2848020..2848023.
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
SELECT ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       'MYK9-2847 fixture ' || n, 'AKC', DATE '2026-09-01', DATE '2026-09-02',
       '00000000-0000-0000-0000-000002847001', 'draft'
FROM generate_series(2847020, 2847023) AS n;

INSERT INTO public.club_stripe_accounts (id, club_id, stripe_account_id, onboarding_complete, payouts_enabled, livemode)
VALUES ('00000000-0000-0000-0000-000002847002', '00000000-0000-0000-0000-000002847001',
        'acct_myk9_2847', true, true, false);

INSERT INTO public.show_payouts (id, show_id, club_stripe_account_id, amount_cents, status)
SELECT ('00000000-0000-0000-0000-' || lpad((n + 1000)::text, 12, '0'))::uuid,
       ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       '00000000-0000-0000-0000-000002847002', 10000, 'awaiting_approval'
FROM generate_series(2847020, 2847023) AS n;

CREATE FUNCTION pg_temp.show_id(p_n integer) RETURNS uuid
LANGUAGE sql AS $$ SELECT ('00000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid $$;

CREATE FUNCTION pg_temp.payout_id(p_n integer) RETURNS uuid
LANGUAGE sql AS $$ SELECT ('00000000-0000-0000-0000-' || lpad((p_n + 1000)::text, 12, '0'))::uuid $$;

CREATE FUNCTION pg_temp.page_rows(p_n integer) RETURNS SETOF public.operator_alerts
LANGUAGE sql AS $$
  SELECT a.* FROM public.operator_alerts a
   WHERE a.source = 'payout-waiting-page'
     AND a.dedupe_key LIKE 'payout-waiting-page-' || pg_temp.payout_id(p_n)::text || '-%'
   ORDER BY a.created_at, a.id
$$;

CREATE FUNCTION pg_temp.page_posts(p_alert_id uuid) RETURNS integer
LANGUAGE sql AS $$
  SELECT count(*)::integer
  FROM net.http_request_queue q
  WHERE q.url LIKE '%/page-operator'
    AND convert_from(q.body, 'UTF8')::jsonb ->> 'alert_id' = p_alert_id::text
$$;

CREATE FUNCTION pg_temp.all_page_posts(p_n integer) RETURNS integer
LANGUAGE sql AS $$
  SELECT coalesce(sum(pg_temp.page_posts(r.id)), 0)::integer FROM pg_temp.page_rows(p_n) r
$$;

-- What page-operator writes after a page some device accepted, p_ago before now.
CREATE FUNCTION pg_temp.mark_paged(p_id uuid, p_ago interval DEFAULT interval '1 hour') RETURNS void
LANGUAGE sql AS $$
  UPDATE public.operator_alerts
     SET page_state = 'paged',
         page_attempts = 1,
         paged_at = now() - p_ago,
         page_detail = jsonb_build_object('endpoints', jsonb_build_object(
           'h:x', jsonb_build_object('user', 'u', 'status', 'accepted', 'code', null, 'at', 'earlier')))
   WHERE id = p_id
$$;

-- Move a page row's creation back, as if it were stored p_ago before now.
CREATE FUNCTION pg_temp.age(p_id uuid, p_ago interval) RETURNS void
LANGUAGE sql AS $$
  UPDATE public.operator_alerts SET created_at = now() - p_ago WHERE id = p_id
$$;

DO $$
DECLARE
  v_answer text;
  v_first public.operator_alerts;
  v_alert public.operator_alerts;
  v_control uuid;
  v_now_key text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
BEGIN
  -- 1. The first call stores one urgent page row and posts one page.
  v_answer := public.page_payout_waiting(pg_temp.payout_id(2847020));
  SELECT * INTO v_first FROM pg_temp.page_rows(2847020);
  IF v_answer <> 'paged' OR v_first.id IS NULL OR NOT v_first.urgent
     OR v_first.page_kind <> 'payout_waiting' OR v_first.page_state <> 'pending'
     OR v_first.page_show_id <> pg_temp.show_id(2847020) OR v_first.resolved_at IS NOT NULL
     OR v_first.dedupe_key <> 'payout-waiting-page-' || pg_temp.payout_id(2847020)::text || '-' || v_now_key
  THEN
    RAISE EXCEPTION 'FAIL MYK9-2847: the first call did not store a pending page row (%, %)', v_answer, v_first;
  END IF;
  IF pg_temp.page_posts(v_first.id) <> 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-2847: the first call posted % pages (expected 1)', pg_temp.page_posts(v_first.id);
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.operator_alerts a
     WHERE a.source = 'cron-process-payouts'
       AND a.dedupe_key = 'payout-awaiting-approval-' || pg_temp.payout_id(2847020)::text
  ) THEN
    RAISE EXCEPTION 'FAIL MYK9-2847: the page touched the email reminder''s alert';
  END IF;
  RAISE NOTICE 'PASS MYK9-2847 the first call pages once';

  -- 2. Same day: no second page, while open, after it was paged, and after a board resolve.
  v_answer := public.page_payout_waiting(pg_temp.payout_id(2847020));
  IF v_answer <> 'already_paged' OR pg_temp.all_page_posts(2847020) <> 1
     OR (SELECT count(*) FROM pg_temp.page_rows(2847020)) <> 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-2847: a call within 20 hours paged again (%)', v_answer;
  END IF;
  PERFORM pg_temp.mark_paged(v_first.id);
  UPDATE public.operator_alerts SET resolved_at = now() WHERE id = v_first.id;
  v_answer := public.page_payout_waiting(pg_temp.payout_id(2847020));
  IF v_answer <> 'already_paged' OR pg_temp.all_page_posts(2847020) <> 1
     OR (SELECT count(*) FROM pg_temp.page_rows(2847020)) <> 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-2847: a call after a board resolve paged again (%)', v_answer;
  END IF;
  -- Across midnight UTC: a row from yesterday's date, created 3 hours ago, still blocks.
  UPDATE public.operator_alerts
     SET dedupe_key = 'payout-waiting-page-' || pg_temp.payout_id(2847020)::text || '-1999-01-01'
   WHERE id = v_first.id;
  PERFORM pg_temp.age(v_first.id, interval '3 hours');
  v_answer := public.page_payout_waiting(pg_temp.payout_id(2847020));
  IF v_answer <> 'already_paged' OR (SELECT count(*) FROM pg_temp.page_rows(2847020)) <> 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-2847: a call under 20 hours after a page across midnight paged again (%)', v_answer;
  END IF;
  RAISE NOTICE 'PASS MYK9-2847 a call within 20 hours pages nothing';

  -- 3. No 30-minute "still open" reminder for payout_waiting; a dispute in the same state gets one.
  PERFORM public.page_payout_waiting(pg_temp.payout_id(2847021));
  SELECT * INTO v_alert FROM pg_temp.page_rows(2847021);
  PERFORM pg_temp.mark_paged(v_alert.id);
  SELECT a.* INTO v_alert FROM public.operator_alerts a WHERE a.id = v_alert.id;
  IF private.operator_page_is_due(v_alert, 'reminder') OR private.operator_page_is_due(v_alert, 'page') THEN
    RAISE EXCEPTION 'FAIL MYK9-2847: a paged payout_waiting row is due again (%)', v_alert;
  END IF;
  INSERT INTO public.operator_alerts (source, severity, title, dedupe_key, urgent, page_kind, page_state)
  VALUES ('myk9-2847-test', 'error', 'control', 'myk9-2847-control', true, 'dispute', 'pending')
  RETURNING id INTO v_control;
  PERFORM pg_temp.mark_paged(v_control);
  SELECT a.* INTO v_alert FROM public.operator_alerts a WHERE a.id = v_control;
  IF NOT private.operator_page_is_due(v_alert, 'reminder') THEN
    RAISE EXCEPTION 'FAIL MYK9-2847 control: a paged dispute lost its "still open" reminder';
  END IF;
  RAISE NOTICE 'PASS MYK9-2847 the payout page gets no "still open" page';

  -- 4. 21 hours later pages again with a new row and resolves the older open one, even
  -- when the older row is still pending; the keys differ although both are today's date.
  SELECT * INTO v_first FROM pg_temp.page_rows(2847021);
  -- now() is fixed inside this transaction, so the older row takes the key it would have
  -- had 21 hours ago.
  UPDATE public.operator_alerts
     SET page_state = 'pending', paged_at = NULL, page_detail = NULL,
         dedupe_key = 'payout-waiting-page-' || pg_temp.payout_id(2847021)::text || '-'
           || to_char((now() - interval '21 hours') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
   WHERE id = v_first.id;
  PERFORM pg_temp.age(v_first.id, interval '21 hours');
  v_answer := public.page_payout_waiting(pg_temp.payout_id(2847021));
  IF v_answer <> 'paged' OR (SELECT count(*) FROM pg_temp.page_rows(2847021)) <> 2 THEN
    RAISE EXCEPTION 'FAIL MYK9-2847: the next reminder did not page again (%)', v_answer;
  END IF;
  SELECT a.* INTO v_alert FROM public.operator_alerts a WHERE a.id = v_first.id;
  IF v_alert.resolved_at IS NULL THEN
    RAISE EXCEPTION 'FAIL MYK9-2847: the older page row stayed open';
  END IF;
  SELECT * INTO v_alert FROM pg_temp.page_rows(2847021) r WHERE r.id <> v_first.id;
  IF v_alert.resolved_at IS NOT NULL OR v_alert.page_state <> 'pending' OR pg_temp.page_posts(v_alert.id) <> 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-2847: the new page row was not stored and posted once (%)', v_alert;
  END IF;
  RAISE NOTICE 'PASS MYK9-2847 the next reminder pages once more';

  -- 5. Leaving awaiting_approval resolves the open page row; no page for a payout not waiting.
  PERFORM public.page_payout_waiting(pg_temp.payout_id(2847022));
  UPDATE public.show_payouts SET status = 'processing' WHERE id = pg_temp.payout_id(2847022);
  IF EXISTS (SELECT 1 FROM pg_temp.page_rows(2847022) r WHERE r.resolved_at IS NULL) THEN
    RAISE EXCEPTION 'FAIL MYK9-2847: sending the payout left its page row open';
  END IF;
  SELECT * INTO v_alert FROM pg_temp.page_rows(2847022);
  IF private.operator_page_is_due(v_alert, 'page') THEN
    RAISE EXCEPTION 'FAIL MYK9-2847: a sent payout''s page is still due a retry';
  END IF;
  UPDATE public.show_payouts SET status = 'processing' WHERE id = pg_temp.payout_id(2847023);
  v_answer := public.page_payout_waiting(pg_temp.payout_id(2847023));
  IF v_answer <> 'not_waiting' OR EXISTS (SELECT 1 FROM pg_temp.page_rows(2847023)) THEN
    RAISE EXCEPTION 'FAIL MYK9-2847: a payout being sent was paged (%)', v_answer;
  END IF;
  IF public.page_payout_waiting('00000000-0000-0000-0000-00000000dead') <> 'not_waiting' THEN
    RAISE EXCEPTION 'FAIL MYK9-2847: an unknown payout was not answered not_waiting';
  END IF;
  RAISE NOTICE 'PASS MYK9-2847 no page once the payout left waiting';

  -- 6. Grants.
  IF has_function_privilege('anon', 'public.page_payout_waiting(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.page_payout_waiting(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.page_payout_waiting(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL MYK9-2847: page_payout_waiting() is executable by the wrong roles';
  END IF;
  RAISE NOTICE 'PASS MYK9-2847 page_payout_waiting() is service_role only';
END;
$$;

ROLLBACK;
