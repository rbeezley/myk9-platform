/**
 * The class list's half of `deviceFinishedClass` (MYK9-3796): a card whose class this phone
 * finished reads Completed while its scores wait, from the same queue the card's
 * "not sent" count reads. Applied on read; the groups' own data is never changed.
 */
import { useMemo } from 'react';
import type { AtShowClassGroup } from './atShowClassListAdapter';
import { hasDeviceFinishes, isFinishedOnDevice } from './deviceFinishedClass';
import { useClassScoreQueue, type ClassScoreQueue } from './useQueuedScoresByClass';

export function applyDeviceFinish(
  groups: AtShowClassGroup[],
  { queued, refused }: ClassScoreQueue
): AtShowClassGroup[] {
  if (queued.size === 0 && !hasDeviceFinishes()) return groups;
  return groups.map(group => ({
    ...group,
    classes: group.classes.map(card =>
      isFinishedOnDevice(
        {
          id: card.id,
          classStatus: card.is_cancelled ? 'cancelled' : card.class_status,
          statusSource: group.handSetClassIds?.has(card.id) ? 'manual' : undefined,
        },
        {
          expected: card.entry_count,
          accounted: card.completed_count,
          waiting: queued.get(card.id) ?? 0,
          refused: refused.get(card.id) ?? 0,
        }
      )
        ? { ...card, class_status: 'completed' as const }
        : card
    ),
  }));
}

export function useDeviceFinishedGroups(
  showId: string | undefined,
  groups: AtShowClassGroup[]
): AtShowClassGroup[] {
  const queue = useClassScoreQueue(showId);
  return useMemo(() => applyDeviceFinish(groups, queue), [groups, queue]);
}
