/**
 * The sentence a refund note prints, for the dog-level footer and for a
 * withdrawn row alike, so the two can never word the same refund differently.
 *
 * @module MyEntriesPage/modules/refundNoteText
 */

import { formatPaymentCents } from '@/features/payments/moneyPresentation';
import { formatMonthDay } from '@/lib/format/dates';
import type { RefundNote } from './showMoneyState';

export function refundNoteText(note: RefundNote): string {
  if (note.kind === 'unknown' || note.amountCents === null) {
    return `A refund was issued ${formatMonthDay(note.date)}. The amount is shown once we can confirm it.`;
  }
  const amount = formatPaymentCents(note.amountCents, 'USD');
  return note.kind === 'partial'
    ? `Partial refund of ${amount} issued ${formatMonthDay(note.date)}.`
    : `Refunded ${amount} on ${formatMonthDay(note.date)}.`;
}
