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

const render = () => {
  const client = new QueryClient();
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
});
