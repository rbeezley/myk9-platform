import { useIsFetching } from '@tanstack/react-query';

/**
 * MYK9-2906: a replicated table now reports synced the moment its download lands, a beat before
 * the picker's own local reads (class list, judge assignments) have re-read it. While a sync pass
 * runs and the list is still empty, those reads are the truth, so the picker waits for them
 * instead of claiming "no classes yet" from a stale read.
 */
export function useIsFreshReadPending(
  showId: string | undefined,
  isSyncing: boolean,
  isListEmpty: boolean
): boolean {
  const readsInFlight = useIsFetching({
    predicate: query =>
      query.queryKey[0] === 'at-show' &&
      (query.queryKey[1] === 'classlist' || query.queryKey[1] === 'judge-assignments') &&
      query.queryKey[2] === showId,
  });
  return isSyncing && isListEmpty && readsInFlight > 0;
}
