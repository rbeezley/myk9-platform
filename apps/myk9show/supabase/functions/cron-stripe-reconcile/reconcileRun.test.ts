// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { runAlertAdmin } from '../_shared/alertAdminCore';
import { differenceDigest } from './reconcileAlerts';
import { runReconcile, type ReconcileAlert, type ReconcileDeps } from './reconcileRun';
import { createStripeReader, type Page, type ReconcileStripeClient } from './stripeReader';
import type { OrderRow, PayoutRow } from './reconcileTypes';

const NOW = new Date('2026-11-29T03:30:00Z');
const created = Math.floor(Date.parse('2026-11-27T12:00:00Z') / 1000);

const intent = (id: string, amount = 5000) => ({
  id,
  created,
  livemode: false,
  status: 'succeeded',
  amount_received: amount,
  metadata: { type: 'entry' },
});

const order = (pi: string, amountCents = 5000): OrderRow => ({
  id: `order-${pi}`,
  paymentIntentId: pi,
  amountCents,
  status: 'succeeded',
  createdAt: '2026-11-27T12:00:00Z',
});

function empty<T>(): Promise<Page<T>> {
  return Promise.resolve({ data: [], has_more: false });
}

/** Stripe with two pages of charges, nothing else, and an optional failure. */
function stripeClient(opts: { failRefunds?: boolean } = {}): ReconcileStripeClient {
  const pages: Record<string, Page<ReturnType<typeof intent>>> = {
    first: { data: [intent('pi_1'), intent('pi_2')], has_more: true },
    pi_2: { data: [intent('pi_3', 7000)], has_more: false },
  };
  return {
    paymentIntents: {
      list: async p => pages[p.starting_after ?? 'first'] ?? { data: [], has_more: false },
      retrieve: vi.fn(),
    },
    refunds: {
      list: async () => {
        if (opts.failRefunds) throw new Error('Stripe API is unavailable');
        return { data: [], has_more: false };
      },
      retrieve: vi.fn(),
    },
    transfers: { list: () => empty(), retrieve: vi.fn() },
    disputes: { list: () => empty() },
  };
}

/** The app as the store reads it; saveResult is the only write the store has. */
function store(orders: OrderRow[], payouts: PayoutRow[] = []) {
  const saved: Record<string, unknown>[] = [];
  const s: ReconcileDeps['store'] = {
    readSettings: async () => ({ livemode: false, livemodeSince: null }),
    readStatus: async () =>
      saved.length
        ? { scheduledAt: null, finishedAt: null, result: saved[saved.length - 1] ?? null }
        : null,
    saveResult: async result => {
      saved.push(result);
    },
    ordersTouchedSince: async () => orders,
    ordersByIntent: async ids => orders.filter(o => [...ids].includes(o.paymentIntentId ?? '')),
    refundRequestsByIntent: async () => [],
    ledgerTouchedSince: async () => [],
    ledgerByRefund: async () => [],
    attemptsTouchedOrPending: async () => [],
    attemptsByRefund: async () => [],
    payoutsTouchedSince: async () => payouts,
    payoutsCompletedSince: async () => [],
    payoutsByTransfer: async () => [],
    alertedDisputeIds: async () => [],
  };
  return { store: s, saved };
}

const quiet = { log: vi.fn(), error: vi.fn() };

function deps(
  over: Partial<ReconcileDeps> & Pick<ReconcileDeps, 'store' | 'alert'>
): ReconcileDeps {
  return {
    stripe: createStripeReader(stripeClient(), false),
    mode: 'test',
    email: vi.fn(async () => ({ sent: true })),
    markEmailed: vi.fn(async () => {}),
    now: NOW,
    logger: quiet,
    ...over,
  };
}

describe('runReconcile', () => {
  it('compares charges across two Stripe pages and stores an ok result with the counts', async () => {
    const { store: s, saved } = store([order('pi_1'), order('pi_2'), order('pi_3', 7000)]);
    const alert = vi.fn<ReconcileAlert>(async () => ({ insertOutcome: 'inserted' as const }));
    const result = await runReconcile(deps({ store: s, alert }));
    expect(alert).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      status: 'ok',
      mode: 'test',
      counts: { charges: 3, refunds: 0, transfers: 0, disputes: 0 },
      differences: 0,
    });
    expect(saved).toEqual([result]);
  });

  it('raises one alert per difference, keyed stripe-reconcile-<kind>-<id>, and stores warn', async () => {
    const { store: s, saved } = store([order('pi_1'), order('pi_2')]); // pi_3 has no order
    const alert = vi.fn<ReconcileAlert>(async () => ({ insertOutcome: 'inserted' as const }));
    const result = await runReconcile(deps({ store: s, alert }));
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith(
      "Stripe check: a charge does not match the app's records",
      expect.stringContaining('$70.00'),
      expect.objectContaining({
        source: 'cron-stripe-reconcile',
        dedupeKey: 'stripe-reconcile-charge-pi_3',
        skipEmail: true,
      })
    );
    expect(result).toMatchObject({
      status: 'warn',
      differences: 1,
      difference_keys: ['stripe-reconcile-charge-pi_3'],
    });
    expect(saved).toHaveLength(1);
  });

  it('a Stripe read failure records fail, raises no difference alerts and keeps pending refund ids', async () => {
    const { store: s, saved } = store([order('pi_1')]);
    saved.push({ status: 'ok', unresolved_refund_ids: ['re_pending'] });
    const alert = vi.fn<ReconcileAlert>(async () => ({ insertOutcome: 'inserted' as const }));
    const result = await runReconcile(
      deps({
        store: s,
        alert,
        stripe: createStripeReader(stripeClient({ failRefunds: true }), false),
      })
    );
    expect(result).toMatchObject({
      status: 'fail',
      error: 'Stripe API is unavailable',
      unresolved_refund_ids: ['re_pending'],
      differences: 0,
    });
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith(
      'Stripe check could not finish',
      expect.any(String),
      expect.objectContaining({ dedupeKey: 'stripe-reconcile-run-2026-11-29' })
    );
    expect(saved[saved.length - 1]).toEqual(result);
  });

  it('records fail when the key mode and platform_settings disagree, before reading Stripe', async () => {
    const { store: s } = store([]);
    const list = vi.fn();
    const client = { ...stripeClient(), paymentIntents: { list, retrieve: vi.fn() } };
    const result = await runReconcile(
      deps({
        store: { ...s, readSettings: async () => ({ livemode: true, livemodeSince: null }) },
        alert: vi.fn<ReconcileAlert>(async () => ({ insertOutcome: 'inserted' as const })),
        stripe: createStripeReader(client, false),
      })
    );
    expect(result.status).toBe('fail');
    expect(result.error).toContain('test mode');
    expect(list).not.toHaveBeenCalled();
  });

  it('counts an alert whose row was not saved, and a dedupe hit as saved', async () => {
    const { store: s } = store([order('pi_1')]); // pi_2 and pi_3 have no order
    const alert = vi
      .fn<ReconcileAlert>()
      .mockResolvedValueOnce({ insertOutcome: 'deduped' })
      .mockResolvedValueOnce({ insertOutcome: 'insert_failed' });
    const result = await runReconcile(deps({ store: s, alert }));
    expect(alert).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ status: 'warn', differences: 2, alerts_not_saved: 1 });
  });

  it('pages the phones once a night: the first newly stored difference only (MYK9-1960)', async () => {
    const { store: s } = store([]); // pi_1, pi_2 and pi_3 have no order
    const alert = vi
      .fn<ReconcileAlert>()
      .mockResolvedValueOnce({ insertOutcome: 'deduped' }) // open from an earlier night
      .mockResolvedValueOnce({ insertOutcome: 'inserted' })
      .mockResolvedValueOnce({ insertOutcome: 'inserted' });
    await runReconcile(deps({ store: s, alert }));
    const pages = alert.mock.calls.map(call => {
      const { urgent, pageKind } = call[2];
      return { urgent, pageKind };
    });
    expect(pages).toEqual([
      { urgent: true, pageKind: 'money_mismatch' },
      { urgent: true, pageKind: 'money_mismatch' },
      { urgent: undefined, pageKind: undefined },
    ]);
  });

  it('never pages for a night that could not finish (MYK9-1960)', async () => {
    const { store: s } = store([order('pi_1')]);
    const alert = vi.fn<ReconcileAlert>(async () => ({ insertOutcome: 'inserted' as const }));
    await runReconcile(
      deps({
        store: s,
        alert,
        stripe: createStripeReader(stripeClient({ failRefunds: true }), false),
      })
    );
    expect(alert.mock.calls[0]?.[2]).not.toHaveProperty('urgent');
  });

  it('when the previous result cannot be read, the fail result leaves the stored refund ids alone', async () => {
    const { store: s, saved } = store([order('pi_1')]);
    const result = await runReconcile(
      deps({
        store: {
          ...s,
          readStatus: async () => {
            throw new Error('stripe_reconciliation_last_result: timeout');
          },
        },
        alert: vi.fn<ReconcileAlert>(async () => ({ insertOutcome: 'inserted' as const })),
      })
    );
    expect(result).toMatchObject({
      status: 'fail',
      error: 'stripe_reconciliation_last_result: timeout',
      unresolved_refund_ids: null,
    });
    // null, not []: record_stripe_reconciliation_result keeps the stored ids for null.
    expect(saved[saved.length - 1]?.unresolved_refund_ids).toBeNull();
  });

  it('two runs with the same difference leave one alert row and send one email', async () => {
    const { store: s } = store([order('pi_1'), order('pi_2')]);
    const openKeys = new Set<string>();
    const sendEmail = vi.fn(async () => ({ sent: true }));
    const email = vi.fn(async () => ({ sent: true }));
    // alertAdmin's real orchestration over the partial unique index on open (source, dedupe_key).
    const alert: ReconcileAlert = (subject, _html, options) =>
      runAlertAdmin(subject, {
        insert: async () => {
          const key = `${options.source}|${options.dedupeKey}`;
          if (openKeys.has(key)) return { error: { code: '23505', message: 'duplicate' } };
          openKeys.add(key);
          return { error: null };
        },
        sendEmail,
        skipEmail: 'skipEmail' in options,
      });
    await runReconcile(deps({ store: s, alert, email }));
    await runReconcile(deps({ store: s, alert, email, now: new Date('2026-11-30T03:30:00Z') }));
    expect([...openKeys]).toEqual(['cron-stripe-reconcile|stripe-reconcile-charge-pi_3']);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(email).toHaveBeenCalledTimes(1);
    expect(email).toHaveBeenCalledWith(
      "Stripe check: a charge does not match the app's records",
      expect.stringContaining('$70.00')
    );
  });

  it('sends one summary email for the night, listing every new difference (MYK9-2850)', async () => {
    const { store: s } = store([]); // pi_1, pi_2 and pi_3 have no order
    const alert = vi.fn<ReconcileAlert>(async () => ({ insertOutcome: 'inserted' as const }));
    const email = vi.fn(async () => ({ sent: true }));
    await runReconcile(deps({ store: s, alert, email }));
    expect(alert).toHaveBeenCalledTimes(3);
    expect(email).toHaveBeenCalledTimes(1);
    const [subject, html] = email.mock.calls[0] as unknown as [string, string];
    expect(subject).toBe("Stripe check: 3 records differ from the app's records");
    for (const pi of ['pi_1', 'pi_2', 'pi_3']) expect(html).toContain(pi);
    expect(html.match(/Found by the nightly Stripe check/g)).toHaveLength(1);
  });

  it('marks only the urgent row emailed, and only after the summary went out (MYK9-3816)', async () => {
    const run = async (sent: boolean) => {
      const { store: s } = store([]);
      const alert = vi.fn<ReconcileAlert>(async () => ({ insertOutcome: 'inserted' as const }));
      const markEmailed = vi.fn(async () => {});
      const email = vi.fn(async () => ({ sent }));
      await runReconcile(deps({ store: s, alert, email, markEmailed }));
      return { alert, markEmailed };
    };

    const ok = await run(true);
    expect(ok.markEmailed.mock.calls).toEqual([[ok.alert.mock.calls[0]![2].dedupeKey]]);
    expect((await run(false)).markEmailed).not.toHaveBeenCalled();
  });

  it('leaves out of the email a difference already open, and keeps one whose row was not saved', async () => {
    const { store: s } = store([]);
    const alert = vi
      .fn<ReconcileAlert>()
      .mockResolvedValueOnce({ insertOutcome: 'deduped' })
      .mockResolvedValueOnce({ insertOutcome: 'insert_failed' })
      .mockResolvedValueOnce({ insertOutcome: 'inserted' });
    const email = vi.fn(async () => ({ sent: true }));
    await runReconcile(deps({ store: s, alert, email }));
    const keys = alert.mock.calls.map(call => call[2].dedupeKey);
    const [subject, html] = email.mock.calls[0] as unknown as [string, string];
    expect(subject).toBe("Stripe check: 2 records differ from the app's records");
    expect(html).not.toContain(keys[0]!.replace('stripe-reconcile-charge-', ''));
    expect(html).toContain(keys[1]!.replace('stripe-reconcile-charge-', ''));
    expect(html).toContain(keys[2]!.replace('stripe-reconcile-charge-', ''));
    // Only the unsaved one is flagged: it is not on System Health.
    expect(html.match(/could not be saved/g)).toHaveLength(1);
  });

  it('sends no email when every difference is already open, and none on a clean night', async () => {
    const deduped = vi.fn<ReconcileAlert>(async () => ({ insertOutcome: 'deduped' as const }));
    const email = vi.fn(async () => ({ sent: true }));
    await runReconcile(deps({ store: store([]).store, alert: deduped, email }));
    const clean = store([order('pi_1'), order('pi_2'), order('pi_3', 7000)]).store;
    await runReconcile(deps({ store: clean, alert: deduped, email }));
    expect(email).not.toHaveBeenCalled();
  });

  it('a failed summary email is logged and the night still stores its warn result', async () => {
    const { store: s, saved } = store([]);
    const logger = { log: vi.fn(), error: vi.fn() };
    const alert = vi.fn<ReconcileAlert>(async () => ({ insertOutcome: 'inserted' as const }));
    const email = vi.fn(async () => {
      throw new Error('Alert email failed (500)');
    });
    const result = await runReconcile(deps({ store: s, alert, email, logger }));
    expect(result).toMatchObject({ status: 'warn', differences: 3, alerts_not_saved: 0 });
    expect(saved).toEqual([result]);
    expect(logger.error).toHaveBeenCalledWith(
      'Stripe reconciliation summary email failed:',
      'Alert email failed (500)'
    );
  });

  it('the run-failure alert keeps emailing through alertAdmin, with no summary email', async () => {
    const { store: s } = store([order('pi_1')]);
    const alert = vi.fn<ReconcileAlert>(async () => ({ insertOutcome: 'inserted' as const }));
    const email = vi.fn(async () => ({ sent: true }));
    await runReconcile(
      deps({
        store: s,
        alert,
        email,
        stripe: createStripeReader(stripeClient({ failRefunds: true }), false),
      })
    );
    expect(alert.mock.calls[0]?.[2]).toMatchObject({ skipEmailOnDuplicate: true });
    expect(alert.mock.calls[0]?.[2]).not.toHaveProperty('skipEmail');
    expect(email).not.toHaveBeenCalled();
  });
});

describe('differenceDigest', () => {
  const entry = (i: number, saved = true) => ({
    saved,
    difference: {
      kind: 'transfer' as const,
      id: `tr_${i}`,
      problem: 'destination_unchecked',
      summary: `Stripe transfer tr_${i} <b>x</b>`,
      stripe: { ref: `tr_${i}`, amountCents: 3500, state: 'acct_1' },
      app: { ref: `show_payouts p${i}`, amountCents: 3500, state: null },
    },
  });

  it('lists every new difference, however many, and escapes the text', () => {
    const many = Array.from({ length: 60 }, (_, i) => entry(i));
    const digest = differenceDigest(many, 'test');
    expect(digest?.subject).toBe("Stripe check: 60 records differ from the app's records");
    expect(digest?.html.match(/<li><p>/g)).toHaveLength(60);
    expect(digest?.html).toContain('tr_59');
    expect(digest?.html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(digest?.html).not.toContain('could not be saved');
  });

  it('one difference keeps its own subject; an unsaved one says the email is its only record', () => {
    const digest = differenceDigest([entry(1, false)], 'test');
    expect(digest?.subject).toBe(
      "Stripe check: a payout transfer does not match the app's records"
    );
    expect(digest?.html).toContain('not on System Health; this email is its only record');
    expect(differenceDigest([], 'test')).toBeNull();
  });
});
