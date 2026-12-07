import type { EntryManagementEntry } from '@/types/entry-management-types';

/**
 * MYK9-2806: mark each class a one-class desk refund refunded, so its badge says Refunded and the
 * Pulls row says "Refund recorded", not the form's Partial Refund.
 *
 * The record is the ledger's: a refund row names its class in `show_payments.for_entry_id`
 * (Codex 4877 r1: never inferred from the form's other classes). A class carries the mark only
 * while its own status is `refunded`, so "Payment Due", which reopens it, clears the mark even
 * though the old refund row still names it (plan rule 3).
 */
export function withClassRefundAttribution(
  entries: EntryManagementEntry[],
  classRefundedIds: ReadonlySet<string>
): EntryManagementEntry[] {
  return entries.map(entry => {
    const classRefunded = entry.rawPaymentStatus === 'refunded' && classRefundedIds.has(entry.id);
    if ((entry.classRefunded === true) === classRefunded) return entry;
    return { ...entry, classRefunded };
  });
}

/** The classes already marked, plus the one just refunded: what a ledger write keeps. */
export function classRefundedIdsOf(
  entries: readonly EntryManagementEntry[],
  justRefundedId?: string
): Set<string> {
  const ids = new Set(entries.filter(entry => entry.classRefunded === true).map(entry => entry.id));
  if (justRefundedId) ids.add(justRefundedId);
  return ids;
}

/**
 * MYK9-2828: "Refund: Bravo, Container Novice A", naming the class a one-class desk refund was
 * for, wherever the form's refund is listed. The trial goes in brackets only when the form spans
 * more than one trial, so the same class in two trials is never ambiguous.
 */
export function classRefundLabel(dogName: string, className: string, trialLabel?: string): string {
  const where = trialLabel ? `${className} (${trialLabel})` : className;
  return `Refund: ${dogName}, ${where}`;
}
