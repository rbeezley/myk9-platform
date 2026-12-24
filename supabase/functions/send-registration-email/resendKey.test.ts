import { describe, expect, it, vi } from 'vitest';

import { sendResendEmailWithRetry } from '../_shared/resendEmail.ts';
import { receiptIdempotencyKey } from './submissionReceipt.ts';

/** Resend's rule: a key it has seen is answered again without sending another email. */
function resendStub(failFirst = false) {
  const delivered: string[] = [];
  let calls = 0;
  const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
    if (failFirst && calls++ === 0) return new Response(null, { status: 500 });
    const key = new Headers(init?.headers).get('Idempotency-Key')!;
    if (!delivered.includes(key)) delivered.push(key);
    return new Response('{"id":"m"}', { status: 200 });
  }) as unknown as typeof fetch;
  return { delivered, fetchImpl };
}

async function resend(fetchImpl: typeof fetch) {
  return sendResendEmailWithRetry(
    {
      method: 'POST',
      headers: { 'Idempotency-Key': await receiptIdempotencyKey('reg-1', null) },
      body: '{}',
    },
    { fetchImpl, sleep: async () => {}, onRetry: () => {} }
  );
}

describe('receipt idempotency key', () => {
  it('sends a second email for a second manual resend', async () => {
    const stub = resendStub();
    await resend(stub.fetchImpl);
    await resend(stub.fetchImpl);
    expect(stub.delivered).toHaveLength(2);
  });

  it('sends one email when one request is retried', async () => {
    const stub = resendStub(true);
    await resend(stub.fetchImpl);
    expect(stub.fetchImpl).toHaveBeenCalledTimes(2);
    expect(stub.delivered).toHaveLength(1);
  });

  it('keeps one key for the same claimed submission', async () => {
    const first = await receiptIdempotencyKey('reg-1', ['b', 'a']);
    expect(await receiptIdempotencyKey('reg-1', ['a', 'b'])).toBe(first);
  });
});
