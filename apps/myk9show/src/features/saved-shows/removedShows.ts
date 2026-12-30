/**
 * Shows this device's owner removed to make room (MYK9-3783). The automatic save for offline use
 * must not bring one straight back; opening the show downloads it again as usual.
 */
import { replicatedShowsTable } from '@/services/replication/ReplicatedShowsTable';
import { hasShowEntriesSynced } from '@/services/replication/entriesShowSyncState';

const REMOVED_KEY = 'myk9:showsRemoved';

function read(): string[] {
  try {
    const parsed: unknown = JSON.parse(globalThis.localStorage?.getItem(REMOVED_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function markShowRemoved(showId: string): void {
  try {
    globalThis.localStorage?.setItem(
      REMOVED_KEY,
      JSON.stringify([...new Set([...read(), showId])])
    );
  } catch {
    // Storage blocked: the show may download again, which loses nothing.
  }
}

/** Removed, still closed, and not opened since. A failed read answers no, so it saves. */
export async function isKeptOffDevice(showId: string): Promise<boolean> {
  if (!read().includes(showId)) return false;
  try {
    const show = await replicatedShowsTable.getShowById(showId);
    return show?.status === 'completed' && !(await hasShowEntriesSynced(showId));
  } catch {
    return false;
  }
}
