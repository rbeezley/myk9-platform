-- MYK9-3064 (PR 3b-3): switch club waivers on.
--
-- private.club_waivers_available() was `SELECT false` since 20261215042300 (owner safeguard 4: the feature stays
-- unavailable to clubs until every entry path enforces it). Every path now does:
--   online wizard + card checkout   record_waiver_acceptances + cart_waivers_missing (20261215052900, 20261215195300)
--   entries / waitlist triggers     check_entry_waivers on insert and on dog/show change or restore (20261215042300)
--   random draw                     request_entry_draw checks waivers; the draw voids uncovered dogs (20261215153700)
--   secretary desk (mail-in, card)  paper acceptances recorded before the entry (PR 5309, no migration)
--   offline desk                    refuses a waiver show and asks the desk to reconnect (PR 5309)
-- and the setup card and the secretary's view of acceptances shipped in 20261216143700.
--
-- CREATE OR REPLACE keeps the function's existing grants (authenticated, service_role).
CREATE OR REPLACE FUNCTION private.club_waivers_available()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT true;
$$;
