/**
 * MYK9-1162: no armband label for an entry awaiting a registration number. The
 * flag is read from the entry-results view; if that read fails (or the view
 * predates the column) nothing is excluded, so labels are never withheld.
 */
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  held: { data: [] as Array<{ id: string }> | null, error: null as unknown },
  // When set, the held lookup does not answer until this promise resolves.
  heldGate: null as Promise<void> | null,
  // When set, the entries read does not answer until this promise resolves.
  entriesGate: null as Promise<void> | null,
  /** When set, the entries read answers with this error instead of rows. */
  entriesError: null as unknown,
  /** Extra entry rows (statuses) appended to the base two for one test. */
  extraRows: [] as Array<Record<string, unknown>>,
  /** The device's replicated entry rows, each carrying the server's held verdict. */
  replicaRows: [] as Array<{
    id: string;
    showId?: string;
    entryStatus: string;
    checkInStatus?: string;
    deletedAt?: string;
    updated_at?: string;
    awaitingRegistrationNumber?: boolean;
  }>,
  /** Replica rows holding a change this device has not sent yet (queued or in flight). */
  localWork: new Set<string>(),
  /** The mounted labels' replica listeners; `emitReplica` calls them as a replica write does. */
  replicaListeners: new Set<() => void>(),
  /** When set, the replica's show read does not answer until this promise resolves. */
  replicaGate: null as Promise<void> | null,
  /** How many times the label rows were read from the server. */
  entriesReads: 0,
}));

/** A replica write: every subscriber is told, and re-reads the show. */
function emitReplica() {
  for (const listener of state.replicaListeners) listener();
}

const SERVER_AT = '2026-12-01T10:00:00Z';
const entryRows = [
  {
    id: 'ok',
    dog_id: 'd1',
    armband: 101,
    updated_at: SERVER_AT,
    dog: { call_name: 'Ok', owner: null },
    class: null,
  },
  {
    id: 'held',
    dog_id: 'd2',
    armband: 102,
    updated_at: SERVER_AT,
    dog: { call_name: 'Held', owner: null },
    class: null,
  },
];

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => {
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'is', 'not', 'filter']) {
        chain[method] = () => chain;
      }
      chain.then = (resolve: (value: unknown) => unknown) => {
        state.entriesReads++;
        return (state.entriesGate ?? Promise.resolve())
          .then(() =>
            state.entriesError
              ? { data: null, error: state.entriesError }
              : { data: [...entryRows, ...state.extraRows], error: null }
          )
          .then(resolve);
      };
      return chain;
    },
  },
}));
// The held lookup itself (paged, fail-open) is pinned in serverHeldFlags.test.ts;
// here it answers as that function does: the held ids, or none when it failed.
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: {
    // Every row, whatever its show (rows default to show-1): the hook must keep only its own.
    getEntriesByShow: async () => {
      await (state.replicaGate ?? Promise.resolve());
      return state.replicaRows.map(row => ({ showId: 'show-1', ...row }));
    },
    subscribe: (listener: () => void) => {
      state.replicaListeners.add(listener);
      return () => state.replicaListeners.delete(listener);
    },
    hasUnsyncedLocalWork: async (id: string) => state.localWork.has(id),
  },
}));
vi.mock('@/services/database/entries/serverHeldFlags', () => ({
  loadServerHeldEntryIds: async () => {
    await (state.heldGate ?? Promise.resolve());
    return new Set(state.held.error ? [] : (state.held.data ?? []).map(row => row.id));
  },
}));
vi.mock('../useShowVenueWifi', () => ({
  useShowVenueWifi: () => ({ data: null, isLoading: false }),
}));

import { ARMBAND_LABEL_HELD_ENTRIES_KEY, useArmbandLabelData } from '../useArmbandLabelData';
import { listLabelDays, listLabelDogs } from '@/lib/labels/armbandLabelChoice';

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

async function labelIds(): Promise<string[]> {
  const { result } = renderHook(() => useArmbandLabelData('show-1'), { wrapper });
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  // The held read settles independently of the label read.
  await waitFor(() => expect(result.current.entries.length).toBeGreaterThan(0));
  await new Promise(resolve => setTimeout(resolve, 20));
  return result.current.entries.map(entry => entry.id);
}

describe('useArmbandLabelData entries awaiting a registration number', () => {
  beforeEach(() => {
    state.held = { data: [], error: null };
    state.heldGate = null;
    state.entriesGate = null;
    state.entriesError = null;
    state.replicaRows = [];
    state.extraRows = [];
    state.replicaListeners.clear();
    state.replicaGate = null;
    state.localWork.clear();
  });

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it('never waits forever when opened offline: the lookup runs and settles', async () => {
    onlineManager.setOnline(false);
    const { result } = renderHook(() => useArmbandLabelData('show-1'), { wrapper });

    // The entries read is online-only and pauses; the held lookup must not.
    await waitFor(() => expect(result.current.isLoading).toBe(false));
  });

  it('leaves the held entry out and keeps the others', async () => {
    state.held = { data: [{ id: 'held' }], error: null };
    expect(await labelIds()).toEqual(['ok']);
  });

  it('keeps a hold the device knows when the online lookup fails (offline)', async () => {
    state.held = { data: null, error: { message: 'Failed to fetch' } };
    state.replicaRows = [
      { id: 'held', entryStatus: 'confirmed', awaitingRegistrationNumber: true },
    ];
    expect(await labelIds()).toEqual(['ok']);
  });

  it('returns only live entries, so a withdrawn-only dog never reaches the day list or picker', async () => {
    const dog = { call_name: 'Rosie', owner: null };
    const day = { id: 'c1', trial: { id: 't1', date: '2025-06-11' } };
    // A day on which every entry is withdrawn.
    const lostDay = { id: 'c2', trial: { id: 't2', date: '2025-06-12' } };
    state.extraRows = [
      { id: 'w', dog_id: 'd3', armband: 104, entry_status: 'withdrawn', dog, class: lostDay },
      { id: 'p', dog_id: 'd4', armband: 105, check_in_status: 'pulled', dog, class: day },
      { id: 'm', dog_id: 'd5', armband: 106, entry_status: 'moved', dog, class: day },
      // Same dog, same day: a withdrawn entry and a live one.
      { id: 'w2', dog_id: 'd6', armband: 107, entry_status: 'withdrawn', dog, class: day },
      { id: 'l2', dog_id: 'd6', armband: 107, entry_status: 'entered', dog, class: day },
    ];
    expect(await labelIds()).toEqual(['ok', 'held', 'l2']);

    const { result } = renderHook(() => useArmbandLabelData('show-1'), { wrapper });
    await waitFor(() => expect(result.current.entries.length).toBeGreaterThan(0));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(listLabelDays(result.current.entries)).toEqual(['2025-06-11']);
    expect(listLabelDogs(result.current.entries).map(dog => dog.armband)).toEqual([101, 102, 107]);
  });

  it('reads fresh each time the labels open, so a dog pulled since the last open gets no label', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const shared = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const dog = { call_name: 'Rosie', owner: null };
    const day = { id: 'c1', trial: { id: 't1', date: '2025-06-11' } };
    state.extraRows = [{ id: 'p', dog_id: 'd4', armband: 105, dog, class: day }];
    const first = renderHook(() => useArmbandLabelData('show-1'), { wrapper: shared });
    await waitFor(() => expect(first.result.current.entries.map(e => e.id)).toContain('p'));
    first.unmount();

    state.extraRows = [
      { id: 'p', dog_id: 'd4', armband: 105, check_in_status: 'pulled', dog, class: day },
    ];
    const second = renderHook(() => useArmbandLabelData('show-1'), { wrapper: shared });
    await waitFor(() => expect(second.result.current.isLoading).toBe(false));
    expect(second.result.current.entries.map(e => e.id)).toEqual(['ok', 'held']);
  });

  it('withholds cached entries while the reopen refetch is in flight', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const shared = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const first = renderHook(() => useArmbandLabelData('show-1'), { wrapper: shared });
    await waitFor(() =>
      expect(first.result.current.entries.map(e => e.id)).toEqual(['ok', 'held'])
    );
    first.unmount();

    let release: () => void = () => undefined;
    state.entriesGate = new Promise<void>(resolve => {
      release = resolve;
    });
    const second = renderHook(() => useArmbandLabelData('show-1'), { wrapper: shared });
    // The held lookup settles first; the cached rows must still not print.
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(second.result.current.isLoading).toBe(true);
    expect(second.result.current.entries).toEqual([]);

    release();
    await waitFor(() => expect(second.result.current.isLoading).toBe(false));
    expect(second.result.current.entries.map(e => e.id)).toEqual(['ok', 'held']);
  });

  it('reports a failed read as an error, not an empty show, and keeps nothing printable', async () => {
    state.entriesError = { message: 'Failed to fetch' };
    const { result } = renderHook(() => useArmbandLabelData('show-1'), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true), { timeout: 4000 });
    expect(result.current.isLoading).toBe(false);
    expect(result.current.usingCachedCopy).toBe(false);
    expect(result.current.entries).toEqual([]);
  });

  it('a failed reopen read prints the cached rows minus a replica-only pull, and says it used the cached copy', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const shared = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const first = renderHook(() => useArmbandLabelData('show-1'), { wrapper: shared });
    await waitFor(() =>
      expect(first.result.current.entries.map(e => e.id)).toEqual(['ok', 'held'])
    );
    first.unmount();

    state.entriesError = { message: 'Failed to fetch' };
    state.replicaRows = [{ id: 'held', entryStatus: 'confirmed', checkInStatus: 'pulled' }];
    state.localWork.add('held');
    const second = renderHook(() => useArmbandLabelData('show-1'), { wrapper: shared });
    await waitFor(() => expect(second.result.current.usingCachedCopy).toBe(true), {
      timeout: 4000,
    });
    expect(second.result.current.isError).toBe(false);
    expect(second.result.current.isLoading).toBe(false);
    expect(second.result.current.entries.map(e => e.id)).toEqual(['ok']);
  });

  it('drops a label whose pull is only in the replica (queued offline)', async () => {
    // The server read still says live; the device already applied the pull.
    state.replicaRows = [{ id: 'held', entryStatus: 'confirmed', checkInStatus: 'pulled' }];
    state.localWork.add('held');
    expect(await labelIds()).toEqual(['ok']);
  });

  it('withholds nothing when the flag cannot be read', async () => {
    state.held = { data: null, error: { message: 'column does not exist' } };
    expect(await labelIds()).toEqual(['ok', 'held']);
  });

  it('prints no label while the held lookup is still pending, then drops the held one', async () => {
    state.held = { data: [{ id: 'held' }], error: null };
    let release: () => void = () => undefined;
    state.heldGate = new Promise<void>(resolve => {
      release = resolve;
    });
    const { result } = renderHook(() => useArmbandLabelData('show-1'), { wrapper });

    // The label read finishes first; labels must not be built from it yet.
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(result.current.entries).toEqual([]);
    expect(result.current.isLoading).toBe(true);

    release();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.entries.map(entry => entry.id)).toEqual(['ok']);
  });

  it('withholds labels during a refetch, so a cached "nothing held" answer cannot print a newly held dog', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const sharedWrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useArmbandLabelData('show-1'), {
      wrapper: sharedWrapper,
    });
    await waitFor(() =>
      expect(result.current.entries.map(entry => entry.id)).toEqual(['ok', 'held'])
    );

    // The number is removed: the next lookup answers "held", but slowly.
    state.held = { data: [{ id: 'held' }], error: null };
    let release: () => void = () => undefined;
    state.heldGate = new Promise<void>(resolve => {
      release = resolve;
    });
    void client.invalidateQueries({ queryKey: ARMBAND_LABEL_HELD_ENTRIES_KEY });

    await waitFor(() => expect(result.current.isLoading).toBe(true));
    expect(result.current.entries).toEqual([]);

    release();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.entries.map(entry => entry.id)).toEqual(['ok']);
  });
  describe('MYK9-2691: one status per entry, from the replica or the server', () => {
    const dog = { call_name: 'Rosie', owner: null };

    it('offers a dog put back on this device while the server row still says pulled', async () => {
      state.extraRows = [
        {
          id: 'p',
          dog_id: 'd4',
          armband: 105,
          check_in_status: 'pulled',
          updated_at: SERVER_AT,
          dog,
        },
      ];
      state.replicaRows = [{ id: 'p', entryStatus: 'entered', checkInStatus: 'no-status' }];
      state.localWork.add('p');
      const { result } = renderHook(() => useArmbandLabelData('show-1'), { wrapper });
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.entries.map(e => e.id)).toEqual(['ok', 'held', 'p']);
      // Every consumer sees the winning status, not the server row's.
      expect(result.current.entries.find(e => e.id === 'p')?.checkInStatus).toBe('no-status');
    });

    it('keeps a newer pull from another device over an older replica row', async () => {
      state.extraRows = [
        {
          id: 'p',
          dog_id: 'd4',
          armband: 105,
          check_in_status: 'pulled',
          updated_at: '2026-12-01T11:00:00Z',
          dog,
        },
      ];
      state.replicaRows = [
        { id: 'p', entryStatus: 'entered', checkInStatus: 'no-status', updated_at: SERVER_AT },
      ];
      expect(await labelIds()).toEqual(['ok', 'held']);
    });

    it('takes a replica row newer than the server row', async () => {
      state.replicaRows = [
        {
          id: 'held',
          entryStatus: 'confirmed',
          checkInStatus: 'pulled',
          updated_at: '2026-12-01T11:00:00Z',
        },
      ];
      expect(await labelIds()).toEqual(['ok']);
    });

    it('drops a dog pulled while the labels are open, and brings it back when put back', async () => {
      const { result } = renderHook(() => useArmbandLabelData('show-1'), { wrapper });
      await waitFor(() => expect(result.current.entries.map(e => e.id)).toEqual(['ok', 'held']));

      state.replicaRows = [{ id: 'held', entryStatus: 'confirmed', checkInStatus: 'pulled' }];
      state.localWork.add('held');
      emitReplica();
      await waitFor(() => expect(result.current.entries.map(e => e.id)).toEqual(['ok']));
      expect(result.current.isLoading).toBe(false);

      state.replicaRows = [{ id: 'held', entryStatus: 'confirmed', checkInStatus: 'no-status' }];
      emitReplica();
      await waitFor(() => expect(result.current.entries.map(e => e.id)).toEqual(['ok', 'held']));
    });

    it('drops an entry deleted on this device (tombstone)', async () => {
      state.replicaRows = [{ id: 'held', entryStatus: 'confirmed', deletedAt: '2026-12-01' }];
      state.localWork.add('held');
      expect(await labelIds()).toEqual(['ok']);
    });

    it('drops an entry whose row leaves the replica while open, when the server cannot be re-read', async () => {
      state.replicaRows = [{ id: 'held', entryStatus: 'confirmed' }];
      const { result } = renderHook(() => useArmbandLabelData('show-1'), { wrapper });
      await waitFor(() => expect(result.current.entries.map(e => e.id)).toEqual(['ok', 'held']));

      // A confirmed deletion evicts the row; the re-read the labels ask for fails (offline).
      state.replicaRows = [];
      state.entriesError = { message: 'Failed to fetch' };
      emitReplica();
      await waitFor(() => expect(result.current.usingCachedCopy).toBe(true), { timeout: 4000 });
      expect(result.current.entries.map(e => e.id)).toEqual(['ok']);
    });

    it('re-reads the server when a row leaves the replica, and trusts that newer read', async () => {
      state.replicaRows = [{ id: 'held', entryStatus: 'confirmed' }];
      const { result } = renderHook(() => useArmbandLabelData('show-1'), { wrapper });
      await waitFor(() => expect(result.current.entries.map(e => e.id)).toEqual(['ok', 'held']));

      // Evicted for another reason: the server still lists it, so the label stays.
      const readsBefore = state.entriesReads;
      state.replicaRows = [];
      emitReplica();
      await waitFor(() => expect(state.entriesReads).toBeGreaterThan(readsBefore));
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.entries.map(e => e.id)).toEqual(['ok', 'held']);
    });

    it('ignores replica rows of another show', async () => {
      state.replicaRows = [
        { id: 'held', showId: 'show-2', entryStatus: 'withdrawn', checkInStatus: 'pulled' },
      ];
      state.localWork.add('held');
      expect(await labelIds()).toEqual(['ok', 'held']);
    });

    it('builds no labels before the first replica read', async () => {
      let release: () => void = () => undefined;
      state.replicaGate = new Promise<void>(resolve => {
        release = resolve;
      });
      const { result } = renderHook(() => useArmbandLabelData('show-1'), { wrapper });
      await new Promise(resolve => setTimeout(resolve, 30));
      expect(result.current.isLoading).toBe(true);
      expect(result.current.entries).toEqual([]);

      release();
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.entries.map(e => e.id)).toEqual(['ok', 'held']);
    });
  });
});
