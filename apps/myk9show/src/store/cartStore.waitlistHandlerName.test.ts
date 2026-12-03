/**
 * MYK9-2672: a waitlisted cart line files through add_to_waitlist WITH the handler name, so a typed
 * name (no person id) survives until the dog is offered a spot.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRpc = vi.hoisted(() => vi.fn());

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: mockRpc, from: vi.fn() } }));
vi.mock('@/services/LoggingService', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { useCartStore } from './cartStore';
import type { CartItemWithDetails } from './cartStore';

const item = (over: Partial<CartItemWithDetails>): CartItemWithDetails =>
  ({
    id: 'item-1',
    cart_id: 'cart-1',
    dog_id: 'dog-1',
    class_id: 'class-1',
    handler_id: null,
    handler_name: null,
    entry_fee_cents: 3000,
    jump_height: null,
    special_requests: null,
    junior_fee_declared: false,
    created_at: '2026-12-03T00:00:00.000Z',
    class: { id: 'class-1', name: 'Container Novice B', level: 'Novice', trial_id: 'trial-1' },
    ...over,
  }) as CartItemWithDetails;

const seed = (items: CartItemWithDetails[]) =>
  useCartStore.setState({
    cart: {
      id: 'cart-1',
      exhibitor_id: 'exhibitor-1',
      show_id: 'show-1',
      status: 'active',
      items,
    } as unknown as ReturnType<typeof useCartStore.getState>['cart'],
  });

describe('cartStore.checkoutWithWaitlist handler name (MYK9-2672)', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockRpc.mockResolvedValue({ data: { id: 'wl-1' }, error: null });
  });

  it('passes the typed name with no handler id', async () => {
    seed([item({ handler_name: 'Johnny Smith' })]);
    await useCartStore.getState().checkoutWithWaitlist('exhibitor-1', new Set(['item-1']));
    expect(mockRpc).toHaveBeenCalledWith('add_to_waitlist', {
      p_class_id: 'class-1',
      p_exhibitor_id: 'exhibitor-1',
      p_dog_id: 'dog-1',
      p_handler_name: 'Johnny Smith',
    });
  });

  it('passes the owner id and the owner name', async () => {
    seed([item({ handler_id: 'owner-1', handler_name: 'Test Exhibitor6' })]);
    await useCartStore.getState().checkoutWithWaitlist('exhibitor-1', new Set(['item-1']));
    expect(mockRpc).toHaveBeenCalledWith('add_to_waitlist', {
      p_class_id: 'class-1',
      p_exhibitor_id: 'exhibitor-1',
      p_dog_id: 'dog-1',
      p_handler_id: 'owner-1',
      p_handler_name: 'Test Exhibitor6',
    });
  });
});
