import { useEffect } from 'react';
import { useClubStore } from '@/store/clubStore';
import type { Club } from '@/types/club-types';

/**
 * Keeps the host club list able to name every club this step needs: the draft's club and the
 * user's own. A club created on the server a moment ago ("Add your club") is not in a list that
 * already has clubs, so a missing one forces a refresh (MYK9-3688).
 */
export function useEnsureHostClubs(clubs: Club[], neededClubIds: Array<string | undefined>): void {
  const ensureClubsReady = useClubStore(state => state.ensureClubsReady);
  const isEmpty = clubs.length === 0;
  // A string, so the effect runs once per new set of missing clubs, not on every render.
  const missing = neededClubIds
    .filter((id): id is string => Boolean(id) && !clubs.some(club => club.id === id))
    .sort()
    .join(',');

  useEffect(() => {
    if (!isEmpty && !missing) return;
    void ensureClubsReady({ requestedClubId: missing.split(',')[0] || undefined });
  }, [isEmpty, missing, ensureClubsReady]);
}
