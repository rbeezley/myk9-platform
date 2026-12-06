import { cartOwnerAddressRefusal, type OwnerAddressGateLine } from './cartOwnerAddressGate.ts';
import { CART_CHANGED_MESSAGE } from './cartSpotHold.ts';
import { CART_CHANGED_CODE, cartMatchesScreen } from './expectedCartItems.ts';

/**
 * stripe-checkout's step under the checkout lease (MYK9-1012): re-read the
 * cart, then gate THAT snapshot before anything creates or reuses a Checkout
 * Session. The snapshot read here is the one checkout prices and whose
 * `updated_at` guards the later hold and create, so a line added after this
 * read is caught by those version checks, and a line added before it is caught
 * here.
 *
 * MYK9-1010, Codex round 2: the owner-address gate used to judge only the read
 * BEFORE the lease, so an addressless AKC line added between the two reads
 * reached Stripe. The caller's `finally` ends the lease whatever this returns,
 * exactly as for every other under-lease refusal.
 *
 * MYK9-2340: when Pay sent the ids of the lines on screen, the leased snapshot
 * must hold exactly those lines, or checkout answers 409 CART_CHANGED and the
 * cart page reloads. Checked first: a cart that differs from the screen is not
 * the cart the exhibitor agreed to pay for, whatever else is true of it.
 */
export async function checkoutLeasedCart<Cart extends { items: unknown }>(deps: {
  reload: () => PromiseLike<{ data: Cart | null; error: unknown }>;
  /** The line ids on screen when Pay was pressed; null skips the check (an older app). */
  expectedItemIds: readonly string[] | null;
  proceed: (cart: Cart) => Promise<Response>;
  respond: (body: object, status: number) => Response;
}): Promise<Response> {
  const { data: cart, error } = await deps.reload();
  if (error || !cart) {
    console.error('Cart not found under lease:', error);
    return deps.respond({ error: 'Your entry was not found or has expired' }, 404);
  }
  const refusal = cartSnapshotRefusal(cart.items, deps.expectedItemIds);
  if (refusal) return deps.respond(refusal.body, refusal.status);
  return deps.proceed(cart);
}

/**
 * The refusals a cart snapshot gets before checkout prices it, in order: a cart
 * whose lines differ from the screen first (409 CART_CHANGED, the app reloads
 * it), then the owner-address gate (422). stripe-checkout runs this on its
 * early read too, so a stale tab whose server cart holds an addressless line
 * still gets the reload rather than an address error for a line it never
 * showed (MYK9-2340, Codex round 1 on #4969).
 */
export function cartSnapshotRefusal(
  items: unknown,
  expectedItemIds: readonly string[] | null
): { body: object; status: number } | null {
  if (expectedItemIds !== null) {
    const rowIds = (items as { id: string }[]).map(item => item.id);
    if (!cartMatchesScreen(expectedItemIds, rowIds)) {
      console.log('Cart lines differ from the lines on screen at Pay');
      return { body: { error: CART_CHANGED_MESSAGE, code: CART_CHANGED_CODE }, status: 409 };
    }
  }
  const addressRefusal = cartOwnerAddressRefusal(items as OwnerAddressGateLine[]);
  if (addressRefusal) return { body: addressRefusal, status: 422 };
  return null;
}
