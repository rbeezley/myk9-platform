/**
 * MYK9-1473: the coin flip is a server RPC. Pins the RPC name, the argument names, one call per tie group in the order given, and that a refusal stops the rest.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/services/database/supabaseClient', () => ({ supabase: { rpc } }));

import { isServerReachableNow, resetServerReachabilityForTests } from '@/lib/serverReachability';
import { recordCoinFlips } from '../classTiesMutations';

beforeEach(() => {
  rpc.mockReset();
});

describe('recordCoinFlips', () => {
  it('calls set_class_tie_order once per group, in order, with exactly these argument names', async () => {
    rpc.mockResolvedValue({ data: 3, error: null });

    await recordCoinFlips({
      classId: 'class-1',
      flips: [
        { order: ['b', 'a'], expected: [] },
        { order: ['d', 'c', 'e'], expected: ['c', 'd', 'e'] },
      ],
    });

    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenNthCalledWith(1, 'set_class_tie_order', {
      p_class_id: 'class-1',
      p_entry_ids: ['b', 'a'],
      p_expected_ids: [],
    });
    expect(rpc).toHaveBeenNthCalledWith(2, 'set_class_tie_order', {
      p_class_id: 'class-1',
      p_entry_ids: ['d', 'c', 'e'],
      p_expected_ids: ['c', 'd', 'e'],
    });
  });

  it('stops at the first refused group', async () => {
    rpc
      .mockResolvedValueOnce({ data: null, error: { code: 'MK016' } })
      .mockResolvedValue({ data: 3, error: null });

    await expect(
      recordCoinFlips({
        classId: 'class-1',
        flips: [
          { order: ['b', 'a'], expected: [] },
          { order: ['d', 'c'], expected: [] },
        ],
      })
    ).rejects.toMatchObject({ code: 'MK016' });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('hands back what never reached the server, and marks it unreachable', async () => {
    rpc
      .mockResolvedValueOnce({ data: 3, error: null, status: 200 })
      .mockResolvedValue({ data: null, error: { message: 'Failed to fetch' }, status: 0 });
    const flips = [
      { order: ['b', 'a'], expected: [] },
      { order: ['d', 'c'], expected: [] },
      { order: ['f', 'e'], expected: [] },
    ];

    await expect(recordCoinFlips({ classId: 'class-1', flips })).resolves.toEqual(flips.slice(1));
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(isServerReachableNow()).toBe(false);
    resetServerReachabilityForTests();
  });
});
