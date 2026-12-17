import { useEffect, useState } from 'react';

import { currentAuthUserId } from './placementOwner';
import {
  ownsLocalPlacements,
  readLocalPlacements,
  subscribeLocalPlacements,
} from './localPlacementStore';

/**
 * MYK9-3162: this laptop placed the class on its own (offline, every dog accounted for) and has
 * not yet heard the server's answer. The class's status comes from the server, so without this a
 * class finished offline would show no results until the laptop reconnected. It shows the results
 * only; posting keeps its own online-only rule.
 */
export function useClassHasLocalPlacements(showId: string, classId: string): boolean {
  const [has, setHas] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void currentAuthUserId().then(userId => {
        if (cancelled) return;
        const state = readLocalPlacements(showId);
        setHas(
          ownsLocalPlacements(state, userId) &&
            state.snapshots[classId] !== undefined &&
            state.snapshots[classId]?.reopened !== true
        );
      });
    };
    refresh();
    const unsubscribe = subscribeLocalPlacements(showId, refresh);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [showId, classId]);
  return has;
}
