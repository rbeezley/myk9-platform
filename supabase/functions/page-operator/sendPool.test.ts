// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { buildPagePayload } from './pageMessage.ts';
import { SEND_CONCURRENCY, sendAll, type KeyedSubscription } from './sendPool.ts';

function keyed(count: number): KeyedSubscription[] {
  return Array.from({ length: count }, (_, i) => ({
    key: `k${i}`,
    sub: {
      user_id: 'admin-a',
      endpoint: `https://fcm.googleapis.com/fcm/send/${i}`,
      p256dh: 'p',
      auth: 'a',
    },
  }));
}

const payload = buildPagePayload({ mode: 'page', id: 'alert-1', kind: 'dispute' });

describe('sendAll', () => {
  it('keeps at most SEND_CONCURRENCY sends in flight and records every outcome', async () => {
    let inFlight = 0;
    let peak = 0;
    const result = await sendAll(
      {
        send: async () => {
          inFlight += 1;
          peak = Math.max(peak, inFlight);
          await new Promise(resolve => setTimeout(resolve, 1));
          inFlight -= 1;
        },
        deleteSubscriptions: async () => {},
        now: () => new Date(0),
      },
      keyed(12),
      payload,
      { at: 'at', deadline: 30_000 }
    );

    expect(SEND_CONCURRENCY).toBe(5);
    expect(peak).toBe(5);
    expect(Object.keys(result.endpoints)).toHaveLength(12);
    expect(Object.values(result.endpoints).every(o => o.status === 'accepted')).toBe(true);
    expect(result.notStarted).toBe(0);
  });

  it('starts no send after the deadline and records those devices as retryable', async () => {
    let clock = 0;
    const sent: string[] = [];
    const result = await sendAll(
      {
        send: async sub => {
          sent.push(sub.endpoint);
          clock = 31_000;
        },
        deleteSubscriptions: async () => {},
        now: () => new Date(clock),
      },
      keyed(8),
      payload,
      { at: 'at', deadline: 30_000 }
    );

    // The first send moved the clock past the deadline; no other send started.
    expect(sent).toHaveLength(1);
    expect(result.notStarted).toBe(7);
    expect(result.endpoints.k7).toEqual({
      user: 'admin-a',
      status: 'retryable',
      code: null,
      at: 'at',
    });
  });
});
