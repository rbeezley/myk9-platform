import { useIsFetching } from '@tanstack/react-query';

/**
 * MYK9-2906: a replicated table now reports synced the moment its download lands, a beat before
 * the picker's own local reads (class list, judge assignments) have re-read it. While a sync pass
 * runs and the picker shows no class cards yet, those reads are the truth, so the picker waits for them
 * instead of claiming "no classes yet" from a stale read. A picker that already has cards stays on screen (docs/INTENT.md: sync stays in the background).
 *
 * MYK9-2940: `classListProvenEmpty` (the persisted hydration proof says the show truly has no
 * classes) keeps the settled empty screen up through automatic class-list re-reads; only the judge
 * assignment reads, which can still change what a judge sees, hold the wait.
 */
export function useIsFreshReadPending(
  showId: string | undefined,
  isSyncing: boolean,
  hasNoCards: boolean,
  classListProvenEmpty = false
): boolean {
  const readsInFlight = useIsFetching({
    predicate: query =>
      query.queryKey[0] === 'at-show' &&
      ((!classListProvenEmpty && query.queryKey[1] === 'classlist') ||
        query.queryKey[1] === 'judge-assignments') &&
      query.queryKey[2] === showId,
  });
  return isSyncing && hasNoCards && readsInFlight > 0;
}
