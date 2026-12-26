import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { DeskPaymentLines } from '../DeskPaymentLines';
import type { DevicePayment } from '../deskPaymentDevice';
import type { DeskPaymentsOnDevice } from '../useDeskPaymentsOnDevice';

const mocks = vi.hoisted(() => ({
  checkRefusedPayment: vi.fn(),
  removeSavedPayment: vi.fn(),
  retryFailedMutation: vi.fn(),
}));

vi.mock('../sendDeskPayment', () => ({
  checkRefusedPayment: mocks.checkRefusedPayment,
  removeSavedPayment: mocks.removeSavedPayment,
  refusalText: (error: string | undefined) => error ?? '',
}));
vi.mock('@/services/replication/sharedMutationManager', () => ({
  mutationManager: { retryFailedMutation: mocks.retryFailedMutation },
}));

function payment(overrides: Partial<DevicePayment> = {}): DevicePayment {
  return {
    mutationId: 'm1',
    clientPaymentId: 'pay-1',
    enrollmentId: 'form-1',
    entryId: undefined,
    entryNotSaved: false,
    showId: 'show-1',
    ownerId: 'user-1',
    state: 'waiting',
    errorCode: undefined,
    error: undefined,
    amount: 25,
    method: 'cash',
    receivedOn: '2026-09-17',
    reference: null,
    ...overrides,
  };
}

function device(overrides: Partial<DeskPaymentsOnDevice> = {}): DeskPaymentsOnDevice {
  return {
    status: 'ready',
    mine: [],
    othersCount: 0,
    confirmed: [],
    dismissConfirmed: vi.fn(),
    refusalChecks: {},
    recheckRefusal: vi.fn(),
    ...overrides,
  };
}

describe('DeskPaymentLines (MYK9-2479)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows nothing when the device holds no payment for the form', () => {
    render(<DeskPaymentLines device={device()} paidDollars={0} />);
    expect(screen.queryByTestId('desk-payment-lines')).toBeNull();
  });

  it('says a waiting payment is not confirmed and must not be recorded again', () => {
    render(<DeskPaymentLines device={device({ mine: [payment()] })} paidDollars={0} />);
    expect(screen.getByTestId('desk-payment-waiting')).toHaveTextContent(
      'Not confirmed yet. It sends on its own. Do not record it again.'
    );
  });

  it('says a payment waiting on a late entry that was not saved follows the entry (MYK9-2481)', () => {
    render(
      <DeskPaymentLines
        device={device({
          mine: [payment({ enrollmentId: '', entryId: 'late-1', entryNotSaved: true })],
        })}
        paidDollars={0}
      />
    );
    const line = screen.getByTestId('desk-payment-entry-not-saved');
    expect(line).toHaveTextContent('the late entry it belongs to was not saved');
    expect(line).toHaveTextContent('Do not record it again.');
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('never reads an unreadable device as "no payments"', () => {
    render(<DeskPaymentLines device={device({ status: 'unknown' })} paidDollars={0} />);
    expect(screen.getByTestId('desk-payments-unreadable')).toBeInTheDocument();
  });

  it('offers Try again on a stopped payment and never Remove', () => {
    render(
      <DeskPaymentLines
        device={device({ mine: [payment({ state: 'stopped', errorCode: '42501' })] })}
        paidDollars={0}
      />
    );
    const line = screen.getByTestId('desk-payment-stopped');
    expect(line).toHaveTextContent('Automatic retries stopped');
    expect(line).toHaveTextContent('not allowed to record payments');
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mocks.retryFailedMutation).toHaveBeenCalledWith('m1');
  });

  it('removes a refused payment only after the ledger says it was not recorded', async () => {
    mocks.checkRefusedPayment.mockResolvedValue('not-recorded');
    const refused = payment({ state: 'refused', errorCode: '22023', error: 'Show is closed' });
    render(
      <DeskPaymentLines
        device={device({ mine: [refused], refusalChecks: { m1: 'not-recorded' } })}
        paidDollars={0}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove it from this device' }));
    await waitFor(() => expect(mocks.removeSavedPayment).toHaveBeenCalledWith('m1'));
    expect(mocks.checkRefusedPayment).toHaveBeenCalledWith(refused);
  });

  it.each(['recorded', 'unknown'] as const)(
    'keeps a refused payment when the ledger says %s',
    async check => {
      mocks.checkRefusedPayment.mockResolvedValue(check);
      render(
        <DeskPaymentLines
          device={device({
            mine: [payment({ state: 'refused', errorCode: '22023' })],
            refusalChecks: { m1: 'not-recorded' },
          })}
          paidDollars={0}
        />
      );
      fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
      fireEvent.click(screen.getByRole('button', { name: 'Remove it from this device' }));
      await waitFor(() => expect(mocks.checkRefusedPayment).toHaveBeenCalled());
      expect(mocks.removeSavedPayment).not.toHaveBeenCalled();
    }
  );

  it('offers no Remove until the ledger says a refused payment was never recorded', () => {
    const refused = payment({ state: 'refused', errorCode: '22023', error: 'Show is closed' });
    const recheckRefusal = vi.fn();
    const { rerender } = render(
      <DeskPaymentLines device={device({ mine: [refused], recheckRefusal })} paidDollars={0} />
    );
    expect(screen.getByTestId('desk-payment-refusal-checking')).toHaveTextContent(
      'Checking whether it was recorded. Do not record it again.'
    );
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();

    rerender(
      <DeskPaymentLines
        device={device({ mine: [refused], recheckRefusal, refusalChecks: { m1: 'unknown' } })}
        paidDollars={0}
      />
    );
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(recheckRefusal).toHaveBeenCalledWith(refused);
  });

  it('clears a confirmed line once the paid figure moves', () => {
    const dismissConfirmed = vi.fn();
    const sent = payment();
    const { rerender } = render(
      <DeskPaymentLines device={device({ mine: [sent], dismissConfirmed })} paidDollars={10} />
    );
    const confirmed = device({ confirmed: [{ ...sent, check: 'found' }], dismissConfirmed });
    rerender(<DeskPaymentLines device={confirmed} paidDollars={10} />);
    expect(screen.getByTestId('desk-payment-confirmed')).toHaveTextContent(
      'Confirmed. Updating the balance.'
    );
    expect(dismissConfirmed).not.toHaveBeenCalled();
    rerender(<DeskPaymentLines device={confirmed} paidDollars={35} />);
    expect(dismissConfirmed).toHaveBeenCalledWith('pay-1');
  });

  it('counts another account\u2019s payments without showing them', () => {
    render(<DeskPaymentLines device={device({ othersCount: 2 })} paidDollars={0} />);
    expect(screen.getByTestId('desk-payment-others')).toHaveTextContent(
      '2 payments saved on this device by another account are not confirmed yet.'
    );
  });
});
