import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { isServerReachableNow, subscribeServerReachability } from '@/lib/serverReachability';
import { invalidatePlacementReaders } from './invalidatePlacementReaders';
import { replicatedDogsTable } from '@/services/replication/ReplicatedDogsTable';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { currentAuthUserId } from './placementOwner';
import { readQueuedCoinFlips } from './queuedCoinFlips';
import {
  hasAnyLocalPlacementWork,
  readLocalPlacements,
  subscribeLocalPlacements,
  type StoredTie,
} from './localPlacementStore';
import {
  reconcileLocalPlacements,
  serverDogLabel,
  type ReconcileDeps,
  type ReconcileOutcome,
} from './reconcileLocalPlacements';

const RETRY_MS = 4000;

function storedTie(value: unknown): StoredTie {
  return value === 'unresolved' || value === 'shared' ? value : null;
}

function placementNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * The label for a dog only the server placed, so the notice can name it. The entry already carries
 * the dog's call name; the dog record is only a fallback, and a failed lookup never stops a pass.
 */
async function labelFor(entry: {
  armband?: unknown;
  dogId?: string | null | undefined;
  dogCallName?: string | null | undefined;
}): Promise<{ label?: string }> {
  let name = entry.dogCallName || undefined;
  if (!name && entry.dogId) {
    try {
      const dog = await replicatedDogsTable.get(entry.dogId);
      name = dog?.callName || dog?.name || undefined;
    } catch {
      // The notice names the dog by armband alone.
    }
  }
  const label = serverDogLabel(entry.armband, name);
  return label ? { label } : {};
}

function depsFor(showId: string): ReconcileDeps {
  return {
    showId,
    currentUserId: currentAuthUserId,
    isOnline: () =>
      (typeof navigator === 'undefined' || navigator.onLine !== false) && isServerReachableNow(),
    blockedClasses: async classIds => {
      // A coin flip still to be sent (MYK9-3163): the server cannot have that answer yet.
      const [pending, flips] = await Promise.all([
        replicatedEntriesTable.pendingClassesForShow(showId),
        readQueuedCoinFlips(),
      ]);
      const flipped = new Set(flips.map(flip => flip.classId));
      const blocked = new Set(
        classIds.filter(
          classId => pending.all || pending.classIds.has(classId) || flipped.has(classId)
        )
      );
      if (blocked.size === classIds.length) return blocked;
      // Also a refused or failed upload, or a row still marked dirty: the replica keeps those
      // scores through a download, so they are not the server's answer. Classes already blocked
      // are not looked at again.
      const unsynced = await replicatedEntriesTable.unsyncedClassIdsForShow(showId, blocked);
      for (const classId of classIds) if (unsynced.has(classId)) blocked.add(classId);
      return blocked;
    },
    pullShow: async () => {
      // A download already running may have started before the last score was acknowledged.
      await replicatedEntriesTable.whenShowSyncSettles(showId);
      const result = await replicatedEntriesTable.sync(showId);
      if (!result?.success) throw new Error('The show could not be downloaded yet');
    },
    readServerClass: async classId =>
      Promise.all(
        (await replicatedEntriesTable.getEntriesByClass(classId)).map(async entry => ({
          id: entry.id,
          placement: placementNumber(entry.finalPlacement),
          tie: storedTie(entry.placementTie),
          ...(await labelFor(entry)),
        }))
      ),
  };
}

/**
 * One reconciler per show for the whole page, not per mounted reader: it owns its own retry
 * timer, so a screen unmounting never strands the work. A request that arrives while a pass runs
 * marks it to go round again.
 */
interface ShowRun {
  running: boolean;
  again: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
}
const runs = new Map<string, ShowRun>();

function runFor(showId: string): ShowRun {
  let run = runs.get(showId);
  if (!run) {
    run = {
      running: false,
      again: false,
      timer: undefined,
    };
    runs.set(showId, run);
  }
  return run;
}

export async function requestReconcile(showId: string, queryClient: QueryClient): Promise<void> {
  const run = runFor(showId);
  if (run.running) {
    run.again = true;
    return;
  }
  if (!hasAnyLocalPlacementWork(showId)) return;
  if (run.timer) clearTimeout(run.timer);
  run.timer = undefined;
  run.running = true;
  let outcome: ReconcileOutcome = 'nothing';
  let changed = false;
  try {
    do {
      run.again = false;
      const userId = await currentAuthUserId();
      const noticesBefore = readLocalPlacements(showId, userId).notices.length;
      outcome = await reconcileLocalPlacements(depsFor(showId)).catch(
        () => 'waiting' as ReconcileOutcome
      );
      if (outcome === 'done' || outcome === 'partial') changed = true;
      if (readLocalPlacements(showId, userId).notices.length > noticesBefore) {
        toast.warning('Some placements changed after reconnecting', {
          description: 'Open the class to see which dogs.',
        });
      }
    } while (run.again && outcome !== 'waiting' && outcome !== 'partial');
  } finally {
    run.running = false;
  }
  if (changed) invalidatePlacementReaders(queryClient, showId);
  if (outcome === 'waiting' || outcome === 'partial') {
    run.timer = setTimeout(() => void requestReconcile(showId, queryClient), RETRY_MS);
  }
}

/**
 * MYK9-3130: while this laptop holds placements the server has not answered, keep
 * trying to reconcile them (on reconnecting, on a change, and every few seconds while a score is
 * still being sent). Mounted with the show's entries read, so it runs wherever the secretary works.
 */
export function useReconcileLocalPlacements(showId: string, enabled: boolean): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!showId || !enabled) return;
    const start = () => void requestReconcile(showId, queryClient);
    start();
    window.addEventListener('online', start);
    const unsubscribe = subscribeLocalPlacements(showId, start);
    // The uplink dying (or coming back) is not a replica change, yet it decides whether the
    // laptop places a class: readers already on screen are told, and a return reconciles (MYK9-3162).
    let lastReachable = isServerReachableNow();
    // Mounted during an outage: the cached readers were filled before it began (MYK9-3162).
    if (!lastReachable) invalidatePlacementReaders(queryClient, showId);
    const unsubscribeReachability = subscribeServerReachability(() => {
      const now = isServerReachableNow();
      if (now === lastReachable) return;
      lastReachable = now;
      invalidatePlacementReaders(queryClient, showId);
      if (now) start();
    });
    return () => {
      window.removeEventListener('online', start);
      unsubscribe();
      unsubscribeReachability();
    };
  }, [showId, enabled, queryClient]);
}
