/**
 * checkoutWithWaitlist files each waitlist line through add_to_waitlist (MYK9-2753).
 *
 * A typed handler name has no person id, so without p_handler_name the wait-list row
 * held no name and the entry an offer creates printed no handler. The owner-handles
 * line (a handler id, no typed name) sends exactly what it always did.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockRpc = vi.hoisted(() => vi.fn());
const mockFrom = vi.hoisted(() => vi.fn());

vi.mock('@/lib/supabase', () => ({ supabase: { from: mockFrom, rpc: mockRpc } }));
vi.mock('@/services/LoggingService', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { ENTRIES_CLOSED_MESSAGE } from '@/features/registration/entrySubmitErrorCopy';
import { waitlistRefusedMessage } from '@/pages/cartErrorCopy';
import { useCartStore } from './cartStore';

const line = (
  id: string,
  classId: string,
  handlerId: string | null,
  handlerName: string | null
) => ({
  id,
  cart_id: 'cart-1',
  dog_id: 'dog-1',
  class_id: classId,
  entry_fee_cents: 3000,
  handler_id: handlerId,
  handler_name: handlerName,
  jump_height: null,
  special_requests: null,
  created_at: '2026-12-03T00:00:00.000Z',
  junior_fee_declared: false,
});

const seedCart = (items: ReturnType<typeof line>[]) =>
  useCartStore.setState({
    cart: {
      id: 'cart-1',
      show_id: 'show-1',
      exhibitor_id: 'exhibitor-1',
      status: 'active',
      expires_at: '2099-01-01T00:00:00.000Z',
      created_at: '2026-12-03T00:00:00.000Z',
      updated_at: '2026-12-03T00:00:00.000Z',
      subtotal_cents: 3000 * items.length,
      platform_fee_cents: 0,
      total_cents: 3000 * items.length,
      stripe_checkout_session_id: null,
      items,
    },
    error: null,
  });

describe('cartStore.checkoutWithWaitlist sends the typed handler name (MYK9-2753)', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockRpc.mockResolvedValue({
      data: { id: 'wl-1', class_id: 'class-1', dog_id: 'dog-1', position: 1 },
      error: null,
    });
    useCartStore.setState({ cart: null, error: null });
  });

  afterEach(() => {
    useCartStore.setState({ cart: null, error: null });
  });

  it('a typed name goes to add_to_waitlist as p_handler_name, trimmed, with no handler id', async () => {
    seedCart([line('item-a', 'class-1', null, '  Johnny Smith ')]);

    await useCartStore.getState().checkoutWithWaitlist('exhibitor-1', new Set(['item-a']));

    expect(mockRpc).toHaveBeenCalledWith('add_to_waitlist', {
      p_class_id: 'class-1',
      p_exhibitor_id: 'exhibitor-1',
      p_dog_id: 'dog-1',
      p_handler_name: 'Johnny Smith',
    });
  });

  it('the owner handling sends the handler id and the saved owner name', async () => {
    seedCart([line('item-a', 'class-1', 'person-owner', 'Pat Owner')]);

    await useCartStore.getState().checkoutWithWaitlist('exhibitor-1', new Set(['item-a']));

    expect(mockRpc).toHaveBeenCalledWith('add_to_waitlist', {
      p_class_id: 'class-1',
      p_exhibitor_id: 'exhibitor-1',
      p_dog_id: 'dog-1',
      p_handler_id: 'person-owner',
      p_handler_name: 'Pat Owner',
    });
  });

  it('a line with no name, or only spaces, sends no p_handler_name', async () => {
    seedCart([
      line('item-a', 'class-1', 'person-owner', null),
      line('item-b', 'class-2', 'person-owner', '   '),
    ]);

    await useCartStore
      .getState()
      .checkoutWithWaitlist('exhibitor-1', new Set(['item-a', 'item-b']));

    expect(mockRpc).toHaveBeenNthCalledWith(1, 'add_to_waitlist', {
      p_class_id: 'class-1',
      p_exhibitor_id: 'exhibitor-1',
      p_dog_id: 'dog-1',
      p_handler_id: 'person-owner',
    });
    expect(mockRpc).toHaveBeenNthCalledWith(2, 'add_to_waitlist', {
      p_class_id: 'class-2',
      p_exhibitor_id: 'exhibitor-1',
      p_dog_id: 'dog-1',
      p_handler_id: 'person-owner',
    });
  });

  it('a line that is not on the wait list never calls add_to_waitlist', async () => {
    seedCart([line('item-a', 'class-1', null, 'Johnny Smith')]);

    const result = await useCartStore.getState().checkoutWithWaitlist('exhibitor-1', new Set());

    expect(mockRpc).not.toHaveBeenCalled();
    expect(result).toEqual({ confirmed: ['class-1'], waitlisted: [] });
  });
});

describe('cartStore.checkoutWithWaitlist names a refused handler (MYK9-2903)', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    useCartStore.setState({ cart: null, error: null });
  });

  afterEach(() => {
    useCartStore.setState({ cart: null, error: null });
  });

  it('stops at the handler_unavailable line and returns what it saved before it', async () => {
    const saved = { id: 'wl-1', class_id: 'class-1', dog_id: 'dog-1', position: 1 };
    mockRpc.mockResolvedValueOnce({ data: saved, error: null }).mockResolvedValueOnce({
      data: null,
      error: {
        code: '22023',
        message: 'That handler is no longer available. Remove the handler and add it again.',
        hint: 'handler_unavailable',
        details: null,
      },
    });
    const items = [
      { ...line('item-a', 'class-1', 'person-owner', null), class: { name: 'Novice A' } },
      { ...line('item-b', 'class-2', 'person-merged', null), class: { name: 'Novice Container' } },
      { ...line('item-c', 'class-3', 'person-owner', null), class: { name: 'Advanced' } },
    ];
    seedCart(items as unknown as ReturnType<typeof line>[]);

    const result = await useCartStore
      .getState()
      .checkoutWithWaitlist('exhibitor-1', new Set(['item-a', 'item-b', 'item-c']));

    expect(result).toEqual({
      confirmed: [],
      waitlisted: [{ ...saved, className: 'Novice A' }],
      handlerUnavailable: { className: 'Novice Container', savedItemIds: ['item-a'] },
    });
    expect(mockRpc).toHaveBeenCalledTimes(2);
  });

  it('stops at a waiver_required line with the server sentence (MYK9-3064)', async () => {
    const saved = { id: 'wl-1', class_id: 'class-1', dog_id: 'dog-1', position: 1 };
    const sentence =
      "Accept the club's waivers for this show before joining the wait list: Liability Release";
    mockRpc.mockResolvedValueOnce({ data: saved, error: null }).mockResolvedValueOnce({
      data: null,
      error: { code: '23514', message: sentence, hint: 'waiver_required', details: null },
    });
    const items = [
      { ...line('item-a', 'class-1', 'person-owner', null), class: { name: 'Novice A' } },
      { ...line('item-b', 'class-2', 'person-owner', null), class: { name: 'Novice Container' } },
    ];
    seedCart(items as unknown as ReturnType<typeof line>[]);

    const result = await useCartStore
      .getState()
      .checkoutWithWaitlist('exhibitor-1', new Set(['item-a', 'item-b']));

    expect(result).toEqual({
      confirmed: [],
      waitlisted: [{ ...saved, className: 'Novice A' }],
      waiverRequired: { message: sentence, savedItemIds: ['item-a'] },
    });
  });

  it('returns the server sentence when the show waitlist fills part-way (MYK9-3059)', async () => {
    const saved = { id: 'wl-1', class_id: 'class-1', dog_id: 'dog-1', position: 1 };
    mockRpc.mockResolvedValueOnce({ data: saved, error: null }).mockResolvedValueOnce({
      data: null,
      error: {
        code: '42501',
        message: 'The waitlist for this show is full: Novice Container',
        hint: null,
        details: null,
      },
    });
    seedCart([
      { ...line('item-a', 'class-1', 'person-owner', null), class: { name: 'Novice A' } },
      { ...line('item-b', 'class-2', 'person-owner', null), class: { name: 'Novice Container' } },
    ] as unknown as ReturnType<typeof line>[]);

    const result = await useCartStore
      .getState()
      .checkoutWithWaitlist('exhibitor-1', new Set(['item-a', 'item-b']));

    expect(result).toEqual({
      confirmed: [],
      waitlisted: [{ ...saved, className: 'Novice A' }],
      waitlistRefused: {
        message: 'The waitlist for this show is full: Novice Container',
        savedItemIds: ['item-a'],
      },
    });
  });

  it.each([
    'This class cannot be entered online again after the dog was moved out of it. Ask the show secretary about moving it back',
    'This class cannot be waitlisted, because the dog was moved out of it. Use Move back on the new entry instead',
    // MYK9-3795: a dog already entered in the class.
    'This class cannot be waitlisted, because the dog is already entered in it',
  ])('shows "%s" with the class and trial, keeping earlier requests (MYK9-3749)', async refusal => {
    const saved = { id: 'wl-1', class_id: 'class-1', dog_id: 'dog-1', position: 1 };
    mockRpc.mockResolvedValueOnce({ data: saved, error: null }).mockResolvedValueOnce({
      data: null,
      error: {
        code: '42501',
        message: `${refusal}: Novice Container (Trial 2)`,
        hint: null,
        details: null,
      },
    });
    seedCart([
      { ...line('item-a', 'class-1', 'person-owner', null), class: { name: 'Novice A' } },
      { ...line('item-b', 'class-2', 'person-owner', null), class: { name: 'Novice Container' } },
    ] as unknown as ReturnType<typeof line>[]);

    const result = await useCartStore
      .getState()
      .checkoutWithWaitlist('exhibitor-1', new Set(['item-a', 'item-b']));

    expect(result?.waitlistRefused?.savedItemIds).toEqual(['item-a']);
    expect(waitlistRefusedMessage(result!.waitlistRefused!.message, ['Novice A'])).toBe(
      `Your waitlist request for Novice A is saved. Novice Container (Trial 2) was not added to the waitlist. ${refusal}. Nothing was charged.`
    );
  });

  it('also returns the staff wording when the waitlist is full (MYK9-3059)', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: {
        code: '42501',
        message:
          'The waitlist is full. Raise the waitlist size in Waitlist settings to add this dog: X',
        hint: null,
        details: null,
      },
    });
    seedCart([line('item-a', 'class-1', 'person-owner', null)]);
    const result = await useCartStore
      .getState()
      .checkoutWithWaitlist('exhibitor-1', new Set(['item-a']));
    expect(result?.waitlistRefused?.savedItemIds).toEqual([]);
  });

  // MYK9-3415: entries can close while the exhibitor is on Payment.
  it('says entries are closed, not to try again, when a wait-list join is refused late', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: {
        code: '42501',
        message: 'entry period has closed for show 3f0c1d9e-0000-0000-0000-000000000001',
        hint: null,
        details: null,
      },
    });
    seedCart([line('item-a', 'class-1', 'person-owner', null)]);

    const result = await useCartStore
      .getState()
      .checkoutWithWaitlist('exhibitor-1', new Set(['item-a']));

    expect(result?.waitlistRefused).toEqual({
      message: ENTRIES_CLOSED_MESSAGE,
      savedItemIds: [],
    });
    expect(waitlistRefusedMessage(ENTRIES_CLOSED_MESSAGE)).toBe(
      'Entries are closed for this show. Contact the show secretary for late-entry help. Nothing was charged.'
    );
  });

  it('any other add_to_waitlist failure still returns null', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'boom', hint: null, details: null },
    });
    seedCart([line('item-a', 'class-1', 'person-owner', null)]);

    const result = await useCartStore
      .getState()
      .checkoutWithWaitlist('exhibitor-1', new Set(['item-a']));

    expect(result).toBeNull();
  });

  // MYK9-3891, Codex round 2 on #6284: a request saved before an unworded failure stands and is
  // returned, so the caller retires it and never puts its line back in the cart.
  it('an unworded failure after a saved request returns the saved one', async () => {
    const saved = { id: 'wl-1', class_id: 'class-1', dog_id: 'dog-1', position: 1 };
    mockRpc.mockResolvedValueOnce({ data: saved, error: null }).mockResolvedValueOnce({
      data: null,
      error: { code: 'P0001', message: 'boom', hint: null, details: null },
    });
    const items = [
      { ...line('item-a', 'class-1', 'person-owner', null), class: { name: 'Novice A' } },
      { ...line('item-b', 'class-2', 'person-owner', null), class: { name: 'Novice B' } },
    ];
    seedCart(items as unknown as ReturnType<typeof line>[]);

    const result = await useCartStore
      .getState()
      .checkoutWithWaitlist('exhibitor-1', new Set(['item-a', 'item-b']));

    expect(result).toEqual({
      confirmed: [],
      waitlisted: [{ ...saved, className: 'Novice A' }],
      failedAfterSaved: { savedItemIds: ['item-a'] },
    });
  });
});
