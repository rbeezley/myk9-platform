/**
 * MYK9-982: a cart line for a class the dog withdrew from is removed on load
 * (one rule shared with the class step), and the exhibitor is told why.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeCartDb, fakeCart, fakeCartItem, type FakeCartDb } from '@/test/utils/fakeCartDb';

const holder = vi.hoisted(() => ({ db: null as unknown as FakeCartDb }));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => holder.db.from(table),
    rpc: async () => ({ data: [], error: null }),
  },
}));
vi.mock('@/services/LoggingService', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { useCartStore } from './cartStore';
import { resetEnsureCartInFlight } from './cartStore.ensureCart';

const entryRow = (overrides: Record<string, unknown>) => ({
  show_id: 'show-1',
  dog_id: 'dog-1',
  class_id: 'class-withdrawn',
  entry_status: 'withdrawn',
  check_in_status: 'none',
  payment_status: 'refunded',
  deleted_at: null,
  ...overrides,
});

function seed(entries: Array<Record<string, unknown>>) {
  holder.db = createFakeCartDb({
    carts: [fakeCart({ id: 'cart-1' })],
    items: [
      fakeCartItem({ id: 'item-withdrawn', cart_id: 'cart-1', class_id: 'class-withdrawn' }),
      fakeCartItem({ id: 'item-open', cart_id: 'cart-1', class_id: 'class-open' }),
    ],
    classes: [
      {
        id: 'class-withdrawn',
        name: 'Exterior Excellent',
        level: 'Excellent',
        trial_id: 't1',
        allow_waitlist: false,
        status: 'upcoming',
      },
      {
        id: 'class-open',
        name: 'Interior Novice A',
        level: 'Novice',
        trial_id: 't1',
        allow_waitlist: false,
        status: 'upcoming',
      },
    ],
    dogs: [{ id: 'dog-1', name: 'Maple Registered', call_name: 'Maple' }],
    entries,
  });
}

beforeEach(() => {
  resetEnsureCartInFlight();
  useCartStore.getState().reset();
  localStorage.clear();
});

describe('withdrawn re-entry in the cart (MYK9-982)', () => {
  it('removes the line and explains it as withdrawn', async () => {
    seed([entryRow({})]);

    const cart = await useCartStore.getState().loadActiveCart('exhibitor-1');

    expect(cart?.items.map(item => item.id)).toEqual(['item-open']);
    expect(useCartStore.getState().droppedClosedClassItems).toEqual([
      {
        cartId: 'cart-1',
        itemId: 'item-withdrawn',
        dogName: 'Maple',
        className: 'Exterior Excellent',
        reason: 'Withdrawn from this class',
      },
    ]);
  });

  it('treats a pulled entry the same way', async () => {
    seed([entryRow({ entry_status: 'confirmed', check_in_status: 'pulled' })]);

    await useCartStore.getState().loadActiveCart('exhibitor-1');

    expect(useCartStore.getState().droppedClosedClassItems.map(i => i.reason)).toEqual([
      'Withdrawn from this class',
    ]);
  });

  it('says "Already entered" for a live paid entry, and keeps the unpaid entry\'s own line', async () => {
    seed([entryRow({ entry_status: 'confirmed', payment_status: 'paid' })]);
    await useCartStore.getState().loadActiveCart('exhibitor-1');
    expect(useCartStore.getState().droppedClosedClassItems.map(i => i.reason)).toEqual([
      'Already entered',
    ]);

    resetEnsureCartInFlight();
    useCartStore.getState().reset();
    seed([entryRow({ id: 'entry-1', entry_status: 'pending', payment_status: 'pending' })]);
    holder.db.items[0]!.entry_id = 'entry-1';
    const cart = await useCartStore.getState().loadActiveCart('exhibitor-1');
    expect(cart?.items.map(item => item.id)).toEqual(['item-withdrawn', 'item-open']);
  });

  // Every status findRecoverableEntries treats as a payment source (all with
  // payment_status 'pending').
  it.each(['moved', 'confirmed', 'pending', 'submitted', 'pending-payment'])(
    'keeps the Finish Payment line for an unpaid %s entry',
    async status => {
      seed([entryRow({ id: 'entry-1', entry_status: status, payment_status: 'pending' })]);
      holder.db.items[0]!.entry_id = 'entry-1';

      const cart = await useCartStore.getState().loadActiveCart('exhibitor-1');

      expect(cart?.items.map(item => item.id)).toEqual(['item-withdrawn', 'item-open']);
      expect(useCartStore.getState().droppedClosedClassItems).toEqual([]);
    }
  );

  // MYK9-3749: an ended row no longer stops a live one being added beside it.
  it.each(['promotion-expired', 'not_accepted', 'moved', 'withdrawn'])(
    'drops a saved line when a live entry sits beside an unpaid %s row',
    async status => {
      seed([
        entryRow({ entry_status: status, payment_status: 'pending' }),
        entryRow({ entry_status: 'confirmed', payment_status: 'paid' }),
      ]);
      await useCartStore.getState().loadActiveCart('exhibitor-1');
      expect(useCartStore.getState().droppedClosedClassItems.map(i => i.reason)).toEqual([
        'Already entered',
      ]);
    }
  );

  it('drops a saved line for a declined entry that was never paid', async () => {
    seed([entryRow({ entry_status: 'not_accepted', payment_status: 'pending' })]);
    await useCartStore.getState().loadActiveCart('exhibitor-1');
    expect(useCartStore.getState().droppedClosedClassItems).toHaveLength(1);
  });

  // A Finish Payment line is judged by its own entry, not by its neighbours.
  it('keeps the line of an unpaid moved entry beside a later paid one', async () => {
    seed([
      entryRow({ id: 'entry-moved', entry_status: 'moved', payment_status: 'pending' }),
      entryRow({ id: 'entry-new', entry_status: 'confirmed', payment_status: 'paid' }),
    ]);
    holder.db.items[0]!.entry_id = 'entry-moved';
    const cart = await useCartStore.getState().loadActiveCart('exhibitor-1');
    expect(cart?.items.map(item => item.id)).toEqual(['item-withdrawn', 'item-open']);
    expect(useCartStore.getState().droppedClosedClassItems).toEqual([]);
  });

  // A named line never borrows a neighbour's payment (MYK9-3749).
  it.each([
    ['withdrawn', 'pending', 'Withdrawn from this class'],
    ['scratched', 'pending', 'Withdrawn from this class'],
    ['confirmed', 'paid', 'Already entered'],
    ['not_accepted', 'pending', 'This entry is no longer awaiting payment'],
    ['promotion-expired', 'pending', 'This entry is no longer awaiting payment'],
  ])(
    'drops a named %s / %s line although another entry awaits payment',
    async (status, payment, reason) => {
      seed([
        entryRow({ id: 'entry-named', entry_status: status, payment_status: payment }),
        entryRow({ id: 'entry-other', entry_status: 'confirmed', payment_status: 'pending' }),
      ]);
      holder.db.items[0]!.entry_id = 'entry-named';
      await useCartStore.getState().loadActiveCart('exhibitor-1');
      expect(useCartStore.getState().droppedClosedClassItems.map(i => i.reason)).toEqual([reason]);
    }
  );

  it('drops a named line whose entry is gone', async () => {
    seed([]);
    holder.db.items[0]!.entry_id = 'entry-deleted';
    const cart = await useCartStore.getState().loadActiveCart('exhibitor-1');
    expect(cart?.items.map(item => item.id)).toEqual(['item-open']);
    expect(useCartStore.getState().droppedClosedClassItems.map(i => i.reason)).toEqual([
      'This entry is no longer awaiting payment',
    ]);
  });

  // A new line would create a second entry at checkout, so an unpaid one blocks it.
  it.each(['pending', 'confirmed', 'moved'])(
    'drops a new line when the dog has an unpaid %s entry there',
    async status => {
      seed([entryRow({ entry_status: status, payment_status: 'pending' })]);
      const cart = await useCartStore.getState().loadActiveCart('exhibitor-1');
      expect(cart?.items.map(item => item.id)).toEqual(['item-open']);
    }
  );
});
