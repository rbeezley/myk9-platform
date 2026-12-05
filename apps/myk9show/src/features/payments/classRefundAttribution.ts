import type { EntryManagementEntry } from '@/types/entry-management-types';
import { PaymentStatus } from '@/types/show-registration-types';

/**
 * MYK9-2736: mark each class that a one-class desk refund refunded, so its badge says Refunded
 * and not the form's Partial Refund.
 *
 * A form-wide refund turns every desk class on the form `refunded`. A one-class refund turns only
 * its class `refunded` and leaves the others `paid`. So a `refunded` class on a Partial Refund form
 * that still has a `paid` class was refunded on its own. A real form-wide partial refund has no
 * `paid` class left, and keeps its Partial Refund badges. Reads the entries' own server columns.
 */
export function withClassRefundAttribution(
  entries: EntryManagementEntry[]
): EntryManagementEntry[] {
  const formsWithPaidClass = new Set<string>();
  for (const entry of entries) {
    if (entry.registrationId && entry.rawPaymentStatus === 'paid') {
      formsWithPaidClass.add(entry.registrationId);
    }
  }
  return entries.map(entry => {
    const classRefunded =
      entry.rawPaymentStatus === 'refunded' &&
      entry.enrollmentPaymentStatus === PaymentStatus.PARTIAL_REFUND &&
      Boolean(entry.registrationId) &&
      formsWithPaidClass.has(entry.registrationId);
    if ((entry.classRefunded === true) === classRefunded) return entry;
    return { ...entry, classRefunded };
  });
}
