/** MYK9-3666: the staff counts and the open waitlists come from one fresh server read. */
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

import { useStaffCapacity } from '../useStaffCapacity';

const row = (class_id: string, allow_waitlist: boolean) => ({
  class_id,
  allow_waitlist,
  class_full: true,
  class_remaining: 0,
});

function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 300_000 } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(({ on }) => useStaffCapacity('s1', on), {
    wrapper,
    initialProps: { on: true },
  });
}

describe('useStaffCapacity', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('reads again each time a step asks, and says so while it does', async () => {
    rpc.mockResolvedValueOnce({ data: [row('c1', true), row('c2', false)], error: null });
    const { result, rerender } = setup();
    await waitFor(() => expect(result.current.capacity?.waitlistClassIds).toEqual(new Set(['c1'])));

    rpc.mockResolvedValueOnce({ data: [row('c1', false)], error: null });
    rerender({ on: false });
    rerender({ on: true });
    expect(result.current.isFetching).toBe(true);
    await waitFor(() => expect(result.current.capacity?.waitlistClassIds.size).toBe(0));
    expect(rpc).toHaveBeenCalledWith('get_show_class_judge_day_availability', { p_show_id: 's1' });
  });

  it('a read that fails is unknown, never open', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const { result } = setup();
    await waitFor(() => expect(result.current.isFetching).toBe(false));
    expect(result.current.capacity).toBeUndefined();
  });

  it('a later read that fails does not leave the earlier answer standing', async () => {
    rpc.mockResolvedValueOnce({ data: [row('c1', true)], error: null });
    const { result, rerender } = setup();
    await waitFor(() => expect(result.current.capacity?.waitlistClassIds).toEqual(new Set(['c1'])));

    rpc.mockResolvedValue({ data: null, error: new Error('no answer') });
    rerender({ on: false });
    rerender({ on: true });
    await waitFor(() => expect(result.current.isFetching).toBe(false));
    expect(result.current.capacity).toBeUndefined();
  });
});
