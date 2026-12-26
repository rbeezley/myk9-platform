/**
 * Which classes Show Desk would post right now (MYK9-3595). Finish recommends "Post results" only
 * for these, from the same two device reads `useClassResultsControl` holds Post on: scores still
 * to be sent, and (for a class not yet checked) a class row still to be settled.
 */
import { useEffect, useState } from 'react';

import { subscribeAnyLocalPlacements } from '@/features/placements/localPlacementStore';
import { replicatedClassesTable, replicatedEntriesTable } from '@/services/replication';
import type { ResultsClassRow } from './buildResultsClassRows';
import { readClassRowSyncState } from './useClassRowSyncState';
import { classHasUnsyncedScores } from './useClassUnsyncedScores';

/** An upload ack or a discarded change can empty a queue without a notice, so held ones re-read. */
const HELD_POST_RECHECK_MS = 1_500;
const NONE: ReadonlySet<string> = new Set();

async function isClear(id: string, needsCheck: boolean): Promise<boolean> {
  try {
    if (await classHasUnsyncedScores(id)) return false;
    return !needsCheck || (await readClassRowSyncState(id)) === 'settled';
  } catch {
    return false;
  }
}

/** Not yet read, or unreadable, is not clear. */
export function useClearToPostClassIds(rows: readonly ResultsClassRow[]): ReadonlySet<string> {
  const key = rows
    .filter(row => row.phase === 'needs-checking' || row.phase === 'ready-to-release')
    .map(row => `${row.id}:${row.phase === 'needs-checking' ? 'check' : 'post'}`)
    .join(',');
  const [state, setState] = useState<{ key: string; clear: ReadonlySet<string> } | null>(null);
  const [notices, setNotices] = useState(0);

  useEffect(() => {
    const bump = () => setNotices(count => count + 1);
    const unsubscribes = [
      replicatedEntriesTable.subscribe(bump, { emitCurrent: false }),
      replicatedClassesTable.subscribe(bump, { emitCurrent: false }),
      subscribeAnyLocalPlacements(bump),
    ];
    return () => unsubscribes.forEach(unsubscribe => unsubscribe());
  }, []);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    let recheck: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      const read = await Promise.all(
        key.split(',').map(async part => {
          const [id = '', gate] = part.split(':');
          return { id, clear: await isClear(id, gate === 'check') };
        })
      );
      if (cancelled) return;
      setState({ key, clear: new Set(read.filter(row => row.clear).map(row => row.id)) });
      if (read.some(row => !row.clear)) {
        recheck = setTimeout(() => setNotices(count => count + 1), HELD_POST_RECHECK_MS);
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(recheck);
    };
  }, [key, notices]);

  return state?.key === key ? state.clear : NONE;
}
