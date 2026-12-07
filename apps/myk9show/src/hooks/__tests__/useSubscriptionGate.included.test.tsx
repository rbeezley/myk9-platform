import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { useSubscriptionGate } from '../useSubscriptionGate';
import { rememberPremiumIncluded } from '@/features/entitlement/premiumIncluded';
import type { OwnEntitlementContext } from '@/services/database/entitlement/types';

// MYK9-2598: the gate over the REAL useEntitlement, so the switch, the
// remembered answer and the resolver are exercised together.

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
vi.mock('@/hooks/useExhibitorProfile', () => ({
  useExhibitorProfile: () => ({
    profile: { subscription_tier: 'free', subscription_expires_at: null, person: null },
    isLoading: false,
  }),
}));

function context(overrides: Partial<OwnEntitlementContext> = {}): OwnEntitlementContext {
  return {
    evaluated_at: new Date().toISOString(),
    paid_tier: 'free',
    paid_expires_at: null,
    grant_type: null,
    grant_status: null,
    grant_starts_at: null,
    grant_ends_at: null,
    scored_show_count: 1,
    ...overrides,
  };
}

function renderGate(options?: { trialShowCount?: number }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(() => useSubscriptionGate(options), { wrapper });
}

describe('useSubscriptionGate with the premium_included switch', () => {
  beforeEach(() => {
    mockFetchContext.mockReset();
    mockFetchSwitch.mockReset();
  });

  it('a failed fresh read with a remembered "on" shows no lock and opens controls', async () => {
    rememberPremiumIncluded(true, new Date().toISOString());
    mockFetchContext.mockRejectedValue(new Error('offline'));
    mockFetchSwitch.mockRejectedValue(new Error('offline'));

    const { result } = renderGate();

    await waitFor(() => expect(mockFetchSwitch).toHaveBeenCalled());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await waitFor(() => expect(mockFetchContext).toHaveBeenCalled());
    expect(result.current.isPremium).toBe(true);
    expect(result.current.canAuthorizePremium).toBe(true);
  });

  it('"in trial" is false while the switch is still unknown', async () => {
    mockFetchContext.mockResolvedValue(context());
    mockFetchSwitch.mockReturnValue(new Promise(() => {}));

    const { result } = renderGate({ trialShowCount: 1 });

    await waitFor(() => expect(mockFetchContext).toHaveBeenCalled());
    expect(result.current.premiumIncluded).toBeNull();
    expect(result.current.isInTrial).toBe(false);
  });

  it('a failed fresh read with nothing remembered is unknown: no trial, no controls', async () => {
    mockFetchContext.mockRejectedValue(new Error('offline'));
    mockFetchSwitch.mockRejectedValue(new Error('offline'));

    const { result } = renderGate({ trialShowCount: 1 });

    await waitFor(() => expect(mockFetchSwitch).toHaveBeenCalled());
    await waitFor(() => expect(mockFetchContext).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(result.current.premiumIncluded).toBeNull();
    expect(result.current.isLoading).toBe(true);
    expect(result.current.isInTrial).toBe(false);
    expect(result.current.canAuthorizePremium).toBe(false);
  });

  it('a remembered "on" with a fresh read that says "off" shows the lock again', async () => {
    rememberPremiumIncluded(true, new Date().toISOString());
    mockFetchContext.mockResolvedValue(context());
    mockFetchSwitch.mockResolvedValue(false);

    const { result } = renderGate();

    await waitFor(() => expect(result.current.premiumIncluded).toBe(false));
    await waitFor(() => expect(result.current.isPremium).toBe(false));
    expect(result.current.canAuthorizePremium).toBe(false);
  });

  it('"in trial" is false while the switch is on', async () => {
    mockFetchContext.mockResolvedValue(context());
    mockFetchSwitch.mockResolvedValue(true);

    const { result } = renderGate({ trialShowCount: 1 });

    await waitFor(() => expect(result.current.premiumIncluded).toBe(true));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isInTrial).toBe(false);
    expect(result.current.isPremium).toBe(true);
    expect(result.current.hasPaidSubscription).toBe(false);
  });

  it('"in trial" still applies while the switch is off (paid mode unchanged)', async () => {
    mockFetchContext.mockResolvedValue(context());
    mockFetchSwitch.mockResolvedValue(false);

    const { result } = renderGate({ trialShowCount: 1 });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isInTrial).toBe(true);
  });

  it('reports a paid subscription while the switch is on', async () => {
    mockFetchContext.mockResolvedValue(
      context({
        paid_tier: 'premium',
        paid_expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      })
    );
    mockFetchSwitch.mockResolvedValue(true);

    const { result } = renderGate();

    await waitFor(() => expect(result.current.hasPaidSubscription).toBe(true));
    expect(result.current.premiumIncluded).toBe(true);
  });
});
