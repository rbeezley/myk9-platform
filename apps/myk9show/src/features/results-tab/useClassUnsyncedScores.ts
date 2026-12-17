/**
 * Whether a class still has a score change this device has not got to the server (MYK9-1031).
 *
 * Release on the Results tab asks the server whether the class is checked. While an entry of the
 * class holds a local write the server has not seen, that answer would describe results this
 * device has already moved past, so Release waits. Read per row (`hasUnsyncedLocalWork`: the row
 * is dirty, or a pending or failed mutation points at it), not from the data-level `_syncStatus`
 * hint, which older builds left stuck. Re-read on the replica's own change notice, so an upload
 * ack (which flips only the row's dirty flag) re-enables Release; never polled.
 *
 * `null` until the first read and when the queue cannot be read: unknown is not "nothing waiting".
 */
import { useEffect, useState } from 'react';

import {
  classHasPendingPlacementWork,
  subscribeAnyLocalPlacements,
} from '@/features/placements/localPlacementStore';
import { replicatedEntriesTable } from '@/services/replication';

/**
 * Whether this device still holds a score for the class that the server has not acknowledged
 * (a dirty row, or a pending or failed mutation). The replica only: reconciling placements waits
 * on exactly this, so it must not include the placement work it exists to clear.
 */
export async function classHasUnsyncedReplicaScores(classId: string): Promise<boolean> {
  const entries = await replicatedEntriesTable.getEntriesByClass(classId);
  const flags = await Promise.all(
    entries.map(entry => replicatedEntriesTable.hasUnsyncedLocalWork(entry.id))
  );
  return flags.some(Boolean);
}

/**
 * The Release gate: unsent scores, or a coin flip or placement comparison still queued on this
 * laptop (the server may hold an older winner).
 */
export async function classHasUnsyncedScores(classId: string): Promise<boolean> {
  if (classHasPendingPlacementWork(classId)) return true;
  return classHasUnsyncedReplicaScores(classId);
}

export function useClassUnsyncedScores(classId: string | null): boolean | null {
  const [state, setState] = useState<{ classId: string; unsynced: boolean } | null>(null);
  const [notices, setNotices] = useState(0);

  useEffect(() => {
    const bump = () => setNotices(count => count + 1);
    const unsubscribeReplica = replicatedEntriesTable.subscribe(bump, { emitCurrent: false });
    const unsubscribePlacements = subscribeAnyLocalPlacements(bump);
    return () => {
      unsubscribeReplica();
      unsubscribePlacements();
    };
  }, []);

  useEffect(() => {
    if (!classId) return;
    let cancelled = false;
    void (async () => {
      try {
        const unsynced = await classHasUnsyncedScores(classId);
        if (!cancelled) setState({ classId, unsynced });
      } catch {
        if (!cancelled) setState(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [classId, notices]);

  return classId && state?.classId === classId ? state.unsynced : null;
}
