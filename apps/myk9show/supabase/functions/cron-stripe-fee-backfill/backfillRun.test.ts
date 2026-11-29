// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { ProcessingFeeOutcome } from '../_shared/processingFee';
import {
  NIGHTLY_LIMIT,
  defaultSince,
  runFeeBackfill,
  type FeeBackfillCandidate,
  type FeeBackfillDeps,
} from './backfillRun';
import { runMonitoredFeeBackfill } from './monitoredRun';

const NOW = new Date('2026-11-29T03:00:00Z');

interface FakeOrder extends FeeBackfillCandidate {
  fee: number | null;
  alertOpen: boolean;
}

function order(id: string, created: string, extra: Partial<FakeOrder> = {}): FakeOrder {
  return {
    order_id: id,
    stripe_payment_intent_id: `pi_${id}`,
    stripe_checkout_session_id: `cs_${id}`,
    created_at: created,
    fee: null,
    alertOpen: true,
    ...extra,
  };
}

// The database as the RPCs see it: candidates are fee-NULL orders since `since`, newest
// first; recordFee writes only into a NULL fee and resolves the alert.
function fakeWorld(orders: FakeOrder[], lookups: Record<string, ProcessingFeeOutcome>) {
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const lookup = vi.fn(
    async (ids: { paymentIntentId: string | null; checkoutSessionId: string | null }) =>
      lookups[ids.paymentIntentId ?? ids.checkoutSessionId ?? ''] ?? { kind: 'pending' as const }
  );
  const recordFee = vi.fn(async (orderId: string, feeCents: number) => {
    const row = orders.find(o => o.order_id === orderId)!;
    const feeWritten = row.fee === null;
    if (feeWritten) row.fee = feeCents;
    const alertsResolved = row.alertOpen ? 1 : 0;
    row.alertOpen = false;
    return { feeWritten, alertsResolved };
  });
  const listCandidates = vi.fn(async (sinceIso: string, limit: number) =>
    orders
      .filter(o => o.fee === null && Date.parse(o.created_at ?? '') >= Date.parse(sinceIso))
      .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
      .slice(0, limit)
      .map(({ order_id, stripe_payment_intent_id, stripe_checkout_session_id, created_at }) => ({
        order_id,
        stripe_payment_intent_id,
        stripe_checkout_session_id,
        created_at,
      }))
  );
  const resolveSettledAlerts = vi.fn(async () => 0);
  const deps: FeeBackfillDeps = { listCandidates, lookup, recordFee, resolveSettledAlerts, logger };
  return { deps, lookup, recordFee, listCandidates, resolveSettledAlerts, logger };
}

const run = (deps: FeeBackfillDeps, sinceIso = defaultSince(NOW)) =>
  runFeeBackfill(deps, { sinceIso, now: NOW });

describe('runFeeBackfill', () => {
  it('asks for the last 30 days, 50 orders at most', async () => {
    const world = fakeWorld([], {});
    await run(world.deps);
    expect(world.listCandidates).toHaveBeenCalledWith('2026-10-30T03:00:00.000Z', NIGHTLY_LIMIT);
    expect(NIGHTLY_LIMIT).toBe(50);
  });

  it('fills a fee Stripe now has, with a note, and resolves its alert', async () => {
    const orders = [order('a', '2026-11-20T10:00:00Z')];
    const world = fakeWorld(orders, { pi_a: { kind: 'fee', feeCents: 245 } });

    const results = await run(world.deps);

    expect(world.recordFee).toHaveBeenCalledWith(
      'a',
      245,
      'Fee of 245 cents recorded from Stripe by cron-stripe-fee-backfill on 2026-11-29T03:00:00.000Z.'
    );
    expect(orders[0]).toMatchObject({ fee: 245, alertOpen: false });
    expect(results).toMatchObject({ checked: 1, filled: 1, alertsResolved: 1, errors: [] });
  });

  it('leaves pending and not-found orders as they are', async () => {
    const orders = [order('p', '2026-11-21T10:00:00Z'), order('n', '2026-11-20T10:00:00Z')];
    const world = fakeWorld(orders, {
      pi_p: { kind: 'pending' },
      pi_n: { kind: 'not_found', message: 'No such payment_intent' },
    });

    const results = await run(world.deps);

    expect(world.recordFee).not.toHaveBeenCalled();
    expect(results).toMatchObject({ checked: 2, pending: 1, notFound: 1, filled: 0 });
    expect(orders.every(o => o.fee === null && o.alertOpen)).toBe(true);
  });

  it('stops the run at a config_error: no later order is looked up', async () => {
    const orders = [
      order('first', '2026-11-25T10:00:00Z'),
      order('second', '2026-11-24T10:00:00Z'),
      order('third', '2026-11-23T10:00:00Z'),
    ];
    const world = fakeWorld(orders, {
      pi_first: { kind: 'fee', feeCents: 100 },
      pi_second: { kind: 'config_error', message: 'Invalid API Key provided' },
      pi_third: { kind: 'fee', feeCents: 300 },
    });

    const results = await run(world.deps);

    expect(world.lookup).toHaveBeenCalledTimes(2);
    expect(world.recordFee).toHaveBeenCalledTimes(1);
    expect(orders[2].fee).toBeNull();
    expect(results.configError).toBe('Invalid API Key provided');
  });

  it('keeps going past a transient Stripe error on one order', async () => {
    const orders = [order('t', '2026-11-25T10:00:00Z'), order('ok', '2026-11-24T10:00:00Z')];
    const world = fakeWorld(orders, {
      pi_t: { kind: 'transient', message: 'rate limited' },
      pi_ok: { kind: 'fee', feeCents: 61 },
    });

    const results = await run(world.deps);

    expect(results).toMatchObject({ transient: 1, filled: 1, configError: null, errors: [] });
    expect(orders[1].fee).toBe(61);
  });

  it('run twice: the second run writes nothing and counts nothing twice', async () => {
    const orders = [order('a', '2026-11-20T10:00:00Z'), order('b', '2026-11-19T10:00:00Z')];
    const world = fakeWorld(orders, {
      pi_a: { kind: 'fee', feeCents: 120 },
      pi_b: { kind: 'fee', feeCents: 80 },
    });

    const first = await run(world.deps);
    const second = await run(world.deps);

    expect(first.filled).toBe(2);
    expect(second).toMatchObject({ checked: 0, filled: 0, alertsResolved: 0 });
    expect(world.recordFee).toHaveBeenCalledTimes(2);
    expect(orders.map(o => o.fee)).toEqual([120, 80]);
  });

  it('a fee already recorded by a late writer is counted as already recorded, not filled', async () => {
    const world = fakeWorld([], {});
    world.listCandidates.mockResolvedValueOnce([
      {
        order_id: 'raced',
        stripe_payment_intent_id: 'pi_raced',
        stripe_checkout_session_id: null,
        created_at: '2026-11-20T10:00:00Z',
      },
    ]);
    world.lookup.mockResolvedValueOnce({ kind: 'fee', feeCents: 50 });
    world.recordFee.mockResolvedValueOnce({ feeWritten: false, alertsResolved: 1 });

    const results = await run(world.deps);

    expect(results).toMatchObject({ filled: 0, alreadyRecorded: 1, alertsResolved: 1 });
  });

  it('an order with no intent is looked up by its checkout session', async () => {
    const orders = [order('s', '2026-11-20T10:00:00Z', { stripe_payment_intent_id: null })];
    const world = fakeWorld(orders, { cs_s: { kind: 'fee', feeCents: 33 } });

    await run(world.deps);

    expect(world.lookup).toHaveBeenCalledWith({
      paymentIntentId: null,
      checkoutSessionId: 'cs_s',
    });
    expect(orders[0].fee).toBe(33);
  });

  it('an order with neither an intent nor a session is skipped and logged', async () => {
    const orders = [
      order('x', '2026-11-20T10:00:00Z', {
        stripe_payment_intent_id: null,
        stripe_checkout_session_id: null,
      }),
    ];
    const world = fakeWorld(orders, {});

    const results = await run(world.deps);

    expect(world.lookup).not.toHaveBeenCalled();
    expect(results).toMatchObject({ skippedNoIds: 1, checked: 0 });
    expect(world.logger.warn).toHaveBeenCalledWith(
      'Order x has no payment intent or checkout session; skipped'
    );
  });

  it('an order older than 30 days is not selected by the nightly run, but a hand run with since reaches it', async () => {
    const orders = [order('old', '2026-10-20T15:00:00Z'), order('new', '2026-11-20T10:00:00Z')];
    const world = fakeWorld(orders, {
      pi_old: { kind: 'fee', feeCents: 245 },
      pi_new: { kind: 'fee', feeCents: 120 },
    });

    await run(world.deps);
    expect(world.lookup).toHaveBeenCalledTimes(1);
    expect(orders[0].fee).toBeNull();

    await run(world.deps, '2026-10-01T00:00:00.000Z');
    expect(orders[0].fee).toBe(245);
  });

  it('resolves alerts already settled by hand first, and records a database failure', async () => {
    const world = fakeWorld([order('a', '2026-11-20T10:00:00Z')], {
      pi_a: { kind: 'fee', feeCents: 10 },
    });
    world.resolveSettledAlerts.mockResolvedValueOnce(2);
    world.recordFee.mockRejectedValueOnce(new Error('connection reset'));

    const results = await run(world.deps);

    expect(world.resolveSettledAlerts).toHaveBeenCalledWith(
      'Fee already recorded on the order; closed by cron-stripe-fee-backfill on 2026-11-29T03:00:00.000Z.'
    );
    expect(results.settledAlertsResolved).toBe(2);
    expect(results.errors).toEqual(['Record fee for a: connection reset']);
  });

  it('logs one summary line', async () => {
    const world = fakeWorld([order('a', '2026-11-20T10:00:00Z')], {
      pi_a: { kind: 'fee', feeCents: 10 },
    });
    await run(world.deps);
    expect(world.logger.log).toHaveBeenCalledWith(
      'Stripe fee backfill since 2026-10-30T03:00:00.000Z: checked 1, filled 1, pending 0, not found 0, errors 0'
    );
  });
});

describe('runMonitoredFeeBackfill', () => {
  function monitor() {
    const client = { captureCheckIn: vi.fn(() => 'check-in-1'), flush: vi.fn(async () => true) };
    const alert = vi.fn(async () => undefined);
    const logger = { warn: vi.fn(), error: vi.fn() };
    return { client, alert, logger, now: () => NOW };
  }

  it('a config_error marks the Sentry check-in failed and raises one error alert', async () => {
    const m = monitor();
    const world = fakeWorld([order('a', '2026-11-20T10:00:00Z')], {
      pi_a: { kind: 'config_error', message: 'Invalid API Key provided' },
    });

    const response = await runMonitoredFeeBackfill({ ...m, work: () => run(world.deps) });

    expect(response.status).toBe(500);
    expect(m.client.captureCheckIn).toHaveBeenLastCalledWith(
      expect.objectContaining({ monitorSlug: 'cron-stripe-fee-backfill', status: 'error' })
    );
    expect(m.alert).toHaveBeenCalledTimes(1);
    expect(m.alert).toHaveBeenCalledWith(
      'Stripe fee backfill stopped: Stripe rejected the key',
      expect.any(String),
      expect.objectContaining({
        source: 'cron-stripe-fee-backfill',
        severity: 'error',
        dedupeKey: 'stripe-fee-backfill:2026-11-29',
        skipEmailOnDuplicate: true,
      })
    );
  });

  it('every Stripe lookup failing marks the check-in failed and raises one error alert', async () => {
    const m = monitor();
    const world = fakeWorld(
      [order('a', '2026-11-20T10:00:00Z'), order('b', '2026-11-21T10:00:00Z')],
      {
        pi_a: { kind: 'transient', message: 'Rate limited' },
        pi_b: { kind: 'transient', message: 'Rate limited' },
      }
    );

    const response = await runMonitoredFeeBackfill({ ...m, work: () => run(world.deps) });

    expect(response.status).toBe(500);
    expect(m.client.captureCheckIn).toHaveBeenLastCalledWith(
      expect.objectContaining({ monitorSlug: 'cron-stripe-fee-backfill', status: 'error' })
    );
    expect(m.alert).toHaveBeenCalledTimes(1);
    expect(m.alert).toHaveBeenCalledWith(
      'Stripe fee backfill failed: every Stripe lookup failed',
      expect.any(String),
      expect.objectContaining({
        source: 'cron-stripe-fee-backfill',
        severity: 'error',
        dedupeKey: 'stripe-fee-backfill:2026-11-29',
        skipEmailOnDuplicate: true,
      })
    );
  });

  it('some Stripe lookups failing still checks in ok and raises no alert', async () => {
    const m = monitor();
    const world = fakeWorld(
      [order('a', '2026-11-20T10:00:00Z'), order('b', '2026-11-21T10:00:00Z')],
      {
        pi_a: { kind: 'transient', message: 'Rate limited' },
        pi_b: { kind: 'pending' },
      }
    );

    const response = await runMonitoredFeeBackfill({ ...m, work: () => run(world.deps) });

    expect(response.status).toBe(200);
    expect(m.client.captureCheckIn).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'ok' })
    );
    expect(m.alert).not.toHaveBeenCalled();
  });

  it('a clean night checks in ok and raises no alert', async () => {
    const m = monitor();
    const world = fakeWorld([order('a', '2026-11-20T10:00:00Z')], {
      pi_a: { kind: 'pending' },
    });

    const response = await runMonitoredFeeBackfill({ ...m, work: () => run(world.deps) });

    expect(response.status).toBe(200);
    expect(m.client.captureCheckIn).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'ok' })
    );
    expect(m.alert).not.toHaveBeenCalled();
  });
});
