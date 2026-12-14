import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRemoteCountCadenceForTests } from '@myk9/replication';
import { ReplicatedArmbandsTable, type ReplicatedArmband } from '../ReplicatedArmbandsTable';
import { spyOnWriteAndQueue } from '@/test/utils/spyOnWriteAndQueue';
import { ARMBAND_IN_USE_CODE, ArmbandInUseError } from '../armbandInUse';

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: vi.fn(),
  },
}));

vi.mock('@myk9/core', () => ({
  logger: {
    log: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  },
}));

describe('ReplicatedArmbandsTable', () => {
  let table: ReplicatedArmbandsTable;

  beforeEach(async () => {
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
    resetRemoteCountCadenceForTests();
    table = new ReplicatedArmbandsTable();
  });

  afterEach(async () => {
    const { databaseManager } = await import('@myk9/replication');
    vi.unstubAllGlobals();
    const { supabase } = await import('@/services/database/supabaseClient');
    vi.mocked(supabase.from).mockReset();
    await databaseManager.reset();
  });

  it('a replica the server reported empty never reads released armbands (MYK9-3037)', async () => {
    const { supabase } = await import('@/services/database/supabaseClient');
    const eq = vi.fn().mockReturnThis();
    const query = {
      select: vi.fn().mockReturnThis(),
      eq,
      gt: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      range: vi.fn().mockReturnThis(),
      then: (resolve: (value: unknown) => unknown) =>
        Promise.resolve({ count: 0, data: [], error: null }).then(resolve),
    };
    vi.mocked(supabase.from).mockReturnValue(query as never);
    expect((await table.sync('show-1')).success).toBe(true);
    eq.mockClear();
    query.gt.mockClear();
    query.range.mockClear();
    expect((await table.sync('show-1')).success).toBe(true);
    // The second pass counts nothing (cadence) and is a delta, not a forced full sync, yet the
    // watermark is still zero: its one data read stays assigned-only and unbounded in time.
    expect(query.range).toHaveBeenCalledTimes(1);
    expect(eq).toHaveBeenCalledTimes(1);
    expect(eq).toHaveBeenCalledWith('is_available', false);
    expect(query.gt).not.toHaveBeenCalled();
  });

  it.each([2, undefined])(
    'keeps cached scope rows when coverage is capped or unknown (%s)',
    async count => {
      const { supabase } = await import('@/services/database/supabaseClient');
      const query = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        gt: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        or: vi.fn().mockReturnThis(),
        range: vi.fn().mockReturnThis(),
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({
            count,
            data: [
              { id: 'remote-one', show_id: 'show-1', armband_number: '101', is_available: false },
            ],
            error: null,
          }).then(resolve),
      };
      vi.mocked(supabase.from).mockReturnValue(query as never);
      await table.batchSet([
        { id: 'not-returned', showId: 'show-1', armbandNumber: '102', isAvailable: false },
        { id: 'other-show', showId: 'show-2', armbandNumber: '202', isAvailable: false },
      ]);
      const cleanup = vi.spyOn(table, 'removeStaleEntries');
      expect((await table.sync('show-1')).success).toBe(true);
      expect(cleanup).not.toHaveBeenCalled();
      expect(await table.get('not-returned')).toMatchObject({ armbandNumber: '102' });
      expect(await table.get('other-show')).toMatchObject({ armbandNumber: '202' });
    }
  );

  it('queues a narrow update when assigning an existing show/dog armband row', async () => {
    const queueMutation = spyOnWriteAndQueue(table).queue;

    const existing: ReplicatedArmband = {
      id: 'armband-1',
      showId: 'show-1',
      dogId: 'dog-1',
      armbandNumber: '101',
      isAvailable: false,
      assignedAt: '2026-06-01T00:00:00.000Z',
    };
    await table.set(existing.id, existing);

    await table.upsertAssignedArmband({
      showId: 'show-1',
      dogId: 'dog-1',
      armbandNumber: '205',
    });

    expect(queueMutation).toHaveBeenCalledWith(
      'UPDATE',
      'armband-1',
      expect.objectContaining({
        id: 'armband-1',
        show_id: 'show-1',
        dog_id: 'dog-1',
        armband_number: '205',
        is_available: false,
        assigned_at: expect.any(String),
      })
    );
    expect(queueMutation.mock.calls[0]?.[2]).not.toHaveProperty('trial_id');

    const local = await table.get('armband-1');
    expect(local).toEqual(
      expect.objectContaining({
        id: 'armband-1',
        showId: 'show-1',
        dogId: 'dog-1',
        armbandNumber: '205',
        isAvailable: false,
        _syncStatus: 'pending',
      })
    );
  });

  it('rejects assigning an armband number already used by another dog in the show', async () => {
    const queueMutation = spyOnWriteAndQueue(table).queue;

    await table.set('armband-1', {
      id: 'armband-1',
      showId: 'show-1',
      dogId: 'dog-1',
      armbandNumber: '205',
      isAvailable: false,
    });

    const refusal = table.upsertAssignedArmband({
      showId: 'show-1',
      dogId: 'dog-2',
      armbandNumber: '205',
    });
    await expect(refusal).rejects.toThrow(
      'Armband 205 is already assigned to another dog in this show.'
    );
    // MYK9-1844: the armband dialog knows this refusal by its marker, never its text, and
    // the marker is not a Postgres code the mutation manager would read as "applied".
    await expect(refusal).rejects.toBeInstanceOf(ArmbandInUseError);
    await expect(refusal).rejects.toMatchObject({ code: ARMBAND_IN_USE_CODE });
    expect(ARMBAND_IN_USE_CODE).not.toBe('23505');
    expect(queueMutation).not.toHaveBeenCalled();
  });

  it('refreshes online before inserting when the show dog armband row is missing locally', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    const queueMutation = spyOnWriteAndQueue(table).queue;
    const sync = vi.spyOn(table, 'sync').mockImplementation(async () => {
      await table.set('server-armband-1', {
        id: 'server-armband-1',
        showId: 'show-1',
        dogId: 'dog-1',
        armbandNumber: '101',
        isAvailable: false,
      });
      return {
        tableName: 'armbands',
        success: true,
        operation: 'full-sync',
        rowsAffected: 1,
        duration: 0,
      };
    });

    await table.upsertAssignedArmband({
      showId: 'show-1',
      dogId: 'dog-1',
      armbandNumber: '205',
    });

    expect(sync).toHaveBeenCalled();
    expect(queueMutation).toHaveBeenCalledWith(
      'UPDATE',
      'server-armband-1',
      expect.objectContaining({
        id: 'server-armband-1',
        show_id: 'show-1',
        dog_id: 'dog-1',
        armband_number: '205',
      })
    );
  });

  it('queues a new assigned armband behind supplied dependencies', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const queueMutation = spyOnWriteAndQueue(table).queue;

    await table.upsertAssignedArmband({
      showId: 'show-1',
      dogId: 'dog-1',
      armbandNumber: '205',
      dependsOn: ['dog-mutation-1'],
    });

    expect(queueMutation).toHaveBeenCalledWith(
      'INSERT',
      expect.any(String),
      expect.objectContaining({
        show_id: 'show-1',
        dog_id: 'dog-1',
        armband_number: '205',
      }),
      ['dog-mutation-1']
    );
  });
});
