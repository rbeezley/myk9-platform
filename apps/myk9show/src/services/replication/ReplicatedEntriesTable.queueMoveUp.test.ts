/**
 * MYK9-3139: a class change made with no connection is ONE queued write that makes the same
 * `move_up_entry` call later, so the server still applies its rules on arrival. A refusal
 * dead-letters it; Discard puts the dog back in its old class and the preview goes.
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
  targetTrialId: 'trial-1',
  newEntryId: NEW_ID,
  reason: 'Qualified today',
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

  it('saves the move on the device: the source reads moved and the dog shows in the new class', async () => {
    await table.queueMoveUpEntry(MOVE);

    expect((await table.get(SOURCE))?.entryStatus).toBe('moved');
    const preview = await table.get(NEW_ID);
    expect(preview).toMatchObject({
      classId: 'class-2',
      trialId: 'trial-1',
      movedFromEntryId: SOURCE,
      armband: '200',
      handler: 'Jane Handler',
      jumpHeight: '12',
      checkInStatus: 'checked-in',
      entryStatus: 'confirmed',
      specialRequests: 'Moved up from class class-1: Qualified today',
    });
    expect(rpc).not.toHaveBeenCalled();
    expect(await manager.getPendingCount()).toBe(1);
  });

  it('the preview carries no money: the payment stays on the source entry', async () => {
    await table.queueMoveUpEntry(MOVE);

    const preview = await table.get(NEW_ID);
    expect(preview).toMatchObject({
      paymentStatus: 'pending',
      entryFee: 0,
      totalFees: 0,
      cardPaid: false,
    });
    expect(preview?.paymentMethod).toBeUndefined();
    expect(preview?.paymentReference).toBeNull();
    // The source keeps what was paid.
    expect(await table.get(SOURCE)).toMatchObject({ paymentStatus: 'paid', entryFee: 35 });
  });

  it('a request status does not travel: the preview is confirmed, as the server writes it', async () => {
    await table.set(
      SOURCE,
      { ...seed, entryStatus: 'move-up-requested', checkInStatus: 'no-status' } as ReplicatedEntry,
      false,
      undefined,
      1
    );
    await table.queueMoveUpEntry(MOVE);

    expect(await table.get(NEW_ID)).toMatchObject({
      entryStatus: 'confirmed',
      checkInStatus: 'no-status',
    });
  });

  it('sends ONE move_up_entry call with the same arguments the online path uses', async () => {
    await table.queueMoveUpEntry(MOVE);
    await manager.uploadPendingMutations();

    await vi.waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    expect(rpc).toHaveBeenCalledWith('move_up_entry', {
      p_entry_id: SOURCE,
      p_target_class_id: 'class-2',
      p_new_entry_id: NEW_ID,
      p_reason: 'Qualified today',
    });
    await vi.waitFor(async () => expect(await manager.getPendingCount()).toBe(0));
    expect(await manager.getFailedMutations()).toEqual([]);
  });

  it('a refusal parks at once, and Discard puts the dog back in its old class', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: '22023', message: 'This dog is already entered in that class.' },
    });
    await table.queueMoveUpEntry(MOVE);
    await manager.uploadPendingMutations();
    await vi.waitFor(async () => expect(await manager.getFailedMutations()).toHaveLength(1));
    // Parked on the first try: a retry cannot cure it.
    expect(rpc).toHaveBeenCalledTimes(1);
    const [failed] = await manager.getFailedMutations();
    expect(failed?.error).toContain('already entered in that class');

    await manager.discardFailedMutation(failed!.id);
    await vi.waitFor(async () => expect((await table.get(SOURCE))?.entryStatus).toBe('confirmed'));
    expect((await table.getReplicatedRow(SOURCE))?.isDirty).toBe(false);

    expect(await table.removeUnsentMoveUpDestinations(SOURCE)).toBe(1);
    expect(await table.get(NEW_ID)).toBeFalsy();
  });

  it('keeps the preview while the source is still moved, and never removes a row the server sent', async () => {
    await table.queueMoveUpEntry(MOVE);
    expect(await table.removeUnsentMoveUpDestinations(SOURCE)).toBe(0);
    expect(await table.get(NEW_ID)).toBeDefined();

    // Same row, now sent: it carries the server's version.
    await table.set(NEW_ID, (await table.get(NEW_ID))!, false, undefined, 3);
    await table.set(
      SOURCE,
      { ...seed, entryStatus: 'confirmed' } as ReplicatedEntry,
      false,
      undefined,
      2
    );
    expect(await table.removeUnsentMoveUpDestinations(SOURCE)).toBe(0);
    expect(await table.get(NEW_ID)).toBeDefined();
  });

  it('once sent, asks for the server rows of the source and the preview', async () => {
    const refresh = vi.spyOn(table, 'refreshServerChangedEntries').mockResolvedValue();
    await table.queueMoveUpEntry(MOVE);

    await table.settleUploadedMoveUp(SOURCE);

    expect(refresh).toHaveBeenCalledWith(
      [SOURCE, NEW_ID],
      expect.objectContaining({ insert: 'always' })
    );
  });

  it('refuses an entry this device does not hold, saving nothing', async () => {
    await expect(table.queueMoveUpEntry({ ...MOVE, sourceEntryId: 'missing' })).rejects.toThrow(
      'not saved on this device'
    );
    expect(await manager.getPendingCount()).toBe(0);
  });
});
