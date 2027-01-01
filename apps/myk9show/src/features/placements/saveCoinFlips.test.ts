/**
 * MYK9-3163: where a coin flip goes. Pins the exact queued write (the server reads `data` as the
 * RPC arguments), what it waits behind, and that a connected, caught-up device sends it directly.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const recordCoinFlips = vi.hoisted(() => vi.fn());
const queueMutation = vi.hoisted(() => vi.fn());
const getPendingMutationsForTable = vi.hoisted(() => vi.fn());
const getEntriesByClass = vi.hoisted(() => vi.fn());
const readUnsentWriteIds = vi.hoisted(() => vi.fn());
const reachable = vi.hoisted(() => vi.fn());
vi.mock('@/features/show-map/classTiesMutations', () => ({ recordCoinFlips }));
vi.mock('@/services/replication/sharedMutationManager', () => ({
  mutationManager: { queueMutation, getPendingMutationsForTable },
}));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: { getEntriesByClass },
}));
vi.mock('@/services/replication/unsentWriteIds', () => ({ readUnsentWriteIds }));
vi.mock('@/lib/serverReachability', () => ({ isServerReachableNow: reachable }));

import { readQueuedCoinFlips, type CoinFlip } from './queuedCoinFlips';
import { saveCoinFlips } from './saveCoinFlips';

const flips: CoinFlip[] = [{ order: ['b', 'a'], expected: [] }];
const save = (which = flips) =>
  saveCoinFlips({ showId: 'show-1', classId: 'class-1', flips: which });

beforeEach(() => {
  recordCoinFlips.mockReset().mockResolvedValue([]);
  queueMutation.mockReset().mockResolvedValueOnce('flip-1').mockResolvedValueOnce('flip-2');
  getPendingMutationsForTable.mockReset().mockResolvedValue([]);
  getEntriesByClass.mockReset().mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
  readUnsentWriteIds.mockReset().mockResolvedValue([]);
  reachable.mockReset().mockReturnValue(true);
});

describe('saveCoinFlips', () => {
  it('sends straight to the server when connected with nothing waiting', async () => {
    await expect(save()).resolves.toBe('saved');
    expect(recordCoinFlips).toHaveBeenCalledWith({ classId: 'class-1', flips });
    expect(queueMutation).not.toHaveBeenCalled();
  });

  it('queues it with no connection', async () => {
    reachable.mockReturnValue(false);
    await expect(save()).resolves.toBe('queued');
    expect(recordCoinFlips).not.toHaveBeenCalled();
    expect(queueMutation).toHaveBeenCalledWith(
      'class_tie_orders',
      'INSERT',
      expect.any(String),
      { p_class_id: 'class-1', p_entry_ids: ['b', 'a'], p_expected_ids: [] },
      undefined,
      undefined,
      { name: 'set_class_tie_order' },
      true,
      undefined,
      'show-1'
    );
  });

  it('queues behind the unsent scores, and each flip behind the one before', async () => {
    readUnsentWriteIds.mockResolvedValue(['score-1']);
    await expect(save([...flips, { order: ['d', 'c'], expected: ['c', 'd'] }])).resolves.toBe(
      'queued'
    );
    expect(queueMutation.mock.calls.map(call => call[4])).toEqual([
      ['score-1'],
      ['score-1', 'flip-1'],
    ]);
  });

  it('waits on the entries and earlier flips of this class only', async () => {
    await save();
    const wanted = readUnsentWriteIds.mock.calls[0]?.[0] as (m: unknown) => boolean;
    expect(wanted({ tableName: 'entries', rowId: 'a', data: {} })).toBe(true);
    expect(wanted({ tableName: 'entries', rowId: 'z', data: {} })).toBe(false);
    expect(wanted({ tableName: 'class_tie_orders', data: { p_class_id: 'class-1' } })).toBe(true);
    expect(wanted({ tableName: 'class_tie_orders', data: { p_class_id: 'class-2' } })).toBe(false);
  });

  // A dead uplink looks connected until the first request fails (Codex on PR 6309).
  it('queues what did not reach the server', async () => {
    const second: CoinFlip = { order: ['d', 'c'], expected: ['c', 'd'] };
    recordCoinFlips.mockResolvedValue([second]);
    await expect(save([...flips, second])).resolves.toBe('queued');
    expect(queueMutation).toHaveBeenCalledTimes(1);
    expect(queueMutation.mock.calls[0]?.[3]).toEqual({
      p_class_id: 'class-1',
      p_entry_ids: ['d', 'c'],
      p_expected_ids: ['c', 'd'],
    });
  });

  it('sends nothing for a group left as recorded', async () => {
    await expect(save([{ order: ['a', 'b'], expected: ['a', 'b'] }])).resolves.toBe('saved');
    expect(recordCoinFlips).not.toHaveBeenCalled();
    expect(queueMutation).not.toHaveBeenCalled();
  });
});

describe('readQueuedCoinFlips', () => {
  it('reads this account’s waiting flips in queue order', async () => {
    getPendingMutationsForTable.mockResolvedValue([
      { id: 'flip-1', data: { p_class_id: 'class-1', p_entry_ids: ['b', 'a'] } },
    ]);
    await expect(readQueuedCoinFlips()).resolves.toEqual([
      { classId: 'class-1', order: ['b', 'a'] },
    ]);
    expect(getPendingMutationsForTable).toHaveBeenCalledWith('class_tie_orders');
  });

  it('fails rather than reading an unreadable queue as empty', async () => {
    getPendingMutationsForTable.mockRejectedValue(new Error('no database'));
    await expect(readQueuedCoinFlips()).rejects.toThrow('no database');
  });
});
