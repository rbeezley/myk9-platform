/**
 * MYK9-3883: on a cold mount the payment-readiness read waits for the platform's livemode instead
 * of reading it a second time and then asking again under the resolved key.
 */
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useClubStripeAccount, useClubStripePaymentReadiness } from './useClubStripeAccount';

const livemodeRead = vi.hoisted(() => vi.fn());
const accountRead = vi.hoisted(() => vi.fn());
const rpc = vi.hoisted(() => vi.fn());

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) =>
      table === 'platform_settings'
        ? { select: () => ({ limit: () => ({ maybeSingle: livemodeRead }) }) }
        : { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: accountRead }) }) }) },
    rpc,
  },
}));

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('club payment reads on a cold mount', () => {
  beforeEach(() => {
    livemodeRead.mockReset().mockResolvedValue({ data: { stripe_livemode: true }, error: null });
    accountRead.mockReset().mockResolvedValue({ data: null, error: null });
    rpc.mockReset().mockResolvedValue({ data: true, error: null });
  });

  it('asks for readiness once and reads livemode once', async () => {
    const { result } = renderHook(() => useClubStripePaymentReadiness('club-1'), { wrapper });

    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.data).toBe(true));

    expect(livemodeRead).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls).toEqual([
      ['can_accept_online_entry_payment', { p_club_id: 'club-1', p_livemode: true }],
    ]);
  });

  it('reads the account once and livemode once', async () => {
    const { result } = renderHook(() => useClubStripeAccount('club-1'), { wrapper });

    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(livemodeRead).toHaveBeenCalledTimes(1);
    expect(accountRead).toHaveBeenCalledTimes(1);
  });

  it('ignores a refetch asked for before livemode has answered (the return from Stripe)', async () => {
    const { result } = renderHook(() => useClubStripeAccount('club-1'), { wrapper });
    const firstRefetch = result.current.refetch;

    void result.current.refetch();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(livemodeRead).toHaveBeenCalledTimes(1);
    expect(accountRead).toHaveBeenCalledTimes(1);
    // The return-from-Stripe poll restarts if this changes identity.
    expect(result.current.refetch).toBe(firstRefetch);

    await result.current.refetch();
    expect(accountRead).toHaveBeenCalledTimes(2);
  });

  it('reports an unreadable livemode as an error, not as a wait', async () => {
    livemodeRead.mockResolvedValue({ data: null, error: null });
    const { result } = renderHook(() => useClubStripePaymentReadiness('club-1'), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.isLoading).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });
});
