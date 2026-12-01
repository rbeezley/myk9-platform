// Builds the receipt for a check or cash entry. Deno-free so vitest can import it.
//
// MYK9-1999: a receipt is about money, so it carries no free text from the secretary. Her note
// to exhibitors goes in the full confirmation, which send-confirmation-email sends once the
// entry is accepted.

import { brandedEmail, brandedEmailButton } from '../_shared/brandedEmail.ts';
import { judgeLine, RECEIPT_ARMBAND_NOTE } from '../_shared/exhibitorEmailDetails.ts';

/** What a check or cash entry still owes, in plain words. null for any other payment. */
export function payAtShowLine(
  method: 'check' | 'cash' | undefined,
  clubName: string | undefined
): string | null {
  if (method === 'check') {
    return `Pay at the show: check payable to ${clubName || 'the hosting club'}.`;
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

function formatCurrency(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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
  const entriesHtml = data.entries
    .map(
      e =>
        `<tr>
      <td style="padding: 8px 0; border-bottom: 1px solid #f3f4f6;">
        <strong>${escapeHtml(e.dogName)}</strong><br>
        <span style="color: #6b7280; font-size: 14px;">${escapeHtml(e.className)}</span><br>
        <span style="color: #6b7280; font-size: 14px;">${escapeHtml(judgeLine(e.judgeName))}</span>
      </td>
      ${e.armband ? `<td style="padding: 8px 0; border-bottom: 1px solid #f3f4f6; text-align: right; color: #6b7280; font-size: 14px;">#${escapeHtml(e.armband)}</td>` : '<td></td>'}
    </tr>`
    )
    .join('');

  const confirmationSection = data.confirmationNumber
    ? `
      <div style="background-color: #f9fafb; border: 1px solid #e5e7eb; border-radius: 6px; padding: 16px; text-align: center; margin-bottom: 24px;">
        <p style="margin: 0; color: #6b7280; font-size: 14px;">Confirmation Number</p>
        <p style="margin: 4px 0 0; font-size: 20px; font-weight: 600; color: #1a1a1e; font-family: monospace; letter-spacing: 1px;">${escapeHtml(data.confirmationNumber)}</p>
      </div>
`
    : '';

  const discountRow =
    data.discount && data.discount > 0
      ? `
    <table style="width: 100%; margin-bottom: 4px;"><tr>
      <td style="color: #6b7280; font-size: 14px;">Discount</td>
      <td style="color: #059669; font-size: 14px; text-align: right;">-${formatCurrency(data.discount)}</td>
    </tr></table>`
      : '';

  const paymentLine = payAtShowLine(data.payAtShow, data.clubName) ?? data.paymentMethod;

  return brandedEmail({
    title: 'Entry received',
    body: `${confirmationSection}
      <p style="color: #1a1a1e; font-size: 16px;">Hi ${escapeHtml(data.firstName)}, we have your entry for ${escapeHtml(data.showName)}.</p>

      <div style="background-color: #f9fafb; border-radius: 6px; padding: 16px; margin-bottom: 16px;">
        <p style="margin: 0; font-weight: 600; font-size: 18px; color: #1a1a1e;">${escapeHtml(data.showName)}</p>
        <p style="margin: 4px 0 0; color: #6b7280; font-size: 14px;">${escapeHtml(data.showDates)}</p>
        ${data.showLocation ? `<p style="margin: 2px 0 0; color: #6b7280; font-size: 14px;">${escapeHtml(data.showLocation).replace(/\n/g, '<br>')}</p>` : ''}
      </div>

      <h2 style="font-size: 16px; margin: 24px 0 12px; color: #1a1a1e;">Your Entries</h2>
      <table style="width: 100%; border-collapse: collapse;">${entriesHtml}</table>

      <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0 16px;">

      <table style="width: 100%; margin-bottom: 4px;"><tr>
        <td style="color: #6b7280; font-size: 14px;">Subtotal</td>
        <td style="font-size: 14px; text-align: right;">${formatCurrency(data.subtotal)}</td>
      </tr></table>
      ${discountRow}
      <table style="width: 100%; padding-top: 8px; border-top: 1px solid #e5e7eb;"><tr>
        <td style="font-weight: 600; font-size: 18px;">Total</td>
        <td style="font-weight: 600; font-size: 18px; text-align: right;">${formatCurrency(data.total)}</td>
      </tr></table>
      <p style="color: #6b7280; font-size: 14px; margin-top: 4px;">${escapeHtml(paymentLine)}</p>
      ${data.entries.some(e => !e.armband) ? `<p style="color: #6b7280; font-size: 14px;">${RECEIPT_ARMBAND_NOTE}</p>` : ''}
      ${brandedEmailButton(escapeHtml(data.entriesUrl), 'See your entries in My Shows')}

      <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0 16px;">
      <p style="color: #6b7280; font-size: 14px;">Questions? Contact the show secretary.</p>`,
  });
}
