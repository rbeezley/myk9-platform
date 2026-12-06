// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { cartSnapshotRefusal, checkoutLeasedCart } from './leasedCheckoutCart';
import { OWNER_ADDRESS_REQUIRED_CODE, type OwnerAddressGateLine } from './cartOwnerAddressGate';
import { CART_CHANGED_MESSAGE } from './cartSpotHold';
import { CART_CHANGED_CODE } from './expectedCartItems';

/**
 * MYK9-1010, Codex round 2: the owner-address gate must judge the cart
 * snapshot read UNDER the checkout lease, the one that is priced and that
 * creates or reuses the Checkout Session, not only the first read. An
 * addressless AKC line added between the two reads would otherwise reach
 * Stripe (the later version checks accept the newer snapshot).
 */

type Cart = { id: string; items: (OwnerAddressGateLine & { id: string })[] };

const cleanLine: OwnerAddressGateLine & { id: string } = {
  id: 'line-uki',
  dog_id: 'dog-ukc',
  entry_id: null,
  dog: { call_name: 'Uki', owner: null },
  class: { trial: { registry_id: 'UKC' } },
};
const addresslessAkcLine: OwnerAddressGateLine & { id: string } = {
  id: 'line-rex',
  dog_id: 'dog-rex',
  entry_id: null,
  dog: {
    call_name: 'Rex',
    owner: { street_address: '', city: 'Springfield', state: 'IL', zip_code: null },
  },
  class: { trial: { registry_id: 'AKC' } },
};

const respond = (body: object, status: number) => new Response(JSON.stringify(body), { status });

describe('checkoutLeasedCart', () => {
  it('refuses when the LEASED snapshot gained an addressless AKC line, before proceeding', async () => {
    // The first read (before the lease) held only the clean line.
    const proceed = vi.fn(async () => respond({ url: 'https://checkout.stripe.com/x' }, 200));
    const response = await checkoutLeasedCart<Cart>({
      reload: async () => ({
        data: { id: 'cart-1', items: [cleanLine, addresslessAkcLine] },
        error: null,
      }),
      expectedItemIds: null,
      proceed,
      respond,
    });

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      code: OWNER_ADDRESS_REQUIRED_CODE,
      dogs: [{ dog_id: 'dog-rex', dog_name: 'Rex' }],
    });
    expect(proceed).not.toHaveBeenCalled();
  });

  it('proceeds with the leased snapshot itself when it passes', async () => {
    const leased: Cart = { id: 'cart-1', items: [cleanLine] };
    const proceed = vi.fn(async () => respond({ url: 'https://checkout.stripe.com/x' }, 200));
    const response = await checkoutLeasedCart<Cart>({
      reload: async () => ({ data: leased, error: null }),
      expectedItemIds: null,
      proceed,
      respond,
    });

    expect(response.status).toBe(200);
    expect(proceed).toHaveBeenCalledWith(leased);
  });

  it('answers 404 when the cart is gone under the lease', async () => {
    const proceed = vi.fn();
    const response = await checkoutLeasedCart<Cart>({
      reload: async () => ({ data: null, error: { message: 'no rows' } }),
      expectedItemIds: null,
      proceed,
      respond,
    });

    expect(response.status).toBe(404);
    expect(proceed).not.toHaveBeenCalled();
  });

  describe('the lines on screen at Pay (MYK9-2340)', () => {
    const leased: Cart = { id: 'cart-1', items: [cleanLine] };
    const run = (expectedItemIds: readonly string[] | null) => {
      const proceed = vi.fn(async () => respond({ url: 'https://checkout.stripe.com/x' }, 200));
      const result = checkoutLeasedCart<Cart>({
        reload: async () => ({ data: leased, error: null }),
        expectedItemIds,
        proceed,
        respond,
      });
      return { proceed, result };
    };

    it('proceeds when the screen showed exactly the leased lines', async () => {
      const { proceed, result } = run(['line-uki']);
      expect((await result).status).toBe(200);
      expect(proceed).toHaveBeenCalledWith(leased);
    });

    it.each([
      ['a line missing from the screen (added in another tab)', []],
      ['an extra line on the screen (removed in another tab)', ['line-uki', 'line-gone']],
      ['a swapped line', ['line-other']],
    ])('answers 409 cart changed and opens no page for %s', async (_case, expectedItemIds) => {
      const { proceed, result } = run(expectedItemIds);
      const response = await result;
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: CART_CHANGED_MESSAGE,
        code: CART_CHANGED_CODE,
      });
      expect(proceed).not.toHaveBeenCalled();
    });

    it('skips the check when Pay sent no ids (an older app)', async () => {
      const { proceed, result } = run(null);
      expect((await result).status).toBe(200);
      expect(proceed).toHaveBeenCalledWith(leased);
    });
  });
});

/**
 * MYK9-2340, Codex round 1 on #4969: stripe-checkout's early read runs the same
 * refusals before the lease. A stale tab whose server cart gained an
 * addressless line it never showed must get the reload (409), not a 422 for a
 * line the exhibitor cannot see.
 */
describe('cartSnapshotRefusal (the early read)', () => {
  it('answers cart_changed before the address gate when the screen is stale', () => {
    expect(cartSnapshotRefusal([cleanLine, addresslessAkcLine], ['line-uki'])).toEqual({
      body: { error: CART_CHANGED_MESSAGE, code: CART_CHANGED_CODE },
      status: 409,
    });
  });

  it('still answers the address gate when the screen showed every line', () => {
    expect(
      cartSnapshotRefusal([cleanLine, addresslessAkcLine], ['line-uki', 'line-rex'])
    ).toMatchObject({ status: 422, body: { code: OWNER_ADDRESS_REQUIRED_CODE } });
  });

  it('passes a clean cart that matches the screen, and skips the comparison with no ids', () => {
    expect(cartSnapshotRefusal([cleanLine], ['line-uki'])).toBeNull();
    expect(cartSnapshotRefusal([cleanLine], null)).toBeNull();
  });
});
