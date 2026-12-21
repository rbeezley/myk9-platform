import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { useShowPaperworkPrints } from '@/features/show-map/cockpit/useShowPaperworkPrints';

const sync = vi.hoisted(() => ({
  settle: [] as Array<(result: { success: boolean }) => void>,
}));

vi.mock('@/services/replication', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  replicatedPaperworkPrintsTable: {
    getByShow: vi.fn(async () => []),
    getCurrentAuthUserId: async () => 'user-test',
    getSyncMetadata: async () => ({
      tableName: 'paperwork_prints',
      totalRows: 0,
      syncedByAuthUserId: 'user-test',
    }),
    sync: vi.fn(() => new Promise<{ success: boolean }>(resolve => void sync.settle.push(resolve))),
    subscribe: vi.fn(() => () => {}),
  },
}));

vi.mock('@/features/show-live-sync/showChangeSignal', () => ({
  subscribeToShowChanges: vi.fn(() => () => {}),
}));

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

// MYK9-3254 (Codex round 4): on a cold device IndexedDB answers before the server sync, so its
// empty history is not an answer until that first sync settles, either way.
describe('useShowPaperworkPrints first server sync', () => {
  it.each([true, false])(
    'is pending until the first sync settles (success %s), then stays settled',
    async success => {
      sync.settle = [];
      const { result, rerender } = renderHook(({ id }) => useShowPaperworkPrints(id), {
        wrapper,
        initialProps: { id: 'show-1' },
      });
      await waitFor(() => expect(result.current.data).toEqual([]));
      expect(result.current.syncPending).toBe(true);

      await act(async () => sync.settle.shift()?.({ success }));
      expect(result.current.syncPending).toBe(false);
      expect(result.current.syncFailed).toBe(!success);

      // A realtime resync does not reopen it.
      act(() => result.current.resync());
      expect(result.current.syncPending).toBe(false);

      // Another show starts pending again.
      rerender({ id: 'show-2' });
      expect(result.current.syncPending).toBe(true);
    }
  );
});
