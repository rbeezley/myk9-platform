import type { QueryClient } from '@tanstack/react-query';
import type { ReplicationSyncActions } from '@/context/ReplicationSyncContext';
import { judgeDayCapacityKey } from '@/hooks/queries/useJudgeDayCapacity';
import { classAvailabilityQueryKey } from '@/hooks/useClassAvailability';

/**
 * A trial or class limit is saved on the device first, and the figures for open spots are the
 * server's. So they are re-read now, and again once a pass has sent the change up (MYK9-3700).
 */
export async function refreshAvailability(
  queryClient: QueryClient,
  showId: string,
  sync: ReplicationSyncActions | null,
  trialIds: readonly string[]
): Promise<void> {
  const invalidate = () =>
    Promise.all(
      [classAvailabilityQueryKey(showId), judgeDayCapacityKey(showId)].map(queryKey =>
        queryClient.invalidateQueries({ queryKey })
      )
    );
  await invalidate();
  void sync
    ?.triggerSync([...new Set(trialIds)].map(scopeId => ({ name: 'classes', scopeId })))
    .then(invalidate)
    .catch(() => undefined);
}
