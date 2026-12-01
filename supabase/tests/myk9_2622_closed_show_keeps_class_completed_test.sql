-- MYK9-2622: an entry write on a closed show leaves a completed class completed.
--
--   1. A show is closed with one pending entry in a class (show, trial and class
--      completed, as the close step leaves them). Accepting the entry leaves the
--      class completed and its status_source untouched.
--   2. A new expected entry inserted into a completed class on a closed show leaves
--      the class completed (no derived flip, no reopened_after_closeout_at stamp).
--   3. A score reset on a closed show's class does not reopen it.
--   4. Control: on an OPEN show the same insert still reopens a completed class, so
--      the guard is not a blanket removal of the late-entry rule.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.

BEGIN;

ALTER TABLE public.classes DISABLE TRIGGER trg_notify_class_status_push;
ALTER TABLE public.classes DISABLE TRIGGER trg_notify_class_results_push;

DO $$
DECLARE
  v_show uuid := gen_random_uuid();
  v_open_show uuid := gen_random_uuid();
  v_trial uuid := gen_random_uuid();
  v_open_trial uuid := gen_random_uuid();
  v_c1 uuid := gen_random_uuid();
  v_c2 uuid := gen_random_uuid();
  v_c3 uuid := gen_random_uuid();
  v_p1 uuid;
  v_p2 uuid;
  v_before_source text;
  v_count integer;
  v_place integer;
  v_open_class uuid := gen_random_uuid();
  v_pending uuid;
  v_scored uuid;
  v_status text;
  v_source text;
  v_reopened timestamptz;
BEGIN
  INSERT INTO public.clubs (id, name) VALUES (v_show, 'MYK9-2622 fixture club ' || v_show);
  INSERT INTO public.clubs (id, name) VALUES (v_open_show, 'MYK9-2622 fixture club ' || v_open_show);
  INSERT INTO public.shows (id, name, organization, start_date, end_date, is_nationals, club_id)
    VALUES (v_show, 'Closed Show', 'Test Org', current_date, current_date, false, v_show),
           (v_open_show, 'Open Show', 'Test Org', current_date, current_date, false, v_open_show);
  INSERT INTO public.trials (id, show_id, name, date)
    VALUES (v_trial, v_show, 'Trial 1', current_date),
           (v_open_trial, v_open_show, 'Trial 1', current_date);
  INSERT INTO public.classes (id, trial_id, name, status)
    VALUES (v_c1, v_trial, 'C1', 'upcoming'),
           (v_c2, v_trial, 'C2', 'upcoming'),
           (v_c3, v_trial, 'C3', 'upcoming'),
           (v_open_class, v_open_trial, 'Open C', 'upcoming');

  -- C1 holds one pending (secretary-added, 'submitted' = Needs review; Accept writes 'confirmed' via mapStatusToDb) entry; C2 holds one scored dog.
  INSERT INTO public.entries (class_id, show_id, trial_id, entry_status, check_in_status, is_scored, result_status)
    VALUES (v_c1, v_show, v_trial, 'submitted', 'no-status', false, 'pending')
    RETURNING id INTO v_pending;
  INSERT INTO public.entries (class_id, show_id, trial_id, entry_status, check_in_status, is_scored, result_status)
    VALUES (v_c2, v_show, v_trial, 'checked-in', 'checked-in', true, 'qualified')
    RETURNING id INTO v_scored;

  -- C3 holds two scored, placed dogs (derived to completed while the show is open).
  INSERT INTO public.entries
    (class_id, show_id, trial_id, entry_status, check_in_status, is_scored, result_status, total_faults, search_time_seconds)
    VALUES (v_c3, v_show, v_trial, 'checked-in', 'checked-in', true, 'qualified', 0, 38.50)
    RETURNING id INTO v_p1;
  INSERT INTO public.entries
    (class_id, show_id, trial_id, entry_status, check_in_status, is_scored, result_status, total_faults, search_time_seconds)
    VALUES (v_c3, v_show, v_trial, 'checked-in', 'checked-in', true, 'qualified', 0, 41.20)
    RETURNING id INTO v_p2;
  SELECT status, status_source INTO v_status, v_source FROM public.classes WHERE id = v_c3;
  IF v_status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION '5 SETUP FAIL: C3 did not derive to completed, got %', v_status;
  END IF;

  -- The close step: show, trial and classes become completed.
  UPDATE public.classes SET status = 'completed', status_before_close = 'upcoming'
    WHERE id IN (v_c1, v_c2, v_c3);
  UPDATE public.trials SET status = 'completed', status_before_close = 'upcoming' WHERE id = v_trial;
  UPDATE public.shows SET status = 'completed' WHERE id = v_show;

  -- 1. Accept the pending entry.
  SELECT status_source INTO v_before_source FROM public.classes WHERE id = v_c1;
  UPDATE public.entries SET entry_status = 'confirmed' WHERE id = v_pending;
  SELECT status, status_source, reopened_after_closeout_at INTO v_status, v_source, v_reopened
    FROM public.classes WHERE id = v_c1;
  IF v_status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION '1 FAIL: accepting an entry on a closed show left the class %, expected completed', v_status;
  END IF;
  IF v_source IS DISTINCT FROM v_before_source THEN
    RAISE EXCEPTION '1 FAIL: accept changed status_source from % to %', v_before_source, v_source;
  END IF;
  SELECT scored_count INTO v_count FROM public.classes WHERE id = v_c1;
  IF v_count IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION '1 FAIL: scored_count %, expected 0', v_count;
  END IF;
  IF v_reopened IS NOT NULL THEN
    RAISE EXCEPTION '1 FAIL: accept stamped reopened_after_closeout_at on a closed show';
  END IF;
  RAISE NOTICE '1 PASS: accepting an entry on a closed show keeps the class completed';

  -- 2. A new expected entry on the closed show's completed class.
  SELECT status_source INTO v_before_source FROM public.classes WHERE id = v_c1;
  INSERT INTO public.entries (class_id, show_id, trial_id, entry_status, check_in_status, is_scored, result_status)
    VALUES (v_c1, v_show, v_trial, 'confirmed', 'no-status', false, 'pending');
  SELECT status, status_source, reopened_after_closeout_at INTO v_status, v_source, v_reopened
    FROM public.classes WHERE id = v_c1;
  IF v_status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION '2 FAIL: a late entry on a closed show left the class %, expected completed', v_status;
  END IF;
  IF v_source IS DISTINCT FROM v_before_source THEN
    RAISE EXCEPTION '2 FAIL: a late entry changed status_source from % to %', v_before_source, v_source;
  END IF;
  IF v_reopened IS NOT NULL THEN
    RAISE EXCEPTION '2 FAIL: a late entry stamped reopened_after_closeout_at on a closed show';
  END IF;
  RAISE NOTICE '2 PASS: a late entry on a closed show keeps the class completed';

  -- 3. A score reset on the closed show's other class.
  SELECT status_source INTO v_before_source FROM public.classes WHERE id = v_c2;
  UPDATE public.entries SET is_scored = false, result_status = 'pending' WHERE id = v_scored;
  SELECT status, status_source, reopened_after_closeout_at, scored_count
    INTO v_status, v_source, v_reopened, v_count FROM public.classes WHERE id = v_c2;
  IF v_status IS DISTINCT FROM 'completed' OR v_reopened IS NOT NULL
     OR v_source IS DISTINCT FROM v_before_source THEN
    RAISE EXCEPTION '3 FAIL: a score reset on a closed show reopened the class (status %, source % -> %, reopened %)',
      v_status, v_before_source, v_source, v_reopened;
  END IF;
  IF v_count IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION '3 FAIL: scored_count %, expected 0 after the reset', v_count;
  END IF;
  RAISE NOTICE '3 PASS: a score reset on a closed show keeps the class completed';

  -- 4. Control: an open show's completed class still reopens (derived) when an
  --    accepted entry write lands, so the guard is not a blanket removal.
  INSERT INTO public.entries (class_id, show_id, trial_id, entry_status, check_in_status, is_scored, result_status)
    VALUES (v_open_class, v_open_show, v_open_trial, 'submitted', 'no-status', false, 'pending')
    RETURNING id INTO v_scored;
  UPDATE public.classes SET status = 'completed', status_source = 'manual' WHERE id = v_open_class;
  UPDATE public.entries SET entry_status = 'confirmed' WHERE id = v_scored;
  INSERT INTO public.entries (class_id, show_id, trial_id, entry_status, check_in_status, is_scored, result_status)
    VALUES (v_open_class, v_open_show, v_open_trial, 'confirmed', 'no-status', false, 'pending');
  SELECT status, status_source INTO v_status, v_source FROM public.classes WHERE id = v_open_class;
  IF v_status IS NOT DISTINCT FROM 'completed' OR v_source IS DISTINCT FROM 'derived' THEN
    RAISE EXCEPTION '4 FAIL: an open show must reopen a completed class on a late entry (status %, source %)', v_status, v_source;
  END IF;
  RAISE NOTICE '4 PASS: an open show still reopens a completed class on a late entry (status=%, source=%)', v_status, v_source;

  -- 5. Soft-deleting a placed dog on a closed show: the class stays completed and the
  --    tombstone's placement is cleared (the manual branch's cleanup still runs).
  SELECT final_placement INTO v_place FROM public.entries WHERE id = v_p2;
  IF v_place IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION '5 SETUP FAIL: second dog placed %, expected 2', v_place;
  END IF;
  UPDATE public.entries SET deleted_at = now() WHERE id = v_p2;
  SELECT status INTO v_status FROM public.classes WHERE id = v_c3;
  SELECT final_placement INTO v_place FROM public.entries WHERE id = v_p2;
  IF v_status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION '5 FAIL: soft delete on a closed show left the class %', v_status;
  END IF;
  IF v_place IS NOT NULL THEN
    RAISE EXCEPTION '5 FAIL: the deleted entry kept final_placement %', v_place;
  END IF;
  SELECT final_placement INTO v_place FROM public.entries WHERE id = v_p1;
  IF v_place IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION '5 FAIL: the surviving dog placed %, expected 1', v_place;
  END IF;
  RAISE NOTICE '5 PASS: a soft delete on a closed show keeps the class completed and clears the tombstone placement';

  RAISE NOTICE 'ALL MYK9-2622 assertions passed.';
END $$;

ROLLBACK;
