import { useEffect, useMemo, useState } from 'react';

import {
  isAccountedFor,
  isExpectedEntry,
  type EntryAccountingFields,
} from '@/features/_shared/entryAccounting';
import { currentAuthUserId } from './placementOwner';
import {
  ownsLocalPlacements,
  readLocalPlacements,
  subscribeLocalPlacements,
} from './localPlacementStore';

export type LaptopLifecycle = 'complete' | 'in-progress';

type EntryRow = EntryAccountingFields & { classId?: unknown; class_id?: unknown };

/**
 * MYK9-3162: the lifecycle this laptop gives a class it placed on its own (offline, snapshot
 * waiting for the server's answer). The class's stored status comes from the server, so a class
 * finished offline would stay "in progress" everywhere until the laptop reconnected, and a score
 * undone since would leave a cached "complete" standing. Read live from the entries, never kept:
 * the one status every panel of the focused class follows, set where the cockpit builds its
 * classes. Classes this laptop placed nothing for are absent, so the server's status decides.
 */
export function laptopClassLifecycles(
  placedClassIds: readonly string[],
  entries: readonly Record<string, unknown>[]
): Map<string, LaptopLifecycle> {
  const placed = new Set(placedClassIds);
  const byClass = new Map<string, EntryRow[]>();
  for (const entry of entries as unknown as readonly EntryRow[]) {
    const classId = entry.classId ?? entry.class_id;
    if (typeof classId !== 'string' || !placed.has(classId)) continue;
    byClass.set(classId, [...(byClass.get(classId) ?? []), entry]);
  }
  const result = new Map<string, LaptopLifecycle>();
  for (const classId of placed) {
    const expected = (byClass.get(classId) ?? []).filter(isExpectedEntry);
    const complete = expected.length > 0 && expected.every(isAccountedFor);
    result.set(classId, complete ? 'complete' : 'in-progress');
  }
  return result;
}

/** The classes this signed-in account placed on this laptop and has not reconciled yet. */
function usePlacedClassIds(showId: string): readonly string[] {
  const [ids, setIds] = useState<readonly string[]>([]);
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void currentAuthUserId().then(userId => {
        if (cancelled) return;
        const state = readLocalPlacements(showId);
        const next = ownsLocalPlacements(state, userId) ? Object.keys(state.snapshots).sort() : [];
        setIds(previous => (previous.join('|') === next.join('|') ? previous : next));
      });
    };
    refresh();
    const unsubscribe = subscribeLocalPlacements(showId, refresh);
    // Another tab of this laptop finishing a class writes the store.
    window.addEventListener('storage', refresh);
    return () => {
      cancelled = true;
      unsubscribe();
      window.removeEventListener('storage', refresh);
    };
  }, [showId]);
  return ids;
}

export function useLaptopClassLifecycles(
  showId: string,
  entries: readonly Record<string, unknown>[]
): ReadonlyMap<string, LaptopLifecycle> {
  const placed = usePlacedClassIds(showId);
  return useMemo(() => laptopClassLifecycles(placed, entries), [placed, entries]);
}
