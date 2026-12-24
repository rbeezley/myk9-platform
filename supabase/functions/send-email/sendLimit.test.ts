// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { claimSendSlot, SEND_LIMIT, type SendLimitClient } from './sendLimit';

function limiter(options: { count?: number; insertError?: unknown; countError?: unknown }) {
  const insert = vi.fn(async () => ({ error: options.insertError ?? null }));
  const gte = vi.fn(async () => ({
    count: options.count ?? 1,
    error: options.countError ?? null,
  }));
  const eq = vi.fn(() => ({ gte }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ insert, select }));
  return { client: { from } as unknown as SendLimitClient, from, insert, select, eq, gte };
}

const now = new Date('2026-12-24T12:00:00.000Z');

describe('send-email per-user limit', () => {
  it('records the send under the caller, then counts that caller over the last hour', async () => {
    const fake = limiter({ count: 1 });

    await claimSendSlot({ supabase: fake.client, userId: 'user-1', now });

    expect(fake.from).toHaveBeenCalledWith('login_attempts');
    expect(fake.insert).toHaveBeenCalledWith({ ip_address: 'send-email:user-1', success: true });
    expect(fake.eq).toHaveBeenCalledWith('ip_address', 'send-email:user-1');
    expect(fake.gte).toHaveBeenCalledWith('created_at', '2026-12-24T11:00:00.000Z');
    expect(fake.insert.mock.invocationCallOrder[0]).toBeLessThan(
      fake.select.mock.invocationCallOrder[0]!
    );
  });

  it('allows the send that reaches the cap', async () => {
    const fake = limiter({ count: SEND_LIMIT });

    await expect(
      claimSendSlot({ supabase: fake.client, userId: 'user-1', now })
    ).resolves.toBeUndefined();
  });

  it('refuses the send above the cap', async () => {
    const fake = limiter({ count: SEND_LIMIT + 1 });

    await expect(
      claimSendSlot({ supabase: fake.client, userId: 'user-1', now })
    ).rejects.toMatchObject({ status: 429, code: 'rate_limited' });
  });

  it.each([{ insertError: { code: 'x' } }, { countError: { code: 'x' } }])(
    'lets the send through when the limiter cannot be read or written: %o',
    async failure => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      const fake = limiter({ count: SEND_LIMIT + 1, ...failure });

      await expect(
        claimSendSlot({ supabase: fake.client, userId: 'user-1', now })
      ).resolves.toBeUndefined();
      expect(log).toHaveBeenCalled();
      log.mockRestore();
    }
  );
});
