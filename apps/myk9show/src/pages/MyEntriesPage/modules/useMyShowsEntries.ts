/**
 * The exhibitor's own entries with their one check-in write path and re-read on return. Shared
 * by My Shows and the show page (MYK9-3365), so both save a check-in the same way.
 *
 * @module MyEntriesPage/modules/useMyShowsEntries
 */

import { useCheckInMutation } from '@/hooks/mutations/useCheckInMutation';
import { useInFlightCount } from '@/hooks/useInFlightCount';
import { useRefreshOnReturn } from '@/hooks/useRefreshOnReturn';
import { useMyEntriesData } from './useMyEntriesData';

export function useMyShowsEntries() {
  const checkInMutation = useCheckInMutation({ writer: 'self-checkin-rpc' });
  // MYK9-1531: `isPending` tracks only the newest mutation; count them all.
  const { track: trackCheckIn, inFlight: checkInsInFlight } = useInFlightCount(
    checkInMutation.mutateAsync
  );
  const entriesData = useMyEntriesData({ persistCheckInStatus: trackCheckIn });
  // MYK9-1523: coming back to the page re-reads it, held only while a check-in
  // is saving (MYK9-1531: every in-flight check-in, not only the newest).
  // A return during the initial load needs no hold: `loadMyEntries` lets the
  // newer read supersede the older one (`readSeq`).
  useRefreshOnReturn(entriesData.refreshEntries, true, checkInsInFlight > 0);
  return entriesData;
}
