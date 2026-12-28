import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useTrialCapacity } from '../useTrialCapacity';

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: { rpc: mocks.rpc } }));

function mount(hasLimits: boolean, isOnline = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useTrialCapacity('show-1', hasLimits, isOnline), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

describe('useTrialCapacity (MYK9-3672)', () => {
  beforeEach(() => {
    mocks.rpc
      .mockReset()
      .mockResolvedValue({ data: [{ trial_id: 't1', trial_remaining: 0 }], error: null });
  });

  it("reads the server's spots left, by trial", async () => {
    const { result } = mount(true);
    await waitFor(() => expect(result.current?.get('t1')).toBe(0));
    expect(mocks.rpc).toHaveBeenCalledWith('get_show_trial_capacity_for_manager', {
      p_show_id: 'show-1',
    });
  });

  it('asks nothing when no trial has a limit', () => {
    expect(mount(false).result.current).toBeNull();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('is unknown, never open, when the read fails', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'no' } });
    const { result } = mount(true);
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });
});
