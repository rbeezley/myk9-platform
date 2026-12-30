-- Behavioral test for 20261230051700_myk9_3747_spot_holding_rule.sql.
--
-- One rule says which entry statuses hold a spot. No function or view spells the list itself,
-- the two copies that had drifted now count a waiting class change and a wait-listed entry, and
-- a signed-in user can still read judge_day_summary (security_invoker).
--
-- One transaction, ends in ROLLBACK. Runs against a disposable local stack in CI.

BEGIN;

DO $$
DECLARE
  v_show  uuid := gen_random_uuid();
  v_trial uuid := gen_random_uuid();
  v_class uuid := gen_random_uuid();
  v_copies text;
  v_readers integer;
  v_confirmed integer;
BEGIN
  -- 1. The list is spelled in the rule only.
  SELECT string_agg(name, ', ') INTO v_copies
  FROM (
    SELECT p.oid::regprocedure::text AS name, p.prosrc AS src
    FROM pg_proc p
    WHERE p.pronamespace IN ('public'::regnamespace, 'private'::regnamespace)
      AND p.proname <> 'spot_holding_entry_statuses'
    UNION ALL
    SELECT schemaname || '.' || viewname, definition
    FROM pg_views WHERE schemaname IN ('public', 'private')
  ) d
  WHERE src ~ '''competing''(::text)?,\s*''in-ring''(::text)?,\s*''pending-payment''';
  IF v_copies IS NOT NULL THEN
    RAISE EXCEPTION '1 FAIL: these spell the spot-holding list themselves: %', v_copies;
  END IF;

  SELECT count(*) INTO v_readers
  FROM pg_proc p
  WHERE p.pronamespace IN ('public'::regnamespace, 'private'::regnamespace)
    AND p.prosrc LIKE '%public.spot_holding_entry_statuses()%';
  IF v_readers IS DISTINCT FROM 9 THEN
    RAISE EXCEPTION '1 FAIL: expected 9 functions to ask the rule, got %', v_readers;
  END IF;
  RAISE NOTICE '1 PASS: one spelling, nine readers';

  -- 2. A waiting class change and a wait-listed entry each take a spot; a declined one does not.
  INSERT INTO public.clubs (id, name) VALUES (v_show, 'MYK9-3747 fixture club ' || v_show);
  INSERT INTO public.shows (id, name, organization, start_date, end_date, is_nationals, club_id, status)
    VALUES (v_show, 'Test Show', 'Test Org', current_date, current_date, false, v_show, 'published');
  INSERT INTO public.trials (id, show_id, name, date) VALUES (v_trial, v_show, 'Trial 1', current_date);
  INSERT INTO public.classes (id, trial_id, name, status, max_entries)
    VALUES (v_class, v_trial, 'C1', 'upcoming', 5);
  INSERT INTO public.entries (class_id, show_id, trial_id, entry_status)
    VALUES (v_class, v_show, v_trial, 'move-up-requested'),
           (v_class, v_show, v_trial, 'waitlisted'),
           (v_class, v_show, v_trial, 'not_accepted');
  SELECT confirmed_count INTO v_confirmed FROM public.check_class_availability(v_class);
  IF v_confirmed IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION '2 FAIL: expected 2 held spots, got %', v_confirmed;
  END IF;
  RAISE NOTICE '2 PASS: held spots counted';

  -- 3. The view's caller may run the rule.
  IF NOT has_function_privilege('authenticated', 'public.spot_holding_entry_statuses()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.spot_holding_entry_statuses()', 'EXECUTE') THEN
    RAISE EXCEPTION '3 FAIL: rule grants are wrong';
  END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT count(*) FROM public.judge_day_summary;
RESET ROLE;

-- The total helpers are SECURITY INVOKER and granted to service_role: a direct call must work.
SET LOCAL ROLE service_role;
SELECT public.show_entry_total_remaining(gen_random_uuid(), NULL, true);
SELECT public.trial_entry_total_remaining(gen_random_uuid(), NULL, true);
RESET ROLE;

ROLLBACK;
