import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import SubscriptionPage from '../SubscriptionPage';

// MYK9-2598: /subscription shows only while the premium_included switch is
// known to be off, or for a confirmed paid subscription. Switch on: hand off to
// /account. Switch unknown: a neutral line, and no redirect.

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

  it('keeps a paid subscriber on the page when the paid result arrives after the switch is known on', async () => {
    gate.premiumIncluded = true;
    gate.isLoading = true;
    const { rerender } = renderSubscription();

    expect(screen.getByRole('status', { name: 'Checking subscription' })).toBeInTheDocument();
    expect(screen.queryByText('Account page')).not.toBeInTheDocument();

    gate.isLoading = false;
    gate.hasPaidSubscription = true;
    rerender(
      <Routes>
        <Route path="/subscription" element={<SubscriptionPage />} />
        <Route path="/account" element={<h1>Account page</h1>} />
      </Routes>
    );

    expect(await screen.findByTestId('subscription-manager')).toBeInTheDocument();
    expect(screen.queryByText('Account page')).not.toBeInTheDocument();
  });

  it('keeps the page for a paid account while on', () => {
    gate.premiumIncluded = true;
    gate.hasPaidSubscription = true;
    renderSubscription();

    expect(screen.getByTestId('subscription-manager')).toBeInTheDocument();
    expect(screen.queryByText('Account page')).not.toBeInTheDocument();
  });

  it('shows a neutral checking line, with no billing and no redirect, while the switch is unknown', () => {
    gate.premiumIncluded = null;
    renderSubscription();

    expect(screen.getByRole('status', { name: 'Checking subscription' })).toHaveTextContent(
      'Checking your access…'
    );
    expect(screen.queryByTestId('subscription-manager')).not.toBeInTheDocument();
    expect(screen.queryByText('Account page')).not.toBeInTheDocument();
  });

  it('keeps the page for a confirmed paid account while the switch is unknown', () => {
    gate.premiumIncluded = null;
    gate.hasPaidSubscription = true;
    renderSubscription();

    expect(screen.getByTestId('subscription-manager')).toBeInTheDocument();
  });

  it('renders the page while the switch is off', () => {
    renderSubscription();

    expect(screen.getByTestId('subscription-manager')).toBeInTheDocument();
  });
});
