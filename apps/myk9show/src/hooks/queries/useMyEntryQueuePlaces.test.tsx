import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fetchMyEntryQueueAnswer,
  fetchMyEntryQueuePlaces,
  readOwnClaimStates,
  settledQueuePlaces,
  settledQueuePlacesWithFreshness,
  QUEUE_PLACES_LIVE_REFETCH_MS,
  QUEUE_PLACES_REFETCH_MS,
  QUEUE_PLACES_REPLICA_COALESCE_MS,
  useMyEntryQueuePlaces,
  type QueuePlacesQueryState,
} from './useMyEntryQueuePlaces';
import { withServerPlace } from '@/utils/showEntryRunQueue';

const rpc = vi.fn();
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { rpc: (...args: unknown[]) => rpc(...args) },
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'auth-user-1' } }),
}));
const replica = vi.hoisted(() => ({ listeners: new Set<(rows?: unknown) => void>() }));
vi.mock('@/services/replication', () => ({
  replicatedEntriesTable: {
    subscribe: (listener: (rows?: unknown) => void) => {
      replica.listeners.add(listener);
      return () => replica.listeners.delete(listener);
    },
  },
}));
const channel = vi.hoisted(() => ({ live: false }));
vi.mock('@/hooks/useShowChannelsLive', () => ({ useShowChannelsLive: () => channel.live }));
let online = true;
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => online }));

const live = (place: number) => ({ place, claimState: 'live' as const });
const answered = new Map([['e1', live(1)]]);

function state(overrides: Partial<QueuePlacesQueryState>): QueuePlacesQueryState {
  return {
    data: answered,
    isPlaceholderData: false,
    fetchStatus: 'idle',
    isError: false,
    ...overrides,
  };
}

describe('settledQueuePlaces', () => {
  it('offers the places from a settled online answer', () => {
    expect(settledQueuePlaces(state({}), true).get('e1')).toEqual(live(1));
    expect(settledQueuePlaces(state({ fetchStatus: 'fetching' }), true).get('e1')).toEqual(live(1));
  });

  it.each([
    ['offline', state({}), false],
    ['paused', state({ fetchStatus: 'paused' }), true],
    ['placeholder (another key)', state({ isPlaceholderData: true }), true],
    ['errored', state({ isError: true }), true],
    ['not answered yet', state({ data: undefined, fetchStatus: 'fetching' }), true],
  ] as const)('offers no place when %s', (_label, query, isOnline) => {
    expect(settledQueuePlaces(query, isOnline).size).toBe(0);
  });
});

describe('settledQueuePlacesWithFreshness', () => {
  it('stamps a settled online answer with when it landed', () => {
    const result = settledQueuePlacesWithFreshness({ ...state({}), dataUpdatedAt: 1234 }, true);
    expect(result.places.get('e1')).toEqual(live(1));
    expect(result.updatedAt).toBe(1234);
  });

  it.each([
    ['offline', { ...state({}), dataUpdatedAt: 1234 }, false],
    ['errored', { ...state({ isError: true }), dataUpdatedAt: 1234 }, true],
    ['never answered', { ...state({ data: undefined }), dataUpdatedAt: 0 }, true],
    ['answered with no timestamp', { ...state({}), dataUpdatedAt: 0 }, true],
  ] as const)('reports no places and no time when %s', (_label, query, isOnline) => {
    const result = settledQueuePlacesWithFreshness(query, isOnline);
    expect(result.places.size).toBe(0);
    expect(result.updatedAt).toBeNull();
  });
});

describe('withServerPlace', () => {
  it('turns a waiting dog with a server place into that place', () => {
    expect(withServerPlace({ kind: 'waiting-unknown' }, live(2))).toEqual({
      kind: 'waiting',
      place: 2,
    });
  });

  it('reads the server claim state: paper is a position, stale is out of date (MYK9-1970)', () => {
    expect(withServerPlace({ kind: 'waiting-unknown' }, { place: 7, claimState: 'paper' })).toEqual(
      { kind: 'paper', place: 7 }
    );
    expect(withServerPlace({ kind: 'waiting-unknown' }, { place: 7, claimState: 'stale' })).toEqual(
      { kind: 'stale' }
    );
    // A device that holds the class as paper shows the paper line with no place, offline.
    expect(withServerPlace({ kind: 'paper' }, undefined)).toEqual({ kind: 'paper' });
    expect(withServerPlace({ kind: 'paper' }, { place: 7, claimState: 'paper' })).toEqual({
      kind: 'paper',
      place: 7,
    });
    // The server wins over the device's mirror when the switch has flipped since the class synced.
    expect(withServerPlace({ kind: 'paper' }, live(3))).toEqual({ kind: 'waiting', place: 3 });
  });

  it("keeps the row's own state when there is no place", () => {
    expect(withServerPlace({ kind: 'waiting-unknown' }, undefined)).toEqual({
      kind: 'waiting-unknown',
    });
  });

  it('never lets a place override in ring, done, pulled, or an unset order', () => {
    expect(withServerPlace({ kind: 'in-ring' }, live(1))).toEqual({ kind: 'in-ring' });
    expect(withServerPlace({ kind: 'done' }, live(1))).toEqual({ kind: 'done' });
    expect(withServerPlace({ kind: 'pulled' }, live(1))).toEqual({ kind: 'pulled' });
    expect(withServerPlace(null, live(1))).toBeNull();
  });
});

describe('fetchMyEntryQueuePlaces', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('calls the RPC with the entry ids and keeps only real places', async () => {
    rpc.mockResolvedValue({
      data: [
        { entry_id: 'e1', place: 1, claim_state: 'live' },
        { entry_id: 'e2', place: null, claim_state: null },
        { entry_id: 'e3', place: 3, claim_state: 'paper' },
        { entry_id: 'e4', place: 4, claim_state: 'stale' },
        { entry_id: 'e5', place: 5 },
      ],
      error: null,
    });
    const places = await fetchMyEntryQueuePlaces(['e1', 'e2', 'e3', 'e4', 'e5']);
    expect(rpc).toHaveBeenCalledWith('get_my_entry_queue_places', {
      p_entry_ids: ['e1', 'e2', 'e3', 'e4', 'e5'],
    });
    expect([...places]).toEqual([
      ['e1', live(1)],
      ['e3', { place: 3, claimState: 'paper' }],
      ['e4', { place: 4, claimState: 'stale' }],
      // A place with no claim state is never read as a live count.
      ['e5', { place: 5, claimState: 'stale' }],
    ]);
  });

  it('throws the RPC error', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('boom') });
    await expect(fetchMyEntryQueuePlaces(['e1'])).rejects.toThrow('boom');
  });
});

describe('fetchMyEntryQueueAnswer: class progress (MYK9-3080)', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('reads the class counts and claim for an entry that is not waiting', async () => {
    rpc.mockResolvedValue({
      data: [
        {
          entry_id: 'e1',
          place: null,
          claim_state: null,
          class_finished: 11,
          class_total: 24,
          class_claim_state: 'live',
        },
        {
          entry_id: 'e2',
          place: 2,
          claim_state: 'live',
          class_finished: 3,
          class_total: 10,
          class_claim_state: 'paper',
        },
      ],
      error: null,
    });
    const answer = await fetchMyEntryQueueAnswer(['e1', 'e2']);
    expect(answer.classProgress.get('e1')).toEqual({
      finished: 11,
      total: 24,
      claimState: 'live',
    });
    expect(answer.classProgress.get('e2')?.claimState).toBe('paper');
    expect([...answer.places.keys()]).toEqual(['e2']);
  });

  it('gives no progress from an older server, an impossible count, or an unknown claim as live', async () => {
    rpc.mockResolvedValue({
      data: [
        { entry_id: 'old', place: 1, claim_state: 'live' },
        { entry_id: 'over', class_finished: 5, class_total: 4, class_claim_state: 'live' },
        { entry_id: 'none', class_finished: 0, class_total: 0, class_claim_state: 'live' },
        { entry_id: 'odd', class_finished: 1, class_total: 2, class_claim_state: 'weird' },
      ],
      error: null,
    });
    const { classProgress } = await fetchMyEntryQueueAnswer(['old', 'over', 'none', 'odd']);
    expect([...classProgress.keys()]).toEqual(['odd']);
    expect(classProgress.get('odd')?.claimState).toBe('stale');
  });
});

describe('useMyEntryQueuePlaces', () => {
  function wrapper({ children }: { children: ReactNode }) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }

  beforeEach(() => {
    rpc.mockReset();
    online = true;
  });

  it('returns the server places when online', async () => {
    rpc.mockResolvedValue({
      data: [{ entry_id: 'e1', place: 2, claim_state: 'live' }],
      error: null,
    });
    const { result } = renderHook(() => useMyEntryQueuePlaces(['e1']), { wrapper });
    await waitFor(() => expect(result.current.get('e1')).toEqual(live(2)));
  });

  it('neither asks nor answers while offline', async () => {
    online = false;
    rpc.mockResolvedValue({
      data: [{ entry_id: 'e1', place: 1, claim_state: 'live' }],
      error: null,
    });
    const { result } = renderHook(() => useMyEntryQueuePlaces(['e1']), { wrapper });
    await new Promise(r => setTimeout(r, 20));
    expect(rpc).not.toHaveBeenCalled();
    expect(result.current.size).toBe(0);
  });

  it('does not ask for an empty list', async () => {
    renderHook(() => useMyEntryQueuePlaces([]), { wrapper });
    await new Promise(r => setTimeout(r, 20));
    expect(rpc).not.toHaveBeenCalled();
  });
});

// MYK9-1368: the place is a server read (the RPC counts OTHER exhibitors), so it
// polls once a minute and also refreshes when the entries replica changes.
describe('useMyEntryQueuePlaces refresh cadence', () => {
  async function settle(steps = 4) {
    for (let step = 0; step < steps; step++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
    }
  }

  function mount() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return renderHook(
      () => {
        return useMyEntryQueuePlaces(['e1'], 'show-1');
      },
      { wrapper }
    );
  }

  beforeEach(() => {
    vi.useFakeTimers();
    replica.listeners.clear();
    rpc.mockReset().mockResolvedValue({
      data: [{ entry_id: 'e1', place: 2, claim_state: 'live' }],
      error: null,
    });
    online = true;
    channel.live = false;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // MYK9-3020: while the show's live channel is connected the 60 s timer slows to a backstop.
  it('makes no 60 s call while the live channel is connected, only the 2 min re-count', async () => {
    channel.live = true;
    mount();
    await settle();
    expect(rpc).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(QUEUE_PLACES_LIVE_REFETCH_MS - 1_000);
    });
    expect(rpc).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('resumes the 60 second re-count when the channel drops', async () => {
    channel.live = true;
    const view = mount();
    await settle();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(QUEUE_PLACES_REFETCH_MS * 1.5);
    });
    expect(rpc).toHaveBeenCalledTimes(1);

    channel.live = false;
    view.rerender();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(QUEUE_PLACES_REFETCH_MS + 100);
    });
    expect(rpc.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('re-counts every 60 seconds, not every 30', async () => {
    expect(QUEUE_PLACES_REFETCH_MS).toBe(60_000);
    mount();
    await settle();
    expect(rpc).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(QUEUE_PLACES_REFETCH_MS - 100);
    });
    expect(rpc).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('re-counts once when the entries replica changes, however many notices arrive', async () => {
    mount();
    await settle();
    expect(rpc).toHaveBeenCalledTimes(1);

    // The replica notifies on a leading and a trailing edge.
    replica.listeners.forEach(listener => listener());
    replica.listeners.forEach(listener => listener());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(QUEUE_PLACES_REPLICA_COALESCE_MS - 100);
    });
    expect(rpc).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  // MYK9-3265: only a change in a class this phone waits in can move its place.
  describe('class-aware replica refresh', () => {
    const row = (id: string, classId: string, extra: Record<string, unknown> = {}) => ({
      id,
      classId,
      ...extra,
    });
    const notify = (rows: unknown) => replica.listeners.forEach(listener => listener(rows));
    const advance = async () => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(QUEUE_PLACES_REPLICA_COALESCE_MS + 100);
      });
    };
    const base = [row('e1', 'c1'), row('x1', 'c2')];

    async function baselineMounted() {
      mount();
      await settle();
      notify(base); // first notice has no baseline: counts, and records one
      await advance();
      expect(rpc).toHaveBeenCalledTimes(2);
    }

    it('asks nothing for a change only in a class the phone is not waiting in', async () => {
      await baselineMounted();
      notify([row('e1', 'c1'), row('x1', 'c2', { status: 'scored' })]);
      await advance();
      expect(rpc).toHaveBeenCalledTimes(2);
    });

    it('marks other cached entry sets stale on an unrelated change, without asking', async () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      );
      renderHook(() => useMyEntryQueuePlaces(['e1'], 'show-1'), { wrapper });
      await settle();
      notify(base);
      await advance();
      // Seeded after the baseline refresh, so only the unrelated change below can stale it.
      client.setQueryData(['my-entry-queue-places', 'auth-user-1', 'e9'], {
        places: new Map(),
        classProgress: new Map(),
      });
      const staleState = () =>
        client.getQueryState(['my-entry-queue-places', 'auth-user-1', 'e9'])?.isInvalidated;
      expect(staleState()).toBe(false);
      notify([row('e1', 'c1'), row('x1', 'c2', { status: 'scored' })]);
      await advance();
      expect(rpc).toHaveBeenCalledTimes(2);
      expect(
        client.getQueryState(['my-entry-queue-places', 'auth-user-1', 'e9'])?.isInvalidated
      ).toBe(true);
    });

    it('asks again when another dog changes in the same class', async () => {
      await baselineMounted();
      notify([row('e1', 'c1'), row('y1', 'c1'), row('x1', 'c2')]);
      await advance();
      expect(rpc).toHaveBeenCalledTimes(3);
    });

    it('asks again when an own entry changes or moves class', async () => {
      await baselineMounted();
      notify([row('e1', 'c1', { checkInStatus: 'checked-in' }), row('x1', 'c2')]);
      await advance();
      expect(rpc).toHaveBeenCalledTimes(3);
      notify([row('e1', 'c2'), row('x1', 'c2')]);
      await advance();
      expect(rpc).toHaveBeenCalledTimes(4);
    });

    it.each([
      ['an own entry is not in the replica', [row('x1', 'c2')]],
      ['a row carries no class', [row('e1', 'c1'), { id: 'z' }]],
    ])('counts as before when the scope is uncertain: %s', async (_label, rows) => {
      await baselineMounted();
      notify(rows);
      await advance();
      notify(rows);
      await advance();
      expect(rpc).toHaveBeenCalledTimes(4);
    });
  });

  it('does not ask on a replica change while offline', async () => {
    online = false;
    mount();
    await settle();
    replica.listeners.forEach(listener => listener());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(QUEUE_PLACES_REPLICA_COALESCE_MS + 100);
    });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('readOwnClaimStates (MYK9-1970)', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('reads the claim state of each own entry the server answers for', async () => {
    rpc.mockResolvedValue({
      data: [
        { entry_id: 'e1', place: 2, claim_state: 'paper' },
        { entry_id: 'e2', place: 5, claim_state: 'live' },
        { entry_id: 'e3', place: null, claim_state: null },
      ],
      error: null,
    });
    expect([...(await readOwnClaimStates(['e1', 'e2', 'e3']))]).toEqual([
      ['e1', 'paper'],
      ['e2', 'live'],
    ]);
  });

  it('is empty when the read fails, so the caller falls back to the class flag', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('offline') });
    expect((await readOwnClaimStates(['e1'])).size).toBe(0);
  });

  it('does not ask for no entries', async () => {
    expect((await readOwnClaimStates([])).size).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });
});
