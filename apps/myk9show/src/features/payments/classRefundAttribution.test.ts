import { describe, expect, it } from 'vitest';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { PaymentStatus } from '@/types/show-registration-types';
import { getEffectivePaymentStatus } from '@/utils/entryManagementUtils';
import { withClassRefundAttribution } from './classRefundAttribution';

function cls(
  id: string,
  rawPaymentStatus: string,
  form: PaymentStatus,
  registrationId = 'form-1'
): EntryManagementEntry {
  return {
    id,
    registrationId,
    rawPaymentStatus,
    paymentStatus:
      rawPaymentStatus === 'refunded' ? PaymentStatus.REFUNDED : PaymentStatus.PAID_ONLINE,
    enrollmentPaymentStatus: form,
  } as EntryManagementEntry;
}

const badge = (entries: EntryManagementEntry[], id: string) =>
  getEffectivePaymentStatus(withClassRefundAttribution(entries).find(e => e.id === id)!);

describe('withClassRefundAttribution (MYK9-2736)', () => {
  it('shows a class refunded on its own as Refunded, and its sibling as paid', () => {
    // Codex 4877 r2: the refunded class read Partial Refund, the form's status.
    const form = [
      cls('a', 'refunded', PaymentStatus.PARTIAL_REFUND),
      cls('b', 'paid', PaymentStatus.PARTIAL_REFUND),
    ];
    expect(badge(form, 'a')).toBe(PaymentStatus.REFUNDED);
    expect(badge(form, 'b')).not.toBe(PaymentStatus.REFUNDED);
  });

  it('keeps a real form-wide partial refund as Partial Refund on every class', () => {
    const form = [
      cls('a', 'refunded', PaymentStatus.PARTIAL_REFUND),
      cls('b', 'refunded', PaymentStatus.PARTIAL_REFUND),
    ];
    expect(badge(form, 'a')).toBe(PaymentStatus.PARTIAL_REFUND);
    expect(badge(form, 'b')).toBe(PaymentStatus.PARTIAL_REFUND);
  });

  it("does not read another form's paid class as a sibling", () => {
    const entries = [
      cls('a', 'refunded', PaymentStatus.PARTIAL_REFUND, 'form-1'),
      cls('x', 'paid', PaymentStatus.PAID_BY_CHECK, 'form-2'),
    ];
    expect(badge(entries, 'a')).toBe(PaymentStatus.PARTIAL_REFUND);
  });

  it('drops the mark once "Payment Due" reopens the class', () => {
    const [marked] = withClassRefundAttribution([
      cls('a', 'refunded', PaymentStatus.PARTIAL_REFUND),
      cls('b', 'paid', PaymentStatus.PARTIAL_REFUND),
    ]);
    const reopened = {
      ...marked!,
      rawPaymentStatus: 'pending',
      paymentStatus: PaymentStatus.PENDING,
    };
    expect(getEffectivePaymentStatus(reopened)).not.toBe(PaymentStatus.REFUNDED);
  });
});
