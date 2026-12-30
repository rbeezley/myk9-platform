/**
 * MYK9-3796: an offline "Mark class complete" is judged by its own upload.
 *
 * The server derives a class's status from its entries, so while a device's scores are landing
 * a pull reads `in_progress` against the queued completion. So the completion is queued behind
 * those entry writes, and no pull asks about it until the server has refused it: an identical
 * outcome replays as success, and a refusal (a dog added, the class reopened) is re-read and
 * asked about then.
 */
import type { MutationManager } from '@myk9/replication';
import { RINGSIDE_CLASS_RPC_FUNCTION } from './ringsideClassRpc';

type QueueReader = Pick<
  MutationManager,
  'getPendingMutationsForRow' | 'getPendingMutationsForTable'
>;

/** The unsent entry writes of this class, which its completion must upload after. */
export async function entryWritesToFollow(queue: QueueReader, classId: string): Promise<string[]> {
  const pending = await queue.getPendingMutationsForTable('entries');
  if (pending.length === 0) return [];
  const { replicatedEntriesTable } = await import('./ReplicatedEntriesTable');
  const entries = await replicatedEntriesTable.getEntriesByClass(classId);
  const inClass = new Set(entries.map(entry => entry.id));
  return pending.filter(write => inClass.has(write.rowId)).map(write => write.id);
}

/** True for a completion still waiting for the server's first answer. */
export async function isJudgedAtUpload(
  queue: QueueReader,
  classId: string,
  fields: string[]
): Promise<boolean> {
  if (fields.length !== 1 || fields[0] !== 'classStatus') return false;
  const queued = await queue.getPendingMutationsForRow('classes', classId);
  const completions = queued.filter(
    write =>
      write.rpc?.name === RINGSIDE_CLASS_RPC_FUNCTION && write.rpc.fields?.status === 'completed'
  );
  return completions.length > 0 && completions.every(write => !write.occRetries);
}
