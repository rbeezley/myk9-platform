/**
 * One money state per show group, derived over the show's ORDERS (D5).
 *
 * Every figure here comes from the order balances the cart and My Payments
 * already read (`getOrderOnlinePrompt` / `getOrderPayAtShowPrompt` /
 * `MyEntryBalance`). This module never sums fees itself: the amount it reports
 * is the amount the cart will charge, which is the whole point of
 * exhibitor-money-clarity. Re-adding `cls.fee` here is how the page and the
 * cart start telling the exhibitor two different numbers.
 *
 * @module MyEntriesPage/modules/showMoneyState
 */

import { buildFinishPaymentHref } from '@/features/payments/finishPaymentHref';
// The gate is a PURE predicate, so it is imported from its own module rather
// than the `entries` barrel: a unit test that mocks the barrel's data-access
// functions must not thereby stub out the rule that withholds money.
import {
  isMoneyConfirmed,
  type UserEntriesSource,
} from '@/services/database/entries/userEntriesRead';
import { getOrderOnlinePrompt, getOrderPayAtShowPrompt } from './myEntryOrderBalance';
import { isPastShowEntry } from './myEntriesStats.helpers';
import type { EntryClass, MyEntry } from './my-entries-types';
import { isRefundOwnedByRow, type RefundPlacementClass } from './refundPlacement';

/**
 * `unknown` is not "nothing owed" and not an error: it is the state where the
 * rows these orders came from were never confirmed by the server, so THIS
 * MODULE refuses to say anything about money. Every strip, meta word, cart link
 * and pay button on My Shows renders from this kind alone — no surface reads
 * the row source for money itself (MYK9-629 restructure 1).
 */
export type ShowMoneyKind = 'settled' | 'pay-at-show' | 'balance-due' | 'unresolved' | 'unknown';

/**
 * The single value a show group renders money from when the rows are
 * unconfirmed. Every figure is empty, so a surface that forgets to branch on
 * `kind` shows nothing rather than a wrong number — the failure mode points the
 * safe way.
 */
export const UNKNOWN_SHOW_MONEY_STATE: ShowMoneyState = {
  kind: 'unknown',
  amountCents: 0,
  dueDogNames: [],
  paymentHref: null,
  dueOrderIds: [],
};

export interface ShowMoneyState {
  kind: ShowMoneyKind;
  /** Total the cart will charge for this show's unpaid orders. 0 when nothing is owed. */
  amountCents: number;
  /** Dogs the outstanding balance covers, in card order. Empty unless money is owed. */
  dueDogNames: string[];
  /** Existing cart deep link scoped to the owing entry rows, or null when none can be built. */
  paymentHref: string | null;
  /** Orders carrying the outstanding online balance. */
  dueOrderIds: string[];
}

/**
 * The online balance this order still owes, in cents — read from the same
 * balance the prompt quotes, never re-summed.
 *
 * The `balance`-less fallback is the documented partial-replication window,
 * where `getOrderOnlinePrompt` itself falls back to the order's own total.
 */
function onlineDueCentsOf(order: MyEntry): number {
  if (getOrderOnlinePrompt(order).kind !== 'finish-online') return 0;
  if (order.balance) return order.balance.onlineDueCents;
  return Math.round(order.totalFee * 100);
}

/**
 * The dogs whose OWN class rows still owe: a two-dog order paid for one dog
 * must not tell the exhibitor both dogs are waiting on payment (Codex review
 * on PR #2198). Falls back to every dog only when the balance carries no
 * row ids at all (the partial-replication window).
 */
function dueDogNamesOf(order: MyEntry): string[] {
  const dueIds = new Set(order.balance?.dueEntryIds ?? []);
  const dogs = order.dogs.length > 0 ? order.dogs : null;
  if (!dogs) return [order.dogName];
  if (dueIds.size === 0) return dogs.map(dog => dog.dogName);
  const due = dogs.filter(dog => dog.classes.some(cls => dueIds.has(cls.id)));
  return (due.length > 0 ? due : dogs).map(dog => dog.dogName);
}

/**
 * Derive the show's single money state.
 *
 * `balance-due` and `unresolved` are the same debt on either side of the show's
 * last day: the checkout endpoint rejects a past show, so past debt gets no
 * payment link and the strip tells the exhibitor to contact the club.
 */
export function deriveShowMoneyState(
  orders: MyEntry[],
  now: Date,
  source: UserEntriesSource
): ShowMoneyState {
  // The gate lives HERE, at the one derivation, and nowhere else. A caller that
  // asked the source itself is how PR #2301's P1 survived two rounds inside a
  // third strip on the same page.
  if (!isMoneyConfirmed(source)) return UNKNOWN_SHOW_MONEY_STATE;

  const unresolvedOrders = orders.filter(order => order.balance?.moneyRootUnresolved);
  if (unresolvedOrders.length > 0) return UNKNOWN_SHOW_MONEY_STATE;

  const dueOrders = orders.filter(order => onlineDueCentsOf(order) > 0);
  const amountCents = dueOrders.reduce((sum, order) => sum + onlineDueCentsOf(order), 0);

  if (dueOrders.length > 0) {
    // Orders in one show can run in different trial zones, so the show is
    // over only once EVERY due order's zone is past its last day; Pay now
    // stays while any of them is still on it, whatever the array order.
    const isPast = dueOrders.every(order => isPastShowEntry(order, now));
    const paymentEntryIds = dueOrders.flatMap(
      order => order.balance?.paymentEntryIds ?? order.balance?.dueEntryIds ?? []
    );
    // One link for the whole amount or none: an order no cart can settle exactly (MYK9-3760) sends
    // the exhibitor to the secretary, never to a cart for less than the figure beside it.
    const noCart = dueOrders.some(order => order.balance?.paymentEntryIds?.length === 0);
    const showId = dueOrders[0].showId;
    return {
      kind: isPast ? 'unresolved' : 'balance-due',
      amountCents,
      dueDogNames: [...new Set(dueOrders.flatMap(dueDogNamesOf))],
      paymentHref:
        isPast || noCart || !showId || paymentEntryIds.length === 0
          ? null
          : buildFinishPaymentHref(showId, paymentEntryIds),
      dueOrderIds: dueOrders.map(order => order.id),
    };
  }

  const kind: ShowMoneyKind = orders.some(
    order => getOrderPayAtShowPrompt(order).kind === 'pay-at-show'
  )
    ? 'pay-at-show'
    : 'settled';

  // MYK9-3798: what is still to be handed over at the show, so the line can name it.
  const atShowCents = orders.reduce((sum, order) => sum + payAtShowCentsOf(order), 0);

  return { kind, amountCents: atShowCents, dueDogNames: [], paymentHref: null, dueOrderIds: [] };
}

function payAtShowCentsOf(order: MyEntry): number {
  if (getOrderPayAtShowPrompt(order).kind !== 'pay-at-show') return 0;
  return order.balance?.payAtShowDueCents ?? Math.round(order.totalFee * 100);
}

/**
 * `unknown` is the unconfirmed source's refund kind. Both `partial` and `full`
 * are CLAIMS derived from the dog's own class fees, and this module is no more
 * entitled to make them from unconfirmed rows than it is to state an amount.
 */
export type RefundKind = 'partial' | 'full' | 'unknown';

export interface RefundNote {
  /**
   * Refunded amount in cents, or `null` when the rows were never confirmed.
   * Nullable rather than zero: a refund of $0.00 is a different sentence from
   * a refund whose amount we cannot vouch for, and only one of them is true.
   */
  amountCents: number | null;
  /** Null when the refund was recorded with an amount but no date. */
  date: Date | null;
  kind: RefundKind;
}

function latestDate(a: Date | null, b: Date | null): Date | null {
  return a && b ? (a > b ? a : b) : (a ?? b);
}

/** A withdrawn, scratched or pulled class with a recorded refund prints it on its own row. */
export function hasOwnRefundNote(
  cls: RefundPlacementClass & Pick<EntryClass, 'refundAmount'>
): boolean {
  return isRefundOwnedByRow(cls) && (cls.refundAmount ?? 0) > 0;
}

/**
 * Refund notes keyed by `dogId`, from each DOG's own refund facts — never the
 * order's total. A two-dog order refunded for one dog must not tell the other
 * dog's owner money came back (Codex review on PR #2198). Full vs partial is
 * read against the dog's own class fees.
 *
 * `refundAmount` is in DOLLARS (it is compared against the entry fee in
 * `useMyEntriesData`), so it is converted here.
 */
export function refundNotesByDog(
  orders: MyEntry[],
  source: UserEntriesSource
): Record<string, RefundNote> {
  // A refund note prints a dollar figure on the dog card, directly beneath the
  // strip that says amounts are hidden. Decision (a) exempts the RECEIPT — a
  // document of a payment already taken — not every figure derived from an
  // unconfirmed row, so this goes through the same gate as every other amount.
  const confirmed = isMoneyConfirmed(source);
  // Aggregate first, classify last: a dog refunded on two orders is "fully"
  // refunded only against the fees of BOTH orders (Codex review on PR #2198).
  const totals: Record<string, { amountCents: number; feeCents: number; date: Date | null }> = {};
  for (const order of orders) {
    for (const dog of order.dogs) {
      // MYK9-2674: from the classes as they are NOW, so a check-in pull (or its
      // rollback) moves a refund between the row and the dog without a reload.
      // A class that prints its own refund is out of BOTH sides of the comparison.
      const footerClasses = dog.classes.filter(cls => !hasOwnRefundNote(cls));
      const classRefunds = footerClasses.filter(cls => (cls.refundAmount ?? 0) > 0);
      const amount =
        (dog.refundAmount ?? 0) +
        classRefunds.reduce((sum, cls) => sum + (cls.refundAmount ?? 0), 0);
      // Fees count from EVERY order, refunded or not: a dog's refund on one order
      // is full only against the footer fees of all its orders. A dog whose total
      // footer refund is zero gets no note (below).
      const feeCents = footerClasses.reduce((sum, cls) => sum + Math.round(cls.fee * 100), 0);
      const date = classRefunds.reduce<Date | null>(
        (latest, cls) => latestDate(latest, cls.refundedAt ?? null),
        dog.refundedAt ?? null
      );
      const prior = totals[dog.dogId];
      totals[dog.dogId] = {
        amountCents: (prior?.amountCents ?? 0) + Math.round(amount * 100),
        feeCents: (prior?.feeCents ?? 0) + feeCents,
        date: latestDate(prior?.date ?? null, date),
      };
    }
  }
  const notes: Record<string, RefundNote> = {};
  for (const [dogId, total] of Object.entries(totals)) {
    if (total.amountCents <= 0) continue;
    notes[dogId] = confirmed
      ? {
          amountCents: total.amountCents,
          date: total.date,
          kind: total.feeCents > 0 && total.amountCents >= total.feeCents ? 'full' : 'partial',
        }
      : // The note survives — "a refund happened" is not a money claim and is
        // the fact the exhibitor most needs — but its amount and its
        // partial/full classification do not.
        { amountCents: null, date: total.date, kind: 'unknown' };
  }
  return notes;
}

/**
 * MYK9-2674: refund notes for withdrawn or pulled entries, keyed by the class
 * row's id. A refund is a fact about the entry it was issued for, so it prints
 * on that row ("withdrawn", then "Refunded $30.00 on Dec 1.") and never under a
 * live class. Same money gate as `refundNotesByDog`: unconfirmed rows keep the
 * fact that a refund happened but not its amount.
 */
export function refundNotesByClass(
  orders: MyEntry[],
  source: UserEntriesSource
): Record<string, RefundNote> {
  const confirmed = isMoneyConfirmed(source);
  const notes: Record<string, RefundNote> = {};
  for (const order of orders) {
    for (const dog of order.dogs) {
      for (const cls of dog.classes) {
        if (!hasOwnRefundNote(cls)) continue;
        const amountCents = Math.round((cls.refundAmount ?? 0) * 100);
        const date = cls.refundedAt ?? null;
        notes[cls.id] = confirmed
          ? {
              amountCents,
              date,
              kind: amountCents >= Math.round(cls.fee * 100) ? 'full' : 'partial',
            }
          : { amountCents: null, date, kind: 'unknown' };
      }
    }
  }
  return notes;
}
