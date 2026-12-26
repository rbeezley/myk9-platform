import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useServerMoneyAfterDeskPayment } from '../useServerMoneyAfterDeskPayment';
import { announceDeskPaymentConfirmed } from '../deskPaymentIds';

const mocks = vi.hoisted(() => ({ readMoney: vi.fn(), enrollmentsOf: vi.fn() }));

vi.mock('@/services/database/deskPaymentServerState', () => ({
  readEnrollmentsMoney: mocks.readMoney,
  enrollmentsOfClientPayments: mocks.enrollmentsOf,
}));

const form1 = {
  id: 'form-1',
  payment_status: 'paid',
  paid_amount: 50,
  payment_reference: null,
  refund_amount: null,
  refund_notes: null,
  refunded_at: null,
  entries: [{ id: 'entry-1', payment_status: 'paid' }],
};

function uploaded(rowIds: string[]) {
  window.dispatchEvent(
    new CustomEvent('replication:upload-complete', {
      detail: {
        tables: ['show_payments'],
        count: rowIds.length,
        mutations: rowIds.map(rowId => ({ tableName: 'show_payments', rowId })),
      },
    })
  );
}

function setup(showId = 'show-1') {
  const applyAll = vi.fn();
  const reloadEntries = vi.fn();
  const hook = renderHook(
    (props: { showId: string }) =>
      useServerMoneyAfterDeskPayment({ showId: props.showId, applyAll, reloadEntries }),
    { initialProps: { showId } }
  );
  return { applyAll, reloadEntries, hook };
}

describe('useServerMoneyAfterDeskPayment (MYK9-2479)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.enrollmentsOf.mockResolvedValue([]);
  });

  it('gathers a dialog confirmation, line confirmations and an upload into one refresh', async () => {
    mocks.enrollmentsOf.mockResolvedValue(['form-1']);
    mocks.readMoney.mockResolvedValue(new Map([['form-1', form1]]));
    const { applyAll } = setup();

    act(() => {
      announceDeskPaymentConfirmed('form-1');
      announceDeskPaymentConfirmed('form-1');
      uploaded(['pay-1', 'pay-2']);
    });

    await waitFor(() => expect(applyAll).toHaveBeenCalledTimes(1));
    expect(mocks.enrollmentsOf).toHaveBeenCalledTimes(1);
    expect(mocks.enrollmentsOf).toHaveBeenCalledWith(['pay-1', 'pay-2']);
    expect(mocks.readMoney).toHaveBeenCalledTimes(1);
    expect(mocks.readMoney).toHaveBeenCalledWith(['form-1']);
    expect(applyAll).toHaveBeenCalledWith(new Map([['form-1', form1]]));
  });

  it('reloads the entries once when the batch cannot be read', async () => {
    mocks.readMoney.mockRejectedValue(new Error('offline'));
    const { applyAll, reloadEntries } = setup();
    act(() => {
      announceDeskPaymentConfirmed('form-1');
      announceDeskPaymentConfirmed('form-2');
    });
    await waitFor(() => expect(reloadEntries).toHaveBeenCalledTimes(1));
    expect(applyAll).not.toHaveBeenCalled();
  });

  it('drops a refresh still in flight when the secretary switches shows', async () => {
    let fail: (err: Error) => void = () => undefined;
    mocks.readMoney.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    const { applyAll, reloadEntries, hook } = setup('show-1');
    act(() => announceDeskPaymentConfirmed('form-1'));
    await waitFor(() => expect(mocks.readMoney).toHaveBeenCalled());

    hook.rerender({ showId: 'show-2' });
    await act(async () => {
      fail(new Error('offline'));
      await Promise.resolve();
    });
    expect(reloadEntries).not.toHaveBeenCalled();
    expect(applyAll).not.toHaveBeenCalled();
  });

  it('finds the form of a payment saved on a late entry, and reads the entries again (MYK9-2481)', async () => {
    mocks.enrollmentsOf.mockResolvedValue(['form-1']);
    mocks.readMoney.mockResolvedValue(new Map([['form-1', form1]]));
    const { applyAll, reloadEntries } = setup();

    act(() => announceDeskPaymentConfirmed('', 'pay-9'));

    await waitFor(() => expect(reloadEntries).toHaveBeenCalledTimes(1));
    expect(mocks.enrollmentsOf).toHaveBeenCalledWith(['pay-9']);
    expect(applyAll).toHaveBeenCalledWith(new Map([['form-1', form1]]));
  });
});
