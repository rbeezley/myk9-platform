/**
 * MYK9-2693 PR 1: the class's post, hide and check controls, moved out of the Results tab so Show
 * Desk can call the same path. These pin the gates on the hook itself; the Show Desk panel's tests
 * (`FocusedClassResults*`) drive it through the screen.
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
  verifyPending: false,
  unreleasePending: false,
}));
const unsyncedNow = vi.hoisted(() => ({ check: async (_id: string): Promise<boolean> => false }));
const releaseMutate = vi.hoisted(() => vi.fn());
const unreleaseMutate = vi.hoisted(() => vi.fn());
const undo = vi.hoisted(() => vi.fn());
const read = vi.hoisted(() => ({
  resolve: (_value: string | null) => undefined as void,
  reject: (_reason: Error) => undefined as void,
}));
const toastSuccess = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => state.online }));
vi.mock('@/hooks/mutations/useReleaseResults', () => ({
  useReleaseResults: () => ({ mutateAsync: releaseMutate, isPending: state.releasePending }),
}));
vi.mock('@/hooks/mutations/useUnreleaseResults', () => ({
  useUnreleaseResults: () => ({ mutate: unreleaseMutate, isPending: state.unreleasePending }),
}));
vi.mock('@/features/show-map/useResultsVerifiedMutations', () => ({
  useResultsVerifiedMutations: () => ({
    verifyAsync: vi.fn(),
    undo,
    isPending: state.verifyPending,
    refreshClass: vi.fn(),
  }),
}));
vi.mock('./useClassUnsyncedScores', () => ({
  useClassUnsyncedScores: () => state.unsynced,
  classHasUnsyncedScores: (id: string) => unsyncedNow.check(id),
}));
vi.mock('./useClassRowSyncState', async importOriginal => ({
  ...(await importOriginal<typeof import('./useClassRowSyncState')>()),
  useClassRowSyncState: () => state.rowSync,
}));
vi.mock('@/features/show-map/resultsVerifiedMutations', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/show-map/resultsVerifiedMutations')>()),
  readServerResultsVerifiedAt: () =>
    new Promise<string | null>((resolve, reject) => {
      read.resolve = resolve;
      read.reject = reject;
    }),
}));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: toastSuccess, error: toastError }),
}));

beforeEach(() => {
  state.online = true;
  state.unsynced = false;
  state.rowSync = 'settled';
  state.releasePending = false;
  state.verifyPending = false;
  state.unreleasePending = false;
  unsyncedNow.check = async () => false;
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

/** MYK9-1031, MYK9-1175, MYK9-1113: what holds Post and the check back, in the words the secretary reads. */
describe('useClassResultsControl gates', () => {
  it('holds Post back until the first unsynced read lands (unknown is not "nothing waiting")', () => {
    state.unsynced = null;
    const { result } = mount();
    expect(result.current.releaseBlockedReason).toBe('Waiting for score changes to be sent');
  });

  it('holds Post back with no reason once the class is online and settled', () => {
    const { result } = mount();
    expect(result.current.releaseBlockedReason).toBeNull();
    expect(result.current.verifyBlockedReason).toBeNull();
  });

  it.each([
    [null, 'Checking this class…'],
    ['waiting', "Waiting for this class's changes to be sent before the check can show"],
    ['unreadable', 'Still checking this class. If this message stays, restart the app.'],
  ] as const)('names why the check is held while the class row is %s', (rowSync, reason) => {
    state.rowSync = rowSync;
    const { result } = mount();
    expect(result.current.verifyBlockedReason).toBe(reason);
  });

  it('names the conflict choice, with both button labels, while the class row is in conflict', () => {
    state.rowSync = 'conflict';
    const { result } = mount();
    expect(result.current.verifyBlockedReason).toContain('Keep the other change');
    expect(result.current.verifyBlockedReason).toContain('Keep my change');
  });

  it('is enabled again once the class row settles', () => {
    state.rowSync = 'waiting';
    const { result, rerender } = mount();
    expect(result.current.verifyBlockedReason).not.toBeNull();
    state.rowSync = 'settled';
    rerender();
    expect(result.current.verifyBlockedReason).toBeNull();
    expect(result.current.classRowSending).toBe(false);
  });
});

describe('useClassResultsControl post refusals (MYK9-1031 part 2b, MYK9-2072)', () => {
  const finishRead = async (value: string | null) => {
    await act(async () => {
      read.resolve(value);
    });
  };

  it('keeps the control busy through the whole preflight, and still aborts on an Undo during the sync re-check', async () => {
    let finishUnsynced: (value: boolean) => void = () => undefined;
    unsyncedNow.check = () => new Promise<boolean>(resolve => (finishUnsynced = resolve));
    const { result } = mount();
    let pending!: Promise<unknown>;
    act(() => {
      pending = result.current.handleRelease(row);
    });
    // The server read is answered; the sync re-check is still pending.
    await finishRead('2026-12-03T10:00:00Z');
    expect(result.current.releasing).toBe(true);
    act(() => result.current.undoVerify(row));
    await act(async () => {
      finishUnsynced(false);
      await expect(pending).resolves.toMatchObject({ kind: 'failed' });
    });

    expect(releaseMutate).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith(
      'The check was just changed. Check the class and try again.'
    );
    expect(result.current.releasing).toBe(false);
  });

  it('says so, and posts nothing, when a correction landed while the server was being asked', async () => {
    const asked: string[] = [];
    unsyncedNow.check = async id => {
      asked.push(id);
      return true;
    };
    const { result } = mount();
    let pending!: Promise<unknown>;
    act(() => {
      pending = result.current.handleRelease(row);
    });
    await act(async () => {
      read.resolve('2026-12-03T10:00:00Z');
      await pending;
    });

    expect(asked).toEqual(['c1']);
    expect(toastError).toHaveBeenCalledWith('Waiting for score changes to be sent');
    expect(releaseMutate).not.toHaveBeenCalled();
  });

  it('tells the user, and posts nothing, when the server says the check is gone', async () => {
    const { result } = mount();
    let pending!: Promise<unknown>;
    act(() => {
      pending = result.current.handleRelease(row);
    });
    await act(async () => {
      read.resolve(null);
      await pending;
    });

    expect(toastError).toHaveBeenCalledWith(
      'The scores changed, so this class needs checking again.'
    );
    expect(releaseMutate).not.toHaveBeenCalled();
  });

  it('posts nothing when the server cannot be asked: unknown is never "checked"', async () => {
    const { result } = mount();
    let pending!: Promise<unknown>;
    act(() => {
      pending = result.current.handleRelease(row);
    });
    await act(async () => {
      read.reject(new Error('down'));
      await pending;
    });

    expect(toastError).toHaveBeenCalledWith('Could not check this class. Try again.');
    expect(releaseMutate).not.toHaveBeenCalled();
  });
});

describe('useClassResultsControl Hide (MYK9-1318)', () => {
  const released = { ...row, releasedAt: '2026-10-10T16:00:00Z' } as ResultsClassRow;

  it('un-releases exactly that class, and says so when it worked', () => {
    unreleaseMutate.mockImplementationOnce((_vars, options) =>
      options.onSuccess({ unreleased: ['c1'], failed: [] })
    );
    const { result } = mount();
    act(() => result.current.handleHide(released));

    expect(unreleaseMutate).toHaveBeenCalledTimes(1);
    expect(unreleaseMutate).toHaveBeenCalledWith(
      { classIds: ['c1'], showId: 'show-1' },
      expect.any(Object)
    );
    expect(toastSuccess).toHaveBeenCalledWith('Results hidden');
    expect(toastError).not.toHaveBeenCalled();
  });

  it('says so when the class could not be hidden', () => {
    unreleaseMutate.mockImplementationOnce((_vars, options) =>
      options.onSuccess({ unreleased: [], failed: ['c1'] })
    );
    const { result } = mount();
    act(() => result.current.handleHide(released));

    expect(toastError).toHaveBeenCalledWith('Could not hide the results. Try again.');
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('says so when the un-release itself is rejected', () => {
    unreleaseMutate.mockImplementationOnce((_vars, options) => options.onError(new Error('x')));
    const { result } = mount();
    act(() => result.current.handleHide(released));

    expect(toastError).toHaveBeenCalledWith('Could not hide the results. Try again.');
  });

  it('refuses a stale Hide while a check is saving', () => {
    state.verifyPending = true;
    const { result } = mount();
    act(() => result.current.handleHide(released));
    expect(unreleaseMutate).not.toHaveBeenCalled();
    expect(result.current.verifying).toBe(true);
  });

  it('is busy while hiding, so a second action waits', () => {
    state.unreleasePending = true;
    const { result } = mount();
    expect(result.current.hiding).toBe(true);
    expect(result.current.busy).toBe(true);
  });

  it('refuses a post while a hide is in flight', async () => {
    state.unreleasePending = true;
    const { result } = mount();
    let outcome;
    await act(async () => {
      outcome = await result.current.handleRelease(row);
    });
    expect(outcome).toEqual({ kind: 'skipped', reason: null });
    expect(releaseMutate).not.toHaveBeenCalled();
  });
});
