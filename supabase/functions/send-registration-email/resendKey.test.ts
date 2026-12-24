import { describe, expect, it, vi } from 'vitest';

import { sendResendEmailWithRetry } from '../_shared/resendEmail.ts';
import { planManualResend, type SendHistoryClient, type SendHistoryRow } from './manualResend.ts';

const NOW = Date.UTC(2026, 11, 24, 12, 0, 0);

function history(rows: SendHistoryRow[], error: { message: string } | null = null) {
  const limit = vi.fn().mockResolvedValue({ data: error ? null : rows, error });
  const order = vi.fn(() => ({ limit }));
  const query = { eq: () => ({ eq: () => ({ order }) }) };
  return { from: () => ({ select: () => query }) } as SendHistoryClient;
}

const row = (id: string, status: string, ageMs: number): SendHistoryRow => ({
  id,
  status,
  created_at: new Date(NOW - ageMs).toISOString(),
});

async function keyFor(rows: SendHistoryRow[]) {
  const plan = await planManualResend(history(rows), 'reg-1', NOW);
  if (plan.recentlySent) throw new Error('refused');
  return plan.idempotencyKey;
}

describe('planManualResend', () => {
  it('refuses a resend within a minute of a sent email', async () => {
    const rows = [row('b', 'failed', 1_000), row('a', 'delivered', 59_000)];
    expect(await planManualResend(history(rows), 'reg-1', NOW)).toEqual({ recentlySent: true });
  });

  it('gives a later resend a key the earlier one did not use', async () => {
    const first = await keyFor([]);
    const second = await keyFor([row('a', 'sent', 61_000)]);
    const third = await keyFor([row('b', 'sent', 61_000), row('a', 'sent', 200_000)]);
    expect(new Set([first, second, third]).size).toBe(3);
  });

  it('sends again at once after a bounce, under a new key', async () => {
    const before = await keyFor([]);
    expect(await keyFor([row('a', 'bounced', 1_000)])).not.toBe(before);
  });

  it('gives requests that see the same history one key, across a minute boundary too', async () => {
    const rows = [row('a', 'sent', 61_000)];
    const early = await planManualResend(history(rows), 'reg-1', NOW - 1);
    const late = await planManualResend(history(rows), 'reg-1', NOW + 60_000);
    expect(early).toEqual(late);
  });

  it('refuses to guess when the history cannot be read', async () => {
    await expect(planManualResend(history([], { message: 'down' }), 'reg-1', NOW)).rejects.toThrow(
      'down'
    );
  });

  it('retries one request under the same key', async () => {
    const keys: string[] = [];
    const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
      keys.push(new Headers(init?.headers).get('Idempotency-Key')!);
      return new Response('{}', { status: keys.length === 1 ? 500 : 200 });
    }) as unknown as typeof fetch;

    await sendResendEmailWithRetry(
      { method: 'POST', headers: { 'Idempotency-Key': await keyFor([]) }, body: '{}' },
      { fetchImpl, sleep: async () => {}, onRetry: () => {} }
    );

    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });
});
