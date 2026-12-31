import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import type { ShowChangeListener } from '@/features/show-live-sync/showChangeSignal';
import { resetShowNudgeGate, setShowNudgeRandom } from '@/features/show-live-sync/showNudgeGate';
import { features } from '@/config/features';
import { resetEntriesDeltaState } from '@/services/replication/entriesDeltaRead';
import { useNotificationMonitor } from '../useNotificationMonitor';
import { CHANGES_PAGE_LIMIT, WHOLE_CLASS_REREAD_MS } from '../notificationChangesRead';
import { classRow, entry } from './notificationMonitorFixtures';

// MYK9-3862: after a live signal the monitor asks only for the entries that changed. These run the
// real hook, query and merges against a small in-memory server; only the I/O is mocked.

type Row = Record<string, unknown> & { id: string; class_id: string; updated_at: string };

const server = vi.hoisted(() => ({
  deliver: vi.fn(),
  entries: [] as unknown[],
  classes: [] as unknown[],
  wholeReads: [] as string[][],
  changeCalls: [] as string[],
  deltaFails: false,
  markFails: false,
}));

let changeListener: ShowChangeListener | undefined;

vi.mock('@/features/show-live-sync/showChangeSignal', () => ({
  subscribeToShowChanges: vi.fn(
    (_showId: string, listener: ShowChangeListener, status?: (value: string) => void) => {
      if (status) status('SUBSCRIBED');
      else changeListener = listener;
      return vi.fn();
    }
  ),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: { invoke: vi.fn() },
    rpc: () =>
      Promise.resolve(
        server.markFails
          ? { data: null, error: { message: 'down' } }
          : { data: [{ server_now: new Date().toISOString() }], error: null }
      ),
    from: (table: string) => {
      let columns = '';
      let classIds: string[] | undefined;
      const rows = () => {
        const all = (table === 'classes' ? server.classes : server.entries) as Row[];
        const key = table === 'classes' ? 'id' : 'class_id';
        const found = classIds ? all.filter(row => classIds?.includes(String(row[key]))) : all;
        // The roster read, not the "which classes hold my dog" look-up.
        if (table !== 'classes' && columns !== 'class_id') server.wholeReads.push(classIds ?? []);
        return found.map(row => ({ ...row }));
      };
      const chain: Record<string, unknown> = {
        select: (value: string) => ((columns = value), chain),
        eq: () => chain,
        in: (column: string, values: string[]) => {
          if (column === 'class_id' || (table === 'classes' && column === 'id')) classIds = values;
          return chain;
        },
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve({ data: rows(), error: null }).then(resolve, reject),
      };
      return chain;
    },
  },
}));
vi.mock('@/services/replication/supabaseBackground', () => ({
  supabase: {
    rpc: (_name: string, args: { p_since: string; p_limit: number }) => {
      server.changeCalls.push(args.p_since);
      if (server.deltaFails) return Promise.resolve({ data: null, error: { message: 'timeout' } });
      const moved = (server.entries as Row[])
        .filter(row => Date.parse(row.updated_at) > Date.parse(args.p_since))
        .slice(0, args.p_limit);
      return Promise.resolve({ data: moved.map(row => ({ ...row })), error: null });
    },
  },
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => true }));
vi.mock('@/hooks/useNotificationDelivery', () => ({
  useNotificationDelivery: () => ({ deliver: server.deliver }),
}));
vi.mock('@/store/notificationStore', () => {
  const preferences = { enabled: true, leadDogs: 3 };
  return {
    useNotificationStore: (selector: (state: Record<string, unknown>) => unknown) =>
      selector({ preferences }),
  };
});
vi.mock('@/hooks/queries/useShowDayData', () => {
  const data = { activeShows: [{ showId: 'show-1' }] };
  return { useShowDayData: () => data };
});
vi.mock('@/store/showStore', () => ({
  useShowStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ selectedShowId: null }),
}));
vi.mock('@/hooks/useAuthContext', () => {
  const auth = { userWithRoles: { databaseUserId: 'user-1', id: 'auth-user-1' } };
  return { useAuthContext: () => auth };
});
vi.mock('@/hooks/queries/useDogsDatabase', () => {
  const dogs = { data: [{ id: 'dog-1' }] };
  return { useDogsByOwnerQuery: () => dogs };
});
vi.mock('@/features/at-show/dogFavoritesSync', () => {
  const favorites = new Map<string, ReadonlySet<number>>();
  return { useFavoriteArmbandsByShow: () => favorites };
});
vi.mock('@/utils/conflictDetection', () => ({
  STORED_CLASS_IN_PROGRESS: 'in_progress',
  detectConflicts: vi.fn(() => []),
}));
vi.mock('@/hooks/queries/selfCheckinBatch', () => ({
  createSelfCheckinBatchLoader: () => () => Promise.resolve(true),
}));
vi.mock('@/hooks/queries/useMyEntryQueuePlaces', () => ({
  readOwnClaimStates: () => Promise.resolve(new Map()),
}));

const START = new Date('2026-06-19T15:00:00.000Z');
let client: QueryClient;

function setChangesOnly(on: boolean) {
  (features as { notificationChangesOnly: boolean }).notificationChangesOnly = on;
}

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const hourAgo = () => new Date(Date.now() - 3_600_000).toISOString();

function seed() {
  server.classes = [{ ...classRow(), trial: { show_id: 'show-1' } }];
  server.entries = [
    entry({ id: 'mine', run_order: 3, check_in_status: 'no-status', updated_at: hourAgo() }),
    entry({ id: 'other', dog_id: 'dog-2', run_order: 1, updated_at: hourAgo() }),
    entry({ id: 'next', dog_id: 'dog-3', run_order: 2, updated_at: hourAgo() }),
  ];
}

function change(id: string, patch: Record<string, unknown>) {
  server.entries = (server.entries as Row[]).map(row =>
    row.id === id ? { ...row, ...patch, updated_at: new Date().toISOString() } : row
  );
}

function changeClass(patch: Record<string, unknown>) {
  server.classes = (server.classes as Row[]).map(row => ({ ...row, ...patch }));
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function signal(table: 'entries' | 'classes', classId = 'class-1') {
  await act(async () => {
    changeListener?.({ table, classIds: [classId] });
    await vi.advanceTimersByTimeAsync(500);
  });
}

async function mount() {
  renderHook(() => useNotificationMonitor(), { wrapper });
  await advance(50);
  server.wholeReads.length = 0;
  server.changeCalls.length = 0;
}

// Everything an exhibitor sees; the id and time differ on every run.
const delivered = () =>
  server.deliver.mock.calls.map(([payload]) => ({
    ...(payload as Record<string, unknown>),
    id: undefined,
    timestamp: undefined,
  }));
const types = () =>
  server.deliver.mock.calls.map(([payload]) => (payload as { type: string }).type);

describe('useNotificationMonitor changes-only reads (MYK9-3862)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: START });
    vi.clearAllMocks();
    resetShowNudgeGate();
    setShowNudgeRandom(() => 0);
    resetEntriesDeltaState();
    setChangesOnly(true);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    changeListener = undefined;
    server.wholeReads.length = 0;
    server.changeCalls.length = 0;
    server.deltaFails = false;
    server.markFails = false;
    seed();
  });

  afterEach(() => {
    setChangesOnly(true);
    vi.useRealTimers();
  });

  /** One class's afternoon: it starts, a dog goes in, then results are released. */
  async function showDay() {
    await mount();
    changeClass({ status: 'in_progress' });
    await signal('classes');
    change('other', { is_in_ring: true, check_in_status: 'in-ring' });
    await signal('entries');
    changeClass({ results_released_at: '2026-06-19T16:00:00.000Z' });
    change('mine', { result_status: 'qualified', is_scored: true });
    await signal('classes');
    return delivered();
  }

  it('delivers exactly the alerts the whole-class reads deliver, without reading the class', async () => {
    setChangesOnly(false);
    const before = await showDay();
    expect(server.changeCalls).toEqual([]);
    expect(server.wholeReads.length).toBe(3);

    server.deliver.mockClear();
    client.clear();
    setChangesOnly(true);
    seed();
    const after = await showDay();

    expect(types()).toEqual(
      expect.arrayContaining(['class_starting', 'check_in_reminder', 'your_turn', 'results_posted'])
    );
    expect(after).toEqual(before);
    expect(server.changeCalls.length).toBe(3);
    expect(server.wholeReads).toEqual([]);
  });

  it('asks from 30 seconds before the newest change it holds', async () => {
    await mount();
    change('other', { is_in_ring: true });
    await signal('entries');
    const first = (server.entries as Row[]).find(row => row.id === 'other')!.updated_at;
    await advance(120_000);
    change('next', { is_in_ring: true });
    await signal('entries');

    expect(server.changeCalls[0]).toBe(new Date(START.getTime() - 30_000).toISOString());
    expect(server.changeCalls[1]).toBe(new Date(Date.parse(first) - 30_000).toISOString());
  });

  it('reads the whole class when an entries signal has nothing to show for it (a removal)', async () => {
    await mount();
    server.entries = (server.entries as Row[]).filter(row => row.id !== 'next');
    await signal('entries');

    expect(server.wholeReads).toEqual([['class-1']]);
  });

  it.each([
    ['the changes call fails', () => (server.deltaFails = true)],
    [
      'the answer is a full page',
      () => {
        server.entries = [
          ...server.entries,
          ...Array.from({ length: CHANGES_PAGE_LIMIT }, (_, i) =>
            entry({
              id: `bulk-${i}`,
              class_id: 'class-9',
              updated_at: new Date().toISOString(),
            })
          ),
        ];
      },
    ],
  ])('reads the whole class when %s', async (_name, arrange) => {
    await mount();
    arrange();
    change('other', { is_in_ring: true, check_in_status: 'in-ring' });
    await signal('entries');

    expect(server.wholeReads).toEqual([['class-1']]);
    expect(types()).toContain('your_turn');
  });

  it('rereads the show after an oversized answer, then asks for changes again', async () => {
    await mount();
    await advance(60_000);
    server.entries = [
      ...server.entries,
      ...Array.from({ length: CHANGES_PAGE_LIMIT }, (_, i) =>
        entry({ id: `bulk-${i}`, class_id: 'class-9', updated_at: new Date().toISOString() })
      ),
    ];
    // Read after the bulk change has aged out of the 30-second overlap.
    await advance(60_000);
    await signal('entries');
    expect(server.wholeReads.length).toBe(1);
    server.wholeReads.length = 0;
    change('other', { is_in_ring: true, check_in_status: 'in-ring' });
    await signal('entries');

    expect(server.wholeReads).toEqual([]);
    expect(types()).toContain('your_turn');
  });

  it("keeps another class's change for that class's own signal", async () => {
    server.classes = [...server.classes, { ...(server.classes[0] as Row), id: 'class-2' }];
    server.entries = [
      ...server.entries,
      entry({ id: 'mine-2', class_id: 'class-2', run_order: 2, updated_at: hourAgo() }),
      entry({
        id: 'other-2',
        class_id: 'class-2',
        dog_id: 'dog-4',
        run_order: 1,
        updated_at: hourAgo(),
      }),
    ];
    await mount();
    change('other-2', { is_in_ring: true, check_in_status: 'in-ring' });
    change('other', { handler: 'x' });
    await signal('entries');
    expect(types()).toEqual([]);

    await advance(90_000);
    await signal('entries', 'class-2');

    expect(types()).toEqual(['your_turn']);
    expect(server.wholeReads).toEqual([]);
  });

  it('never asks for changes without a server time to ask from', async () => {
    server.markFails = true;
    await mount();
    change('other', { is_in_ring: true, check_in_status: 'in-ring' });
    await signal('entries');

    expect(server.changeCalls).toEqual([]);
    expect(server.wholeReads).toEqual([['class-1']]);
    expect(types()).toContain('your_turn');
  });

  it('reads a class whole again after five minutes, dropping a removed dog', async () => {
    await mount();
    server.entries = (server.entries as Row[]).filter(row => row.id !== 'next');
    await advance(WHOLE_CLASS_REREAD_MS);
    change('other', { is_in_ring: true });
    await signal('entries');

    expect(server.wholeReads).toEqual([['class-1']]);
    expect(server.changeCalls).toEqual([]);
  });

  it('reads whole classes with the switch off', async () => {
    setChangesOnly(false);
    await mount();
    change('other', { is_in_ring: true });
    await signal('entries');

    expect(server.changeCalls).toEqual([]);
    expect(server.wholeReads).toEqual([['class-1']]);
  });
});
