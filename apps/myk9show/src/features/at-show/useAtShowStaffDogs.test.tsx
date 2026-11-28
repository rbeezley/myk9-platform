import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const getEntriesByShow = vi.hoisted(() => vi.fn());
const classState = vi.hoisted(() => ({
  error: null as Error | null,
  refresh: vi.fn(),
  groups: [] as unknown[],
  available: true,
  syncGate: null as Promise<unknown> | null,
  syncCalls: [] as unknown[][],
  settled: [] as Array<() => void>,
  realtime: null as null | {
    showId: string | undefined;
    classIds: readonly string[];
    refresh: (force?: boolean) => Promise<void>;
  },
}));
vi.mock('@/hooks/useReplicationSync', () => ({
  useReplicationSync: () => ({ status: { isSyncing: false, lastSyncAt: null } }),
}));
vi.mock('./atShowDataAdapter', async importOriginal => ({
  ...(await importOriginal<typeof import('./atShowDataAdapter')>()),
  syncAtShowData: (...args: unknown[]) => {
    classState.syncCalls.push(args);
    return classState.syncGate ?? Promise.resolve();
  },
  subscribeAtShowSyncSettled: (_showId: string, listener: () => void) => {
    classState.settled.push(listener);
    return () => {
      classState.settled = classState.settled.filter(l => l !== listener);
    };
  },
}));
vi.mock('./useAtShowRealtimeRefresh', () => ({
  useAtShowRealtimeRefresh: (
    showId: string | undefined,
    classIds: readonly string[],
    refresh: (force?: boolean) => Promise<void>
  ) => {
    classState.realtime = { showId, classIds, refresh };
  },
}));
vi.mock('@/services/replication', () => ({
  replicatedEntriesTable: { getEntriesByShow, subscribe: vi.fn(() => vi.fn()) },
  replicatedArmbandsTable: { getByShow: vi.fn(async () => []), subscribe: vi.fn(() => vi.fn()) },
}));
const structureState = vi.hoisted(() => ({ onDevice: true }));
vi.mock('./atShowClassListAdapter', async importOriginal => ({
  ...(await importOriginal<typeof import('./atShowClassListAdapter')>()),
  isAtShowStructureOnDevice: async () => structureState.onDevice,
}));
vi.mock('@/services/replication/entriesShowSyncState', () => ({
  hasShowEntriesSynced: async () => classState.available,
}));
vi.mock('./useAtShowClassList', () => ({
  useAtShowClassList: () => ({
    groups: classState.groups,
    organization: 'AKC',
    showName: 'Spring',
    isLoading: false,
    entryCountsAvailable: classState.available,
    error: classState.error,
    refresh: classState.refresh,
  }),
}));

import { useAtShowStaffDogs } from './useAtShowStaffDogs';
import { replicatedEntriesTable } from '@/services/replication';

describe('useAtShowStaffDogs', () => {
  // The offline test spies navigator.onLine; under --sequence.shuffle it must not
  // leak into whichever test runs next.
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds the dog list from the replica while the device is offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    getEntriesByShow.mockResolvedValue([
      { id: 'e1', dogId: 'd1', armband: '5', dogCallName: 'Zip', classId: 'c1' },
    ]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useAtShowStaffDogs('s1'), { wrapper });
    await waitFor(() => expect(result.current.dogs).toHaveLength(1));
    expect(result.current.dogs[0]?.dogName).toBe('Zip');
    expect(getEntriesByShow).toHaveBeenCalledWith('s1');
  });

  it('reports a class-list failure and retries the class reads too', async () => {
    classState.error = new Error('classes');
    getEntriesByShow.mockResolvedValue([]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useAtShowStaffDogs('s1'), { wrapper });
    expect(result.current.loadFailed).toBe(true);
    result.current.onRetry();
    expect(classState.refresh).toHaveBeenCalled();
    classState.error = null;
  });

  it('the one Try again runs the forced full sync, then re-reads (MYK9-2507)', async () => {
    getEntriesByShow.mockResolvedValue([]);
    classState.syncCalls = [];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useAtShowStaffDogs('s1'), { wrapper });
    await waitFor(() => expect(getEntriesByShow).toHaveBeenCalled());
    const readsBefore = getEntriesByShow.mock.calls.length;

    result.current.onRetry();

    await waitFor(() =>
      expect(classState.syncCalls).toContainEqual(['s1', { forceFullSync: true }])
    );
    await waitFor(() => expect(getEntriesByShow.mock.calls.length).toBeGreaterThan(readsBefore));
  });

  it('Try again re-reads the local replica before the forced sync finishes (MYK9-2507)', async () => {
    getEntriesByShow.mockResolvedValue([]);
    classState.syncCalls = [];
    classState.syncGate = null;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useAtShowStaffDogs('s1'), { wrapper });
    await waitFor(() => expect(getEntriesByShow).toHaveBeenCalled());
    // Let mount hydration finish first, so nothing but the retry waits on the gate.
    await waitFor(() => expect(classState.syncCalls.length).toBeGreaterThan(0));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => {
      await Promise.resolve();
    });
    classState.syncCalls = [];
    let finishSync: () => void = () => undefined;
    classState.syncGate = new Promise<void>(resolve => {
      finishSync = resolve;
    });
    const readsBefore = getEntriesByShow.mock.calls.length;

    result.current.onRetry();

    // The sync is still pending, yet the local read already ran again.
    await waitFor(() => expect(getEntriesByShow.mock.calls.length).toBe(readsBefore + 1));
    expect(classState.syncCalls).toEqual([['s1', { forceFullSync: true }]]);
    const readsWhileSyncing = getEntriesByShow.mock.calls.length;

    finishSync();
    classState.syncGate = null;
    await waitFor(() =>
      expect(getEntriesByShow.mock.calls.length).toBeGreaterThan(readsWhileSyncing)
    );
  });

  it('maps both sections of a Novice A/B pair to the combined route ids', async () => {
    const section = (id: string, sectionName: string) => ({
      id,
      element: 'Container',
      level: 'Novice',
      section: sectionName,
      class_name: `Container Novice ${sectionName}`,
      class_order: 1,
      judge_name: 'J',
      entry_count: 1,
      completed_count: 0,
      class_status: 'no-status',
      is_favorite: false,
      dogs: [],
    });
    classState.groups = [
      {
        trial: { id: 't1' },
        classes: [section('ca', 'A'), section('cb', 'B')],
        nextUpByClassId: new Map(),
      },
    ];
    getEntriesByShow.mockResolvedValue([
      { id: 'e1', dogId: 'd1', armband: '5', dogCallName: 'Zip', classId: 'ca' },
    ]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useAtShowStaffDogs('s1'), { wrapper });
    await waitFor(() => expect(result.current.dogs).toHaveLength(1));
    expect(result.current.dogs[0]?.entries[0]?.routeClassIds).toEqual(['ca', 'cb']);
    classState.groups = [];
  });

  it('reports an incomplete replica until the show scope has a completed sync', async () => {
    classState.syncGate = Promise.resolve({ success: false });
    classState.available = false;
    getEntriesByShow.mockResolvedValue([]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useAtShowStaffDogs('s1'), { wrapper });
    await waitFor(() => expect(result.current.dogs).toEqual([]));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(result.current.isComplete).toBe(false);
    classState.syncGate = null;
    classState.available = true;
  });

  it('reports an incomplete replica when the entries synced but the classes did not (MYK9-1538)', async () => {
    classState.syncGate = Promise.resolve({ success: false });
    structureState.onDevice = false;
    getEntriesByShow.mockResolvedValue([]);
    const { result } = setup();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isComplete).toBe(false);
    classState.syncGate = null;
    structureState.onDevice = true;
  });

  it('reports a complete replica when the entries, trials and classes all synced', async () => {
    getEntriesByShow.mockResolvedValue([]);
    const { result } = setup();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isComplete).toBe(true);
  });

  describe('cold offline reload (MYK9-1509)', () => {
    // The show sync waits on the dead connection instead of rejecting.
    function hangSync() {
      classState.syncGate = new Promise<void>(() => {});
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    }

    afterEach(() => {
      classState.syncGate = null;
      classState.available = true;
      vi.restoreAllMocks();
    });

    it('stops loading and lists the cached dogs of a saved show', async () => {
      hangSync();
      getEntriesByShow.mockResolvedValue([
        { id: 'e1', dogId: 'd1', armband: '5', dogCallName: 'Willow', classId: 'c1' },
      ]);
      const { result } = setup();
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.dogs.map(dog => dog.dogName)).toEqual(['Willow']);
      expect(result.current.isComplete).toBe(true);
    });

    it('stops loading and reports an incomplete list for a never-saved show', async () => {
      hangSync();
      classState.available = false;
      getEntriesByShow.mockResolvedValue([]);
      const { result } = setup();
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.dogs).toEqual([]);
      expect(result.current.isComplete).toBe(false);
    });
  });

  function setup() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return renderHook(() => useAtShowStaffDogs('s1'), { wrapper });
  }

  it('re-reads the entries when the entries replica changes locally (a Discard, MYK9-1922)', async () => {
    getEntriesByShow.mockResolvedValue([
      { id: 'e1', dogId: 'd1', armband: '5', dogCallName: 'Zip', classId: 'c1' },
    ]);
    const { result } = setup();
    await waitFor(() => expect(result.current.dogs.map(d => d.dogName)).toEqual(['Zip']));
    const listener = vi.mocked(replicatedEntriesTable.subscribe).mock.calls.at(-1)?.[0] as
      (() => void) | undefined;
    expect(listener).toBeTypeOf('function');
    getEntriesByShow.mockResolvedValue([
      { id: 'e1', dogId: 'd1', armband: '5', dogCallName: 'Zap', classId: 'c1' },
    ]);
    act(() => listener?.());
    await waitFor(() => expect(result.current.dogs.map(d => d.dogName)).toEqual(['Zap']));
  });

  it('re-reads the entries when a show-change signal or foreground refresh fires', async () => {
    classState.groups = [
      { trial: { id: 't1' }, classes: [{ id: 'c9' }], nextUpByClassId: new Map() },
    ];
    getEntriesByShow.mockResolvedValue([]);
    const { result } = setup();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(classState.realtime?.showId).toBe('s1');
    expect(classState.realtime?.classIds).toEqual(['c9']);
    getEntriesByShow.mockResolvedValue([
      { id: 'e2', dogId: 'd2', armband: '7', dogCallName: 'Bo', classId: 'c9' },
    ]);
    await act(async () => {
      await classState.realtime?.refresh(false);
    });
    await waitFor(() => expect(result.current.dogs.map(d => d.dogName)).toEqual(['Bo']));
    classState.groups = [];
  });

  it('shows loading, not the partial notice, until the first hydration settles, then re-reads the marker', async () => {
    let release = () => {};
    classState.syncGate = new Promise<void>(resolve => {
      release = resolve;
    });
    classState.available = false;
    getEntriesByShow.mockResolvedValue([]);
    const { result } = setup();
    await waitFor(() => expect(result.current.dogs).toEqual([]));
    expect(result.current.isLoading).toBe(true);
    expect(result.current.isComplete).toBe(true);
    classState.available = true;
    await act(async () => {
      release();
      await classState.syncGate;
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isComplete).toBe(true);
    classState.syncGate = null;
  });

  it('keeps the partial notice when hydration settles without a completed sync', async () => {
    classState.syncGate = Promise.resolve({ success: false });
    classState.available = false;
    getEntriesByShow.mockResolvedValue([]);
    const { result } = setup();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isComplete).toBe(false);
    classState.syncGate = null;
    classState.available = true;
  });

  it('flips to incomplete when a later sync adds a trial whose classes fail (MYK9-1560)', async () => {
    getEntriesByShow.mockResolvedValue([]);
    const { result } = setup();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isComplete).toBe(true);

    structureState.onDevice = false;
    await act(async () => {
      classState.settled.forEach(listener => listener());
    });
    await waitFor(() => expect(result.current.isComplete).toBe(false));
    structureState.onDevice = true;
  });
});
