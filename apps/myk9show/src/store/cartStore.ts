/**
 * Cart Store
 *
 * Manages shopping cart state for entry submissions.
 * Uses Zustand with localStorage persistence for cart recovery.
 *
 * Following patterns from myK9Qv3 entryStore and existing stores in this codebase.
 */

import { queryClient } from '@/lib/queryClient';
import { MY_WAITLIST_KEY } from '@/hooks/queries/useMyWaitlistEntries';
import { create } from 'zustand';
import { devtools, persist } from 'zustand/middleware';
import { supabase } from '@/lib/supabase';
import { logger } from '@/services/LoggingService';
import { ensureError } from '@myk9/core';
import { onAccountBoundary } from '@/lib/accountBoundary';

import type {
  CartState,
  CartWithDetails,
  CartItemWithDetails,
  NewCartItem,
  EntryCartInsert,
  WaitlistEntryResult,
  CheckoutResult,
} from './cartStore.types';
import {
  HANDLER_UNAVAILABLE_HINT,
  WAITLIST_SPOT_OPENED_HINT,
  WAIVER_REQUIRED_HINT,
} from './cartStore.types';

import {
  CART_EXPIRATION_MINUTES,
  EXPIRATION_WARNING_MINUTES,
  CART_ITEM_SELECT,
  CART_SHOW_SELECT,
  toCartItemInsert,
} from './cartStore.helpers';
import { findRecoverableEntries, loadCartItemsByCartId } from './cartStore.recovery';
import type { RecoverableEntryRow, RecoveryOutcome } from './cartStore.recovery';
import {
  paymentLinkFactsState,
  paymentLinkKey,
  settlePaymentLinkCart,
  type SettleCartLines,
} from './cartStore.paymentLink';
import { settleCartLines } from './cartStore.reconciliation';
import { waitlistRefusalSentence } from './cartWaitlistRefusal';
import {
  ensureCartOnce,
  isActiveCartUniqueViolation,
  resetEnsureCartInFlight,
} from './cartStore.ensureCart';
import {
  captureCartWriteGuard,
  guardedSet,
  invalidateCartWrites,
  type CartWriteGuard,
} from './cartStore.session';
import {
  cartRevision,
  cartWritesInFlight,
  cartWritesBeforeSettled,
  finishCartWrite,
  isSettleCurrent,
  resetCartWriteTracking,
  startCartWrite,
} from './cartStore.itemWrites';
import { recoverCartHold, type RecoverableCartRow } from './cartStore.recoverHold';
import { findRecoverableCart } from './cartStore.pickCart';
import { mergeDroppedItems } from './cartStore.classClosure';

// Re-export types so existing imports continue to work
export type {
  CartStatus,
  CartItemWithDetails,
  CartWithDetails,
  EnsureCartResult,
  NewCartItem,
  WaitlistEntryResult,
  CheckoutResult,
} from './cartStore.types';

/**
 * Statuses only the payment webhook (service role) may leave; Clear Cart never
 * writes them. 'fulfilling' is a paid cart the webhook is fulfilling (MYK9-964).
 */
const CLOSED_CART_STATUSES = new Set(['fulfilling', 'submitted', 'refund_pending', 'abandoned']);

const recoveryCartInFlight = new Map<string, Promise<CartWithDetails | null>>();

/** Mirror the current cart's in-flight line writes into the store, for Pay. */
function publishPendingWrites(cartId: string, count: number): void {
  if (useCartStore.getState().cart?.id === cartId) {
    useCartStore.setState({ pendingCartWrites: count });
  }
}

/**
 * Apply one write's own change to the CURRENT cart, never to a copy read before
 * the write's await (MYK9-2340). Dropped once the account changed or the store
 * holds another cart.
 */
function updateCurrentCart(
  cartId: string,
  guard: CartWriteGuard,
  change: (current: CartWithDetails) => CartWithDetails
): void {
  if (!guard()) return;
  useCartStore.setState(state =>
    state.cart?.id === cartId
      ? { cart: change(state.cart), lastSyncedAt: new Date().toISOString() }
      : {}
  );
}

/** Returns the write's id, which its `endLineWrite` hands back. */
function beginLineWrite(cartId: string): number {
  const { id, inFlight } = startCartWrite(cartId);
  publishPendingWrites(cartId, inFlight);
  return id;
}

/**
 * A line write returned. When it was the cart's last one in flight, re-read the
 * cart's lines once and adopt them, unless a newer write started meanwhile (its
 * own settle reads again) or the account or cart changed. This is what makes the
 * list the server's after a failed write, a duplicate add, or another tab.
 */
async function endLineWrite(cartId: string, writeId: number, guard: CartWriteGuard): Promise<void> {
  const remaining = finishCartWrite(cartId, writeId);
  publishPendingWrites(cartId, remaining);
  if (remaining > 0) return;
  const revision = cartRevision(cartId);
  let items: CartItemWithDetails[];
  try {
    items = await loadCartItemsByCartId(cartId);
  } catch (error) {
    logger.warn('Cart settle re-read failed', 'cartStore', { cartId }, ensureError(error));
    return;
  }
  if (!isSettleCurrent(cartId, revision)) return;
  updateCurrentCart(cartId, guard, current => ({ ...current, items }));
}

export const useCartStore = create<CartState>()(
  devtools(
    persist(
      (set, get) => ({
        // Initial state
        cart: null,
        isLoading: false,
        loadInitiated: false,
        error: null,
        lastSyncedAt: null,
        expirationWarning: false,
        pendingCartWrites: 0,
        droppedClosedClassItems: [],
        paymentLinkFacts: null,

        // Load existing cart for a show
        loadCart: async (showId: string, exhibitorId: string) => {
          const guard = captureCartWriteGuard();
          const write = guardedSet<CartState>(set, guard);
          write({ isLoading: true, error: null });

          try {
            // Use order + limit(1) so duplicate active carts (e.g. from React
            // StrictMode double-invoke) don't cause maybeSingle() to throw.
            const { data: cartData, error: cartError } = await supabase
              .from('entry_carts')
              .select(CART_SHOW_SELECT)
              .eq('show_id', showId)
              .eq('exhibitor_id', exhibitorId)
              .eq('status', 'active')
              .gt('expires_at', new Date().toISOString())
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle();

            if (cartError) {
              logger.error('Error loading cart', 'cartStore', { showId, exhibitorId }, cartError);
              throw cartError;
            }

            if (!cartData) {
              write({ cart: null, isLoading: false });
              return null;
            }

            const { data: itemsData, error: itemsError } = await supabase
              .from('entry_cart_items')
              .select(CART_ITEM_SELECT)
              .eq('cart_id', cartData.id);

            if (itemsError) {
              logger.error(
                'Error loading cart items',
                'cartStore',
                { cartId: cartData.id },
                itemsError
              );
              throw itemsError;
            }

            const closure = await settleCartLines({
              cartId: cartData.id,
              showId,
              items: (itemsData || []) as CartItemWithDetails[],
            });
            const items = closure.items;

            // The row's totals are the database's (MYK9-2340); the screen sums the lines.
            const cartWithDetails: CartWithDetails = {
              ...cartData,
              items,
              show: cartData.show as CartWithDetails['show'],
            };

            write({
              cart: cartWithDetails,
              isLoading: false,
              lastSyncedAt: new Date().toISOString(),
              droppedClosedClassItems: mergeDroppedItems(
                get().droppedClosedClassItems,
                closure.dropped,
                cartData.id
              ),
            });

            const timeUntilExpiry = get().getTimeUntilExpiration();
            if (
              timeUntilExpiry !== null &&
              timeUntilExpiry < EXPIRATION_WARNING_MINUTES * 60 * 1000
            ) {
              write({ expirationWarning: true });
            }

            return cartWithDetails;
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to load your entry';
            write({ error: message, isLoading: false });
            logger.error(
              'Failed to load cart',
              'cartStore',
              { showId, exhibitorId },
              ensureError(error)
            );
            return null;
          }
        },

        // Load the most recent recoverable cart regardless of show — lets
        // /cart be visited directly (deep link, refresh, new tab). Recovery
        // deliberately excludes submitted/abandoned carts; those are terminal.
        loadActiveCart: async (exhibitorId: string, options = {}) => {
          const guard = captureCartWriteGuard(options.isCurrent);
          const write = guardedSet<CartState>(set, guard);
          write({ isLoading: true, error: null, loadInitiated: true });

          // The newest openable cart WITH items, not merely the newest (MYK9-650).
          const lookup = await findRecoverableCart({ exhibitorId, showId: options.showId });
          if (lookup.kind === 'error') {
            logger.error(
              'Error finding active cart',
              'cartStore',
              { exhibitorId },
              ensureError(lookup.error)
            );
            write({ cart: null, isLoading: false });
            return null;
          }
          let data: RecoverableCartRow | null = lookup.kind === 'found' ? lookup.cart : null;
          const linkIds = options.recoveryEntryIds ?? [];
          // The link's payable entries, read once per load (MYK9-873).
          let linkLookup: RecoveryOutcome<RecoverableEntryRow[]> | null = null;
          if (!data) {
            // A submitted unpaid entry may no longer have the cart shell that
            // originally created it. Deep-linked Finish Payment recovery is
            // scoped to explicit entry ids, so create a fresh shell and let
            // the normal exact-entry recovery path hydrate it below.
            if (options.showId && linkIds.length) {
              linkLookup = await findRecoverableEntries({
                showId: options.showId,
                exhibitorId,
                entryIds: linkIds,
              });
              // Nothing payable (or the lookup failed): there is no cart to make,
              // and the link's facts are all there is to show.
              if (!linkLookup.ok || linkLookup.value.length === 0) {
                write({
                  cart: null,
                  isLoading: false,
                  ...paymentLinkFactsState(linkIds, linkLookup.ok ? [] : null),
                });
                return null;
              }
              const recoveryKey = `${exhibitorId}:${options.showId}:${paymentLinkKey(linkIds)}`;
              let recoveryPromise = recoveryCartInFlight.get(recoveryKey);
              if (!recoveryPromise) {
                recoveryPromise = get().createCart(options.showId, exhibitorId, {
                  isCurrent: guard,
                });
                recoveryCartInFlight.set(recoveryKey, recoveryPromise);
              }
              let recoveryCart: CartWithDetails | null;
              try {
                recoveryCart = await recoveryPromise;
              } finally {
                if (recoveryCartInFlight.get(recoveryKey) === recoveryPromise) {
                  recoveryCartInFlight.delete(recoveryKey);
                }
              }
              if (recoveryCart) {
                data = {
                  id: recoveryCart.id,
                  show_id: recoveryCart.show_id,
                  status: recoveryCart.status,
                  expires_at: recoveryCart.expires_at,
                };
              }
            }

            if (!data) {
              write({ cart: null, isLoading: false });
              return null;
            }
          }

          let recoveredExpiresAt = data.expires_at;
          let recoveredSessionId: string | null | undefined;
          const expiresAtMs = data.expires_at ? new Date(data.expires_at).getTime() : null;
          const needsRecovery =
            data.status === 'expired' || (expiresAtMs !== null && expiresAtMs <= Date.now());

          if (needsRecovery) {
            // Reactivates the row as well as extending the hold: an 'expired'
            // row is outside the partial unique index, so leaving it there lets
            // a second createCart insert a rival empty cart that then wins every
            // `created_at desc` read (review C P2-1).
            const recovered = await recoverCartHold(data, exhibitorId);
            if (recovered.kind === 'failed') {
              write({ cart: null, isLoading: false });
              return null;
            }
            data = recovered.row;
            recoveredExpiresAt = recovered.expiresAt;
            recoveredSessionId = null;
          }

          const { data: cartData, error: cartError } = await supabase
            .from('entry_carts')
            .select(CART_SHOW_SELECT)
            .eq('id', data.id)
            .eq('exhibitor_id', exhibitorId)
            .in('status', ['active', 'expired'])
            .limit(1)
            .maybeSingle();

          if (cartError) {
            logger.error('Error loading recovered cart', 'cartStore', { exhibitorId }, cartError);
            write({ cart: null, isLoading: false });
            return null;
          }

          if (!cartData) {
            write({ cart: null, isLoading: false });
            return null;
          }

          let items: CartItemWithDetails[];
          try {
            items = await loadCartItemsByCartId(cartData.id);
          } catch (error) {
            logger.error(
              'Error loading recovered cart items',
              'cartStore',
              { cartId: cartData.id },
              ensureError(error)
            );
            write({ cart: null, isLoading: false });
            return null;
          }

          // Reconcile against live entries, then drop classes that closed or
          // filled since (a recovered draft may be months old).
          const settle: SettleCartLines = lines =>
            settleCartLines({ cartId: cartData.id, showId: cartData.show_id, items: lines });

          // MYK9-873: a payment link refills an EMPTY cart with its still-payable
          // entries (never one that holds lines), and stores the link's facts;
          // the notice derives its outcome from them and the LIVE cart.
          let linkState: ReturnType<typeof paymentLinkFactsState> | null = null;
          let closure: Awaited<ReturnType<SettleCartLines>>;
          if (linkIds.length) {
            const linked = await settlePaymentLinkCart({
              cartId: cartData.id,
              showId: cartData.show_id,
              exhibitorId,
              linkIds,
              items,
              payable:
                linkLookup ??
                (await findRecoverableEntries({
                  showId: cartData.show_id,
                  exhibitorId,
                  entryIds: linkIds,
                })),
              settle,
            });
            closure = linked;
            linkState = paymentLinkFactsState(linkIds, linked.payableIds);
          } else {
            closure = await settle(items);
          }
          items = closure.items;

          const cartWithDetails: CartWithDetails = {
            ...cartData,
            expires_at: recoveredExpiresAt,
            stripe_checkout_session_id: recoveredSessionId ?? cartData.stripe_checkout_session_id,
            items,
            show: cartData.show as CartWithDetails['show'],
          };

          write({
            cart: cartWithDetails,
            isLoading: false,
            lastSyncedAt: new Date().toISOString(),
            expirationWarning: false,
            droppedClosedClassItems: mergeDroppedItems(
              get().droppedClosedClassItems,
              closure.dropped,
              cartData.id
            ),
            ...linkState,
          });

          return cartWithDetails;
        },

        /**
         * The wizard's opener: recover this exhibitor's cart for the show, or
         * create one — as a single coalesced unit, resolving `ready` or
         * `failed` and never nothing-with-no-reason (MYK9-581).
         */
        ensureCart: (showId: string, exhibitorId: string) => {
          // A failure reported after the user changed must not land either.
          const write = guardedSet<CartState>(set, captureCartWriteGuard());
          return ensureCartOnce(showId, exhibitorId, {
            loadActiveCart: (exhibitorIdArg, options) =>
              get().loadActiveCart(exhibitorIdArg, options),
            createCart: (showIdArg, exhibitorIdArg, options) =>
              get().createCart(showIdArg, exhibitorIdArg, options),
            // `createCart` logs and swallows its PostgREST error, leaving the
            // message on the store; reading it back is the only way the opener's
            // own log line can name the real failure (review C P3-1).
            lastError: () => get().error,
            // The store's own record of the same failure the caller is handed.
            // `loadActiveCart` clears `isLoading` on every exit it owns, but a
            // throw escapes before that, so clearing it here is what keeps a
            // rejected entries-reconcile read from leaving the step mid-load.
            onFailure: (message: string, cause?: unknown) => {
              write({ error: message, isLoading: false });
              logger.error(
                'Failed to open cart',
                'cartStore',
                { showId, exhibitorId },
                ensureError(cause ?? new Error(message))
              );
            },
          });
        },

        // Create a new cart
        createCart: async (showId: string, exhibitorId: string, options = {}) => {
          const guard = captureCartWriteGuard(options.isCurrent);
          const write = guardedSet<CartState>(set, guard);
          write({ isLoading: true, error: null });

          try {
            const expiresAt = new Date(
              Date.now() + CART_EXPIRATION_MINUTES * 60 * 1000
            ).toISOString();

            const cartInsert: EntryCartInsert = {
              show_id: showId,
              exhibitor_id: exhibitorId,
              status: 'active',
              expires_at: expiresAt,
            };

            const { data: cartData, error: cartError } = await supabase
              .from('entry_carts')
              .insert(cartInsert)
              .select(CART_SHOW_SELECT)
              .single();

            if (cartError) {
              // Another tab won the race for this (show, exhibitor): the row
              // the index is protecting is this exhibitor's own cart. RECOVER
              // it — `loadActiveCart` reads `status IN ('active','expired')`
              // with no expiry filter, extends a lapsed hold by id and keeps
              // the items. Expiring it and inserting a fresh empty shell in its
              // place is what orphaned a drafted cart. Matched by index NAME so
              // a violation of some other constraint still surfaces.
              if (isActiveCartUniqueViolation(cartError)) {
                logger.warn(
                  'Active cart already exists for this show; recovering it instead',
                  'cartStore',
                  { showId, exhibitorId }
                );
                return get().loadActiveCart(exhibitorId, { showId, isCurrent: guard });
              }
              logger.error('Error creating cart', 'cartStore', { showId, exhibitorId }, cartError);
              throw cartError;
            }

            const cartWithDetails: CartWithDetails = {
              ...cartData,
              items: [],
              show: cartData.show as CartWithDetails['show'],
            };

            write({
              cart: cartWithDetails,
              isLoading: false,
              lastSyncedAt: new Date().toISOString(),
              expirationWarning: false,
            });

            return cartWithDetails;
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to create your entry';
            write({ error: message, isLoading: false });
            logger.error(
              'Failed to create cart',
              'cartStore',
              { showId, exhibitorId },
              ensureError(error)
            );
            return null;
          }
        },

        // Add item to cart. MYK9-2340: writes only the line; the database derives
        // the cart's totals and moves its version. The new line is applied to the
        // CURRENT store state, never to a copy read before the await, so two fast
        // clicks both land; the settle re-read then makes the list the server's.
        addItem: async (item: NewCartItem) => {
          const guard = captureCartWriteGuard();
          const write = guardedSet<CartState>(set, guard);
          const { cart } = get();
          if (!cart) {
            // Says WHICH add was dropped and what the store held instead. The
            // bare `write({ error })` was invisible in logs, so a chip clicked
            // before the cart finished loading looked to the exhibitor like a
            // failed add and to us like nothing at all (MYK9-542).
            logger.warn('addItem called with no active cart; the click was dropped', 'cartStore', {
              dogId: item.dogId,
              classId: item.classId,
              loadInitiated: get().loadInitiated,
              isLoading: get().isLoading,
            });
            write({ error: 'No active entry' });
            return false;
          }

          const cartId = cart.id;
          const writeId = beginLineWrite(cartId);
          try {
            const { data: newItem, error: insertError } = await supabase
              .from('entry_cart_items')
              .insert(toCartItemInsert(cartId, item))
              .select(CART_ITEM_SELECT)
              .single();

            if (insertError) {
              // 23505 on entry_cart_items_unique_dog_class_idx means this cart
              // ALREADY holds this (dog, class): the exhibitor's intent is already
              // satisfied, and the settle re-read below brings the row into the
              // list (MYK9-530).
              if (insertError.code === '23505') {
                logger.warn(
                  'Cart item already present; the settle re-read refreshes the list',
                  'cartStore',
                  { cartId, dogId: item.dogId, classId: item.classId },
                  insertError
                );
                return true;
              }
              logger.error(
                'Error adding cart item',
                'cartStore',
                { cartId, dogId: item.dogId, classId: item.classId },
                insertError
              );
              throw insertError;
            }

            const added = newItem as CartItemWithDetails;
            updateCurrentCart(cartId, guard, current => ({
              ...current,
              items: current.items.some(i => i.id === added.id)
                ? current.items
                : [...current.items, added],
              // The database severed any open Stripe page with this insert.
              stripe_checkout_session_id: null,
            }));
            return true;
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to add item';
            write({ error: message });
            logger.error(
              'Failed to add cart item',
              'cartStore',
              { cartId, dogId: item.dogId, classId: item.classId },
              ensureError(error)
            );
            return false;
          } finally {
            await endLineWrite(cartId, writeId, guard);
          }
        },

        // MYK9-3892: the wizard's Pay fills the cart with ONE insert and ONE settle re-read,
        // not an insert and a re-read per line. The insert is one statement, so it adds all
        // lines or none; a line already there (another tab) fails it, and each line then goes
        // through `addItem`, which tolerates that. Resolves how many lines are now in.
        addItems: async (items: NewCartItem[]) => {
          if (items.length < 2) {
            return items.length === 1 && (await get().addItem(items[0] as NewCartItem)) ? 1 : 0;
          }
          const guard = captureCartWriteGuard();
          const { cart } = get();
          if (!cart) {
            guardedSet<CartState>(set, guard)({ error: 'No active entry' });
            return 0;
          }
          const cartId = cart.id;
          const writeId = beginLineWrite(cartId);
          try {
            const { data, error } = await supabase
              .from('entry_cart_items')
              // A bulk insert sends every row's columns; a column a row leaves out (an
              // undeclared junior fee) takes its default, as in addItem, not NULL.
              .insert(
                items.map(item => toCartItemInsert(cartId, item)),
                { defaultToNull: false }
              )
              .select(CART_ITEM_SELECT);
            if (error && error.code !== '23505') throw error;
            if (!error) {
              const added = (data ?? []) as CartItemWithDetails[];
              updateCurrentCart(cartId, guard, current => ({
                ...current,
                items: [...current.items.filter(i => !added.some(a => a.id === i.id)), ...added],
                // The database severed any open Stripe page with this insert.
                stripe_checkout_session_id: null,
              }));
              return items.length;
            }
            logger.warn('A line was already in the cart; adding one at a time', 'cartStore', {
              cartId,
            });
          } catch (error) {
            guardedSet<CartState>(
              set,
              guard
            )({
              error: error instanceof Error ? error.message : 'Failed to add item',
            });
            logger.error('Failed to add cart items', 'cartStore', { cartId }, ensureError(error));
            return 0;
          } finally {
            await endLineWrite(cartId, writeId, guard);
          }
          let count = 0;
          for (const item of items) {
            if (!(await get().addItem(item))) break;
            count++;
          }
          return count;
        },

        // Every line of these dogs, as ONE write (MYK9-2862): checkout stays blocked
        // (`pendingCartWrites`) from the start until the settle re-read, and an add
        // started earlier is waited for, so its row cannot be missed and then billed.
        removeDogLines: async (dogIds: string[]) => {
          const guard = captureCartWriteGuard();
          const write = guardedSet<CartState>(set, guard);
          const { cart } = get();
          if (!cart) {
            write({ error: 'No active entry' });
            return false;
          }
          if (dogIds.length === 0) return true;
          const cartId = cart.id;
          const writeId = beginLineWrite(cartId);
          try {
            await cartWritesBeforeSettled(cartId, writeId);
            const { data, error } = await supabase
              .from('entry_cart_items')
              .delete()
              .eq('cart_id', cartId)
              .in('dog_id', dogIds)
              .select('id');
            if (error) throw error;
            const dropped = new Set(dogIds);
            updateCurrentCart(cartId, guard, current => ({
              ...current,
              items: current.items.filter(i => !dropped.has(i.dog_id)),
              // The database severs an open Stripe page on any line change.
              ...((data ?? []).length > 0 ? { stripe_checkout_session_id: null } : {}),
            }));
            return true;
          } catch (error) {
            write({ error: error instanceof Error ? error.message : 'Failed to remove dogs' });
            logger.error('Failed to remove dog lines', 'cartStore', { cartId }, ensureError(error));
            return false;
          } finally {
            await endLineWrite(cartId, writeId, guard);
          }
        },

        // Remove item from cart (MYK9-2340: the line only; see addItem).
        removeItem: async (itemId: string) => {
          const guard = captureCartWriteGuard();
          const write = guardedSet<CartState>(set, guard);
          const { cart } = get();
          if (!cart) {
            write({ error: 'No active entry' });
            return false;
          }

          const cartId = cart.id;
          const writeId = beginLineWrite(cartId);
          try {
            const { error: deleteError } = await supabase
              .from('entry_cart_items')
              .delete()
              .eq('id', itemId);

            if (deleteError) {
              logger.error('Error removing cart item', 'cartStore', { itemId }, deleteError);
              throw deleteError;
            }

            updateCurrentCart(cartId, guard, current => ({
              ...current,
              items: current.items.filter(i => i.id !== itemId),
              stripe_checkout_session_id: null,
            }));
            return true;
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to remove item';
            write({ error: message });
            logger.error('Failed to remove cart item', 'cartStore', { itemId }, ensureError(error));
            return false;
          } finally {
            await endLineWrite(cartId, writeId, guard);
          }
        },

        // Clear all items from cart
        clearCart: async () => {
          const guard = captureCartWriteGuard();
          const write = guardedSet<CartState>(set, guard);
          const { cart } = get();
          if (!cart) {
            write({ error: 'No active entry' });
            return false;
          }

          // Bumps the revision, so a settle re-read already pending for an
          // earlier click cannot put the cleared lines back (MYK9-2340).
          const writeId = beginLineWrite(cart.id);
          try {
            // MYK9-975: an open Checkout page can still be paid after this. The
            // webhook refunds a late payment only on a cart that is abandoned
            // AND still holds that session id, so abandon the cart, leave its
            // session id (and lines, as evidence) untouched, and hand back a
            // fresh empty cart; abandoning also frees the one-active-cart slot.
            // A cart the webhook already closed (paid, or queued for refund) is
            // owned by the service role: never touch it, just open a new one.
            if (cart.stripe_checkout_session_id) {
              if (!CLOSED_CART_STATUSES.has(cart.status ?? '')) {
                const { error: abandonError } = await supabase
                  .from('entry_carts')
                  .update({ status: 'abandoned' })
                  .eq('id', cart.id);
                if (abandonError) {
                  logger.error(
                    'Error abandoning cart with an open checkout',
                    'cartStore',
                    { cartId: cart.id },
                    abandonError
                  );
                  throw abandonError;
                }
              }
              const fresh = await get().createCart(cart.show_id, cart.exhibitor_id, {
                isCurrent: guard,
              });
              // No new cart: the old one must not stay on screen.
              if (!fresh) write({ cart: null });
              // createCart recovers another tab's cart when it loses the
              // one-active-cart race. That cart stays in the store (it is what
              // the exhibitor really has) but Clear Cart did not clear it, so
              // report failure: callers append to a cleared cart.
              return fresh !== null && fresh.items.length === 0;
            }

            // The database derives the totals and severs any page with the delete.
            const { error: deleteError } = await supabase
              .from('entry_cart_items')
              .delete()
              .eq('cart_id', cart.id);

            if (deleteError) {
              logger.error(
                'Error clearing cart items',
                'cartStore',
                { cartId: cart.id },
                deleteError
              );
              throw deleteError;
            }

            updateCurrentCart(cart.id, guard, current => ({
              ...current,
              items: [],
              stripe_checkout_session_id: null,
            }));
            return true;
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to clear your entry';
            write({ error: message });
            logger.error('Failed to clear cart', 'cartStore', {}, ensureError(error));
            return false;
          } finally {
            await endLineWrite(cart.id, writeId, guard);
          }
        },

        // Refresh cart data from database
        refreshCart: async () => {
          const { cart } = get();
          if (!cart) return;
          await get().loadCart(cart.show_id, cart.exhibitor_id);
        },

        // Abandon cart (mark as abandoned)
        abandonCart: async () => {
          const guard = captureCartWriteGuard();
          const write = guardedSet<CartState>(set, guard);
          const { cart } = get();
          if (!cart) return true;

          try {
            const { error: updateError } = await supabase
              .from('entry_carts')
              .update({ status: 'abandoned' })
              .eq('id', cart.id);

            if (updateError) {
              logger.error('Error abandoning cart', 'cartStore', { cartId: cart.id }, updateError);
              throw updateError;
            }

            write({
              cart: null,
              expirationWarning: false,
              lastSyncedAt: new Date().toISOString(),
            });

            return true;
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to abandon your entry';
            write({ error: message });
            logger.error('Failed to abandon cart', 'cartStore', {}, ensureError(error));
            return false;
          }
        },

        // Computed getters
        getTotalEntryFees: () =>
          (get().cart?.items ?? []).reduce((sum, line) => sum + (line.entry_fee_cents || 0), 0),
        getItemCount: () => get().cart?.items.length || 0,

        getTimeUntilExpiration: () => {
          const expiresAt = get().cart?.expires_at;
          if (!expiresAt) return null;
          return Math.max(0, new Date(expiresAt).getTime() - Date.now());
        },

        isExpired: () => {
          const timeRemaining = get().getTimeUntilExpiration();
          return timeRemaining !== null && timeRemaining <= 0;
        },

        // Checkout routing overflow cart items to waitlist RPC
        checkoutWithWaitlist: async (
          exhibitorId: string,
          waitlistCartItemIds: Set<string>,
          lines?: readonly CartItemWithDetails[]
        ): Promise<CheckoutResult | null> => {
          const guard = captureCartWriteGuard();
          const write = guardedSet<CartState>(set, guard);
          const { cart } = get();
          if (!cart) {
            write({ error: 'No active entry' });
            return null;
          }

          const confirmed: string[] = [];
          const waitlisted: WaitlistEntryResult[] = [];
          const savedItemIds: string[] = [];

          try {
            for (const item of lines ?? cart.items) {
              if (!item.class_id || !item.dog_id) continue;

              if (waitlistCartItemIds.has(item.id)) {
                // Add to waitlist instead of creating a normal entry
                const rpcArgs: {
                  p_class_id: string;
                  p_exhibitor_id: string;
                  p_dog_id: string;
                  p_handler_id?: string;
                  p_handler_name?: string;
                } = {
                  p_class_id: item.class_id,
                  p_exhibitor_id: exhibitorId,
                  p_dog_id: item.dog_id,
                };
                if (item.handler_id) rpcArgs.p_handler_id = item.handler_id;
                // MYK9-2753: the typed handler name rides the wait list to the offered entry.
                const handlerName = item.handler_name?.trim();
                if (handlerName) rpcArgs.p_handler_name = handlerName;
                const { data, error: rpcError } = await supabase.rpc('add_to_waitlist', rpcArgs);

                if (rpcError?.hint === HANDLER_UNAVAILABLE_HINT) {
                  // MYK9-2903: the exhibitor can fix this one (pick the handler again), so it
                  // goes back worded rather than as a generic failure. Earlier lines stay saved.
                  logger.warn('Waitlist handler unavailable', 'cartStore', {
                    classId: item.class_id,
                  });
                  return {
                    confirmed,
                    waitlisted,
                    handlerUnavailable: { className: item.class?.name ?? null, savedItemIds },
                  };
                }

                if (rpcError?.hint === WAIVER_REQUIRED_HINT && rpcError.message) {
                  // MYK9-3064: the dog has not accepted a waiver the show requires; the server's
                  // sentence names it. Earlier lines stay saved.
                  return {
                    confirmed,
                    waitlisted,
                    waiverRequired: { message: rpcError.message, savedItemIds },
                  };
                }

                if (rpcError?.hint === WAITLIST_SPOT_OPENED_HINT) {
                  // MYK9-3891: the class has room after all; nothing was filed for this line.
                  return {
                    confirmed,
                    waitlisted,
                    spotOpened: { itemId: item.id, savedItemIds },
                  };
                }

                const message = rpcError && waitlistRefusalSentence(rpcError);
                if (message) {
                  logger.warn('Waitlist refused', 'cartStore', { classId: item.class_id });
                  return {
                    confirmed,
                    waitlisted,
                    waitlistRefused: { message, savedItemIds },
                  };
                }

                if (rpcError) {
                  logger.error(
                    'Error adding to waitlist',
                    'cartStore',
                    { classId: item.class_id, dogId: item.dog_id },
                    rpcError
                  );
                  throw rpcError;
                }

                const result = data as WaitlistEntryResult;
                savedItemIds.push(item.id);
                waitlisted.push({
                  ...result,
                  className: item.class?.name,
                });
              } else {
                // Normal entry — caller handles Stripe session or direct insert
                confirmed.push(item.class_id);
              }
            }

            return { confirmed, waitlisted };
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Checkout failed';
            write({ error: message });
            logger.error('checkoutWithWaitlist failed', 'cartStore', {}, ensureError(error));
            // Requests saved before the failure are filed; the caller must hear of them.
            return savedItemIds.length > 0
              ? { confirmed, waitlisted, failedAfterSaved: { savedItemIds: [...savedItemIds] } }
              : null;
          } finally {
            // New places must show at once, not when the cached wait-list read goes stale.
            if (savedItemIds.length > 0) {
              void queryClient.invalidateQueries({ queryKey: MY_WAITLIST_KEY });
            }
          }
        },

        setError: (error: string | null) => set({ error }),

        dismissDroppedClosedClassItems: () => set({ droppedClosedClassItems: [] }),
        dismissPaymentLinkFacts: () => set({ paymentLinkFacts: null }),

        reset: () => {
          // Drop every write still in flight (MYK9-651) and forget in-flight
          // openers, so a user signing back in starts fresh rather than joining
          // an opener whose writes are now dropped.
          invalidateCartWrites();
          resetCartWriteTracking();
          resetEnsureCartInFlight();
          recoveryCartInFlight.clear();
          // `partialize` derives the persisted recovery ids from `cart`, so
          // clearing `cart` rewrites the persisted slice with none of them.
          set({
            cart: null,
            cartRecoveryInfo: null,
            isLoading: false,
            loadInitiated: false,
            error: null,
            lastSyncedAt: null,
            expirationWarning: false,
            pendingCartWrites: 0,
            droppedClosedClassItems: [],
            paymentLinkFacts: null,
          });
        },
      }),
      {
        name: 'myk9-cart-storage',
        partialize: state => ({
          lastSyncedAt: state.lastSyncedAt,
          droppedClosedClassItems: state.droppedClosedClassItems,
          cartRecoveryInfo: state.cart
            ? {
                id: state.cart.id,
                showId: state.cart.show_id,
                exhibitorId: state.cart.exhibitor_id,
              }
            : null,
        }),
      }
    ),
    { name: 'CartStore', enabled: import.meta.env.DEV }
  )
);

// MYK9-2340, Codex round 1 on #4972: the Pay latch counts the CURRENT cart's
// writes. When the store moves to another cart (a clear that retires a cart
// with a Stripe session opens a new one), re-read the count for the new cart,
// or a write still finishing on the old one would hold Pay disabled.
useCartStore.subscribe((state, previous) => {
  if (state.cart?.id === previous.cart?.id) return;
  const pending = state.cart ? cartWritesInFlight(state.cart.id) : 0;
  if (state.pendingCartWrites !== pending) useCartStore.setState({ pendingCartWrites: pending });
});

// The persisted cart must not outlive the account that built it (MYK9-651).
onAccountBoundary(() => useCartStore.getState().reset());

// Stable empty references to prevent infinite re-render loops in Zustand selectors
const EMPTY_ITEMS: CartItemWithDetails[] = [];

// Selector hooks for common patterns
export const useCartItems = () => useCartStore(state => state.cart?.items ?? EMPTY_ITEMS);
export const useCartItemCount = () => useCartStore(state => state.getItemCount());
export const useCartExpiration = () => {
  const expiresAt = useCartStore(state => state.cart?.expires_at ?? null);
  const timeRemaining = useCartStore(state => state.getTimeUntilExpiration());
  const isExpired = useCartStore(state => state.isExpired());
  const isWarning = useCartStore(state => state.expirationWarning);
  return { expiresAt, timeRemaining, isExpired, isWarning };
};
