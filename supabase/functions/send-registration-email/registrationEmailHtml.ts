// Builds the receipt for a check or cash entry. Deno-free so vitest can import it.
//
// MYK9-1999: a receipt is about money, so it carries no free text from the secretary. Her note
// to exhibitors goes in the full confirmation, which send-confirmation-email sends once the
// entry is accepted.
//
// MYK9-2653: the layout is the shared receipt body, the same one the card receipt uses.

import { brandedEmail } from '../_shared/brandedEmail.ts';
import { buildEntryReceiptBody, buildEntryReceiptPreview } from '../_shared/entryReceiptBody.ts';
import { HOST_CLUB_FALLBACK } from '../_shared/showPublicFacts.ts';

/** What a check or cash entry still owes, in plain words. null for any other payment. */
export function payAtShowLine(
  method: 'check' | 'cash' | undefined,
  clubName: string | undefined
): string | null {
  if (method === 'check') {
    return `Pay at the show: check payable to ${clubName || HOST_CLUB_FALLBACK}.`;
  }
  if (method === 'cash') return 'Pay at the show: cash, exact amount.';
  return null;
}

/** 'check' or 'cash' only while the entry is still unpaid; otherwise nothing is owed at the show. */
export function payAtShowMethod(
  paymentMethod: string | null | undefined,
  paymentStatus: string | null | undefined
): 'check' | 'cash' | undefined {
  if (paymentStatus !== 'pending') return undefined;
  return paymentMethod === 'check' || paymentMethod === 'cash' ? paymentMethod : undefined;
}

export function buildRegistrationEmailHtml(data: {
  firstName: string;
  /** Omitted from the email when null; never a stand-in. */
  confirmationNumber: string | null;
  showName: string;
  showDates: string;
  /** The venue name and street address, one per line; empty when the show has neither. */
  showLocation: string;
  entries: Array<{
    dogName: string;
    className: string;
    armband?: string | undefined;
    decision?: 'accepted' | 'removed' | undefined;
    /** The class's confirmed judge; absent prints "Judge to be announced". */
    judgeName?: string | null | undefined;
  }>;
  subtotal: number;
  discount?: number;
  total: number;
  paymentMethod: string;
  /** Where her entries are listed, for example https://myk9show.com/exhibitor/entries. */
  entriesUrl: string;
  /** The hosting club's name, for the check payee line. */
  clubName?: string | undefined;
  /** True while a check or cash entry is still unpaid: the email says to pay at the show. */
  payAtShow?: 'check' | 'cash' | undefined;
}): string {
  return brandedEmail({
    title: 'Entry received',
    preview: buildEntryReceiptPreview(data),
    body: buildEntryReceiptBody({
      firstName: data.firstName,
      confirmationNumber: data.confirmationNumber,
      showName: data.showName,
      showDates: data.showDates,
      showLocation: data.showLocation,
      entries: data.entries.map(e => ({
        dogName: e.dogName,
        className: e.className,
        armband: e.armband,
        decision: e.decision,
        judgeName: e.judgeName,
      })),
      subtotalCents: data.subtotal,
      discountCents: data.discount,
      totalCents: data.total,
      totalLabel: 'Total',
      paymentLine: payAtShowLine(data.payAtShow, data.clubName) ?? data.paymentMethod,
      entriesUrl: data.entriesUrl,
    }),
  });
}
