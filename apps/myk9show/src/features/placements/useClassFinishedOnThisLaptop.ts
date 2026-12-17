import { useEffect, useState } from 'react';

import { isAccountedFor, isExpectedEntry } from '@/features/_shared/entryAccounting';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { currentAuthUserId } from './placementOwner';
import {
  ownsLocalPlacements,
  readLocalPlacements,
  subscribeLocalPlacements,
} from './localPlacementStore';

/**
 * MYK9-3162: does this laptop know the class is finished before the server says so?
 *
 * The class's status comes from the server, so a class finished offline would show no results
 * until the laptop reconnected. The answer is read live from the entries on this device, never
 * kept: `null` means this laptop placed nothing here (the server's status decides), `true` means
 * it placed the class and every dog is still accounted for, `false` means it placed the class and
 * a score has since been undone, which overrides a cached "complete". Results only; posting keeps
 * its own online-only rule.
 */
export function useClassFinishedOnThisLaptop(showId: string, classId: string): boolean | null {
  const [finished, setFinished] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void (async () => {
        const userId = await currentAuthUserId();
        const state = readLocalPlacements(showId);
        if (!ownsLocalPlacements(state, userId) || state.snapshots[classId] === undefined) {
          if (!cancelled) setFinished(null);
          return;
        }
        const members = await replicatedEntriesTable.getByClassOrThrow(classId);
        const expected = members.filter(isExpectedEntry);
        const complete = expected.length > 0 && expected.every(isAccountedFor);
        if (!cancelled) setFinished(complete);
      })().catch(() => {
        if (!cancelled) setFinished(null);
      });
    };
    refresh();
    const unsubscribeStore = subscribeLocalPlacements(showId, refresh);
    const unsubscribeEntries = replicatedEntriesTable.subscribe(refresh, { emitCurrent: false });
    // Another tab of the same laptop finishing or reopening the class writes the store.
    window.addEventListener('storage', refresh);
    return () => {
      cancelled = true;
      unsubscribeStore();
      unsubscribeEntries();
      window.removeEventListener('storage', refresh);
    };
  }, [showId, classId]);
  return finished;
}
