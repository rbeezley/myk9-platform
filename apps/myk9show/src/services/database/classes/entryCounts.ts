// Entries per class, counted from the replicated entries saved on this device.

import { joinRowsOrEmpty } from '../_shared/readRows';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

async function countByClass(read: Promise<ReplicatedEntry[]>): Promise<Map<string, number>> {
  // A join: entry counts on classes (see joinRowsOrEmpty).
  const entries = await joinRowsOrEmpty(read, 'entry counts');
  const map = new Map<string, number>();
  for (const e of entries) {
    if (e.classId) {
      map.set(e.classId, (map.get(e.classId) ?? 0) + 1);
    }
  }
  return map;
}

/** Every show on the device: for reads that do not know the show. */
export function loadEntryCountsByClassMap(): Promise<Map<string, number>> {
  return countByClass(replicatedEntriesTable.getAllOrThrow());
}

/** One show's entries, through the show index. */
export function loadShowEntryCountsByClassMap(showId: string): Promise<Map<string, number>> {
  return countByClass(replicatedEntriesTable.getEntriesByShow(showId));
}
