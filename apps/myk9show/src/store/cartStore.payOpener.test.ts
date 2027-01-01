import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CartWithDetails, EnsureCartResult } from './cartStore.types';
import {
  ensureCartOnce,
  PAY_REUSE_MIN_HOLD_MS,
  resetEnsureCartInFlight,
  reuseOpenCartOrEnsure,
  type ReuseOpenCartDeps,
} from './cartStore.ensureCart';

const NOW = Date.parse('2027-01-22T15:00:00Z');
const SHOW = 'show-1';
const EXHIBITOR = 'exhibitor-1';

const cart = (overrides: Partial<CartWithDetails> = {}) =>
  ({
    id: 'cart-1',
    show_id: SHOW,
    exhibitor_id: EXHIBITOR,
    status: 'active',
    expires_at: new Date(NOW + 30 * 60_000).toISOString(),
    items: [],
    ...overrides,
  }) as unknown as CartWithDetails;

const held = (msLeft: number, status = 'active', session: string | null = null) => ({
  data: {
    status,
    expires_at: new Date(NOW + msLeft).toISOString(),
    stripe_checkout_session_id: session,
  },
  error: null,
});

function deps(overrides: Partial<ReuseOpenCartDeps> = {}) {
  const opened: EnsureCartResult = { kind: 'ready', cart: cart({ id: 'cart-opened' }) };
  return {
    currentCart: vi.fn(() => cart()),
    readCartHold: vi.fn(async () => held(30 * 60_000)),
    ensureCart: vi.fn(async () => opened),
    now: () => NOW,
    ...overrides,
  };
}

afterEach(() => {
  resetEnsureCartInFlight();
});

describe('reuseOpenCartOrEnsure (MYK9-3892)', () => {
  it('reuses the open cart after one read when its hold has time left', async () => {
    const d = deps();
    const result = await reuseOpenCartOrEnsure(SHOW, EXHIBITOR, d);

    expect(d.readCartHold).toHaveBeenCalledWith('cart-1');
    expect(d.ensureCart).not.toHaveBeenCalled();
    expect(result).toEqual({ kind: 'ready', cart: cart() });
  });

  it.each([
    ['the hold is about to end', async () => held(PAY_REUSE_MIN_HOLD_MS)],
    ['the hold has lapsed', async () => held(-60_000)],
    ['the cart is no longer active', async () => held(30 * 60_000, 'checked_out')],
    ['another tab opened a Stripe page', async () => held(30 * 60_000, 'active', 'cs_other')],
    ['the cart row is gone', async () => ({ data: null, error: null })],
    ['the read failed', async () => ({ data: null, error: { message: 'boom' } })],
    [
      'the read threw',
      async (): Promise<ReturnType<typeof held>> => {
        throw new Error('offline');
      },
    ],
  ])('opens the cart in full when %s', async (_, readCartHold) => {
    const d = deps({ readCartHold: vi.fn(readCartHold) });
    const result = await reuseOpenCartOrEnsure(SHOW, EXHIBITOR, d);

    expect(d.ensureCart).toHaveBeenCalledWith(SHOW, EXHIBITOR);
    expect(result).toEqual({ kind: 'ready', cart: cart({ id: 'cart-opened' }) });
  });

  it.each([
    ['there is no open cart', null],
    ['the open cart is for another show', cart({ show_id: 'show-2' })],
    ['the open cart is another exhibitor', cart({ exhibitor_id: 'exhibitor-2' })],
  ])('opens the cart in full without a read when %s', async (_, current) => {
    const d = deps({ currentCart: vi.fn(() => current) });
    await reuseOpenCartOrEnsure(SHOW, EXHIBITOR, d);

    expect(d.readCartHold).not.toHaveBeenCalled();
    expect(d.ensureCart).toHaveBeenCalledWith(SHOW, EXHIBITOR);
  });

  it('joins an opener already running instead of reading', async () => {
    const running = ensureCartOnce(SHOW, EXHIBITOR, {
      loadActiveCart: () => new Promise(() => {}),
      createCart: async () => null,
      lastError: () => null,
      onFailure: () => {},
    });
    void running;
    const d = deps();
    await reuseOpenCartOrEnsure(SHOW, EXHIBITOR, d);

    expect(d.readCartHold).not.toHaveBeenCalled();
    expect(d.ensureCart).toHaveBeenCalledWith(SHOW, EXHIBITOR);
  });

  it('opens in full when the store switched carts during the read', async () => {
    const currentCart = vi
      .fn<() => CartWithDetails | null>()
      .mockReturnValueOnce(cart())
      .mockReturnValue(cart({ id: 'cart-2' }));
    const d = deps({ currentCart });
    await reuseOpenCartOrEnsure(SHOW, EXHIBITOR, d);

    expect(d.ensureCart).toHaveBeenCalledWith(SHOW, EXHIBITOR);
  });

  it('reuses a cart whose Stripe page is the one the store knows of', async () => {
    const d = deps({
      currentCart: vi.fn(() => cart({ stripe_checkout_session_id: 'cs_1' })),
      readCartHold: vi.fn(async () => held(30 * 60_000, 'active', 'cs_1')),
    });
    const result = await reuseOpenCartOrEnsure(SHOW, EXHIBITOR, d);

    expect(d.ensureCart).not.toHaveBeenCalled();
    expect(result.kind).toBe('ready');
  });

  it('opens in full when the store knows of a page the row no longer links', async () => {
    const d = deps({ currentCart: vi.fn(() => cart({ stripe_checkout_session_id: 'cs_1' })) });
    await reuseOpenCartOrEnsure(SHOW, EXHIBITOR, d);

    expect(d.ensureCart).toHaveBeenCalledWith(SHOW, EXHIBITOR);
  });

  it('stops waiting on a stalled read and opens in full', async () => {
    vi.useFakeTimers();
    try {
      const d = deps({
        readCartHold: vi.fn(() => new Promise<ReturnType<typeof held>>(() => {})),
        readTimeoutMs: 5_000,
      });
      const pending = reuseOpenCartOrEnsure(SHOW, EXHIBITOR, d);
      await vi.advanceTimersByTimeAsync(4_999);
      expect(d.ensureCart).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);

      await expect(pending).resolves.toEqual({ kind: 'ready', cart: cart({ id: 'cart-opened' }) });
      expect(d.ensureCart).toHaveBeenCalledWith(SHOW, EXHIBITOR);
    } finally {
      vi.useRealTimers();
    }
  });
});
