import type { ReactNode } from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import { createTestQueryClient, renderHook, waitFor } from '@/test/utils/testUtils';

const maybeSingle = vi.fn();
const eq = vi.fn(() => ({ maybeSingle }));
const select = vi.fn(() => ({ eq }));
const from = vi.fn<(table: string) => { select: typeof select }>(() => ({ select }));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: (table: string) => from(table) },
}));

import { useShowClubIsTest } from './useShowClubIsTest';

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={createTestQueryClient()}>{children}</QueryClientProvider>;
}

describe('useShowClubIsTest', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reads the show's club is_demo through the shows embed", async () => {
    maybeSingle.mockResolvedValue({ data: { clubs: { is_demo: true } }, error: null });

    const { result } = renderHook(() => useShowClubIsTest('show-1'), { wrapper });

    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(from).toHaveBeenCalledWith('shows');
    expect(select).toHaveBeenCalledWith('clubs(is_demo)');
    expect(eq).toHaveBeenCalledWith('id', 'show-1');
    expect(result.current.isTestClub).toBe(true);
  });

  it('is not a test club when the club is ordinary or missing', async () => {
    maybeSingle.mockResolvedValue({ data: { clubs: { is_demo: false } }, error: null });
    const ordinary = renderHook(() => useShowClubIsTest('show-1'), { wrapper });
    await waitFor(() => expect(ordinary.result.current.isPending).toBe(false));
    expect(ordinary.result.current.isTestClub).toBe(false);
    expect(ordinary.result.current.isOrdinaryClub).toBe(true);

    maybeSingle.mockResolvedValue({ data: { clubs: null }, error: null });
    const noClub = renderHook(() => useShowClubIsTest('show-2'), { wrapper });
    await waitFor(() => expect(noClub.result.current.isPending).toBe(false));
    expect(noClub.result.current.isTestClub).toBe(false);
    expect(noClub.result.current.isOrdinaryClub).toBe(false);
  });

  it.each([
    ['no show row', null],
    ['a club with no flag', { clubs: { is_demo: null } }],
  ])('is neither a test club nor an ordinary one for %s', async (_name, data) => {
    maybeSingle.mockResolvedValue({ data, error: null });
    const { result } = renderHook(() => useShowClubIsTest('show-3'), { wrapper });
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(result.current.isTestClub).toBe(false);
    expect(result.current.isOrdinaryClub).toBe(false);
  });

  it('is not pending and queries nothing without a show id', () => {
    const { result } = renderHook(() => useShowClubIsTest(undefined), { wrapper });
    expect(result.current).toEqual({
      isTestClub: false,
      isPending: false,
      isOrdinaryClub: false,
    });
    expect(from).not.toHaveBeenCalled();
  });
});
