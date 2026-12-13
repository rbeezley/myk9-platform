import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@/test/utils/testUtils';
import { AuthContext } from '@/context/authContextObject';
import type { AuthContextType } from '@/context/authContextTypes';
import { keepDeskPayment, listDeskPayments } from '../deskPaymentStore';
import { DeskPaymentSender } from '../DeskPaymentSender';

const mocks = vi.hoisted(() => ({ record: vi.fn(), liveUser: 'user-a' as string | null }));
vi.mock('@/features/payments/deskPayments/liveSessionUser', () => ({
  readBoundSession: async () =>
    mocks.liveUser ? { userId: mocks.liveUser, client: { bound: mocks.liveUser } } : null,
}));
vi.mock('@/services/database/show-payments', () => ({ recordEnrollmentPayment: mocks.record }));

const ANSWER = { id: 'enr-1', payment_status: 'pending', paid_amount: '25' };

function keep(clientPaymentId: string, ownerId: string) {
  keepDeskPayment({
    clientPaymentId,
    ownerId,
    enrollmentId: 'enr-1',
    showId: 'show-1',
    method: 'cash',
    amount: 25,
    receivedOn: '2026-12-12',
    reference: null,
    attempted: false,
  });
}

function renderSender(userId: string | null) {
  const auth = { user: userId ? { id: userId } : null } as unknown as AuthContextType;
  return render(
    <AuthContext.Provider value={auth}>
      <DeskPaymentSender />
    </AuthContext.Provider>
  );
}

let online = true;
beforeEach(() => {
  localStorage.clear();
  online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  mocks.record.mockReset().mockResolvedValue(ANSWER);
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('DeskPaymentSender (MYK9-2479)', () => {
  it("sends the signed-in account's payments, and only those", async () => {
    keep('mine', 'user-a');
    keep('theirs', 'user-b');
    renderSender('user-a');

    await waitFor(() => expect(listDeskPayments().map(r => r.clientPaymentId)).toEqual(['theirs']));
    expect(mocks.record).toHaveBeenCalledTimes(1);
    expect(mocks.record).toHaveBeenCalledWith(
      'enr-1',
      expect.objectContaining({ clientPaymentId: 'mine', amount: 25 }),
      { bound: 'user-a' }
    );
  });

  it('waits while offline and sends when the browser comes back online', async () => {
    online = false;
    keep('mine', 'user-a');
    renderSender('user-a');
    expect(mocks.record).not.toHaveBeenCalled();

    online = true;
    window.dispatchEvent(new Event('online'));

    await waitFor(() => expect(listDeskPayments()).toHaveLength(0));
  });

  it('sends nothing with no account signed in', () => {
    keep('mine', 'user-a');
    renderSender(null);
    expect(mocks.record).not.toHaveBeenCalled();
  });
});
