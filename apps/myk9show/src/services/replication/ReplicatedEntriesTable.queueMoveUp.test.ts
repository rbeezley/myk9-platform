/**
 * MYK9-3139: a class change made with no connection is two queued writes that make the same
 * `move_up_entry` call later, so the server still applies its rules on arrival. A refusal
 * dead-letters both writes; Discard puts the dog back in its old class and removes the new row.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { databaseManager, MutationManager } from '@myk9/replication';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplicatedEntriesTable, type ReplicatedEntry } from './ReplicatedEntriesTable';
import type { ReplicatedClass } from './replicatedClassRow';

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

const TARGET = {
  id: 'class-2',
  trialId: 'trial-1',
  name: 'Advanced A',
  element: 'Container',
  level: 'Advanced',
  areaCount: 2,
  timeLimitSeconds: 180,
} as ReplicatedClass;

const MOVE = {
  sourceEntryId: SOURCE,
  targetClass: TARGET,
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

  it('saves the move on the device: the source reads moved and the dog shows in the new class', async () => {
    await table.queueMoveUpEntry(MOVE);

    expect((await table.get(SOURCE))?.entryStatus).toBe('moved');
    expect(await table.get(NEW_ID)).toMatchObject({
      classId: 'class-2',
      trialId: 'trial-1',
      movedFromEntryId: SOURCE,
      armband: '200',
      handler: 'Jane Handler',
      jumpHeight: '12',
      checkInStatus: 'checked-in',
      entryStatus: 'confirmed',
      specialRequests: 'Moved up from class class-1: Qualified today',
      _localOnly: true,
    });
    expect(rpc).not.toHaveBeenCalled();
    // The destination's write and the source's write, both pending.
    expect(await manager.getPendingCount()).toBe(2);
  });

  it('takes the class-derived fields from the target class, and drops what the server does not copy', async () => {
    await table.set(
      SOURCE,
      {
        ...seed,
        element: 'Buried',
        level: 'Novice',
        areas: 1,
        timeLimit: '120',
        comped: true,
        compedReason: 'judge',
        moveUpRequested: true,
      } as ReplicatedEntry,
      false,
      undefined,
      1
    );
    await table.queueMoveUpEntry(MOVE);

    const destination = await table.get(NEW_ID);
    expect(destination).toMatchObject({
      element: 'Container',
      level: 'Advanced',
      areas: 2,
      timeLimit: '180',
    });
    expect(destination?.comped).toBeUndefined();
    expect(destination?.compedReason).toBeUndefined();
    expect(destination?.moveUpRequested).toBeUndefined();
  });

  it('the destination carries no money: the payment stays on the source entry', async () => {
    await table.queueMoveUpEntry(MOVE);

    const destination = await table.get(NEW_ID);
    expect(destination).toMatchObject({
      paymentStatus: 'pending',
      entryFee: 0,
      totalFees: 0,
      cardPaid: false,
    });
    expect(destination?.paymentMethod).toBeUndefined();
    expect(destination?.paymentReference).toBeNull();
    expect(await table.get(SOURCE)).toMatchObject({ paymentStatus: 'paid', entryFee: 35 });
  });

  it('a request status does not travel: the destination is confirmed, as the server writes it', async () => {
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

  it('a check-in travels within a trial only, as the server does', async () => {
    await table.queueMoveUpEntry({ ...MOVE, targetClass: { ...TARGET, trialId: 'trial-2' } });

    expect((await table.get(NEW_ID))?.checkInStatus).toBe('no-status');
    expect((await table.get(NEW_ID))?.trialId).toBe('trial-2');
  });

  it('sends the same move_up_entry call for both writes, in the online path’s arguments', async () => {
    await table.queueMoveUpEntry(MOVE);
    await manager.uploadPendingMutations();

    await vi.waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    expect(rpc.mock.calls).toEqual([
      ['move_up_entry', ARGS],
      ['move_up_entry', ARGS],
    ]);
    await vi.waitFor(async () => expect(await manager.getPendingCount()).toBe(0));
    expect(await manager.getFailedMutations()).toEqual([]);
    // Sent: the new row is no longer local-only.
    expect((await table.get(NEW_ID))?._localOnly).toBeUndefined();
  });

  it('a refusal parks both writes at once, and Discard puts the dog back in its old class', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: '22023', message: 'This dog is already entered in that class.' },
    });
    await table.queueMoveUpEntry(MOVE);
    await manager.uploadPendingMutations();
    await vi.waitFor(async () => expect(await manager.getFailedMutations()).toHaveLength(2));
    // Parked on the first try: a retry cannot cure it.
    expect(rpc).toHaveBeenCalledTimes(2);
    const failed = await manager.getFailedMutations();
    expect(failed[0]?.error).toContain('already entered in that class');

    for (const mutation of failed) await manager.discardFailedMutation(mutation.id);

    await vi.waitFor(async () => expect((await table.get(SOURCE))?.entryStatus).toBe('confirmed'));
    expect((await table.getReplicatedRow(SOURCE))?.isDirty).toBe(false);
    expect(await table.get(NEW_ID)).toBeFalsy();
  });

  it('work queued on the new row meanwhile is dropped with it when the move is discarded', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: '22023', message: 'This dog is already entered in that class.' },
    });
    await table.queueMoveUpEntry(MOVE);
    await table.updateCheckInStatus(NEW_ID, 'at-gate');
    await manager.uploadPendingMutations();
    await vi.waitFor(async () =>
      expect((await manager.getFailedMutations()).length).toBeGreaterThanOrEqual(2)
    );
    for (const mutation of await manager.getFailedMutations()) {
      await manager.discardFailedMutation(mutation.id);
    }

    expect(await table.settleDiscardedMoveUp(NEW_ID)).toBe(true);
    expect(await table.get(NEW_ID)).toBeFalsy();
    expect(await manager.getPendingMutationsForRow('entries', NEW_ID)).toEqual([]);
  });

  it('discarding the source alone removes the destination that later work was saved on', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: '22023', message: 'This dog is already entered in that class.' },
    });
    await table.queueMoveUpEntry(MOVE);
    await table.updateCheckInStatus(NEW_ID, 'at-gate');

    // The source's discard event is the only trigger: the destination row is kept by the
    // orphan cleanup because the check-in still names it.
    expect(await table.settleDiscardedMoveUp(SOURCE)).toBe(true);
    expect(await table.get(NEW_ID)).toBeFalsy();
    expect(await manager.getPendingMutationsForRow('entries', NEW_ID)).toEqual([]);
  });

  it('leaves the new row alone while its own write is still queued', async () => {
    await table.queueMoveUpEntry(MOVE);

    expect(await table.settleDiscardedMoveUp(NEW_ID)).toBe(false);
    expect(await table.get(NEW_ID)).toBeDefined();
  });

  it('once sent, asks for the server rows of the source and the destination', async () => {
    const refresh = vi.spyOn(table, 'refreshServerChangedEntries').mockResolvedValue();
    await table.queueMoveUpEntry(MOVE);

    await table.settleUploadedMoveUp(NEW_ID);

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
