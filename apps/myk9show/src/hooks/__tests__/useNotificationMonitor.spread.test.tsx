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
import {
  resetShowNudgeGate,
  setShowNudgeRandom,
  setShowNudgeSpread,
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
vi.mock('@/utils/conflictDetection', () => ({ detectConflicts: vi.fn(() => []) }));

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
    statusListener = undefined;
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

  async function mountAndSignal(unit: number, signalClass: string) {
    setShowNudgeRandom(() => unit);
    setShowNudgeSpread('exhibitor');
    renderHook(() => useNotificationMonitor(), { wrapper });
    await flush();
    const before = viewLookups().length;
    await act(async () => {
      changeListener?.({ table: 'entries', classIds: [signalClass] });
    });
    return before;
  }

  it("makes no read for an unwatched class at t+400 ms, only at this device's own time", async () => {
    const before = await mountAndSignal(0.5, 'class-other');
    await advance(400);
    expect(viewLookups()).toHaveLength(before);
    // 0.5 of the 10 s exhibitor spread, plus the 400 ms wait.
    await advance(5_000);
    expect(viewLookups()).toHaveLength(before + 1);
  });

  it('spreads two devices: the one drawn later reads later', async () => {
    const early = await mountAndSignal(0.1, 'class-1');
    await advance(1_500);
    expect(viewLookups().length).toBeGreaterThan(early);
  });

  it('holds a watched-class read for the spread too', async () => {
    const before = await mountAndSignal(0.9, 'class-1');
    await advance(400);
    expect(viewLookups()).toHaveLength(before);
    await advance(9_100);
    expect(viewLookups().length).toBeGreaterThan(before);
  });

  it('is not pushed back by later signals: a steady run of scores still reads on time', async () => {
    const before = await mountAndSignal(0.5, 'class-1');
    for (let i = 0; i < 8; i += 1) {
      await advance(500);
      await act(async () => {
        changeListener?.({ table: 'entries', classIds: ['class-1'] });
      });
    }
    // 4 s of signals, each inside the wait; the read still lands by 5.4 s after the first.
    await advance(1_500);
    expect(viewLookups().length).toBeGreaterThan(before);
  });
});
