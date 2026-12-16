import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const recordCoinFlips = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock('@/features/show-map/classTiesMutations', () => ({ recordCoinFlips }));
const currentUser = vi.hoisted(() => ({ id: 'user-1' as string | null }));
vi.mock('@/features/placements/placementOwner', () => ({
  currentAuthUserId: async () => currentUser.id,
}));
vi.mock('sonner', () => ({ toast: { error: toastError, success: toastSuccess } }));

import { createTestQueryClient } from '@/test/utils/testUtils';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { addPendingFlip, readLocalPlacements } from '@/features/placements/localPlacementStore';
import { COIN_FLIP_KEPT_MESSAGE, useRecordCoinFlip } from './useRecordCoinFlip';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={createTestQueryClient()}>{children}</QueryClientProvider>
);
const input = {
  classId: 'class-1',
  trialId: 'trial-1',
  className: 'Container Novice',
  orders: [['a', 'b']],
  scores: { a: '0||30', b: '0||30' },
  online: true,
};

beforeEach(() => {
  localStorage.clear();
  currentUser.id = 'user-1';
  recordCoinFlips.mockReset();
  toastError.mockReset();
  toastSuccess.mockReset();
});

describe('useRecordCoinFlip', () => {
  it('saves the orders for the class and says so', async () => {
    recordCoinFlips.mockResolvedValue(undefined);
    const { result } = renderHook(() => useRecordCoinFlip('show-1'), { wrapper });

    await act(() => result.current.save(input));

    expect(recordCoinFlips).toHaveBeenCalledWith(
      expect.objectContaining({ classId: 'class-1', orders: [['a', 'b']] })
    );
    expect(toastSuccess).toHaveBeenCalledWith('Coin flip saved');
  });

  it('offline: keeps the flip on this laptop with the scores it was judged against, sends nothing', async () => {
    const { result } = renderHook(() => useRecordCoinFlip('show-1'), { wrapper });

    await act(() => result.current.save({ ...input, baselines: [['b', 'a']], online: false }));

    expect(recordCoinFlips).not.toHaveBeenCalled();
    expect(readLocalPlacements('show-1').flips).toEqual([
      {
        classId: 'class-1',
        trialId: 'trial-1',
        className: 'Container Novice',
        orders: [
          {
            id: expect.any(String),
            entryIds: ['a', 'b'],
            baseline: ['b', 'a'],
            scores: { a: '0||30', b: '0||30' },
          },
        ],
      },
    ]);
    expect(toastSuccess).toHaveBeenCalledWith(COIN_FLIP_KEPT_MESSAGE);
  });

  it.each([
    ['MK016', 'These dogs are no longer tied. Close this and look at the class again.', true],
    ['55P03', 'Someone is scoring this class right now. Try again in a moment.', false],
  ])('shows the plain-words message for %s', async (code, message, hasHelp) => {
    recordCoinFlips.mockRejectedValue({ code });
    const { result } = renderHook(() => useRecordCoinFlip('show-1'), { wrapper });

    await act(async () => {
      await result.current.save(input).catch(() => undefined);
    });

    expect(toastError).toHaveBeenCalledWith(message, {
      action: hasHelp
        ? { label: 'What does this mean?', onClick: expect.any(Function) }
        : undefined,
    });
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('online: retires a queued offline order for the same dogs as each group is saved', async () => {
    addPendingFlip(
      'show-1',
      {
        classId: 'class-1',
        trialId: 'trial-1',
        className: 'x',
        orders: [{ entryIds: ['b', 'a'], scores: {} }],
      },
      'user-1'
    );
    recordCoinFlips.mockImplementation(async (arg: { onGroupSaved: (o: string[]) => void }) => {
      arg.onGroupSaved(['a', 'b']);
      throw { code: 'MK016' };
    });
    const { result } = renderHook(() => useRecordCoinFlip('show-1'), { wrapper });

    await act(() => result.current.save(input).catch(() => undefined));

    // The first group was saved before the refusal: its older queued order is gone.
    expect(readLocalPlacements('show-1').flips).toEqual([]);
  });

  it('offline: another account owning waiting placements is refused with a clear code', async () => {
    addPendingFlip(
      'show-1',
      {
        classId: 'class-9',
        trialId: 't',
        className: 'x',
        orders: [{ entryIds: ['z'], scores: {} }],
      },
      'someone-else'
    );
    const { result } = renderHook(() => useRecordCoinFlip('show-1'), { wrapper });

    await act(() => result.current.save({ ...input, online: false }).catch(() => undefined));

    expect(toastError).toHaveBeenCalled();
    expect(toastError.mock.calls[0]?.[0]).toMatch(/Another account has unsent placements/);
    expect(readLocalPlacements('show-1').flips.some(f => f.classId === 'class-1')).toBe(false);
  });

  it('offline: with no signed-in account the message says so, not that another account has work', async () => {
    currentUser.id = null;
    const { result } = renderHook(() => useRecordCoinFlip('show-1'), { wrapper });

    await act(() => result.current.save({ ...input, online: false }).catch(() => undefined));

    expect(toastError.mock.calls[0]?.[0]).toMatch(/could not tell which account/);
  });

  it('online: tells the secretary when an older queued flip could not be cleared', async () => {
    addPendingFlip(
      'show-1',
      {
        classId: 'class-1',
        trialId: 'trial-1',
        className: 'x',
        orders: [{ entryIds: ['b', 'a'], scores: {} }],
      },
      'user-1'
    );
    recordCoinFlips.mockImplementation(async (arg: { onGroupSaved: (o: string[]) => void }) => {
      const fail = () => {
        throw new Error('storage blocked');
      };
      const spies = [
        vi.spyOn(localStorage, 'setItem').mockImplementation(fail),
        vi.spyOn(localStorage, 'removeItem').mockImplementation(fail),
      ];
      arg.onGroupSaved(['a', 'b']);
      spies.forEach(spy => spy.mockRestore());
    });
    const { result } = renderHook(() => useRecordCoinFlip('show-1'), { wrapper });

    await act(() => result.current.save(input).catch(() => undefined));

    expect(toastError.mock.calls[0]?.[0]).toMatch(/older one waiting to be sent/);
  });

  it('online: still reports an older flip left queued when a later group is then refused', async () => {
    addPendingFlip(
      'show-1',
      {
        classId: 'class-1',
        trialId: 'trial-1',
        className: 'x',
        orders: [{ entryIds: ['b', 'a'], scores: {} }],
      },
      'user-1'
    );
    recordCoinFlips.mockImplementation(async (arg: { onGroupSaved: (o: string[]) => void }) => {
      const fail = () => {
        throw new Error('storage blocked');
      };
      const spies = [
        vi.spyOn(localStorage, 'setItem').mockImplementation(fail),
        vi.spyOn(localStorage, 'removeItem').mockImplementation(fail),
      ];
      arg.onGroupSaved(['a', 'b']);
      spies.forEach(spy => spy.mockRestore());
      throw { code: 'MK016' };
    });
    const { result } = renderHook(() => useRecordCoinFlip('show-1'), { wrapper });

    await act(() => result.current.save(input).catch(() => undefined));

    expect(toastError.mock.calls[0]?.[0]).toMatch(/only partly saved/);
    expect(toastError.mock.calls[0]?.[0]).toMatch(/older flip/);
  });
});
