/**
 * What one order's money did, for the My Shows receipt chooser (MYK9-3307).
 *
 * The chooser used to fall back to "Paid" for any order with no online
 * balance, and printed `order.totalFee` beside the word. That called an order
 * "Paid" when its only class waited on the waitlist owing nothing, or when a
 * cash or check fee was still owed at the show, and the figure could include
 * a class nobody owes or paid. The word now comes from the same
 * `deriveSettledMoneyWord` the show header uses, and the figure is built only
 * from money that was collected or is still owed.
 *
 * @module MyEntriesPage/modules/orderReceiptMoney
 */

import { formatPaymentCents } from '@/features/payments/moneyPresentation';
import { PaymentStatus } from '@/types/show-registration-types';
import { getOrderOnlinePrompt, getOrderPayAtShowPrompt } from './myEntryOrderBalance';
import { deriveSettledMoneyWord, settledMoneyFacts } from './settledMoneyWord';
import type { EntryClass, MyEntry } from './my-entries-types';

/**
 * Statuses that mean the club received this row's money and still holds at
 * least part of it. Matches `settledMoneyWord`'s paid evidence, so the words
 * and the figure agree on what "paid" covers. A fully REFUNDED row is left out:
 * that money went back, and the refund note under the row states it.
 */
const PAID_STATUSES: ReadonlySet<PaymentStatus> = new Set([
  PaymentStatus.PAID_ONLINE,
  PaymentStatus.PAID_BY_CHECK,
  PaymentStatus.PAID_BY_CASH,
  PaymentStatus.PARTIAL_REFUND,
]);

/**
 * Whether this row's fee counts as paid on the receipt.
 *
 * The row's own status (`rawPaymentStatus`, never folded against a sibling,
 * MYK9-495) must show the money arrived, AND the status the balance reads must
 * not be pending. A desk-paid row on a registration that still owes is shown
 * as pending on purpose (`resolveEffectivePaymentStatus`), so the balance
 * already counts it as owed; counting it as paid too would add the same fee
 * twice. A deleted row counts for nothing.
 */
function isPaidRow(cls: EntryClass): boolean {
  if (cls.deletedAt) return false;
  const own = cls.rawPaymentStatus ?? cls.paymentStatus;
  if (own === undefined || !PAID_STATUSES.has(own)) return false;
  return (cls.paymentStatus ?? own) !== PaymentStatus.PENDING;
}

/**
 * Fees of the paid rows, summed. Never `order.totalFee - dueCents`: a class
 * can leave `dueCents` for reasons that have nothing to do with payment
 * (withdrawn, moved, waitlisted), and that subtraction relabeled its fee as
 * paid (Codex review on MYK9-804, PR #2578).
 */
function paidCents(order: MyEntry): number {
  return order.classes.filter(isPaidRow).reduce((sum, cls) => sum + Math.round(cls.fee * 100), 0);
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
   * The figure printed beside the words: money paid and still held on the
   * order plus money still owed. `null` when that is zero, so a waitlisted order that
   * owes and paid nothing prints no figure at all.
   */
  amountCents: number | null;
}

export function describeOrderReceiptMoney(order: MyEntry): OrderReceiptMoney {
  const online = onlineDueCents(order);
  const atShow = payAtShowDueCents(order);
  const paid = paidCents(order);
  const total = paid + online + atShow;
  const amountCents = total > 0 ? total : null;

  if (online > 0 || atShow > 0) {
    const parts = [
      paid > 0 ? `${formatPaymentCents(paid, 'USD')} paid` : null,
      online > 0 ? `${formatPaymentCents(online, 'USD')} due` : null,
      atShow > 0 ? `${formatPaymentCents(atShow, 'USD')} to pay at the show` : null,
    ].filter((part): part is string => part !== null);
    return { words: parts.join(' · '), amountCents };
  }

  if (order.paymentStatus === PaymentStatus.REFUNDED) return { words: 'Refunded', amountCents };

  // The partial-replication window: the order arrived before its class rows,
  // so there is no row to read. Its own status is the only evidence left.
  if (order.classes.length === 0) {
    return order.paymentStatus !== undefined && PAID_STATUSES.has(order.paymentStatus)
      ? { words: 'Paid', amountCents: Math.round(order.totalFee * 100) || null }
      : { words: 'Nothing due now', amountCents: null };
  }

  return {
    words: settledMoneyFacts(deriveSettledMoneyWord([order])).join(' · '),
    amountCents,
  };
}
