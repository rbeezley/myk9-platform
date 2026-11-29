/**
 * The two answers to the "changed somewhere else at the same time" notice (MYK9-1993).
 *
 * Keep my change: the conflict held the write out of every upload pass, and nothing else was
 * due to send it before the next poll (3 to 5 minutes while a show channel is live), so the
 * phone and the server disagreed for minutes. It is sent now. If the server refuses it, the
 * queue's own "could not be sent" notice says why and offers Try again and Discard; Discard
 * puts the row back to the server's copy on the tables that revert on discard.
 *
 * Keep the other change: the queued write is dropped BEFORE the row is released from the
 * conflict. In the other order an upload pass in between would send the old value and
 * overwrite the change the person just chose.
 */
import type {
  MutationManager,
  ReplicatedTable,
  ReplicationConflictSnapshot,
} from '@myk9/replication';

/**
 * MYK9-2357: the conflict a prompt was built from. A choice made on an older prompt, after the
 * row holds a different conflict, is refused (false) before anything is discarded or released.
 */
export type ConflictPrompt = Pick<
  ReplicationConflictSnapshot,
  'detectedAt' | 'remoteServerVersion' | 'localVersion'
>;

export type ConflictChoiceTable = Pick<
  ReplicatedTable<{ id: string }>,
  'resolveReplicationConflict' | 'holdsConflict'
>;
export type ConflictChoiceQueue = Pick<
  MutationManager,
  'sendRowNow' | 'discardPendingMutationsForRow'
>;

export async function keepMyChange(
  table: ConflictChoiceTable,
  queue: ConflictChoiceQueue,
  tableName: string,
  rowId: string,
  prompt?: ConflictPrompt
): Promise<boolean> {
  const resolved = prompt
    ? await table.resolveReplicationConflict(rowId, 'keep-local', { expected: prompt })
    : await table.resolveReplicationConflict(rowId, 'keep-local');
  if (!resolved) return false;
  await queue.sendRowNow(tableName, rowId);
  return true;
}

export async function keepOtherChange(
  table: ConflictChoiceTable,
  queue: ConflictChoiceQueue,
  tableName: string,
  rowId: string,
  prompt?: ConflictPrompt
): Promise<boolean> {
  // A stale prompt is refused BEFORE any queued write is discarded.
  if (prompt && !(await table.holdsConflict(rowId, prompt))) return false;
  await queue.discardPendingMutationsForRow(tableName, rowId);
  return prompt
    ? table.resolveReplicationConflict(rowId, 'take-remote', { expected: prompt })
    : table.resolveReplicationConflict(rowId, 'take-remote');
}
