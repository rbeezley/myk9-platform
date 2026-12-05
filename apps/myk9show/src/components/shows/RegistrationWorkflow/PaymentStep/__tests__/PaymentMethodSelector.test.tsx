import { render, screen } from '@/test/utils/testUtils';
import { fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { PaymentMethodSelector } from '../PaymentMethodSelector';
import { TEST_GUARD_SHOW } from '@/test/utils/paymentResolution';

const baseProps = {
  paymentMethod: '' as const,
  onPaymentMethodChange: vi.fn(),
};

describe('PaymentMethodSelector — check payee (MYK9-2673 batch)', () => {
  it('names the hosting club on the check option and its instructions', () => {
    render(
      <PaymentMethodSelector
        show={TEST_GUARD_SHOW}
        {...baseProps}
        paymentMethod="check"
        hostingClubName="Prairie Dog Club"
        acceptedMethods={{ check: true, cash: false }}
      />
    );
    expect(screen.getByText('Bring check made payable to Prairie Dog Club')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Please bring your check made payable to Prairie Dog Club on the day of the show.'
      )
    ).toBeInTheDocument();
  });
});

describe('PaymentMethodSelector — acceptedMethods filtering', () => {
  it('shows check card when acceptedMethods.check is true', () => {
    render(
      <PaymentMethodSelector
        show={TEST_GUARD_SHOW}
        {...baseProps}
        acceptedMethods={{ check: true, cash: false }}
      />
    );
    expect(screen.getByText('Check (pay at show)')).toBeInTheDocument();
  });

  it('hides check card when acceptedMethods.check is false', () => {
    render(
      <PaymentMethodSelector
        show={TEST_GUARD_SHOW}
        {...baseProps}
        acceptedMethods={{ check: false, cash: false }}
      />
    );
    expect(screen.queryByText('Check (pay at show)')).not.toBeInTheDocument();
  });

  it('shows cash card when acceptedMethods.cash is true', () => {
    render(
      <PaymentMethodSelector
        show={TEST_GUARD_SHOW}
        {...baseProps}
        acceptedMethods={{ check: false, cash: true }}
      />
    );
    expect(screen.getByText('Cash (pay at show)')).toBeInTheDocument();
  });

  it('hides cash card when acceptedMethods.cash is false', () => {
    render(
      <PaymentMethodSelector
        show={TEST_GUARD_SHOW}
        {...baseProps}
        acceptedMethods={{ check: false, cash: false }}
      />
    );
    expect(screen.queryByText('Cash (pay at show)')).not.toBeInTheDocument();
  });

  it('shows all methods when acceptedMethods is not provided (default behaviour)', () => {
    render(<PaymentMethodSelector show={TEST_GUARD_SHOW} {...baseProps} />);
    expect(screen.getByText('Check (pay at show)')).toBeInTheDocument();
    expect(screen.getByText('Cash (pay at show)')).toBeInTheDocument();
  });

  it('shows Credit/Debit Card regardless of acceptedMethods (default allowCardCheckout)', () => {
    render(
      <PaymentMethodSelector
        show={TEST_GUARD_SHOW}
        {...baseProps}
        acceptedMethods={{ check: false, cash: false }}
      />
    );
    expect(screen.getByText('Credit/Debit Card')).toBeInTheDocument();
  });

  it('shows Credit/Debit Card when allowCardCheckout is true (exhibitor self-service)', () => {
    render(
      <PaymentMethodSelector show={TEST_GUARD_SHOW} {...baseProps} allowCardCheckout={true} />
    );
    expect(screen.getByText('Credit/Debit Card')).toBeInTheDocument();
  });

  it('hides Credit/Debit Card when allowCardCheckout is false (on-behalf modes)', () => {
    // stripe-checkout 403s a cart the logged-in organizer doesn't own, so card
    // checkout must not be offered for secretary/admin on-behalf entries.
    render(
      <PaymentMethodSelector show={TEST_GUARD_SHOW} {...baseProps} allowCardCheckout={false} />
    );
    expect(screen.queryByText('Credit/Debit Card')).not.toBeInTheDocument();
  });

  it('explains when online card payment is unavailable', () => {
    render(
      <PaymentMethodSelector
        show={TEST_GUARD_SHOW}
        {...baseProps}
        allowCardCheckout={false}
        cardCheckoutUnavailableReason="Online card payment isn't available for this club. Choose check or cash instead."
      />
    );

    expect(
      screen.getByText(/Online card payment isn't available for this club/)
    ).toBeInTheDocument();
    expect(screen.getByText('Check (pay at show)')).toBeInTheDocument();
    expect(screen.getByText('Cash (pay at show)')).toBeInTheDocument();
  });

  it('hides the secure-checkout redirect notice when allowCardCheckout is false', () => {
    render(
      <PaymentMethodSelector
        show={TEST_GUARD_SHOW}
        {...baseProps}
        paymentMethod="credit_card"
        allowCardCheckout={false}
      />
    );
    expect(
      screen.queryByText(/You'll be taken to our secure checkout to complete payment/)
    ).not.toBeInTheDocument();
  });

  it('tells card payers they will continue to secure checkout', () => {
    render(
      <PaymentMethodSelector show={TEST_GUARD_SHOW} {...baseProps} paymentMethod="credit_card" />
    );

    expect(
      screen.getByText(/You'll be taken to our secure checkout to complete payment/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/Online card payment is coming soon/)).not.toBeInTheDocument();
  });

  // MYK9-1896: paying does not accept an entry ("paid stays pending").
  it('tells card payers their entry goes to the secretary for review, not that it is confirmed', () => {
    render(
      <PaymentMethodSelector show={TEST_GUARD_SHOW} {...baseProps} paymentMethod="credit_card" />
    );

    expect(
      screen.getByText(
        "You'll be taken to our secure checkout to complete payment. Then the show secretary reviews your entries."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/confirmed/i)).not.toBeInTheDocument();
  });
  // The check option's identifying icon must not be a check mark: a tick inside
  // an unselected option reads as "already selected" (entry-wizard-guidance —
  // payment-method options do not use a selection glyph as their icon).
  it('renders no check-mark glyph on the unselected check option', () => {
    render(
      <PaymentMethodSelector show={TEST_GUARD_SHOW} {...baseProps} paymentMethod="credit_card" />
    );

    const checkOption = screen.getByText('Check (pay at show)').closest('button');
    expect(checkOption).not.toBeNull();

    const glyphClasses = Array.from(checkOption!.querySelectorAll('svg')).flatMap(svg =>
      Array.from(svg.classList)
    );
    // lucide stamps `lucide-<icon>`; `check` is the bare tick, `circle-check`
    // is the selection indicator and is absent while another method is selected.
    expect(glyphClasses).not.toContain('lucide-check');
    expect(glyphClasses).not.toContain('lucide-circle-check');
    expect(glyphClasses).toContain('lucide-file-text');
  });
});

describe('PaymentMethodSelector — secretary payment received as (MYK9-677)', () => {
  it('asks Cash or Check and carries the choice with the typed received date', () => {
    const onPaymentDetailsChange = vi.fn();
    render(
      <PaymentMethodSelector
        show={TEST_GUARD_SHOW}
        paymentMethod="secretary_paid"
        allowDeskPayment
        onPaymentMethodChange={vi.fn()}
        onPaymentDetailsChange={onPaymentDetailsChange}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(onPaymentDetailsChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ receivedMethod: 'check' })
    );
    expect(screen.getByRole('button', { name: 'Check' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.change(screen.getByLabelText('Payment Date (received on)'), {
      target: { value: '2026-08-27' },
    });
    expect(onPaymentDetailsChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ receivedMethod: 'check', paymentDate: '2026-08-27' })
    );
  });

  // MYK9-1742: a check from the envelope is recorded by its number.
  it('asks for the check number when the payment was received as a check', () => {
    const onPaymentDetailsChange = vi.fn();
    render(
      <PaymentMethodSelector
        show={TEST_GUARD_SHOW}
        paymentMethod="secretary_paid"
        allowDeskPayment
        onPaymentMethodChange={vi.fn()}
        onPaymentDetailsChange={onPaymentDetailsChange}
      />
    );
    expect(screen.queryByLabelText('Check number')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    fireEvent.change(screen.getByLabelText('Check number'), { target: { value: '4417' } });
    expect(onPaymentDetailsChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ receivedMethod: 'check', paymentReference: '4417' })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cash' }));
    expect(screen.queryByLabelText('Check number')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Receipt #')).toHaveValue('4417');
  });
});

describe('PaymentMethodSelector — desk payment details follow allowDeskPayment', () => {
  it('does not show the "Received as" group for a held secretary_paid when desk payment is not allowed', () => {
    render(
      <PaymentMethodSelector
        show={TEST_GUARD_SHOW}
        {...baseProps}
        paymentMethod="secretary_paid"
        allowDeskPayment={false}
      />
    );
    expect(screen.queryByText('Received as')).not.toBeInTheDocument();
  });

  it('shows the "Received as" group for secretary_paid when desk payment is allowed', () => {
    render(
      <PaymentMethodSelector
        show={TEST_GUARD_SHOW}
        {...baseProps}
        paymentMethod="secretary_paid"
        allowDeskPayment
      />
    );
    expect(screen.getByText('Received as')).toBeInTheDocument();
  });

  it('does not show the group reference for a held group_payment when desk payment is not allowed', () => {
    render(
      <PaymentMethodSelector
        show={TEST_GUARD_SHOW}
        {...baseProps}
        paymentMethod="group_payment"
        allowDeskPayment={false}
      />
    );
    expect(screen.queryByLabelText('Group/Organization Reference')).not.toBeInTheDocument();
  });

  it('shows the group reference for group_payment when desk payment is allowed', () => {
    render(
      <PaymentMethodSelector
        show={TEST_GUARD_SHOW}
        {...baseProps}
        paymentMethod="group_payment"
        allowDeskPayment
      />
    );
    expect(screen.getByLabelText('Group/Organization Reference')).toBeInTheDocument();
  });
});
