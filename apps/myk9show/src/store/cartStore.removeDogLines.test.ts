/**
 * MYK9-2862: `removeDogLines` takes every line of the unticked dogs out of the held cart as
 * ONE write. It waits for an add already in flight (whose row is not on the server yet), and
 * checkout stays blocked (`pendingCartWrites`) for the whole removal (Codex round 1, P1/P2).
 *
 * PostgREST calls are held until the test releases them, against an in-memory table, as in
 * `cartStore.concurrentLines.test.ts`.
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
  in(column: string, values: unknown[]) {
    this.eqs.push({ column: `${column}:in`, value: values });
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
      const dogs = value('dog_id:in') as string[] | undefined;
      const hit = (row: Row) =>
        id ? row.id === id : row.cart_id === cartId && (!dogs || dogs.includes(row.dog_id));
      const gone = db.rows.filter(hit);
      db.rows = db.rows.filter(row => !hit(row));
      return gone.map(row => ({ id: row.id }));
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

const row = (id: string, dogId: string, classId: string): Row => ({
  id,
  cart_id: 'cart-1',
  dog_id: dogId,
  class_id: classId,
  entry_fee_cents: 3000,
});
const pending = () => useCartStore.getState().pendingCartWrites;
const dogsShown = () => useCartStore.getState().cart?.items.map(item => item.dog_id) ?? [];

beforeEach(() => {
  held.length = 0;
  writes.length = 0;
  db.nextId = 1;
  useCartStore.getState().reset();
});

describe('cartStore.removeDogLines (MYK9-2862)', () => {
  it("deletes every line of the dog in one call and keeps the other dog's", async () => {
    seed([row('a1', 'ace', 'c1'), row('a2', 'ace', 'c2'), row('b1', 'bree', 'c1')]);

    const removing = useCartStore.getState().removeDogLines(['ace']);
    (await take('entry_cart_items', 'delete')).release();
    await drain();

    expect(await removing).toBe(true);
    expect(db.rows.map(r => r.dog_id)).toEqual(['bree']);
    expect(dogsShown()).toEqual(['bree']);
    expect(held.filter(c => c.op === 'delete')).toEqual([]);
  });

  it('waits for an add still inserting, then removes its row too', async () => {
    seed([row('a1', 'ace', 'c1')]);
    const adding = useCartStore
      .getState()
      .addItem({ dogId: 'ace', classId: 'c2', entryFeeCents: 3000 });
    const insert = await take('entry_cart_items', 'insert');

    const removing = useCartStore.getState().removeDogLines(['ace']);
    await flush();
    // No delete may go out while the add has not reached the server.
    expect(held.filter(c => c.op === 'delete')).toEqual([]);

    insert.release();
    (await take('entry_cart_items', 'delete')).release();
    await drain();

    expect(await adding).toBe(true);
    expect(await removing).toBe(true);
    expect(db.rows).toEqual([]);
    expect(dogsShown()).toEqual([]);
  });

  it('two dogs unticked while an add is pending both finish, and checkout unblocks', async () => {
    seed([row('a1', 'ace', 'c1'), row('b1', 'bree', 'c1'), row('c1', 'cody', 'c1')]);
    const adding = useCartStore
      .getState()
      .addItem({ dogId: 'ace', classId: 'c2', entryFeeCents: 3000 });
    const insert = await take('entry_cart_items', 'insert');

    const first = useCartStore.getState().removeDogLines(['ace']);
    const second = useCartStore.getState().removeDogLines(['bree']);
    await flush();
    expect(held.filter(c => c.op === 'delete')).toEqual([]);

    insert.release();
    (await take('entry_cart_items', 'delete', 0)).release();
    (await take('entry_cart_items', 'delete', 0)).release();
    await drain();

    expect(await adding).toBe(true);
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(db.rows.map(r => r.dog_id)).toEqual(['cody']);
    expect(pending()).toBe(0);
  });

  it('keeps checkout blocked from the start of the removal until its delete returns', async () => {
    seed([row('a1', 'ace', 'c1'), row('a2', 'ace', 'c2')]);

    const removing = useCartStore.getState().removeDogLines(['ace']);
    expect(pending()).toBeGreaterThan(0);
    const del = await take('entry_cart_items', 'delete');
    expect(pending()).toBeGreaterThan(0);
    del.release();
    await drain();

    expect(await removing).toBe(true);
    expect(pending()).toBe(0);
  });

  it('a failed delete reports false and leaves the lines', async () => {
    seed([row('a1', 'ace', 'c1')]);

    const removing = useCartStore.getState().removeDogLines(['ace']);
    (await take('entry_cart_items', 'delete')).release({ message: 'permission denied' });
    await drain();

    expect(await removing).toBe(false);
    expect(dogsShown()).toEqual(['ace']);
  });
});
