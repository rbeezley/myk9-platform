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
  removeItem: (itemId: string) => Promise<boolean>;
}

export type DropDeselectedDogsResult =
  | { kind: 'done'; removed: number }
  /** The cart could not be opened, or a row would not delete. `dogName` names one dog left. */
  | { kind: 'failed'; dogName: string | null };

const isThisCart = (cart: CartWithDetails | null, showId: string, exhibitorId: string) =>
  !!cart && cart.show_id === showId && cart.exhibitor_id === exhibitorId;

export async function dropDeselectedDogsFromCart(
  input: { showId: string; exhibitorId: string; removedDogIds: ReadonlySet<string> },
  deps: DropDeselectedDogsDeps
): Promise<DropDeselectedDogsResult> {
  const { showId, exhibitorId, removedDogIds } = input;
  if (removedDogIds.size === 0) return { kind: 'done', removed: 0 };

  // A reload on Step 1 has an empty store (it is in memory only), so the held cart has to
  // be opened before its rows can be seen. When the store already holds it, use it as is.
  const held = deps.currentCart();
  let cart = !held.isLoading && isThisCart(held.cart, showId, exhibitorId) ? held.cart : null;
  if (!cart) {
    const opened = await deps.ensureCart(showId, exhibitorId);
    if (opened.kind !== 'ready') return { kind: 'failed', dogName: null };
    cart = opened.cart;
  }
  if (!cart || !isThisCart(cart, showId, exhibitorId)) return { kind: 'failed', dogName: null };

  const rows = cart.items.filter(item => item.dog_id && removedDogIds.has(item.dog_id));
  let removed = 0;
  // One at a time: `removeItem` computes the new line list from the cart it reads on entry,
  // so overlapping removes would each put back the line the other just took out.
  for (const row of rows) {
    if (!(await deps.removeItem(row.id))) {
      return { kind: 'failed', dogName: row.dog?.name ?? null };
    }
    removed += 1;
  }
  return { kind: 'done', removed };
}

export function dropDeselectedDogFailedMessage(dogName: string | null): string {
  const whose = dogName ? `${dogName}'s classes` : 'the classes of the dog you took off';
  return `We couldn't take ${whose} off your entry. Open your entry and remove them before you pay.`;
}
