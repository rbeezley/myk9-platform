/**
 * MYK9-3796: an offline "Mark class complete" the server will carry out by itself is not sent.
 *
 * The server completes a class once every expected entry has a result. While this device's
 * score writes are still queued it will do that on its own, and a completion queued beside them
 * only collides with the statuses it passes through on the way. So the class reads complete
 * here, and the server's row replaces it when it syncs: a dog added elsewhere, or a status a
 * person set, is what the judge then sees.
 *
 * Anything else is sent as before: no score waiting to trigger the server, a dog without a
 * result, a status a person set, or an unsent change to the class itself.
 */
import type { MutationManager } from '@myk9/replication';
import { isAccountedFor, isExpectedEntry } from '@/features/_shared/entryAccounting';
import type { ReplicatedClassesTable } from './ReplicatedClassesTable';

export async function completeClassByScores(
  table: ReplicatedClassesTable,
  queue: Pick<MutationManager, 'getPendingMutationsForTable'>,
  classId: string
): Promise<boolean> {
  const row = await table.getReplicatedRow(classId);
  if (!row || row.isDirty || row.data.statusSource === 'manual') return false;

  const { replicatedEntriesTable } = await import('./ReplicatedEntriesTable');
  const entries = await replicatedEntriesTable.getEntriesByClass(classId);
  const expected = entries.filter(isExpectedEntry);
  if (expected.length === 0 || !expected.every(isAccountedFor)) return false;

  const inClass = new Set(entries.map(entry => entry.id));
  const pending = await queue.getPendingMutationsForTable('entries');
  const scoreWaiting = pending.some(
    write => inClass.has(write.rowId) && write.rpc?.fields?.is_scored === true
  );
  if (!scoreWaiting) return false;

  await table.set(
    classId,
    { ...row.data, classStatus: 'completed', ringPhase: null, ringPhaseTime: null },
    false,
    undefined,
    row.serverVersion
  );
  return true;
}
