import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useServerMoneyAfterDeskPayment } from '../useServerMoneyAfterDeskPayment';

const mocks = vi.hoisted(() => ({ readMoney: vi.fn(), enrollmentOf: vi.fn() }));

vi.mock('@/services/database/deskPaymentServerState', () => ({
  readEnrollmentMoney: mocks.readMoney,
  enrollmentOfClientPayment: mocks.enrollmentOf,
}));

const money = {
  id: 'form-1',
  payment_status: 'paid',
  paid_amount: 50,
  payment_reference: null,
  refund_amount: null,
  refund_notes: null,
  refunded_at: null,
  entries: [{ id: 'entry-1', payment_status: 'paid' }],
};

function uploaded(mutations: { tableName: string; rowId: string }[]) {
  window.dispatchEvent(
    new CustomEvent('replication:upload-complete', {
      detail: { tables: mutations.map(m => m.tableName), count: mutations.length, mutations },
    })
  );
}

describe('useServerMoneyAfterDeskPayment (MYK9-2479)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("puts the server's form money and entry statuses on the page when asked by form", async () => {
    mocks.readMoney.mockResolvedValue(money);
    const apply = vi.fn();
    const { result } = renderHook(() => useServerMoneyAfterDeskPayment(apply, vi.fn()));
    act(() => result.current('form-1'));
    await waitFor(() => expect(apply).toHaveBeenCalledWith('form-1', money));
  });

  it('finds the form of a payment sent in the background and refreshes it', async () => {
    mocks.enrollmentOf.mockResolvedValue('form-1');
    mocks.readMoney.mockResolvedValue(money);
    const apply = vi.fn();
    renderHook(() => useServerMoneyAfterDeskPayment(apply, vi.fn()));
    act(() =>
      uploaded([
        { tableName: 'show_payments', rowId: 'pay-1' },
        { tableName: 'entries', rowId: 'e' },
      ])
    );
    await waitFor(() => expect(apply).toHaveBeenCalledWith('form-1', money));
    expect(mocks.enrollmentOf).toHaveBeenCalledTimes(1);
    expect(mocks.enrollmentOf).toHaveBeenCalledWith('pay-1');
  });

  it('reloads the entries when the form cannot be read', async () => {
    mocks.readMoney.mockRejectedValue(new Error('offline'));
    const apply = vi.fn();
    const reload = vi.fn();
    const { result } = renderHook(() => useServerMoneyAfterDeskPayment(apply, reload));
    act(() => result.current('form-1'));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(apply).not.toHaveBeenCalled();
  });
});
