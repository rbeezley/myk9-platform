import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { DevicePayment } from '../deskPaymentDevice';
import { useDeskPaymentsOnDevice } from '../useDeskPaymentsOnDevice';

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  account: vi.fn(),
  ledgerHas: vi.fn(),
  checkRefused: vi.fn(),
}));

vi.mock('../deskPaymentDevice', () => ({
  DESK_PAYMENT_TABLE: 'show_payments',
  DESK_PAYMENTS_CHANGED_EVENT: 'myk9:desk-payments-changed',
  deviceAccount: mocks.account,
  readDeskPaymentsOnDevice: mocks.read,
}));
vi.mock('../sendDeskPayment', () => ({ checkRefusedPayment: mocks.checkRefused }));
vi.mock('@/services/database/show-payments', () => ({
  ledgerHasClientPayment: mocks.ledgerHas,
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

const changed = () => window.dispatchEvent(new Event('myk9:desk-payments-changed'));

describe('useDeskPaymentsOnDevice (MYK9-2479)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.account.mockReturnValue('user-1');
  });

  it("splits this form's payments into mine and a count of other accounts'", async () => {
    mocks.read.mockResolvedValue([
      payment(),
      payment({ mutationId: 'm2', ownerId: 'user-2' }),
      payment({ mutationId: 'm3', enrollmentId: 'form-2' }),
    ]);
    const { result } = renderHook(() => useDeskPaymentsOnDevice('form-1'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.mine.map(p => p.mutationId)).toEqual(['m1']);
    expect(result.current.othersCount).toBe(1);
  });

  it('reports an unreadable device as unknown, never as none', async () => {
    mocks.read.mockRejectedValue(new Error('IndexedDB closed'));
    const { result } = renderHook(() => useDeskPaymentsOnDevice('form-1'));
    await waitFor(() => expect(result.current.status).toBe('unknown'));
  });

  it('marks a payment that left the device confirmed only when the ledger holds it', async () => {
    mocks.read.mockResolvedValue([
      payment(),
      payment({ mutationId: 'm2', clientPaymentId: 'pay-2' }),
    ]);
    const { result } = renderHook(() => useDeskPaymentsOnDevice('form-1'));
    await waitFor(() => expect(result.current.mine).toHaveLength(2));

    mocks.ledgerHas.mockImplementation(async (id: string) => id === 'pay-1');
    mocks.read.mockResolvedValue([]);
    act(changed);
    await waitFor(() => expect(result.current.confirmed).toHaveLength(1));
    expect(result.current.confirmed[0]).toMatchObject({ clientPaymentId: 'pay-1', check: 'found' });

    act(() => result.current.dismissConfirmed('pay-1'));
    expect(result.current.confirmed).toEqual([]);
  });

  it('says a payment left unverified when the ledger cannot be asked', async () => {
    mocks.read.mockResolvedValue([payment()]);
    const { result } = renderHook(() => useDeskPaymentsOnDevice('form-1'));
    await waitFor(() => expect(result.current.mine).toHaveLength(1));
    mocks.ledgerHas.mockRejectedValue(new Error('offline'));
    mocks.read.mockResolvedValue([]);
    act(changed);
    await waitFor(() => expect(result.current.confirmed[0]).toMatchObject({ check: 'unknown' }));
  });

  it('asks the ledger about a refused payment as soon as it is read, once', async () => {
    const refused = payment({ state: 'refused', errorCode: '22023' });
    mocks.read.mockResolvedValue([refused]);
    mocks.checkRefused.mockResolvedValue('not-recorded');
    const { result } = renderHook(() => useDeskPaymentsOnDevice('form-1'));
    await waitFor(() => expect(result.current.refusalChecks).toEqual({ m1: 'not-recorded' }));
    act(changed);
    await waitFor(() => expect(mocks.read).toHaveBeenCalledTimes(2));
    expect(mocks.checkRefused).toHaveBeenCalledTimes(1);

    mocks.checkRefused.mockResolvedValue('unknown');
    act(() => result.current.recheckRefusal(refused));
    await waitFor(() => expect(result.current.refusalChecks).toEqual({ m1: 'unknown' }));
    expect(mocks.checkRefused).toHaveBeenCalledTimes(2);
  });

  it('turns a refusal check that throws into unknown, so Check again is offered', async () => {
    mocks.read.mockResolvedValue([payment({ state: 'refused', errorCode: '22023' })]);
    mocks.checkRefused.mockRejectedValue(new Error('could not remove'));
    const { result } = renderHook(() => useDeskPaymentsOnDevice('form-1'));
    await waitFor(() => expect(result.current.refusalChecks).toEqual({ m1: 'unknown' }));
  });

  it('names the form for a server refresh when one of its payments is found on the ledger', async () => {
    const confirmed = vi.fn();
    window.addEventListener('myk9:desk-payment-confirmed', confirmed);
    try {
      mocks.read.mockResolvedValue([payment()]);
      const { result } = renderHook(() => useDeskPaymentsOnDevice('form-1'));
      await waitFor(() => expect(result.current.mine).toHaveLength(1));
      mocks.ledgerHas.mockResolvedValue(true);
      mocks.read.mockResolvedValue([]);
      act(changed);
      await waitFor(() => expect(confirmed).toHaveBeenCalledTimes(1));
      expect((confirmed.mock.calls[0]![0] as CustomEvent).detail).toEqual({
        enrollmentId: 'form-1',
        clientPaymentId: 'pay-1',
      });
    } finally {
      window.removeEventListener('myk9:desk-payment-confirmed', confirmed);
    }
  });

  it('finds a payment saved on a late entry by that entry, before and after it has a form (MYK9-2481)', async () => {
    mocks.read.mockResolvedValue([
      payment({ mutationId: 'm1', enrollmentId: '', entryId: 'late-1' }),
      payment({ mutationId: 'm2', enrollmentId: '', entryId: 'late-2' }),
    ]);
    const formless = renderHook(() => useDeskPaymentsOnDevice(undefined, ['late-1']));
    await waitFor(() => expect(formless.result.current.status).toBe('ready'));
    expect(formless.result.current.mine.map(p => p.mutationId)).toEqual(['m1']);

    const joined = renderHook(() => useDeskPaymentsOnDevice('form-1', ['entry-9', 'late-1']));
    await waitFor(() => expect(joined.result.current.status).toBe('ready'));
    expect(joined.result.current.mine.map(p => p.mutationId)).toEqual(['m1']);
  });
});
