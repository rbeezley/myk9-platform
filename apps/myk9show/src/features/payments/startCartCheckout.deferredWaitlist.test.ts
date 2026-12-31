import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CartItemWithDetails, CheckoutResult, WaitlistEntryResult } from '@/store/cartStore';

const createEntryCheckoutSessionMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/stripe', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/stripe')>()),
  createEntryCheckoutSession: createEntryCheckoutSessionMock,
}));

import { startCartCheckout } from './startCartCheckout';

/** MYK9-3891: two of one exhibitor's dogs, one class, one spot left. */
function line(id: string, dogName: string): CartItemWithDetails {
  return {
    id,
    cart_id: 'cart-1',
    class_id: 'exterior-excellent',
    dog_id: `dog-${id}`,
    handler_id: null,
    handler_name: null,
    entry_fee_cents: 3000,
    jump_height: null,
    special_requests: null,
    junior_fee_declared: false,
    created_at: '2026-12-31T00:00:00.000Z',
    dog: { id: `dog-${id}`, name: dogName, call_name: dogName },
    class: { id: 'exterior-excellent', name: 'Exterior Excellent', level: null, trial_id: 't1' },
  };
}

const bandit = line('bandit', 'Bandit');
const pepper = line('pepper', 'Pepper');

function run(filed: (ids: Set<string>) => CheckoutResult | null, takesWaitlist = true) {
  const checkoutWithWaitlist = vi.fn(async (_exhibitor: string, ids: Set<string>) => filed(ids));
  const removeItem = vi.fn(async () => true);
  const addItem = vi.fn(async () => true);
  const onWaitlistSaved = vi.fn();
  const outcome = startCartCheckout({
    cart: { id: 'cart-1', show_id: 'show-1', show: undefined },
    items: [bandit, pepper],
    exhibitorProfileId: 'exhibitor-1',
    readCapacity: async () => ({
      judgeDays: [],
      classSpots: [{ classId: 'exterior-excellent', availableSpots: 1 }],
      showSpots: null,
      trialSpots: [],
      waitlistClassIds: takesWaitlist ? ['exterior-excellent'] : [],
    }),
    checkoutWithWaitlist,
    removeItem,
    addItem,
    onWaitlistSaved,
  });
  return { outcome, checkoutWithWaitlist, removeItem, addItem, onWaitlistSaved };
}

describe('two dogs, one spot, card (MYK9-3891)', () => {
  beforeEach(() => {
    createEntryCheckoutSessionMock.mockReset();
    createEntryCheckoutSessionMock.mockImplementation(
      async (_cart: string, options: { beforeRedirect?: () => Promise<boolean> }) =>
        options.beforeRedirect ? options.beforeRedirect() : true
    );
  });

  it('pays for the first dog and files the second as a wait-list request after the hold', async () => {
    const saved = {
      id: 'w1',
      position: 1,
      className: 'Exterior Excellent',
      dog_id: 'dog-pepper',
      class_id: 'exterior-excellent',
    } as WaitlistEntryResult;
    const { outcome, checkoutWithWaitlist, removeItem, onWaitlistSaved } = run(ids =>
      ids.has('pepper')
        ? { confirmed: [], waitlisted: [saved] }
        : { confirmed: ['exterior-excellent'], waitlisted: [] }
    );

    await expect(outcome).resolves.toEqual({ kind: 'redirecting' });
    expect(removeItem).toHaveBeenCalledWith('pepper');
    expect(createEntryCheckoutSessionMock).toHaveBeenCalledWith(
      'cart-1',
      expect.objectContaining({ expectedItemIds: ['bandit'] })
    );
    // First call: Bandit only, nothing to wait-list. Second, after the page holds Bandit's spot.
    expect(checkoutWithWaitlist.mock.calls[0]).toEqual(['exhibitor-1', new Set(), [bandit]]);
    expect(checkoutWithWaitlist.mock.calls[1]).toEqual([
      'exhibitor-1',
      new Set(['pepper']),
      [pepper],
    ]);
    expect(createEntryCheckoutSessionMock.mock.invocationCallOrder[0]).toBeLessThan(
      checkoutWithWaitlist.mock.invocationCallOrder[1]
    );
    expect(onWaitlistSaved).toHaveBeenCalledWith([saved]);
  });

  // Codex round 1 on #6284: an adapter that drops the lines answers "nothing refused, nothing
  // saved". Pepper is never paid around: no redirect, and Pepper goes back in the cart.
  it('does not go to Stripe when the request comes back unsaved, and puts the line back', async () => {
    const { outcome, addItem } = run(ids =>
      ids.has('pepper')
        ? { confirmed: [], waitlisted: [] }
        : { confirmed: ['exterior-excellent'], waitlisted: [] }
    );

    await expect(outcome).resolves.toMatchObject({
      kind: 'failed',
      message: expect.stringContaining("Pepper's waitlist request for Exterior Excellent"),
    });
    expect(addItem).toHaveBeenCalledWith(
      expect.objectContaining({ dogId: 'dog-pepper', classId: 'exterior-excellent' })
    );
  });

  it('puts the line back when the payment page cannot be opened', async () => {
    createEntryCheckoutSessionMock.mockRejectedValue(new Error('network'));
    const { outcome, addItem, checkoutWithWaitlist } = run(() => ({
      confirmed: ['exterior-excellent'],
      waitlisted: [],
    }));

    await expect(outcome).resolves.toMatchObject({ kind: 'failed' });
    expect(checkoutWithWaitlist).toHaveBeenCalledTimes(1);
    expect(addItem).toHaveBeenCalledWith(expect.objectContaining({ dogId: 'dog-pepper' }));
  });

  // Codex round 1 on #6284: a class full at the read can open before its request is filed.
  it('stops when a class opens while its wait-list request is filed before Pay', async () => {
    createEntryCheckoutSessionMock.mockClear();
    const checkoutWithWaitlist = vi.fn(async () => ({
      confirmed: [],
      waitlisted: [],
      spotOpened: { itemId: 'pepper', savedItemIds: [] },
    }));
    const outcome = await startCartCheckout({
      cart: { id: 'cart-1', show_id: 'show-1', show: undefined },
      items: [pepper],
      exhibitorProfileId: 'exhibitor-1',
      readCapacity: async () => ({
        judgeDays: [],
        classSpots: [{ classId: 'exterior-excellent', availableSpots: 0 }],
        showSpots: null,
        trialSpots: [],
        waitlistClassIds: ['exterior-excellent'],
      }),
      checkoutWithWaitlist,
      removeItem: vi.fn(async () => true),
    });

    expect(outcome).toMatchObject({
      kind: 'failed',
      message: expect.stringContaining('Good news: a spot opened in Exterior Excellent'),
    });
    expect(createEntryCheckoutSessionMock).not.toHaveBeenCalled();
  });

  it('does not go to Stripe when the server will not take the request, and says why', async () => {
    const { outcome } = run(ids =>
      ids.has('pepper')
        ? {
            confirmed: [],
            waitlisted: [],
            waitlistRefused: { message: 'The waitlist is full.', savedItemIds: [] },
          }
        : { confirmed: ['exterior-excellent'], waitlisted: [] }
    );

    await expect(outcome).resolves.toEqual({
      kind: 'failed',
      message: 'The waitlist is full. Payment did not start and nothing was charged.',
      status: null,
    });
  });

  it('names the dog when filing the request fails outright', async () => {
    const { outcome } = run(ids =>
      ids.has('pepper') ? null : { confirmed: ['exterior-excellent'], waitlisted: [] }
    );

    await expect(outcome).resolves.toMatchObject({
      kind: 'failed',
      message: expect.stringContaining("Pepper's waitlist request for Exterior Excellent"),
    });
  });

  it('still refuses before any payment when the class takes no wait list', async () => {
    const { outcome, checkoutWithWaitlist } = run(() => null, false);

    await expect(outcome).resolves.toMatchObject({
      kind: 'failed',
      message: expect.stringContaining('Exterior Excellent:'),
    });
    expect(checkoutWithWaitlist).not.toHaveBeenCalled();
    expect(createEntryCheckoutSessionMock).not.toHaveBeenCalled();
  });
});
