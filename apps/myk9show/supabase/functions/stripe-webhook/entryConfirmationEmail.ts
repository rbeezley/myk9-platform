import { brandedEmail } from '../_shared/brandedEmail.ts';
import { buildEntryReceiptBody, buildEntryReceiptPreview } from '../_shared/entryReceiptBody.ts';

export interface StripeEntryConfirmationEmailData {
  exhibitorName: string;
  showName: string;
  showDate: string;
  /** The venue name and street address, one per line (MYK9-1999). */
  showLocation?: string;
  entries: Array<{
    dogName: string;
    className: string;
    classLevel?: string;
    /** The class's confirmed judge; absent prints "Judge to be announced". */
    judgeName?: string | null;
    entryFee: number;
  }>;
  /** Null when unknown (MYK9-2681): the receipt then shows no subtotal or service fee line. */
  subtotal: number | null;
  serviceFee: number | null;
  /** Cents charged to the card: the same figure the success page shows as Order Total. */
  total: number;
  /** Cents charged for entries the show could not accept; their refund is under review. */
  refundPendingCents?: number;
  /** The order's confirmation number, as the success page shows it. Omitted when none exists. */
  confirmationNumber?: string | null;
  /** Where her entries are listed, for example https://myk9show.com/exhibitor/entries. */
  entriesUrl: string;
}

export function renderStripeEntryConfirmationEmail(data: StripeEntryConfirmationEmailData): string {
  return brandedEmail({
    title: 'Entry received',
    preview: buildEntryReceiptPreview({
      showName: data.showName,
      confirmationNumber: data.confirmationNumber ?? null,
    }),
    body: buildEntryReceiptBody({
      firstName: data.exhibitorName,
      confirmationNumber: data.confirmationNumber ?? null,
      showName: data.showName,
      showDates: data.showDate,
      showLocation: data.showLocation,
      entries: data.entries.map(entry => ({
        dogName: entry.dogName,
        className: entry.className,
        classLevel: entry.classLevel,
        judgeName: entry.judgeName,
        entryFeeCents: entry.entryFee,
      })),
      paid: true,
      subtotalCents: data.subtotal,
      serviceFeeCents: data.serviceFee ?? undefined,
      refundPendingCents: data.refundPendingCents,
      totalCents: data.total,
      totalLabel: 'Total charged',
      entriesUrl: data.entriesUrl,
    }),
  });
}
