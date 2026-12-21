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

/** Statuses that mean the money for a row arrived and is still held. */
const PAID_STATUSES: ReadonlySet<PaymentStatus> = new Set([
  PaymentStatus.PAID_ONLINE,
  PaymentStatus.PAID_BY_CHECK,
  PaymentStatus.PAID_BY_CASH,
]);

/** Statuses that mean the money arrived, even if some or all of it went back. */
const COLLECTED_STATUSES: ReadonlySet<PaymentStatus> = new Set([
  ...PAID_STATUSES,
  PaymentStatus.PARTIAL_REFUND,
  PaymentStatus.REFUNDED,
]);

/**
 * This class row's own payment status, never folded against a sibling
 * (MYK9-495), so a paid row stays paid when another row on the order owes.
 */
function rowStatus(cls: EntryClass): PaymentStatus | undefined {
  return cls.rawPaymentStatus ?? cls.paymentStatus;
}

/**
 * Fees of the rows whose own status is in `statuses`, summed. Never
 * `order.totalFee - dueCents`: a class can leave `dueCents` for reasons that
 * have nothing to do with payment (withdrawn, moved, waitlisted), and that
 * subtraction relabeled its fee as paid (Codex review on MYK9-804, PR #2578).
 */
function sumRowFees(order: MyEntry, statuses: ReadonlySet<PaymentStatus>): number {
  return order.classes
    .filter(cls => {
      const status = rowStatus(cls);
      return status !== undefined && statuses.has(status);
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

export interface OrderReceiptMoney {
  /** The money in words, e.g. "$20.00 paid · $30.00 due" or "Nothing due now". */
  words: string;
  /**
   * The figure printed beside the words: money collected on the order plus
   * money still owed. `null` when that is zero, so a waitlisted order that
   * owes and paid nothing prints no figure at all.
   */
  amountCents: number | null;
}

export function describeOrderReceiptMoney(order: MyEntry): OrderReceiptMoney {
  const online = onlineDueCents(order);
  const atShow = payAtShowDueCents(order);
  const total = sumRowFees(order, COLLECTED_STATUSES) + online + atShow;
  const amountCents = total > 0 ? total : null;

  if (online > 0 || atShow > 0) {
    const paid = sumRowFees(order, PAID_STATUSES);
    const parts = [
      paid > 0 ? `${formatPaymentCents(paid, 'USD')} paid` : null,
      online > 0 ? `${formatPaymentCents(online, 'USD')} due` : null,
      atShow > 0 ? `${formatPaymentCents(atShow, 'USD')} to pay at the show` : null,
    ].filter((part): part is string => part !== null);
    return { words: parts.join(' · '), amountCents };
  }

  if (order.paymentStatus === PaymentStatus.REFUNDED) return { words: 'Refunded', amountCents };
  return {
    words: settledMoneyFacts(deriveSettledMoneyWord([order])).join(' · '),
    amountCents,
  };
}
