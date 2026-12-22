/**
 * The exhibitor's own entries with their one check-in write path and re-read on return. Shared
 * by My Shows and the show page (MYK9-3365), so both save a check-in the same way.
 *
 * @module MyEntriesPage/modules/useMyShowsEntries
 */

import { useCallback } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { useCheckInMutation } from '@/hooks/mutations/useCheckInMutation';
import { useInFlightCount } from '@/hooks/useInFlightCount';
import { useRefreshOnReturn } from '@/hooks/useRefreshOnReturn';
import { useMyEntriesData, type PersistCheckInStatusInput } from './useMyEntriesData';
import { OFFLINE_CHECK_IN } from './myShowsCopy';

export function useMyShowsEntries(changeKey?: string) {
  const checkInMutation = useCheckInMutation({ writer: 'self-checkin-rpc' });
  // MYK9-1531: `isPending` tracks only the newest mutation; count them all.
  const { track: trackCheckIn, inFlight: checkInsInFlight } = useInFlightCount(
    checkInMutation.mutateAsync
  );
  // Self check-in is an online-only RPC. React Query would park it while offline with the row
  // already reading "checked in", and a closed app would lose it, so refuse it up front.
  const persistCheckInStatus = useCallback(
    (input: PersistCheckInStatusInput) =>
      // The browser's own flag too: React Query's starts "online" on a cold offline boot.
      navigator.onLine && onlineManager.isOnline()
        ? trackCheckIn(input)
        : Promise.reject(new Error(OFFLINE_CHECK_IN)),
    [trackCheckIn]
  );
  const entriesData = useMyEntriesData({ persistCheckInStatus });
  // MYK9-1523: coming back to the page re-reads it, held only while a check-in
  // is saving (MYK9-1531: every in-flight check-in, not only the newest).
  // A return during the initial load needs no hold: `loadMyEntries` lets the
  // newer read supersede the older one (`readSeq`).
  useRefreshOnReturn(entriesData.refreshEntries, true, checkInsInFlight > 0, changeKey);
  return { ...entriesData, isSavingCheckIn: checkInsInFlight > 0 };
}
