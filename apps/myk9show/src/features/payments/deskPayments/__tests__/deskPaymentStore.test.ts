import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  countUnsentForForm,
  forgetDeskPayment,
  keepDeskPayment,
  listDeskPayments,
  markDeskPaymentRefused,
  subscribeDeskPayments,
} from '../deskPaymentStore';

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

beforeEach(() => {
  localStorage.clear();
});

describe('deskPaymentStore', () => {
  it('keeps one record per id, and the first one wins', () => {
    keepDeskPayment(PAYMENT);
    keepDeskPayment({ ...PAYMENT, amount: 99 });

    expect(listDeskPayments()).toHaveLength(1);
    expect(listDeskPayments()[0]).toMatchObject({ amount: 25, refusal: null });
  });

  it('survives a reload: what is read back is what was written', () => {
    keepDeskPayment(PAYMENT);
    const raw = localStorage.getItem('myk9.deskPayment.pay-1');
    localStorage.clear();
    localStorage.setItem('myk9.deskPayment.pay-1', raw ?? '');

    expect(listDeskPayments()[0]).toMatchObject(PAYMENT);
  });

  it('keeps each payment under its own key, so two tabs never overwrite each other', () => {
    keepDeskPayment(PAYMENT);
    // Another tab keeps a second payment between this tab's read and write.
    localStorage.setItem(
      'myk9.deskPayment.pay-2',
      JSON.stringify({ ...PAYMENT, clientPaymentId: 'pay-2', savedAt: '2026-12-13T00:00:00Z' })
    );
    forgetDeskPayment('pay-1');

    expect(listDeskPayments().map(r => r.clientPaymentId)).toEqual(['pay-2']);
  });

  it('never brings back a settled payment when a late refusal arrives', () => {
    keepDeskPayment(PAYMENT);
    forgetDeskPayment('pay-1');
    markDeskPaymentRefused('pay-1', 'no');

    expect(listDeskPayments()).toHaveLength(0);
    expect(localStorage.getItem('myk9.deskPaymentRefusal.pay-1')).toBeNull();
  });

  it('throws when the device cannot store it, so nothing claims it was saved', () => {
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => keepDeskPayment(PAYMENT)).toThrow();
    setItem.mockRestore();
    expect(listDeskPayments()).toHaveLength(0);
  });

  it('ignores unreadable or malformed storage', () => {
    localStorage.setItem('myk9.deskPayment.pay-1', '{nope');
    expect(listDeskPayments()).toEqual([]);
    localStorage.setItem('myk9.deskPayment.pay-1', JSON.stringify({ ...PAYMENT, amount: null }));
    expect(listDeskPayments()).toEqual([]);
    // A record stored under another payment's key is not trusted.
    localStorage.setItem('myk9.deskPayment.pay-9', JSON.stringify(PAYMENT));
    expect(listDeskPayments()).toEqual([]);
  });

  it('counts unsent payments for a form across accounts, not refused ones', () => {
    keepDeskPayment(PAYMENT);
    keepDeskPayment({ ...PAYMENT, clientPaymentId: 'pay-2', ownerId: 'user-b' });
    keepDeskPayment({ ...PAYMENT, clientPaymentId: 'pay-3' });
    markDeskPaymentRefused('pay-3', 'no');

    expect(countUnsentForForm('enr-1')).toBe(2);
    expect(countUnsentForForm('enr-2')).toBe(0);
  });

  it('tells subscribers about changes, including from another tab', () => {
    const listener = vi.fn();
    const stop = subscribeDeskPayments(listener);
    keepDeskPayment(PAYMENT);
    forgetDeskPayment('pay-1');
    window.dispatchEvent(new StorageEvent('storage', { key: 'myk9.deskPayment.pay-3' }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'something-else' }));
    stop();

    expect(listener.mock.calls.length).toBeGreaterThanOrEqual(3);
    const before = listener.mock.calls.length;
    window.dispatchEvent(new StorageEvent('storage', { key: 'something-else' }));
    expect(listener.mock.calls.length).toBe(before);
  });
});
