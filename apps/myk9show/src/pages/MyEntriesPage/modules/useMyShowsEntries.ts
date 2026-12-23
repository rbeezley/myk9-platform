/**
 * The exhibitor's own entries with their one check-in write path and re-read on return. Shared
 * by My Shows and the show page (MYK9-3365), so both save a check-in the same way.
 *
 * @module MyEntriesPage/modules/useMyShowsEntries
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { useCheckInMutation } from '@/hooks/mutations/useCheckInMutation';
import { useInFlightCount } from '@/hooks/useInFlightCount';
import { useRefreshOnReturn } from '@/hooks/useRefreshOnReturn';
import { isConfirmedRead } from '@/services/database/entries/userEntriesRead';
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
  // INTENT: rows read before the connection dropped are not current again until the server
  // answers a later read (MYK9-3365).
  const readsRef = useRef(entriesData.confirmedReads);
  useEffect(() => {
    readsRef.current = entriesData.confirmedReads;
  }, [entriesData.confirmedReads]);
  const [readsWhenDropped, setReadsWhenDropped] = useState<number | null>(null);
  useEffect(() => {
    const onDrop = () => setReadsWhenDropped(readsRef.current);
    window.addEventListener('offline', onDrop);
    return () => window.removeEventListener('offline', onDrop);
  }, []);
  const isCurrentRead =
    isConfirmedRead(entriesData.source, entriesData.isError) &&
    (readsWhenDropped === null || entriesData.confirmedReads > readsWhenDropped);
  return { ...entriesData, isCurrentRead, isSavingCheckIn: checkInsInFlight > 0 };
}
