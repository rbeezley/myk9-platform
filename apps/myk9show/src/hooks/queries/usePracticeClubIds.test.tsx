import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePracticeClubIds } from './usePracticeClubIds';

const read = vi.hoisted(() => vi.fn());
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: () => ({ select: () => ({ eq: read }) }) },
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('usePracticeClubIds (MYK9-3679)', () => {
  afterEach(() => {
    localStorage.clear();
    read.mockReset();
  });

  it('reads the practice clubs from the server', async () => {
    read.mockResolvedValue({ data: [{ id: 'practice-club' }], error: null });
    const { result } = renderHook(() => usePracticeClubIds(true), { wrapper });
    await waitFor(() => expect(result.current).toEqual(['practice-club']));
    expect(read).toHaveBeenCalledWith('is_demo', true);
  });

  it('reads nothing while every listed show has its flag', () => {
    const { result } = renderHook(() => usePracticeClubIds(false), { wrapper });
    expect(result.current).toEqual([]);
    expect(read).not.toHaveBeenCalled();
  });
});
