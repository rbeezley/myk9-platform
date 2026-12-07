-- MYK9-1960: the daily "payout waiting for your approval" reminder pages the phones once a
-- day through MYK9-2402's channel.
-- Migration: 20261207031900_myk9_1960_money_alert_pages.sql.
--
-- Covers:
--   1. The allowlist takes 'payout_waiting'.
--   2. The first urgent reminder is inserted and posts one page.
--   3. A paged payout_waiting row is never due the 30-minute "still open" reminder; a
--      dispute row in the same state is (control).
--   4. The next day's urgent reminder refreshes the one open row, re-arms its page
--      (pending, attempts 0, paged_at, page_detail and lease cleared) and posts once more;
--      the sweep lists it as due a page.
--      A same-day re-run (page in flight, or delivered under 20 hours ago) pages nothing.
--   5. A non-urgent refresh (the function before MYK9-1960) changes no page column and
--      posts nothing.
--   6. An urgent refresh upgrades an open non-urgent reminder row.
--   7. A reminder after the payout left waiting is stored resolved and posts nothing.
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
    PERFORM vault.create_secret('myk9-1960-test-secret', 'push_webhook_secret');
  END IF;
END;
$$;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000001960001', 'MYK9-1960 fixture club');

-- Shows 1960020..1960022, each with one waiting payout 1961020..1961022.
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
SELECT ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       'MYK9-1960 fixture ' || n, 'AKC', DATE '2026-09-01', DATE '2026-09-02',
       '00000000-0000-0000-0000-000001960001', 'draft'
FROM generate_series(1960020, 1960022) AS n;

INSERT INTO public.club_stripe_accounts (id, club_id, stripe_account_id, onboarding_complete, payouts_enabled, livemode)
VALUES ('00000000-0000-0000-0000-000001960002', '00000000-0000-0000-0000-000001960001',
        'acct_myk9_1960', true, true, false);

INSERT INTO public.show_payouts (id, show_id, club_stripe_account_id, amount_cents, status)
SELECT ('00000000-0000-0000-0000-' || lpad((n + 1000)::text, 12, '0'))::uuid,
       ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       '00000000-0000-0000-0000-000001960002', 10000, 'awaiting_approval'
FROM generate_series(1960020, 1960022) AS n;

CREATE FUNCTION pg_temp.show_id(p_n integer) RETURNS uuid
LANGUAGE sql AS $$ SELECT ('00000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid $$;

CREATE FUNCTION pg_temp.payout_key(p_n integer) RETURNS text
LANGUAGE sql AS $$
  SELECT 'payout-awaiting-approval-' || ('00000000-0000-0000-0000-' || lpad((p_n + 1000)::text, 12, '0'))
$$;

-- The reminder as alertAdmin inserts it: urgent (MYK9-1960) or not (before).
CREATE FUNCTION pg_temp.remind(p_n integer, p_urgent boolean, p_title text DEFAULT 'Payout waiting')
RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF p_urgent THEN
    INSERT INTO public.operator_alerts
      (source, severity, title, detail, dedupe_key, urgent, page_kind, page_show_id, page_state)
    VALUES ('cron-process-payouts', 'warn', p_title, jsonb_build_object('html', p_title),
            pg_temp.payout_key(p_n), true, 'payout_waiting', pg_temp.show_id(p_n), 'pending');
  ELSE
    INSERT INTO public.operator_alerts (source, severity, title, detail, dedupe_key)
    VALUES ('cron-process-payouts', 'warn', p_title, jsonb_build_object('html', p_title),
            pg_temp.payout_key(p_n));
  END IF;
END;
$$;

CREATE FUNCTION pg_temp.alert(p_n integer) RETURNS public.operator_alerts
LANGUAGE sql AS $$
  SELECT a.* FROM public.operator_alerts a
   WHERE a.source = 'cron-process-payouts' AND a.dedupe_key = pg_temp.payout_key(p_n)
   ORDER BY a.created_at DESC LIMIT 1
$$;

CREATE FUNCTION pg_temp.rows(p_n integer) RETURNS integer
LANGUAGE sql AS $$
  SELECT count(*)::integer FROM public.operator_alerts a
   WHERE a.source = 'cron-process-payouts' AND a.dedupe_key = pg_temp.payout_key(p_n)
$$;

CREATE FUNCTION pg_temp.page_posts(p_alert_id uuid) RETURNS integer
LANGUAGE sql AS $$
  SELECT count(*)::integer
  FROM net.http_request_queue q
  WHERE q.url LIKE '%/page-operator'
    AND convert_from(q.body, 'UTF8')::jsonb ->> 'alert_id' = p_alert_id::text
$$;

-- What page-operator writes after a page some device accepted, p_ago before now.
CREATE FUNCTION pg_temp.mark_paged(p_id uuid, p_ago interval DEFAULT interval '21 hours') RETURNS void
LANGUAGE sql AS $$
  UPDATE public.operator_alerts
     SET page_state = 'paged',
         page_attempts = 1,
         paged_at = now() - p_ago,
         page_detail = jsonb_build_object('endpoints', jsonb_build_object(
           'h:x', jsonb_build_object('user', 'u', 'status', 'accepted', 'code', null, 'at', 'earlier'))),
         page_lease_token = gen_random_uuid(),
         page_lease_until = now() - interval '1 minute'
   WHERE id = p_id
$$;

DO $$
DECLARE
  v_first public.operator_alerts;
  v_alert public.operator_alerts;
  v_control uuid;
BEGIN
  -- 1 + 2. The first urgent reminder is stored and pages once.
  PERFORM pg_temp.remind(1960020, true, 'Day one');
  v_first := pg_temp.alert(1960020);
  IF v_first.id IS NULL OR NOT v_first.urgent OR v_first.page_kind <> 'payout_waiting'
     OR v_first.page_state <> 'pending' OR v_first.page_show_id <> pg_temp.show_id(1960020) THEN
    RAISE EXCEPTION 'FAIL MYK9-1960: the first urgent reminder was not stored as a pending page (%)', v_first;
  END IF;
  IF pg_temp.page_posts(v_first.id) <> 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-1960: the first reminder posted % pages (expected 1)', pg_temp.page_posts(v_first.id);
  END IF;
  RAISE NOTICE 'PASS MYK9-1960 the first reminder pages once';

  -- 3. No 30-minute "still open" reminder for payout_waiting; a dispute in the same state gets one.
  PERFORM pg_temp.mark_paged(v_first.id);
  v_alert := pg_temp.alert(1960020);
  IF private.operator_page_is_due(v_alert, 'reminder') OR private.operator_page_is_due(v_alert, 'page') THEN
    RAISE EXCEPTION 'FAIL MYK9-1960: a paged payout reminder is due again before the next day';
  END IF;
  INSERT INTO public.operator_alerts (source, severity, title, dedupe_key, urgent, page_kind, page_state)
  VALUES ('myk9-1960-test', 'error', 'control', 'myk9-1960-control', true, 'dispute', 'pending')
  RETURNING id INTO v_control;
  PERFORM pg_temp.mark_paged(v_control);
  SELECT a.* INTO v_alert FROM public.operator_alerts a WHERE a.id = v_control;
  IF NOT private.operator_page_is_due(v_alert, 'reminder') THEN
    RAISE EXCEPTION 'FAIL MYK9-1960 control: a paged dispute lost its "still open" reminder';
  END IF;
  RAISE NOTICE 'PASS MYK9-1960 the payout reminder gets no "still open" page';

  -- 4. The next day's urgent reminder refreshes and re-arms the one row, and posts once.
  PERFORM pg_temp.remind(1960020, true, 'Day two');
  IF pg_temp.rows(1960020) <> 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-1960: the next reminder added a row (% rows)', pg_temp.rows(1960020);
  END IF;
  v_alert := pg_temp.alert(1960020);
  IF v_alert.id <> v_first.id OR v_alert.title <> 'Day two'
     OR v_alert.page_state <> 'pending' OR v_alert.page_attempts <> 0
     OR v_alert.paged_at IS NOT NULL OR v_alert.page_detail IS NOT NULL
     OR v_alert.page_lease_token IS NOT NULL OR v_alert.page_lease_until IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL MYK9-1960: the next reminder did not re-arm the page (%)', v_alert;
  END IF;
  IF pg_temp.page_posts(v_first.id) <> 2 THEN
    RAISE EXCEPTION 'FAIL MYK9-1960: the next reminder posted % pages in all (expected 2)', pg_temp.page_posts(v_first.id);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.operator_pages_due(200) d WHERE d.alert_id = v_first.id AND d.mode = 'page'
  ) THEN
    RAISE EXCEPTION 'FAIL MYK9-1960: the sweep does not list the re-armed reminder';
  END IF;
  RAISE NOTICE 'PASS MYK9-1960 each day''s reminder pages once';

  -- 4b. A same-day re-run (the email failed, so the claim was put back) pages nothing:
  -- not while today's page is in flight, and not once it reached a device.
  PERFORM pg_temp.remind(1960020, true, 'Day two, re-run while sending');
  IF pg_temp.page_posts(v_first.id) <> 2 THEN
    RAISE EXCEPTION 'FAIL MYK9-1960: a re-run re-armed a page still in flight';
  END IF;
  PERFORM pg_temp.mark_paged(v_first.id, interval '5 minutes');
  PERFORM pg_temp.remind(1960020, true, 'Day two, re-run after the page');
  v_alert := pg_temp.alert(1960020);
  IF v_alert.title <> 'Day two, re-run after the page' OR v_alert.page_state <> 'paged'
     OR v_alert.page_detail IS NULL OR pg_temp.page_posts(v_first.id) <> 2 THEN
    RAISE EXCEPTION 'FAIL MYK9-1960: a same-day re-run re-armed a delivered page (%)', v_alert;
  END IF;
  RAISE NOTICE 'PASS MYK9-1960 a same-day re-run pages nothing';

  -- 5. A non-urgent refresh leaves the page alone and posts nothing.
  PERFORM pg_temp.mark_paged(v_first.id);
  PERFORM pg_temp.remind(1960020, false, 'Day three, old function');
  v_alert := pg_temp.alert(1960020);
  IF v_alert.title <> 'Day three, old function' OR v_alert.page_state <> 'paged'
     OR v_alert.paged_at IS NULL OR pg_temp.page_posts(v_first.id) <> 2 THEN
    RAISE EXCEPTION 'FAIL MYK9-1960: a non-urgent refresh touched the page (%)', v_alert;
  END IF;
  RAISE NOTICE 'PASS MYK9-1960 a non-urgent refresh pages nothing';

  -- 6. An urgent refresh upgrades an open reminder stored before MYK9-1960.
  PERFORM pg_temp.remind(1960021, false, 'Before');
  PERFORM pg_temp.remind(1960021, true, 'After');
  v_alert := pg_temp.alert(1960021);
  IF pg_temp.rows(1960021) <> 1 OR NOT v_alert.urgent OR v_alert.page_kind <> 'payout_waiting'
     OR v_alert.page_state <> 'pending' OR pg_temp.page_posts(v_alert.id) <> 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-1960: an older open reminder was not upgraded to a page (%)', v_alert;
  END IF;
  RAISE NOTICE 'PASS MYK9-1960 an older open reminder is upgraded';

  -- 7. A reminder that lands after the payout left waiting is stored resolved; no page.
  UPDATE public.show_payouts SET status = 'processing'
   WHERE id = ('00000000-0000-0000-0000-' || lpad((1960022 + 1000)::text, 12, '0'))::uuid;
  PERFORM pg_temp.remind(1960022, true, 'Too late');
  v_alert := pg_temp.alert(1960022);
  IF v_alert.resolved_at IS NULL OR pg_temp.page_posts(v_alert.id) <> 0 THEN
    RAISE EXCEPTION 'FAIL MYK9-1960: a reminder for a payout no longer waiting paged or stayed open (%)', v_alert;
  END IF;
  RAISE NOTICE 'PASS MYK9-1960 a late reminder pages nothing';
END;
$$;

ROLLBACK;
