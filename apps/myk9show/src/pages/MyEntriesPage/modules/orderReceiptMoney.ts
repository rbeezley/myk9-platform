/**
 * What one order's money did, for the My Shows receipt chooser (MYK9-3307).
 *
 * The chooser used to fall back to "Paid" for any order with no online
 * balance, and printed `order.totalFee` beside the word. That called an order
 * "Paid" when its only class waited on the waitlist owing nothing, or when a
 * cash or check fee was still owed at the show, and the figure could include
 * a class nobody owes or paid.
 *
 * Two rules keep it honest:
 *  - While anything is owed, the amounts live in the words only, each from
 *    one source: the order balance for what is owed, the paid rows for what
 *    was paid. No figure is built by adding the two, because a paid row can
 *    also be counted as owed by the balance (a desk-paid row on a registration
 *    that still owes is shown as pending on purpose), and the sum then counts
 *    the same fee twice (adversarial review, rounds 1 and 2).
 *  - With nothing owed, the word comes from `deriveSettledMoneyWord`, the show
 *    header's, and a figure prints only beside "Paid": the fees of the rows
 *    whose own status shows the money arrived.
 *
 * @module MyEntriesPage/modules/orderReceiptMoney
 */

import { formatPaymentCents } from '@/features/payments/moneyPresentation';
import { PaymentStatus } from '@/types/show-registration-types';
import { getOrderOnlinePrompt, getOrderPayAtShowPrompt } from './myEntryOrderBalance';
import { deriveSettledMoneyWord, hasPaymentEvidence, settledMoneyFacts } from './settledMoneyWord';
import type { EntryClass, MyEntry } from './my-entries-types';

/**
 * Fees of the rows whose own status shows the money arrived (the same paid
 * evidence the show header reads), deleted rows left out. Never
 * `order.totalFee - dueCents`: a class can leave `dueCents` for reasons that
 * have nothing to do with payment (withdrawn, moved, waitlisted), and that
 * subtraction relabeled its fee as paid (Codex review on MYK9-804, PR #2578).
 */
function paidCents(order: MyEntry, filter: (cls: EntryClass) => boolean = () => true): number {
  return order.classes
    .filter(cls => !cls.deletedAt && hasPaymentEvidence(cls) && filter(cls))
    .reduce((sum, cls) => sum + Math.round(cls.fee * 100), 0);
}

/**
 * While something is owed, a paid row is named as paid only when the balance
 * does not read it as pending too. A desk-paid row on a registration that
 * still owes is shown as pending on purpose, and the balance may already
 * count its fee as owed; naming it as paid as well would state the same fee
 * twice. Leaving it unnamed under-states, never contradicts.
 */
function notPendingToBalance(cls: EntryClass): boolean {
  return cls.paymentStatus !== PaymentStatus.PENDING;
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

export interface OrderReceiptMoney {
  /** The money in words, e.g. "$20.00 paid · $30.00 due" or "Nothing due now". */
  words: string;
  /**
   * The figure printed above the words, only beside "Paid": what the paid
   * rows were charged. `null` otherwise, so no figure ever stands for money
   * nobody owes or paid.
   */
  amountCents: number | null;
}

export function describeOrderReceiptMoney(order: MyEntry): OrderReceiptMoney {
  const online = onlineDueCents(order);
  const atShow = payAtShowDueCents(order);

  if (online > 0 || atShow > 0) {
    const paid = paidCents(order, notPendingToBalance);
    const parts = [
      paid > 0 ? `${formatPaymentCents(paid, 'USD')} paid` : null,
      online > 0 ? `${formatPaymentCents(online, 'USD')} due` : null,
      atShow > 0 ? `${formatPaymentCents(atShow, 'USD')} to pay at the show` : null,
    ].filter((part): part is string => part !== null);
    return { words: parts.join(' · '), amountCents: null };
  }

  const word = deriveSettledMoneyWord([order]);
  if (word === 'nothing-due' && order.paymentStatus === PaymentStatus.REFUNDED) {
    return { words: 'Refunded', amountCents: null };
  }
  const paid = word === 'paid' || word === 'paid-and-waitlisted' ? paidCents(order) : 0;
  return {
    words: settledMoneyFacts(word).join(' · '),
    amountCents: paid > 0 ? paid : null,
  };
}
