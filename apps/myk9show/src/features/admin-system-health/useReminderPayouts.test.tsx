import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const read = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ in: read }) }) },
}));
vi.mock('@/lib/networkUtils', () => ({ useOnlineStatus: () => true }));

import { useReminderPayoutStatuses } from './useReminderPayouts';

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('useReminderPayoutStatuses', () => {
  beforeEach(() => vi.clearAllMocks());

  it('answers for the ids it asked about', async () => {
    read.mockResolvedValue({ data: [{ id: 'p1', status: 'held' }], error: null });
    const { result } = renderHook(() => useReminderPayoutStatuses(['p1', 'p2']), { wrapper });

    await waitFor(() => expect(result.current.payouts).not.toBeNull());
    expect(read).toHaveBeenCalledWith('id', ['p1', 'p2']);
    expect(result.current.payouts?.statuses.get('p1')).toBe('held');
    expect(result.current.payouts?.asked.has('p2')).toBe(true);
  });

  it('answers unknown when the read fails', async () => {
    read.mockResolvedValue({ data: null, error: new Error('denied') });
    const { result } = renderHook(() => useReminderPayoutStatuses(['p1']), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.payouts).toBeNull();
  });
});
