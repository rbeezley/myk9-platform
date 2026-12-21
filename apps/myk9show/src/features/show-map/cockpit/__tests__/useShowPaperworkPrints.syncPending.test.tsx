import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { useShowPaperworkPrints } from '@/features/show-map/cockpit/useShowPaperworkPrints';

type Row = { id: string };
const io = vi.hoisted(() => ({
  syncs: [] as Array<{ showId: string; settle: (result: { success: boolean }) => void }>,
  reads: [] as Array<(rows: Row[]) => void>,
}));

vi.mock('@/services/replication', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  replicatedPaperworkPrintsTable: {
    getByShow: vi.fn(() => new Promise<Row[]>(resolve => void io.reads.push(resolve))),
    getCurrentAuthUserId: async () => 'user-test',
    getSyncMetadata: async () => ({
      tableName: 'paperwork_prints',
      totalRows: 0,
      syncedByAuthUserId: 'user-test',
    }),
    sync: vi.fn(
      (showId: string) =>
        new Promise<{ success: boolean }>(settle => void io.syncs.push({ showId, settle }))
    ),
    subscribe: vi.fn(() => () => {}),
  },
}));

vi.mock('@/features/show-live-sync/showChangeSignal', () => ({
  subscribeToShowChanges: vi.fn(() => () => {}),
}));

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const answerRead = async (rows: Row[]) => {
  await waitFor(() => expect(io.reads.length).toBeGreaterThan(0));
  await act(async () => io.reads.shift()?.(rows));
};

// MYK9-3254 (Codex rounds 4 and 5): on a cold device IndexedDB answers before the server sync, so
// its history is not an answer until that first sync AND the re-read after it have settled.
describe('useShowPaperworkPrints first refresh', () => {
  beforeEach(() => {
    io.syncs = [];
    io.reads = [];
    // One client per test: a rerender must not swap the cache under the hook.
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  it.each([true, false])(
    'stays pending through the sync and the re-read after it (sync success %s)',
    async success => {
      const { result } = renderHook(() => useShowPaperworkPrints('show-1'), { wrapper });
      await answerRead([]);
      expect(result.current.syncPending).toBe(true);

      await act(async () => io.syncs.shift()?.settle({ success }));
      // The sync is done but the re-read has not landed: still not known.
      expect(result.current.syncPending).toBe(true);

      await answerRead([{ id: 'print-1' }]);
      await waitFor(() => expect(result.current.syncPending).toBe(false));
      expect(result.current.data).toEqual([{ id: 'print-1' }]);
      expect(result.current.syncFailed).toBe(!success);

      // A realtime resync does not reopen it.
      act(() => result.current.resync());
      expect(result.current.syncPending).toBe(false);
    }
  );

  // Codex round 6: the switch must reopen the wait even when the show left behind had fully
  // settled, not only while its own sync was still out.
  it('reopens the wait when the secretary switches away from a fully loaded show', async () => {
    const { result, rerender } = renderHook(({ id }) => useShowPaperworkPrints(id), {
      wrapper,
      initialProps: { id: 'show-1' },
    });
    await answerRead([]);
    await act(async () => io.syncs.find(s => s.showId === 'show-1')?.settle({ success: true }));
    await answerRead([{ id: 'print-1' }]);
    await waitFor(() => expect(result.current.syncPending).toBe(false));

    rerender({ id: 'show-2' });
    // Show 1's settled history says nothing about show 2.
    expect(result.current.syncPending).toBe(true);

    await answerRead([]);
    expect(result.current.syncPending).toBe(true);
    await act(async () => io.syncs.find(s => s.showId === 'show-2')?.settle({ success: true }));
    await answerRead([]);
    await waitFor(() => expect(result.current.syncPending).toBe(false));
  });

  it('ignores a slower sync for a show left behind', async () => {
    const { result, rerender } = renderHook(({ id }) => useShowPaperworkPrints(id), {
      wrapper,
      initialProps: { id: 'show-1' },
    });
    await answerRead([]);
    rerender({ id: 'show-2' });
    await answerRead([]);
    const old = io.syncs.find(s => s.showId === 'show-1');
    await act(async () => old?.settle({ success: false }));
    expect(result.current.syncPending).toBe(true);
    expect(result.current.syncFailed).toBe(false);

    await act(async () => io.syncs.find(s => s.showId === 'show-2')?.settle({ success: true }));
    await answerRead([]);
    await waitFor(() => expect(result.current.syncPending).toBe(false));
  });
});
