/**
 * MYK9-3459: the class hook is used by screens that only need classes, the registration wizard
 * among them. It must not read every saved entry on the device to give them.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { getAllEntries } from '@/services/database/entries';
import { getAllClasses, getClassStatistics } from '@/services/database/classes';
import { useClassStoreCompat } from '../useClassStoreCompat';

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'user-1', is_anonymous: false }, loading: false }),
}));

vi.mock('@/services/database/classes', () => ({
  getAllClasses: vi.fn().mockResolvedValue({ data: [], error: null }),
  getClassStatistics: vi.fn().mockResolvedValue({ data: { total: 0 }, error: null }),
}));

vi.mock('@/services/database/entries', () => ({
  getAllEntries: vi.fn().mockResolvedValue({ data: [], error: null }),
}));

describe('useClassStoreCompat', () => {
  it('reads classes without reading every entry or the class statistics', async () => {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );

    renderHook(() => useClassStoreCompat(), { wrapper });
    await waitFor(() => expect(client.isFetching()).toBe(0));

    expect(getAllClasses).toHaveBeenCalledTimes(1);
    expect(getAllEntries).not.toHaveBeenCalled();
    expect(getClassStatistics).not.toHaveBeenCalled();
  });
});
