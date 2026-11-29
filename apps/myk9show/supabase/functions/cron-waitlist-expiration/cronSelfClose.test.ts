// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  dedupeKeyPrefixPattern,
  resolveOperatorAlertsWith,
  type AlertMatch,
  type AlertResolveStore,
  type OpenAlertRow,
} from '../_shared/alertResolve';
import type { AlertRowOptions, AlertDeliveryOptions } from '../_shared/alertAdminCore';
import { runMonitoredWaitlistCron } from './cronOutcome';
import { plainWaitlistFailure } from './cronFailureCopy';

interface StoredAlert {
  id: string;
  source: string;
  title: string;
  dedupeKey: string | null;
  detail: Record<string, unknown>;
  resolvedAt: string | null;
}

// An in-memory operator_alerts table that filters the way alertAdmin.ts does:
// unresolved rows of one source, matched by exact key or LIKE prefix.
function world(seed: StoredAlert[] = []) {
  const rows = [...seed];
  const store: AlertResolveStore = {
    findOpen: async (source, match: AlertMatch) =>
      rows.filter(
        r =>
          r.source === source &&
          r.resolvedAt === null &&
          r.dedupeKey !== null &&
          ('dedupeKey' in match
            ? r.dedupeKey === match.dedupeKey
            : r.dedupeKey.startsWith(match.dedupeKeyPrefix))
      ),
    resolve: async (id, resolvedAt, detail) => {
      const row = rows.find(r => r.id === id && r.resolvedAt === null);
      if (!row) return false;
      row.resolvedAt = resolvedAt;
      row.detail = detail;
      return true;
    },
  };
  const alert = vi.fn(
    async (subject: string, _html: string, options: AlertRowOptions & AlertDeliveryOptions) => {
      // The (source, dedupe_key) partial unique index: an open twin keeps its row.
      const twin = rows.find(
        r =>
          r.source === options.source && r.dedupeKey === options.dedupeKey && r.resolvedAt === null
      );
      if (twin) return;
      rows.push({
        id: `alert-${rows.length + 1}`,
        source: options.source ?? 'unspecified',
        title: subject,
        dedupeKey: options.dedupeKey ?? null,
        detail: options.detail ?? {},
        resolvedAt: null,
      });
    }
  );
  const resolveAlerts = vi.fn(
    async (
      source: string,
      match: AlertMatch,
      note: string,
      only?: (row: OpenAlertRow) => boolean
    ) =>
      resolveOperatorAlertsWith(store, {
        source,
        match,
        note,
        now: new Date('2026-10-21T09:30:00.000Z'),
        ...(only ? { only } : {}),
      })
  );
  return { rows, alert, resolveAlerts };
}

const base = {
  client: null,
  logger: { warn: vi.fn(), error: vi.fn() },
};

const other = (over: Partial<StoredAlert>): StoredAlert => ({
  id: 'other',
  source: 'cron-stripe-fee-backfill',
  title: 'Stripe fee backfill failed',
  dedupeKey: 'waitlist-expiration:2026-10-20T09:00:00.000Z',
  detail: {},
  resolvedAt: null,
  ...over,
});

describe('waitlist cron alert closes itself', () => {
  it('a failure then a success resolves the alert with a note saying when', async () => {
    const w = world();
    await runMonitoredWaitlistCron({
      ...base,
      alert: w.alert,
      resolveAlerts: w.resolveAlerts,
      now: () => new Date('2026-10-20T09:00:00Z'),
      work: async () => ({ errors: ['Offer step: canceling statement due to statement timeout'] }),
    });
    expect(w.rows).toHaveLength(1);
    expect(w.rows[0].resolvedAt).toBeNull();

    await runMonitoredWaitlistCron({
      ...base,
      alert: w.alert,
      resolveAlerts: w.resolveAlerts,
      now: () => new Date('2026-10-20T09:15:00Z'),
      work: async () => ({ errors: [], notificationErrors: ['Email provider 503'] }),
    });

    expect(w.resolveAlerts).toHaveBeenCalledWith(
      'cron-waitlist-expiration',
      { dedupeKeyPrefix: 'waitlist-expiration:' },
      'Closed on its own: the next waitlist expiry run succeeded at 2026-10-20T09:15:00.000Z.',
      expect.any(Function)
    );
    expect(w.rows[0].resolvedAt).toBe('2026-10-21T09:30:00.000Z');
    expect(w.rows[0].detail.resolution_note).toBe(
      'Closed on its own: the next waitlist expiry run succeeded at 2026-10-20T09:15:00.000Z.'
    );
  });

  it('a success with no open alert resolves nothing', async () => {
    const w = world();
    const response = await runMonitoredWaitlistCron({
      ...base,
      alert: w.alert,
      resolveAlerts: w.resolveAlerts,
      work: async () => ({ errors: [] }),
    });
    expect(response.status).toBe(200);
    expect(w.rows).toEqual([]);
    await expect(w.resolveAlerts.mock.results[0].value).resolves.toBe(0);
  });

  it('leaves another job and other waitlist alert kinds untouched', async () => {
    const w = world([
      other({ id: 'fee', dedupeKey: 'stripe-fee-backfill:2026-10-20' }),
      other({ id: 'same-key-other-job' }),
      other({ id: 'other-waitlist-kind', source: 'cron-waitlist-expiration', dedupeKey: 'x:1' }),
    ]);
    await runMonitoredWaitlistCron({
      ...base,
      alert: w.alert,
      resolveAlerts: w.resolveAlerts,
      work: async () => ({ errors: [] }),
    });
    expect(w.rows.map(r => r.resolvedAt)).toEqual([null, null, null]);
  });

  describe('an exhibitor notice that was not sent', () => {
    const at = (time: string) => ({ now: () => new Date(`2026-10-20T${time}Z`) });
    const failing = (w: ReturnType<typeof world>, time: string, errors: string[]) =>
      runMonitoredWaitlistCron({
        ...base,
        alert: w.alert,
        resolveAlerts: w.resolveAlerts,
        ...at(time),
        work: async () => ({ errors }),
      });
    const missed = (w: ReturnType<typeof world>) =>
      w.rows.filter(r => r.title === 'Waitlist expiry notice not sent');

    it('raises one alert per entry with the right certainty', async () => {
      const w = world();
      await failing(w, '09:00:00', [
        'Expiry notice w-1: enqueue failed',
        'Process w-2: network down',
        'Expiry notice w-3: enqueue failed',
        'Offer step: x',
      ]);
      expect(missed(w).map(r => [r.source, r.dedupeKey, r.detail])).toEqual([
        [
          'cron-waitlist-expiration',
          'waitlist-notice-missed:w-1',
          {
            message:
              'The expiry notice for waitlist entry w-1 was not sent. Tell the exhibitor yourself, then resolve this alert.',
          },
        ],
        [
          'cron-waitlist-expiration',
          'waitlist-notice-missed:w-2',
          {
            message:
              'The expiry notice for waitlist entry w-2 may not have been sent. Check with the exhibitor, then resolve this alert.',
          },
        ],
        [
          'cron-waitlist-expiration',
          'waitlist-notice-missed:w-3',
          {
            message:
              'The expiry notice for waitlist entry w-3 was not sent. Tell the exhibitor yourself, then resolve this alert.',
          },
        ],
      ]);
      const run = w.rows.find(r => r.title === 'Waitlist expiration cron failed');
      expect(run?.detail).toEqual({
        message:
          'The waitlist expiry job failed while offering open spots. 3 exhibitor notices need follow-up; see the separate alerts.',
      });
      expect(JSON.stringify(w.rows)).not.toContain('true');
    });

    it('a good run closes the run alert and leaves every missed-notice alert open', async () => {
      const w = world();
      await failing(w, '09:00:00', [
        'Expiry notice w-1: enqueue failed',
        'Process w-2: network down',
        'Expiry notice w-3: enqueue failed',
      ]);
      await failing(w, '09:15:00', []);
      expect(missed(w).map(r => r.resolvedAt)).toEqual([null, null, null]);
      expect(w.rows.find(r => r.title === 'Waitlist expiration cron failed')?.resolvedAt).not.toBe(
        null
      );
    });

    it('a retry in the same window that fails a new entry adds that entry alert', async () => {
      const w = world();
      await failing(w, '09:00:00', ['Expiry notice w-1: enqueue failed']);
      await failing(w, '09:05:00', [
        'Expiry notice w-1: enqueue failed',
        'Expiry notice w-4: enqueue failed',
      ]);
      expect(missed(w).map(r => r.dedupeKey)).toEqual([
        'waitlist-notice-missed:w-1',
        'waitlist-notice-missed:w-4',
      ]);
    });

    it('confirmed wins when one entry has both kinds of error', async () => {
      const w = world();
      await failing(w, '09:00:00', ['Process w-1: x', 'Expiry notice w-1: enqueue failed']);
      expect(missed(w)).toHaveLength(1);
      expect(missed(w)[0].detail.message).toContain('was not sent');
    });

    it('a failure raising one alert does not stop the others or fail the run', async () => {
      const w = world();
      w.alert.mockImplementationOnce(async () => {}); // the run alert
      w.alert.mockImplementationOnce(async () => {
        throw new Error('insert down');
      });
      const response = await failing(w, '09:00:00', [
        'Expiry notice w-1: enqueue failed',
        'Expiry notice w-2: enqueue failed',
      ]);
      expect(response.status).toBe(500);
      expect(missed(w).map(r => r.dedupeKey)).toEqual(['waitlist-notice-missed:w-2']);
    });
  });

  it('closes a legacy run alert only when it holds no unsent-notice error', async () => {
    const legacy = (id: string, errors: string[]) =>
      other({
        id,
        source: 'cron-waitlist-expiration',
        dedupeKey: `waitlist-expiration:${id}`,
        detail: { errors },
      });
    const w = world([
      legacy('notice', ['Offer step: x', 'Expiry notice x: enqueue failed']),
      legacy('process', ['Process x: boom']),
      legacy('offer', ['Offer step: canceling statement due to statement timeout']),
    ]);
    await runMonitoredWaitlistCron({
      ...base,
      alert: w.alert,
      resolveAlerts: w.resolveAlerts,
      work: async () => ({ errors: [] }),
    });
    expect(w.rows.map(r => [r.id, r.resolvedAt === null])).toEqual([
      ['notice', true],
      ['process', true],
      ['offer', false],
    ]);
  });

  it.each(['Fetch expired: boom', 'Offer step: statement timeout', 'Expire w-1: failed'])(
    'a retried failure (%s) still closes after a good run',
    async raw => {
      const w = world();
      await runMonitoredWaitlistCron({
        ...base,
        alert: w.alert,
        resolveAlerts: w.resolveAlerts,
        now: () => new Date('2026-10-20T09:00:00Z'),
        work: async () => ({ errors: [raw] }),
      });
      await runMonitoredWaitlistCron({
        ...base,
        alert: w.alert,
        resolveAlerts: w.resolveAlerts,
        now: () => new Date('2026-10-20T09:15:00Z'),
        work: async () => ({ errors: [] }),
      });
      expect(w.rows[0].resolvedAt).not.toBeNull();
    }
  );

  it('a failed run never resolves anything', async () => {
    const w = world();
    await runMonitoredWaitlistCron({
      ...base,
      alert: w.alert,
      resolveAlerts: w.resolveAlerts,
      work: async () => ({ errors: ['boom'] }),
    });
    expect(w.resolveAlerts).not.toHaveBeenCalled();
  });

  it('a resolve that throws does not turn a good run into a failure', async () => {
    const response = await runMonitoredWaitlistCron({
      ...base,
      alert: vi.fn(),
      resolveAlerts: async () => {
        throw new Error('db down');
      },
      work: async () => ({ errors: [] }),
    });
    expect(response.status).toBe(200);
  });

  it('the LIKE pattern for the prefix stays a plain prefix', () => {
    expect(dedupeKeyPrefixPattern('waitlist-expiration:')).toBe('waitlist-expiration:%');
  });
});

describe('waitlist cron failure alert says what failed in plain words', () => {
  it('names the step and the timeout, with no raw error array', async () => {
    const w = world();
    await runMonitoredWaitlistCron({
      ...base,
      alert: w.alert,
      work: async () => ({
        errors: ['Offer step: canceling statement due to statement timeout'],
      }),
    });
    const [, html, options] = w.alert.mock.calls[0];
    expect(options.detail).toEqual({
      message: 'The waitlist expiry job timed out while offering open spots.',
    });
    expect(html).toBe('<p>The waitlist expiry job timed out while offering open spots.</p>');
    expect(JSON.stringify(options.detail)).not.toContain('errors');
  });

  it.each([
    ['Fetch expired: boom', 'The waitlist expiry job failed while looking for expired offers.'],
    ['Expire o1: failed', 'The waitlist expiry job failed while expiring an offer.'],
    [
      'Process o1: x',
      'The waitlist expiry job failed. 1 exhibitor notice needs follow-up; see the separate alert.',
    ],
    [
      'Expiry notice o1: enqueue failed',
      'The waitlist expiry job failed. 1 exhibitor notice needs follow-up; see the separate alert.',
    ],
    [
      'Mail-in notice o1: x',
      'The waitlist expiry job failed while notifying a secretary about a mail-in entry.',
    ],
    [
      'Offer o1 (class c1): deadlock detected',
      'The waitlist expiry job failed while offering open spots.',
    ],
    ['weird', 'The waitlist expiry job failed.'],
  ])('%s', (raw, sentence) => {
    expect(plainWaitlistFailure([raw])).toBe(sentence);
  });

  it('says how many more problems there were', () => {
    expect(plainWaitlistFailure(['Offer step: x', 'Expire o1: failed'])).toBe(
      'The waitlist expiry job failed while offering open spots. 1 other problem in the same run.'
    );
    expect(plainWaitlistFailure(['a', 'b', 'c'])).toMatch(/2 other problems in the same run\.$/);
  });
});
