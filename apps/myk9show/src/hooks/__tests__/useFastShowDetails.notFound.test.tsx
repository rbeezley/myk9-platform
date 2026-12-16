import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFastShowDetails } from '../useFastShowDetails';

// MYK9-3115: a valid UUID that matches no show (never existed, or deleted) must settle as
// "no show", not stay loading or fail on mapping a null row.

const getShowById = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'u1', is_anonymous: false }, loading: false }),
}));
vi.mock('@/store/showStore', () => ({
  useShowStore: (selector?: (s: { shows: never[] }) => unknown) =>
    selector ? selector({ shows: [] }) : { shows: [] },
}));
vi.mock('@/hooks/queries/useShowsDatabase', () => ({
  showQueryKeys: {
    detail: (id: string) => ['shows', 'detail', id],
    lists: () => ['shows', 'list'],
  },
}));
vi.mock('@/services/database/shows', () => ({ getShowById }));

const MISSING_ID = '00000000-0000-4000-8000-000000000000';

describe('useFastShowDetails: show that does not exist', () => {
  let queryClient: QueryClient;
  beforeEach(() => {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    getShowById.mockReset();
    getShowById.mockResolvedValue({ data: null, error: null });
  });

  it('stops loading with no show and no error', async () => {
    const { result } = renderHook(() => useFastShowDetails(MISSING_ID), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>{children}</MemoryRouter>
        </QueryClientProvider>
      ),
    });
    await waitFor(() => expect(getShowById).toHaveBeenCalledWith(MISSING_ID));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.show).toBeNull();
    expect(result.current.isError).toBe(false);
  });
});
