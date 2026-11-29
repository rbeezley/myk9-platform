import { describe, expect, it, vi } from 'vitest';
import type { DbError, ShowMoneyLockClient } from '../_shared/showMoneyLock';
import {
  PAYMENT_LINK_IN_PROGRESS_MESSAGE,
  PAYMENT_LINK_LOCK_FAILED_MESSAGE,
  PAYMENT_LINK_LOCK_TTL_MS,
  withShowLinkLock,
} from './showLinkLock';

interface LockRow {
  show_id: string;
  lock_id: string;
  holder: string;
  expires_at: string;
}

/** In-memory show_money_locks: primary key on show_id, as the table has. */
function fakeLockTable(options: { insertError?: DbError; deleteError?: DbError } = {}) {
  const rows = new Map<string, LockRow>();
  const client: ShowMoneyLockClient = {
    from: () => ({
      insert: values => ({
        select: () => ({
          single: async () => {
            if (options.insertError) return { error: options.insertError };
            const row = values as unknown as LockRow;
            if (rows.has(row.show_id)) return { error: { code: '23505', message: 'duplicate' } };
            rows.set(row.show_id, row);
            return { error: null };
          },
        }),
      }),
      update: values => ({
        eq: (_column, showId) => ({
          lt: (_ltColumn, nowIso) => ({
            select: async () => {
              const current = rows.get(showId as string);
              if (!current || current.expires_at >= (nowIso as string)) {
                return { data: [], error: null };
              }
              rows.set(showId as string, values as unknown as LockRow);
              return { data: [values], error: null };
            },
          }),
        }),
      }),
      delete: () => ({
        eq: (_column, showId) => ({
          eq: async (_lockColumn, lockId) => {
            if (options.deleteError) return { error: options.deleteError };
            if (rows.get(showId as string)?.lock_id === lockId) rows.delete(showId as string);
            return { error: null };
          },
        }),
      }),
    }),
  };
  return { client, rows };
}

function deferred() {
  let resolve: () => void = () => {};
  const promise = new Promise<void>(r => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('withShowLinkLock', () => {
  it('lets only one of two concurrent requests for a show create a link', async () => {
    const table = fakeLockTable();
    const createLink = vi.fn(async () => 'cs_link');
    const firstMayFinish = deferred();

    const first = withShowLinkLock(table.client, 'show-1', async () => {
      await firstMayFinish.promise;
      return createLink();
    });
    // The first request holds the lock while it talks to Stripe.
    await vi.waitFor(() => expect(table.rows.has('show-1')).toBe(true));

    const second = await withShowLinkLock(table.client, 'show-1', createLink);
    firstMayFinish.resolve();

    expect(second).toEqual({
      ok: false,
      refusal: { status: 409, error: PAYMENT_LINK_IN_PROGRESS_MESSAGE },
    });
    expect(await first).toEqual({ ok: true, value: 'cs_link' });
    expect(createLink).toHaveBeenCalledTimes(1);
  });

  it('releases the lock after the link is made, so the next request goes through', async () => {
    const table = fakeLockTable();

    await withShowLinkLock(table.client, 'show-1', async () => 'cs_first');
    const next = await withShowLinkLock(table.client, 'show-1', async () => 'cs_second');

    expect(next).toEqual({ ok: true, value: 'cs_second' });
    expect(table.rows.size).toBe(0);
  });

  it('releases the lock when the work throws', async () => {
    const table = fakeLockTable();

    await expect(
      withShowLinkLock(table.client, 'show-1', async () => {
        throw new Error('stripe down');
      })
    ).rejects.toThrow('stripe down');

    expect(table.rows.size).toBe(0);
  });

  it('keeps the made link and logs when the lock cannot be released', async () => {
    const table = fakeLockTable({ deleteError: { code: '08006', message: 'connection reset' } });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await withShowLinkLock(table.client, 'show-1', async () => 'cs_link');

    expect(result).toEqual({ ok: true, value: 'cs_link' });
    expect(logged).toHaveBeenCalledWith(
      expect.stringContaining('Could not release the money lock for show show-1 (08006)')
    );
    logged.mockRestore();
  });

  it('holds the lock past the edge wall clock under the stripe-payment-link name', async () => {
    const table = fakeLockTable();
    const before = Date.now();

    await withShowLinkLock(table.client, 'show-1', async () => {
      const row = table.rows.get('show-1');
      expect(row?.holder).toBe('stripe-payment-link');
      const ttl = Date.parse(row?.expires_at ?? '') - before;
      expect(ttl).toBeGreaterThanOrEqual(PAYMENT_LINK_LOCK_TTL_MS - 1000);
      expect(ttl).toBeLessThanOrEqual(PAYMENT_LINK_LOCK_TTL_MS + 1000);
    });
    // Supabase edge functions stop at 400 s; a shorter TTL could be stolen mid-flight.
    expect(PAYMENT_LINK_LOCK_TTL_MS).toBeGreaterThan(400 * 1000);
  });

  it('does not lock other shows', async () => {
    const table = fakeLockTable();
    const firstMayFinish = deferred();
    const first = withShowLinkLock(table.client, 'show-1', () => firstMayFinish.promise);
    await vi.waitFor(() => expect(table.rows.has('show-1')).toBe(true));

    const other = await withShowLinkLock(table.client, 'show-2', async () => 'cs_other');
    firstMayFinish.resolve();
    await first;

    expect(other).toEqual({ ok: true, value: 'cs_other' });
  });

  it('refuses with 500 and never runs the work when the lock cannot be read', async () => {
    const table = fakeLockTable({ insertError: { code: '57014', message: 'timeout' } });
    const work = vi.fn(async () => 'cs_link');

    const result = await withShowLinkLock(table.client, 'show-1', work);

    expect(result).toEqual({
      ok: false,
      refusal: { status: 500, error: PAYMENT_LINK_LOCK_FAILED_MESSAGE },
    });
    expect(work).not.toHaveBeenCalled();
  });
});
