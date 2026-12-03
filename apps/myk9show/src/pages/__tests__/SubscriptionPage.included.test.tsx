import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import SubscriptionPage from '../SubscriptionPage';

// MYK9-2598: /subscription sends the visitor to /account while the
// premium_included switch is on, unless the account has a paid subscription.

vi.mock('@/components/subscription/SubscriptionManager', () => ({
  SubscriptionManager: () => <div data-testid="subscription-manager" />,
}));

const gate: {
  premiumIncluded: boolean | null;
  hasPaidSubscription: boolean;
  isLoading: boolean;
} = { premiumIncluded: false, hasPaidSubscription: false, isLoading: false };
vi.mock('@/hooks/useSubscriptionGate', () => ({
  useSubscriptionGate: () => ({
    isEarlyAdopter: false,
    foundingUntil: null,
    premiumIncluded: gate.premiumIncluded,
    hasPaidSubscription: gate.hasPaidSubscription,
    isLoading: gate.isLoading,
  }),
}));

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
  gate.premiumIncluded = false;
  gate.hasPaidSubscription = false;
  gate.isLoading = false;
});

describe('SubscriptionPage and the premium_included switch', () => {
  it('sends an account with no paid subscription to /account while on', async () => {
    gate.premiumIncluded = true;
    renderSubscription();

    expect(await screen.findByText('Account page')).toBeInTheDocument();
    expect(screen.queryByTestId('subscription-manager')).not.toBeInTheDocument();
  });

  it('keeps the page for a paid account while on', () => {
    gate.premiumIncluded = true;
    gate.hasPaidSubscription = true;
    renderSubscription();

    expect(screen.getByTestId('subscription-manager')).toBeInTheDocument();
    expect(screen.queryByText('Account page')).not.toBeInTheDocument();
  });

  it('waits, without drawing billing, while the switch is unknown', () => {
    gate.premiumIncluded = null;
    renderSubscription();

    expect(screen.getByRole('status', { name: /loading/i })).toBeInTheDocument();
    expect(screen.queryByTestId('subscription-manager')).not.toBeInTheDocument();
  });

  it('waits while on and the account read is still loading', () => {
    gate.premiumIncluded = true;
    gate.isLoading = true;
    renderSubscription();

    expect(screen.getByRole('status', { name: /loading/i })).toBeInTheDocument();
    expect(screen.queryByText('Account page')).not.toBeInTheDocument();
  });

  it('renders the page while the switch is off', () => {
    renderSubscription();

    expect(screen.getByTestId('subscription-manager')).toBeInTheDocument();
  });
});
