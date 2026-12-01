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
 *
 * MYK9-2357: a prompt carries the identity (`detectedAt`) of the conflict it was drawn for. A
 * prompt for an older conflict, or for a row edited while the choice was being made, is refused
 * with ConflictChangedError BEFORE anything is discarded or released, and the conflict stays
 * so the person can choose again.
 */
import type { MutationManager, ReplicatedTable } from '@myk9/replication';

export type ConflictChoiceTable = Pick<
  ReplicatedTable<{ id: string }>,
  'resolveReplicationConflict' | 'getConflictToken'
>;
export type ConflictChoiceQueue = Pick<
  MutationManager,
  'sendRowNow' | 'discardPendingMutationsForRow'
>;

const CONFLICT_CHANGED = 'ConflictChangedError';

function conflictChanged(): Error {
  const err = new Error('The conflict changed while it was being resolved');
  err.name = CONFLICT_CHANGED;
  return err;
}

/** True for the refusal thrown when the row or its conflict changed under a choice. */
export function isConflictChanged(err: unknown): boolean {
  return err instanceof Error && err.name === CONFLICT_CHANGED;
}

export async function keepMyChange(
  table: ConflictChoiceTable,
  queue: ConflictChoiceQueue,
  tableName: string,
  rowId: string,
  promptDetectedAt?: number
): Promise<void> {
  const resolved = await table.resolveReplicationConflict(rowId, 'keep-local', {
    expected: { detectedAt: promptDetectedAt },
  });
  if (!resolved) return;
  await queue.sendRowNow(tableName, rowId);
}

export async function keepOtherChange(
  table: ConflictChoiceTable,
  queue: ConflictChoiceQueue,
  tableName: string,
  rowId: string,
  promptDetectedAt?: number
): Promise<void> {
  const token = await table.getConflictToken(rowId);
  if (!token) return; // already resolved somewhere else
  if (promptDetectedAt !== undefined && promptDetectedAt !== token.detectedAt) {
    throw conflictChanged();
  }
  // Only writes the row had when the token was read: a save landing after it keeps its queued
  // write, and the resolve below is refused because the row version moved.
  await queue.discardPendingMutationsForRow(tableName, rowId, {
    throughRowRevision: token.version,
  });
  await table.resolveReplicationConflict(rowId, 'take-remote', { expected: token });
}
