/**
 * Every word of the site-admin override form (MYK9-1596). Plain words, the
 * consequence in numbers, no em dashes.
 */
import { formatCurrency } from '@/utils/format';
import { objectNoun, joinWords } from './deleteObjectCopy';
import type { DeleteObjectKind, DeletePreview } from './deleteTypes';

const entries = (n: number) => (n === 1 ? 'entry' : 'entries');

/**
 * "Deleting anyway removes 14 paid entries, $420.00 recorded, and 3 scored entries.
 * No refund is issued." MYK9-3114: a show blocked only by other money records
 * (refunds, desk payments, card orders, checkouts, payment links) says how many
 * stay on file.
 */
export function overrideConsequence(preview: DeletePreview): string {
  const parts: string[] = [];
  if (preview.paid > 0) {
    parts.push(
      `${preview.paid} paid ${entries(preview.paid)}, ${formatCurrency(preview.paid_amount)} recorded`
    );
  }
  if (preview.scored > 0) {
    parts.push(`${preview.scored} scored ${entries(preview.scored)}`);
  }
  const removes =
    parts.length > 0
      ? `Deleting anyway removes ${joinWords(parts)}.`
      : 'Deleting anyway removes it.';
  const money =
    preview.money > 0
      ? ` ${preview.money} payment or checkout ${preview.money === 1 ? 'record stays' : 'records stay'} on file.`
      : '';
  return `${removes}${money} No refund is issued.`;
}

/** The online payments that stay captured. Only when some were paid by card with no refund. */
export function stripeWarning(preview: DeletePreview): string {
  const n = preview.stripe_retained;
  return `${n} of these ${entries(n)} still ${n === 1 ? 'holds' : 'hold'} money paid online, ${formatCurrency(
    preview.stripe_retained_amount
  )} in all after any refunds. That money stays captured in Stripe and myK9 does not refund it. Refund these entries in myK9 first if the money should go back, never in the Stripe dashboard.`;
}

export const OVERRIDE_HEADING = 'Delete anyway (site admin)';

export function nameLabel(kind: DeleteObjectKind, name: string): string {
  return `Type the ${objectNoun(kind)} name to confirm: ${name}`;
}

export const AMOUNT_LABEL = 'Type the online payment total to confirm';
export const AMOUNT_HINT = 'For example, 30.00';
export const REASON_LABEL = 'Why are you deleting this?';
export const REASON_HINT = 'Saved in the audit log with your name and the time.';
