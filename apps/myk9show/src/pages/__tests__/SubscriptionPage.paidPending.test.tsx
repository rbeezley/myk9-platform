import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import SubscriptionPage from '../SubscriptionPage';
import type { OwnEntitlementContext } from '@/services/database/entitlement/types';

// MYK9-2598: the page over the REAL gate and entitlement hooks. With the switch
// already known to be on, a paid subscriber must not be sent to /account
// before the account read says they are paid: the cancellation controls live
// on this page.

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
    profile: { subscription_tier: 'premium', subscription_expires_at: null, person: null },
    isLoading: false,
  }),
}));
vi.mock('@/components/subscription/SubscriptionManager', () => ({
  SubscriptionManager: () => <div data-testid="subscription-manager" />,
}));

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
});

describe('SubscriptionPage waits for the paid result while the switch is on', () => {
  it('keeps a paid subscriber on the page once the account read lands', async () => {
    let resolveContext: (value: OwnEntitlementContext) => void = () => {};
    mockFetchContext.mockReturnValue(
      new Promise<OwnEntitlementContext>(resolve => {
        resolveContext = resolve;
      })
    );
    mockFetchSwitch.mockResolvedValue(true);

    renderSubscription();

    await waitFor(() => expect(mockFetchSwitch).toHaveBeenCalled());
    // Switch known, paid status not: wait, never redirect.
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(screen.getByRole('status', { name: /loading/i })).toBeInTheDocument();
    expect(screen.queryByText('Account page')).not.toBeInTheDocument();

    resolveContext(paidContext());

    expect(await screen.findByTestId('subscription-manager')).toBeInTheDocument();
    expect(screen.queryByText('Account page')).not.toBeInTheDocument();
  });
});
