/**
 * The two answers to the "changed somewhere else at the same time" notice (MYK9-1993).
 *
 * Keep my change: the conflict held the write out of every upload pass, and nothing else was
 * due to send it before the next poll (3 to 5 minutes while a show channel is live), so the
 * phone and the server disagreed for minutes. It is sent now. If the server refuses it, the
 * queue's own "could not be sent" notice says why and offers Try again and Discard; Discard
 * puts the row back to the server's copy on the tables that revert on discard.
 *
 * Keep the other change: the queued write is dropped in the SAME write that releases the row
 * from the conflict (MYK9-2357). In any other order an upload pass in between would send the old
 * value and overwrite the change the person just chose, or a refused choice would already have
 * lost the write.
 *
 * Either choice names the prompt the person saw. It is refused (false), touching nothing, when
 * the row now holds a different conflict or a newer local edit than that prompt showed.
 */
import type { ConflictPromptIdentity, MutationManager, ReplicatedTable } from '@myk9/replication';

export type ConflictPrompt = ConflictPromptIdentity;

export type ConflictChoiceTable = Pick<
  ReplicatedTable<{ id: string }>,
  'resolveReplicationConflict'
>;
export type ConflictChoiceQueue = Pick<MutationManager, 'sendRowNow'>;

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
  rowId: string,
  prompt?: ConflictPrompt
): Promise<boolean> {
  return prompt
    ? table.resolveReplicationConflict(rowId, 'take-remote', { expected: prompt })
    : table.resolveReplicationConflict(rowId, 'take-remote');
}
