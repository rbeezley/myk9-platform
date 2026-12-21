/**
 * Tests for useAtShowRealtimeRefresh — realtime nudge → targeted sync + local refresh.
 *
 * The debounce contract matters most: a judge scoring a class fires a burst of
 * entry UPDATEs; the list must coalesce that into ONE sync, not N.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';

import {
  subscribeToShowChanges,
  type ShowChangeListener,
} from '@/features/show-live-sync/showChangeSignal';

vi.mock('@/features/show-live-sync/showChangeSignal', () => ({
  subscribeToShowChanges: vi.fn(),
}));
// The default (no provider-driven download) is the pre-MYK9-3204 behaviour these tests pin; the
// provider-mode tests pass `true` explicitly.
vi.mock('@/features/show-live-sync/useShowLiveSync', () => ({ showLiveSyncEnabled: () => false }));
const armbandSync = vi.hoisted(() => vi.fn(() => Promise.resolve()));
const getClassById = vi.hoisted(() => vi.fn());
const getEntriesByShow = vi.hoisted(() => vi.fn());
const deleteRowsIfClean = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('@/services/replication', () => ({
  replicatedArmbandsTable: { sync: armbandSync, getByShow: () => Promise.resolve([]) },
  replicatedEntriesTable: { getEntriesByShow },
  replicatedClassesTable: { getClassById, deleteRowsIfClean },
}));

import { PROVIDER_FALLBACK_MS, useAtShowRealtimeRefresh } from './useAtShowRealtimeRefresh';
import {
  SHOW_NUDGE_EXHIBITOR_MAX_JITTER_MS,
  SHOW_NUDGE_MIN_GAP_MS,
} from '@/features/show-live-sync/showNudgeGate';

const SHOW = 'show-1';
const CLASS = 'class-1';
let changeHandler: ShowChangeListener | undefined;
let unsubscribe: ReturnType<typeof subscribeToShowChanges>;

const emitChange = () => changeHandler?.({ table: 'entries', classIds: [CLASS] });

describe('useAtShowRealtimeRefresh', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    changeHandler = undefined;
    getClassById.mockResolvedValue({ id: CLASS, trialId: 'trial-1' });
    getEntriesByShow.mockResolvedValue([{ id: 'entry-1', classId: CLASS }]);
    unsubscribe = vi.fn(() => {
      changeHandler = undefined;
    });
    vi.mocked(subscribeToShowChanges).mockImplementation((_showId, handler) => {
      changeHandler = handler;
      return unsubscribe;
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('coalesces a burst of entry updates into one debounced targeted sync', async () => {
    const refresh = vi.fn(() => Promise.resolve());
    const synchronize = vi.fn(() => Promise.resolve());
    renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize));
    expect(subscribeToShowChanges).toHaveBeenCalledWith(SHOW, expect.any(Function));

    act(() => {
      for (let i = 0; i < 5; i++) emitChange();
    });
    expect(refresh).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1500);
      await Promise.resolve();
    });
    expect(synchronize).toHaveBeenCalledOnce();
    expect(synchronize).toHaveBeenCalledWith(SHOW, [
      { table: 'entries', classIds: [CLASS] },
      { table: 'entries', classIds: [CLASS] },
      { table: 'entries', classIds: [CLASS] },
      { table: 'entries', classIds: [CLASS] },
      { table: 'entries', classIds: [CLASS] },
    ]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith(false);
  });

  it('also refreshes on class updates', async () => {
    const refresh = vi.fn(() => Promise.resolve());
    const synchronize = vi.fn(() => Promise.resolve());
    renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize));

    act(() => changeHandler?.({ table: 'classes', classIds: [CLASS] }));
    await act(async () => {
      vi.advanceTimersByTime(1500);
      await Promise.resolve();
    });
    expect(synchronize).toHaveBeenCalledWith(SHOW, [{ table: 'classes', classIds: [CLASS] }]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('ignores scoped signals for a different class', async () => {
    const refresh = vi.fn(() => Promise.resolve());
    const synchronize = vi.fn(() => Promise.resolve());
    renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize));

    act(() => changeHandler?.({ table: 'entries', classIds: ['class-2'] }));
    await act(async () => {
      vi.advanceTimersByTime(1500);
      await Promise.resolve();
    });

    expect(synchronize).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('accepts legacy unscoped signals as a full-sync fallback', async () => {
    const refresh = vi.fn(() => Promise.resolve());
    const synchronize = vi.fn(() => Promise.resolve());
    renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize));

    act(() => changeHandler?.({ table: 'entries' }));
    await act(async () => {
      vi.advanceTimersByTime(1500);
      await Promise.resolve();
    });

    expect(synchronize).toHaveBeenCalledWith(SHOW, [{ table: 'entries' }]);
    expect(refresh).toHaveBeenCalledWith(false);
  });

  it('refreshes immediately when the app returns to the foreground', async () => {
    const refresh = vi.fn(() => Promise.resolve());
    const synchronize = vi.fn(() => Promise.resolve());
    renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize));

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });
    // jsdom's visibilityState is 'visible' by default → counts as foregrounding.
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith(true);
    expect(synchronize).not.toHaveBeenCalled();
  });

  it('serializes a foreground full refresh behind an in-flight Broadcast refresh', async () => {
    let resolveRealtimeRefresh: () => void = () => {};
    const refresh = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<void>(resolve => (resolveRealtimeRefresh = resolve))
      )
      .mockResolvedValue(undefined);
    const synchronize = vi.fn(() => Promise.resolve());
    renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize));

    act(emitChange);
    await act(async () => {
      vi.advanceTimersByTime(1500);
      await Promise.resolve();
    });
    expect(refresh).toHaveBeenCalledWith(false);

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });
    expect(refresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveRealtimeRefresh();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(refresh).toHaveBeenNthCalledWith(2, true);
  });

  it('queues at most one follow-up while a refresh is in flight', async () => {
    let resolveFirst: () => void = () => {};
    const refresh = vi
      .fn()
      .mockImplementationOnce(() => new Promise<void>(resolve => (resolveFirst = resolve)))
      .mockImplementation(() => Promise.resolve());
    const synchronize = vi.fn(() => Promise.resolve());
    renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize));

    // First nudge starts a refresh that hangs.
    act(emitChange);
    await act(async () => {
      vi.advanceTimersByTime(1500);
      await Promise.resolve();
    });
    expect(refresh).toHaveBeenCalledTimes(1);

    // Three more nudges while in flight → exactly ONE queued follow-up.
    for (let i = 0; i < 3; i++) {
      act(emitChange);
      await act(async () => {
        vi.advanceTimersByTime(1500);
        await Promise.resolve();
      });
    }
    expect(refresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFirst();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('tears down the channel and stops refreshing after unmount', async () => {
    const refresh = vi.fn(() => Promise.resolve());
    const synchronize = vi.fn(() => Promise.resolve());
    const { unmount } = renderHook(() =>
      useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize)
    );
    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);

    // Channel handlers were detached and the document listener removed, so
    // neither a realtime event nor a foreground return can refresh anymore.
    act(emitChange);
    document.dispatchEvent(new Event('visibilitychange'));
    await act(async () => {
      vi.advanceTimersByTime(3000);
      await Promise.resolve();
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it('does nothing without a showId', () => {
    const refresh = vi.fn(() => Promise.resolve());
    renderHook(() => useAtShowRealtimeRefresh(undefined, [CLASS], refresh, vi.fn()));
    expect(subscribeToShowChanges).not.toHaveBeenCalled();
  });

  describe('when the provider downloads (MYK9-3204)', () => {
    const passDone = (tables: Array<{ name: string; scope?: string }>) =>
      window.dispatchEvent(
        new CustomEvent('replication:scoped-sync-complete', {
          detail: { tables },
        })
      );

    it('downloads nothing for a signal: it re-reads local state when the scoped pass finishes', async () => {
      const refresh = vi.fn(() => Promise.resolve());
      const synchronize = vi.fn(() => Promise.resolve());
      renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize, true));

      act(() => emitChange());
      await act(async () => {
        vi.advanceTimersByTime(5_000);
        await Promise.resolve();
      });
      expect(refresh).not.toHaveBeenCalled();

      await act(async () => {
        passDone([{ name: 'entries', scope: SHOW }]);
        vi.advanceTimersByTime(300);
        for (let i = 0; i < 8; i++) await Promise.resolve();
      });
      expect(synchronize).not.toHaveBeenCalled();
      expect(refresh).toHaveBeenCalledOnce();
      expect(refresh).toHaveBeenCalledWith(false);
      expect(armbandSync).toHaveBeenCalledOnce();
    });

    it('ignores a pass that finished for another show', async () => {
      const refresh = vi.fn(() => Promise.resolve());
      renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, vi.fn(), true));
      act(() => emitChange());
      await act(async () => {
        passDone([{ name: 'entries', scope: 'show-2' }]);
        vi.advanceTimersByTime(300);
        await Promise.resolve();
      });
      expect(refresh).not.toHaveBeenCalled();
    });

    const flush = async (ms = 300) => {
      await act(async () => {
        for (let i = 0; i < 6; i++) await Promise.resolve();
        vi.advanceTimersByTime(ms);
        for (let i = 0; i < 12; i++) await Promise.resolve();
      });
    };

    it('a classes pass does not answer a pending entries signal', async () => {
      const refresh = vi.fn(() => Promise.resolve());
      const synchronize = vi.fn(() => Promise.resolve());
      renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize, true));
      act(() => emitChange());
      passDone([{ name: 'classes', scope: 'trial-1' }]);
      await flush();
      expect(refresh).not.toHaveBeenCalled();
      await flush(PROVIDER_FALLBACK_MS);
      expect(synchronize).toHaveBeenCalledOnce();
    });

    it('a classes pass of another trial does not answer a pending classes signal', async () => {
      const refresh = vi.fn(() => Promise.resolve());
      const synchronize = vi.fn(() => Promise.resolve());
      renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize, true));
      act(() => changeHandler?.({ table: 'classes', classIds: [CLASS] }));
      await flush(0);
      passDone([{ name: 'classes', scope: 'trial-other' }]);
      await flush();
      expect(refresh).not.toHaveBeenCalled();
      passDone([{ name: 'classes', scope: 'trial-1' }]);
      await flush();
      expect(refresh).toHaveBeenCalledOnce();
      await flush(PROVIDER_FALLBACK_MS);
      expect(synchronize).not.toHaveBeenCalled();
    });

    it('a pass that answers one table leaves the other table to its own fallback', async () => {
      const refresh = vi.fn(() => Promise.resolve());
      const synchronize = vi.fn(() => Promise.resolve());
      renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize, true));
      act(() => emitChange());
      await flush(9_500);
      act(() => changeHandler?.({ table: 'classes', classIds: [CLASS] }));
      await flush(0);
      passDone([{ name: 'entries', scope: SHOW }]);
      await flush();
      expect(synchronize).not.toHaveBeenCalled();
      await flush(PROVIDER_FALLBACK_MS);
      expect(synchronize).toHaveBeenCalledOnce();
      expect(synchronize).toHaveBeenCalledWith(SHOW, [{ table: 'classes', classIds: [CLASS] }]);
    });

    it('sends a classes signal it cannot place in a trial down the direct path', async () => {
      getClassById.mockResolvedValue(null);
      const refresh = vi.fn(() => Promise.resolve());
      const synchronize = vi.fn(() => Promise.resolve());
      renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize, true));
      act(() => changeHandler?.({ table: 'classes', classIds: [CLASS] }));
      await flush(1_500);
      expect(synchronize).toHaveBeenCalledOnce();
    });

    it('waits out the widest nudge-gate hold before downloading directly (MYK9-3265)', async () => {
      const refresh = vi.fn(() => Promise.resolve());
      const synchronize = vi.fn(() => Promise.resolve());
      renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize, true));
      act(() => emitChange());
      await flush(SHOW_NUDGE_MIN_GAP_MS + SHOW_NUDGE_EXHIBITOR_MAX_JITTER_MS);
      expect(synchronize).not.toHaveBeenCalled();
      await flush(PROVIDER_FALLBACK_MS);
      expect(synchronize).toHaveBeenCalledOnce();
    });

    it('downloads directly when no pass finishes, and again for a later missed signal', async () => {
      const refresh = vi.fn(() => Promise.resolve());
      const synchronize = vi.fn(() => Promise.resolve());
      renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize, true));
      act(() => emitChange());
      await flush(PROVIDER_FALLBACK_MS);
      expect(synchronize).toHaveBeenCalledTimes(1);
      act(() => emitChange());
      await flush(PROVIDER_FALLBACK_MS);
      expect(synchronize).toHaveBeenCalledTimes(2);
      expect(refresh).toHaveBeenCalledWith(false);
    });

    it('keeps the direct path for a reconcile signal, which must remove the local class', async () => {
      const refresh = vi.fn(() => Promise.resolve());
      const synchronize = vi.fn(() => Promise.resolve());
      renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize, true));
      act(() => changeHandler?.({ table: 'classes', id: CLASS }));
      passDone([{ name: 'entries', scope: SHOW }]);
      await flush(1_500);
      expect(synchronize).toHaveBeenCalledWith(SHOW, [{ table: 'classes', id: CLASS }]);
    });

    it('syncs armbands only when the entries wait is answered, not for an earlier classes pass', async () => {
      const refresh = vi.fn(() => Promise.resolve());
      renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, vi.fn(), true));
      act(() => emitChange());
      act(() => changeHandler?.({ table: 'classes', classIds: [CLASS] }));
      await flush(0);
      passDone([{ name: 'classes', scope: 'trial-1' }]);
      await flush();
      expect(refresh).toHaveBeenCalledOnce();
      expect(armbandSync).not.toHaveBeenCalled();
      passDone([{ name: 'entries', scope: SHOW }]);
      await flush();
      expect(armbandSync).toHaveBeenCalledOnce();
      expect(refresh).toHaveBeenCalledTimes(2);
    });

    it('a foreground return drops the pending wait so no second download follows', async () => {
      const refresh = vi.fn(() => Promise.resolve());
      const synchronize = vi.fn(() => Promise.resolve());
      renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize, true));
      act(() => emitChange());
      document.dispatchEvent(new Event('visibilitychange'));
      await flush(PROVIDER_FALLBACK_MS);
      expect(refresh).toHaveBeenCalledWith(true);
      expect(synchronize).not.toHaveBeenCalled();
    });

    it('syncs armbands again for a pass that finishes while an earlier re-read runs', async () => {
      let release: () => void = () => {};
      armbandSync.mockImplementationOnce(() => new Promise<void>(resolve => (release = resolve)));
      const refresh = vi.fn(() => Promise.resolve());
      renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, vi.fn(), true));
      act(() => emitChange());
      passDone([{ name: 'entries', scope: SHOW }]);
      await flush();
      act(() => emitChange());
      passDone([{ name: 'entries', scope: SHOW }]);
      await flush();
      release();
      await flush();
      expect(armbandSync).toHaveBeenCalledTimes(2);
      expect(refresh).toHaveBeenCalledTimes(2);
    });

    // MYK9-3338: a score changes no armband, so it must not read the armbands table.
    it('reads no armbands after a score when every entry on screen has one', async () => {
      getEntriesByShow.mockResolvedValue([
        { id: 'entry-1', classId: CLASS, armband: '101' },
        { id: 'entry-2', classId: 'class-2' },
      ]);
      const refresh = vi.fn(() => Promise.resolve());
      renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, vi.fn(), true));
      act(() => emitChange());
      passDone([{ name: 'entries', scope: SHOW }]);
      await flush();
      expect(refresh).toHaveBeenCalledOnce();
      expect(armbandSync).not.toHaveBeenCalled();
    });

    it('downloads nothing for a signal while hidden, then refreshes once on return', async () => {
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      try {
        const refresh = vi.fn(() => Promise.resolve());
        const synchronize = vi.fn(() => Promise.resolve());
        renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize, true));
        act(() => emitChange());
        await flush(PROVIDER_FALLBACK_MS);
        expect(synchronize).not.toHaveBeenCalled();
        expect(refresh).not.toHaveBeenCalled();

        visibility.mockReturnValue('visible');
        document.dispatchEvent(new Event('visibilitychange'));
        await flush();
        expect(refresh).toHaveBeenCalledOnce();
        expect(refresh).toHaveBeenCalledWith(true);
      } finally {
        visibility.mockRestore();
      }
    });

    it('keeps a reconcile signal that arrives while hidden and applies it on return', async () => {
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      try {
        const refresh = vi.fn(() => Promise.resolve());
        const synchronize = vi.fn(() => Promise.resolve());
        renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, synchronize, true));
        act(() => changeHandler?.({ table: 'classes', id: CLASS }));
        await flush(PROVIDER_FALLBACK_MS);
        expect(synchronize).not.toHaveBeenCalled();

        visibility.mockReturnValue('visible');
        document.dispatchEvent(new Event('visibilitychange'));
        await flush();
        expect(deleteRowsIfClean).toHaveBeenCalledWith([CLASS]);
        expect(refresh).toHaveBeenCalledWith(true);
        // The forced refresh is the one download.
        expect(synchronize).not.toHaveBeenCalled();
      } finally {
        visibility.mockRestore();
      }
    });

    it('reads no armbands for a soft-deleted entry that has none', async () => {
      getEntriesByShow.mockResolvedValue([
        { id: 'entry-1', classId: CLASS, armband: '101' },
        { id: 'entry-2', classId: CLASS, deletedAt: '2026-12-21T00:00:00Z' },
      ]);
      renderHook(() =>
        useAtShowRealtimeRefresh(
          SHOW,
          [CLASS],
          vi.fn(() => Promise.resolve()),
          vi.fn(),
          true
        )
      );
      act(() => emitChange());
      passDone([{ name: 'entries', scope: SHOW }]);
      await flush();
      expect(armbandSync).not.toHaveBeenCalled();
    });

    it('does not run a fallback download for a wait whose tab has since been hidden', async () => {
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
      try {
        const synchronize = vi.fn(() => Promise.resolve());
        renderHook(() =>
          useAtShowRealtimeRefresh(
            SHOW,
            [CLASS],
            vi.fn(() => Promise.resolve()),
            synchronize,
            true
          )
        );
        act(() => emitChange());
        visibility.mockReturnValue('hidden');
        await flush(PROVIDER_FALLBACK_MS);
        expect(synchronize).not.toHaveBeenCalled();
      } finally {
        visibility.mockRestore();
      }
    });

    it('still force-refreshes when the app returns to the foreground', async () => {
      const refresh = vi.fn(() => Promise.resolve());
      renderHook(() => useAtShowRealtimeRefresh(SHOW, [CLASS], refresh, vi.fn(), true));
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await Promise.resolve();
      });
      expect(refresh).toHaveBeenCalledWith(true);
    });
  });
});
