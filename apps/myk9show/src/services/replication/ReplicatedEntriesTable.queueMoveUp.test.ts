/**
 * MYK9-3139: a class change made with no connection is one saved write on the source entry that
 * makes the `move_up_entry` call later, so the server still applies its rules on arrival. A
 * refusal parks the write; Discard puts the dog back in its old class.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { databaseManager, MutationManager } from '@myk9/replication';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplicatedEntriesTable, type ReplicatedEntry } from './ReplicatedEntriesTable';

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const SOURCE = 'entry-1';
const NEW_ID = 'entry-2';
const AUTH = 'secretary-user';

const seed = {
  id: SOURCE,
  showId: 'show-1',
  classId: 'class-1',
  trialId: 'trial-1',
  dogId: 'dog-1',
  armband: '200',
  handler: 'Jane Handler',
  jumpHeight: '12',
  entryStatus: 'confirmed',
  checkInStatus: 'checked-in',
  check_in_status: 'checked-in',
  paymentStatus: 'paid',
  paymentMethod: 'check',
  paymentReference: 'ck 1042',
  entryFee: 35,
  totalFees: 35,
  cardPaid: true,
  isDayOfShow: false,
  entrySource: 'ukc_online',
  specialRequests: 'reactive dog',
} as ReplicatedEntry;

const MOVE = {
  sourceEntryId: SOURCE,
  targetClassId: 'class-2',
  newEntryId: NEW_ID,
  reason: 'Qualified today',
};

const ARGS = {
  p_entry_id: SOURCE,
  p_target_class_id: 'class-2',
  p_new_entry_id: NEW_ID,
  p_reason: 'Qualified today',
};

describe('queueMoveUpEntry (MYK9-3139)', () => {
  let table: ReplicatedEntriesTable;
  let manager: MutationManager;
  let rpc: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    await databaseManager.reset();
    rpc = vi.fn(async () => ({ data: NEW_ID, error: null }));
    const client = { rpc } as unknown as SupabaseClient;
    manager = new MutationManager(client, {
      retryBackoffBase: 60_000,
      getCurrentUserId: async () => AUTH,
      getCurrentUploadContext: async () => ({ authUserId: AUTH, supabaseClient: client }),
    });
    table = new ReplicatedEntriesTable();
    table.setMutationManager(manager);
    await table.clearCache();
    await table.batchSet([seed], new Map([[SOURCE, 1]]));
  });

  afterEach(async () => {
    manager.destroy();
    await databaseManager.reset();
  });

  it('saves the move on the device: the source reads moved and nothing is made in the new class', async () => {
    await table.queueMoveUpEntry(MOVE);

    expect((await table.get(SOURCE))?.entryStatus).toBe('moved');
    expect(await table.get(NEW_ID)).toBeFalsy();
    expect(rpc).not.toHaveBeenCalled();
    expect(await manager.getPendingCount()).toBe(1);
  });

  it('sends the move_up_entry call with the online path’s arguments, once, when the connection returns', async () => {
    await table.queueMoveUpEntry(MOVE);
    await manager.uploadPendingMutations();

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('move_up_entry', ARGS);
    expect(await manager.getPendingCount()).toBe(0);
  });

  it('waits for what was already saved on the entry, such as a check-in', async () => {
    await table.updateCheckInStatus(SOURCE, 'at-gate');
    const [checkIn] = await manager.getPendingMutationsForRow('entries', SOURCE);

    await table.queueMoveUpEntry(MOVE);

    const pending = await manager.getPendingMutationsForRow('entries', SOURCE);
    const move = pending.find(mutation => mutation.rpc?.name === 'move_up_entry');
    expect(move?.dependsOn).toEqual([checkIn!.id]);
  });

  it('a refusal parks the write at once, and Discard puts the dog back in its old class', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: '22023', message: 'This dog is already entered in that class.' },
    });
    await table.queueMoveUpEntry(MOVE);
    await manager.uploadPendingMutations();

    // Parked on the first try: a retry cannot cure it.
    expect(rpc).toHaveBeenCalledTimes(1);
    const failed = await manager.getFailedMutations();
    expect(failed[0]?.error).toContain('already entered in that class');

    for (const mutation of failed) await manager.discardFailedMutation(mutation.id);

    await vi.waitFor(async () => expect((await table.get(SOURCE))?.entryStatus).toBe('confirmed'));
    expect((await table.getReplicatedRow(SOURCE))?.isDirty).toBe(false);
  });

  it('once sent, asks for the server row of the source', async () => {
    const refresh = vi.spyOn(table, 'refreshServerChangedEntries').mockResolvedValue();
    await table.queueMoveUpEntry(MOVE);

    await table.settleUploadedMoveUp(SOURCE);

    expect(refresh).toHaveBeenCalledWith([SOURCE], expect.objectContaining({ insert: 'always' }));
  });

  it('counts the saved moves into a class, for the capacity guard', async () => {
    await table.queueMoveUpEntry(MOVE);

    expect(await table.countPendingMovesInto('class-2')).toBe(1);
    expect(await table.countPendingMovesInto('class-3')).toBe(0);
  });

  it('refuses an entry this device does not hold, saving nothing', async () => {
    await expect(table.queueMoveUpEntry({ ...MOVE, sourceEntryId: 'missing' })).rejects.toThrow(
      'not saved on this device'
    );
    expect(await manager.getPendingCount()).toBe(0);
  });
});

describe('queueHandlerChange (MYK9-3139)', () => {
  let table: ReplicatedEntriesTable;
  let manager: MutationManager;
  let rpc: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    await databaseManager.reset();
    rpc = vi.fn(async () => ({ data: null, error: null }));
    const client = { rpc } as unknown as SupabaseClient;
    manager = new MutationManager(client, {
      retryBackoffBase: 60_000,
      getCurrentUserId: async () => AUTH,
      getCurrentUploadContext: async () => ({ authUserId: AUTH, supabaseClient: client }),
    });
    table = new ReplicatedEntriesTable();
    table.setMutationManager(manager);
    await table.clearCache();
    await table.batchSet(
      [
        {
          ...seed,
          handlerId: 'person-1',
          handlerName: 'Jane Handler',
          handler_name: 'Jane Handler',
        },
      ],
      new Map([[SOURCE, 1]])
    );
  });

  afterEach(async () => {
    manager.destroy();
    await databaseManager.reset();
  });

  const HANDLER_ARGS = {
    p_entry_id: SOURCE,
    p_handler: 'Sam Handler',
    p_handler_id: null,
    p_clear_handler_id: false,
    p_expected_handler: 'Jane Handler',
    p_expected_handler_id: 'person-1',
  };

  it('shows the new handler on the device, keeps the person link, and sends nothing yet', async () => {
    await table.queueHandlerChange({ entryId: SOURCE, handler: 'Sam Handler' });

    const saved = await table.get(SOURCE);
    expect(saved?.handler).toBe('Sam Handler');
    expect(saved?.handlerName).toBe('Sam Handler');
    expect(saved?.handler_name).toBe('Sam Handler');
    expect(saved?.handlerId).toBe('person-1');
    expect(rpc).not.toHaveBeenCalled();
    expect(await manager.getPendingCount()).toBe(1);
  });

  it('drops the person link on the device when the change clears it', async () => {
    await table.queueHandlerChange({
      entryId: SOURCE,
      handler: 'Sam Handler',
      clearHandlerId: true,
    });
    expect((await table.get(SOURCE))?.handlerId).toBeUndefined();
  });

  it('sends the server call with the online path’s arguments, once, when the connection returns', async () => {
    await table.queueHandlerChange({ entryId: SOURCE, handler: 'Sam Handler' });
    await manager.uploadPendingMutations();

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('update_entry_handler_for_entry_management', HANDLER_ARGS);
    expect(await manager.getPendingCount()).toBe(0);
  });

  it('a second saved change expects the first one, not the original name', async () => {
    await table.queueHandlerChange({ entryId: SOURCE, handler: 'Sam Handler' });
    await table.queueHandlerChange({ entryId: SOURCE, handler: 'Alex Handler' });
    await manager.uploadPendingMutations();

    expect(rpc).toHaveBeenNthCalledWith(
      1,
      'update_entry_handler_for_entry_management',
      HANDLER_ARGS
    );
    expect(rpc).toHaveBeenNthCalledWith(2, 'update_entry_handler_for_entry_management', {
      ...HANDLER_ARGS,
      p_handler: 'Alex Handler',
      p_expected_handler: 'Sam Handler',
    });
  });

  it('a change after a clear expects no linked person', async () => {
    await table.queueHandlerChange({
      entryId: SOURCE,
      handler: 'Sam Handler',
      clearHandlerId: true,
    });
    await table.queueHandlerChange({ entryId: SOURCE, handler: 'Alex Handler' });
    await manager.uploadPendingMutations();

    expect(rpc).toHaveBeenNthCalledWith(2, 'update_entry_handler_for_entry_management', {
      ...HANDLER_ARGS,
      p_handler: 'Alex Handler',
      p_expected_handler: 'Sam Handler',
      p_expected_handler_id: null,
    });
  });

  it('waits for what was already saved on the entry', async () => {
    await table.updateCheckInStatus(SOURCE, 'at-gate');
    const [checkIn] = await manager.getPendingMutationsForRow('entries', SOURCE);

    await table.queueHandlerChange({ entryId: SOURCE, handler: 'Sam Handler' });

    const pending = await manager.getPendingMutationsForRow('entries', SOURCE);
    const change = pending.find(
      mutation => mutation.rpc?.name === 'update_entry_handler_for_entry_management'
    );
    expect(change?.dependsOn).toEqual([checkIn!.id]);
  });

  it('a refusal parks the write at once, and Discard puts the old handler back', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '22023', message: 'handler not found' } });
    await table.queueHandlerChange({ entryId: SOURCE, handler: 'Sam Handler' });
    await manager.uploadPendingMutations();

    expect(rpc).toHaveBeenCalledTimes(1);
    const failed = await manager.getFailedMutations();
    for (const mutation of failed) await manager.discardFailedMutation(mutation.id);

    await vi.waitFor(async () => {
      const restored = await table.get(SOURCE);
      expect(restored?.handler).toBe('Jane Handler');
      expect(restored?.handlerName).toBe('Jane Handler');
    });
  });

  it('takes the entry\u2019s new version from the server, so later saved work is not rejected as out of date', async () => {
    rpc.mockResolvedValue({ data: 2, error: null });
    await table.queueHandlerChange({ entryId: SOURCE, handler: 'Sam Handler' });
    await table.updateCheckInStatus(SOURCE, 'at-gate');
    await manager.uploadPendingMutations();

    expect((await table.getReplicatedRow(SOURCE))?.serverVersion).toBe(2);
  });

  it('refuses an entry that is not on this device', async () => {
    await expect(
      table.queueHandlerChange({ entryId: 'missing', handler: 'Sam Handler' })
    ).rejects.toThrow(/not saved on this device/);
  });
});
