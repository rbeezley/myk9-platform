// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { compareLedgers } from './compare';
import type {
  OrderRefundRow,
  OrderRow,
  PayoutRow,
  ReconcileInput,
  RefundAttemptRow,
  RefundRequestRow,
  StripeChargeFact,
  StripeRefundFact,
  StripeTransferFact,
} from './reconcileTypes';

const TONIGHT = '2026-11-29T03:30:00.000Z';
const LAST_WEEK = '2026-11-25T12:00:00.000Z';
const LONG_AGO = '2026-10-01T12:00:00.000Z';

function world(overrides: Partial<ReconcileInput> = {}): ReconcileInput {
  return {
    cutoverAt: null,
    charges: [],
    missingChargeIds: [],
    orders: [],
    refundRequests: [],
    refunds: [],
    missingRefundIds: [],
    orderRefunds: [],
    attempts: [],
    transfers: [],
    missingTransferIds: [],
    payouts: [],
    disputes: [],
    alertedDisputeIds: [],
    ...overrides,
  };
}

const charge = (id: string, extra: Partial<StripeChargeFact> = {}): StripeChargeFact => ({
  id,
  status: 'succeeded',
  amountCents: 5000,
  entryCharge: true,
  createdAt: LAST_WEEK,
  ...extra,
});

const order = (pi: string, extra: Partial<OrderRow> = {}): OrderRow => ({
  id: `order-${pi}`,
  paymentIntentId: pi,
  amountCents: 5000,
  status: 'succeeded',
  createdAt: LAST_WEEK,
  ...extra,
});

const request = (pi: string, kind: string, extra: Partial<RefundRequestRow> = {}) => ({
  id: `req-${pi}`,
  kind,
  reason: 'no_fulfillment',
  paymentIntentId: pi,
  amountCents: 5000,
  ...extra,
});

const refund = (id: string, extra: Partial<StripeRefundFact> = {}): StripeRefundFact => ({
  id,
  paymentIntentId: 'pi_1',
  entryCharge: true,
  status: 'succeeded',
  amountCents: 2000,
  createdAt: LAST_WEEK,
  ...extra,
});

const ledger = (id: string, extra: Partial<OrderRefundRow> = {}): OrderRefundRow => ({
  stripeRefundId: id,
  paymentIntentId: 'pi_1',
  amountCents: 2000,
  state: 'succeeded',
  createdAt: LAST_WEEK,
  ...extra,
});

const attempt = (
  refundId: string,
  kind: string,
  extra: Partial<RefundAttemptRow> = {}
): RefundAttemptRow => ({
  id: `att-${refundId}`,
  stripeRefundId: refundId,
  status: 'succeeded',
  createdAt: LAST_WEEK,
  request: request('pi_1', kind, { amountCents: 2000 }),
  ...extra,
});

const transfer = (id: string, extra: Partial<StripeTransferFact> = {}): StripeTransferFact => ({
  id,
  transferGroup: 'show-1',
  amountCents: 90000,
  amountReversedCents: 0,
  destination: 'acct_club',
  createdAt: TONIGHT,
  ...extra,
});

const payout = (id: string, extra: Partial<PayoutRow> = {}): PayoutRow => ({
  id,
  showId: 'show-1',
  status: 'completed',
  amountCents: 90000,
  stripeTransferId: `tr_${id}`,
  paidStripeAccountId: 'acct_club',
  createdAt: LAST_WEEK,
  ...extra,
});

const problems = (input: ReconcileInput) =>
  compareLedgers(input).differences.map(d => `${d.kind}:${d.id}:${d.problem}`);

describe('compareLedgers: one test per difference kind', () => {
  it('a charge on one side only: Stripe took the money and the app has no order', () => {
    const outcome = compareLedgers(world({ charges: [charge('pi_1')] }));
    expect(outcome.differences).toEqual([
      expect.objectContaining({
        kind: 'charge',
        id: 'pi_1',
        problem: 'one_side_only',
        stripe: { ref: 'pi_1', amountCents: 5000, state: 'succeeded' },
        app: null,
      }),
    ]);
    expect(outcome.counts.charges).toBe(1);
  });

  it('a seeded demo order has no Stripe payment by design and is not a difference', () => {
    expect(
      problems(
        world({
          orders: [order('pi_seeddemo_multidog_order')],
          missingChargeIds: ['pi_seeddemo_multidog_order'],
        })
      )
    ).toEqual([]);
  });

  it('a listed test-mode charge with no order is left out, an unlisted one is not', () => {
    expect(
      problems(world({ charges: [charge('pi_3UinhjAIej2Q9UtX0lDsx6Wg'), charge('pi_other')] }))
    ).toEqual(['charge:pi_other:one_side_only']);
  });

  it('a charge whose amount differs names both figures', () => {
    const [d] = compareLedgers(
      world({ charges: [charge('pi_1')], orders: [order('pi_1', { amountCents: 4500 })] })
    ).differences;
    expect(d).toMatchObject({ kind: 'charge', id: 'pi_1', problem: 'amount_differs' });
    expect(d?.summary).toContain('$50.00');
    expect(d?.summary).toContain('$45.00');
  });

  it('an order whose intent did not succeed', () => {
    expect(
      problems(
        world({ charges: [charge('pi_1', { status: 'canceled' })], orders: [order('pi_1')] })
      )
    ).toEqual(['charge:pi_1:intent_not_succeeded']);
  });

  it('an order whose payment Stripe does not have, before any cutover', () => {
    expect(problems(world({ orders: [order('pi_9')], missingChargeIds: ['pi_9'] }))).toEqual([
      'charge:pi_9:one_side_only',
    ]);
  });

  it('a refund with the same id and amount but different terminal states', () => {
    const outcome = compareLedgers(
      world({ refunds: [refund('re_1')], orderRefunds: [ledger('re_1', { state: 'failed' })] })
    );
    expect(outcome.differences).toEqual([
      expect.objectContaining({
        kind: 'refund',
        id: 're_1',
        problem: 'state_differs',
        stripe: { ref: 're_1', amountCents: 2000, state: 'succeeded' },
        app: { ref: 'stripe_order_refunds re_1', amountCents: 2000, state: 'failed' },
      }),
    ]);
  });

  it('a refund the app records as settled while Stripe still has it pending', () => {
    expect(
      problems(
        world({ refunds: [refund('re_1', { status: 'pending' })], orderRefunds: [ledger('re_1')] })
      )
    ).toEqual(['refund:re_1:state_differs']);
  });

  it('a refund on one side only once terminal, and a refund whose amount differs', () => {
    expect(
      problems(
        world({
          refunds: [refund('re_1'), refund('re_2', { amountCents: 1500 })],
          orderRefunds: [ledger('re_2')],
        })
      )
    ).toEqual(['refund:re_1:one_side_only', 'refund:re_2:amount_differs']);
  });

  it('a transfer on one side only, either side', () => {
    expect(
      problems(
        world({
          transfers: [transfer('tr_orphan')],
          payouts: [payout('p-missing'), payout('p-none', { stripeTransferId: null })],
          missingTransferIds: ['tr_p-missing'],
        })
      )
    ).toEqual([
      'transfer:tr_orphan:one_side_only',
      'transfer:tr_p-missing:one_side_only',
      'transfer:p-none:one_side_only',
    ]);
  });

  it('a transfer whose net of reversals differs from the payout row', () => {
    const [d] = compareLedgers(
      world({
        transfers: [transfer('tr_p1', { amountReversedCents: 10000 })],
        payouts: [payout('p1')],
      })
    ).differences;
    expect(d).toMatchObject({
      kind: 'transfer',
      id: 'tr_p1',
      problem: 'amount_differs',
      stripe: { amountCents: 80000 },
      app: { amountCents: 90000 },
    });
  });

  it('a transfer whose destination differs from paid_stripe_account_id', () => {
    expect(
      problems(
        world({
          transfers: [transfer('tr_p1', { destination: 'acct_other' })],
          payouts: [payout('p1')],
        })
      )
    ).toEqual(['transfer:tr_p1:destination_differs']);
  });

  it('a payout row with no recorded destination is unchecked, never a silent match', () => {
    const [d] = compareLedgers(
      world({
        transfers: [transfer('tr_p1')],
        payouts: [payout('p1', { paidStripeAccountId: null })],
      })
    ).differences;
    expect(d).toMatchObject({
      kind: 'transfer',
      id: 'tr_p1',
      problem: 'destination_unchecked',
      stripe: { ref: 'tr_p1', state: 'acct_club' },
      app: { ref: 'show_payouts p1', state: null },
    });
  });

  it('a no-order stand-in whose amount differs from the charge', () => {
    const [d] = compareLedgers(
      world({
        charges: [charge('pi_1')],
        refundRequests: [request('pi_1', 'abandoned_cart', { amountCents: 4000 })],
      })
    ).differences;
    expect(d).toMatchObject({
      kind: 'charge',
      id: 'pi_1',
      problem: 'amount_differs',
      stripe: { ref: 'pi_1', amountCents: 5000 },
      app: { ref: 'refund_requests req-pi_1', amountCents: 4000 },
    });
  });

  it('a dispute with no alert means the webhook missed it', () => {
    const dispute = {
      id: 'dp_1',
      paymentIntentId: 'pi_1',
      amountCents: 5000,
      createdAt: LAST_WEEK,
    };
    expect(problems(world({ disputes: [dispute] }))).toEqual(['dispute:dp_1:one_side_only']);
    expect(problems(world({ disputes: [dispute], alertedDisputeIds: ['dp_1'] }))).toEqual([]);
  });
});

describe('compareLedgers: the exclusions read clean', () => {
  it('a subscription payment and a subscription refund', () => {
    const outcome = compareLedgers(
      world({
        charges: [charge('pi_sub', { entryCharge: false })],
        refunds: [refund('re_sub', { paymentIntentId: 'pi_sub', entryCharge: false })],
      })
    );
    expect(outcome.differences).toEqual([]);
    expect(outcome.counts).toEqual({ charges: 0, refunds: 0, transfers: 0, disputes: 0 });
  });

  it('a no-order charge routed to refund_requests', () => {
    for (const kind of ['abandoned_cart', 'unfulfilled_charge']) {
      expect(
        problems(world({ charges: [charge('pi_1')], refundRequests: [request('pi_1', kind)] }))
      ).toEqual([]);
    }
  });

  it('a completed payout of $0 with no transfer (a fully refunded show), but not one carrying a transfer', () => {
    expect(
      problems(world({ payouts: [payout('zero', { amountCents: 0, stripeTransferId: null })] }))
    ).toEqual([]);
    expect(
      problems(
        world({
          payouts: [payout('zero', { amountCents: 0, stripeTransferId: 'tr_zero' })],
          transfers: [transfer('tr_zero', { amountCents: 500 })],
        })
      )
    ).toEqual(['transfer:tr_zero:amount_differs']);
  });

  it('a refund that settled only a refund_request_attempts row', () => {
    expect(
      problems(world({ refunds: [refund('re_1')], attempts: [attempt('re_1', 'abandoned_cart')] }))
    ).toEqual([]);
  });

  it('a refund pending on both sides is deferred and carried forward', () => {
    const outcome = compareLedgers(
      world({
        refunds: [refund('re_1', { status: 'pending' }), refund('re_2', { status: 'pending' })],
        attempts: [attempt('re_1', 'abandoned_cart', { status: 'pending' })],
      })
    );
    expect(outcome.differences).toEqual([]);
    expect(outcome.unresolvedRefundIds).toEqual(['re_1', 're_2']);
    expect(outcome.counts.refunds).toBe(0);
  });

  it('a payout still waiting for approval, or held, or failed before sending', () => {
    expect(
      problems(
        world({
          payouts: [
            payout('p1', { status: 'awaiting_approval', stripeTransferId: null }),
            payout('p2', { status: 'held', stripeTransferId: null }),
            payout('p3', { status: 'approved', stripeTransferId: null }),
            payout('p4', { status: 'pending', stripeTransferId: null }),
            payout('p5', { status: 'failed', stripeTransferId: null }),
          ],
        })
      )
    ).toEqual([]);
  });

  it('a correctly recorded failed refund', () => {
    expect(
      problems(
        world({
          refunds: [refund('re_1', { status: 'failed' })],
          orderRefunds: [ledger('re_1', { state: 'failed' })],
        })
      )
    ).toEqual([]);
  });
});

describe('compareLedgers: counterparts and the window', () => {
  it('a partly fulfilled cart compares the gross charge, and a missing order is a difference even with a request', () => {
    const partial = request('pi_1', 'cart_overflow', { amountCents: 1500 });
    expect(
      problems(
        world({ charges: [charge('pi_1')], orders: [order('pi_1')], refundRequests: [partial] })
      )
    ).toEqual([]);
    expect(
      problems(
        world({
          charges: [charge('pi_1')],
          orders: [order('pi_1', { amountCents: 3500 })],
          refundRequests: [partial],
        })
      )
    ).toEqual(['charge:pi_1:amount_differs']);
    expect(problems(world({ charges: [charge('pi_1')], refundRequests: [partial] }))).toEqual([
      'charge:pi_1:one_side_only',
    ]);
  });

  it('a payout row created before the window matches the transfer made tonight', () => {
    const outcome = compareLedgers(
      world({
        transfers: [transfer('tr_old')],
        payouts: [payout('old', { createdAt: LONG_AGO, stripeTransferId: 'tr_old' })],
      })
    );
    expect(outcome.differences).toEqual([]);
    expect(outcome.counts.transfers).toBe(1);
  });

  it('a refund pending past the 7-day window that settled with no webhook is still compared', () => {
    // Stripe says succeeded (re-read by id); the attempt still says pending.
    const old = refund('re_old', { createdAt: LONG_AGO });
    expect(
      problems(
        world({
          refunds: [old],
          attempts: [
            attempt('re_old', 'abandoned_cart', { status: 'pending', createdAt: LONG_AGO }),
          ],
        })
      )
    ).toEqual(['refund:re_old:state_differs']);
  });
});

describe('compareLedgers: mode separation', () => {
  const CUTOVER = '2026-11-27T00:00:00.000Z';

  it('with no cutover timestamp, test-mode rows are compared', () => {
    expect(
      problems(
        world({
          orders: [order('pi_test', { createdAt: LONG_AGO })],
          missingChargeIds: ['pi_test'],
        })
      )
    ).toEqual(['charge:pi_test:one_side_only']);
  });

  it('after cutover, test-mode rows created before it report no differences', () => {
    expect(
      problems(
        world({
          cutoverAt: CUTOVER,
          orders: [order('pi_test')],
          missingChargeIds: ['pi_test'],
          orderRefunds: [ledger('re_test')],
          missingRefundIds: ['re_test'],
          payouts: [
            payout('p-test'),
            payout('p-none', { stripeTransferId: null, createdAt: LAST_WEEK }),
          ],
          missingTransferIds: ['tr_p-test'],
          charges: [charge('pi_pre', { createdAt: LAST_WEEK })],
        })
      )
    ).toEqual([]);
  });

  it('after cutover, a row created after it whose Stripe id is missing is a difference', () => {
    expect(
      problems(
        world({
          cutoverAt: CUTOVER,
          orders: [order('pi_live', { createdAt: TONIGHT })],
          missingChargeIds: ['pi_live'],
        })
      )
    ).toEqual(['charge:pi_live:one_side_only']);
  });

  it('a payout row created before cutover whose live transfer was made after it matches', () => {
    const outcome = compareLedgers(
      world({
        cutoverAt: CUTOVER,
        transfers: [transfer('tr_live', { createdAt: TONIGHT })],
        payouts: [payout('pre', { createdAt: LAST_WEEK, stripeTransferId: 'tr_live' })],
      })
    );
    expect(outcome.differences).toEqual([]);
    expect(outcome.counts.transfers).toBe(1);
  });
});
