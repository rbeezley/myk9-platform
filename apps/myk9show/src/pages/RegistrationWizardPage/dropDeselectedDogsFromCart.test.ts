/**
 * MYK9-2862: unticking a dog on Step 1 takes that dog's rows out of the held cart, so paying
 * from /cart cannot bill them. Only the dogs just unticked are touched.
 */
import { describe, expect, it, vi } from 'vitest';
import type { CartWithDetails, EnsureCartResult } from '@/store/cartStore.types';
import {
  dropDeselectedDogFailedMessage,
  dropDeselectedDogsFromCart,
  type DropDeselectedDogsDeps,
} from './dropDeselectedDogsFromCart';

const row = (id: string, dogId: string, dogName: string) => ({
  id,
  dog_id: dogId,
  class_id: `class-${id}`,
  dog: { id: dogId, name: dogName },
});

const cartFor = (showId: string, exhibitorId = 'exh-1'): CartWithDetails =>
  ({
    id: `cart-${showId}`,
    show_id: showId,
    exhibitor_id: exhibitorId,
    items: [row('a1', 'dog-a', 'Ace'), row('a2', 'dog-a', 'Ace'), row('b1', 'dog-b', 'Bree')],
  }) as unknown as CartWithDetails;

function deps(
  held: { cart: CartWithDetails | null; isLoading?: boolean },
  opened: EnsureCartResult = { kind: 'ready', cart: cartFor('show-1') }
) {
  const d = {
    currentCart: () => ({ cart: held.cart, isLoading: held.isLoading ?? false }),
    ensureCart: vi.fn(async () => opened),
    removeItem: vi.fn(async () => true),
  };
  return d satisfies DropDeselectedDogsDeps;
}

const input = (removed: string[]) => ({
  showId: 'show-1',
  exhibitorId: 'exh-1',
  removedDogIds: new Set(removed),
});

describe('dropDeselectedDogsFromCart (MYK9-2862)', () => {
  it("removes every row of the unticked dog from the held cart, and only that dog's", async () => {
    const d = deps({ cart: cartFor('show-1') });

    const result = await dropDeselectedDogsFromCart(input(['dog-a']), d);

    expect(d.removeItem.mock.calls).toEqual([['a1'], ['a2']]);
    expect(result).toEqual({ kind: 'done', removed: 2 });
    expect(d.ensureCart).not.toHaveBeenCalled();
  });

  it('does nothing when no dog was unticked', async () => {
    const d = deps({ cart: cartFor('show-1') });

    expect(await dropDeselectedDogsFromCart(input([]), d)).toEqual({ kind: 'done', removed: 0 });
    expect(d.ensureCart).not.toHaveBeenCalled();
    expect(d.removeItem).not.toHaveBeenCalled();
  });

  it('opens the held cart first when the store has not loaded it (a reload on Step 1)', async () => {
    const d = deps({ cart: null });

    await dropDeselectedDogsFromCart(input(['dog-a']), d);

    expect(d.ensureCart).toHaveBeenCalledWith('show-1', 'exh-1');
    expect(d.removeItem.mock.calls).toEqual([['a1'], ['a2']]);
  });

  it("never removes from another show's cart still in the store", async () => {
    const d = deps({ cart: cartFor('show-other') });

    await dropDeselectedDogsFromCart(input(['dog-a']), d);

    expect(d.ensureCart).toHaveBeenCalledWith('show-1', 'exh-1');
    expect(d.removeItem.mock.calls).toEqual([['a1'], ['a2']]);
  });

  it('waits for a load in flight by going through the opener', async () => {
    const d = deps({ cart: cartFor('show-1'), isLoading: true });

    await dropDeselectedDogsFromCart(input(['dog-b']), d);

    expect(d.ensureCart).toHaveBeenCalledTimes(1);
    expect(d.removeItem.mock.calls).toEqual([['b1']]);
  });

  it('reports a failure when the held cart cannot be opened', async () => {
    const d = deps({ cart: null }, { kind: 'failed', error: 'nope' });

    expect(await dropDeselectedDogsFromCart(input(['dog-a']), d)).toEqual({
      kind: 'failed',
      dogName: null,
    });
    expect(d.removeItem).not.toHaveBeenCalled();
  });

  it('refuses a cart the opener returned for a different exhibitor', async () => {
    const d = deps({ cart: null }, { kind: 'ready', cart: cartFor('show-1', 'exh-2') });

    expect((await dropDeselectedDogsFromCart(input(['dog-a']), d)).kind).toBe('failed');
    expect(d.removeItem).not.toHaveBeenCalled();
  });

  it('names the dog whose row would not delete, and stops there', async () => {
    const d = deps({ cart: cartFor('show-1') });
    d.removeItem.mockResolvedValueOnce(false);

    expect(await dropDeselectedDogsFromCart(input(['dog-a']), d)).toEqual({
      kind: 'failed',
      dogName: 'Ace',
    });
    expect(d.removeItem).toHaveBeenCalledTimes(1);
  });

  it('says whose classes are still on the entry', () => {
    expect(dropDeselectedDogFailedMessage('Ace')).toBe(
      "We couldn't take Ace's classes off your entry. Open your entry and remove them before you pay."
    );
    expect(dropDeselectedDogFailedMessage(null)).toContain('the dog you took off');
  });
});
