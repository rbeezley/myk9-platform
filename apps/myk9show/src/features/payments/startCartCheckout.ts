/**
 * MYK9-1964: the one way an entry cart goes to Stripe.
 *
 * `/cart`'s Pay button and the wizard's card Pay button both call this, so a
 * card payment from either place runs the same checks and opens the same kind of
 * checkout session (same success and cancel URLs, cancel lands on `/cart`). The
 * price is never sent from here: `stripe-checkout` prices the cart row it is
 * given, and only the cart id and show id travel.
 *
 * In order:
 *   1. a fresh class-availability read (skipped only when every line is an
 *      already-submitted entry), failing closed when it cannot be confirmed;
 *   2. the pay / wait-list split on those fresh facts: a full class with no
 *      wait list stops checkout with the reason;
 *   3. full classes that take a wait list are committed to it and their lines
 *      leave the cart; nothing left to pay goes to the success page;
 *   4. `createEntryCheckoutSession`, which holds the payable lines' spots and
 *      redirects to Stripe. MYK9-3891: a line that earlier lines in this cart
 *      crowd out of a class with a wait list leaves the cart before it and is
 *      filed as a wait-list request after the hold, before the redirect; if it
 *      is not saved, the redirect does not happen.
 *
 * The caller owns its own in-flight latch and what it shows; this returns what
 * happened and never touches the caller's UI state.
 */

import type {
  CartItemWithDetails,
  CartWithDetails,
  CheckoutResult,
  NewCartItem,
  WaitlistEntryResult,
} from '@/store/cartStore';
import { CheckoutSessionError, createEntryCheckoutSession } from '@/lib/stripe';
import {
  CART_ERROR,
  handlerUnavailableMessage,
  waiverRequiredMessage,
  waitlistRefusedMessage,
  withSavedWaitlistRequests,
  reportCheckoutFailure,
} from '@/pages/cartErrorCopy';
import { writeCartSplitCheckoutSummary } from './cartSplitCheckoutStorage';
import { splitCartItemsByJudgeDayCapacity } from './cartCapacitySplit';
import { cartTrialNames, describeBlockedCheckout } from './cartFullReasonCopy';
import { areAllCartItemsRecovered } from './cartFulfillmentView';
import {
  deferredWaitlistRefusal,
  savedDeferredItemIds,
  toNewCartItem,
  unrestoredLinesSentence,
} from './deferredWaitlist';
import type { CartCapacityFacts } from './cartCapacityFromJudgeDays';

export const CAPACITY_UNCONFIRMED_MESSAGE =
  'We could not confirm which classes are still open. Please check availability and try again.';

export const WAITLIST_SAVED_REFRESH_FAILED_MESSAGE =
  'Your waitlist request was saved, but we could not refresh your entry for payment. Please restart the app before trying again.';

export type CartCheckoutOutcome =
  /** Stripe's page is loading; keep the in-flight latch held. */
  | { kind: 'redirecting' }
  /** Every line went to a wait list; nothing to pay. The caller navigates. */
  | { kind: 'waitlistOnly'; path: string }
  /**
   * MYK9-2685: the exhibitor asked only to join wait lists ("Join waitlist"), but a class now
   * has room. Nothing was filed; the caller decides what she sees next.
   */
  | { kind: 'spotOpened'; message: string }
  /**
   * Checkout did not start. `status` is the server's HTTP status when it sent
   * one. `savedWaitlist` is present when wait-list requests were already saved
   * before the payment step failed, so the caller can say so.
   */
  | {
      kind: 'failed';
      message: string;
      status: number | null;
      savedWaitlist?: WaitlistEntryResult[];
    };

export interface StartCartCheckoutInput {
  /** The show's trials, when loaded, name a full trial in the blocked copy (MYK9-3672). */
  cart: Pick<CartWithDetails, 'id' | 'show_id' | 'show'>;
  /** The lines the store holds for `cart` right now. */
  items: CartItemWithDetails[];
  /** exhibitor_profiles.id of the cart owner. */
  exhibitorProfileId: string;
  /** A fresh availability read, or null when it could not be confirmed. */
  readCapacity: () => Promise<CartCapacityFacts | null>;
  /** Labels a full judge day in the blocked copy; an empty map names the date alone. */
  judgeNameById?: ReadonlyMap<string, string>;
  checkoutWithWaitlist: (
    exhibitorId: string,
    waitlistCartItemIds: Set<string>,
    lines?: readonly CartItemWithDetails[]
  ) => Promise<CheckoutResult | null>;
  removeItem: (itemId: string) => Promise<boolean>;
  /**
   * MYK9-3891: puts a crowded-out line back in the cart when payment does not go ahead and its
   * wait-list request was not saved, so a retry still has it. Omitted: the line is only named.
   */
  addItem?: ((item: NewCartItem) => Promise<boolean>) | undefined;
  /**
   * MYK9-2685: a "Join waitlist" press. A line the fresh read finds payable stops checkout
   * before anything is filed (`spotOpened`), so a wait-list request never becomes a charge.
   */
  nothingPayableExpected?: boolean | undefined;
  /**
   * MYK9-3795: called once with the wait-list requests this call saved, as soon as they are
   * saved and before payment is asked for. The wizard retires them from its draft.
   */
  onWaitlistSaved?: ((saved: WaitlistEntryResult[]) => void) | undefined;
}

/** "Good news: a spot opened in Novice Container. ..." Same words as `add_to_waitlist`. */
export function describeOpenedSpots(classNames: readonly string[]): string {
  const names = Array.from(new Set(classNames.map(name => name.trim()).filter(Boolean)));
  const where =
    names.length === 0
      ? 'a class you asked to wait for'
      : names.length === 1
        ? names[0]
        : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `Good news: a spot opened in ${where}, so it is no longer a waitlist request. Nothing was entered. Check the price and choose how to pay, or remove the class.`;
}

function createSplitCheckoutCorrelationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  return `split-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const failed = (message: string, status: number | null = null): CartCheckoutOutcome => ({
  kind: 'failed',
  message,
  status,
});

export async function startCartCheckout({
  cart,
  items,
  exhibitorProfileId,
  readCapacity,
  judgeNameById,
  checkoutWithWaitlist,
  removeItem,
  addItem,
  nothingPayableExpected = false,
  onWaitlistSaved,
}: StartCartCheckoutInput): Promise<CartCheckoutOutcome> {
  // A Stripe session is cart-wide. Skip the capacity read only when every line
  // is an already-submitted entry; a mixed cart stays fail closed so a new line
  // is never charged while availability is unknown.
  const onlyRecoveredItems = areAllCartItemsRecovered(items);
  // Wait-list requests this call saved; a later failure must not hide them.
  let savedWaitlist: WaitlistEntryResult[] = [];
  // MYK9-3891: crowded-out lines taken out of the cart before Pay, and those whose request saved.
  let removedDeferred: CartItemWithDetails[] = [];
  let savedDeferredIds = new Set<string>();
  /** Puts back every removed line whose request was not saved; a sentence when one could not be. */
  const restoreUnsavedDeferred = async (): Promise<string | null> => {
    const unsaved = removedDeferred.filter(item => !savedDeferredIds.has(item.id));
    removedDeferred = [];
    const lost: CartItemWithDetails[] = [];
    for (const item of unsaved) {
      if (!addItem || !(await addItem(toNewCartItem(item)))) lost.push(item);
    }
    return unrestoredLinesSentence(lost);
  };
  const failedAfterDeferred = async (message: string, status: number | null = null) => {
    const lost = await restoreUnsavedDeferred();
    const full = lost ? `${message} ${lost}` : message;
    return savedWaitlist.length > 0
      ? ({ kind: 'failed', message: full, status, savedWaitlist } as const)
      : failed(full, status);
  };

  try {
    // Re-check capacity at submit rather than trusting a render-time snapshot.
    // A class that filled while the exhibitor was deciding would otherwise be
    // classified payable, charged, and then refunded by the server's overflow
    // path. One fresh read routes it to the waitlist cleanly instead.
    const fresh = onlyRecoveredItems ? null : await readCapacity();

    // Fail closed: better to stop and say so than to charge against capacity
    // we could not verify.
    if (!onlyRecoveredItems && !fresh) {
      return failed(CAPACITY_UNCONFIRMED_MESSAGE);
    }

    // MYK9-1019: the server's effective "takes a waitlist", read fresh, so a
    // setting the secretary changed while this cart was open is honoured.
    const splitDecision = splitCartItemsByJudgeDayCapacity(
      items,
      fresh?.judgeDays ?? [],
      fresh?.classSpots ?? [],
      fresh?.waitlistClassIds ?? [],
      fresh?.showSpots ?? null,
      fresh?.trialSpots ?? []
    );
    const blockedItems = splitDecision.blockedItems;
    const deferredIds = splitDecision.deferredWaitlistItemIds;
    const deferredItems = items.filter(item => deferredIds.has(item.id));

    if (blockedItems.length > 0) {
      return failed(
        describeBlockedCheckout(
          blockedItems,
          splitDecision.fullReasonByItemId,
          judgeNameById,
          cartTrialNames(cart.show?.trials)
        )
      );
    }

    if (nothingPayableExpected) {
      const nowPayable = items.filter(
        item => !splitDecision.waitlistItemIds.has(item.id) && !deferredIds.has(item.id)
      );
      if (nowPayable.length > 0) {
        return {
          kind: 'spotOpened',
          message: describeOpenedSpots(nowPayable.map(item => item.class?.name ?? '')),
        };
      }
    }

    const splitResult = await checkoutWithWaitlist(
      exhibitorProfileId,
      splitDecision.waitlistItemIds,
      items.filter(item => !deferredIds.has(item.id))
    );

    if (!splitResult) {
      return failed(CART_ERROR.waitlistFailed);
    }
    savedWaitlist = splitResult.waitlisted;
    // MYK9-3795: a saved request is filed now, whatever the payment does next (cancelled,
    // refused, a later line refused), so the caller hears of it now and retires it from its
    // draft. Unpaid and refused lines are not named. Draft bookkeeping that fails (storage
    // unavailable) never stops the payment for the other lines.
    if (savedWaitlist.length > 0) {
      try {
        onWaitlistSaved?.(savedWaitlist);
      } catch {
        // The requests are saved on the server; a stale draft line is only offered again.
      }
    }

    // MYK9-2903: a line's handler can't be used; say how to fix it. Requests saved before it
    // leave the cart as on success (a retry finds them and does not add them twice), and the
    // sentence names them. `savedWaitlist` is not attached: no payment was asked for.
    if (splitResult.handlerUnavailable) {
      const { className, savedItemIds } = splitResult.handlerUnavailable;
      for (const itemId of savedItemIds) {
        if (!(await removeItem(itemId))) return failed(WAITLIST_SAVED_REFRESH_FAILED_MESSAGE);
      }
      return failed(
        handlerUnavailableMessage(
          className,
          splitResult.waitlisted.map(entry => entry.className)
        )
      );
    }

    // MYK9-3064: a dog still needs a club waiver. Same stop as above, in the server's words.
    if (splitResult.waiverRequired) {
      for (const itemId of splitResult.waiverRequired.savedItemIds) {
        if (!(await removeItem(itemId))) return failed(WAITLIST_SAVED_REFRESH_FAILED_MESSAGE);
      }
      return failed(
        waiverRequiredMessage(
          splitResult.waiverRequired.message,
          splitResult.waitlisted.map(entry => entry.className)
        )
      );
    }

    // MYK9-3891: a class had room after all, so its request was not filed. Same handling.
    if (splitResult.spotOpened) {
      const { itemId, savedItemIds } = splitResult.spotOpened;
      for (const savedId of savedItemIds) {
        if (!(await removeItem(savedId))) return failed(WAITLIST_SAVED_REFRESH_FAILED_MESSAGE);
      }
      const opened = items.find(item => item.id === itemId);
      return failed(
        withSavedWaitlistRequests(
          describeOpenedSpots([opened?.class?.name ?? '']),
          splitResult.waitlisted.map(entry => entry.className)
        )
      );
    }

    // MYK9-3891: filing failed without a worded refusal after some requests were saved.
    if (splitResult.failedAfterSaved) {
      for (const itemId of splitResult.failedAfterSaved.savedItemIds) {
        if (!(await removeItem(itemId))) return failed(WAITLIST_SAVED_REFRESH_FAILED_MESSAGE);
      }
      return failed(
        withSavedWaitlistRequests(
          CART_ERROR.waitlistFailed,
          splitResult.waitlisted.map(entry => entry.className)
        )
      );
    }

    // MYK9-3059: the show's waitlist filled or closed part-way; same handling, server's words.
    if (splitResult.waitlistRefused) {
      const { message, savedItemIds } = splitResult.waitlistRefused;
      for (const itemId of savedItemIds) {
        if (!(await removeItem(itemId))) return failed(WAITLIST_SAVED_REFRESH_FAILED_MESSAGE);
      }
      return failed(
        waitlistRefusedMessage(
          message,
          splitResult.waitlisted.map(entry => entry.className)
        )
      );
    }

    for (const itemId of Array.from(splitDecision.waitlistItemIds)) {
      const removed = await removeItem(itemId);
      if (!removed) {
        return failed(WAITLIST_SAVED_REFRESH_FAILED_MESSAGE);
      }
    }
    // MYK9-3891: Pay opens a page for exactly the lines left in the cart, so a deferred request
    // leaves it before the page is asked for, and is filed once the page holds the other spots.
    for (const item of deferredItems) {
      if (!(await removeItem(item.id))) {
        return failedAfterDeferred(CART_ERROR.checkoutFailed);
      }
      removedDeferred.push(item);
    }

    const splitCheckoutId =
      splitResult.waitlisted.length > 0 || deferredItems.length > 0
        ? createSplitCheckoutCorrelationId()
        : null;
    const writeSplitSummary = (waitlistEntries: WaitlistEntryResult[]) => {
      if (!splitCheckoutId) return;
      writeCartSplitCheckoutSummary({
        correlationId: splitCheckoutId,
        showId: cart.show_id,
        confirmedEntryCount: splitResult.confirmed.length,
        waitlistEntries,
      });
    };

    if (deferredItems.length === 0) writeSplitSummary(splitResult.waitlisted);

    if (splitResult.confirmed.length === 0) {
      return {
        kind: 'waitlistOnly',
        path: splitCheckoutId
          ? `/checkout/success?waitlist=1&split=${encodeURIComponent(splitCheckoutId)}`
          : '/checkout/success?waitlist=1',
      };
    }

    // Redirects to Stripe Checkout for the remaining confirmed entries. The
    // lines on screen less those just moved to a wait list are the cart Pay
    // agreed to; the server refuses a cart that is not exactly them (MYK9-2340).
    const deferred: { refusal: string | null } = { refusal: null };
    const fileDeferredWaitlist = async (): Promise<boolean> => {
      const deferredResult = await checkoutWithWaitlist(
        exhibitorProfileId,
        deferredIds,
        deferredItems
      );
      const saved = deferredResult?.waitlisted ?? [];
      savedDeferredIds = savedDeferredItemIds(deferredItems, saved);
      if (saved.length > 0) {
        savedWaitlist = [...savedWaitlist, ...saved];
        try {
          // Every request saved so far, not only this batch: the wizard's draft keeps one
          // handled set, and a batch alone would let an autosave write the first one back.
          onWaitlistSaved?.(savedWaitlist);
        } catch {
          // As above: the requests are saved on the server.
        }
      }
      deferred.refusal = deferredWaitlistRefusal(deferredResult, deferredItems);
      if (deferred.refusal) return false;
      writeSplitSummary(savedWaitlist);
      return true;
    };

    const redirected = await createEntryCheckoutSession(cart.id, {
      showId: cart.show_id,
      expectedItemIds: items
        .filter(item => !splitDecision.waitlistItemIds.has(item.id) && !deferredIds.has(item.id))
        .map(item => item.id),
      ...(splitCheckoutId ? { splitCheckoutId } : {}),
      ...(deferredItems.length > 0 ? { beforeRedirect: fileDeferredWaitlist } : {}),
    });
    if (redirected === false) {
      return failedAfterDeferred(deferred.refusal ?? CART_ERROR.checkoutFailed);
    }
    return { kind: 'redirecting' };
  } catch (err) {
    // Say what the server said when it wrote it for the exhibitor: it tells
    // failures they can act on (fees were re-priced, review and retry) from
    // ones they cannot (the club has no payout account).
    const status = err instanceof CheckoutSessionError ? err.status : null;
    return failedAfterDeferred(reportCheckoutFailure(err, cart.id), status);
  }
}
