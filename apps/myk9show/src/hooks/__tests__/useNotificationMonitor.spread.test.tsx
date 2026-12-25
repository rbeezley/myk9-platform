import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import type {
  ShowChangeListener,
  ShowChangeStatus,
  ShowChangeStatusListener,
} from '@/features/show-live-sync/showChangeSignal';
import {
  resetShowNudgeGate,
  setShowNudgeRandom,
  scheduleShowNudge,
} from '@/features/show-live-sync/showNudgeGate';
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
  roles: ['exhibitor'] as string[],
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
let currentStatus: ShowChangeStatus | undefined;

vi.mock('@/features/show-live-sync/showChangeSignal', () => ({
  subscribeToShowChanges: vi.fn(
    (_showId: string, listener: ShowChangeListener, status?: ShowChangeStatusListener) => {
      // The monitor registers the real listener; the channel hook a no-op with a status listener.
      if (status) {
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
  useAuthContext: () => ({
    userWithRoles: { databaseUserId: 'user-1', id: 'auth-user-1' },
    getUserRoles: () => mocks.roles,
  }),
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

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const classesWithShow = (overrides: Record<string, unknown> = {}) => [
  { ...classRow(overrides), trial: { show_id: 'show-1' } },
];

function viewLookups(): string[][] {
  return mocks.from.mock.results
    .map((r, i) => ({ r, name: mocks.from.mock.calls[i][0] }))
    .filter(({ name }) => name === 'view_authenticated_entry_results')
    .map(({ r }) => ((r.value.inArgs ?? []) as Array<[string, unknown]>).map(([col]) => col));
}

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10);
  });
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

// MYK9-3334: a score signal must not make every device read at t+400 ms.
describe('useNotificationMonitor request spread (MYK9-3334)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetShowNudgeGate();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    changeListener = undefined;
    currentStatus = 'SUBSCRIBED';
    mocks.dogs = [{ id: 'dog-1' }];
    mocks.online = true;
    mocks.preferences.enabled = true;
    mocks.tables.classes = classesWithShow();
    mocks.tables.view_authenticated_entry_results = [entry({ check_in_status: 'no-status' })];
    mocks.from.mockImplementation((table: keyof typeof mocks.tables) => {
      const inArgs: Array<[string, unknown]> = [];
      const chain: Record<string, unknown> = {
        inArgs,
        select: () => chain,
        eq: () => chain,
        in: (col: string, vals: unknown) => {
          inArgs.push([col, vals]);
          return chain;
        },
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve({
            data:
              table === 'view_authenticated_entry_results' &&
              inArgs.some(([col]) => col === 'class_id')
                ? []
                : mocks.tables[table],
            error: null,
          }).then(resolve, reject),
      };
      return chain;
    });
  });

  afterEach(() => {
    resetShowNudgeGate();
    vi.useRealTimers();
  });

  /** Mount, send one signal, and return the lookups made so far. */
  async function mountAndSignal(unit: number, signalClass: string, roles = ['exhibitor']) {
    mocks.roles = roles;
    setShowNudgeRandom(() => unit);
    renderHook(() => useNotificationMonitor(), { wrapper });
    await flush();
    const before = viewLookups().length;
    await act(async () => {
      changeListener?.({ table: 'entries', classIds: [signalClass] });
    });
    return before;
  }

  // The wait is 400 ms plus floor(unit * width): 10 s wide for an exhibitor, 3 s for staff.
  it.each([
    [0.1, 1_400],
    [0.5, 5_400],
    [0.9, 9_400],
  ])(
    "an unwatched class is probed only at this exhibitor device's time (unit %s)",
    async (unit, at) => {
      const before = await mountAndSignal(unit, 'class-other');
      await advance(at - 1);
      expect(viewLookups()).toHaveLength(before);
      await advance(1);
      expect(viewLookups()).toHaveLength(before + 1);
    }
  );

  it("a watched class is read at this device's time, not at t+400 ms", async () => {
    const before = await mountAndSignal(0.5, 'class-1');
    await advance(5_399);
    expect(viewLookups()).toHaveLength(before);
    await advance(1);
    expect(viewLookups().length).toBeGreaterThan(before);
  });

  it('the highest role sets the width, so a secretary who is also an exhibitor stays tight', async () => {
    const before = await mountAndSignal(0.5, 'class-other', ['exhibitor', 'secretary']);
    await advance(1_899);
    expect(viewLookups()).toHaveLength(before);
    await advance(1);
    expect(viewLookups()).toHaveLength(before + 1);
  });

  it('does not change the width the gate gives its own callers', async () => {
    await mountAndSignal(0.5, 'class-other');
    // A staff caller of the gate itself (the default width) still fires at 3 s * 0.5.
    const fire = vi.fn();
    scheduleShowNudge('show-gate', new Set(['entries']), fire);
    await advance(1_499);
    expect(fire).not.toHaveBeenCalled();
    await advance(1);
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it('staff keep the tight 3 s spread', async () => {
    const before = await mountAndSignal(0.5, 'class-other', ['secretary']);
    await advance(1_899);
    expect(viewLookups()).toHaveLength(before);
    await advance(1);
    expect(viewLookups()).toHaveLength(before + 1);
  });

  it('one wait covers a burst: later signals do not push the read back', async () => {
    const before = await mountAndSignal(0.5, 'class-other');
    for (let i = 0; i < 8; i += 1) {
      await advance(500);
      await act(async () => {
        changeListener?.({ table: 'entries', classIds: ['class-other'] });
      });
    }
    // The last signal came at 4 s; the read is still due 5.4 s after the first, once, for all.
    await advance(1_399);
    expect(viewLookups()).toHaveLength(before);
    await advance(1);
    expect(viewLookups()).toHaveLength(before + 1);
    // Nothing else was scheduled by the follow-up signals.
    await advance(10_000);
    expect(viewLookups()).toHaveLength(before + 1);
  });
});
