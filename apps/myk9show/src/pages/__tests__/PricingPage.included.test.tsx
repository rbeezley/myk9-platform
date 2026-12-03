import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import PricingPage from '../PricingPage';
import { createCheckoutSession } from '@/lib/stripe';
import type { PremiumIncludedState } from '@/features/entitlement/usePremiumIncluded';

// MYK9-2598: /pricing-page follows the premium_included switch.

const { mockToastInfo } = vi.hoisted(() => ({ mockToastInfo: vi.fn() }));
vi.mock('sonner', () => ({
  toast: { info: mockToastInfo, error: vi.fn(), success: vi.fn() },
}));
vi.mock('@/stripe-config', () => ({
  products: {
    premium: {
      priceId: 'price_monthly_test',
      name: 'myK9Show Premium Subscription',
      description: 'test',
      mode: 'subscription',
    },
  },
  annualPriceId: undefined,
}));
vi.mock('@/lib/stripe', () => ({ createCheckoutSession: vi.fn() }));
const authHolder: { user: { id: string } | null } = { user: { id: 'user-1' } };
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: authHolder.user }),
}));
vi.mock('@/components/layout/Footer', () => ({ default: () => null }));
vi.mock('@/features/entitlement/useEntitlement', () => ({
  useEntitlement: () => ({
    effective: {
      tier: 'free',
      status: 'free',
      source: 'none',
      endsAt: null,
      evaluatedAt: new Date().toISOString(),
      trustedUntil: new Date(Date.now() + 60_000).toISOString(),
      analyticsTrial: { status: 'unavailable', scoredShowCount: null, showLimit: 3 },
      foundingGrant: null,
      canManageBilling: false,
    },
    isTrusted: true,
    canAuthorizePremium: false,
    isLoading: false,
    isError: false,
    premiumIncluded: false,
    refetch: vi.fn(),
  }),
}));
const switchHolder: { state: PremiumIncludedState } = {
  state: { included: false, basis: 'fresh', readAt: new Date().toISOString() },
};
vi.mock('@/features/entitlement/usePremiumIncluded', () => ({
  usePremiumIncluded: () => switchHolder.state,
}));

const mockedCheckout = vi.mocked(createCheckoutSession);

function renderPricing() {
  return render(
    <Routes>
      <Route path="/pricing-page" element={<PricingPage />} />
      <Route path="/fees" element={<h1>Fees page</h1>} />
    </Routes>,
    { initialRoute: '/pricing-page' }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  authHolder.user = { id: 'user-1' };
  switchHolder.state = { included: false, basis: 'fresh', readAt: new Date().toISOString() };
});

describe('PricingPage and the premium_included switch', () => {
  it('shows a neutral loading state, never the plans, while the switch is unknown', () => {
    switchHolder.state = { included: null, basis: 'pending', readAt: null };
    renderPricing();

    expect(screen.getByRole('status', { name: /loading/i })).toBeInTheDocument();
    expect(screen.queryByText('$4.99')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /subscribe now/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Fees page')).not.toBeInTheDocument();
  });

  it('sends a signed-in visitor to /fees while the switch is on', async () => {
    switchHolder.state = { included: true, basis: 'fresh', readAt: new Date().toISOString() };
    renderPricing();

    expect(await screen.findByText('Fees page')).toBeInTheDocument();
    expect(screen.queryByText('$4.99')).not.toBeInTheDocument();
  });

  it('sends a signed-out visitor to /fees while the switch is on', async () => {
    authHolder.user = null;
    switchHolder.state = { included: true, basis: 'remembered', readAt: new Date().toISOString() };
    renderPricing();

    expect(await screen.findByText('Fees page')).toBeInTheDocument();
  });

  it('renders the plans while the switch is off', () => {
    renderPricing();

    expect(screen.getByText('$4.99')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /subscribe now/i })).toBeInTheDocument();
  });

  it('a checkout refusal with the included reason sends the person to /fees with the message', async () => {
    mockedCheckout.mockRejectedValue(
      Object.assign(new Error('Everything is included'), { code: 'premium_included' })
    );
    const user = userEvent.setup();
    renderPricing();

    await user.click(screen.getByRole('button', { name: /subscribe now/i }));

    expect(await screen.findByText('Fees page')).toBeInTheDocument();
    expect(mockToastInfo).toHaveBeenCalledWith(
      'Everything is included with your account. There is nothing to pay for.'
    );
  });
});
