import type { PropsWithChildren } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

const subscriptions = vi.hoisted(() => ({
  classes: null as (() => void) | null,
  trials: null as (() => void) | null,
  entries: null as ((entries: ReplicatedEntry[]) => void) | null,
  entryOptions: undefined as { emitCurrent?: boolean } | undefined,
}));

const stops = vi.hoisted(() => ({
  classes: vi.fn(),
  trials: vi.fn(),
  entries: vi.fn(),
}));

vi.mock('@/services/replication', () => ({
  replicatedArmbandsTable: {
    getByShow: vi.fn(async () => []),
    sync: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
  },
  replicatedShowsTable: { getShowById: vi.fn(), subscribe: vi.fn(() => vi.fn()) },
  replicatedTrialsTable: {
    getTrialsByShow: vi.fn(),
    getSyncMetadata: vi.fn(),
    sync: vi.fn(),
    subscribe: vi.fn((callback: () => void) => {
      subscriptions.trials = callback;
      return stops.trials;
    }),
  },
  replicatedClassesTable: {
    getClassesByTrial: vi.fn(),
    getSyncMetadata: vi.fn(),
    sync: vi.fn(),
    subscribe: vi.fn((callback: () => void) => {
      subscriptions.classes = callback;
      return stops.classes;
    }),
  },
  replicatedEntriesTable: {
    getEntriesByShow: vi.fn(),
    getSyncMetadata: vi.fn(),
    getCurrentAuthUserId: vi.fn(async () => 'user-test'),
    sync: vi.fn(),
    subscribe: vi.fn(
      (callback: (entries: ReplicatedEntry[]) => void, options?: { emitCurrent?: boolean }) => {
        subscriptions.entries = callback;
        subscriptions.entryOptions = options;
        return stops.entries;
      }
    ),
  },
}));

import {
  replicatedClassesTable,
  replicatedEntriesTable,
  replicatedShowsTable,
  replicatedTrialsTable,
} from '@/services/replication';
import { useAtShowClassList } from './useAtShowClassList';
import { resetShowDownloadSettled } from './useShowDownloadPending';

function makeClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Number.POSITIVE_INFINITY } },
  });
}

function wrapper(client: QueryClient) {
  return function TestQueryProvider({ children }: PropsWithChildren) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe('useAtShowClassList entry refresh', () => {
  beforeEach(() => {
    resetShowDownloadSettled();
    vi.clearAllMocks();
    subscriptions.classes = null;
    subscriptions.trials = null;
    subscriptions.entries = null;
    subscriptions.entryOptions = undefined;
    vi.mocked(replicatedShowsTable.getShowById).mockResolvedValue({
      id: 'show-1',
      name: 'Show One',
      organization: 'AKC',
    } as never);
    vi.mocked(replicatedTrialsTable.getTrialsByShow).mockResolvedValue([
      { id: 'trial-1', showId: 'show-1' },
    ] as never);
    vi.mocked(replicatedClassesTable.getClassesByTrial).mockResolvedValue([
      {
        id: 'class-1',
        element: 'Container',
        level: 'Novice',
        section: '-',
        classStatus: 'in_progress',
      },
    ] as never);
    vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([
      { id: 'entry-1', showId: 'show-1', classId: 'class-1', isScored: false },
    ] as never);
    vi.mocked(replicatedTrialsTable.sync).mockResolvedValue({ success: true } as never);
    vi.mocked(replicatedClassesTable.sync).mockResolvedValue({ success: true } as never);
    vi.mocked(replicatedEntriesTable.sync).mockResolvedValue({ success: true } as never);
    vi.mocked(replicatedEntriesTable.getCurrentAuthUserId).mockResolvedValue('user-test');
    vi.mocked(replicatedEntriesTable.getSyncMetadata).mockResolvedValue({
      totalRows: 1,
      syncedByAuthUserId: 'user-test',
    } as never);
  });

  it('uses the delivered snapshot without re-reading entries, trials, or classes', async () => {
    const client = makeClient();
    const { result, unmount } = renderHook(() => useAtShowClassList('show-1'), {
      wrapper: wrapper(client),
    });

    await waitFor(() => expect(result.current.groups[0]?.classes[0]?.entry_count).toBe(1));
    expect(subscriptions.entryOptions).toEqual({ emitCurrent: false });
    // The picker re-reads the list once more after the show download settles (MYK9-2917);
    // let that finish so the baseline below is stable.
    await waitFor(() => expect(result.current.showDownloadPending).toBe(false));
    // Baselines, not absolute counts: the MYK9-637 show-scoped hydration reads
    // trials once of its own accord. What this test pins is that DELIVERING a
    // snapshot re-reads nothing, so measure the delta across that delivery.
    const readsBeforeSnapshot = {
      entries: vi.mocked(replicatedEntriesTable.getEntriesByShow).mock.calls.length,
      trials: vi.mocked(replicatedTrialsTable.getTrialsByShow).mock.calls.length,
      classes: vi.mocked(replicatedClassesTable.getClassesByTrial).mock.calls.length,
    };

    act(() => {
      subscriptions.entries?.([
        { id: 'entry-1', showId: 'show-1', classId: 'class-1', isScored: true },
        { id: 'entry-2', showId: 'show-1', classId: 'class-1', isScored: false },
        { id: 'other-show', showId: 'show-2', classId: 'class-1', isScored: false },
      ]);
    });

    await waitFor(() => {
      expect(result.current.groups[0]?.classes[0]).toMatchObject({
        entry_count: 2,
        completed_count: 1,
      });
    });
    expect(replicatedEntriesTable.getEntriesByShow).toHaveBeenCalledTimes(
      readsBeforeSnapshot.entries
    );
    expect(replicatedTrialsTable.getTrialsByShow).toHaveBeenCalledTimes(readsBeforeSnapshot.trials);
    expect(replicatedClassesTable.getClassesByTrial).toHaveBeenCalledTimes(
      readsBeforeSnapshot.classes
    );
    // And the reads really were the expected ones: `fetchAtShowClassList` ran twice (the
    // initial read, then the re-read after the show download settles, MYK9-2917), and the
    // show-scoped hydration read the trial list once more to scope its per-trial class sync.
    expect(readsBeforeSnapshot.entries).toBe(2);
    expect(readsBeforeSnapshot.classes).toBe(2);
    expect(readsBeforeSnapshot.trials).toBe(3);

    unmount();
    expect(stops.entries).toHaveBeenCalledTimes(1);
    expect(stops.trials).toHaveBeenCalledTimes(1);
    expect(stops.classes).toHaveBeenCalledTimes(1);
  });

  it('re-reads the replica on refresh so entries added elsewhere show without a remount (MYK9-1743)', async () => {
    const client = makeClient();
    const { result } = renderHook(() => useAtShowClassList('show-1'), {
      wrapper: wrapper(client),
    });
    await waitFor(() => expect(result.current.groups[0]?.classes[0]?.entry_count).toBe(1));

    // The forced sync lands two more rows in the replica; no subscription fires.
    vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([
      { id: 'entry-1', showId: 'show-1', classId: 'class-1', isScored: false },
      { id: 'entry-2', showId: 'show-1', classId: 'class-1', isScored: false },
      { id: 'entry-3', showId: 'show-1', classId: 'class-1', isScored: false },
    ] as never);
    await act(async () => result.current.refresh());

    await waitFor(() => expect(result.current.groups[0]?.classes[0]?.entry_count).toBe(3));
  });

  it('falls back to query invalidation when a snapshot arrives before groups are cached', async () => {
    const client = makeClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useAtShowClassList('show-1'), {
      wrapper: wrapper(client),
    });
    await waitFor(() => expect(result.current.groups).toHaveLength(1));
    client.removeQueries({ queryKey: ['at-show', 'classlist', 'show-1'] });
    invalidate.mockClear();

    act(() => subscriptions.entries?.([]));

    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ['at-show', 'classlist', 'show-1'],
    });
  });

  it('retries failed hydration metadata when the user refreshes', async () => {
    vi.mocked(replicatedClassesTable.getClassesByTrial).mockResolvedValue([]);
    vi.mocked(replicatedTrialsTable.getSyncMetadata)
      .mockRejectedValueOnce(new Error('metadata unavailable'))
      .mockResolvedValue({ expectedRemoteRows: 1 } as never);
    vi.mocked(replicatedClassesTable.getSyncMetadata).mockResolvedValue({
      expectedRemoteRows: 0,
    } as never);
    const client = makeClient();
    const { result } = renderHook(() => useAtShowClassList('show-1'), {
      wrapper: wrapper(client),
    });

    await waitFor(() => expect(result.current.classDataHydration).toBe('incomplete'));

    await act(async () => result.current.refresh());

    await waitFor(() => expect(result.current.classDataHydration).toBe('hydrated'));
    expect(replicatedTrialsTable.getSyncMetadata).toHaveBeenCalledTimes(2);
  });

  // MYK9-637: the class list rendered `0 / 0` for every class on a 66-entry
  // show, forever. `entries` replicates PER SHOW and the app-wide
  // ReplicationSyncProvider runs with an empty scope, which
  // `ReplicatedEntriesTable.sync('')` treats as a documented no-op -- so
  // nothing on this route ever downloaded the show's entries. The class DETAIL
  // page looked correct only because ringside's EntryList calls
  // `forceSyncEntriesAndClasses` -> `syncAtShowData(showId)` on mount. Both
  // surfaces now hydrate from that one canonical call.
  it('hydrates the show-scoped entries replica so the counters are not a cold zero', async () => {
    const client = makeClient();
    renderHook(() => useAtShowClassList('show-1'), { wrapper: wrapper(client) });

    await waitFor(() =>
      expect(replicatedEntriesTable.sync).toHaveBeenCalledWith(
        'show-1',
        expect.objectContaining({ signal: expect.any(AbortSignal) })
      )
    );
  });

  it('reports entry counts as unknown until this show scope has synced', async () => {
    vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([] as never);
    vi.mocked(replicatedEntriesTable.getSyncMetadata).mockResolvedValue(null as never);
    const client = makeClient();
    const { result } = renderHook(() => useAtShowClassList('show-1'), {
      wrapper: wrapper(client),
    });

    await waitFor(() => expect(result.current.groups).toHaveLength(1));
    await waitFor(() => expect(result.current.entryCountsAvailable).toBe(false));
  });

  it('reports entry counts as available once the show scope has synced', async () => {
    vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([] as never);
    vi.mocked(replicatedEntriesTable.getSyncMetadata).mockResolvedValue({
      totalRows: 0,
      syncedByAuthUserId: 'user-test',
    } as never);
    const client = makeClient();
    const { result } = renderHook(() => useAtShowClassList('show-1'), {
      wrapper: wrapper(client),
    });

    await waitFor(() => expect(result.current.entryCountsAvailable).toBe(true));
  });

  // MYK9-1731: a secretary adds classes on Show Desk (the wizard writes the local replica while this
  // list is unmounted, so no subscription sees it) and returns to Ringside inside the app's
  // 5-minute default staleTime. The list must re-read the replica on mount, not serve the cache.
  it('re-reads the local replica when the list mounts again within the default staleTime', async () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: Number.POSITIVE_INFINITY, staleTime: 5 * 60 * 1000 },
      },
    });
    const first = renderHook(() => useAtShowClassList('show-1'), { wrapper: wrapper(client) });
    await waitFor(() => expect(first.result.current.groups[0]?.classes).toHaveLength(1));
    first.unmount();

    vi.mocked(replicatedClassesTable.getClassesByTrial).mockResolvedValue([
      {
        id: 'class-1',
        element: 'Container',
        level: 'Novice',
        section: '-',
        classStatus: 'in_progress',
      },
      {
        id: 'class-new',
        element: 'Interior',
        level: 'Novice',
        section: 'A',
        classStatus: 'upcoming',
      },
    ] as never);

    const second = renderHook(() => useAtShowClassList('show-1'), { wrapper: wrapper(client) });
    await waitFor(() => expect(second.result.current.groups[0]?.classes).toHaveLength(2));
    second.unmount();
  });
});
