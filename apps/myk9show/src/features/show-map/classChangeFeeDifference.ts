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

/** The show's three fee columns; a null column is unset. */
export interface ClassChangeFeeShow {
  preEntryFee: Fee;
  dayOfShowFee: Fee;
  juniorHandlerFee: Fee;
}

/** The ENTRY's own tier: how the dog was priced, which prices both classes. */
export interface EntryFeeTier {
  /** `entries.is_day_of_show`. */
  isDayOfShow: boolean;
  /** Whether this entry is charged the show's junior handler fee. */
  chargeJuniorFee: boolean;
}

/**
 * The entry's tier, or null when it cannot be known on the client.
 *
 * Checkout and `private.price_entry_fee` charge the junior fee when
 * `junior_fee_declared` is true OR `junior_fee_override_by` is set
 * (`storedEntryJuniorFlag`, supabase/functions/_shared/cartItemPricing.ts). The
 * client cannot read `junior_fee_override_by` (no column grant), so a declared
 * entry shows nothing and an undeclared one is priced without the junior fee.
 * An unknown flag on either axis is null: never guess the regular tier.
 */
export function entryFeeTier(
  isDayOfShow: boolean | null | undefined,
  juniorFeeDeclared: boolean | null | undefined
): EntryFeeTier | null {
  if (typeof isDayOfShow !== 'boolean' || juniorFeeDeclared !== false) return null;
  return { isDayOfShow, chargeJuniorFee: false };
}

/**
 * Whether the junior fee was declared for this entry's money: on the entry, or on
 * the entry it was moved from (a move does not copy the declaration). Undefined
 * when either row's flag is not in `declared`.
 */
export function entryJuniorFeeDeclared(
  declared: Readonly<Record<string, boolean>> | undefined,
  entryId: string,
  movedFromEntryId: string | null | undefined
): boolean | undefined {
  const ids = movedFromEntryId ? [entryId, movedFromEntryId] : [entryId];
  if (!declared || ids.some(id => !(id in declared))) return undefined;
  return ids.some(id => declared[id] === true);
}

const feeText = (fee: Fee) => (fee === null || fee === undefined ? '' : String(fee));

/**
 * What this entry would be charged in a class, by `getShowEntryFee`, the client
 * twin of `private.price_entry_fee` (the shared matrix in
 * supabase/tests/myk9_1931_class_fee_wins_test.sql): the class's own fee when
 * above 0, else the show's tier, plus the day-of surcharge and the junior tier
 * as the entry was priced. Null when the show or the tier is unknown, or the
 * class is unpriced (0 is "unset", never "free").
 */
export function effectiveClassFee(
  show: ClassChangeFeeShow | null | undefined,
  classEntryFee: Fee,
  tier: EntryFeeTier | null | undefined
): number | null {
  if (!show || !tier) return null;
  const fee = getShowEntryFee(
    {
      preEntryFee: feeText(show.preEntryFee),
      dayOfShowFee: feeText(show.dayOfShowFee),
      juniorHandlerFee: feeText(show.juniorHandlerFee),
      startDate: '',
    },
    classEntryFee ?? undefined,
    tier.isDayOfShow,
    tier.chargeJuniorFee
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
