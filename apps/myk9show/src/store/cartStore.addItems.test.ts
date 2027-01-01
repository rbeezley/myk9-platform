/**
 * MYK9-3892: the wizard's Pay fills the cart with ONE insert and ONE settle
 * re-read, not an insert and a re-read per line. A line already in the cart
 * (another tab) fails the one-statement insert, so each line then goes through
 * `addItem`, which tolerates it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface Call {
  table: string;
  insertPayload?: unknown;
  insertOptions?: unknown;
}

const calls = vi.hoisted(() => [] as Call[]);
const mockFrom = vi.hoisted(() => vi.fn());
const behaviour = vi.hoisted(() => ({
  /** Errors the next inserts answer with, in order; null is a success. */
  insertErrors: [] as Array<{ code?: string; message: string } | null>,
  itemsInDb: [] as Array<Record<string, unknown>>,
  nextId: 0,
}));

class MockBuilder {
  private readonly call: Call;
  constructor(table: string) {
    this.call = { table };
    calls.push(this.call);
  }
  select() {
    return this;
  }
  eq() {
    return this;
  }
  insert(payload: unknown, options?: unknown) {
    this.call.insertPayload = payload;
    if (options !== undefined) this.call.insertOptions = options;
    return this;
  }
  private result() {
    if (this.call.insertPayload === undefined) return { data: behaviour.itemsInDb, error: null };
    const error = behaviour.insertErrors.shift() ?? null;
    if (error) return { data: null, error };
    const rows = (
      Array.isArray(this.call.insertPayload) ? this.call.insertPayload : [this.call.insertPayload]
    ).map(row => ({ ...(row as object), id: `item-${++behaviour.nextId}` }));
    behaviour.itemsInDb = [...behaviour.itemsInDb, ...rows];
    return { data: Array.isArray(this.call.insertPayload) ? rows : rows[0], error: null };
  }
  single() {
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

const line = (classId: string) => ({
  dogId: 'dog-1',
  classId,
  entryFeeCents: 3000,
  handlerName: ' Pat Handler ',
  juniorFeeDeclared: true,
});

const inserts = () => calls.filter(call => call.insertPayload !== undefined);
const reads = () => calls.filter(call => call.insertPayload === undefined);

describe('cartStore.addItems (MYK9-3892)', () => {
  beforeEach(() => {
    calls.length = 0;
    behaviour.insertErrors = [];
    behaviour.itemsInDb = [];
    behaviour.nextId = 0;
    mockFrom.mockReset();
    mockFrom.mockImplementation((table: string) => new MockBuilder(table));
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
        stripe_checkout_session_id: 'cs_test_open',
        items: [],
      },
      error: null,
    });
  });

  afterEach(() => {
    useCartStore.setState({ cart: null, error: null });
  });

  it('writes every line in one insert, then re-reads the cart once', async () => {
    const added = await useCartStore
      .getState()
      .addItems([line('class-a'), line('class-b'), line('class-c')]);

    expect(added).toBe(3);
    expect(inserts()).toHaveLength(1);
    expect(inserts()[0]).toEqual({
      table: 'entry_cart_items',
      insertPayload: ['class-a', 'class-b', 'class-c'].map(classId => ({
        cart_id: 'cart-1',
        dog_id: 'dog-1',
        class_id: classId,
        handler_id: null,
        handler_name: 'Pat Handler',
        entry_fee_cents: 3000,
        junior_fee_declared: true,
        jump_height: null,
        special_requests: null,
      })),
      insertOptions: { defaultToNull: false },
    });
    expect(reads()).toHaveLength(1);
    const cart = useCartStore.getState().cart;
    expect(cart?.items.map(item => item.class_id)).toEqual(['class-a', 'class-b', 'class-c']);
    expect(cart?.stripe_checkout_session_id).toBeNull();
  });

  it('lets a line without a junior declaration take the column default (Codex P1)', async () => {
    // A bulk insert sends the union of the rows' columns; without defaultToNull: false a row
    // that leaves junior_fee_declared out would send NULL into a NOT NULL column.
    const adult = { dogId: 'dog-2', classId: 'class-b', entryFeeCents: 3000 };

    const added = await useCartStore.getState().addItems([line('class-a'), adult]);

    expect(added).toBe(2);
    expect(inserts()[0]?.insertOptions).toEqual({ defaultToNull: false });
    const rows = inserts()[0]?.insertPayload as Array<Record<string, unknown>>;
    expect(rows[0]).toHaveProperty('junior_fee_declared', true);
    expect(rows[1]).not.toHaveProperty('junior_fee_declared');
  });

  it('adds one line at a time when a line is already in the cart', async () => {
    behaviour.insertErrors = [
      { code: '23505', message: 'duplicate key value violates unique constraint' },
      null,
      { code: '23505', message: 'duplicate key value violates unique constraint' },
    ];

    const added = await useCartStore.getState().addItems([line('class-a'), line('class-b')]);

    expect(added).toBe(2);
    expect(inserts().map(call => Array.isArray(call.insertPayload))).toEqual([true, false, false]);
  });

  it('reports no lines added when the insert fails for another reason', async () => {
    behaviour.insertErrors = [{ code: '42501', message: 'permission denied' }];

    const added = await useCartStore.getState().addItems([line('class-a'), line('class-b')]);

    expect(added).toBe(0);
    expect(inserts()).toHaveLength(1);
    expect(useCartStore.getState().error).toBe('Failed to add item');
  });

  it('sends a single line through addItem', async () => {
    const added = await useCartStore.getState().addItems([line('class-a')]);

    expect(added).toBe(1);
    expect(Array.isArray(inserts()[0]?.insertPayload)).toBe(false);
  });
});
