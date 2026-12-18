import type { ReplicationSyncActions } from '@/context/ReplicationSyncContext';
import { hasPendingLocalWritesOrUnknown } from '@/services/database/_shared/pendingWrites';

/**
 * What opening the entry form does about replication (MYK9-3207).
 *
 * The form needs this device's own writes on the server before the cart, so it used to start a full
 * pass on every open, whatever state the phone was in. That pass is a download of every table and,
 * at the moment entries open, every entrant does it at once. Sending writes does not need it:
 *
 * - a device that has not finished a clean full pass this session (first sign-in, a failed table,
 *   a new user) still runs one, which is also what loads the trials the class step waits on;
 * - a device with a queued write, or whose queue cannot be read, still runs it, as before;
 * - a warm device with nothing queued has nothing to send and nothing to refresh, so it skips.
 *
 * A pass already in flight needs no help: `triggerSync` joins it. Returns what it did, for tests.
 */
export async function flushWritesOnOpen(
  actions: Pick<ReplicationSyncActions, 'triggerSync' | 'isReplicaWarm'>
): Promise<'skipped' | 'synced'> {
  if (actions.isReplicaWarm?.() === true && !(await hasPendingLocalWritesOrUnknown())) {
    return 'skipped';
  }
  await actions.triggerSync();
  return 'synced';
}
