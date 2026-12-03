/**
 * MYK9-2693 PR 1: the class's post, hide and check controls, moved out of the Results tab so Show
 * Desk can call the same path. These pin the gates on the hook itself; the tab's own tests
 * (`ResultsTab.releaseRace`, `.hide`, `.coinFlip`) still drive them through the tab.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@/test/utils/testUtils';

import type { ResultsClassRow } from './buildResultsClassRows';
import { OFFLINE_RELEASE_REASON } from './releaseClassRow';
import { useClassResultsControl } from './useClassResultsControl';

const row = {
  id: 'c1',
  trialId: 't1',
  phase: 'ready-to-release',
  releasedAt: null,
} as unknown as ResultsClassRow;

const state = vi.hoisted(() => ({
  online: true,
  unsynced: false as boolean | null,
  rowSync: 'settled' as 'settled' | 'waiting' | 'conflict' | 'unreadable' | null,
  releasePending: false,
}));
const releaseMutate = vi.hoisted(() => vi.fn());
const unreleaseMutate = vi.hoisted(() => vi.fn());
const undo = vi.hoisted(() => vi.fn());
const read = vi.hoisted(() => ({ resolve: (_value: string | null) => undefined as void }));
const toastSuccess = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => state.online }));
vi.mock('@/hooks/mutations/useReleaseResults', () => ({
  useReleaseResults: () => ({ mutateAsync: releaseMutate, isPending: state.releasePending }),
}));
vi.mock('@/hooks/mutations/useUnreleaseResults', () => ({
  useUnreleaseResults: () => ({ mutate: unreleaseMutate, isPending: false }),
}));
vi.mock('@/features/show-map/useResultsVerifiedMutations', () => ({
  useResultsVerifiedMutations: () => ({
    verifyAsync: vi.fn(),
    undo,
    isPending: false,
    refreshClass: vi.fn(),
  }),
}));
vi.mock('./useClassUnsyncedScores', () => ({
  useClassUnsyncedScores: () => state.unsynced,
  classHasUnsyncedScores: async () => false,
}));
vi.mock('./useClassRowSyncState', async importOriginal => ({
  ...(await importOriginal<typeof import('./useClassRowSyncState')>()),
  useClassRowSyncState: () => state.rowSync,
}));
vi.mock('@/features/show-map/resultsVerifiedMutations', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/show-map/resultsVerifiedMutations')>()),
  readServerResultsVerifiedAt: () =>
    new Promise<string | null>(resolve => (read.resolve = resolve)),
}));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: toastSuccess, error: toastError }),
}));

beforeEach(() => {
  state.online = true;
  state.unsynced = false;
  state.rowSync = 'settled';
  state.releasePending = false;
  releaseMutate.mockReset();
  releaseMutate.mockResolvedValue({ released: ['c1'] });
  unreleaseMutate.mockReset();
  undo.mockReset();
  toastSuccess.mockReset();
  toastError.mockReset();
});

const mount = () => renderHook(() => useClassResultsControl('show-1', 'c1'));

describe('useClassResultsControl', () => {
  it('holds Post back offline and posts nothing', async () => {
    state.online = false;
    const { result } = mount();
    expect(result.current.releaseBlockedReason).toBe(OFFLINE_RELEASE_REASON);
    let outcome;
    await act(async () => {
      outcome = await result.current.handleRelease(row);
    });
    expect(outcome).toEqual({ kind: 'skipped', reason: OFFLINE_RELEASE_REASON });
    expect(releaseMutate).not.toHaveBeenCalled();
  });

  it('holds Post back while a score change of the class is still to be sent', () => {
    state.unsynced = true;
    const { result } = mount();
    expect(result.current.releaseBlockedReason).toBe('Waiting for score changes to be sent');
  });

  it('says why the check cannot be saved while the class row is still sending', () => {
    state.rowSync = 'waiting';
    const { result } = mount();
    expect(result.current.classRowSending).toBe(true);
  });

  it('posts a checked class, says so and reports the outcome', async () => {
    const { result } = mount();
    let pending!: Promise<unknown>;
    act(() => {
      pending = result.current.handleRelease(row);
    });
    expect(result.current.releasing).toBe(true);
    await act(async () => {
      read.resolve('2026-12-03T10:00:00Z');
      await expect(pending).resolves.toEqual({ kind: 'released', announce: true });
    });
    expect(releaseMutate).toHaveBeenCalledWith({ classIds: ['c1'], showId: 'show-1' });
    expect(toastSuccess).toHaveBeenCalledWith('Results posted');
    expect(result.current.releasing).toBe(false);
  });

  it('does not post when the check is taken back during the server read', async () => {
    const { result } = mount();
    let pending!: Promise<unknown>;
    act(() => {
      pending = result.current.handleRelease(row);
    });
    act(() => result.current.undoVerify(row));
    expect(undo).toHaveBeenCalledWith({ classId: 'c1', trialId: 't1' });
    await act(async () => {
      read.resolve('2026-12-03T10:00:00Z');
      await expect(pending).resolves.toMatchObject({ kind: 'failed' });
    });
    expect(releaseMutate).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith(
      'The check was just changed. Check the class and try again.'
    );
  });

  it('refuses Hide while a post is in flight, and offline', () => {
    state.releasePending = true;
    const { result, rerender } = mount();
    act(() => result.current.handleHide(row));
    expect(unreleaseMutate).not.toHaveBeenCalled();

    state.releasePending = false;
    state.online = false;
    rerender();
    act(() => result.current.handleHide(row));
    expect(unreleaseMutate).not.toHaveBeenCalled();

    state.online = true;
    rerender();
    act(() => result.current.handleHide(row));
    expect(unreleaseMutate).toHaveBeenCalledWith(
      { classIds: ['c1'], showId: 'show-1' },
      expect.any(Object)
    );
  });

  it('opens and closes the coin flip', () => {
    const { result } = mount();
    expect(result.current.coinFlipOpen).toBe(false);
    act(() => result.current.setCoinFlipOpen(true));
    expect(result.current.coinFlipOpen).toBe(true);
  });
});
