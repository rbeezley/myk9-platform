/**
 * "Needs your attention" on My Shows (MYK9-3294, phase 3): the balances an exhibitor can pay now,
 * one item per show, soonest show first.
 *
 * Owner decision (2026-12-20): Finish paying lives once, here. The show card keeps the balance as
 * text. Every figure comes from `deriveShowMoneyState` over ALL the exhibitor's orders (never the
 * filtered list), so a Dog or Status filter cannot hide a balance, and an unconfirmed read
 * (`unknown`) yields no item, never a guessed amount.
 *
 * @module MyEntriesPage/modules/needsAttention
 */

import type { UserEntriesSource } from '@/services/database/entries/userEntriesRead';
import { groupEntriesByShow } from './groupEntriesByShow';
import type { MyEntry } from './my-entries-types';
import { deriveShowMoneyState } from './showMoneyState';

export interface AttentionPayment {
  key: string;
  showId: string;
  showName: string;
  showDate?: Date | undefined;
  showEndDate?: Date | undefined;
  /** Entry fees the cart will charge for this show; the service fee is added at payment. */
  amountCents: number;
  dueDogNames: string[];
  /** Cart link for the owing rows; null while it cannot be built (see the item's fallback). */
  paymentHref: string | null;
}

const NO_DATE = Number.POSITIVE_INFINITY;

function startOf(item: AttentionPayment): number {
  const time = item.showDate?.getTime();
  return time === undefined || Number.isNaN(time) ? NO_DATE : time;
}

/** Shows with a balance the exhibitor can still pay, soonest first (undated last, then by name). */
export function buildAttentionPayments(
  orders: MyEntry[],
  now: Date,
  source: UserEntriesSource
): AttentionPayment[] {
  const items: AttentionPayment[] = [];
  for (const group of groupEntriesByShow(orders)) {
    const money = deriveShowMoneyState(group.orders, now, source);
    if (money.kind !== 'balance-due') continue;
    items.push({
      key: group.key,
      showId: group.showId,
      showName: group.showName,
      showDate: group.showDate,
      showEndDate: group.showEndDate,
      amountCents: money.amountCents,
      dueDogNames: money.dueDogNames,
      paymentHref: money.paymentHref,
    });
  }
  return items.sort((a, b) => startOf(a) - startOf(b) || a.showName.localeCompare(b.showName));
}

/**
 * Where the balance line sends the exhibitor. It mirrors the Needs your attention item for the
 * same show: a cart link there means a Finish paying button; without one, the item shows the
 * same fallback named here, so the card never points at a button that is not on the page.
 */
export function balanceDueWhereToPay(
  paymentHref: string | null,
  showId: string | undefined
): string {
  if (paymentHref) return 'Finish paying is under Needs your attention, near the top of this page.';
  if (showId) return 'Contact the show secretary to pay.';
  return 'Payment options are still loading.';
}
