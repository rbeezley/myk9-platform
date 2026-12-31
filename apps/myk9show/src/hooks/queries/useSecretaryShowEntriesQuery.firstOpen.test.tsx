import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const read = vi.hoisted(() => ({ getEntriesForShow: vi.fn() }));
vi.mock('@/services/database/entries', () => read);
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => ({ user: null }) }));
vi.mock('./useRefreshShowEntriesOnOpen', () => ({ useRefreshShowEntriesOnOpen: () => {} }));
vi.mock('@/features/placements/useReconcileLocalPlacements', () => ({
  useReconcileLocalPlacements: () => {},
}));

import { useSecretaryShowEntriesQuery } from './useEntriesDatabase';

describe('useSecretaryShowEntriesQuery on a first open (MYK9-3860)', () => {
  it('reads again once the device copy is saved', async () => {
    let saved!: () => void;
    read.getEntriesForShow.mockImplementationOnce(
      async (_showId: string, options: { onDeviceCopySaved: () => void }) => {
        saved = options.onDeviceCopySaved;
        return { data: [{ id: 'from-server' }], error: null };
      }
    );
    read.getEntriesForShow.mockResolvedValue({ data: [{ id: 'from-device' }], error: null });
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useSecretaryShowEntriesQuery('show-1'), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual([{ id: 'from-server' }]));

    saved();
    await waitFor(() => expect(result.current.data).toEqual([{ id: 'from-device' }]));
  });
});
