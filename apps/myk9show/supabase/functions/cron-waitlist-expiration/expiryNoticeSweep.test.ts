// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';
import { dispatchQueuedWaitlistEvents } from '../_shared/waitlistNotificationDispatch';
import { queueMissedExpiryNotices } from './expiryNoticeSweep';

interface EventRow {
  id: string;
  waitlist_entry_id: string;
  event_type: string;
}

// An in-memory stand-in for the two RPCs the sweep uses. The list RPC returns
// the entries with no 'expired' event yet (what the SQL function does; its own
// behavior is covered by supabase/tests/myk9_2608_missing_expiry_notice_test.sql),
// and the enqueue RPC is idempotent like the live one.
function world(
  entryIds: string[],
  events: EventRow[] = [],
  failEnqueue: Set<string> = new Set(),
  listError: string | null = null
) {
  const rpcCalls: Array<[string, unknown]> = [];
  const supabase = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push([fn, args]);
      if (fn === 'list_waitlist_entries_missing_expiry_notice') {
        if (listError) return { data: null, error: { message: listError } };
        return {
          data: entryIds.filter(
            id => !events.some(e => e.waitlist_entry_id === id && e.event_type === 'expired')
          ),
          error: null,
        };
      }
      expect(fn).toBe('enqueue_waitlist_notification_event');
      const id = args.p_waitlist_entry_id as string;
      if (failEnqueue.has(id)) return { data: null, error: { message: 'connection reset' } };
      let event = events.find(
        e => e.waitlist_entry_id === id && e.event_type === args.p_event_type
      );
      if (!event) {
        event = {
          id: `event-${events.length + 1}`,
          waitlist_entry_id: id,
          event_type: args.p_event_type as string,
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
    const events: EventRow[] = [];
    const firstErrors: string[] = [];
    const first = await queueMissedExpiryNotices(
      world(['w1', 'w2'], events, new Set(['w1'])).supabase,
      firstErrors
    );
    expect(firstErrors).toEqual(['Expiry notice w1: enqueue failed']);
    expect(first.map(e => e.waitlist_entry_id)).toEqual(['w2']);

    const secondErrors: string[] = [];
    const next = world(['w1', 'w2'], events);
    const second = await queueMissedExpiryNotices(next.supabase, secondErrors);
    expect(secondErrors).toEqual([]);
    expect(second).toEqual([
      { event_id: expect.any(String), waitlist_entry_id: 'w1', event_type: 'expired' },
    ]);
    expect(next.rpcCalls).toEqual([
      ['list_waitlist_entries_missing_expiry_notice', { p_limit: 500 }],
      [
        'enqueue_waitlist_notification_event',
        { p_waitlist_entry_id: 'w1', p_event_type: 'expired' },
      ],
    ]);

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

  it('an offer already notified is not queued again', async () => {
    const w = world(['w1'], [{ id: 'e1', waitlist_entry_id: 'w1', event_type: 'expired' }]);
    const errors: string[] = [];
    expect(await queueMissedExpiryNotices(w.supabase, errors)).toEqual([]);
    expect(w.rpcCalls.map(([fn]) => fn)).toEqual(['list_waitlist_entries_missing_expiry_notice']);
    expect(errors).toEqual([]);
  });

  it('a read error is reported once and nothing is queued', async () => {
    const w = world(['w1'], [], new Set(), 'statement timeout');
    const errors: string[] = [];
    expect(await queueMissedExpiryNotices(w.supabase, errors)).toEqual([]);
    expect(errors).toEqual(['Fetch expiry notices: statement timeout']);
    expect(w.rpcCalls).toHaveLength(1);
  });
});
