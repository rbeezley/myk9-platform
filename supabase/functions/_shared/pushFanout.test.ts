// @vitest-environment node
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';
import { describe, expect, it, vi } from 'vitest';

import { AUDIENCE_RESOLUTION_ERROR } from './fanoutErrors.ts';
import {
  isTruncatedPushBatch,
  loadPushSubscriptions,
  PUSH_SEND_CONCURRENCY,
  PUSH_SEND_TIMEOUT_MS,
  PUSH_SUBSCRIPTION_CHUNK_SIZE,
  sendWebPushBatch,
  type PushSubscriptionRow,
} from './pushFanout.ts';

const sub = (userId: string, device: string): PushSubscriptionRow => ({
  user_id: userId,
  endpoint: `https://fcm.googleapis.com/fcm/send/${userId}/${device}`,
  p256dh: 'p256dh',
  auth: 'auth',
});

/** A push_subscriptions-only fake that records every read and delete. */
function fakeSupabase(options: { rows?: PushSubscriptionRow[]; failChunk?: number } = {}) {
  const rows = options.rows ?? [];
  const reads: string[][] = [];
  const deletes: string[][] = [];
  const client = {
    from(table: string) {
      expect(table).toBe('push_subscriptions');
      return {
        select(columns: string) {
          expect(columns).toBe('user_id, endpoint, p256dh, auth');
          return {
            in(column: string, ids: string[]) {
              expect(column).toBe('user_id');
              const index = reads.push(ids) - 1;
              if (index === options.failChunk) {
                return Promise.resolve({ data: null, error: { message: 'boom' } });
              }
              return Promise.resolve({
                data: rows.filter(row => ids.includes(row.user_id)),
                error: null,
              });
            },
          };
        },
        delete() {
          return {
            in(column: string, endpoints: string[]) {
              expect(column).toBe('endpoint');
              deletes.push(endpoints);
              return Promise.resolve({ error: null });
            },
          };
        },
      };
    },
  };
  return { client: client as unknown as SupabaseClient, reads, deletes };
}

describe('loadPushSubscriptions', () => {
  it('chunks user ids into one .in() read per chunk and merges the rows', async () => {
    const ids = Array.from({ length: 5 }, (_, i) => `u${i}`);
    const { client, reads } = fakeSupabase({ rows: ids.map(id => sub(id, 'a')) });

    const rows = await loadPushSubscriptions(client, ids, { chunkSize: 2 });

    expect(reads).toEqual([['u0', 'u1'], ['u2', 'u3'], ['u4']]);
    expect(rows.map(row => row.user_id).sort()).toEqual(ids);
  });

  it('uses the shared chunk size by default', async () => {
    const ids = Array.from({ length: PUSH_SUBSCRIPTION_CHUNK_SIZE + 1 }, (_, i) => `u${i}`);
    const { client, reads } = fakeSupabase();

    await loadPushSubscriptions(client, ids);

    expect(reads.map(chunk => chunk.length)).toEqual([PUSH_SUBSCRIPTION_CHUNK_SIZE, 1]);
  });

  it('issues no read for an empty audience', async () => {
    const { client, reads } = fakeSupabase();
    expect(await loadPushSubscriptions(client, [])).toEqual([]);
    expect(reads).toEqual([]);
  });

  it('fails closed when any chunk errors', async () => {
    const { client } = fakeSupabase({ failChunk: 1 });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(loadPushSubscriptions(client, ['a', 'b', 'c'], { chunkSize: 1 })).rejects.toThrow(
      AUDIENCE_RESOLUTION_ERROR
    );
  });
});

describe('sendWebPushBatch', () => {
  it('sends to every device of a user with no dedupe', async () => {
    const { client } = fakeSupabase();
    const webpush = { sendNotification: vi.fn().mockResolvedValue({}) };
    const subs = [sub('u1', 'phone'), sub('u1', 'pwa'), sub('u2', 'phone')];
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const result = await sendWebPushBatch(webpush, client, subs, '{"x":1}', { label: 't' });

    expect(webpush.sendNotification).toHaveBeenCalledTimes(3);
    expect(webpush.sendNotification).toHaveBeenCalledWith(
      {
        endpoint: 'https://fcm.googleapis.com/fcm/send/u1/pwa',
        keys: { p256dh: 'p256dh', auth: 'auth' },
      },
      '{"x":1}',
      { timeout: PUSH_SEND_TIMEOUT_MS }
    );
    expect(result).toEqual({ sent: 3, failed: 0, expired: 0, skipped: 0, truncated: 0 });
  });

  // MYK9-3856: a ring alert the push service cannot deliver soon is not worth delivering later.
  it('passes a TTL to the push service only when the caller sets one', async () => {
    const { client } = fakeSupabase();
    const webpush = { sendNotification: vi.fn().mockResolvedValue({}) };
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await sendWebPushBatch(webpush, client, [sub('u1', 'phone')], 'p', {
      label: 't',
      ttlSeconds: 300,
    });

    expect(webpush.sendNotification).toHaveBeenCalledWith(expect.anything(), 'p', {
      timeout: PUSH_SEND_TIMEOUT_MS,
      TTL: 300,
    });
  });

  it('makes no request to a non-push host, counts it failed, keeps the row and logs the host only', async () => {
    const { client, deletes } = fakeSupabase();
    const webpush = { sendNotification: vi.fn().mockResolvedValue({}) };
    const refused = {
      ...sub('u1', 'evil'),
      endpoint: 'https://internal.evil.test/hook?token=sekret',
    };
    const subs = [refused, sub('u2', 'ok')];
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const result = await sendWebPushBatch(webpush, client, subs, 'p', { label: 't' });

    expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
    expect(webpush.sendNotification).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: 'https://fcm.googleapis.com/fcm/send/u2/ok' }),
      'p',
      { timeout: PUSH_SEND_TIMEOUT_MS }
    );
    expect(result).toEqual({ sent: 1, failed: 1, expired: 0, skipped: 0, truncated: 0 });
    expect(isTruncatedPushBatch(result, subs.length)).toBe(false);
    expect(deletes).toEqual([]);
    const logged = JSON.stringify(errorLog.mock.calls);
    expect(logged).toContain('internal.evil.test');
    expect(logged).not.toContain('sekret');
  });

  it('deletes 404/410 endpoints in one query and keeps transient failures', async () => {
    const { client, deletes } = fakeSupabase();
    const errors: Record<string, number> = {
      'https://fcm.googleapis.com/fcm/send/u1/gone': 410,
      'https://fcm.googleapis.com/fcm/send/u2/missing': 404,
      'https://fcm.googleapis.com/fcm/send/u3/flaky': 500,
    };
    const webpush = {
      sendNotification: vi.fn(async (s: { endpoint: string }) => {
        const statusCode = errors[s.endpoint];
        if (statusCode) throw Object.assign(new Error('rejected'), { statusCode });
      }),
    };
    const subs = [sub('u1', 'gone'), sub('u2', 'missing'), sub('u3', 'flaky'), sub('u4', 'ok')];
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const result = await sendWebPushBatch(webpush, client, subs, 'p', { label: 't' });

    expect(deletes).toHaveLength(1);
    expect([...deletes[0]].sort()).toEqual([
      'https://fcm.googleapis.com/fcm/send/u1/gone',
      'https://fcm.googleapis.com/fcm/send/u2/missing',
    ]);
    expect(result).toEqual({ sent: 1, failed: 3, expired: 2, skipped: 0, truncated: 0 });
  });

  it('counts a recipient whose payload throws as failed and still sends to the rest', async () => {
    const { client, deletes } = fakeSupabase();
    const webpush = {
      sendNotification: vi.fn(async (s: { endpoint: string }) => {
        if (s.endpoint.endsWith('/gone')) throw Object.assign(new Error('x'), { statusCode: 410 });
      }),
    };
    const subs = [sub('u1', 'a'), sub('u2', 'gone'), sub('u3', 'a')];
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const result = await sendWebPushBatch(
      webpush,
      client,
      subs,
      userId => {
        if (userId === 'u1') throw new Error('bad payload');
        return 'p';
      },
      { label: 't' }
    );

    expect(result).toEqual({ sent: 1, failed: 2, expired: 1, skipped: 0, truncated: 0 });
    expect(deletes).toHaveLength(1);
  });

  it('does not issue a delete when nothing expired', async () => {
    const { client, deletes } = fakeSupabase();
    const webpush = { sendNotification: vi.fn().mockResolvedValue({}) };
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await sendWebPushBatch(webpush, client, [sub('u1', 'a')], 'p', { label: 't' });

    expect(deletes).toEqual([]);
  });

  it('resolves a per-recipient payload and skips users whose payload is null', async () => {
    const { client } = fakeSupabase();
    const webpush = { sendNotification: vi.fn().mockResolvedValue({}) };
    const subs = [sub('u1', 'a'), sub('u1', 'b'), sub('u2', 'a')];
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const result = await sendWebPushBatch(
      webpush,
      client,
      subs,
      userId => (userId === 'u1' ? `payload-for-${userId}` : null),
      { label: 't' }
    );

    expect(webpush.sendNotification).toHaveBeenCalledTimes(2);
    expect(webpush.sendNotification).toHaveBeenCalledWith(
      expect.anything(),
      'payload-for-u1',
      expect.anything()
    );
    expect(result).toEqual({ sent: 2, failed: 0, expired: 0, skipped: 1, truncated: 0 });
  });

  it('logs one summary line, or none when quiet', async () => {
    const { client } = fakeSupabase();
    const webpush = { sendNotification: vi.fn().mockResolvedValue({}) };
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await sendWebPushBatch(webpush, client, [sub('u1', 'a'), sub('u2', 'a')], 'p', {
      label: 'push-x',
    });
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(
        /^push-x: sent=2\/2 failed=0 expired=0 skipped=0 truncated=0 elapsedMs=\d+$/
      )
    );

    log.mockClear();
    await sendWebPushBatch(webpush, client, [sub('u1', 'a')], 'p', {
      label: 'push-x',
      quiet: true,
    });
    expect(log).not.toHaveBeenCalled();
  });
});

describe('sendWebPushBatch bounded fanout', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => sub(`u${i}`, 'a'));

  it('never exceeds the concurrency window and still sends to every subscription', async () => {
    const { client } = fakeSupabase();
    let inFlight = 0;
    let peak = 0;
    const webpush = {
      sendNotification: vi.fn(async () => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise(resolve => setTimeout(resolve, 0));
        inFlight--;
      }),
    };
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const result = await sendWebPushBatch(webpush, client, many(37), 'p', { label: 't' });

    expect(peak).toBe(PUSH_SEND_CONCURRENCY);
    expect(webpush.sendNotification).toHaveBeenCalledTimes(37);
    expect(result).toEqual({ sent: 37, failed: 0, expired: 0, skipped: 0, truncated: 0 });
  });

  it('stops starting sends at the deadline, reports truncated, and logs at error level', async () => {
    const { client } = fakeSupabase();
    let clock = 0;
    const webpush = {
      sendNotification: vi.fn(async () => {
        clock += 10;
      }),
    };
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const infoLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const result = await sendWebPushBatch(webpush, client, many(10), 'p', {
      label: 'trunc',
      concurrency: 1,
      deadlineMs: 30,
      now: () => clock,
    });

    expect(result).toEqual({ sent: 3, failed: 0, expired: 0, skipped: 0, truncated: 7 });
    expect(webpush.sendNotification).toHaveBeenCalledTimes(3);
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('trunc: sent=3/10'));
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('truncated=7 elapsedMs=30'));
    expect(infoLog).not.toHaveBeenCalled();
  });

  it('flags an incomplete batch even when truncated is zero', () => {
    expect(
      isTruncatedPushBatch({ sent: 1, failed: 0, expired: 0, skipped: 0, truncated: 0 }, 2)
    ).toBe(true);
    expect(
      isTruncatedPushBatch({ sent: 1, failed: 1, expired: 0, skipped: 0, truncated: 0 }, 2)
    ).toBe(false);
  });
});
