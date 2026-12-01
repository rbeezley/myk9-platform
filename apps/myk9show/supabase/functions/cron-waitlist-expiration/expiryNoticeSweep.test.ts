// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';
import { dispatchQueuedWaitlistEvents } from '../_shared/waitlistNotificationDispatch';
import { needsExpiryNotice, queueMissedExpiryNotices } from './expiryNoticeSweep';

interface Entry {
  id: string;
  status: string;
  offered_at: string | null;
  offer_expires_at: string;
  joined_via: string | null;
}
interface EventRow {
  id: string;
  waitlist_entry_id: string;
  offer_cycle_at: string;
  event_type: string;
}

const NOW = Date.parse('2026-12-01T12:00:00Z');
const entry = (id: string, over: Partial<Entry> = {}): Entry => ({
  id,
  status: 'expired',
  offered_at: '2026-11-30T08:00:00+00:00',
  offer_expires_at: '2026-11-30T20:00:00+00:00',
  joined_via: 'online',
  ...over,
});

// An in-memory waitlist_entries + waitlist_notification_events that answers the
// sweep's query (status, offered_at, offer_expires_at filters, embedded events)
// and the idempotent enqueue RPC the way the live database does.
function world(entries: Entry[], events: EventRow[] = [], failEnqueue: Set<string> = new Set()) {
  const rpcCalls: Array<{ id: string; type: string }> = [];
  const supabase = {
    from: () => {
      const filters: Array<(e: Entry) => boolean> = [];
      const chain = {
        select: () => chain,
        eq: (col: keyof Entry, value: string) => (filters.push(e => e[col] === value), chain),
        not: (col: keyof Entry) => (filters.push(e => e[col] !== null), chain),
        gte: (col: keyof Entry, value: string) => (filters.push(e => `${e[col]}` >= value), chain),
        order: () => chain,
        range: async (from: number, to: number) => ({
          data: entries
            .filter(e => filters.every(f => f(e)))
            .slice(from, to + 1)
            .map(e => ({
              ...e,
              waitlist_notification_events: events.filter(ev => ev.waitlist_entry_id === e.id),
            })),
          error: null,
        }),
      };
      return chain;
    },
    rpc: async (fn: string, args: { p_waitlist_entry_id: string; p_event_type: string }) => {
      expect(fn).toBe('enqueue_waitlist_notification_event');
      const id = args.p_waitlist_entry_id;
      rpcCalls.push({ id, type: args.p_event_type });
      if (failEnqueue.has(id)) return { data: null, error: { message: 'connection reset' } };
      const row = entries.find(e => e.id === id)!;
      let event = events.find(
        ev =>
          ev.waitlist_entry_id === id &&
          ev.offer_cycle_at === row.offered_at &&
          ev.event_type === args.p_event_type
      );
      if (!event) {
        event = {
          id: `event-${events.length + 1}`,
          waitlist_entry_id: id,
          offer_cycle_at: row.offered_at!,
          event_type: args.p_event_type,
        };
        events.push(event);
      }
      return { data: event.id, error: null };
    },
  } as unknown as SupabaseClient;
  return { supabase, events, rpcCalls };
}

describe('expiry notice sweep (MYK9-2608)', () => {
  it('a notice that failed to queue on one run is queued on the next, and the exhibitor is told', async () => {
    const w = world([entry('w1'), entry('w2')], [], new Set(['w1']));

    const firstErrors: string[] = [];
    const first = await queueMissedExpiryNotices(w.supabase, NOW, firstErrors);
    expect(firstErrors).toEqual(['Expiry notice w1: enqueue failed']);
    expect(first.map(e => e.waitlist_entry_id)).toEqual(['w2']);

    const secondErrors: string[] = [];
    const failing = new Set<string>();
    const fixed = world([entry('w1'), entry('w2')], w.events.slice(), failing);
    const second = await queueMissedExpiryNotices(fixed.supabase, NOW, secondErrors);
    expect(secondErrors).toEqual([]);
    expect(second).toEqual([
      { event_id: expect.any(String), waitlist_entry_id: 'w1', event_type: 'expired' },
    ]);
    expect(fixed.rpcCalls).toEqual([{ id: 'w1', type: 'expired' }]);

    // The queued event reaches the dispatcher, which tells the exhibitor.
    const calls: Array<{ url: string; body: unknown }> = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(init.body as string) });
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    try {
      const delivery = await dispatchQueuedWaitlistEvents({
        events: second,
        supabaseUrl: 'https://example.supabase.co',
        pushWebhookSecret: 'secret',
      });
      expect(delivery).toEqual({ dispatched: 1, errors: [] });
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(calls).toEqual([
      {
        url: 'https://example.supabase.co/functions/v1/push-trigger-waitlist',
        body: { event_id: second[0].event_id, waitlist_entry_id: 'w1', event_type: 'expired' },
      },
    ]);
  });

  it('an offer already notified for its current cycle is not queued again', async () => {
    const w = world(
      [entry('w1')],
      [
        {
          id: 'e1',
          waitlist_entry_id: 'w1',
          offer_cycle_at: '2026-11-30T08:00:00Z',
          event_type: 'expired',
        },
      ]
    );
    const errors: string[] = [];
    expect(await queueMissedExpiryNotices(w.supabase, NOW, errors)).toEqual([]);
    expect(w.rpcCalls).toEqual([]);
    expect(errors).toEqual([]);
  });

  it('skips mail-in offers, offers outside the lookback and entries that are not expired', async () => {
    const w = world([
      entry('mail', { joined_via: 'mail_in' }),
      entry('old', { offer_expires_at: '2026-11-20T20:00:00+00:00' }),
      entry('reoffered', { status: 'offered' }),
    ]);
    expect(await queueMissedExpiryNotices(w.supabase, NOW, [])).toEqual([]);
    expect(w.rpcCalls).toEqual([]);
  });

  it('a re-offered entry is judged on its new cycle, not the old cycle notice', async () => {
    const oldCycleNotice: EventRow = {
      id: 'e1',
      waitlist_entry_id: 'w1',
      offer_cycle_at: '2026-11-25T08:00:00+00:00',
      event_type: 'expired',
    };
    const expiredAgain = entry('w1');
    const w = world([expiredAgain], [oldCycleNotice]);
    const queued = await queueMissedExpiryNotices(w.supabase, NOW, []);
    expect(queued.map(e => e.waitlist_entry_id)).toEqual(['w1']);
    expect(w.events.map(e => e.offer_cycle_at)).toEqual([
      '2026-11-25T08:00:00+00:00',
      '2026-11-30T08:00:00+00:00',
    ]);
  });

  it('a notice event of another type does not count as the expiry notice', () => {
    expect(
      needsExpiryNotice({
        id: 'w1',
        offered_at: '2026-11-30T08:00:00+00:00',
        joined_via: 'online',
        waitlist_notification_events: [
          { offer_cycle_at: '2026-11-30T08:00:00+00:00', event_type: 'offered' },
        ],
      })
    ).toBe(true);
  });

  it('a read error is reported once and nothing is queued', async () => {
    const supabase = {
      from: () => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          not: () => chain,
          gte: () => chain,
          order: () => chain,
          range: async () => ({ data: null, error: { message: 'statement timeout' } }),
        };
        return chain;
      },
    } as unknown as SupabaseClient;
    const errors: string[] = [];
    expect(await queueMissedExpiryNotices(supabase, NOW, errors)).toEqual([]);
    expect(errors).toEqual(['Fetch expiry notices: statement timeout']);
  });
});
