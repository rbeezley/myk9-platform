/**
 * MYK9-3163: coin flips saved on this device that the server has not taken yet. They wait in the
 * same upload queue as scores (`@myk9/replication`), so each belongs to the account that saved it,
 * survives a closed tab, and is gone once the server answers.
 *
 * A correction is queued behind the flip it corrects rather than replacing it, and every flip says
 * what recorded order the secretary saw (`p_expected_ids`), so the server refuses one that another
 * flip has overtaken instead of writing over it.
 */
import { mutationManager } from '@/services/replication/sharedMutationManager';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { CLASS_TIE_RPC } from '@/services/replication/classTieRpc';
import { readUnsentWriteIds } from '@/services/replication/unsentWriteIds';
import { generateUUID } from '@/utils/idUtils';

/** Not a replicated table: the queue only needs a name that no other write shares. */
const QUEUE_TABLE = 'class_tie_orders';

/** One tie group's flip: the order to record, and the recorded order it replaces (none: `[]`). */
export interface CoinFlip {
  order: readonly string[];
  expected: readonly string[];
}

export interface QueuedCoinFlip {
  classId: string;
  /** Entry ids, the dog that won the flip first. */
  order: string[];
}

export function coinFlipRpcArgs(classId: string, flip: CoinFlip) {
  return {
    p_class_id: classId,
    p_entry_ids: [...flip.order],
    p_expected_ids: [...flip.expected],
  };
}

/** This account's unsent flips, oldest first. Empty when the queue cannot be read. */
export async function readQueuedCoinFlips(): Promise<QueuedCoinFlip[]> {
  try {
    const pending = await mutationManager.getPendingMutationsForTable(QUEUE_TABLE);
    return pending.map(mutation => ({
      classId: String(mutation.data.p_class_id),
      order: (mutation.data.p_entry_ids as string[] | undefined) ?? [],
    }));
  } catch {
    return [];
  }
}

/** Every write of the class's entries, and every flip of the class, still on this device. */
export async function readUnsentWritesBeforeFlip(classId: string): Promise<string[]> {
  const entries = await replicatedEntriesTable.getEntriesByClass(classId);
  const entryIds = new Set(entries.map(entry => entry.id));
  return readUnsentWriteIds(
    mutation =>
      (mutation.tableName === 'entries' && entryIds.has(mutation.rowId)) ||
      (mutation.tableName === QUEUE_TABLE && mutation.data.p_class_id === classId)
  );
}

/**
 * Queues each flip behind the class's unsent writes and behind the flip before it, so the server
 * has the scores the flip was made on when it judges it.
 */
export async function queueCoinFlips(input: {
  showId: string;
  classId: string;
  flips: readonly CoinFlip[];
  dependsOn: readonly string[];
}): Promise<void> {
  let dependsOn = [...input.dependsOn];
  for (const flip of input.flips) {
    const id = await mutationManager.queueMutation(
      QUEUE_TABLE,
      'INSERT',
      generateUUID(),
      coinFlipRpcArgs(input.classId, flip),
      dependsOn.length > 0 ? dependsOn : undefined,
      undefined,
      // No rpc.args: the upload sends `data`.
      { name: CLASS_TIE_RPC },
      true,
      undefined,
      input.showId
    );
    dependsOn = [...dependsOn, id];
  }
}
