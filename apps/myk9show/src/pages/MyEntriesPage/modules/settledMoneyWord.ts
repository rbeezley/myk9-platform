/**
 * What a show with nothing owed may say about its money (MYK9-3287).
 *
 * "Nothing owed" and "paid" are different facts. A dog on the waitlist owes
 * nothing yet because it has no place, not because the club took its fee, and
 * the old header said "Paid" over it. This module reads each class row's own
 * payment status, so "Paid" appears only when a row carries evidence that the
 * money arrived. It decides WORDS only: every amount, the cart link and the
 * balance stay with `deriveShowMoneyState`.
 *
 * @module MyEntriesPage/modules/settledMoneyWord
 */

import { withResolvedMoneyRoots } from '@/features/financial/moneyRoot';
import { PaymentStatus } from '@/types/show-registration-types';
import type { EntryClass, MyEntry } from './my-entries-types';
import { isLiveByLifecycle } from './myShowLifecycle';

/** Row statuses that mean the club received this row's money. */
const PAID_EVIDENCE: ReadonlySet<PaymentStatus> = new Set([
  PaymentStatus.PAID_ONLINE,
  PaymentStatus.PAID_BY_CHECK,
  PaymentStatus.PAID_BY_CASH,
  // Some money came back, but it was collected first.
  PaymentStatus.PARTIAL_REFUND,
]);

type MoneyEvidenceClass = Pick<
  EntryClass,
  'rawPaymentStatus' | 'paymentStatus' | 'entryStatusKind' | 'isOpenWaitlistOffer'
>;

/** This row's own payment status, never folded against a sibling (see `EntryClass.rawPaymentStatus`). */
function rowStatus(cls: MoneyEvidenceClass): PaymentStatus | undefined {
  return cls.rawPaymentStatus ?? cls.paymentStatus;
}

export function hasPaymentEvidence(cls: MoneyEvidenceClass): boolean {
  const status = rowStatus(cls);
  return status !== undefined && PAID_EVIDENCE.has(status);
}

/**
 * A class waiting on the waitlist whose fee was never taken. It pays only if
 * a spot is offered, and an open offer is its own row (`isOpenWaitlistOffer`),
 * which says "Payment needed" instead.
 */
export function isUnpaidWaitlisted(cls: MoneyEvidenceClass): boolean {
  return (
    cls.entryStatusKind === 'waitlist' &&
    !cls.isOpenWaitlistOffer &&
    !hasPaymentEvidence(cls) &&
    rowStatus(cls) !== PaymentStatus.WAIVED
  );
}

/**
 * Every class row of these orders, with its payment status read from its
 * money root. A move-up's destination row carries `pending` and no fee; the
 * money stays on the moved row it came from. Reading each row's status from
 * that root, as `buildOrderBalance` does, keeps a paid dog that moved up paid.
 */
function resolveMoneyEvidenceClasses(orders: readonly MyEntry[]): EntryClass[] {
  const links = orders.flatMap(order =>
    order.classes.map(cls => ({
      id: cls.id,
      movedFromEntryId: cls.movedFromEntryId,
      entryStatus: cls.entryStatus ?? null,
      cls,
    }))
  );
  return withResolvedMoneyRoots(
    links,
    (link, root) => ({
      ...link,
      cls: {
        ...link.cls,
        paymentStatus: root.cls.paymentStatus,
        rawPaymentStatus: root.cls.rawPaymentStatus,
      },
    }),
    root => !root.cls.deletedAt
  ).map(link => link.cls);
}

/**
 * Ids of the class rows that wait on the waitlist owing nothing, judged on the
 * same resolved payment evidence as the show header, so a row never reads
 * "nothing due" under a header that says "Paid" for the same money.
 */
export function unpaidWaitlistedIds(orders: readonly MyEntry[]): Set<string> {
  return new Set(
    resolveMoneyEvidenceClasses(orders)
      .filter(isUnpaidWaitlisted)
      .map(cls => cls.id)
  );
}

/**
 * - `payment-needed`: an open waitlist offer, unpaid whatever the balances say (MYK9-2816), unless
 *   it is someone else's to pay (`FormDueShare.owedByOther`).
 * - `paid`: every class has payment evidence or a waived fee, and at least one was paid.
 * - `paid-and-waitlisted`: the classes that hold a place are paid; others wait, owing nothing.
 * - `waitlisted`: classes wait on the waitlist and nothing was paid.
 * - `free`: every fee was waived.
 * - `nothing-due`: nothing is owed and nothing shows it was paid.
 */
export type SettledMoneyWord =
  'payment-needed' | 'paid' | 'paid-and-waitlisted' | 'waitlisted' | 'free' | 'nothing-due';

/**
 * The money word for a show whose state is already `settled`. Classes the show
 * no longer runs (withdrawn, moved, declined) are left out, unless nothing
 * else is left, so a dog withdrawn after paying still reads as paid.
 *
 * A waitlisted entry here is the secretary's Waitlist decision
 * (`entry_status = 'waitlisted'`, MYK9-2846): it keeps its place, is undecided,
 * and owes nothing until it is accepted.
 */
export function deriveSettledMoneyWord(orders: MyEntry[]): SettledMoneyWord {
  const offerToPay = orders.some(order =>
    order.classes.some(cls => cls.isOpenWaitlistOffer && !cls.formDue?.owedByOther)
  );
  if (offerToPay) return 'payment-needed';
  const classes = resolveMoneyEvidenceClasses(orders);
  const live = classes.filter(cls => cls.deletedAt == null && isLiveByLifecycle(cls));
  const pool = live.length > 0 ? live : classes;

  const waiting = pool.filter(isUnpaidWaitlisted);
  const holding = pool.filter(cls => !isUnpaidWaitlisted(cls));
  const anyPaid = holding.some(hasPaymentEvidence);
  const holdingSettled = holding.every(
    cls => hasPaymentEvidence(cls) || rowStatus(cls) === PaymentStatus.WAIVED
  );

  if (waiting.length > 0) return anyPaid && holdingSettled ? 'paid-and-waitlisted' : 'waitlisted';
  if (holding.length === 0) return 'nothing-due';
  if (anyPaid && holdingSettled) return 'paid';
  if (holding.every(cls => rowStatus(cls) === PaymentStatus.WAIVED)) return 'free';
  return 'nothing-due';
}

/**
 * The words each money state prints, one short fact per entry. The show
 * header renders each fact as its own span; the receipt chooser joins them.
 * One list, so the two surfaces cannot drift apart.
 */
export function settledMoneyFacts(word: SettledMoneyWord): string[] {
  switch (word) {
    case 'payment-needed':
      return ['Payment needed'];
    case 'paid':
      return ['Paid'];
    case 'paid-and-waitlisted':
      return ['Paid', 'Waitlist: nothing due now'];
    case 'waitlisted':
      return ['Waitlisted', 'Nothing due now'];
    case 'free':
      return ['Free entry'];
    case 'nothing-due':
      return ['Nothing due now'];
  }
}

/**
 * The settled words for a set of orders, as the show header and the receipt
 * chooser print them (MYK9-3324). One function, so the two cannot disagree.
 *
 * A cancelled show's refund folds each row's SHOWN status to refunded while
 * the row's own status (`rawPaymentStatus`) still says paid, so
 * `deriveSettledMoneyWord` alone reads "Paid". When every order reconciled to
 * refunded (`reconcileOrderPaymentStatus`), the words say "Refunded" instead.
 * Only over the plain paid or nothing-due words, so a waitlisted class or an
 * open offer on the same orders is still said. A show that is only partly
 * refunded (a partial-refund order, or a paid order beside a refunded one)
 * keeps its words.
 */
export function settledOrderFacts(orders: readonly MyEntry[]): string[] {
  const word = deriveSettledMoneyWord([...orders]);
  const allRefunded =
    orders.length > 0 && orders.every(order => order.paymentStatus === PaymentStatus.REFUNDED);
  if (allRefunded && (word === 'paid' || word === 'nothing-due')) return ['Refunded'];
  return settledMoneyFacts(word);
}
