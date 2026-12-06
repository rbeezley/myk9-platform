import { describe, expect, it } from 'vitest';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { PaymentStatus } from '@/types/show-registration-types';
import { getEffectivePaymentStatus } from '@/utils/entryManagementUtils';
import { classRefundedIdsOf, withClassRefundAttribution } from './classRefundAttribution';

function cls(id: string, rawPaymentStatus: string, form: PaymentStatus): EntryManagementEntry {
  return {
    id,
    registrationId: 'form-1',
    rawPaymentStatus,
    paymentStatus:
      rawPaymentStatus === 'refunded' ? PaymentStatus.REFUNDED : PaymentStatus.PAID_ONLINE,
    enrollmentPaymentStatus: form,
  } as EntryManagementEntry;
}

const marked = (entries: EntryManagementEntry[], ids: string[]) =>
  withClassRefundAttribution(entries, new Set(ids));
const badge = (entries: EntryManagementEntry[], ids: string[], id: string) =>
  getEffectivePaymentStatus(marked(entries, ids).find(e => e.id === id)!);

describe('withClassRefundAttribution (MYK9-2806)', () => {
  it('marks the class the ledger names, and shows its sibling as paid', () => {
    const form = [
      cls('a', 'refunded', PaymentStatus.PARTIAL_REFUND),
      cls('b', 'paid', PaymentStatus.PARTIAL_REFUND),
    ];
    expect(badge(form, ['a'], 'a')).toBe(PaymentStatus.REFUNDED);
    expect(badge(form, ['a'], 'b')).not.toBe(PaymentStatus.REFUNDED);
  });

  it('keeps every mark once the last paid class is refunded too (Codex 4877 r1)', () => {
    const form = [
      cls('a', 'refunded', PaymentStatus.REFUNDED),
      cls('b', 'refunded', PaymentStatus.REFUNDED),
    ];
    expect(marked(form, ['a', 'b']).map(e => e.classRefunded)).toEqual([true, true]);
  });

  it('marks nothing on a form-wide partial refund, whatever its siblings are (Codex 4877 r1)', () => {
    const form = [
      cls('a', 'refunded', PaymentStatus.PARTIAL_REFUND),
      cls('card-sibling', 'paid', PaymentStatus.PARTIAL_REFUND),
    ];
    expect(marked(form, []).map(e => e.classRefunded ?? false)).toEqual([false, false]);
    expect(badge(form, [], 'a')).toBe(PaymentStatus.PARTIAL_REFUND);
  });

  it('clears the mark once "Payment Due" reopens the class, though its old row names it', () => {
    const reopened = [{ ...cls('a', 'pending', PaymentStatus.PENDING), classRefunded: true }];
    expect(marked(reopened, ['a'])[0]!.classRefunded).toBe(false);
  });

  it('keeps the marks a write did not touch, and adds the class it refunded', () => {
    const page = [{ ...cls('a', 'refunded', PaymentStatus.PARTIAL_REFUND), classRefunded: true }];
    expect([...classRefundedIdsOf(page, 'b')].sort()).toEqual(['a', 'b']);
    expect([...classRefundedIdsOf(page)]).toEqual(['a']);
  });
});
