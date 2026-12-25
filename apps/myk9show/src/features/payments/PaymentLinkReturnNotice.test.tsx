import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes, useLocation } from 'react-router-dom';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { PaymentLinkReturnNotice } from './PaymentLinkReturnNotice';

const auth = vi.hoisted(() => ({
  value: { user: { id: 'payer-1' } as { id: string } | null, loading: false },
}));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => auth.value }));

const verification = vi.hoisted(() => ({
  pollCheckoutSession: vi.fn(),
  checkCheckoutSession: vi.fn(),
}));
vi.mock('./checkoutVerification', () => verification);

function LocationProbe() {
  const { search } = useLocation();
  return <output data-testid="search">{search}</output>;
}

function renderAt(route: string) {
  return render(
    <Routes>
      <Route
        path="/shows/:id"
        element={
          <>
            <PaymentLinkReturnNotice showId="show-1" showName="Topeka Spring Trial" />
            <LocationProbe />
          </>
        }
      />
    </Routes>,
    { initialRoute: route }
  );
}

describe('PaymentLinkReturnNotice', () => {
  beforeEach(() => {
    auth.value = { user: { id: 'payer-1' }, loading: false };
    verification.pollCheckoutSession.mockReset();
    verification.checkCheckoutSession.mockReset();
  });

  it('renders nothing on a plain show visit', () => {
    renderAt('/shows/show-1');
    expect(screen.queryByTestId('payment-link-return-notice')).toBeNull();
  });

  it('confirms a verified payment by show, amount and confirmation number', async () => {
    verification.pollCheckoutSession.mockResolvedValue({
      success: true,
      verificationStatus: 'succeeded',
      checkoutOutcome: 'paid_entries',
      showId: 'show-1',
      totalAmountCents: 3745,
      confirmationNumber: 'AB12',
    });
    renderAt('/shows/show-1?payment=success&session_id=cs_test_9');

    expect(await screen.findByRole('heading', { name: 'Payment received' })).toBeInTheDocument();
    expect(verification.pollCheckoutSession).toHaveBeenCalledWith('cs_test_9', expect.anything());
    expect(
      screen.getByText('We received your payment of $37.45 for Topeka Spring Trial.')
    ).toBeInTheDocument();
    expect(screen.getByText('AB12')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See it in My Payments' })).toHaveAttribute(
      'href',
      '/exhibitor/payments'
    );
  });

  it('makes no claim about the payment to a signed-out visitor', async () => {
    auth.value = { user: null, loading: false };
    renderAt('/shows/show-1?payment=success&session_id=cs_test_9');

    expect(
      await screen.findByRole('heading', { name: 'Back from the payment page' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/We can't confirm your payment for Topeka Spring Trial here/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/received|accepted|receipt/i)).toBeNull();
    expect(verification.pollCheckoutSession).not.toHaveBeenCalled();
  });

  it('never says "nothing was charged" after a cancel it cannot verify', async () => {
    verification.checkCheckoutSession.mockResolvedValue({
      success: false,
      verificationStatus: 'not_found',
      error: '',
    });
    renderAt('/shows/show-1?payment=cancelled&session_id=cs_test_9');

    expect(
      await screen.findByRole('heading', { name: 'Back from the payment page' })
    ).toBeInTheDocument();
    expect(screen.queryByText(/not (finished|completed)/i)).toBeNull();
    expect(screen.getByText(/If you already paid, do not pay again/)).toBeInTheDocument();
    expect(screen.queryByText(/nothing was charged/i)).toBeNull();
    expect(verification.checkCheckoutSession).toHaveBeenCalledWith('cs_test_9');
  });

  it('says nothing was charged only when the order says the payment failed', async () => {
    verification.checkCheckoutSession.mockResolvedValue({
      success: false,
      verificationStatus: 'failed',
      error: '',
    });
    renderAt('/shows/show-1?payment=cancelled&session_id=cs_test_9');

    expect(
      await screen.findByRole('heading', { name: 'Payment not completed' })
    ).toBeInTheDocument();
    expect(screen.getByText(/nothing was charged/)).toBeInTheDocument();
  });

  it('shows no verdict while the lookup is still running', () => {
    verification.checkCheckoutSession.mockReturnValue(new Promise(() => {}));
    renderAt('/shows/show-1?payment=cancelled&session_id=cs_test_9');

    expect(screen.getByRole('heading', { name: 'Checking your payment' })).toBeInTheDocument();
    expect(screen.queryByText(/Nothing was charged/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dismiss payment message' })).toBeNull();
  });

  it('dismisses by dropping only its own markers from the address', async () => {
    auth.value = { user: null, loading: false };
    const { user } = renderAt('/shows/show-1?tab=classes&payment=cancelled');

    await user.click(await screen.findByRole('button', { name: 'Dismiss payment message' }));

    await waitFor(() => expect(screen.queryByTestId('payment-link-return-notice')).toBeNull());
    expect(screen.getByTestId('search')).toHaveTextContent('?tab=classes');
  });
});
