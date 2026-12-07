// MYK9-2538: the refund rows' names are read apart from the queue, part by
// part, so one refused read never takes the others (or the queue) with it.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { RefundRequest } from './refundRequestsPresentation';

const { tables, client, inCalls } = vi.hoisted(() => {
  const tables = {} as Record<string, { data: unknown[] | null; error: unknown }>;
  const inCalls: { table: string; ids: string[] }[] = [];
  const client = {
    from: (table: string) => {
      const chain = {
        select: () => chain,
        in: (...args: [column: string, ids: string[]]) => {
          inCalls.push({ table, ids: args[1] });
          return Promise.resolve(tables[table] ?? { data: [], error: null });
        },
      };
      return chain;
    },
  };
  return { tables, client, inCalls };
});

// The show read goes through the payout ledger's loader, which imports the
// client by its '@/lib/supabase' re-export (globally mocked in test/setup.ts).
vi.mock('@/services/database/supabaseClient', () => ({ supabase: client }));
vi.mock('@/lib/supabase', () => ({ supabase: client }));

import { fetchRefundRequestNames } from './useRefundRequestNames';

function request(overrides: Partial<RefundRequest>): RefundRequest {
  return {
    id: 'rr-1',
    kind: 'abandoned_cart',
    status: 'pending',
    amountCents: 3500,
    reason: 'cart_abandoned',
    paymentIntentId: 'pi_1',
    checkoutSessionId: 'cs_1',
    createdAt: '2026-11-27T00:00:00Z',
    lastFailure: null,
    showId: 'show-1',
    cartId: null,
    paymentLinkId: null,
    subscriptionId: null,
    ...overrides,
  };
}

describe('fetchRefundRequestNames', () => {
  beforeEach(() => {
    for (const key of Object.keys(tables)) delete tables[key];
    inCalls.length = 0;
    tables.shows = {
      data: [{ id: 'show-1', name: 'Spring Trial', club: { name: 'Club One' } }],
      error: null,
    };
  });

  it('names a payment link by its entries: the dog owner, else the typed handler', async () => {
    tables.entry_payment_links = {
      data: [{ id: 'link-1', entry_ids: ['e1', 'e2', 'e3'] }],
      error: null,
    };
    tables.entries = {
      data: [
        { id: 'e1', handler: null, dog: { owner: { first_name: 'Pat', last_name: 'Lee' } } },
        { id: 'e2', handler: 'Pat Lee', dog: null },
        { id: 'e3', handler: ' Sam Ng ', dog: { owner: null } },
      ],
      error: null,
    };
    const lookup = await fetchRefundRequestNames([
      request({ kind: 'entry_payment_link', paymentLinkId: 'link-1' }),
    ]);
    expect(lookup.links?.get('link-1')).toEqual(['Pat Lee', 'Sam Ng']);
    expect(lookup.shows?.get('show-1')).toEqual({ name: 'Spring Trial', clubName: 'Club One' });
  });

  it('names a cart by its exhibitor profile', async () => {
    tables.entry_carts = {
      data: [{ id: 'cart-1', exhibitor: { person: { first_name: 'Jane', last_name: 'Smith' } } }],
      error: null,
    };
    const lookup = await fetchRefundRequestNames([request({ cartId: 'cart-1' })]);
    expect(lookup.carts?.get('cart-1')).toBe('Jane Smith');
  });

  it('a refused part reads as unreadable on its own; the others still answer', async () => {
    tables.entry_carts = { data: null, error: { message: 'permission denied' } };
    tables.entry_payment_links = { data: [{ id: 'link-1', entry_ids: ['e1'] }], error: null };
    tables.entries = { data: null, error: { message: 'permission denied' } };
    const lookup = await fetchRefundRequestNames([
      request({ id: 'a', cartId: 'cart-1' }),
      request({ id: 'b', kind: 'entry_payment_link', paymentLinkId: 'link-1' }),
    ]);
    expect(lookup.carts).toBeNull();
    expect(lookup.links).toBeNull();
    expect(lookup.shows?.get('show-1')?.name).toBe('Spring Trial');
  });

  it('a gone row is simply missing from its map', async () => {
    tables.shows = { data: [], error: null };
    tables.entry_payment_links = { data: [], error: null };
    const lookup = await fetchRefundRequestNames([
      request({ showId: 'show-gone', kind: 'entry_payment_link', paymentLinkId: 'link-gone' }),
    ]);
    expect(lookup.shows?.has('show-gone')).toBe(false);
    expect(lookup.links?.has('link-gone')).toBe(false);
  });

  it('reads a long backlog in batches, entries included, never one oversized id list', async () => {
    const entryIds = Array.from({ length: 250 }, (_, i) => `e${i}`);
    tables.entry_payment_links = { data: [{ id: 'link-1', entry_ids: entryIds }], error: null };
    tables.entries = { data: [], error: null };
    const requests = Array.from({ length: 150 }, (_, i) =>
      request({ id: `rr-${i}`, cartId: `cart-${i}` })
    );
    requests.push(request({ id: 'rr-link', kind: 'entry_payment_link', paymentLinkId: 'link-1' }));
    await fetchRefundRequestNames(requests);
    const sizes = (table: string) => inCalls.filter(c => c.table === table).map(c => c.ids.length);
    expect(sizes('entry_carts')).toEqual([100, 50]);
    expect(sizes('entries')).toEqual([100, 100, 50]);
  });
});
