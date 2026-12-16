-- MYK9-3070: a random-draw show keeps entries open at least 7 days before its draw.
--
-- AKC and UKC require the entry period to stay open at least 7 days before a random draw. Until now the
-- draw only checked that the draw period had ended (private.show_draw_closes_at, MYK9-3091), and the entry
-- window could be saved shorter than 7 days.
--
-- The rule: for a random_draw show, the draw period end (the earlier of draw_close_date/time and the entry
-- close, exactly as private.show_draw_closes_at reads it) must be at least 7 days after entries open.
-- Both ends are compared as the show's own wall-clock moments (day + time, no time zone), the way the
-- secretary reads them, so a 9:00 AM opening needs a 9:00 AM or later draw period end 7 days on, and the
-- browser can apply the identical rule. With no opening day, or no end at all, there is no window to
-- measure and nothing is refused.
--
-- Where it fires (BEFORE INSERT OR UPDATE on shows):
--   * entry_method becomes random_draw, or any of entry_open/close/draw_close date or time changes on a
--     random_draw show: refused with SQLSTATE 22023 and a plain message naming the earliest allowed end.
--   * a random_draw show becomes public (published, upcoming, ...): refused the same way.
--   * not after the draw has run (the draw period is a record then, MYK9-3091), and not for the draw
--     writing down the deadline it ran under (run_entry_draw_seeded raises myk9.draw_recording_deadline
--     around that one update; nothing else sets it).
-- A show that already breaks the rule can still change anything else (name, fees, status to completed).
--
-- Grants: the helper and trigger function are service_role only, like private.show_draw_closes_at.
--
-- Deploy order: this migration, then the site.

BEGIN;

SET LOCAL lock_timeout = '5s';

-- The earliest moment the draw period may end, or NULL when the window is long enough or cannot be measured.
CREATE OR REPLACE FUNCTION private.draw_window_earliest_end(
  p_open_date timestamptz,
  p_open_time time,
  p_close_date timestamptz,
  p_close_time time,
  p_draw_date timestamptz,
  p_draw_time time
)
RETURNS timestamp
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE WHEN w.open_at IS NOT NULL AND w.end_at IS NOT NULL AND w.end_at < w.open_at + INTERVAL '7 days'
              THEN w.open_at + INTERVAL '7 days'
         END
  FROM (
    SELECT
      CASE WHEN p_open_date IS NULL THEN NULL::timestamp
           ELSE (p_open_date AT TIME ZONE 'UTC')::date + COALESCE(p_open_time, TIME '00:00') END AS open_at,
      CASE
        WHEN d.at IS NULL THEN e.at
        WHEN p_open_date IS NOT NULL
             AND d.at <= (p_open_date AT TIME ZONE 'UTC')::date + COALESCE(p_open_time, TIME '00:00') THEN e.at
        WHEN e.at IS NULL THEN d.at
        ELSE LEAST(d.at, e.at)
      END AS end_at
    FROM (SELECT CASE WHEN p_close_date IS NULL THEN NULL::timestamp
                      ELSE (p_close_date AT TIME ZONE 'UTC')::date + COALESCE(p_close_time, TIME '23:59') END AS at) e,
         (SELECT CASE WHEN p_draw_date IS NULL THEN NULL::timestamp
                      ELSE (p_draw_date AT TIME ZONE 'UTC')::date + COALESCE(p_draw_time, TIME '23:59') END AS at) d
  ) w;
$$;

COMMENT ON FUNCTION private.draw_window_earliest_end(timestamptz, time, timestamptz, time, timestamptz, time) IS
  'MYK9-3070: the earliest wall-clock moment a random-draw show''s draw period may end (7 days after entries open), or NULL when the window is long enough or cannot be measured (no opening day, no end). The end is the draw period end held to the entry close, as private.show_draw_closes_at reads it.';

REVOKE ALL ON FUNCTION private.draw_window_earliest_end(timestamptz, time, timestamptz, time, timestamptz, time) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.draw_window_earliest_end(timestamptz, time, timestamptz, time, timestamptz, time) TO service_role;

CREATE OR REPLACE FUNCTION private.enforce_draw_window_minimum()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_earliest timestamp;
BEGIN
  IF NEW.entry_method IS DISTINCT FROM 'random_draw' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.entry_method IS NOT DISTINCT FROM OLD.entry_method
       AND NEW.entry_open_date IS NOT DISTINCT FROM OLD.entry_open_date
       AND NEW.entry_open_time IS NOT DISTINCT FROM OLD.entry_open_time
       AND NEW.entry_close_date IS NOT DISTINCT FROM OLD.entry_close_date
       AND NEW.entry_close_time IS NOT DISTINCT FROM OLD.entry_close_time
       AND NEW.draw_close_date IS NOT DISTINCT FROM OLD.draw_close_date
       AND NEW.draw_close_time IS NOT DISTINCT FROM OLD.draw_close_time
       AND NOT (private.show_status_is_public(NEW.status) AND NOT private.show_status_is_public(OLD.status)) THEN
      RETURN NEW;
    END IF;

    -- The draw writing down the deadline it ran under (run_entry_draw_seeded, below) is not a new choice.
    -- Only that function raises the flag, for the transaction, around its own update (Antigravity PR 5343 r1:
    -- a time test alone let any edit of the draw period columns skip the check between the period end and the draw).
    IF pg_catalog.current_setting('myk9.draw_recording_deadline', true) = 'on' THEN
      RETURN NEW;
    END IF;

    IF EXISTS (SELECT 1 FROM public.draw_runs d WHERE d.show_id = NEW.id) THEN
      RETURN NEW;
    END IF;
  END IF;

  v_earliest := private.draw_window_earliest_end(
    NEW.entry_open_date, NEW.entry_open_time,
    NEW.entry_close_date, NEW.entry_close_time,
    NEW.draw_close_date, NEW.draw_close_time
  );

  IF v_earliest IS NOT NULL THEN
    RAISE EXCEPTION 'A random draw needs entries open for at least 7 days before the draw. Move the end of the draw period (or the entry close) to % or later, or open entries earlier.',
      pg_catalog.to_char(v_earliest, 'FMMonth FMDD, YYYY "at" FMHH12:MI AM')
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;

-- The wrapper of 20261215195700 (MYK9-3091), copied unchanged except that the deadline write raises the flag above.
CREATE OR REPLACE FUNCTION private.run_entry_draw_seeded(p_show_id uuid, p_seed text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_result jsonb;
  v_closes timestamptz;
  v_tz text;
  v_local timestamp;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('entry_draw:' || p_show_id::text));
  v_closes := private.show_draw_closes_at(p_show_id);
  IF v_closes IS NOT NULL
     AND pg_catalog.now() >= v_closes
     AND NOT EXISTS (SELECT 1 FROM public.draw_runs d WHERE d.show_id = p_show_id) THEN
    SELECT w.tz INTO v_tz FROM private.show_entry_window(p_show_id, NULL, NULL, NULL, NULL) w;
    v_local := (v_closes - INTERVAL '1 minute') AT TIME ZONE v_tz;
    PERFORM pg_catalog.set_config('myk9.draw_recording_deadline', 'on', true);
    UPDATE public.shows s
    SET draw_close_date = (v_local::date)::timestamp AT TIME ZONE 'UTC',
        draw_close_time = v_local::time
    WHERE s.id = p_show_id
      AND (s.draw_close_date IS DISTINCT FROM (v_local::date)::timestamp AT TIME ZONE 'UTC'
           OR s.draw_close_time IS DISTINCT FROM v_local::time);
    PERFORM pg_catalog.set_config('myk9.draw_recording_deadline', '', true);
  END IF;

  PERFORM pg_catalog.set_config('myk9.entry_draw_running', 'on', true);
  v_result := private.run_entry_draw_seeded_inner(p_show_id, p_seed);
  PERFORM pg_catalog.set_config('myk9.entry_draw_running', '', true);
  RETURN v_result;
END;
$fn$;

COMMENT ON FUNCTION private.run_entry_draw_seeded(uuid, text) IS
  'MYK9-3045: the draw itself (wrapper). Raises myk9.entry_draw_running for the transaction so winners can be promoted into entries before draw_runs is written, then calls the draw. MYK9-3091: first records the effective draw period end on the show, so it stays the one the draw ran under. MYK9-3070: that write raises myk9.draw_recording_deadline so the 7-day check lets it through.';

REVOKE ALL ON FUNCTION private.run_entry_draw_seeded(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.run_entry_draw_seeded(uuid, text) TO service_role;

COMMENT ON FUNCTION private.enforce_draw_window_minimum() IS
  'MYK9-3070: a random-draw show cannot be saved or made public with fewer than 7 days between entries opening and the draw period ending (22023). Skipped once the draw has run and for the draw recording its own deadline.';

REVOKE ALL ON FUNCTION private.enforce_draw_window_minimum() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.enforce_draw_window_minimum() TO service_role;

DROP TRIGGER IF EXISTS shows_enforce_draw_window_minimum ON public.shows;
CREATE TRIGGER shows_enforce_draw_window_minimum
  BEFORE INSERT OR UPDATE OF entry_method, entry_open_date, entry_open_time, entry_close_date, entry_close_time,
    draw_close_date, draw_close_time, status ON public.shows
  FOR EACH ROW EXECUTE FUNCTION private.enforce_draw_window_minimum();

COMMIT;
