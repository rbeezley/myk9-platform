import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { recordCoinFlips } from '@/features/show-map/classTiesMutations';
import { queryKeys } from '@/lib/queryClient';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import {
  isLocalPlacementStateEmpty,
  readLocalPlacements,
  scoreSignature,
  subscribeLocalPlacements,
  type StoredTie,
} from './localPlacementStore';
import {
  reconcileLocalPlacements,
  type ReconcileDeps,
  type ReconcileOutcome,
} from './reconcileLocalPlacements';

const RETRY_MS = 4000;
interface Runner {
  again: boolean;
  promise: Promise<ReconcileOutcome>;
}
const running = new Map<string, Runner>();

function storedTie(value: unknown): StoredTie {
  return value === 'unresolved' || value === 'shared' ? value : null;
}

function placementNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function depsFor(showId: string): ReconcileDeps {
  return {
    showId,
    isOnline: () => typeof navigator === 'undefined' || navigator.onLine !== false,
    hasPendingWrites: () => replicatedEntriesTable.hasPendingWritesForShow(showId),
    sendFlips: recordCoinFlips,
    pullShow: async () => {
      const result = await replicatedEntriesTable.sync(showId);
      if (!result?.success) throw new Error('The show could not be downloaded yet');
    },
    readScores: async classId =>
      Object.fromEntries(
        (await replicatedEntriesTable.getEntriesByClass(classId)).map(entry => [
          entry.id,
          scoreSignature({
            faults: entry.totalFaults ?? null,
            points: entry.points_earned ?? null,
            time: entry.searchTimeSeconds ?? null,
          }),
        ])
      ),
    readServerClass: async classId =>
      (await replicatedEntriesTable.getEntriesByClass(classId)).map(entry => ({
        id: entry.id,
        placement: placementNumber(entry.finalPlacement),
        tie: storedTie(entry.placementTie),
      })),
  };
}

/**
 * MYK9-3130: while this laptop holds placements or coin flips the server has not answered, keep
 * trying to reconcile them (on reconnecting, and every few seconds while a score is still being
 * sent). Mounted with the show's entries read, so it runs wherever the secretary works.
 */
export function useReconcileLocalPlacements(showId: string, enabled: boolean): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!showId || !enabled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const attempt = async () => {
      if (cancelled || isLocalPlacementStateEmpty(readLocalPlacements(showId))) return;
      // One pass per show at a time, shared by every mounted reader. A request that arrives
      // while a pass runs marks it to go round again, so a change saved mid-pass is not missed.
      const existing = running.get(showId);
      if (existing) {
        existing.again = true;
        return;
      }
      const runner: Runner = { again: false, promise: Promise.resolve('nothing') };
      running.set(showId, runner);
      runner.promise = (async () => {
        let outcome: ReconcileOutcome = 'nothing';
        let changed = false;
        do {
          runner.again = false;
          const before = readLocalPlacements(showId).notices.length;
          outcome = await reconcileLocalPlacements(depsFor(showId)).catch(
            () => 'waiting' as ReconcileOutcome
          );
          if (outcome === 'done') {
            changed = true;
            if (readLocalPlacements(showId).notices.length > before) {
              toast.warning('Some placements changed after reconnecting', {
                description: 'Open the class to see which dogs.',
              });
            }
          }
        } while (runner.again && outcome !== 'waiting');
        if (changed) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.showEntries(showId) });
        }
        return outcome;
      })().finally(() => running.delete(showId));
      const outcome = await runner.promise;
      if (cancelled) return;
      if (outcome === 'waiting') timer = setTimeout(() => void attempt(), RETRY_MS);
    };

    const start = () => {
      if (timer) clearTimeout(timer);
      void attempt();
    };
    start();
    window.addEventListener('online', start);
    const unsubscribe = subscribeLocalPlacements(showId, start);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener('online', start);
      unsubscribe();
    };
  }, [showId, enabled, queryClient]);
}
