-- MYK9-3070 (migration 20261216171700): a random-draw show keeps entries open at least 7 days before the draw.
--
-- D1 helper: 6 days is short, exactly 7 days is enough (to the minute), a draw period end held to the entry close
-- D2 a draw period end at or before entries open is ignored (the entry close decides)
-- D3 no opening day or no end at all: nothing to measure, nothing refused
-- D4 saving a short window on a random-draw show is refused (22023), a long one saves
-- D5 switching a show with a short window to random_draw is refused; first_received shows are untouched
-- D6 a short draw period end is refused even when the entry window is long
-- D7 publishing a random-draw show with a short window is refused; other edits to such a show still save
-- D8 after the draw has run the window is a record: entry close may change, no check
-- D9 the draw writes down its own deadline on a legacy short window without being refused
-- D10 anon and authenticated cannot execute the helpers
-- D11 the publish readiness list carries the rule
--
-- All fixtures roll back. Run with psql -X -v ON_ERROR_STOP=1 after migrations.

BEGIN;

CREATE FUNCTION pg_temp.expect_eq(p_actual text, p_expected text, p_label text)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FAIL %: got %, expected %', p_label, p_actual, p_expected;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$f$;

CREATE FUNCTION pg_temp.expect_sqlstate(p_sql text, p_state text, p_label text)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> p_state THEN
      RAISE EXCEPTION 'FAIL %: SQLSTATE % (%), expected %', p_label, SQLSTATE, SQLERRM, p_state;
    END IF;
    RAISE NOTICE 'PASS % (%)', p_label, p_state;
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL %: succeeded, expected SQLSTATE %', p_label, p_state;
END;
$f$;

CREATE FUNCTION pg_temp.id(p_suffix text)
RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-0000-0000-000003070' || p_suffix)::uuid
$f$;

CREATE FUNCTION pg_temp.day(p_offset integer)
RETURNS timestamptz LANGUAGE sql STABLE AS $f$
  SELECT (((now() AT TIME ZONE 'UTC')::date + p_offset)::timestamp) AT TIME ZONE 'UTC'
$f$;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3070 Draw Window Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

-- 101: first_received show with a 3-day window (legacy / ordinary).
-- 102: random_draw, draft, a 20-day window.
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity, entry_method)
VALUES
  (pg_temp.id('101'), 'MYK9-3070 First Received', 'AKC', pg_temp.day(40), pg_temp.day(40), pg_temp.id('021'), 'draft',
   pg_temp.day(1), pg_temp.day(4), true, true, true, 30, 35, true, true, 125, 'first_received'),
  (pg_temp.id('102'), 'MYK9-3070 Draw Draft', 'AKC', pg_temp.day(40), pg_temp.day(40), pg_temp.id('021'), 'draft',
   pg_temp.day(1), pg_temp.day(21), true, true, true, 30, 35, true, true, 125, 'random_draw');

-- D1 the helper
SELECT pg_temp.expect_eq(
  private.draw_window_earliest_end(pg_temp.day(0), TIME '09:00', pg_temp.day(6), TIME '23:59', NULL, NULL)::text,
  ((((now() AT TIME ZONE 'UTC')::date + 7) + TIME '09:00'))::text,
  'D1a a window ending 6 days 14 hours 59 minutes after it opens is short, and says when it can end');
SELECT pg_temp.expect_eq(
  private.draw_window_earliest_end(pg_temp.day(0), TIME '09:00', pg_temp.day(7), TIME '09:00', NULL, NULL)::text,
  NULL, 'D1b exactly 7 days to the minute is enough');
SELECT pg_temp.expect_eq(
  private.draw_window_earliest_end(pg_temp.day(0), TIME '09:00', pg_temp.day(30), TIME '23:59', pg_temp.day(3), TIME '17:00')::text,
  ((((now() AT TIME ZONE 'UTC')::date + 7) + TIME '09:00'))::text,
  'D1c a short draw period end counts even when entries stay open long');
SELECT pg_temp.expect_eq(
  private.draw_window_earliest_end(pg_temp.day(0), TIME '09:00', pg_temp.day(10), TIME '23:59', pg_temp.day(30), TIME '17:00')::text,
  NULL, 'D1d a draw period end after the entry close is held to the entry close');
SELECT pg_temp.expect_eq(
  private.draw_window_earliest_end(pg_temp.day(0), NULL, pg_temp.day(7), NULL, NULL, NULL)::text,
  NULL, 'D1e default times: open day 00:00 to close day 23:59, 7 days apart, is enough');
SELECT pg_temp.expect_eq(
  private.draw_window_earliest_end(pg_temp.day(0), NULL, pg_temp.day(6), NULL, NULL, NULL)::text,
  (((now() AT TIME ZONE 'UTC')::date + 7)::timestamp)::text,
  'D1f default times: 6 days apart is short');

-- D2 an end at or before entries open is ignored
SELECT pg_temp.expect_eq(
  private.draw_window_earliest_end(pg_temp.day(5), TIME '09:00', pg_temp.day(30), TIME '23:59', pg_temp.day(5), TIME '09:00')::text,
  NULL, 'D2 a draw end at the opening minute is ignored: entries stay open 25 days');

-- D3 nothing to measure
SELECT pg_temp.expect_eq(
  private.draw_window_earliest_end(NULL, NULL, pg_temp.day(2), NULL, NULL, NULL)::text, NULL, 'D3a no opening day');
SELECT pg_temp.expect_eq(
  private.draw_window_earliest_end(pg_temp.day(1), NULL, NULL, NULL, NULL, NULL)::text, NULL, 'D3b no end at all');

-- D4 saving the window of a random-draw show (102 opens +1, closes +21)
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.shows SET entry_close_date = %L WHERE id = %L', pg_temp.day(4), pg_temp.id('102')),
  '22023', 'D4a a 3-day window is refused');
UPDATE public.shows SET entry_close_date = pg_temp.day(8) WHERE id = pg_temp.id('102');
SELECT pg_temp.expect_eq(
  (SELECT (entry_close_date AT TIME ZONE 'UTC')::date::text FROM public.shows WHERE id = pg_temp.id('102')),
  ((now() AT TIME ZONE 'UTC')::date + 8)::text, 'D4b open +1 00:00, close +8 23:59 is more than 7 days: saved');
UPDATE public.shows SET name = 'MYK9-3070 Draw Draft renamed' WHERE id = pg_temp.id('102');
SELECT pg_temp.expect_eq(
  (SELECT name FROM public.shows WHERE id = pg_temp.id('102')), 'MYK9-3070 Draw Draft renamed',
  'D4c an unrelated edit is not checked');

-- D5 the method switch (101 is first received with a 3-day window)
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.shows SET entry_method = ''random_draw'' WHERE id = %L', pg_temp.id('101')),
  '22023', 'D5a switching a 3-day window to random draw is refused');
SELECT pg_temp.expect_eq(
  (SELECT entry_method FROM public.shows WHERE id = pg_temp.id('101')), 'first_received',
  'D5b the show stays first received');
UPDATE public.shows SET name = 'MYK9-3070 FR short', entry_close_date = pg_temp.day(3) WHERE id = pg_temp.id('101');
SELECT pg_temp.expect_eq(
  (SELECT name FROM public.shows WHERE id = pg_temp.id('101')), 'MYK9-3070 FR short',
  'D5c a first-received show keeps any window');

-- D6 the draw period end on its own (102: open +1, close +8)
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.shows SET draw_close_date = %L, draw_close_time = TIME ''17:00'' WHERE id = %L', pg_temp.day(4), pg_temp.id('102')),
  '22023', 'D6a a draw period ending 3 days after entries open is refused');
UPDATE public.shows SET draw_close_date = pg_temp.day(8), draw_close_time = TIME '12:00' WHERE id = pg_temp.id('102');
SELECT pg_temp.expect_eq(
  (SELECT draw_close_time::text FROM public.shows WHERE id = pg_temp.id('102')), '12:00:00',
  'D6b a draw period ending 7 days and 12 hours after entries open is saved');

-- D7 publishing (103: draft random draw with a 4-day window, made by switching the trigger off)
ALTER TABLE public.shows DISABLE TRIGGER shows_enforce_draw_window_minimum;
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity, entry_method)
VALUES (pg_temp.id('103'), 'MYK9-3070 Legacy Short', 'AKC', pg_temp.day(40), pg_temp.day(40), pg_temp.id('021'), 'draft',
        pg_temp.day(-5), pg_temp.day(-2), true, true, true, 30, 35, true, true, 125, 'random_draw');
ALTER TABLE public.shows ENABLE TRIGGER shows_enforce_draw_window_minimum;
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.shows SET status = ''published'' WHERE id = %L', pg_temp.id('103')),
  '22023', 'D7a publishing a short window is refused');
UPDATE public.shows SET name = 'MYK9-3070 Legacy Short renamed' WHERE id = pg_temp.id('103');
SELECT pg_temp.expect_eq(
  (SELECT name FROM public.shows WHERE id = pg_temp.id('103')), 'MYK9-3070 Legacy Short renamed',
  'D7b other edits to a show that breaks the rule still save');
UPDATE public.shows SET status = 'cancelled' WHERE id = pg_temp.id('103');
SELECT pg_temp.expect_eq(
  (SELECT status FROM public.shows WHERE id = pg_temp.id('103')), 'cancelled',
  'D7c a status that is not public is never refused');

-- D8 the draw period ended already: a hand edit of the draw period columns is still checked (Antigravity PR 5343 r1)
UPDATE public.shows SET status = 'draft' WHERE id = pg_temp.id('103');
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.shows SET draw_close_date = %L, draw_close_time = TIME ''23:59'' WHERE id = %L', pg_temp.day(-2), pg_temp.id('103')),
  '22023', 'D8a a short draw period end after the period ended is still refused');
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.shows SET entry_close_date = %L WHERE id = %L', pg_temp.day(-1), pg_temp.id('103')),
  '22023', 'D8b a window change on a short window is still checked');

-- D9 after the draw has run the window is a record
INSERT INTO public.draw_runs (show_id, seed, request_count, drawn_in_count, waitlisted_count, void_count, ordered_request_ids)
VALUES (pg_temp.id('103'), 'seed', 0, 0, 0, 0, '[]'::jsonb);
UPDATE public.shows SET entry_close_date = pg_temp.day(-1) WHERE id = pg_temp.id('103');
SELECT pg_temp.expect_eq(
  (SELECT (entry_close_date AT TIME ZONE 'UTC')::date::text FROM public.shows WHERE id = pg_temp.id('103')),
  ((now() AT TIME ZONE 'UTC')::date - 1)::text, 'D9 after the draw the entry close can change');

-- D11 the publish readiness list says so before the secretary tries (Codex PR 5343 r1)
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM private.show_publish_blockers_for((SELECT s FROM public.shows s WHERE s.id = pg_temp.id('103'))) b
    WHERE b.key = 'draw_window_too_short'),
  '0', 'D11a no blocker once the draw has run (show 103 ran above)');
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM private.show_publish_blockers_for((SELECT s FROM public.shows s WHERE s.id = pg_temp.id('101'))) b
    WHERE b.key = 'draw_window_too_short'),
  '0', 'D11b no blocker for a first-received show');
ALTER TABLE public.shows DISABLE TRIGGER shows_enforce_draw_window_minimum;
UPDATE public.shows SET entry_close_date = pg_temp.day(3) WHERE id = pg_temp.id('102');
ALTER TABLE public.shows ENABLE TRIGGER shows_enforce_draw_window_minimum;
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM private.show_publish_blockers_for((SELECT s FROM public.shows s WHERE s.id = pg_temp.id('102'))) b
    WHERE b.key = 'draw_window_too_short'),
  '1', 'D11c a random-draw draft with a short window is listed as blocked');

-- D10 not callable by clients
SELECT pg_temp.expect_eq(
  (has_function_privilege('anon', 'private.draw_window_earliest_end(timestamptz, time, timestamptz, time, timestamptz, time)', 'EXECUTE')
   OR has_function_privilege('authenticated', 'private.draw_window_earliest_end(timestamptz, time, timestamptz, time, timestamptz, time)', 'EXECUTE')
   OR has_function_privilege('anon', 'private.enforce_draw_window_minimum()', 'EXECUTE')
   OR has_function_privilege('authenticated', 'private.enforce_draw_window_minimum()', 'EXECUTE'))::text,
  'false', 'D10 anon and authenticated cannot execute the helpers');

ROLLBACK;
