/**
 * addItem must tolerate a row that is already in the cart (MYK9-530).
 *
 * `entry_cart_items_unique_dog_class_idx (cart_id, dog_id, class_id)` turns a
 * re-insert into a 23505. That is not a failure to add — the exhibitor's intent
 * is already satisfied — so addItem refreshes the local list from the DB and
 * reports success instead of surfacing "Failed to add to cart".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface Call {
  table: string;
  insertPayload?: unknown;
  updatePayload?: Record<string, unknown>;
  selected?: boolean;
  eqs: Array<{ column: string; value: unknown }>;
}

const calls = vi.hoisted(() => [] as Call[]);
const mockFrom = vi.hoisted(() => vi.fn());
const behaviour = vi.hoisted(() => ({
  insertError: null as { code?: string; message: string } | null,
  updateError: null as { message: string } | null,
  itemsInDb: [] as unknown[],
}));

class MockBuilder {
  private readonly call: Call;
  constructor(table: string) {
    this.call = { table, eqs: [] };
    calls.push(this.call);
  }
  select() {
    this.call.selected = true;
    return this;
  }
  eq(column: string, value: unknown) {
    this.call.eqs.push({ column, value });
    return this;
  }
  insert(payload: unknown) {
    this.call.insertPayload = payload;
    return this;
  }
  update(payload: Record<string, unknown>) {
    this.call.updatePayload = payload;
    return this;
  }
  private result() {
    if (this.call.insertPayload !== undefined) {
      if (behaviour.insertError) return { data: null, error: behaviour.insertError };
      return { data: { ...(this.call.insertPayload as object), id: 'item-new' }, error: null };
    }
    if (this.call.updatePayload !== undefined) {
      return { data: null, error: behaviour.updateError };
    }
    // Plain read of entry_cart_items by cart_id — the refresh path.
    return { data: behaviour.itemsInDb, error: null };
  }
  single() {
    return Promise.resolve(this.result());
  }
  maybeSingle() {
    return Promise.resolve(this.result());
  }
  then(resolve: (value: unknown) => void, reject?: (reason?: unknown) => void) {
    return Promise.resolve(this.result()).then(resolve, reject);
  }
}

vi.mock('@/lib/supabase', () => ({ supabase: { from: mockFrom } }));
vi.mock('@/services/LoggingService', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { logger } from '@/services/LoggingService';
import { useCartStore } from './cartStore';

const existingRow = {
  id: 'item-existing',
  cart_id: 'cart-1',
  dog_id: 'dog-1',
  class_id: 'class-1',
  entry_fee_cents: 3000,
  handler_id: null,
  jump_height: null,
  special_requests: null,
};

const seedCart = () =>
  useCartStore.setState({
    cart: {
      id: 'cart-1',
      show_id: 'show-1',
      exhibitor_id: 'exhibitor-1',
      status: 'active',
      expires_at: '2099-01-01T00:00:00.000Z',
      created_at: '2026-09-15T00:00:00.000Z',
      updated_at: '2026-09-15T00:00:00.000Z',
      subtotal_cents: 0,
      platform_fee_cents: 0,
      total_cents: 0,
      stripe_checkout_session_id: null,
      items: [],
    },
    error: null,
  });

describe('cartStore.addItem — duplicate tolerance (MYK9-530)', () => {
  beforeEach(() => {
    calls.length = 0;
    behaviour.insertError = null;
    behaviour.updateError = null;
    behaviour.itemsInDb = [];
    mockFrom.mockReset();
    mockFrom.mockImplementation((table: string) => new MockBuilder(table));
    useCartStore.setState({ cart: null, error: null });
    seedCart();
  });

  afterEach(() => {
    useCartStore.setState({ cart: null, error: null });
  });

  it('a 23505 on the unique index refreshes the local list from the DB and succeeds', async () => {
    behaviour.insertError = {
      code: '23505',
      message:
        'duplicate key value violates unique constraint "entry_cart_items_unique_dog_class_idx"',
    };
    behaviour.itemsInDb = [existingRow];

    const added = await useCartStore
      .getState()
      .addItem({ dogId: 'dog-1', classId: 'class-1', entryFeeCents: 3000 });

    expect(added).toBe(true);
    // The local list is no longer short of the DB.
    expect(useCartStore.getState().cart?.items.map(i => i.id)).toEqual(['item-existing']);
    expect(useCartStore.getState().cart?.subtotal_cents).toBe(3000);
    expect(useCartStore.getState().error).toBeNull();
    // It refreshed by reading entry_cart_items for this cart.
    expect(
      calls.some(
        c =>
          c.table === 'entry_cart_items' &&
          c.insertPayload === undefined &&
          c.eqs.some(e => e.column === 'cart_id' && e.value === 'cart-1')
      )
    ).toBe(true);
  });

  it('any other insert error still fails the add', async () => {
    behaviour.insertError = { code: '42501', message: 'permission denied' };

    const added = await useCartStore
      .getState()
      .addItem({ dogId: 'dog-1', classId: 'class-1', entryFeeCents: 3000 });

    expect(added).toBe(false);
    expect(useCartStore.getState().cart?.items).toEqual([]);
  });

  it('a failed totals write still commits the inserted row locally', async () => {
    // The row IS in the DB; leaving it out of the local list is what set up the
    // next click's 23505 in the first place.
    behaviour.updateError = { message: 'totals update failed' };

    const added = await useCartStore
      .getState()
      .addItem({ dogId: 'dog-1', classId: 'class-1', entryFeeCents: 3000 });

    expect(added).toBe(false);
    expect(useCartStore.getState().cart?.items.map(i => i.id)).toEqual(['item-new']);
  });

  describe('handler_name never reaches the logger (MYK9-2672)', () => {
    const typedItem = {
      dogId: 'dog-1',
      classId: 'class-1',
      entryFeeCents: 3000,
      handlerName: 'Secret Handler',
    };
    const loggedText = () =>
      JSON.stringify([...vi.mocked(logger.error).mock.calls, ...vi.mocked(logger.warn).mock.calls]);

    beforeEach(() => {
      vi.mocked(logger.error).mockClear();
      vi.mocked(logger.warn).mockClear();
    });

    it('an insert error logs ids only', async () => {
      behaviour.insertError = { code: '42501', message: 'permission denied' };
      await useCartStore.getState().addItem(typedItem);
      expect(logger.error).toHaveBeenCalledWith(
        'Error adding cart item',
        'cartStore',
        { cartId: 'cart-1', dogId: 'dog-1', classId: 'class-1' },
        expect.anything()
      );
      expect(loggedText()).not.toContain('Secret Handler');
    });

    it('a duplicate logs ids only', async () => {
      behaviour.insertError = { code: '23505', message: 'duplicate key' };
      await useCartStore.getState().addItem(typedItem);
      expect(logger.warn).toHaveBeenCalledWith(
        'Cart item already present; refreshing cart from DB',
        'cartStore',
        { cartId: 'cart-1', dogId: 'dog-1', classId: 'class-1' },
        expect.anything()
      );
      expect(loggedText()).not.toContain('Secret Handler');
    });

    it('a dropped add with no cart logs ids only', async () => {
      useCartStore.setState({ cart: null });
      await useCartStore.getState().addItem(typedItem);
      expect(loggedText()).not.toContain('Secret Handler');
    });

    it('a failed totals write logs ids only', async () => {
      behaviour.updateError = { message: 'totals update failed' };
      await useCartStore.getState().addItem(typedItem);
      expect(loggedText()).not.toContain('Secret Handler');
    });

    it('a failed updateItem logs the item id and field names, not the values', async () => {
      behaviour.updateError = { message: 'update failed' };
      const ok = await useCartStore
        .getState()
        .updateItem('item-1', { handlerName: 'Secret Handler' });
      expect(ok).toBe(false);
      expect(logger.error).toHaveBeenCalledWith(
        'Error updating cart item',
        'cartStore',
        { itemId: 'item-1', updatedFields: ['handlerName'] },
        expect.anything()
      );
      expect(loggedText()).not.toContain('Secret Handler');
    });
  });

  describe('handler_name on the cart write (MYK9-2672)', () => {
    it('a typed name inserts trimmed with handler_id null', async () => {
      await useCartStore.getState().addItem({
        dogId: 'dog-1',
        classId: 'class-1',
        entryFeeCents: 3000,
        handlerName: '  Johnny Smith  ',
      });
      const insert = calls.find(c => c.table === 'entry_cart_items' && c.insertPayload);
      expect(insert?.insertPayload).toEqual(
        expect.objectContaining({ handler_id: null, handler_name: 'Johnny Smith' })
      );
    });

    it('no typed name inserts handler_name null', async () => {
      await useCartStore
        .getState()
        .addItem({ dogId: 'dog-1', classId: 'class-1', entryFeeCents: 3000, handlerName: '   ' });
      const insert = calls.find(c => c.table === 'entry_cart_items' && c.insertPayload);
      expect(insert?.insertPayload).toEqual(expect.objectContaining({ handler_name: null }));
    });

    it('updateItem writes the trimmed handler_name to that item', async () => {
      await useCartStore.getState().updateItem('item-1', { handlerName: '  Jane Typed ' });
      const update = calls.find(
        c => c.table === 'entry_cart_items' && c.updatePayload && 'handler_name' in c.updatePayload
      );
      expect(update?.updatePayload).toEqual(
        expect.objectContaining({ handler_name: 'Jane Typed' })
      );
      expect(update?.eqs).toContainEqual({ column: 'id', value: 'item-1' });
    });
  });

  it('the happy path inserts and commits normally', async () => {
    const added = await useCartStore
      .getState()
      .addItem({ dogId: 'dog-1', classId: 'class-1', entryFeeCents: 3000 });

    expect(added).toBe(true);
    expect(useCartStore.getState().cart?.items.map(i => i.id)).toEqual(['item-new']);
    expect(useCartStore.getState().cart?.subtotal_cents).toBe(3000);
  });
});
