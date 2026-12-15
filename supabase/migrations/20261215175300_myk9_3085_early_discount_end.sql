-- MYK9-3085: when an early-entry discount ends, stated on the premium of a show that takes
-- day-of entries (docs/audits/registry-entry-rules-audit-2026-12-15.md row 5; AKC Regulations for
-- Scent Work Ch. 3 s.11: a club that discounts early entries states when the discount ends).
--
--   shows.early_discount_ends_on date NULL
--
-- Statement only: nothing prices from it (entry discounts at checkout are MYK9-1935, Parked).
-- It only makes sense while the show takes day-of entries, so a date is refused unless
-- accepts_day_of_entries is on; turning the setting off has to clear the date in the same write.
--
-- Grants: shows has table-level grants only, so the column reads and writes like its neighbours;
-- writes stay under the shows UPDATE policy.

ALTER TABLE public.shows
  ADD COLUMN IF NOT EXISTS early_discount_ends_on date;

ALTER TABLE public.shows
  ADD CONSTRAINT shows_early_discount_needs_day_of_entries
  CHECK (early_discount_ends_on IS NULL OR accepts_day_of_entries);

COMMENT ON COLUMN public.shows.early_discount_ends_on IS
  'MYK9-3085: the last day of the club''s early-entry discount, printed on the premium. Only while accepts_day_of_entries is on. Statement only; nothing prices from it.';
