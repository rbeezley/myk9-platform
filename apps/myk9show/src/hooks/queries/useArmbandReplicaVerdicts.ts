import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { ARMBAND_LABEL_ENTRIES_KEY } from '@/lib/labels/armbandLabelTypes';
import {
  replicaLabelVerdicts,
  replicaLabelVerdictsKey,
  type ReplicaLabelVerdicts,
} from '@/lib/labels/armbandLabelEligibility';

const NO_VERDICTS: ReplicaLabelVerdicts = new Map();
const NO_VANISHED: ReadonlyMap<string, number> = new Map();

interface VerdictState {
  showId: string | undefined;
  verdicts: ReplicaLabelVerdicts;
  vanishedAt: ReadonlyMap<string, number>;
  ready: boolean;
}

export interface ArmbandReplicaVerdicts {
  verdicts: ReplicaLabelVerdicts;
  /** Entries this show's replica held earlier in this open and holds no longer, with when. */
  vanishedAt: ReadonlyMap<string, number>;
  /** The first replica read for this show has finished (or failed). */
  ready: boolean;
}

/**
 * MYK9-2691: this device's entry statuses for the show, kept current while the labels are open.
 * Read through the replica's show index; every replica change re-reads that index, so a pull,
 * withdrawal or put-back made here or synced from another device reaches open labels. A row
 * that disappears (a confirmed deletion evicts it) is remembered as vanished, and the label
 * rows are re-read from the server so the deletion is confirmed or undone there.
 */
export function useArmbandReplicaVerdicts(showId: string | undefined): ArmbandReplicaVerdicts {
  const queryClient = useQueryClient();
  const [state, setState] = useState<VerdictState>({
    showId,
    verdicts: NO_VERDICTS,
    vanishedAt: NO_VANISHED,
    ready: false,
  });

  useEffect(() => {
    if (!showId) return;
    let active = true;
    let reading = false;
    let rereadAfter = false;
    let lastKey: string | undefined;
    let seen = new Set<string>();
    let vanishedAt = new Map<string, number>();

    const settleFailed = () =>
      setState(prev =>
        // An unreadable replica withholds nothing it does not know (the server statuses and
        // holds still apply), and never erases verdicts it already read.
        prev.showId === showId && prev.ready
          ? prev
          : { showId, verdicts: NO_VERDICTS, vanishedAt: NO_VANISHED, ready: true }
      );

    const read = async () => {
      if (reading) {
        rereadAfter = true;
        return;
      }
      reading = true;
      try {
        const rows = await replicatedEntriesTable.getEntriesByShow(showId);
        if (!active) return;
        const verdicts = replicaLabelVerdicts(rows, showId);
        let vanishedNow = false;
        const nextVanished = new Map(vanishedAt);
        for (const id of seen) {
          if (!verdicts.has(id) && !nextVanished.has(id)) {
            nextVanished.set(id, Date.now());
            vanishedNow = true;
          }
        }
        for (const id of verdicts.keys()) nextVanished.delete(id);
        seen = new Set([...seen, ...verdicts.keys()]);
        const key = `${replicaLabelVerdictsKey(verdicts)}#${[...nextVanished.keys()].sort().join(',')}`;
        if (key !== lastKey) {
          lastKey = key;
          vanishedAt = nextVanished;
          setState({ showId, verdicts, vanishedAt: nextVanished, ready: true });
        }
        if (vanishedNow) {
          void queryClient.invalidateQueries({ queryKey: [...ARMBAND_LABEL_ENTRIES_KEY, showId] });
        }
      } catch {
        if (active) settleFailed();
      } finally {
        reading = false;
        if (active && rereadAfter) {
          rereadAfter = false;
          void read();
        }
      }
    };

    void read();
    const unsubscribe = replicatedEntriesTable.subscribe(() => void read(), {
      emitCurrent: false,
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [showId, queryClient]);

  // A snapshot of another show is not this show's.
  if (state.showId !== showId) {
    return { verdicts: NO_VERDICTS, vanishedAt: NO_VANISHED, ready: false };
  }
  return { verdicts: state.verdicts, vanishedAt: state.vanishedAt, ready: state.ready };
}
