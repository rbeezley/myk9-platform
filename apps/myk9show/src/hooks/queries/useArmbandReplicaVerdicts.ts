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

interface VerdictState {
  showId: string | undefined;
  verdicts: ReplicaLabelVerdicts;
  ready: boolean;
}

export interface ArmbandReplicaVerdicts {
  verdicts: ReplicaLabelVerdicts;
  /** The first replica read for this show has finished (or failed). */
  ready: boolean;
}

/**
 * MYK9-2691: this device's entry statuses for the show, kept current while the labels are open.
 * Read through the replica's show index, and read again on every replica change in this tab and
 * whenever the tab comes back into view (a write in another tab notifies only that tab). A row
 * that leaves the replica makes the label rows re-read from the server.
 */
export function useArmbandReplicaVerdicts(showId: string | undefined): ArmbandReplicaVerdicts {
  const queryClient = useQueryClient();
  const [state, setState] = useState<VerdictState>({
    showId,
    verdicts: NO_VERDICTS,
    ready: false,
  });

  useEffect(() => {
    if (!showId) return;
    let active = true;
    let reading = false;
    let readAgain = false;
    let lastKey: string | undefined;
    let held = new Set<string>();

    const read = async () => {
      if (reading) {
        readAgain = true;
        return;
      }
      reading = true;
      try {
        const verdicts = replicaLabelVerdicts(
          await replicatedEntriesTable.getEntriesByShow(showId),
          showId
        );
        // A confirmed deletion or a reversed move-up removes the row instead of leaving a
        // tombstone, and the label would fall back to the cached server row. Re-read the label
        // rows from the server, which drops a deleted entry (MYK9-2691).
        const vanished = [...held].some(id => !verdicts.has(id));
        held = new Set(verdicts.keys());
        if (active && vanished) {
          void queryClient.invalidateQueries({ queryKey: [...ARMBAND_LABEL_ENTRIES_KEY, showId] });
        }
        const key = replicaLabelVerdictsKey(verdicts);
        if (active && key !== lastKey) {
          lastKey = key;
          setState({ showId, verdicts, ready: true });
        }
      } catch {
        // An unreadable replica withholds nothing it does not know (the server statuses and
        // holds still apply), and never erases verdicts it already read.
        if (active) {
          setState(prev =>
            prev.showId === showId && prev.ready
              ? prev
              : { showId, verdicts: NO_VERDICTS, ready: true }
          );
        }
      } finally {
        reading = false;
        if (active && readAgain) {
          readAgain = false;
          void read();
        }
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void read();
    };

    void read();
    const unsubscribe = replicatedEntriesTable.subscribe(() => void read(), {
      emitCurrent: false,
    });
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      active = false;
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [showId, queryClient]);

  // A snapshot of another show is not this show's.
  if (state.showId !== showId) return { verdicts: NO_VERDICTS, ready: false };
  return { verdicts: state.verdicts, ready: state.ready };
}
