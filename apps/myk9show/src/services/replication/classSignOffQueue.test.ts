/** MYK9-3728: record and Undo of a judge's sign-off keep their order in the queue. */
import { describe, expect, it, vi } from 'vitest';
import type { MutationManager } from '@myk9/replication';

import { CLEAR_SIGN_OFF_RPC, MARK_SIGNED_OFF_RPC, queueSlotForSignOff } from './classSignOffQueue';

const write = (id: string, rowId: string, rpc?: string) => ({
  id,
  rowId,
  tableName: 'classes',
  ...(rpc ? { rpc: { name: rpc } } : {}),
});

describe('queueSlotForSignOff', () => {
  it('discards this class refused sign-off writes and names its unsent ones', async () => {
    const discardFailedMutation = vi.fn(async () => 'discarded');
    const getPendingMutationsForRow = vi.fn(async () => [
      write('pending-record', 'c1', MARK_SIGNED_OFF_RPC),
    ]);
    const queue = {
      getPendingMutationsForRow,
      discardFailedMutation,
      getFailedMutations: vi.fn(async () => [
        write('failed-record', 'c1', MARK_SIGNED_OFF_RPC),
        write('failed-undo', 'c1', CLEAR_SIGN_OFF_RPC),
        write('failed-other-class', 'c2', MARK_SIGNED_OFF_RPC),
        write('failed-edit', 'c1'),
      ]),
    } as unknown as MutationManager;

    await expect(queueSlotForSignOff(queue, 'c1')).resolves.toEqual(['pending-record']);

    expect(getPendingMutationsForRow).toHaveBeenCalledWith('classes', 'c1');
    expect(discardFailedMutation.mock.calls).toEqual([['failed-record'], ['failed-undo']]);
  });
});
