/**
 * MYK9-2340, Part 3 (docs/plan-cart-server-first.md testing items 11-15, 17):
 * fast clicks on class chips never drop or resurrect a line once writes settle.
 *
 * Every PostgREST call here is held until the test releases it, in the order the
 * test chooses, against a tiny in-memory table: a held insert commits only when
 * released, and a settle re-read returns the rows as they are at that moment.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Row {
  id: string;
  cart_id: string;
  dog_id: string;
  class_id: string;
  entry_fee_cents: number;
}

interface Held {
  table: string;
  op: 'insert' | 'delete' | 'select' | 'update';
  payload?: Record<string, unknown>;
  eqs: Array<{ column: string; value: unknown }>;
  release: (error?: { message: string; code?: string }) => void;
}

const db = vi.hoisted(() => ({ rows: [] as Row[], nextId: 1 }));
const held = vi.hoisted(() => [] as Held[]);
const writes = vi.hoisted(() => [] as Array<{ table: string; payload: Record<string, unknown> }>);

class HeldBuilder {
  private op: Held['op'] = 'select';
  private payload: Record<string, unknown> | undefined;
  private readonly eqs: Held['eqs'] = [];
  constructor(private readonly table: string) {}
  select() {
    return this;
  }
  insert(payload: Record<string, unknown>) {
    this.op = 'insert';
    this.payload = payload;
    return this;
  }
  update(payload: Record<string, unknown>) {
    this.op = 'update';
    this.payload = payload;
    writes.push({ table: this.table, payload });
    return this;
  }
  delete() {
    this.op = 'delete';
    return this;
  }
  eq(column: string, value: unknown) {
    this.eqs.push({ column, value });
    return this;
  }
  single() {
    return this.hold();
  }
  then(resolve: (value: unknown) => void, reject?: (reason?: unknown) => void) {
    return this.hold().then(resolve, reject);
  }
  private hold(): Promise<{ data: unknown; error: unknown }> {
    return new Promise(resolve => {
      held.push({
        table: this.table,
        op: this.op,
        ...(this.payload ? { payload: this.payload } : {}),
        eqs: this.eqs,
        release: error => {
          if (error) return resolve({ data: null, error });
          resolve({ data: this.commit(), error: null });
        },
      });
    });
  }
  private commit(): unknown {
    const value = (column: string) => this.eqs.find(e => e.column === column)?.value;
    if (this.table !== 'entry_cart_items') return null;
    if (this.op === 'insert') {
      const row = { ...(this.payload as unknown as Row), id: `item-${db.nextId++}` };
      db.rows.push(row);
      return row;
    }
    if (this.op === 'delete') {
      const id = value('id');
      const cartId = value('cart_id');
      db.rows = db.rows.filter(row => (id ? row.id !== id : row.cart_id !== cartId));
      return null;
    }
    return db.rows.filter(row => row.cart_id === value('cart_id')).map(row => ({ ...row }));
  }
}

vi.mock('@/lib/supabase', () => ({
  supabase: { from: (table: string) => new HeldBuilder(table) },
}));
vi.mock('@/services/LoggingService', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { useCartStore } from './cartStore';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

/** The first held call matching, after letting pending work reach PostgREST. */
async function take(table: string, op: Held['op'], nth = 0): Promise<Held> {
  await flush();
  const matches = held.filter(call => call.table === table && call.op === op);
  const call = matches[nth];
  if (!call) throw new Error(`no held ${op} on ${table} (#${nth})`);
  held.splice(held.indexOf(call), 1);
  return call;
}

/** Release every held settle re-read, repeatedly, until nothing is left. */
async function drain(): Promise<void> {
  for (let round = 0; round < 10; round += 1) {
    await flush();
    if (held.length === 0) return;
    for (const call of held.splice(0)) call.release();
  }
}

const shown = () => useCartStore.getState().cart?.items.map(item => item.class_id) ?? [];

function seed(rows: Row[] = []) {
  db.rows = rows.map(row => ({ ...row }));
  useCartStore.setState({
    cart: {
      id: 'cart-1',
      show_id: 'show-1',
      exhibitor_id: 'exhibitor-1',
      status: 'active',
      expires_at: '2099-01-01T00:00:00.000Z',
      created_at: '2026-12-06T00:00:00.000Z',
      updated_at: '2026-12-06T00:00:00.000Z',
      subtotal_cents: 0,
      platform_fee_cents: null,
      total_cents: null,
      stripe_checkout_session_id: null,
      items: rows.map(row => ({ ...row })) as never,
    },
    error: null,
  });
}

const line = (classId: string) => ({ dogId: 'dog-1', classId, entryFeeCents: 3000 });
const row = (id: string, classId: string): Row => ({
  id,
  cart_id: 'cart-1',
  dog_id: 'dog-1',
  class_id: classId,
  entry_fee_cents: 3000,
});

beforeEach(() => {
  held.length = 0;
  writes.length = 0;
  db.nextId = 1;
  useCartStore.getState().reset();
});

describe('fast chip clicks settle on the database rows (MYK9-2340)', () => {
  it('two adds whose inserts finish in reverse order both stay in the list', async () => {
    seed();
    const first = useCartStore.getState().addItem(line('class-a'));
    const second = useCartStore.getState().addItem(line('class-b'));

    (await take('entry_cart_items', 'insert', 1)).release();
    (await take('entry_cart_items', 'insert', 0)).release();
    await drain();

    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(shown().sort()).toEqual(['class-a', 'class-b']);
    expect(useCartStore.getState().getTotalEntryFees()).toBe(6000);
  });

  it('two removes while the first delete is held: neither line comes back', async () => {
    seed([row('item-a', 'class-a'), row('item-b', 'class-b'), row('item-c', 'class-c')]);
    const first = useCartStore.getState().removeItem('item-a');
    const second = useCartStore.getState().removeItem('item-b');

    (await take('entry_cart_items', 'delete', 1)).release();
    (await take('entry_cart_items', 'delete', 0)).release();
    await drain();

    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(shown()).toEqual(['class-c']);
  });

  it('a line removed while its add is still settling ends absent', async () => {
    seed();
    const added = useCartStore.getState().addItem(line('class-a'));
    (await take('entry_cart_items', 'insert')).release();
    // The add's settle re-read is now held, and will read the line back.
    const settleRead = await take('entry_cart_items', 'select');
    const itemId = useCartStore.getState().cart?.items[0]?.id ?? '';
    const removed = useCartStore.getState().removeItem(itemId);
    settleRead.release();
    await flush();
    (await take('entry_cart_items', 'delete')).release();
    await drain();

    expect(await added).toBe(true);
    expect(await removed).toBe(true);
    expect(shown()).toEqual([]);
  });

  it('a failed insert settles on exactly the database rows', async () => {
    // Another tab added class-z; this tab's insert fails.
    seed();
    db.rows.push(row('item-z', 'class-z'));
    const added = useCartStore.getState().addItem(line('class-a'));
    (await take('entry_cart_items', 'insert')).release({ message: 'network' });
    await drain();

    expect(await added).toBe(false);
    expect(shown()).toEqual(['class-z']);
  });

  it('a settle re-read is dropped after an account switch', async () => {
    seed();
    const added = useCartStore.getState().addItem(line('class-a'));
    (await take('entry_cart_items', 'insert')).release();
    const settleRead = await take('entry_cart_items', 'select');
    useCartStore.getState().reset();
    settleRead.release();
    await drain();

    await added;
    expect(useCartStore.getState().cart).toBeNull();
  });

  it('a click made while a settle re-read is pending is not overwritten by it', async () => {
    seed();
    const first = useCartStore.getState().addItem(line('class-a'));
    (await take('entry_cart_items', 'insert')).release();
    const staleRead = await take('entry_cart_items', 'select');
    // Click again while the first settle is held: its insert commits first.
    const second = useCartStore.getState().addItem(line('class-b'));
    (await take('entry_cart_items', 'insert')).release();
    await flush();
    // Release the first re-read AFTER the second insert: it must not land.
    staleRead.release();
    await drain();

    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(shown().sort()).toEqual(['class-a', 'class-b']);
  });

  it('a held settle re-read cannot bring back lines Clear Cart removed', async () => {
    seed([row('item-a', 'class-a')]);
    const added = useCartStore.getState().addItem(line('class-b'));
    (await take('entry_cart_items', 'insert')).release();
    const staleRead = await take('entry_cart_items', 'select');
    const cleared = useCartStore.getState().clearCart();
    (await take('entry_cart_items', 'delete')).release();
    await flush();
    staleRead.release();
    await drain();

    expect(await added).toBe(true);
    expect(await cleared).toBe(true);
    expect(shown()).toEqual([]);
  });

  it('Pay waits while a line write is in flight', async () => {
    seed();
    const added = useCartStore.getState().addItem(line('class-a'));
    await flush();
    expect(useCartStore.getState().pendingCartWrites).toBe(1);
    (await take('entry_cart_items', 'insert')).release();
    await drain();
    await added;
    expect(useCartStore.getState().pendingCartWrites).toBe(0);
  });

  // Codex round 1 on #4972: a clear that retires a session-linked cart opens a
  // new one while its own write is still counted. The latch follows the
  // current cart, so Pay on the new cart is not left disabled.
  it('Pay is not held on a new cart by a write still finishing on the old one', async () => {
    seed();
    const added = useCartStore.getState().addItem(line('class-a'));
    await flush();
    expect(useCartStore.getState().pendingCartWrites).toBe(1);

    const current = useCartStore.getState().cart!;
    useCartStore.setState({ cart: { ...current, id: 'cart-2', items: [] } });
    expect(useCartStore.getState().pendingCartWrites).toBe(0);

    (await take('entry_cart_items', 'insert')).release();
    await drain();
    await added;
    expect(useCartStore.getState().pendingCartWrites).toBe(0);
    expect(useCartStore.getState().cart?.id).toBe('cart-2');
  });

  it('add, remove and clear write no cart totals', async () => {
    seed([row('item-a', 'class-a')]);
    const work = [
      useCartStore.getState().addItem(line('class-b')),
      useCartStore.getState().removeItem('item-a'),
    ];
    await drain();
    await Promise.all(work);
    const cleared = useCartStore.getState().clearCart();
    await drain();
    await cleared;

    const totalsWrites = writes.filter(
      write =>
        write.table === 'entry_carts' &&
        ['subtotal_cents', 'platform_fee_cents', 'total_cents'].some(key => key in write.payload)
    );
    expect(totalsWrites).toEqual([]);
  });
});
