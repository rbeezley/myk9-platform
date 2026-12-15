-- MYK9-3065: a per-show "we take day-of entries" setting (docs/audits/registry-entry-rules-audit-2026-12-15.md
-- rows 4 and 5; AKC Regulations for Scent Work Ch. 3 s.11).
--
--   shows.accepts_day_of_entries boolean NOT NULL DEFAULT false
--
-- Off (the default) is "pre-entry only". On, the show's published close has to be the first
-- trial day and no earlier than one hour before the first trial starts (AKC: the closing of a
-- club that takes day-of entries is the event day, not earlier than one hour before the trial).
-- Exhibitors are already refused after the close (submit_show_entries reads the closing instant),
-- so a QR scan after the close is refused by the server with no new code path here.
--
-- private.day_of_entry_close_problem(show) answers NULL (fine) or the first problem:
--   close_not_event_day   the close day is not the first trial day
--   close_too_early       the close time is earlier than one hour before the first trial's
--                         planned start time on that day
-- It says NULL when it cannot judge: the setting is off, no close date, no trial yet (a show
-- is inserted before its trials), or no planned start time that reads as a clock time.
-- planned_start_time is free text ("9:00 AM", "09:00", "09:00:00"); anything else reads as unknown.
--
-- Backstop: BEFORE INSERT OR UPDATE OF accepts_day_of_entries, entry_close_date, entry_close_time.
-- A trial date or start time edited later is not re-checked here; the Edit show card re-checks
-- the same rule from the app and prints the result.
--
-- Grants: shows has table-level grants only, so the column reads and writes like its neighbours;
-- writes stay under the shows UPDATE policy.

BEGIN;

ALTER TABLE public.shows
  ADD COLUMN IF NOT EXISTS accepts_day_of_entries boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.shows.accepts_day_of_entries IS
  'MYK9-3065: true when the club takes day-of-trial entries (AKC Ch. 3 s.11, optional). The published close must then be the first trial day, no earlier than one hour before the trial starts (private.day_of_entry_close_problem). False is pre-entry only.';

CREATE OR REPLACE FUNCTION private.day_of_entry_close_problem(p_show public.shows)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH first_day AS (
    SELECT min(t.date) AS day
      FROM public.trials t
     WHERE t.show_id = p_show.id AND t.deleted_at IS NULL
  ),
  parsed AS (
    SELECT regexp_match(btrim(coalesce(t.planned_start_time, '')),
                        '^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$') AS m
      FROM public.trials t
      JOIN first_day f ON t.date = f.day
     WHERE t.show_id = p_show.id AND t.deleted_at IS NULL
  ),
  starts AS (
    -- Minutes after midnight of each first-day trial's planned start that reads as a clock time.
    SELECT (CASE
              WHEN m[3] IS NULL THEN m[1]::int
              WHEN upper(m[3]) = 'AM' THEN (m[1]::int % 12)
              ELSE (m[1]::int % 12) + 12
            END) * 60 + m[2]::int AS minutes
      FROM parsed
     WHERE m IS NOT NULL AND m[1]::int <= 23 AND m[2]::int <= 59
  )
  SELECT CASE
    WHEN NOT coalesce(p_show.accepts_day_of_entries, false) THEN NULL
    WHEN p_show.entry_close_date IS NULL THEN NULL
    WHEN (SELECT day FROM first_day) IS NULL THEN NULL
    WHEN (p_show.entry_close_date AT TIME ZONE 'UTC')::date <> (SELECT day FROM first_day)
      THEN 'close_not_event_day'
    WHEN EXISTS (SELECT 1 FROM starts)
         AND (extract(hour FROM p_show.entry_close_time) * 60 + extract(minute FROM p_show.entry_close_time))
             < greatest((SELECT min(minutes) FROM starts) - 60, 0)
      THEN 'close_too_early'
    ELSE NULL
  END;
$$;

COMMENT ON FUNCTION private.day_of_entry_close_problem(public.shows) IS
  'MYK9-3065: NULL, or close_not_event_day / close_too_early, for a show that takes day-of entries, evaluated on the row passed in (a trigger passes NEW). NULL when it cannot judge (setting off, no close date, no trial, no readable start time). Called only by trg_enforce_day_of_entry_close.';

REVOKE ALL ON FUNCTION private.day_of_entry_close_problem(public.shows) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.day_of_entry_close_problem(public.shows) FROM anon;
REVOKE ALL ON FUNCTION private.day_of_entry_close_problem(public.shows) FROM authenticated;

CREATE OR REPLACE FUNCTION public.enforce_day_of_entry_close()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_problem text;
BEGIN
  v_problem := private.day_of_entry_close_problem(NEW);
  IF v_problem = 'close_not_event_day' THEN
    RAISE EXCEPTION 'A show that takes day-of entries has to close entries on the first trial day.'
      USING errcode = '22023', hint = 'close_not_event_day';
  ELSIF v_problem = 'close_too_early' THEN
    RAISE EXCEPTION 'A show that takes day-of entries cannot close earlier than one hour before the first trial starts.'
      USING errcode = '22023', hint = 'close_too_early';
  END IF;
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.enforce_day_of_entry_close() IS
  'MYK9-3065: refuses (22023, hint close_not_event_day or close_too_early) a show that takes day-of entries whose close is not the first trial day or is earlier than one hour before it starts. Trigger function only.';

REVOKE ALL ON FUNCTION public.enforce_day_of_entry_close() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enforce_day_of_entry_close() FROM anon;
REVOKE ALL ON FUNCTION public.enforce_day_of_entry_close() FROM authenticated;

DROP TRIGGER IF EXISTS trg_enforce_day_of_entry_close ON public.shows;
CREATE TRIGGER trg_enforce_day_of_entry_close
  BEFORE INSERT OR UPDATE OF accepts_day_of_entries, entry_close_date, entry_close_time ON public.shows
  FOR EACH ROW EXECUTE FUNCTION public.enforce_day_of_entry_close();

COMMIT;
