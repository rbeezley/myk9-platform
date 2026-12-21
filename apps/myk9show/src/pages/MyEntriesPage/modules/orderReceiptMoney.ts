/**
 * What one order's money did, for the My Shows receipt chooser (MYK9-3307).
 *
 * The chooser used to fall back to "Paid" for any order with no online
 * balance, and printed `order.totalFee` beside the word. That called an order
 * "Paid" when its only class waited on the waitlist owing nothing, or when a
 * cash or check fee was still owed at the show, and the figure could include
 * a class nobody owes or paid.
 *
 * The row states money in words only, and prints no figure. Every figure
 * tried here (the order total, paid plus owed, the paid rows alone) turned out
 * to stand for money nobody owes or paid in some state: a waitlisted class, a
 * desk-paid row the balance also counts as owed, a partial refund, a show
 * cancelled and refunded (adversarial review rounds 1 to 3). The receipt the
 * row opens states the amounts in full.
 *
 *  - While anything is owed, the words quote it from the order balance, the
 *    same one the cart and the show header read, beside what was paid.
 *  - A refunded order says "Refunded", unless a class still waits or is offered.
 *  - Otherwise the words are the show header's (`deriveSettledMoneyWord`), so
 *    "Paid" needs a row whose own status shows the money arrived.
 *
 * @module MyEntriesPage/modules/orderReceiptMoney
 */

import { formatPaymentCents } from '@/features/payments/moneyPresentation';
import { PaymentStatus } from '@/types/show-registration-types';
import { getOrderOnlinePrompt, getOrderPayAtShowPrompt } from './myEntryOrderBalance';
import { deriveSettledMoneyWord, settledMoneyFacts } from './settledMoneyWord';
import type { MyEntry } from './my-entries-types';

/** Statuses that mean a row's money arrived and none of it went back. */
const PAID_IN_FULL: ReadonlySet<PaymentStatus> = new Set([
  PaymentStatus.PAID_ONLINE,
  PaymentStatus.PAID_BY_CHECK,
  PaymentStatus.PAID_BY_CASH,
]);

/**
 * Fees of the rows paid in full, for the "$X paid" beside money still owed.
 *
 * A row counts only when its own status (`rawPaymentStatus`, MYK9-495) AND the
 * status the balance reads both say paid in full. A desk-paid row on a
 * registration that still owes is shown as pending on purpose, and the
 * balance may already count its fee as owed, so naming it as paid would state
 * the same fee twice; a partly refunded row's fee is not what the club kept.
 * Leaving such a row unnamed under-states, and never contradicts.
 *
 * Never `order.totalFee - dueCents`: a class can leave `dueCents` for reasons
 * that have nothing to do with payment (withdrawn, moved, waitlisted), and
 * that subtraction relabeled its fee as paid (Codex review on MYK9-804).
 */
function paidInFullCents(order: MyEntry): number {
  return order.classes
    .filter(cls => {
      if (cls.deletedAt) return false;
      const own = cls.rawPaymentStatus ?? cls.paymentStatus;
      const shown = cls.paymentStatus ?? own;
      return (
        own !== undefined && shown !== undefined && PAID_IN_FULL.has(own) && PAID_IN_FULL.has(shown)
      );
    })
    .reduce((sum, cls) => sum + Math.round(cls.fee * 100), 0);
}

/** The ONLINE amount still owed, from the same balance the cart quotes. */
function onlineDueCents(order: MyEntry): number {
  if (getOrderOnlinePrompt(order).kind !== 'finish-online') return 0;
  return order.balance?.onlineDueCents ?? Math.round(order.totalFee * 100);
}

/** The cash or check amount still owed at the show (`payAtShowDueCents`). */
function payAtShowDueCents(order: MyEntry): number {
  if (getOrderPayAtShowPrompt(order).kind !== 'pay-at-show') return 0;
  return order.balance?.payAtShowDueCents ?? Math.round(order.totalFee * 100);
}

export function describeOrderReceiptMoney(order: MyEntry): string {
  const online = onlineDueCents(order);
  const atShow = payAtShowDueCents(order);

  if (online > 0 || atShow > 0) {
    const paid = paidInFullCents(order);
    return [
      paid > 0 ? `${formatPaymentCents(paid, 'USD')} paid` : null,
      online > 0 ? `${formatPaymentCents(online, 'USD')} due` : null,
      atShow > 0 ? `${formatPaymentCents(atShow, 'USD')} to pay at the show` : null,
    ]
      .filter((part): part is string => part !== null)
      .join(' · ');
  }

  const word = deriveSettledMoneyWord([order]);
  // Checked before the paid word: a cancelled show's refund folds each row's
  // shown status to refunded while its own status still says paid. Only for
  // the plain paid or nothing-due words, so a waitlisted class or an open
  // offer on the same order still gets said.
  if (
    order.paymentStatus === PaymentStatus.REFUNDED &&
    (word === 'paid' || word === 'nothing-due')
  ) {
    return 'Refunded';
  }
  return settledMoneyFacts(word).join(' · ');
}
