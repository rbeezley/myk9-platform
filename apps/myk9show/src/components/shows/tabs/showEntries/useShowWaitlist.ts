/**
 * MYK9-3365: the signed-in exhibitor's wait-list places and offers for one show, from the read My
 * Shows uses.
 *
 * @module components/shows/tabs/showEntries/useShowWaitlist
 */

import { useMemo } from 'react';
import { useExhibitorProfile } from '@/hooks/useExhibitorProfile';
import { useMyWaitlistEntries } from '@/hooks/queries/useMyWaitlistEntries';

export function useShowWaitlist(showId: string) {
  const {
    profile,
    isLoading: profileLoading,
    error: profileError,
    refetch: refetchProfile,
  } = useExhibitorProfile();
  const waitlist = useMyWaitlistEntries(profile?.id);
  const places = useMemo(
    () => waitlist.entries.filter(entry => entry.showId === showId),
    [waitlist.entries, showId]
  );
  return {
    /** The My Shows wait-list object, narrowed to this show. */
    waitlist: { ...waitlist, entries: places },
    places,
    isLoading: profileLoading || waitlist.isLoading,
    // Either failed read leaves this person's places unknown, which is not "none".
    error: profileError ?? waitlist.error,
    retry: () => {
      if (profileError) void refetchProfile();
      else void waitlist.refetchWaitlistOffers();
    },
  };
}
