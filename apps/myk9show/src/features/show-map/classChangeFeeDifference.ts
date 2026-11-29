/**
 * The fee difference a class change leaves between the exhibitor and the club
 * (MYK9-2571). Display only: nothing here charges or refunds, and the app never
 * does either for a class change. The club settles it in person.
 *
 * The fees come from the server's quote (`quote_class_change_fees`), which
 * prices both classes with `private.price_entry_fee` and the entry's own tier.
 * The exhibitor's Change class sheet and the secretary's Class changes list both
 * read these helpers, so they can never disagree.
 */
import { formatCurrency } from '@/utils/format';

export interface ClassChangeFeeDifference {
  kind: 'exhibitor-owes' | 'club-owes' | 'none';
  /** Always zero or more; `kind` says who owes it. */
  amount: number;
}

type Fee = number | null | undefined;

/** New class's fee minus the old class's fee; null when either fee is unknown. */
export function classChangeFeeDifference(
  fromFee: Fee,
  toFee: Fee
): ClassChangeFeeDifference | null {
  if (fromFee === null || fromFee === undefined || toFee === null || toFee === undefined) {
    return null;
  }
  const cents = Math.round(toFee * 100) - Math.round(fromFee * 100);
  if (cents === 0) return { kind: 'none', amount: 0 };
  return { kind: cents > 0 ? 'exhibitor-owes' : 'club-owes', amount: Math.abs(cents) / 100 };
}

/** The exhibitor's words; null when nothing is owed or a fee is unknown. */
export function exhibitorFeeDifferenceText(diff: ClassChangeFeeDifference | null): string | null {
  if (!diff || diff.kind === 'none') return null;
  const amount = formatCurrency(diff.amount);
  return diff.kind === 'exhibitor-owes'
    ? `You owe the club ${amount}`
    : `The club owes you ${amount}`;
}

/** The secretary's words; null when nothing is owed or a fee is unknown. */
export function secretaryFeeDifferenceText(diff: ClassChangeFeeDifference | null): string | null {
  if (!diff || diff.kind === 'none') return null;
  const amount = formatCurrency(diff.amount);
  return diff.kind === 'exhibitor-owes'
    ? `Exhibitor owes the club ${amount}`
    : `The club owes the exhibitor ${amount}`;
}
