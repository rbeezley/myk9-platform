import { useEffect, useState } from 'react';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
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
  /** The first replica snapshot for this show has been read (or the read failed). */
  ready: boolean;
}

/**
 * MYK9-2691: this device's entry statuses for the show, kept current while the labels are open.
 * A pull, withdrawal or put-back made on this device (online or queued offline) or synced from
 * another one reaches the labels as soon as it reaches the replica.
 */
export function useArmbandReplicaVerdicts(showId: string | undefined): ArmbandReplicaVerdicts {
  const [state, setState] = useState<VerdictState>({
    showId,
    verdicts: NO_VERDICTS,
    ready: false,
  });

  useEffect(() => {
    if (!showId) return;
    let lastKey: string | undefined;
    return replicatedEntriesTable.subscribe(
      rows => {
        const verdicts = replicaLabelVerdicts(rows, showId);
        const key = replicaLabelVerdictsKey(verdicts);
        if (key === lastKey) return;
        lastKey = key;
        setState({ showId, verdicts, ready: true });
      },
      {
        // An unreadable replica withholds nothing it does not know (the server statuses and
        // holds still apply), and never erases verdicts it already read.
        onError: () =>
          setState(prev =>
            prev.showId === showId && prev.ready
              ? prev
              : { showId, verdicts: NO_VERDICTS, ready: true }
          ),
      }
    );
  }, [showId]);

  // A snapshot of another show is not this show's.
  if (state.showId !== showId) return { verdicts: NO_VERDICTS, ready: false };
  return { verdicts: state.verdicts, ready: state.ready };
}
