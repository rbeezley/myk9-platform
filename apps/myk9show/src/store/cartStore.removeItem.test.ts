/**
 * removeItem writes only the line (MYK9-2340): the database derives the cart's
 * totals. The local list drops the row once the DELETE returns, and the settle
 * re-read then makes the list exactly the database's, so a failed DELETE leaves
 * the row on screen and a removed row never comes back (MYK9-530 review, P3-a).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface Call {
  table: string;
  deleted?: boolean;
  updatePayload?: Record<string, unknown>;
  eqs: Array<{ column: string; value: unknown }>;
}

const calls = vi.hoisted(() => [] as Call[]);
const mockFrom = vi.hoisted(() => vi.fn());
const behaviour = vi.hoisted(() => ({
  deleteError: null as { message: string } | null,
  itemsInDb: [] as Array<{ id: string }>,
}));

class MockBuilder {
  private readonly call: Call;
  constructor(table: string) {
    this.call = { table, eqs: [] };
    calls.push(this.call);
  }
  select() {
    return this;
  }
  eq(column: string, value: unknown) {
    this.call.eqs.push({ column, value });
    return this;
  }
  delete() {
    this.call.deleted = true;
    return this;
  }
  update(payload: Record<string, unknown>) {
    this.call.updatePayload = payload;
    return this;
  }
  private result() {
    if (this.call.deleted) {
      if (behaviour.deleteError) return { data: null, error: behaviour.deleteError };
      const gone = this.call.eqs.find(e => e.column === 'id')?.value;
      behaviour.itemsInDb = behaviour.itemsInDb.filter(item => item.id !== gone);
      return { data: null, error: null };
    }
    if (this.call.updatePayload !== undefined) return { data: null, error: null };
    // The settle re-read of the cart's lines.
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

import { useCartStore } from './cartStore';
import { logger } from '@/services/LoggingService';

const row = (id: string, classId: string) => ({
  id,
  cart_id: 'cart-1',
  dog_id: 'dog-1',
  class_id: classId,
  entry_fee_cents: 3000,
  handler_id: null,
  handler_name: null,
  jump_height: null,
  special_requests: null,
  created_at: '2026-09-15T00:00:00.000Z',
  junior_fee_declared: false,
});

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
      subtotal_cents: 6000,
      platform_fee_cents: 0,
      total_cents: 6000,
      stripe_checkout_session_id: null,
      items: [row('item-a', 'class-1'), row('item-b', 'class-2')],
    },
    error: null,
  });

describe('cartStore.removeItem — the line only, settled from the database (MYK9-2340)', () => {
  beforeEach(() => {
    calls.length = 0;
    behaviour.deleteError = null;
    behaviour.itemsInDb = [row('item-a', 'class-1'), row('item-b', 'class-2')];
    mockFrom.mockReset();
    mockFrom.mockImplementation((table: string) => new MockBuilder(table));
    useCartStore.setState({ cart: null, error: null });
    seedCart();
  });

  afterEach(() => {
    useCartStore.setState({ cart: null, error: null });
  });

  it('a failed DELETE leaves the local list untouched', async () => {
    behaviour.deleteError = { message: 'permission denied' };

    const removed = await useCartStore.getState().removeItem('item-a');

    expect(removed).toBe(false);
    expect(useCartStore.getState().cart?.items.map(i => i.id)).toEqual(['item-a', 'item-b']);
  });

  it('the happy path removes the row and writes no entry_carts row', async () => {
    const removed = await useCartStore.getState().removeItem('item-a');

    expect(removed).toBe(true);
    expect(useCartStore.getState().cart?.items.map(i => i.id)).toEqual(['item-b']);
    expect(useCartStore.getState().getTotalEntryFees()).toBe(3000);
    expect(calls.filter(c => c.table === 'entry_carts')).toEqual([]);
  });
});

describe('cartStore.addItem — the no-cart early return is diagnosable (MYK9-542)', () => {
  beforeEach(() => {
    mockFrom.mockReset();
    mockFrom.mockImplementation((table: string) => new MockBuilder(table));
    vi.mocked(logger.warn).mockClear();
    useCartStore.setState({ cart: null, error: null });
  });

  afterEach(() => {
    useCartStore.setState({ cart: null, error: null });
  });

  it('logs which add was dropped instead of only setting an opaque error', async () => {
    const added = await useCartStore
      .getState()
      .addItem({ dogId: 'dog-1', classId: 'class-1', entryFeeCents: 3000 });

    expect(added).toBe(false);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('no active cart'),
      'cartStore',
      expect.objectContaining({
        dogId: 'dog-1',
        classId: 'class-1',
      })
    );
  });
});
