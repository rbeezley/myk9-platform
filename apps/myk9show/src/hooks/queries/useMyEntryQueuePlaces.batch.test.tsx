import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  readOwnClaimStates,
  useMyEntryQueuePlaces,
  QUEUE_PLACES_REFETCH_MS,
  QUEUE_PLACES_REPLICA_COALESCE_MS,
} from './useMyEntryQueuePlaces';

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
vi.mock('@/hooks/useShowChannelsLive', () => ({ useShowChannelsLive: () => false }));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => true }));

/** The server answers each id on its own: place = the number in the id. */
function answer(_name: string, args: { p_entry_ids: string[] }) {
  return Promise.resolve({
    data: args.p_entry_ids.map(id => ({
      entry_id: id,
      place: Number(id.slice(1)),
      claim_state: 'live',
    })),
    error: null,
  });
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** Three parts of one screen, each asking about its own dogs. */
function mountThreeAskers() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    () => ({
      today: useMyEntryQueuePlaces(['e1', 'e2'], 'show-1'),
      claims: useMyEntryQueuePlaces(['e2', 'e3'], 'show-1'),
      classList: useMyEntryQueuePlaces(['e4'], 'show-1'),
    }),
    { wrapper }
  );
}

const sentIds = () =>
  rpc.mock.calls.map(call => (call[1] as { p_entry_ids: string[] }).p_entry_ids);

// MYK9-3605: requests made in the same instant go out as one call.
describe('queue places: one request for several askers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    replica.listeners.clear();
    rpc.mockReset().mockImplementation(answer);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends one call on mount and gives each asker only its own entries', async () => {
    const view = mountThreeAskers();
    await advance(100);

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('get_my_entry_queue_places', {
      p_entry_ids: ['e1', 'e2', 'e3', 'e4'],
    });
    const { today, claims, classList } = view.result.current;
    expect([...today.keys()]).toEqual(['e1', 'e2']);
    expect([...claims.keys()]).toEqual(['e2', 'e3']);
    expect([...classList.keys()]).toEqual(['e4']);
    expect(claims.get('e3')).toEqual({ place: 3, claimState: 'live' });
  });

  it('sends one call when an entries change reaches the device', async () => {
    mountThreeAskers();
    await advance(100);
    rpc.mockClear();

    act(() => replica.listeners.forEach(listener => listener()));
    await advance(QUEUE_PLACES_REPLICA_COALESCE_MS + 100);

    expect(sentIds()).toEqual([['e1', 'e2', 'e3', 'e4']]);
  });

  it('sends one call per 60 second re-count', async () => {
    mountThreeAskers();
    await advance(100);
    rpc.mockClear();

    await advance(QUEUE_PLACES_REFETCH_MS);

    expect(sentIds()).toEqual([['e1', 'e2', 'e3', 'e4']]);
  });

  it('splits a combined list over the 200 ids the function reads', async () => {
    const many = Array.from({ length: 250 }, (_, i) => `e${i + 1}`);
    const claims = readOwnClaimStates(many);
    await advance(100);

    expect(sentIds().map(ids => ids.length)).toEqual([200, 50]);
    expect((await claims).size).toBe(250);
  });

  it('fails every asker in the request when it fails', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('nope') });
    const view = mountThreeAskers();
    await advance(100);

    expect(rpc).toHaveBeenCalledTimes(1);
    const { today, claims, classList } = view.result.current;
    expect([today.size, claims.size, classList.size]).toEqual([0, 0, 0]);
  });
});
