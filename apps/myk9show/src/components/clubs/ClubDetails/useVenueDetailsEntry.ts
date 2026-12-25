import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { VENUE_EDIT_PARAM, VENUE_EDIT_VALUE } from '@/features/clubs/venueDetailsLink';

/**
 * MYK9-3484: the two ways Edit club opens straight on the saved venues, the club page's Venue
 * details row and the `?edit=venues` link from a show. The link waits for roles, so a cold load
 * does not drop it before the viewer is known to be able to edit.
 */
export function useVenueDetailsEntry(input: {
  canEditClub: boolean;
  rolesLoading: boolean;
  openEditPanel: () => void;
}) {
  const { canEditClub, rolesLoading, openEditPanel } = input;
  const [searchParams, setSearchParams] = useSearchParams();
  const [openOnVenues, setOpenOnVenues] = useState(false);
  const linked = searchParams.get(VENUE_EDIT_PARAM) === VENUE_EDIT_VALUE;

  const openVenueDetails = useCallback(() => {
    setOpenOnVenues(true);
    openEditPanel();
  }, [openEditPanel]);
  const openEdit = useCallback(() => {
    setOpenOnVenues(false);
    openEditPanel();
  }, [openEditPanel]);

  // Opened while rendering, on the first render that knows the viewer may edit.
  const linkReady = linked && !rolesLoading && canEditClub;
  const [linkSeen, setLinkSeen] = useState(false);
  if (linkReady !== linkSeen) {
    setLinkSeen(linkReady);
    if (linkReady) openVenueDetails();
  }

  useEffect(() => {
    if (!linked || rolesLoading) return;
    // Used once: a reload or Back must not reopen the panel.
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev);
        next.delete(VENUE_EDIT_PARAM);
        return next;
      },
      { replace: true }
    );
  }, [linked, rolesLoading, setSearchParams]);

  return { openOnVenues, openVenueDetails, openEdit };
}
