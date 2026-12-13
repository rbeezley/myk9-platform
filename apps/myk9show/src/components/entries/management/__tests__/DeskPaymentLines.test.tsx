import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent, waitFor } from '@/test/utils/testUtils';
import { AuthContext } from '@/context/authContextObject';
import type { AuthContextType } from '@/context/authContextTypes';
import {
  keepDeskPayment,
  listDeskPayments,
  markDeskPaymentRefused,
} from '@/features/payments/deskPayments/deskPaymentStore';
import { DeskPaymentLines } from '../DeskPaymentLines';

const mocks = vi.hoisted(() => ({ record: vi.fn(), liveUser: 'user-a' as string | null }));
vi.mock('@/features/payments/deskPayments/liveSessionUser', () => ({
  readBoundSession: async () =>
    mocks.liveUser ? { userId: mocks.liveUser, client: { bound: mocks.liveUser } } : null,
}));
vi.mock('@/services/database/show-payments', () => ({ recordEnrollmentPayment: mocks.record }));

const PAYMENT = {
  clientPaymentId: 'pay-1',
  ownerId: 'user-a',
  enrollmentId: 'enr-1',
  showId: 'show-1',
  method: 'cash' as const,
  amount: 25,
  receivedOn: '2026-12-12',
  reference: null,
  attempted: false,
};

function renderLines(userId = 'user-a') {
  const auth = { user: { id: userId } } as unknown as AuthContextType;
  return render(
    <AuthContext.Provider value={auth}>
      <DeskPaymentLines enrollmentId="enr-1" />
    </AuthContext.Provider>
  );
}

beforeEach(() => {
  localStorage.clear();
  mocks.record.mockReset();
  mocks.liveUser = 'user-a';
});
afterEach(() => {
  localStorage.clear();
});

describe('DeskPaymentLines (MYK9-2479)', () => {
  it('shows nothing when the device holds no payment for the form', () => {
    renderLines();
    expect(screen.queryByTestId('desk-payment-lines')).not.toBeInTheDocument();
  });

  it('says a waiting payment may not be in the balance and sends on its own', () => {
    keepDeskPayment(PAYMENT);
    renderLines();
    expect(screen.getByTestId('desk-payment-waiting')).toHaveTextContent(
      'Cash $25.00 received Dec 12 is saved on this device and may not be in the balance yet'
    );
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  });

  it.each([false, true])('never says a kept payment is not recorded (attempted: %s)', attempted => {
    keepDeskPayment({ ...PAYMENT, attempted });
    renderLines();
    const line = screen.getByTestId('desk-payment-waiting');
    expect(line).toHaveTextContent('may not be in the balance yet');
    expect(line).toHaveTextContent('Do not record it again');
    expect(line).not.toHaveTextContent(/is not in the balance|not recorded/);
  });

  it('Send now comes back from Sending even if the send fails', async () => {
    keepDeskPayment(PAYMENT);
    mocks.record.mockRejectedValue(new TypeError('Failed to fetch'));
    renderLines();

    await userEvent.click(screen.getByRole('button', { name: 'Send now' }));

    expect(await screen.findByRole('button', { name: 'Send now' })).toBeEnabled();
  });

  it('Send now sends nothing when another account is signed in on this browser', async () => {
    keepDeskPayment(PAYMENT);
    mocks.liveUser = 'user-b';
    renderLines();

    await userEvent.click(screen.getByRole('button', { name: 'Send now' }));

    expect(mocks.record).not.toHaveBeenCalled();
    expect(listDeskPayments()).toHaveLength(1);
  });

  it('Send now sends it under its own id, and the line goes once recorded', async () => {
    keepDeskPayment(PAYMENT);
    mocks.record.mockResolvedValue({ id: 'enr-1', payment_status: 'pending', paid_amount: '25' });
    renderLines();

    await userEvent.click(screen.getByRole('button', { name: 'Send now' }));

    expect(mocks.record).toHaveBeenCalledWith(
      'enr-1',
      expect.objectContaining({ clientPaymentId: 'pay-1', amount: 25 }),
      { bound: 'user-a' }
    );
    await waitFor(() => expect(screen.queryByTestId('desk-payment-lines')).not.toBeInTheDocument());
  });

  it('offers Remove only for a refused payment, and asks first', async () => {
    keepDeskPayment(PAYMENT);
    markDeskPaymentRefused('pay-1', 'myK9Show said: no.');
    renderLines();

    expect(screen.getByTestId('desk-payment-refused')).toHaveTextContent(
      'not recorded. myK9Show said: no. It will not send.'
    );
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(listDeskPayments()).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Yes, remove' }));
    expect(listDeskPayments()).toHaveLength(0);
  });

  it("names no detail of another account's payment, only that it waits", () => {
    keepDeskPayment({ ...PAYMENT, ownerId: 'user-b' });
    renderLines('user-a');
    expect(screen.getByTestId('desk-payment-other-account')).toHaveTextContent(
      'saved on this device under another account'
    );
    expect(screen.queryByText(/\$25\.00/)).not.toBeInTheDocument();
  });
});
