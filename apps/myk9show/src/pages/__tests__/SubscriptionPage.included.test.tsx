import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import { rememberPremiumIncluded } from '@/features/entitlement/premiumIncluded';
import type { OwnEntitlementContext } from '@/services/database/entitlement/types';
import SubscriptionPage from '../SubscriptionPage';

// MYK9-2598: /subscription never redirects. It always renders its normal page;
// SubscriptionManager says "Premium is included with your account." when true.
// The real useSubscriptionGate and useEntitlement run; only the query layer is mocked.

vi.mock('@/components/subscription/SubscriptionManager', () => ({
  SubscriptionManager: () => <div data-testid="subscription-manager" />,
}));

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
  window.localStorage.clear();
});

describe('SubscriptionPage and the premium_included switch', () => {
  it('keeps a paid subscriber on the page, with billing, once the result arrives behind a remembered on', async () => {
    rememberPremiumIncluded(true, new Date().toISOString());
    let resolveContext: (value: OwnEntitlementContext) => void = () => {};
    mockFetchContext.mockReturnValue(
      new Promise(resolve => {
        resolveContext = resolve;
      })
    );
    mockFetchSwitch.mockResolvedValue(true);

    renderSubscription();

    expect(screen.getByTestId('subscription-manager')).toBeInTheDocument();
    expect(screen.queryByText('Account page')).not.toBeInTheDocument();

    resolveContext(paidContext());
    await waitFor(() => expect(mockFetchContext).toHaveBeenCalled());

    expect(await screen.findByTestId('subscription-manager')).toBeInTheDocument();
    expect(screen.queryByText('Account page')).not.toBeInTheDocument();
  });

  it('renders the page with no redirect while the switch is on and the account is free', async () => {
    mockFetchContext.mockResolvedValue({
      ...paidContext(),
      paid_tier: 'free',
      paid_expires_at: null,
    });
    mockFetchSwitch.mockResolvedValue(true);

    renderSubscription();

    await waitFor(() => expect(mockFetchSwitch).toHaveBeenCalled());
    expect(screen.getByTestId('subscription-manager')).toBeInTheDocument();
    expect(screen.queryByText('Account page')).not.toBeInTheDocument();
  });

  it('renders the page with no redirect while the switch is unknown', () => {
    mockFetchContext.mockReturnValue(new Promise(() => {}));
    mockFetchSwitch.mockReturnValue(new Promise(() => {}));

    renderSubscription();

    expect(screen.getByTestId('subscription-manager')).toBeInTheDocument();
    expect(screen.queryByText('Account page')).not.toBeInTheDocument();
  });
});
