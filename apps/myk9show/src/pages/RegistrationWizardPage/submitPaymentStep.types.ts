/** Input types for `submitPaymentStep`, kept apart so that module stays under the line cap. */

import type {
  CartItemWithDetails,
  CartWithDetails,
  CheckoutResult,
  EnsureCartResult,
  NewCartItem,
} from '@/store/cartStore';

/** Subset of the cart store actions the checkout handoff needs. */
export interface PaymentStepCartDeps {
  clearCart: () => Promise<boolean>;
  ensureCart: (showId: string, exhibitorId: string) => Promise<EnsureCartResult>;
  addItem: (item: NewCartItem) => Promise<boolean>;
  /** MYK9-3892: the Pay fill as one insert; optional so older fakes still type-check. */
  addItems?: (items: NewCartItem[]) => Promise<number>;
  abandonCart: () => Promise<boolean>;
  /** MYK9-1964: what card checkout reads and runs once the cart is filled. */
  getCart: () => CartWithDetails | null;
  checkoutWithWaitlist: (
    exhibitorId: string,
    waitlistCartItemIds: Set<string>,
    /** MYK9-3891: the lines to walk; deferred wait-list lines have already left the cart. */
    lines?: readonly CartItemWithDetails[]
  ) => Promise<CheckoutResult | null>;
  removeItem: (itemId: string) => Promise<boolean>;
}

/** Per-show fee inputs shared by both submission paths. */
export interface PaymentStepShowFeeInfo {
  preEntryFee: string;
  dayOfShowFee?: string | undefined;
  startDate: string;
  entryOpenDate?: string | undefined;
  entryCloseDate?: string | undefined;
  /** Stored `HH:MM` entry window times; absent means the whole-day defaults. */
  entryOpenTime?: string | undefined;
  entryCloseTime?: string | undefined;
  /** The show's status, so a closed-out show refuses a staff entry at submit (MYK9-2622). */
  status?: string | undefined;
  entryWindowTimezone?: string | undefined;
  juniorHandlerFee?: string | undefined;
  /** `shows.early_discount_ends_on` (MYK9-3098): the day-of price starts the day after. */
  earlyDiscountEndsOn?: string | null | undefined;
}
