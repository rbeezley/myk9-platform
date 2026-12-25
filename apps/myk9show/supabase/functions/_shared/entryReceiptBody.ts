// supabase/functions/_shared/entryReceiptBody.ts
//
// The ONE "Entry received" receipt body (MYK9-2653). A check or cash entry
// (send-registration-email) and a card entry (stripe-webhook) used to lay out the
// same entry two ways; both now build this body and wrap it in
// brandedEmail({ title: 'Entry received', body }). Only the payment lines differ.
//
// Both edge-function trees send this email and each deploys on its own, so each
// carries a copy; entryReceiptBody.test.ts keeps the two byte-identical.
//
// Display only: every amount is in CENTS and printed as given. Nothing here
// computes a total.
//
// Pure: no Deno or DOM APIs. Imports are the sibling copies of brandedEmail.ts and
// exhibitorEmailDetails.ts, which exist in both trees.

import { brandedEmailButton } from './brandedEmail.ts';
import { judgeLine, RECEIPT_ARMBAND_NOTE } from './exhibitorEmailDetails.ts';

/**
 * The missing-venue wording, the same as showPublicFacts' VENUE_TO_BE_ANNOUNCED (MYK9-2635). This
 * file has a byte-identical copy in the other function tree, so it imports nothing; a test pins it.
 */
export const RECEIPT_VENUE_TO_BE_ANNOUNCED = 'Venue to be announced';
export interface EntryReceiptEntry {
  dogName: string;
  className: string;
  /** Printed after the class name, e.g. "Novice, A". */
  classLevel?: string | undefined;
  /** The class's confirmed judge; absent prints "Judge to be announced". */
  judgeName?: string | null | undefined;
  /** Printed under the fee once the secretary has assigned one. */
  armband?: string | undefined;
  /** The secretary's decision; absent while the entry waits, and on a card receipt. */
  decision?: 'accepted' | 'removed' | undefined;
  /** Cents; the fee column is left out when no entry carries one. */
  entryFeeCents?: number | undefined;
}

export interface EntryReceiptBodyData {
  firstName: string;
  /** Omitted from the email when null; never a stand-in. */
  confirmationNumber: string | null;
  showName: string;
  showDates: string;
  /** The venue name and street address, one per line; empty prints "Venue to be announced". */
  showLocation?: string | undefined;
  entries: EntryReceiptEntry[];
  /** True for a card receipt: "your paid entries" rather than "your entry". */
  paid?: boolean | undefined;
  /** Null when the paid subtotal is unknown: the Subtotal row is left out, never $0.00. */
  subtotalCents: number | null;
  discountCents?: number | undefined;
  serviceFeeCents?: number | undefined;
  /** Cents charged for entries the show could not accept; their refund is under review. */
  refundPendingCents?: number | undefined;
  totalCents: number;
  /** "Total" for check or cash, "Total charged" for a card. */
  totalLabel: string;
  /** Plain-text payment line under the total (pay at the show, payment method). */
  paymentLine?: string | undefined;
  /** Where her entries are listed, for example https://myk9show.com/exhibitor/entries. */
  entriesUrl: string;
}

/** The inbox preview line for the receipt (MYK9-2654). Escaped; both callers pass it to brandedEmail. */
export function buildEntryReceiptPreview(data: {
  showName: string;
  confirmationNumber: string | null;
}): string {
  const confirmation = data.confirmationNumber
    ? ` Confirmation number ${escapeHtml(data.confirmationNumber)}.`
    : '';
  return `We received your entry for ${escapeHtml(data.showName)}.${confirmation}`;
}

function formatCurrency(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const MUTED = 'color: #6b7280; font-size: 14px;';

/**
 * What the receipt says about armbands (MYK9-3553). Every entry accepted and numbered: say so and
 * name each dog's number. Any entry still due a number: the "later" note. Otherwise (an entry that
 * will not run beside accepted ones) say nothing.
 */
function armbandNote(entries: EntryReceiptEntry[]): string {
  if (entries.length > 0 && entries.every(e => e.decision === 'accepted' && e.armband)) {
    const dogs = [...new Map(entries.map(e => [`${e.dogName}\n${e.armband}`, e])).values()];
    const named = dogs.map((dog, i) => {
      const number = i === 0 ? 'armband number is ' : 'is ';
      return `${dog.dogName}'s ${number}${dog.armband}`;
    });
    const list = new Intl.ListFormat('en-US').format(named);
    return escapeHtml(`Your entry is accepted. ${list}.`);
  }
  return entries.some(e => !e.armband && e.decision !== 'removed') ? RECEIPT_ARMBAND_NOTE : '';
}

function totalRow(label: string, amount: string, amountStyle = 'font-size: 14px;'): string {
  return `<tr>
        <td style="${MUTED} padding: 2px 0;">${label}</td>
        <td style="${amountStyle} padding: 2px 0; text-align: right;">${amount}</td>
      </tr>`;
}

export function buildEntryReceiptBody(data: EntryReceiptBodyData): string {
  const entriesHtml = data.entries
    .map(e => {
      const fee = e.entryFeeCents === undefined ? '' : formatCurrency(e.entryFeeCents);
      const armband = e.armband ? `<span style="${MUTED}">#${escapeHtml(e.armband)}</span>` : '';
      const right = [fee, armband].filter(Boolean).join('<br>');
      const level = e.classLevel ? `, ${escapeHtml(e.classLevel)}` : '';
      return `<tr>
      <td style="padding: 8px 0; border-bottom: 1px solid #f3f4f6;">
        <strong>${escapeHtml(e.dogName)}</strong><br>
        <span style="${MUTED}">${escapeHtml(e.className)}${level}</span><br>
        <span style="${MUTED}">${escapeHtml(judgeLine(e.judgeName))}</span>
      </td>
      <td style="padding: 8px 0; border-bottom: 1px solid #f3f4f6; text-align: right; vertical-align: top;">${right}</td>
    </tr>`;
    })
    .join('');

  const confirmationSection = data.confirmationNumber
    ? `
      <div style="background-color: #f9fafb; border: 1px solid #e5e7eb; border-radius: 6px; padding: 16px; text-align: center; margin-bottom: 24px;">
        <p style="margin: 0; color: #6b7280; font-size: 14px;">Confirmation number</p>
        <p style="margin: 4px 0 0; font-size: 20px; font-weight: 600; color: #1a1a1e; font-family: monospace; letter-spacing: 1px;">${escapeHtml(data.confirmationNumber)}</p>
      </div>
`
    : '';

  const rows =
    data.subtotalCents === null ? [] : [totalRow('Subtotal', formatCurrency(data.subtotalCents))];
  if (data.discountCents && data.discountCents > 0) {
    rows.push(
      totalRow(
        'Discount',
        `-${formatCurrency(data.discountCents)}`,
        'color: #059669; font-size: 14px;'
      )
    );
  }
  if (data.serviceFeeCents !== undefined) {
    rows.push(totalRow('Service fee', formatCurrency(data.serviceFeeCents)));
  }
  if (data.refundPendingCents && data.refundPendingCents > 0) {
    rows.push(
      totalRow(
        'Entries the show could not accept (refund under review)',
        formatCurrency(data.refundPendingCents)
      )
    );
  }

  const paymentLine = data.paymentLine
    ? `<p style="${MUTED} margin-top: 4px;">${escapeHtml(data.paymentLine)}</p>`
    : '';
  const note = armbandNote(data.entries);
  // MYK9-2635: a show with no venue yet says so on every receipt, card or pay at the show.
  const location = `<p style="margin: 2px 0 0; ${MUTED}">${escapeHtml(
    data.showLocation?.trim() || RECEIPT_VENUE_TO_BE_ANNOUNCED
  ).replace(/\n/g, '<br>')}</p>`;

  return `${confirmationSection}
      <p style="color: #1a1a1e; font-size: 16px;">Hi ${escapeHtml(data.firstName)}, we have your ${data.paid ? 'paid entries' : 'entry'} for ${escapeHtml(data.showName)}.</p>

      <div style="background-color: #f9fafb; border-radius: 6px; padding: 16px; margin-bottom: 16px;">
        <p style="margin: 0; font-weight: 600; font-size: 18px; color: #1a1a1e;">${escapeHtml(data.showName)}</p>
        <p style="margin: 4px 0 0; ${MUTED}">${escapeHtml(data.showDates)}</p>
        ${location}
      </div>

      <h2 style="font-size: 16px; margin: 24px 0 12px; color: #1a1a1e;">Your Entries</h2>
      <table style="width: 100%; border-collapse: collapse;">${entriesHtml}</table>

      <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0 16px;">

      <table style="width: 100%; border-collapse: collapse;">
      ${rows.join('\n      ')}
      <tr>
        <td style="font-weight: 600; font-size: 18px; padding-top: 8px; border-top: 1px solid #e5e7eb;">${escapeHtml(data.totalLabel)}</td>
        <td style="font-weight: 600; font-size: 18px; padding-top: 8px; border-top: 1px solid #e5e7eb; text-align: right;">${formatCurrency(data.totalCents)}</td>
      </tr>
      </table>
      ${paymentLine}
      ${note ? `<p style="${MUTED}">${note}</p>` : ''}
      ${brandedEmailButton(escapeHtml(data.entriesUrl), 'See your entries in My Shows')}

      <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0 16px;">
      <p style="${MUTED}">Questions? Contact the show secretary.</p>`;
}
