/**
 * Which classes Show Desk would post right now (MYK9-3595). Finish recommends "Post results" only
 * for these, from the same two device reads `useClassResultsControl` holds Post on: scores still
 * to be sent, and (for a class not yet checked) a class row still to be settled.
 */
import { useEffect, useState } from 'react';

import { subscribeAnyLocalPlacements } from '@/features/placements/localPlacementStore';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { replicatedClassesTable, replicatedEntriesTable } from '@/services/replication';
import type { ResultsClassRow } from './buildResultsClassRows';
import { readClassRowSyncState } from './useClassRowSyncState';
import { classHasUnsyncedScores } from './useClassUnsyncedScores';

/** A burst of change notices (one per entry written) is one re-read. */
export const HELD_POST_NOTICE_MS = 500;
/** An upload ack or a discarded change can empty a queue without a notice, so held ones re-read. */
export const HELD_POST_RECHECK_MS = 5_000;
const NONE: ReadonlySet<string> = new Set();

async function isClear(id: string, needsCheck: boolean): Promise<boolean> {
  try {
    if (await classHasUnsyncedScores(id)) return false;
    return !needsCheck || (await readClassRowSyncState(id)) === 'settled';
  } catch {
    return false;
  }
}

/** Not yet read, or unreadable, is not clear. Offline nothing is read: Finish recommends no step. */
export function useClearToPostClassIds(rows: readonly ResultsClassRow[]): ReadonlySet<string> {
  const online = useIsOnline();
  const key = rows
    .filter(row => row.phase === 'needs-checking' || row.phase === 'ready-to-release')
    .map(row => `${row.id}:${row.phase === 'needs-checking' ? 'check' : 'post'}`)
    .join(',');
  const [state, setState] = useState<{ key: string; clear: ReadonlySet<string> } | null>(null);

  useEffect(() => {
    if (!key || !online) return;
    const candidates = key.split(',').map(part => {
      const [id = '', gate] = part.split(':');
      return { id, needsCheck: gate === 'check' };
    });
    const clear = new Set<string>();
    let cancelled = false;
    let running = false;
    // A notice asks for every class again; the timer only for the ones still held.
    let changed = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    // One scan at a time: a notice that lands during a scan is taken up after it.
    const scan = async () => {
      timer = undefined;
      running = true;
      const due = changed ? candidates : candidates.filter(({ id }) => !clear.has(id));
      changed = false;
      for (const { id, needsCheck } of due) {
        const ok = await isClear(id, needsCheck);
        if (cancelled) return;
        if (ok) clear.add(id);
        else clear.delete(id);
      }
      running = false;
      setState({ key, clear: new Set(clear) });
      if (changed) timer = setTimeout(() => void scan(), HELD_POST_NOTICE_MS);
      else if (clear.size < candidates.length) {
        timer = setTimeout(() => void scan(), HELD_POST_RECHECK_MS);
      }
    };
    const onNotice = () => {
      // A scan already due soon takes this notice too; a later held re-read is brought forward.
      const soon = changed;
      changed = true;
      if (running || (soon && timer !== undefined)) return;
      clearTimeout(timer);
      timer = setTimeout(() => void scan(), HELD_POST_NOTICE_MS);
    };
    const unsubscribes = [
      replicatedEntriesTable.subscribe(onNotice, { emitCurrent: false }),
      replicatedClassesTable.subscribe(onNotice, { emitCurrent: false }),
      subscribeAnyLocalPlacements(onNotice),
    ];
    void scan();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribes.forEach(unsubscribe => unsubscribe());
      // An answer lives only as long as the watch that read it: offline nothing is watched, so
      // the next connection starts from "not read".
      setState(null);
    };
  }, [key, online]);

  return state?.key === key ? state.clear : NONE;
}
