import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const read = vi.hoisted(() => ({ getEntriesForShow: vi.fn(), firstOpen: vi.fn() }));
vi.mock('@/services/database/entries', () => ({ getEntriesForShow: read.getEntriesForShow }));
vi.mock('@/services/database/entries/secretaryServerFirst', () => ({
  readFirstOpenEntries: read.firstOpen,
}));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => ({ user: null }) }));
vi.mock('./useRefreshShowEntriesOnOpen', () => ({ useRefreshShowEntriesOnOpen: () => {} }));
vi.mock('@/features/placements/useReconcileLocalPlacements', () => ({
  useReconcileLocalPlacements: () => {},
}));

import { useSecretaryShowEntriesQuery } from './useEntriesDatabase';

const render = (client = new QueryClient()) => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useSecretaryShowEntriesQuery('show-1'), { wrapper });
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe('useSecretaryShowEntriesQuery on a first open (MYK9-3860)', () => {
  it('shows the server list until the normal read answers, then the normal read', async () => {
    let answer!: (value: unknown) => void;
    read.getEntriesForShow.mockReturnValue(new Promise(resolve => (answer = resolve)));
    read.firstOpen.mockResolvedValue([{ id: 'from-server' }]);
    const { result } = render();

    await waitFor(() => expect(result.current.data).toEqual([{ id: 'from-server' }]));
    expect(result.current.isLoading).toBe(false);

    answer({ data: [{ id: 'from-device' }], error: null });
    await waitFor(() => expect(result.current.data).toEqual([{ id: 'from-device' }]));
  });

  it('waits for the normal read when the preview fails', async () => {
    read.firstOpen.mockRejectedValue(new Error('network'));
    read.getEntriesForShow.mockResolvedValue({ data: [{ id: 'from-device' }], error: null });
    const { result } = render();
    await waitFor(() => expect(result.current.data).toEqual([{ id: 'from-device' }]));
  });

  it('asks again when the preview is refused for a change still uploading', async () => {
    read.getEntriesForShow.mockReturnValue(new Promise(() => {}));
    read.firstOpen.mockRejectedValueOnce(new Error('unsaved entry change'));
    read.firstOpen.mockResolvedValue([{ id: 'from-server' }]);
    const { result } = render();
    await waitFor(() => expect(result.current.data).toEqual([{ id: 'from-server' }]), {
      timeout: 4000,
    });
  });

  // Part-way through the save the preview has nothing new to say; dropping it would swap the
  // screen back to a skeleton and close whatever the secretary had opened.
  it('keeps the preview on screen when a later preview read has nothing', async () => {
    read.getEntriesForShow.mockReturnValue(new Promise(() => {}));
    read.firstOpen.mockResolvedValueOnce([{ id: 'from-server' }]).mockResolvedValue(null);
    const client = new QueryClient();
    const { result } = render(client);
    await waitFor(() => expect(result.current.data).toEqual([{ id: 'from-server' }]));

    await client.refetchQueries({ queryKey: ['shows', 'show-1', 'entries', 'first-open'] });
    // React Query tells its subscribers on the next tick.
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(read.firstOpen).toHaveBeenCalledTimes(2);
    expect(result.current.data).toEqual([{ id: 'from-server' }]);
  });
});
