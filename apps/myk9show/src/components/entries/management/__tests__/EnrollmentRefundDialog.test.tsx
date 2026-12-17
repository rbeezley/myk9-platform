import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EnrollmentRefundDialog } from '../EnrollmentRefundDialog';
import { EMPTY_REFUND_DIALOG, type RefundDialog } from '../enrollmentPayment';

function makeState(overrides: Partial<RefundDialog> = {}): RefundDialog {
  return { ...EMPTY_REFUND_DIALOG, open: true, ...overrides };
}

const baseProps = {
  onChange: vi.fn(),
  refundableDollars: 50,
  onClose: vi.fn(),
  onConfirm: vi.fn(),
};

describe('EnrollmentRefundDialog', () => {
  it('explains why the record button is disabled until a positive amount is entered', () => {
    render(<EnrollmentRefundDialog {...baseProps} state={makeState()} />);

    expect(screen.getByRole('button', { name: 'Record money returned' })).toBeDisabled();
    expect(screen.getByText('Enter an amount greater than $0 to record it.')).toBeInTheDocument();
  });

  it('says it only records money already returned and sends none (MYK9-3189)', () => {
    render(<EnrollmentRefundDialog {...baseProps} state={makeState()} />);

    expect(
      screen.getByRole('heading', { name: 'Record money already returned' })
    ).toBeInTheDocument();
    const note = screen.getByTestId('refund-moves-no-money');
    expect(note).toHaveTextContent('It does not send money.');
    expect(note).toHaveTextContent('use Refund payment on the dog’s entry');
  });

  it('above the desk money, shows the limit and keeps the amount typed (MYK9-3189)', () => {
    render(
      <EnrollmentRefundDialog
        {...baseProps}
        refundableDollars={30}
        state={makeState({ amount: '45', isPartial: true })}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'You can record up to $30 returned at the desk.'
    );
    expect(screen.getByLabelText(/Amount returned/i)).toHaveValue(45);
    expect(screen.getByRole('button', { name: 'Record money returned' })).toBeDisabled();
  });

  it('allows exactly the desk money', () => {
    render(
      <EnrollmentRefundDialog
        {...baseProps}
        refundableDollars={30}
        state={makeState({ amount: '30.00', isPartial: true })}
      />
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record money returned' })).toBeEnabled();
  });
});

/**
 * MYK9-2152: when the form's payment record has not loaded, the desk money a refund is capped by
 * is not known. The dialog quotes no figure, pre-fills nothing, and waits for the record.
 */
describe('EnrollmentRefundDialog when the amount is not available', () => {
  it('quotes no figure, says the amount is not available, and cannot be confirmed', () => {
    render(
      <EnrollmentRefundDialog {...baseProps} amountUnknown state={makeState({ amount: '50.00' })} />
    );

    expect(screen.queryByText(/\$50(\.00)?\b/)).not.toBeInTheDocument();
    expect(screen.getByText('Amount not available')).toBeInTheDocument();
    expect(screen.getByTestId('refund-amount-unknown-note')).toHaveTextContent(
      'Record this refund once the form’s payment record loads.'
    );
    expect(screen.queryByText('(pre-filled from paid)')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Amount returned/i)).toHaveValue(null);
    expect(screen.getByLabelText(/Amount returned/i)).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Record money returned' })).toBeDisabled();
  });

  it('quotes the desk money and allows the refund when the amount is known', () => {
    render(<EnrollmentRefundDialog {...baseProps} state={makeState({ amount: '50.00' })} />);

    expect(screen.getByText('$50')).toBeInTheDocument();
    expect(screen.queryByText('Amount not available')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Amount returned/i)).toHaveValue(50);
    expect(screen.getByRole('button', { name: 'Record money returned' })).toBeEnabled();
  });
});
