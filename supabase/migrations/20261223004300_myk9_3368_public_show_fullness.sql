-- MYK9-3368: tell the public show page which classes are full, and whether a wait list takes them.
--
-- The wizard's and cart's capacity reads are closed to anon and return counts. A visitor who is not
-- signed in gets this one instead: booleans only, one row per class, built on the same functions the
-- server admits entries with (class_entry_availability, show_entry_total_reached,
-- show_waitlist_state), so the page cannot say "open" where checkout says "full".
--
--   full           the class, its judge's day, or the show's total is at its limit.
--   waitlist_open  full, the class takes a wait list, and the show's wait list is open (not at its
--                  size limit, not past its closing time).
--   show_full      the show's total entry limit is reached.
--
-- No rows for a show that is not publicly open (only published / upcoming / in_progress, not
-- deleted), or a random draw that has not run; no row for a class that is cancelled, started or
-- finished. No row is "not stated", never "open".
--
-- No table, column or table grant changes. Deploy order: this migration, then the site (before the
-- migration the call fails and the page states nothing, as today).

BEGIN;

CREATE OR REPLACE FUNCTION public.get_public_show_fullness(p_show_id uuid)
RETURNS TABLE (
  class_id uuid,
  "full" boolean,
  waitlist_open boolean,
  show_full boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH visible AS (
    SELECT s.id
    FROM public.shows s
    WHERE s.id = p_show_id
      AND s.deleted_at IS NULL
      AND s.status = ANY (ARRAY['published', 'upcoming', 'in_progress'])
      AND NOT private.draw_show_admission_closed(s.id)
  ),
  show_classes AS (
    SELECT c.id
    FROM visible v
    JOIN public.trials t ON t.show_id = v.id AND t.deleted_at IS NULL
    JOIN public.classes c ON c.trial_id = t.id AND c.deleted_at IS NULL
  ),
  -- The caller's own cart holds are left out for a signed-in exhibitor, as in the wizard;
  -- anon has no auth.uid(), so every hold counts.
  -- MATERIALIZED so the show-wide counts run once, not once per class.
  show_wide AS MATERIALIZED (
    SELECT
      public.show_entry_total_reached(v.id, auth.uid()) AS show_full,
      public.show_waitlist_state(v.id) = 'open' AS waitlist_takes_rows
    FROM visible v
  )
  SELECT
    a.class_id,
    (a.class_full OR a.judge_day_full OR sw.show_full),
    (a.class_full OR a.judge_day_full OR sw.show_full)
      AND a.allow_waitlist
      AND sw.waitlist_takes_rows,
    sw.show_full
  FROM public.class_entry_availability(ARRAY(SELECT sc.id FROM show_classes sc), auth.uid()) a
  CROSS JOIN show_wide sw
  WHERE a.self_service_block IS NULL OR a.self_service_block = 'full';
$$;

COMMENT ON FUNCTION public.get_public_show_fullness(uuid) IS
  'MYK9-3368: the public show page''s full and wait-list states. Booleans only, no counts and no '
  'entry data; anon may call it. Rows only for classes of a publicly open show that could still '
  'take an entry.';

REVOKE ALL ON FUNCTION public.get_public_show_fullness(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_show_fullness(uuid) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
