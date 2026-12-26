import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EnrollmentPartialPaymentDialog } from '../EnrollmentPartialPaymentDialog';
import { EMPTY_PARTIAL_DIALOG, type PartialDialog } from '../enrollmentPayment';

function makeState(overrides: Partial<PartialDialog> = {}): PartialDialog {
  return { ...EMPTY_PARTIAL_DIALOG, open: true, receivedOn: '2026-09-17', ...overrides };
}

const baseProps = {
  onChange: vi.fn(),
  totalDollars: 50,
  paidDollars: 0,
  todayInShowZone: '2026-09-17',
  onClose: vi.fn(),
  onConfirm: vi.fn(),
};

describe('EnrollmentPartialPaymentDialog', () => {
  it('shows the "covers full balance" hint when the amount meets the total', () => {
    render(
      <EnrollmentPartialPaymentDialog {...baseProps} state={makeState({ amountPaid: '50' })} />
    );
    expect(
      screen.getByText('Covers the full balance. This will mark the entry form paid.')
    ).toBeTruthy();
  });

  it('shows the remaining balance when the amount is below the total', () => {
    render(
      <EnrollmentPartialPaymentDialog {...baseProps} state={makeState({ amountPaid: '20' })} />
    );
    expect(screen.getByText('Still due after this payment: $30')).toBeTruthy();
  });

  it('subtracts what was already paid: $35 paid, $10 more leaves $5 (MYK9-677)', () => {
    render(
      <EnrollmentPartialPaymentDialog
        {...baseProps}
        paidDollars={35}
        state={makeState({ amountPaid: '10' })}
      />
    );
    expect(screen.getByText('Still due after this payment: $5')).toBeTruthy();
  });

  it('treats $15 on top of $35 paid as covering a $50 balance', () => {
    render(
      <EnrollmentPartialPaymentDialog
        {...baseProps}
        paidDollars={35}
        state={makeState({ amountPaid: '15' })}
      />
    );
    expect(
      screen.getByText('Covers the full balance. This will mark the entry form paid.')
    ).toBeTruthy();
  });

  it('offers a received-on date capped at today on the show calendar', () => {
    render(<EnrollmentPartialPaymentDialog {...baseProps} state={makeState()} />);
    const input = screen.getByLabelText('Received on') as HTMLInputElement;
    expect(input.value).toBe('2026-09-17');
    expect(input.max).toBe('2026-09-17');
  });

  it('renders no hint until a valid amount is entered', () => {
    render(<EnrollmentPartialPaymentDialog {...baseProps} state={makeState()} />);
    expect(screen.queryByText(/Covers full balance/)).toBeNull();
    expect(screen.queryByText(/Still due after this payment/)).toBeNull();
    expect(
      screen.getByText('Enter a payment amount greater than $0 to record this payment.')
    ).toBeInTheDocument();
  });

  it('disables the record button until an amount and a method are given (MYK9-3189)', () => {
    const { rerender } = render(
      <EnrollmentPartialPaymentDialog {...baseProps} state={makeState()} />
    );
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeDisabled();

    // A method alone is not enough either: the amount is still required.
    rerender(
      <EnrollmentPartialPaymentDialog {...baseProps} state={makeState({ method: 'cash' })} />
    );
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeDisabled();

    // No method is chosen for the secretary: an amount alone is not enough.
    rerender(
      <EnrollmentPartialPaymentDialog {...baseProps} state={makeState({ amountPaid: '10' })} />
    );
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeDisabled();
    expect(screen.getByText('Choose cash or check to continue.')).toBeInTheDocument();

    rerender(
      <EnrollmentPartialPaymentDialog
        {...baseProps}
        state={makeState({ amountPaid: '10', method: 'check' })}
      />
    );
    expect(screen.getByRole('button', { name: 'Record $10 check payment' })).toBeEnabled();
  });

  it('reveals the check-number field only when the check method is active', () => {
    const { rerender } = render(
      <EnrollmentPartialPaymentDialog {...baseProps} state={makeState({ method: 'cash' })} />
    );
    expect(screen.queryByPlaceholderText('Check number (optional)')).toBeNull();

    rerender(
      <EnrollmentPartialPaymentDialog {...baseProps} state={makeState({ method: 'check' })} />
    );
    expect(screen.getByPlaceholderText('Check number (optional)')).toBeTruthy();
  });

  it('fires onConfirm from the record button, which repeats the amount and method', () => {
    const onConfirm = vi.fn();
    render(
      <EnrollmentPartialPaymentDialog
        {...baseProps}
        onConfirm={onConfirm}
        state={makeState({ amountPaid: '25', method: 'cash' })}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Record $25 cash payment' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('starts with no method chosen and asks how the payment arrived (MYK9-3189)', () => {
    render(<EnrollmentPartialPaymentDialog {...baseProps} state={makeState()} />);
    expect(screen.getByText('How did the payment arrive?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cash' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Check' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('leads with what is still due, with the total and payments below it (MYK9-3189)', () => {
    render(
      <EnrollmentPartialPaymentDialog
        {...baseProps}
        totalDollars={270}
        paidDollars={180}
        state={makeState()}
      />
    );
    const balance = screen.getByTestId('partial-payment-balance');
    expect(balance).toHaveTextContent('Still due $90');
    expect(balance).toHaveTextContent('Total $270 · Paid so far $180');
    expect(screen.queryByText(/Total due/)).toBeNull();
  });

  it('says when the amount is more than is still due (MYK9-3189)', () => {
    render(
      <EnrollmentPartialPaymentDialog
        {...baseProps}
        totalDollars={270}
        paidDollars={180}
        state={makeState({ amountPaid: '270', method: 'cash' })}
      />
    );
    expect(screen.getByTestId('partial-payment-excess')).toHaveTextContent(
      'This is $180 more than the $90 still due.'
    );
    expect(screen.queryByText(/Covers the full balance/)).toBeNull();
    // Flagged, not refused: the secretary may have really taken more.
    expect(screen.getByRole('button', { name: 'Record $270 cash payment' })).toBeEnabled();
  });

  it('quotes no balance when the payment record has not loaded', () => {
    render(
      <EnrollmentPartialPaymentDialog
        {...baseProps}
        amountUnknown
        state={makeState({ amountPaid: '500', method: 'cash' })}
      />
    );
    expect(screen.getByText('Amount not available')).toBeInTheDocument();
    expect(screen.queryByTestId('partial-payment-excess')).toBeNull();
    expect(screen.queryByTestId('partial-payment-balance')).toBeNull();
  });
  describe('MYK9-2479 desk payments', () => {
    it('locks the fields and Cancel while the payment is being saved', () => {
      render(
        <EnrollmentPartialPaymentDialog
          {...baseProps}
          saveStatus="saving"
          state={makeState({ amountPaid: '25', method: 'cash' })}
        />
      );
      expect(screen.getByLabelText('Amount received now ($)')).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Record $25 cash payment' })).toBeDisabled();
    });

    it('refuses a received-on date after today', () => {
      render(
        <EnrollmentPartialPaymentDialog
          {...baseProps}
          state={makeState({ amountPaid: '25', method: 'cash', receivedOn: '2026-09-18' })}
        />
      );
      expect(screen.getByRole('button', { name: 'Record $25 cash payment' })).toBeDisabled();
    });

    it('shows the waiting note and offers no balance projection', () => {
      render(
        <EnrollmentPartialPaymentDialog
          {...baseProps}
          deskNote="A payment on this device is not confirmed yet."
          state={makeState({ amountPaid: '20', method: 'cash' })}
        />
      );
      expect(screen.getByTestId('partial-payment-desk-note')).toHaveTextContent(
        'A payment on this device is not confirmed yet.'
      );
      expect(screen.queryByText('Still due after this payment: $30')).toBeNull();
      expect(screen.queryByText(/Covers the full balance/)).toBeNull();
    });
  });
});
