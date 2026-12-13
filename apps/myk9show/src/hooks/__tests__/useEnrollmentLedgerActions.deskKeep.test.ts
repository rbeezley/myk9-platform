import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '@/context/authContextObject';
import type { AuthContextType } from '@/context/authContextTypes';
import { listDeskPayments } from '@/features/payments/deskPayments/deskPaymentStore';
import { DESK_SEND_TIMEOUT_MS } from '@/features/payments/deskPayments/sendDeskPayment';
import { useEnrollmentLedgerActions } from '../useEnrollmentLedgerActions';

const mocks = vi.hoisted(() => ({
  record: vi.fn(),
  toastError: vi.fn(),
  toastInfo: vi.fn(),
  account: 'user-a' as string | null,
}));

const BOUND = { bound: 'user-a' };
vi.mock('@/features/payments/deskPayments/liveSessionUser', () => ({
  readBoundSession: async () => (mocks.account ? { userId: mocks.account, client: BOUND } : null),
  readStoredSessionUserId: () => mocks.account,
}));

vi.mock('@/services/database/show-payments', () => ({
  recordEnrollmentPayment: mocks.record,
  markEnrollmentPaidOnline: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: mocks.toastError, info: mocks.toastInfo } }));

const PAYMENT = {
  kind: 'payment' as const,
  method: 'cash' as const,
  amount: 25,
  receivedOn: '2026-12-12',
  reference: null,
  clientPaymentId: 'pay-1',
};

const ANSWER = {
  id: 'enr-1',
  payment_status: 'pending',
  paid_amount: '25.00',
  payment_reference: null,
  refund_amount: null,
  refund_notes: null,
  refunded_at: null,
};

function setup(userId: string | null = 'user-a') {
  mocks.account = userId;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const auth = { user: userId ? { id: userId } : null } as unknown as AuthContextType;
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(AuthContext.Provider, { value: auth }, children)
    );
  return renderHook(
    () =>
      useEnrollmentLedgerActions({
        setEntries: vi.fn(),
        showTimeZone: 'America/Chicago',
        showId: 'show-1',
      }),
    { wrapper }
  );
}

let online = true;
beforeEach(() => {
  localStorage.clear();
  online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  mocks.record.mockReset();
  mocks.toastError.mockReset();
  mocks.toastInfo.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('a typed cash or check payment with no connection (MYK9-2479)', () => {
  it('offline: saved on this device under its id, no request made', async () => {
    online = false;
    const { result } = setup();

    let outcome;
    await act(async () => {
      outcome = await result.current.record('enr-1', PAYMENT);
    });

    expect(outcome).toBe('kept');
    expect(mocks.record).not.toHaveBeenCalled();
    expect(listDeskPayments()).toEqual([
      expect.objectContaining({
        clientPaymentId: 'pay-1',
        ownerId: 'user-a',
        enrollmentId: 'enr-1',
        showId: 'show-1',
        amount: 25,
        attempted: false,
        refusal: null,
      }),
    ]);
    expect(mocks.toastInfo).toHaveBeenCalled();
  });

  it('online with no answer (captive Wi-Fi): sent once, then kept under the same id', async () => {
    mocks.record.mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = setup();

    let outcome;
    await act(async () => {
      outcome = await result.current.record('enr-1', PAYMENT);
    });

    expect(outcome).toBe('kept');
    // Sent through the client bound to the session it is stamped with.
    expect(mocks.record).toHaveBeenCalledWith('enr-1', PAYMENT, BOUND);
    // A send began, so it may be recorded: the line must not say it is not.
    expect(listDeskPayments()).toEqual([
      expect.objectContaining({ clientPaymentId: 'pay-1', attempted: true }),
    ]);
  });

  it('a request that hangs is kept after the wait', async () => {
    vi.useFakeTimers();
    mocks.record.mockReturnValue(new Promise(() => {}));
    const { result } = setup();

    let pending: Promise<unknown> = Promise.resolve();
    act(() => {
      pending = result.current.record('enr-1', PAYMENT);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DESK_SEND_TIMEOUT_MS);
    });

    await expect(pending).resolves.toBe('kept');
    expect(listDeskPayments()).toHaveLength(1);
  });

  it('a refusal is never kept: nothing was recorded, and the dialog says why', async () => {
    mocks.record.mockRejectedValue(
      Object.assign(new Error('a payment amount must be greater than zero'), { code: '22023' })
    );
    const { result } = setup();

    let outcome;
    await act(async () => {
      outcome = await result.current.record('enr-1', PAYMENT);
    });

    expect(outcome).toBe('failed');
    expect(listDeskPayments()).toHaveLength(0);
  });

  it('an answer settles it, including a copy kept earlier in another tab', async () => {
    online = false;
    const { result } = setup();
    await act(async () => {
      await result.current.record('enr-1', PAYMENT);
    });
    online = true;
    mocks.record.mockResolvedValue(ANSWER);

    let outcome;
    await act(async () => {
      outcome = await result.current.record('enr-1', PAYMENT);
    });

    expect(outcome).toBe('saved');
    expect(listDeskPayments()).toHaveLength(0);
  });

  it('with no signed-in account it is not kept, and says so', async () => {
    online = false;
    const { result } = setup(null);

    let outcome;
    await act(async () => {
      outcome = await result.current.record('enr-1', PAYMENT);
    });

    expect(outcome).toBe('failed');
    expect(listDeskPayments()).toHaveLength(0);
    expect(mocks.toastError).toHaveBeenCalled();
  });

  it('Paid in Full (no typed amount) is never kept', async () => {
    mocks.record.mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = setup();

    let outcome;
    await act(async () => {
      outcome = await result.current.record('enr-1', { ...PAYMENT, amount: null });
    });

    expect(outcome).toBe('unconfirmed');
    expect(listDeskPayments()).toHaveLength(0);
  });
});
