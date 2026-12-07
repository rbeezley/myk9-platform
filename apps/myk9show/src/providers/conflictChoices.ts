/**
 * The two answers to the "changed somewhere else at the same time" notice (MYK9-1993).
 *
 * Each answer is one IndexedDB transaction in the replication core (MYK9-2357): it checks that
 * the row still matches the prompt the person answered, rewrites the queued writes and releases
 * the row, or refuses and changes nothing. A refusal means the row changed while the person
 * chose (a ringside edit, or a newer conflict from a sync): the caller shows the current prompt.
 *
 * Keep my change: the conflict held the write out of every upload pass, and nothing else was
 * due to send it before the next poll (3 to 5 minutes while a show channel is live), so the
 * phone and the server disagreed for minutes. It is sent once the choice is saved. If the
 * server refuses it, the queue's own "could not be sent" notice says why and offers Try again
 * and Discard; the conflict notice is not raised again for it.
 */
import type { ConflictPromptToken, MutationManager, ReplicatedTable } from '@myk9/replication';
import { logger } from '@/services/LoggingService';

export type ConflictChoiceTable = Pick<
  ReplicatedTable<{ id: string }>,
  'resolveReplicationConflict'
>;
export type ConflictChoiceQueue = Pick<MutationManager, 'sendRowNow'>;

/** @returns false when the row changed since the prompt was shown; nothing was saved. */
export async function keepMyChange(
  table: ConflictChoiceTable,
  queue: ConflictChoiceQueue,
  tableName: string,
  rowId: string,
  shown: ConflictPromptToken
): Promise<boolean> {
  if (!(await table.resolveReplicationConflict(rowId, 'keep-local', { expected: shown }))) {
    return false;
  }
  // Saved: the choice is done. Sending is the queue's work, and its failure is the queue's notice.
  void queue
    .sendRowNow(tableName, rowId)
    .catch(err => logger.warn('Sending the kept change failed', 'replication', { err }));
  return true;
}

/** @returns false when the row changed since the prompt was shown; nothing was saved. */
export function keepOtherChange(
  table: ConflictChoiceTable,
  rowId: string,
  shown: ConflictPromptToken
): Promise<boolean> {
  return table.resolveReplicationConflict(rowId, 'take-remote', { expected: shown });
}
