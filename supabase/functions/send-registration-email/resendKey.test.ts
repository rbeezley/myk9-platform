import { describe, expect, it, vi } from 'vitest';

import { sendResendEmailWithRetry } from '../_shared/resendEmail.ts';
import {
  receiptIdempotencyKey,
  wasSentRecently,
  type RecentSendClient,
} from './submissionReceipt.ts';

const NOW = Date.UTC(2026, 11, 24, 12, 0, 0);

/** Resend's rule: a key it has seen is answered again without sending another email. */
function resendStub(failFirst = false) {
  const keys: string[] = [];
  const delivered = new Set<string>();
  const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const key = new Headers(init?.headers).get('Idempotency-Key')!;
    keys.push(key);
    if (failFirst && keys.length === 1) return new Response(null, { status: 500 });
    delivered.add(key);
    return new Response('{"id":"m"}', { status: 200 });
  }) as unknown as typeof fetch;
  return { keys, delivered, fetchImpl };
}

async function resend(fetchImpl: typeof fetch, nowMs: number) {
  return sendResendEmailWithRetry(
    {
      method: 'POST',
      headers: { 'Idempotency-Key': await receiptIdempotencyKey('reg-1', null, nowMs) },
      body: '{}',
    },
    { fetchImpl, sleep: async () => {}, onRetry: () => {} }
  );
}

describe('receipt idempotency key', () => {
  it('sends a second email for a resend more than a minute later', async () => {
    const stub = resendStub();
    await resend(stub.fetchImpl, NOW);
    await resend(stub.fetchImpl, NOW + 61_000);
    expect(stub.delivered.size).toBe(2);
  });

  it('sends one email when two requests race in the same minute', async () => {
    const stub = resendStub();
    await resend(stub.fetchImpl, NOW);
    await resend(stub.fetchImpl, NOW + 1_000);
    expect(stub.delivered.size).toBe(1);
  });

  it('retries one request under the same key', async () => {
    const stub = resendStub(true);
    await resend(stub.fetchImpl, NOW);
    expect(stub.keys).toHaveLength(2);
    expect(stub.keys[1]).toBe(stub.keys[0]);
    expect(stub.delivered.size).toBe(1);
  });

  it('keeps one key for the same claimed submission', async () => {
    const first = await receiptIdempotencyKey('reg-1', ['b', 'a'], NOW);
    expect(await receiptIdempotencyKey('reg-1', ['a', 'b'], NOW + 61_000)).toBe(first);
  });
});

describe('wasSentRecently', () => {
  function client(result: {
    data: Array<{ id: string }> | null;
    error: { message: string } | null;
  }) {
    const limit = vi.fn().mockResolvedValue(result);
    const gt = vi.fn(() => ({ limit }));
    const statuses = vi.fn(() => ({ gt }));
    const query = { eq: () => ({ eq: () => ({ in: statuses }) }) };
    return { db: { from: () => ({ select: () => query }) } as RecentSendClient, statuses, gt };
  }

  it('counts only emails that went out in the last minute', async () => {
    const stub = client({ data: [{ id: 'log-1' }], error: null });
    expect(await wasSentRecently(stub.db, 'reg-1', NOW)).toBe(true);
    expect(stub.statuses).toHaveBeenCalledWith('status', ['sent', 'delivered']);
    expect(stub.gt).toHaveBeenCalledWith('created_at', '2026-12-24T11:59:00.000Z');
  });

  it('allows a resend with no recent email', async () => {
    const stub = client({ data: [], error: null });
    expect(await wasSentRecently(stub.db, 'reg-1', NOW)).toBe(false);
  });

  it('refuses to guess when the history cannot be read', async () => {
    const stub = client({ data: null, error: { message: 'down' } });
    await expect(wasSentRecently(stub.db, 'reg-1', NOW)).rejects.toThrow('down');
  });
});
