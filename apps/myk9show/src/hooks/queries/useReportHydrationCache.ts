import { useEffect, useMemo } from 'react';
import { replicatedDogRegistrationsTable, replicatedDogsTable } from '@/services/replication';
import {
  getReportHydrationCache,
  holdReportHydrationCache,
  type ReportHydrationCache,
} from './reportHydrationCache';
import { useReplicaNotices } from './useReplicaNotices';

/**
 * The show's report hydration cache (MYK9-3266), held while this reader is mounted (the last
 * reader to unmount drops its answers), and dropped of its dog answers the moment the dogs or dog
 * registrations replica changes. Not debounced: the drop must land before the debounced
 * re-read that the same notice starts, or that re-read would reuse the old answers.
 */
export function useReportHydrationCache(showId: string): ReportHydrationCache | undefined {
  const cache = useMemo(() => (showId ? getReportHydrationCache(showId) : undefined), [showId]);
  useEffect(() => (showId ? holdReportHydrationCache(showId) : undefined), [showId]);
  // Built on first render, not at import, so mocks of the replication module stay partial.
  const dogSources = useMemo(
    () => (showId ? [replicatedDogsTable, replicatedDogRegistrationsTable] : []),
    [showId]
  );
  useReplicaNotices(Boolean(cache), dogSources, () => cache?.invalidateDogReads());
  return cache;
}
