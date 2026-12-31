import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

vi.mock('@/services/database/entries/secretaryStoredRows', () => ({
  readStoredSecretaryRows: async () => [{ id: 'entry-1', check_in_status: 'checked-in' }],
  mergeStoredSecretaryEntries: (current: object[], stored: object[]) =>
    current.map(row => ({ ...row, ...stored[0] })),
}));

import { queryKeys } from '@/lib/queryClient';
import { useShowEntriesRefreshAfterWrite } from '../useShowEntriesRefreshAfterWrite';

describe('useShowEntriesRefreshAfterWrite', () => {
  // MYK9-3860: on a first open the screen shows the preview cache; the other is still empty.
  it('puts the stored rows in the first-open preview too', async () => {
    const client = new QueryClient();
    const key = queryKeys.showEntriesFirstOpen('show-1');
    client.setQueryData(key, [{ id: 'entry-1', check_in_status: 'no-status' }]);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const refetch = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useShowEntriesRefreshAfterWrite('show-1', refetch), {
      wrapper,
    });

    await result.current(['entry-1']);

    expect(client.getQueryData(key)).toEqual([{ id: 'entry-1', check_in_status: 'checked-in' }]);
    expect(client.getQueryData(queryKeys.showEntries('show-1'))).toBeUndefined();
  });
});
