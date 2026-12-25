import { RECONNECT_REJOIN_JITTER_MS } from '@/features/show-live-sync/reconnectJitter';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import type {
  ShowChangeListener,
  ShowChangeStatus,
  ShowChangeStatusListener,
} from '@/features/show-live-sync/showChangeSignal';
import { subscribeToShowChanges } from '@/features/show-live-sync/showChangeSignal';
import { resetShowNudgeGate, setShowNudgeRandom } from '@/features/show-live-sync/showNudgeGate';
import { useNotificationMonitor } from '../useNotificationMonitor';
import { classRow, entry } from './notificationMonitorFixtures';

// MYK9-1306: the monitor polls only with a watch set, and never while every show
// channel is subscribed.
// The real useQuery and useShowChannelsLive run here; only the I/O is mocked.

const mocks = vi.hoisted(() => ({
  deliver: vi.fn(),
  from: vi.fn(),
  dogs: [{ id: 'dog-1' }] as Array<{ id: string }>,
  online: true,
  tables: {
    classes: [] as unknown[],
    view_authenticated_entry_results: [] as unknown[],
  },
  preferences: {
    enabled: true,
    leadDogs: 3,
    soundEnabled: true,
    voiceEnabled: false,
    vibrationEnabled: true,
    pushEnabled: false,
  },
}));

let changeListener: ShowChangeListener | undefined;
let statusListener: ShowChangeStatusListener | undefined;
let currentStatus: ShowChangeStatus | undefined;

vi.mock('@/features/show-live-sync/showChangeSignal', () => ({
  subscribeToShowChanges: vi.fn(
    (_showId: string, listener: ShowChangeListener, status?: ShowChangeStatusListener) => {
      // The monitor registers the real listener; the channel hook a no-op with a status listener.
      if (status) {
        statusListener = status;
        if (currentStatus) status(currentStatus);
      } else {
        changeListener = listener;
      }
      return vi.fn();
    }
  ),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: mocks.from,
    functions: { invoke: vi.fn() },
  },
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => mocks.online }));
vi.mock('@/hooks/useNotificationDelivery', () => ({
  useNotificationDelivery: () => ({ deliver: mocks.deliver }),
}));
vi.mock('@/store/notificationStore', () => ({
  useNotificationStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ preferences: mocks.preferences }),
}));
vi.mock('@/hooks/queries/useShowDayData', () => ({
  useShowDayData: () => ({ activeShows: [{ showId: 'show-1' }] }),
}));
vi.mock('@/store/showStore', () => ({
  useShowStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ selectedShowId: null }),
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ userWithRoles: { databaseUserId: 'user-1', id: 'auth-user-1' } }),
}));
vi.mock('@/hooks/queries/useDogsDatabase', () => ({
  useDogsByOwnerQuery: () => ({ data: mocks.dogs }),
}));
vi.mock('@/features/at-show/dogFavoritesSync', () => ({
  useFavoriteArmbandsByShow: () => new Map<string, ReadonlySet<number>>(),
}));
vi.mock('@/utils/conflictDetection', () => ({
  STORED_CLASS_IN_PROGRESS: 'in_progress',
  detectConflicts: vi.fn(() => []),
}));
vi.mock('@/hooks/queries/selfCheckinBatch', () => ({
  createSelfCheckinBatchLoader: () => () => Promise.resolve(true),
}));

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const classesWithShow = (overrides: Record<string, unknown> = {}) => [
  { ...classRow(overrides), trial: { show_id: 'show-1' } },
];

function setServer(classOverrides: Record<string, unknown> = {}) {
  mocks.tables.classes = classesWithShow(classOverrides);
  mocks.tables.view_authenticated_entry_results = [entry({ check_in_status: 'no-status' })];
}

function fromCalls(table: string): number {
  return mocks.from.mock.calls.filter(([name]) => name === table).length;
}

function deliveredTypes(): string[] {
  return mocks.deliver.mock.calls.map(([payload]) => (payload as { type: string }).type);
}

async function flush() {
  await act(async () => {
    // react-query notifies observers on a 0 ms timer queued by the fetch that just resolved.
    await vi.advanceTimersByTimeAsync(10);
  });
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await flush();
}

async function broadcast() {
  await act(async () => {
    changeListener?.({ table: 'classes' });
    await vi.advanceTimersByTimeAsync(400);
  });
}

describe('useNotificationMonitor polling (MYK9-1306)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    // MYK9-3334: the monitor waits out this device's spread; these timings assume none.
    resetShowNudgeGate();
    setShowNudgeRandom(() => 0);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    changeListener = undefined;
    statusListener = undefined;
    currentStatus = undefined;
    mocks.dogs = [{ id: 'dog-1' }];
    mocks.online = true;
    mocks.preferences.enabled = true;
    mocks.from.mockImplementation((table: keyof typeof mocks.tables) => {
      const result = { data: mocks.tables[table], error: null };
      // Filters chain (MYK9-3267 adds a second one); awaiting any link resolves the table.
      const chain: Record<string, unknown> = {
        select: () => chain,
        in: () => chain,
        eq: () => chain,
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve(result).then(resolve, reject),
      };
      return chain;
    });
    setServer();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('never queries with an empty watch set', async () => {
    mocks.dogs = [];
    renderHook(() => useNotificationMonitor(), { wrapper });
    await flush();
    await advance(61_000);

    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('does not poll while the channel is SUBSCRIBED, yet a broadcast still alerts', async () => {
    currentStatus = 'SUBSCRIBED';
    renderHook(() => useNotificationMonitor(), { wrapper });
    await flush();
    expect(fromCalls('classes')).toBe(1);

    await advance(95_000);
    expect(fromCalls('classes')).toBe(1);

    setServer({ status: 'in_progress' });
    await broadcast();
    expect(fromCalls('classes')).toBe(2);
    expect(deliveredTypes()).toContain('class_starting');
  });

  it('keeps polling every 30 s while the channel is CLOSED and still alerts', async () => {
    currentStatus = 'CLOSED';
    renderHook(() => useNotificationMonitor(), { wrapper });
    await flush();
    expect(fromCalls('classes')).toBe(1);

    setServer({ status: 'in_progress' });
    await advance(30_000);
    expect(fromCalls('classes')).toBe(2);
    expect(deliveredTypes()).toContain('class_starting');
  });

  it('polls while offline even if the channel last reported SUBSCRIBED', async () => {
    currentStatus = 'SUBSCRIBED';
    mocks.online = false;
    renderHook(() => useNotificationMonitor(), { wrapper });
    await flush();

    await advance(30_000);
    expect(fromCalls('classes')).toBe(2);
  });

  it('resumes polling when a subscribed channel drops', async () => {
    currentStatus = 'SUBSCRIBED';
    renderHook(() => useNotificationMonitor(), { wrapper });
    await flush();
    await advance(95_000);
    expect(fromCalls('classes')).toBe(1);

    await act(async () => {
      statusListener?.('TIMED_OUT');
    });
    await advance(30_000);
    expect(fromCalls('classes')).toBe(2);
  });

  it('refetches once when a channel returns to SUBSCRIBED after a gap', async () => {
    currentStatus = 'CLOSED';
    renderHook(() => useNotificationMonitor(), { wrapper });
    await flush();
    expect(fromCalls('classes')).toBe(1);

    setServer({ status: 'in_progress' });
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    await act(async () => {
      statusListener?.('SUBSCRIBED');
    });
    // MYK9-3340: not at once; every device in the show rejoins together.
    // `advance` flushes 10 ms more than it is asked for.
    await advance(RECONNECT_REJOIN_JITTER_MS / 2 - 11);
    expect(fromCalls('classes')).toBe(1);
    await advance(1);

    expect(fromCalls('classes')).toBe(2);
    expect(deliveredTypes()).toContain('class_starting');
  });

  it('opens no channel when notifications are off', async () => {
    mocks.preferences.enabled = false;
    renderHook(() => useNotificationMonitor(), { wrapper });
    await flush();

    expect(subscribeToShowChanges).not.toHaveBeenCalled();
    mocks.preferences.enabled = true;
  });

  it('takes a silent baseline after the watch set goes empty and non-empty again', async () => {
    currentStatus = 'CLOSED';
    const { rerender } = renderHook(() => useNotificationMonitor(), { wrapper });
    await flush();

    mocks.dogs = [];
    rerender();
    await flush();
    setServer({ status: 'in_progress' });
    mocks.dogs = [{ id: 'dog-1' }];
    rerender();
    await flush();
    await advance(1_000);
    expect(deliveredTypes()).toEqual([]);

    setServer({ status: 'in_progress', results_released_at: '2026-06-19T16:00:00.000Z' });
    await advance(30_000);
    expect(deliveredTypes()).toContain('results_posted');
  });

  describe('narrow reads on a live signal (MYK9-3205)', () => {
    let failReads = false;
    const inCalls = (table: string) => {
      const out: Array<[string, unknown]> = [];
      mocks.from.mock.results.forEach((r, i) => {
        if (mocks.from.mock.calls[i][0] === table) out.push(...(r.value.inArgs ?? []));
      });
      return out;
    };

    // MYK9-3267: a full read of a show begins by looking up the watched classes (a show_id read).
    const inValues = (table: string, col: string) =>
      inCalls(table)
        .filter(([name]) => name === col)
        .map(([, values]) => values);
    // Each look-up on the view, as the filter columns it used: a full read of a show filters by show
    // only; a probe of named classes (MYK9-3267) filters by show and class.
    const viewLookups = () =>
      mocks.from.mock.results
        .filter((_, i) => mocks.from.mock.calls[i][0] === 'view_authenticated_entry_results')
        .map(r => ((r.value.inArgs ?? []) as Array<[string, unknown]>).map(([col]) => col))
        .filter(cols => cols.includes('show_id'));
    const showReads = () => viewLookups().filter(cols => !cols.includes('class_id')).length;
    const probes = () => viewLookups().filter(cols => cols.includes('class_id')).length;

    beforeEach(() => {
      mocks.from.mockImplementation((table: keyof typeof mocks.tables) => {
        const inArgs: Array<[string, unknown]> = [];
        // Like the server, a class_id filter keeps only the rows in those classes.
        const rows = () => {
          const wanted = inArgs.find(([col]) => col === 'class_id')?.[1] as string[] | undefined;
          const all = mocks.tables[table] as Array<{ class_id?: string }>;
          return wanted && table === 'view_authenticated_entry_results'
            ? all.filter(row => row.class_id && wanted.includes(row.class_id))
            : all;
        };
        const settle = () =>
          Promise.resolve(
            failReads
              ? { data: null, error: { message: 'offline' } }
              : { data: rows(), error: null }
          );
        const chain: Record<string, unknown> = {
          inArgs,
          select: () => chain,
          eq: () => chain,
          in: (col: string, vals: unknown) => {
            inArgs.push([col, vals]);
            return chain;
          },
          then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
            settle().then(resolve, reject),
        };
        return chain;
      });
      currentStatus = 'SUBSCRIBED';
      failReads = false;
    });

    it('rereads only the named class, not every class of the show', async () => {
      renderHook(() => useNotificationMonitor(), { wrapper });
      await flush();
      expect(inValues('classes', 'id')).toEqual([['class-1']]);
      expect(showReads()).toBe(1);

      setServer({ status: 'in_progress' });
      await act(async () => {
        changeListener?.({ table: 'entries', classIds: ['class-1'] });
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(inValues('classes', 'id')).toEqual([['class-1'], ['class-1']]);
      expect(inValues('view_authenticated_entry_results', 'class_id')[1]).toEqual(['class-1']);
      expect(showReads()).toBe(1);
      expect(deliveredTypes()).toContain('class_starting');
    });

    it('ignores paperwork changes', async () => {
      renderHook(() => useNotificationMonitor(), { wrapper });
      await flush();
      await act(async () => {
        changeListener?.({ table: 'paperwork_prints' });
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(fromCalls('classes')).toBe(1);
    });

    it('rereads the whole show for a class that moved or was deleted', async () => {
      renderHook(() => useNotificationMonitor(), { wrapper });
      await flush();
      await act(async () => {
        changeListener?.({ table: 'classes', id: 'class-1' });
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(showReads()).toBe(2);
      expect(inValues('classes', 'id')).toHaveLength(2);
    });

    it('coalesces a burst of scoped signals into one read of the union', async () => {
      mocks.tables.classes = [...classesWithShow(), ...classesWithShow({ id: 'class-2' })];
      mocks.tables.view_authenticated_entry_results = [
        entry({ check_in_status: 'no-status' }),
        entry({ id: 'e2', class_id: 'class-2', dog_id: 'dog-2' }),
      ];
      renderHook(() => useNotificationMonitor(), { wrapper });
      await flush();
      await act(async () => {
        changeListener?.({ table: 'entries', classIds: ['class-1'] });
        changeListener?.({ table: 'entries', classIds: ['class-2'] });
        changeListener?.({ table: 'entries', classIds: ['class-1'] });
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(inValues('classes', 'id')).toHaveLength(2);
      expect(inValues('classes', 'id')[1]).toEqual(['class-1', 'class-2']);
      expect(inValues('view_authenticated_entry_results', 'class_id')).toHaveLength(2);
      expect(showReads()).toBe(1);
    });

    it('reads nothing for a signal that arrives while the tab is hidden and away', async () => {
      renderHook(() => useNotificationMonitor(), { wrapper });
      await flush();
      let visibility: DocumentVisibilityState = 'hidden';
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => visibility,
      });
      try {
        await act(async () => {
          document.dispatchEvent(new Event('visibilitychange'));
          changeListener?.({ table: 'entries', classIds: ['class-1'] });
          await vi.advanceTimersByTimeAsync(400);
        });
        expect(fromCalls('classes')).toBe(1);

        // Back in view: the resume read is the whole baseline, and a scoped signal after an
        // away period never replaces it.
        visibility = 'visible';
        await act(async () => {
          document.dispatchEvent(new Event('visibilitychange'));
          await vi.advanceTimersByTimeAsync(10);
        });
        expect(showReads()).toBe(2);
      } finally {
        delete (document as { visibilityState?: unknown }).visibilityState;
      }
    });

    it('reads nothing for a class the user does not watch (MYK9-3267)', async () => {
      renderHook(() => useNotificationMonitor(), { wrapper });
      await flush();
      await act(async () => {
        changeListener?.({ table: 'entries', classIds: ['class-other'] });
        await vi.advanceTimersByTimeAsync(400);
      });
      // One look-up inside that class finds no watched dog; no show, class or entry read follows.
      expect(probes()).toBe(1);
      expect(showReads()).toBe(1);
      expect(fromCalls('classes')).toBe(1);
    });

    it('reads the show when a class the monitor lacks now holds a watched dog, without alerting (MYK9-3267)', async () => {
      renderHook(() => useNotificationMonitor(), { wrapper });
      await flush();
      const started = {
        id: 'class-new',
        status: 'in_progress',
        results_released_at: '2026-06-19T16:00:00.000Z',
      };
      mocks.tables.classes = [...classesWithShow(), ...classesWithShow(started)];
      mocks.tables.view_authenticated_entry_results = [
        entry({ check_in_status: 'no-status' }),
        entry({ id: 'e-new', class_id: 'class-new', check_in_status: 'no-status' }),
      ];
      await act(async () => {
        changeListener?.({ table: 'entries', classIds: ['class-new'] });
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(probes()).toBe(1);
      expect(showReads()).toBe(2);
      expect(inValues('classes', 'id').at(-1)).toEqual(['class-1', 'class-new']);
      // The class was already running and released when first seen: a baseline, not an alert.
      expect(deliveredTypes()).toEqual([]);
    });

    it('asks once for a burst of signals about classes the monitor lacks (MYK9-3267)', async () => {
      renderHook(() => useNotificationMonitor(), { wrapper });
      await flush();
      await act(async () => {
        changeListener?.({ table: 'entries', classIds: ['class-x'] });
        changeListener?.({ table: 'entries', classIds: ['class-y'] });
        changeListener?.({ table: 'entries', classIds: ['class-x'] });
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(probes()).toBe(1);
      const probed = inValues('view_authenticated_entry_results', 'class_id').at(-1);
      expect(probed).toEqual(['class-x', 'class-y']);
    });

    it('does not look for watched dogs when a class row changes or the tab is away (MYK9-3267)', async () => {
      renderHook(() => useNotificationMonitor(), { wrapper });
      await flush();
      await act(async () => {
        changeListener?.({ table: 'classes', classIds: ['class-x'] });
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(probes()).toBe(0);

      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
      try {
        await act(async () => {
          document.dispatchEvent(new Event('visibilitychange'));
          changeListener?.({ table: 'entries', classIds: ['class-x'] });
          await vi.advanceTimersByTimeAsync(400);
        });
        expect(probes()).toBe(0);
      } finally {
        delete (document as { visibilityState?: unknown }).visibilityState;
      }
    });

    it('reads the watched classes of an added dog as a silent baseline (MYK9-3267)', async () => {
      const { rerender } = renderHook(() => useNotificationMonitor(), { wrapper });
      await flush();
      expect(inValues('view_authenticated_entry_results', 'dog_id')).toEqual([['dog-1']]);

      const running = { id: 'class-2', status: 'in_progress' };
      mocks.tables.classes = [...classesWithShow(), ...classesWithShow(running)];
      mocks.tables.view_authenticated_entry_results = [
        entry({ check_in_status: 'no-status' }),
        entry({ id: 'e2', class_id: 'class-2', dog_id: 'dog-2', check_in_status: 'no-status' }),
      ];
      mocks.dogs = [{ id: 'dog-1' }, { id: 'dog-2' }];
      rerender();
      await flush();

      expect(inValues('view_authenticated_entry_results', 'dog_id').at(-1)).toEqual([
        'dog-1',
        'dog-2',
      ]);
      expect(inValues('classes', 'id').at(-1)).toEqual(['class-1', 'class-2']);
      expect(showReads()).toBe(2);
      expect(deliveredTypes()).toEqual([]);
    });

    it('keeps reading in full after a failed resume until a full read succeeds', async () => {
      renderHook(() => useNotificationMonitor(), { wrapper });
      await flush();
      let visibility: DocumentVisibilityState = 'hidden';
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => visibility,
      });
      try {
        await act(async () => {
          document.dispatchEvent(new Event('visibilitychange'));
          await vi.advanceTimersByTimeAsync(10);
        });
        failReads = true;
        visibility = 'visible';
        await act(async () => {
          document.dispatchEvent(new Event('visibilitychange'));
          await vi.advanceTimersByTimeAsync(10);
        });
        failReads = false;
        const before = showReads();
        await act(async () => {
          changeListener?.({ table: 'entries', classIds: ['class-1'] });
          await vi.advanceTimersByTimeAsync(400);
        });
        expect(showReads()).toBe(before + 1);
      } finally {
        delete (document as { visibilityState?: unknown }).visibilityState;
      }
    });

    it('reads in full after a failed full read that resolves with cached data', async () => {
      renderHook(() => useNotificationMonitor(), { wrapper });
      await flush();
      failReads = true;
      await act(async () => {
        changeListener?.({ table: 'entries' });
        await vi.advanceTimersByTimeAsync(400);
      });
      failReads = false;
      const before = showReads();
      await act(async () => {
        changeListener?.({ table: 'entries', classIds: ['class-1'] });
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(showReads()).toBe(before + 1);
    });

    it('reads in full after a failed narrow read', async () => {
      renderHook(() => useNotificationMonitor(), { wrapper });
      await flush();
      failReads = true;
      await act(async () => {
        changeListener?.({ table: 'entries', classIds: ['class-1'] });
        await vi.advanceTimersByTimeAsync(400);
      });
      failReads = false;
      const before = showReads();
      await act(async () => {
        changeListener?.({ table: 'entries', classIds: ['class-1'] });
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(showReads()).toBe(before + 1);
    });

    it('keeps the query cache as new as the narrow read', async () => {
      renderHook(() => useNotificationMonitor(), { wrapper });
      await flush();
      setServer({ status: 'in_progress' });
      await act(async () => {
        changeListener?.({ table: 'entries', classIds: ['class-1'] });
        await vi.advanceTimersByTimeAsync(400);
      });
      const cached = client.getQueryData<{ classes: Array<{ status: string }> }>([
        'notification-monitor',
        'entries',
        ['show-1'],
      ]);
      expect(cached?.classes[0].status).toBe('in_progress');
    });

    it('stays silent about what happened while notifications were off, even if the re-enable read fails', async () => {
      const { rerender } = renderHook(() => useNotificationMonitor(), { wrapper });
      await flush();
      mocks.dogs = [];
      rerender();
      await flush();
      setServer({ status: 'in_progress' });
      failReads = true;
      mocks.dogs = [{ id: 'dog-1' }];
      rerender();
      await flush();
      failReads = false;
      await act(async () => {
        changeListener?.({ table: 'entries' });
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(deliveredTypes()).toEqual([]);
    });
  });
});
