import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { useEntitlement } from './useEntitlement';
import { rememberPremiumIncluded } from './premiumIncluded';
import type { OwnEntitlementContext } from '@/services/database/entitlement/types';

// MYK9-2598: useEntitlement follows the `premium_included` switch, and uses the
// device's remembered answer when a fresh read is not available.

const mockFetchContext = vi.fn<() => Promise<OwnEntitlementContext>>();
const mockFetchSwitch = vi.fn<() => Promise<boolean>>();

vi.mock('@/services/database/entitlement/context', () => ({
  fetchOwnEntitlementContext: () => mockFetchContext(),
}));
vi.mock('@/services/database/entitlement/premiumIncluded', () => ({
  fetchPremiumIncluded: () => mockFetchSwitch(),
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'user-1' } }),
}));

function freeContext(): OwnEntitlementContext {
  return {
    evaluated_at: new Date().toISOString(),
    paid_tier: 'free',
    paid_expires_at: null,
    grant_type: null,
    grant_status: null,
    grant_starts_at: null,
    grant_ends_at: null,
    scored_show_count: 1,
  };
}

function renderEntitlement() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(() => useEntitlement(), { wrapper });
}

describe('useEntitlement with the premium_included switch', () => {
  beforeEach(() => {
    mockFetchContext.mockReset();
    mockFetchSwitch.mockReset();
  });

  it('switch read on: a free account resolves to included Premium and may write', async () => {
    mockFetchContext.mockResolvedValue(freeContext());
    mockFetchSwitch.mockResolvedValue(true);

    const { result } = renderEntitlement();

    await waitFor(() => expect(result.current.effective?.source).toBe('included'));
    expect(result.current.effective?.tier).toBe('premium');
    expect(result.current.canAuthorizePremium).toBe(true);
    expect(result.current.premiumIncluded).toBe(true);
  });

  it('failed fresh reads with a remembered "on": Premium, no lock', async () => {
    rememberPremiumIncluded(true, new Date().toISOString());
    mockFetchContext.mockRejectedValue(new Error('offline'));
    mockFetchSwitch.mockRejectedValue(new Error('offline'));

    const { result } = renderEntitlement();

    // Never a lock, not even before the failed reads settle.
    expect(result.current.isLoading).toBe(false);
    expect(result.current.effective?.source).toBe('included');
    await waitFor(() => expect(mockFetchSwitch).toHaveBeenCalled());
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.effective?.tier).toBe('premium');
    expect(result.current.isTrusted).toBe(true);
    expect(result.current.canAuthorizePremium).toBe(true);
  });

  it('failed fresh reads with nothing remembered: the lock, as today', async () => {
    mockFetchContext.mockRejectedValue(new Error('offline'));
    mockFetchSwitch.mockRejectedValue(new Error('offline'));

    const { result } = renderEntitlement();

    await waitFor(() => expect(result.current.isError).toBe(true));
    await waitFor(() => expect(result.current.premiumIncluded).toBe(false));
    expect(result.current.effective).toBeNull();
    expect(result.current.canAuthorizePremium).toBe(false);
  });

  it('a remembered "on" with a fresh read that says "off" shows the locks again', async () => {
    rememberPremiumIncluded(true, new Date().toISOString());
    mockFetchContext.mockResolvedValue(freeContext());
    mockFetchSwitch.mockResolvedValue(false);

    const { result } = renderEntitlement();

    await waitFor(() => expect(result.current.premiumIncluded).toBe(false));
    await waitFor(() => expect(result.current.effective?.source).toBe('none'));
    expect(result.current.effective?.tier).toBe('free');
    expect(result.current.canAuthorizePremium).toBe(false);
  });

  it('switch unknown: neutral loading even once the account read has landed', async () => {
    mockFetchContext.mockResolvedValue(freeContext());
    mockFetchSwitch.mockReturnValue(new Promise(() => {}));

    const { result } = renderEntitlement();

    await waitFor(() => expect(mockFetchContext).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(result.current.isLoading).toBe(true);
    expect(result.current.premiumIncluded).toBeNull();
  });
});
