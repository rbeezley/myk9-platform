import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import { rememberPremiumIncluded } from '@/features/entitlement/premiumIncluded';
import type { OwnEntitlementContext } from '@/services/database/entitlement/types';
import SubscriptionPage from '../SubscriptionPage';

// MYK9-2598: /subscription never redirects. The real SubscriptionManager,
// useSubscriptionGate and useEntitlement run; only the query layer is mocked.
// Paid promotion shows only when the switch is known off; a confirmed paid
// subscriber keeps billing in every switch state.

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
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'user-1' } }),
}));
vi.mock('@/hooks/useExhibitorProfile', () => ({
  useExhibitorProfile: () => ({
    profile: { subscription_tier: 'free', subscription_expires_at: null, person: null },
    isLoading: false,
  }),
}));
vi.mock('@/context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/lib/supabase', () => {
  // Every billing read resolves to "no row"; only the Billing card is asserted.
  const chain: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'order', 'limit']) chain[method] = () => chain;
  chain.maybeSingle = () => Promise.resolve({ data: null, error: null });
  return { supabase: { from: () => chain, functions: { invoke: vi.fn() } } };
});

function paidContext(): OwnEntitlementContext {
  return {
    evaluated_at: new Date().toISOString(),
    paid_tier: 'premium',
    paid_expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    grant_type: null,
    grant_status: null,
    grant_starts_at: null,
    grant_ends_at: null,
    scored_show_count: 1,
  };
}

function freeContext(): OwnEntitlementContext {
  return { ...paidContext(), paid_tier: 'free', paid_expires_at: null };
}

function renderSubscription() {
  return render(
    <Routes>
      <Route path="/subscription" element={<SubscriptionPage />} />
      <Route path="/account" element={<h1>Account page</h1>} />
    </Routes>,
    { initialRoute: '/subscription' }
  );
}

beforeEach(() => {
  mockFetchContext.mockReset();
  mockFetchSwitch.mockReset();
  window.localStorage.clear();
});

describe('SubscriptionPage and the premium_included switch', () => {
  it('shows billing for a paid subscriber once the paid result arrives behind a remembered on', async () => {
    rememberPremiumIncluded(true, new Date().toISOString());
    let resolveContext: (value: OwnEntitlementContext) => void = () => {};
    mockFetchContext.mockReturnValue(
      new Promise(resolve => {
        resolveContext = resolve;
      })
    );
    mockFetchSwitch.mockResolvedValue(true);

    renderSubscription();
    expect(screen.queryByText('Billing')).not.toBeInTheDocument();

    resolveContext(paidContext());

    expect(await screen.findByText('Billing')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /View Plans/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Account page')).not.toBeInTheDocument();
  });

  it('says Premium is included, with no upgrade or plan promotion, while the switch is on', async () => {
    mockFetchContext.mockResolvedValue(freeContext());
    mockFetchSwitch.mockResolvedValue(true);

    renderSubscription();

    expect(await screen.findByText('Premium is included with your account.')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /View Plans|resubscribe/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('Monthly or annual plans with easy cancellation')
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Account page')).not.toBeInTheDocument();
  });

  it('shows no View Plans while the switch is unknown and the account result is free', async () => {
    mockFetchContext.mockResolvedValue(freeContext());
    mockFetchSwitch.mockReturnValue(new Promise(() => {}));

    renderSubscription();

    expect(await screen.findByText('Checking your account access.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /View Plans/i })).not.toBeInTheDocument();
    expect(
      screen.queryByText('Monthly or annual plans with easy cancellation')
    ).not.toBeInTheDocument();
  });

  it('offers plans only when the switch is known off', async () => {
    mockFetchContext.mockResolvedValue(freeContext());
    mockFetchSwitch.mockResolvedValue(false);

    renderSubscription();

    expect(await screen.findByRole('button', { name: 'View Plans' })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByText('Monthly or annual plans with easy cancellation')).toBeInTheDocument()
    );
  });
});
