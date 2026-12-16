-- MYK9-3071: a random-draw show states when and where the draw is held.
--
-- AKC Scent Work s.26: the premium states the draw date, time and place. Information only: nothing
-- in the draw or the entry window reads these columns, so they never gate an entry.
--   draw_held_on    the day the draw is held (a plain calendar day)
--   draw_held_time  the clock time, in the show's zone; needs a day
--   draw_held_place where, free text up to 200 characters
--
-- Grants: shows has table-level grants and no column ACLs (MYK9-1019), so the new columns read and write
-- like their neighbours, under the shows UPDATE policy.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.shows
  ADD COLUMN IF NOT EXISTS draw_held_on date,
  ADD COLUMN IF NOT EXISTS draw_held_time time,
  ADD COLUMN IF NOT EXISTS draw_held_place text;

ALTER TABLE public.shows
  ADD CONSTRAINT shows_draw_held_time_needs_day
    CHECK (draw_held_time IS NULL OR draw_held_on IS NOT NULL),
  ADD CONSTRAINT shows_draw_held_place_length
    CHECK (draw_held_place IS NULL OR (char_length(draw_held_place) BETWEEN 1 AND 200));

COMMENT ON COLUMN public.shows.draw_held_on IS
  'MYK9-3071: the day a random-draw show''s draw is held; printed on the premium. Information only.';
COMMENT ON COLUMN public.shows.draw_held_time IS
  'MYK9-3071: the clock time of the draw on draw_held_on, in the show''s zone. NULL = no time stated.';
COMMENT ON COLUMN public.shows.draw_held_place IS
  'MYK9-3071: where the draw is held (free text, 1 to 200 characters); printed on the premium.';

COMMIT;
