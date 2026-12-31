-- Behavioral test for 20261231182700_myk9_3858_no_late_class_start_push.sql:
-- a class put In Progress by a write that waited in an offline queue sends no
-- "Class Starting"; a live one still does.
--
-- One transaction, rolled back. A clean run prints "LCS.n PASS" lines. Posts are
-- observed in net.http_request_queue: pg_net only enqueues there and sends after
-- COMMIT, so nothing leaves the database. request.headers is what PostgREST sets
-- for each request.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'edge_function_base_url') THEN
    PERFORM vault.create_secret('http://127.0.0.1:9/functions/v1', 'edge_function_base_url');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'push_webhook_secret') THEN
    PERFORM vault.create_secret('myk9-3858-test-secret', 'push_webhook_secret');
  END IF;
END;
$$;

DO $$
DECLARE
  v_show uuid := gen_random_uuid();
  v_trial uuid := gen_random_uuid();
  v_class uuid;
  v_entry uuid;
  v_posts integer;
  v_status text;
  -- label, request.headers, pushes expected
  v_case record;
BEGIN
  INSERT INTO public.clubs (id, name) VALUES (v_show, 'MYK9-3858 fixture club ' || v_show);
  INSERT INTO public.shows (id, name, organization, start_date, end_date, is_nationals, club_id)
    VALUES (v_show, 'Late class start', 'Test Org', current_date, current_date, false, v_show);
  INSERT INTO public.trials (id, show_id, name, date)
    VALUES (v_trial, v_show, 'Trial 1', current_date);

  FOR v_case IN
    SELECT * FROM (VALUES
      (1, 'no header (older app)', '', 1),
      (2, 'live write', '{"x-myk9-queued-ms":"40"}', 1),
      (3, 'queued 3 minutes exactly', '{"x-myk9-queued-ms":"180000"}', 1),
      (4, 'queued past the cut-off', '{"x-myk9-queued-ms":"180001"}', 0),
      (5, 'queued two hours', '{"x-myk9-queued-ms":"7200000"}', 0),
      (6, 'unreadable age', '{"x-myk9-queued-ms":"soon"}', 1),
      (7, 'unreadable headers', 'not json', 1)
    ) AS c(n, label, headers, expected)
  LOOP
    -- Hand start: the class status is written directly.
    v_class := gen_random_uuid();
    INSERT INTO public.classes (id, trial_id, name, status)
      VALUES (v_class, v_trial, 'Hand ' || v_case.n, 'upcoming');
    PERFORM set_config('request.headers', v_case.headers, true);
    UPDATE public.classes SET status = 'in_progress', status_source = 'manual' WHERE id = v_class;
    SELECT count(*) INTO v_posts FROM net.http_request_queue q
      WHERE q.url LIKE '%/push-trigger-class-status'
        AND convert_from(q.body, 'UTF8')::jsonb #>> '{record,id}' = v_class::text;
    IF v_posts <> v_case.expected THEN
      RAISE EXCEPTION 'LCS.% FAIL (hand start, %): % posts', v_case.n, v_case.label, v_posts;
    END IF;

    -- Derived start: the first score moves the class.
    v_class := gen_random_uuid();
    PERFORM set_config('request.headers', '', true);
    INSERT INTO public.classes (id, trial_id, name, status)
      VALUES (v_class, v_trial, 'Scored ' || v_case.n, 'upcoming');
    INSERT INTO public.entries
      (class_id, show_id, trial_id, entry_status, check_in_status, is_scored, result_status)
      VALUES (v_class, v_show, v_trial, 'checked-in', 'checked-in', false, 'pending')
      RETURNING id INTO v_entry;
    INSERT INTO public.entries
      (class_id, show_id, trial_id, entry_status, check_in_status, is_scored, result_status)
      VALUES (v_class, v_show, v_trial, 'checked-in', 'checked-in', false, 'pending');
    PERFORM set_config('request.headers', v_case.headers, true);
    UPDATE public.entries
      SET is_scored = true, result_status = 'qualified', scoring_completed_at = now()
      WHERE id = v_entry;
    SELECT status INTO v_status FROM public.classes WHERE id = v_class;
    SELECT count(*) INTO v_posts FROM net.http_request_queue q
      WHERE q.url LIKE '%/push-trigger-class-status'
        AND convert_from(q.body, 'UTF8')::jsonb #>> '{record,id}' = v_class::text;
    IF v_status IS DISTINCT FROM 'in_progress' OR v_posts <> v_case.expected THEN
      RAISE EXCEPTION 'LCS.% FAIL (first score, %): status %, % posts',
        v_case.n, v_case.label, v_status, v_posts;
    END IF;
    RAISE NOTICE 'LCS.% PASS: %', v_case.n, v_case.label;
  END LOOP;
END;
$$;

ROLLBACK;
