/**
 * Cart Store Types
 *
 * Type definitions for the cart store, extracted from cartStore.ts.
 */

import type { Database } from '@myk9/supabase';

// Types from database
export type EntryCart = Database['public']['Tables']['entry_carts']['Row'];
export type EntryCartInsert = Database['public']['Tables']['entry_carts']['Insert'];
export type EntryCartItem = Database['public']['Tables']['entry_cart_items']['Row'];
export type EntryCartItemInsert = Database['public']['Tables']['entry_cart_items']['Insert'];

/**
 * The wizard cart opener's outcome (MYK9-581). There is no third case on
 * purpose: a caller cannot reach a state where it has neither a cart to render
 * nor a message to show. Lives here rather than beside `ensureCartOnce` so the
 * opener module and `CartState` do not have to import each other.
 */
export type EnsureCartResult =
  { kind: 'ready'; cart: CartWithDetails } | { kind: 'failed'; error: string };

/** What a Finish Payment link's entries came to on /cart (MYK9-873). */
export type PaymentLinkOutcomeKind = 'all-present' | 'some-missing' | 'none-left' | 'failed';

export interface PaymentLinkOutcome {
  /**
   * - `all-present`: every linked entry is a line in the cart.
   * - `some-missing`: the cart has lines, but not every linked entry is one.
   * - `none-left`: the cart has no lines at all.
   * - `failed`: the lookup or the rebuild failed; nothing is known about
   *   eligibility, so the caller shows a retryable error, never a notice.
   */
  kind: PaymentLinkOutcomeKind;
  requested: number;
  /** Linked entries missing from the cart that can no longer be paid. */
  unavailable: number;
  /** Linked entries missing from the cart that are still payable. */
  stillUnpaid: number;
}

/**
 * The FACTS a payment-link load established (MYK9-873), never the outcome: the
 * outcome is derived from these and the LIVE cart on every render, so removing a
 * line or clearing the cart can never leave a stale count or next action.
 */
export interface PaymentLinkFacts {
  /** `paymentLinkKey` of `linkIds`; the notice shows only for that link. */
  linkKey: string;
  linkIds: string[];
  /** The linked entries still payable here, or null when the lookup or rebuild failed. */
  payableIds: string[] | null;
}

// Cart status enum
export type CartStatus = 'active' | 'submitted' | 'abandoned' | 'expired';

// Extended cart item with related data
export interface CartItemWithDetails extends Omit<EntryCartItem, 'entry_id'> {
  /** Set only when Finish Payment is recovering an existing unpaid entry. */
  entry_id?: string | null;
  dog?:
    | {
        id: string;
        name: string;
        call_name: string | null;
        // MYK9-90: breed belongs to a registration, not to the dog. The cart is
        // a generic surface, so the PRIMARY registration answers — resolve it
        // with `getDogBreedLabel` rather than reading a `breed` off the dog.
        registrations?:
          | Array<{
              id?: string | null;
              created_at?: string | null;
              breed?: string | null;
            }>
          | null
          | undefined;
      }
    | undefined;
  class?:
    | {
        id: string;
        name: string;
        level: string | null;
        trial_id: string;
      }
    | undefined;
  handler?:
    | {
        id: string;
        first_name: string;
        last_name: string;
      }
    | undefined;
}

// Extended cart with related data
export interface CartWithDetails extends EntryCart {
  items: CartItemWithDetails[];
  show?:
    | {
        id: string;
        name: string;
        /** MYK9-3832: the registry whose entry agreement /cart asks her to accept. */
        organization?: string | null | undefined;
        start_date: string;
        entry_close_date: string;
        entry_close_time?: string | null | undefined;
        trials?:
          | {
              id: string;
              name?: string | null;
              trial_number?: string | null;
              date: string | null;
              timezone: string | null;
            }[]
          | null
          | undefined;
      }
    | undefined;
}

// New item input type
export interface NewCartItem {
  dogId: string;
  classId: string;
  handlerId?: string | undefined;
  /**
   * MYK9-2672: the handler's NAME: what the exhibitor typed, or the owner's name when the owner
   * handles. Fulfillment writes it to entries.handler. A typed name has no handlerId.
   */
  handlerName?: string | undefined;
  jumpHeight?: string | undefined;
  specialRequests?: string | undefined;
  entryFeeCents: number;
  /**
   * MYK9-879: the exhibitor declared the handler is a junior. Sent with the line
   * so checkout charges the junior fee; the server re-prices and verifies it.
   */
  juniorFeeDeclared?: boolean | undefined;
}

// Waitlist entry returned from the add_to_waitlist RPC
export interface WaitlistEntryResult {
  id: string;
  class_id: string;
  dog_id: string;
  exhibitor_id: string;
  handler_id: string | null;
  position: number;
  status: string;
  /** Class name for display (joined via cart item details) */
  className?: string | undefined;
}

/** MYK9-2903: add_to_waitlist's HINT when a line's handler record was merged out of sight. */
export const HANDLER_UNAVAILABLE_HINT = 'handler_unavailable';
export const WAIVER_REQUIRED_HINT = 'waiver_required';
/** `add_to_waitlist`'s HINT when the class has room after all (MYK9-2685). */
export const WAITLIST_SPOT_OPENED_HINT = 'waitlist_spot_opened';

// Result of a checkout that may include waitlisted entries
export interface CheckoutResult {
  /** Entry IDs that were confirmed normally */
  confirmed: string[];
  /** Waitlist entries for full classes */
  waitlisted: WaitlistEntryResult[];
  /**
   * MYK9-2903: `add_to_waitlist` refused a line because its handler record was merged into one
   * the exhibitor cannot see (HINT `handler_unavailable`). The loop stopped at that line;
   * `waitlisted` holds the requests saved before it and `savedItemIds` their cart lines.
   * `className` names the refused line's class.
   */
  handlerUnavailable?: { className: string | null; savedItemIds: string[] };
  /**
   * MYK9-3064: `add_to_waitlist` refused a line because the dog has not accepted a waiver the show
   * requires (HINT `waiver_required`). Stops like `handlerUnavailable`; `message` is the server's
   * worded refusal, which names the waivers.
   */
  waiverRequired?: { message: string; savedItemIds: string[] };
  /**
   * MYK9-3059: `add_to_waitlist` refused a line because the show's waitlist filled up or closed
   * (an earlier line of this same checkout can take the last place). `message` is the server's
   * sentence, written for the exhibitor; `savedItemIds` are the lines saved before it.
   */
  waitlistRefused?: { message: string; savedItemIds: string[] };
  /**
   * MYK9-3891: `add_to_waitlist` found room in the line's class (HINT `waitlist_spot_opened`), so
   * nothing was filed for it. Stops like `handlerUnavailable`.
   */
  spotOpened?: { itemId: string; savedItemIds: string[] };
  /**
   * MYK9-3891: filing failed for a reason with no worded refusal (an unrecognized error) after
   * earlier lines were saved. Those saves stand and are reported, never dropped; when nothing
   * was saved the whole call returns null instead.
   */
  failedAfterSaved?: { savedItemIds: string[] };
}

/**
 * A cart line the server removed on load because its class can no longer be
 * bought online (MYK9-656). Kept so the exhibitor is told what left and why.
 */
export interface DroppedCartItem {
  /** The cart the line was removed from; only that cart's notice shows it. */
  cartId: string;
  itemId: string;
  dogName: string | null;
  className: string | null;
  /** One sentence, e.g. "This class was cancelled" or "This class is full". */
  reason: string;
}

// Cart state interface
export interface CartState {
  // Data
  cart: CartWithDetails | null;
  isLoading: boolean;
  // True once a cart load has been initiated this session. Lets the cart UI keep
  // a hydration placeholder up before the first load resolves, instead of
  // flashing the empty-cart state on the pre-load frame of a direct visit.
  loadInitiated: boolean;
  error: string | null;
  lastSyncedAt: string | null;
  /**
   * The only part of the cart that survives a full document load: zustand's
   * `partialize` persists these ids (never the items). A Stripe return is a
   * full load, so this is what the checkout-result pages have to work with
   * before `loadActiveCart` rehydrates — it was already written and rehydrated,
   * just never declared here.
   */
  cartRecoveryInfo?: { id: string; showId: string; exhibitorId: string } | null;

  // Expiration tracking
  expirationWarning: boolean;

  /**
   * Line writes (add, remove, clear) on the current cart whose database call has
   * not returned yet (MYK9-2340). Pay is disabled while this is above zero, so
   * the lines Pay sends as the ones on screen are the lines the server has.
   */
  pendingCartWrites: number;

  /**
   * Lines the server removed from a loaded cart (MYK9-656). Accumulates across
   * loads and is persisted until dismissed: the lines are already gone, so a
   * reload must not also lose the explanation.
   */
  droppedClosedClassItems: DroppedCartItem[];
  dismissDroppedClosedClassItems: () => void;

  /**
   * What the last payment-link load on /cart established (MYK9-873). Keyed by
   * the link, not the cart, so it exists with no cart at all. Not persisted:
   * /cart keeps the link in its URL and re-reads it on every load.
   */
  paymentLinkFacts: PaymentLinkFacts | null;
  dismissPaymentLinkFacts: () => void;

  // Actions
  loadCart: (showId: string, exhibitorId: string) => Promise<CartWithDetails | null>;
  /** Hydrate the most recent active cart regardless of show — for direct
   * visits to /cart (refresh, new tab). The store is in-memory only. */
  loadActiveCart: (
    exhibitorId: string,
    options?: {
      showId?: string;
      recoveryEntryIds?: string[];
      /** The calling opener's token; its writes are dropped once false (MYK9-655). */
      isCurrent?: () => boolean;
    }
  ) => Promise<CartWithDetails | null>;
  /**
   * Recover-or-create this exhibitor's cart for a show as ONE coalesced unit.
   * The registration wizard's opener; never inserts while an active row exists,
   * and never resolves without either a cart or a message (MYK9-581).
   */
  ensureCart: (showId: string, exhibitorId: string) => Promise<EnsureCartResult>;
  createCart: (
    showId: string,
    exhibitorId: string,
    options?: { isCurrent?: () => boolean }
  ) => Promise<CartWithDetails | null>;
  addItem: (item: NewCartItem) => Promise<boolean>;
  /** MYK9-3892: every line as one insert; resolves how many lines are now in the cart. */
  addItems: (items: NewCartItem[]) => Promise<number>;
  removeItem: (itemId: string) => Promise<boolean>;
  /** Delete every line of these dogs as one write, after earlier writes settle (MYK9-2862). */
  removeDogLines: (dogIds: string[]) => Promise<boolean>;
  clearCart: () => Promise<boolean>;
  refreshCart: () => Promise<void>;
  abandonCart: () => Promise<boolean>;
  /**
   * Checkout that routes overflow cart items to the waitlist RPC instead of
   * creating normal entries. Returns a split result so the caller can show
   * "N confirmed, M added to wait list".
   */
  checkoutWithWaitlist: (
    exhibitorId: string,
    waitlistCartItemIds: Set<string>,
    /**
     * MYK9-3891: the lines to walk, in order; the cart's own lines when omitted. Deferred
     * wait-list lines have already left the cart when they are filed.
     */
    lines?: readonly CartItemWithDetails[]
  ) => Promise<CheckoutResult | null>;

  // Computed getters
  /** The sum of the lines' entry fees. Fee and total are computed with the live rate where shown. */
  getTotalEntryFees: () => number;
  getItemCount: () => number;
  getTimeUntilExpiration: () => number | null;
  isExpired: () => boolean;

  // State management
  setError: (error: string | null) => void;
  /**
   * Empty the store AND its persisted recovery ids, and drop every cart write
   * still in flight. Called when the signed-in user changes (MYK9-651).
   */
  reset: () => void;
}
