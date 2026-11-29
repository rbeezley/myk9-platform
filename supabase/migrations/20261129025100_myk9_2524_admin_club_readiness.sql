-- =============================================================================
-- MYK9-2524: one call returns every live club's readiness, for the site admin's
-- Clubs list.
--
--   public.admin_club_readiness()
--     club_id                      the live club (deleted_at IS NULL)
--     blockers                     keys from private.club_publish_blockers_for
--                                  (the rule the secretary list reads), in
--                                  position order; empty = nothing blocks
--     has_published_or_draft_show  clubs.first_show_published_at is set, or the
--                                  club has a non-deleted draft show: the same
--                                  two predicates as public.club_first_show_state
--     request_status               status of the newest club_access_requests row
--                                  with created_club_id = the club (created_at
--                                  desc, id desc); NULL when none
--
-- Site admin only (42501 for anyone else, checked once up front). Read-only; no
-- existing function is edited.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.admin_club_readiness()
RETURNS TABLE (
  club_id uuid,
  blockers text[],
  has_published_or_draft_show boolean,
  request_status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_site_admin() THEN
    RAISE EXCEPTION 'not authorized to read club readiness'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT c.id,
         coalesce(
           (SELECT array_agg(b.key ORDER BY b."position")
              FROM private.club_publish_blockers_for(c.id) b),
           ARRAY[]::text[]),
         (c.first_show_published_at IS NOT NULL
          OR EXISTS (SELECT 1 FROM public.shows s
                      WHERE s.club_id = c.id
                        AND s.status = 'draft'
                        AND s.deleted_at IS NULL)),
         (SELECT r.status FROM public.club_access_requests r
           WHERE r.created_club_id = c.id
           ORDER BY r.created_at DESC, r.id DESC
           LIMIT 1)
    FROM public.clubs c
   WHERE c.deleted_at IS NULL
   ORDER BY c.name, c.id;
END;
$$;

COMMENT ON FUNCTION public.admin_club_readiness() IS
  'MYK9-2524: one row per live club for the site admin Clubs list: blockers (keys from private.club_publish_blockers_for, the secretary''s rule), has_published_or_draft_show (club_first_show_state''s predicates) and request_status (newest club_access_requests row for created_club_id). Site admin only (42501 otherwise). Read-only.';

REVOKE ALL ON FUNCTION public.admin_club_readiness() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_club_readiness() FROM anon;
REVOKE ALL ON FUNCTION public.admin_club_readiness() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.admin_club_readiness() TO authenticated;
