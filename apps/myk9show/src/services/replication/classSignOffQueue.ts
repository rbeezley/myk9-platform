/**
 * MYK9-3728: where a judge's sign-off write (record or Undo) sits in the queue.
 *
 * Both reach the server in the order they were pressed, after every earlier unsent write to the
 * class: a record can be held behind the class's scores, and an Undo sent first would be undone by
 * it. A refused sign-off write is replaced by the new press, so Retry cannot replay an old intent.
 */
import type { MutationManager, PendingMutation } from '@myk9/replication';

export const MARK_SIGNED_OFF_RPC = 'mark_classes_judge_signed_off';
export const CLEAR_SIGN_OFF_RPC = 'clear_class_judge_sign_off';

type QueueReader = Pick<
  MutationManager,
  'getPendingMutationsForRow' | 'getFailedMutations' | 'discardFailedMutation'
>;

const isSignOffWrite = (mutation: PendingMutation, classId: string): boolean =>
  mutation.tableName === 'classes' &&
  String(mutation.rowId) === classId &&
  (mutation.rpc?.name === MARK_SIGNED_OFF_RPC || mutation.rpc?.name === CLEAR_SIGN_OFF_RPC);

/**
 * Discard the class's refused sign-off writes, and name the unsent class writes a new one must
 * upload after. Call before reading the row: discarding reverts it.
 */
export async function queueSlotForSignOff(queue: QueueReader, classId: string): Promise<string[]> {
  const failed = await queue.getFailedMutations();
  for (const mutation of failed) {
    if (isSignOffWrite(mutation, classId)) await queue.discardFailedMutation(mutation.id);
  }
  const pending = await queue.getPendingMutationsForRow('classes', classId);
  return pending.map(mutation => mutation.id);
}
