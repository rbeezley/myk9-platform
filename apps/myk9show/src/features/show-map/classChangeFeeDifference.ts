/**
 * The fee difference a class change leaves between the exhibitor and the club
 * (MYK9-2571). Display only: nothing here charges or refunds, and the app never
 * does either for a class change. The club settles it in person.
 *
 * One rule on both sides: the exhibitor's Change class sheet and the secretary's
 * Class changes list read the same helper, so they can never disagree.
 */
import { getShowEntryFee } from '@/components/shows/RegistrationWorkflow/PaymentStep/utils';
import { formatCurrency } from '@/utils/format';

export interface ClassChangeFeeDifference {
  kind: 'exhibitor-owes' | 'club-owes' | 'none';
  /** Always zero or more; `kind` says who owes it. */
  amount: number;
}

type Fee = number | null | undefined;

/**
 * A class's fee by the MYK9-1931 rule registration charges (`getShowEntryFee`):
 * the class's own fee when above 0, else the show's pre-entry fee.
 *
 * Both classes of a change are at the same show, so the day-of surcharge is
 * left out: it lands on both sides and cancels. Null when no fee is known (no
 * show fee and no class fee of its own), which is "unset", never "free".
 */
export function effectiveClassFee(showPreEntryFee: Fee, classEntryFee: Fee): number | null {
  const ownFee = classEntryFee ?? undefined;
  if (showPreEntryFee === null || showPreEntryFee === undefined) {
    // Without the show, only a class's own fee is a known answer. The rule's
    // $25 default for a missing show is a guess, not a fee.
    return ownFee !== undefined && ownFee > 0 ? ownFee : null;
  }
  const fee = getShowEntryFee(
    { preEntryFee: String(showPreEntryFee), startDate: '' },
    ownFee,
    false
  );
  return fee > 0 ? fee : null;
}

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
