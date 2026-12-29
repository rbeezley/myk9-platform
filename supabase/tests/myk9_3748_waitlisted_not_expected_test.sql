-- Behavioral test for 20261230063700_myk9_3748_waitlisted_not_expected.sql.
--
-- A wait-listed entry is not yet a dog of the class: the class completes without it, its counts
-- leave it out, it still holds its spot, and accepting it after the class completed (even one
-- completed by hand) reopens the class.
--
-- One transaction, ends in ROLLBACK. Runs against a disposable local stack in CI.

BEGIN;

ALTER TABLE public.classes DISABLE TRIGGER trg_notify_class_status_push;
ALTER TABLE public.classes DISABLE TRIGGER trg_notify_class_results_push;

DO $$
DECLARE
  v_show  uuid := gen_random_uuid();
  v_trial uuid := gen_random_uuid();
  v_c1 uuid := gen_random_uuid();
  v_c2 uuid := gen_random_uuid();
  v_c3 uuid := gen_random_uuid();
  v_offer1 uuid;
  v_offer2 uuid;
  v_offer3 uuid;
  v_status text;
  v_source text;
  v_reopened timestamptz;
  v_total integer;
  v_count bigint;
BEGIN
  INSERT INTO public.clubs (id, name) VALUES (v_show, 'MYK9-3748 fixture club ' || v_show);
  INSERT INTO public.shows (id, name, organization, start_date, end_date, is_nationals, club_id, status)
    VALUES (v_show, 'Test Show', 'Test Org', current_date, current_date, false, v_show, 'published');
  INSERT INTO public.trials (id, show_id, name, date) VALUES (v_trial, v_show, 'Trial 1', current_date);
  INSERT INTO public.classes (id, trial_id, name, status)
    VALUES (v_c1, v_trial, 'C1', 'upcoming'),
           (v_c2, v_trial, 'C2', 'upcoming'),
           (v_c3, v_trial, 'C3', 'upcoming');

  -- 1. A wait-listed entry does not hold a class open or count in it, but holds its spot.
  INSERT INTO public.entries (class_id, show_id, trial_id, entry_status)
    VALUES (v_c1, v_show, v_trial, 'waitlisted') RETURNING id INTO v_offer1;
  INSERT INTO public.entries (class_id, show_id, trial_id, entry_status, check_in_status, is_scored, result_status)
    VALUES (v_c1, v_show, v_trial, 'checked-in', 'checked-in', true, 'qualified');

  SELECT status INTO v_status FROM public.classes WHERE id = v_c1;
  IF v_status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION '1 FAIL: a wait-listed entry holds the class open, got %', v_status;
  END IF;
  SELECT total INTO v_total FROM private.class_progress_for_classes(ARRAY[v_c1]);
  IF v_total IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION '1 FAIL: class progress total counts the wait-listed entry, got %', v_total;
  END IF;
  SELECT entry_count INTO v_count FROM public.tv_class_entry_counts(v_show, ARRAY[v_c1]);
  IF v_count IS DISTINCT FROM 1::bigint THEN
    RAISE EXCEPTION '1 FAIL: TV count counts the wait-listed entry, got %', v_count;
  END IF;
  SELECT confirmed_count INTO v_total FROM public.check_class_availability(v_c1);
  IF v_total IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION '1 FAIL: the wait-listed entry lost its spot, got %', v_total;
  END IF;
  RAISE NOTICE '1 PASS: a wait-listed entry is not expected';

  -- 2. Accepting after the class completed makes the dog owed a run.
  UPDATE public.entries SET entry_status = 'confirmed' WHERE id = v_offer1;
  SELECT status, reopened_after_closeout_at INTO v_status, v_reopened
    FROM public.classes WHERE id = v_c1;
  IF v_status IS DISTINCT FROM 'in_progress' OR v_reopened IS NULL THEN
    RAISE EXCEPTION '2 FAIL: acceptance did not reopen the class, got %/%', v_status, v_reopened;
  END IF;
  RAISE NOTICE '2 PASS: acceptance reopens a derived class';

  -- 3. A class completed by hand: the offer leaves it closed, the acceptance reopens it.
  INSERT INTO public.entries (class_id, show_id, trial_id, entry_status, check_in_status, is_scored, result_status)
    VALUES (v_c2, v_show, v_trial, 'checked-in', 'checked-in', true, 'qualified');
  UPDATE public.classes SET status = 'completed', status_source = 'manual' WHERE id = v_c2;
  INSERT INTO public.entries (class_id, show_id, trial_id, entry_status)
    VALUES (v_c2, v_show, v_trial, 'waitlisted') RETURNING id INTO v_offer2;
  SELECT status, status_source INTO v_status, v_source FROM public.classes WHERE id = v_c2;
  IF v_status IS DISTINCT FROM 'completed' OR v_source IS DISTINCT FROM 'manual' THEN
    RAISE EXCEPTION '3 FAIL: waiting reopened a closed class, got %/%', v_source, v_status;
  END IF;
  UPDATE public.entries SET entry_status = 'confirmed' WHERE id = v_offer2;
  SELECT status INTO v_status FROM public.classes WHERE id = v_c2;
  IF v_status IS DISTINCT FROM 'in_progress' THEN
    RAISE EXCEPTION '3 FAIL: acceptance left a manual class closed, got %', v_status;
  END IF;
  RAISE NOTICE '3 PASS: a manual class reopens on acceptance only';

  -- 4. Declining the wait-listed entry in a closed class leaves it closed.
  INSERT INTO public.entries (class_id, show_id, trial_id, entry_status, check_in_status, is_scored, result_status)
    VALUES (v_c3, v_show, v_trial, 'checked-in', 'checked-in', true, 'qualified');
  UPDATE public.classes SET status = 'completed', status_source = 'manual' WHERE id = v_c3;
  INSERT INTO public.entries (class_id, show_id, trial_id, entry_status)
    VALUES (v_c3, v_show, v_trial, 'waitlisted') RETURNING id INTO v_offer3;
  UPDATE public.entries SET entry_status = 'not_accepted' WHERE id = v_offer3;
  SELECT status INTO v_status FROM public.classes WHERE id = v_c3;
  IF v_status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION '4 FAIL: a declined entry reopened the class, got %', v_status;
  END IF;
  RAISE NOTICE '4 PASS: declining changes nothing';
END $$;

ROLLBACK;
