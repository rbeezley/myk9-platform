import type { CartWithDetails, EnsureCartResult } from '@/store/cartStore.types';

/**
 * MYK9-2862: a dog taken off Step 1 must leave the held cart too, not just wizard state
 * (MYK9-2860). Its class picks were written to the server cart as they were chosen, and
 * `/cart` (the badge, "Continue shopping") bills whatever rows the cart holds. The wizard's
 * own Payment path rebuilds the cart from the selections, so only `/cart` was exposed.
 *
 * Only the dogs that were JUST unticked are removed, never "every row whose dog is not
 * ticked": a fresh visit starts with nothing ticked while the cart may still hold an
 * earlier sitting's lines, and those stay the exhibitor's until a new entry is built over them.
 */
export interface DropDeselectedDogsDeps {
  /** The store's cart right now, and whether a load is still in flight. */
  currentCart: () => { cart: CartWithDetails | null; isLoading: boolean };
  /** The wizard's own opener: recovers this show's held cart (Step 2 runs it on Next). */
  ensureCart: (showId: string, exhibitorId: string) => Promise<EnsureCartResult>;
  /**
   * Deletes every line of these dogs from the store's cart as one write, after any write
   * already in flight (an add still inserting) has returned (`cartStore.removeDogLines`).
   */
  removeDogLines: (dogIds: string[]) => Promise<boolean>;
}

export type DropDeselectedDogsResult =
  | { kind: 'done' }
  /** The cart could not be opened, or the delete failed. `dogName` names one dog left. */
  | { kind: 'failed'; dogName: string | null };

const isThisCart = (cart: CartWithDetails | null, showId: string, exhibitorId: string) =>
  !!cart && cart.show_id === showId && cart.exhibitor_id === exhibitorId;

export async function dropDeselectedDogsFromCart(
  input: { showId: string; exhibitorId: string; removedDogIds: ReadonlySet<string> },
  deps: DropDeselectedDogsDeps
): Promise<DropDeselectedDogsResult> {
  const { showId, exhibitorId, removedDogIds } = input;
  if (removedDogIds.size === 0) return { kind: 'done' };

  // A reload on Step 1 has an empty store (it is in memory only), so the held cart has to
  // be opened before it can be written. When the store already holds it, use it as is.
  const held = deps.currentCart();
  if (held.isLoading || !isThisCart(held.cart, showId, exhibitorId)) {
    const opened = await deps.ensureCart(showId, exhibitorId);
    if (opened.kind !== 'ready') return { kind: 'failed', dogName: null };
  }
  // `removeDogLines` writes the STORE's cart, so that is the one that must be this show's.
  const { cart } = deps.currentCart();
  if (!cart || !isThisCart(cart, showId, exhibitorId)) return { kind: 'failed', dogName: null };

  // The server delete is by dog, not by the rows seen here: a line this list does not
  // show yet (an add still in flight) goes too.
  if (await deps.removeDogLines([...removedDogIds])) return { kind: 'done' };
  const named = cart.items.find(item => removedDogIds.has(item.dog_id));
  return { kind: 'failed', dogName: named?.dog?.name ?? null };
}

export function dropDeselectedDogFailedMessage(dogName: string | null): string {
  const whose = dogName ? `${dogName}'s classes` : 'the classes of the dog you took off';
  return `We couldn't take ${whose} off your entry. Open your entry and remove them before you pay.`;
}
