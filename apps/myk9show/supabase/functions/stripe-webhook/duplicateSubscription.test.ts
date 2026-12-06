// @vitest-environment node
// MYK9-2497 (narrow backstop): two live subscriptions on one customer queue
// ONE refund request for the newer one's first invoice, keyed on that
// subscription, with ONE alert and ONE email, whichever completion event
// arrives first. Nothing is cancelled or refunded here, and the tier is left
// to subscriptionSync.ts. The SQL half (the per-duplicate unique key) is
// supabase/tests/myk9_2497_duplicate_subscription_refund_test.sql.
import { describe, expect, it, vi } from 'vitest';
import { describeAlertDetail } from '@/features/admin-system-health/alertDetailText';
import { runAlertAdmin } from '../_shared/alertAdminCore';
import { instructsManualRefund } from '../_shared/refundAlertCopy';
import { QUEUE_WRITE_ATTEMPTS, type RefundQueueDeps } from '../_shared/refundRequests';
import {
  queueDuplicateSubscriptions,
  splitLiveSubscriptions,
  type CompletedSubscriptionSession,
  type DuplicateLookupStripe,
  type FirstInvoice,
  type RankedSubscription,
} from './duplicateSubscription';

interface StoredRequest {
  id: string;
  subscriptionId: string;
  sessionId: string;
  paymentIntentId: string;
  amountCents: number;
  status: string;
}

/**
 * A fake of queue_duplicate_subscription_refund and operator_alerts with the
 * database's keys: one request per duplicate subscription (any status), one
 * live request per payment intent, and one unresolved alert per dedupe key.
 * alertAdmin runs the real persist-then-email contract (runAlertAdmin).
 */
function harness(opts: { failQueue?: boolean } = {}) {
  const requests: StoredRequest[] = [];
  const storedAlerts: {
    key: string;
    title: string;
    html: string;
    detail?: Record<string, unknown>;
  }[] = [];
  const emails: string[] = [];
  const rpcCalls: Record<string, unknown>[] = [];
  const deps: RefundQueueDeps = {
    rpc: async (fn, args) => {
      expect(fn).toBe('queue_duplicate_subscription_refund');
      rpcCalls.push(args);
      if (opts.failQueue) return { data: null, error: { message: 'connection reset' } };
      const reply = (outcome: string, r: StoredRequest | undefined) => ({
        data: [
          {
            outcome,
            refund_request_id: r?.id ?? null,
            request_status: r?.status ?? null,
            amount_cents: r?.amountCents ?? null,
            stripe_payment_intent_id: r?.paymentIntentId ?? null,
            stripe_checkout_session_id: r?.sessionId ?? null,
          },
        ],
        error: null,
      });
      const mine = requests.find(r => r.subscriptionId === args.p_subscription_id);
      if (mine) return reply('already_queued', mine);
      const live = (r: StoredRequest) =>
        !['refunded', 'resolved_without_refund'].includes(r.status);
      if (requests.some(r => live(r) && r.paymentIntentId === args.p_payment_intent_id)) {
        return reply('other_request', undefined);
      }
      const created: StoredRequest = {
        id: `rr-${requests.length + 1}`,
        subscriptionId: String(args.p_subscription_id),
        sessionId: String(args.p_session_id),
        paymentIntentId: String(args.p_payment_intent_id),
        amountCents: Number(args.p_amount_cents),
        status: 'pending',
      };
      requests.push(created);
      return reply('queued', created);
    },
    alertAdmin: async (title, html, alertOpts) => {
      await runAlertAdmin(title, {
        insert: async () => {
          if (storedAlerts.some(a => a.key === alertOpts.dedupeKey)) {
            return { error: { code: '23505', message: 'duplicate key' } };
          }
          storedAlerts.push({ key: alertOpts.dedupeKey, title, html, detail: alertOpts.detail });
          return { error: null };
        },
        sendEmail: async () => {
          emails.push(title);
        },
        skipEmailOnDuplicate: alertOpts.skipEmailOnDuplicate,
        log: () => {},
        logError: () => {},
      });
    },
  };
  return { deps, requests, storedAlerts, emails, rpcCalls };
}

const KEPT: RankedSubscription = { id: 'sub_kept', status: 'active', created: 1_000 };
const DUP: RankedSubscription = { id: 'sub_dup', status: 'active', created: 2_000 };

const KEPT_SESSION: CompletedSubscriptionSession = {
  id: 'cs_kept',
  subscription: 'sub_kept',
  invoice: 'in_kept',
};
const DUP_SESSION: CompletedSubscriptionSession = {
  id: 'cs_dup',
  subscription: 'sub_dup',
  invoice: 'in_dup',
};

const PAID_DUP: FirstInvoice = { status: 'paid', amount_paid: 499, payment_intent: 'pi_dup' };

function fakeStripe(
  subscriptions: RankedSubscription[],
  invoices: Record<string, FirstInvoice> = { in_dup: PAID_DUP }
) {
  const sessionsList = vi.fn(async ({ subscription }: { subscription: string }) => ({
    data: subscription === 'sub_dup' ? [{ id: 'cs_dup', invoice: 'in_dup' }] : [],
  }));
  const invoicesRetrieve = vi.fn(async (id: string) => {
    const invoice = invoices[id];
    if (!invoice) throw new Error(`no invoice ${id}`);
    return invoice;
  });
  const subscriptionsList = vi.fn(async () => ({ data: subscriptions, has_more: false }));
  const stripe: DuplicateLookupStripe = {
    subscriptions: { list: subscriptionsList },
    checkout: { sessions: { list: sessionsList } },
    invoices: { retrieve: invoicesRetrieve },
  };
  return { stripe, sessionsList, invoicesRetrieve, subscriptionsList };
}

describe('splitLiveSubscriptions', () => {
  it('keeps the oldest live subscription and ignores ended ones', () => {
    const ended = { id: 'sub_old_ended', status: 'canceled', created: 1 };
    const pastDue = { id: 'sub_pd', status: 'past_due', created: 500 };
    expect(splitLiveSubscriptions([DUP, ended, KEPT, pastDue])).toEqual({
      kept: pastDue,
      duplicates: [KEPT, DUP],
    });
  });

  it('breaks a same-second tie by id, so both events pick the same one', () => {
    const a = { id: 'sub_a', status: 'active', created: 5 };
    const b = { id: 'sub_b', status: 'trialing', created: 5 };
    expect(splitLiveSubscriptions([b, a]).kept).toBe(a);
    expect(splitLiveSubscriptions([a, b]).kept).toBe(a);
  });
});

describe('queueDuplicateSubscriptions', () => {
  it('a first subscription queues nothing and raises no alert', async () => {
    const h = harness();
    const { stripe } = fakeStripe([KEPT, { id: 'sub_gone', status: 'canceled', created: 9 }]);
    expect(
      await queueDuplicateSubscriptions({ stripe, queue: h.deps }, 'cus_1', KEPT_SESSION)
    ).toEqual([]);
    expect(h.rpcCalls).toEqual([]);
    expect(h.storedAlerts).toEqual([]);
  });

  it('a duplicate queues exactly one request for its first invoice, with its own session', async () => {
    const h = harness();
    const { stripe } = fakeStripe([DUP, KEPT]);
    expect(
      await queueDuplicateSubscriptions({ stripe, queue: h.deps }, 'cus_1', DUP_SESSION)
    ).toEqual(['queued']);
    expect(h.rpcCalls).toEqual([
      {
        p_subscription_id: 'sub_dup',
        p_session_id: 'cs_dup',
        p_payment_intent_id: 'pi_dup',
        p_amount_cents: 499,
        p_detail: { kept_subscription_id: 'sub_kept', stripe_customer_id: 'cus_1' },
      },
    ]);
    expect(h.storedAlerts).toHaveLength(1);
    expect(h.storedAlerts[0].key).toBe('refund-request-rr-1');
    expect(h.storedAlerts[0].title).toBe('Duplicate subscription: refund awaiting approval');
    expect(h.storedAlerts[0].html).toContain('Cancel the newer one, <code>sub_dup</code>');
    expect(h.storedAlerts[0].html).toContain('Keep <code>sub_kept</code>');
    expect(h.storedAlerts[0].html).toContain('no prorated refund or credit');
    // System Health shows the stored detail, not the email (Codex round 1 on #4959).
    expect(h.storedAlerts[0].detail).toMatchObject({
      kind: 'duplicate_subscription',
      refund_request_id: 'rr-1',
      duplicate_subscription_id: 'sub_dup',
      kept_subscription_id: 'sub_kept',
      summary:
        'Cancel sub_dup in the Stripe dashboard with no prorated refund or credit, or it bills again at renewal. Keep sub_kept.',
    });
    expect(instructsManualRefund(h.storedAlerts[0].html)).toBe(false);
  });

  it('both completion events, in either order, queue one request and send one email', async () => {
    for (const order of [
      [KEPT_SESSION, DUP_SESSION],
      [DUP_SESSION, KEPT_SESSION],
    ]) {
      const h = harness();
      const { stripe } = fakeStripe([KEPT, DUP]);
      for (const session of order) {
        await queueDuplicateSubscriptions({ stripe, queue: h.deps }, 'cus_1', session);
      }
      expect(h.requests).toHaveLength(1);
      expect(h.requests[0].sessionId).toBe('cs_dup');
      expect(h.storedAlerts).toHaveLength(1);
      expect(h.emails).toHaveLength(1);
    }
  });

  it('the kept event finds the duplicate session from Stripe', async () => {
    const h = harness();
    const { stripe, sessionsList } = fakeStripe([KEPT, DUP]);
    await queueDuplicateSubscriptions({ stripe, queue: h.deps }, 'cus_1', KEPT_SESSION);
    expect(sessionsList).toHaveBeenCalledWith({ subscription: 'sub_dup', limit: 1 });
    expect(h.requests[0]).toMatchObject({ sessionId: 'cs_dup', paymentIntentId: 'pi_dup' });
  });

  it('the other event delivered after the refund settled queues nothing and stays quiet', async () => {
    const h = harness();
    const { stripe } = fakeStripe([KEPT, DUP]);
    await queueDuplicateSubscriptions({ stripe, queue: h.deps }, 'cus_1', DUP_SESSION);
    h.requests[0].status = 'refunded';
    h.storedAlerts.length = 0;
    expect(
      await queueDuplicateSubscriptions({ stripe, queue: h.deps }, 'cus_1', KEPT_SESSION)
    ).toEqual(['already_queued']);
    expect(h.requests).toHaveLength(1);
    expect(h.storedAlerts).toEqual([]);
  });

  it('a trial duplicate charged nothing: no request, one cancel alert', async () => {
    const h = harness();
    const { stripe } = fakeStripe([KEPT, DUP], {
      in_dup: { status: 'paid', amount_paid: 0, payment_intent: null },
    });
    for (let i = 0; i < 2; i += 1) {
      expect(
        await queueDuplicateSubscriptions({ stripe, queue: h.deps }, 'cus_1', DUP_SESSION)
      ).toEqual(['nothing_charged']);
    }
    expect(h.rpcCalls).toEqual([]);
    expect(h.storedAlerts).toHaveLength(1);
    expect(h.storedAlerts[0].key).toBe('duplicate-subscription-sub_dup-nothing_charged');
    expect(String(h.storedAlerts[0].detail?.summary)).toContain(
      'Nothing was charged on the duplicate yet (a trial)'
    );
    expect(String(h.storedAlerts[0].detail?.message)).toContain('Cancel sub_dup');
    expect(h.emails).toHaveLength(1);
  });

  it('a charge it cannot find: no request, an alert that says how to queue it and not to cancel first', async () => {
    const h = harness();
    const { stripe } = fakeStripe([KEPT, DUP], {
      in_dup: { status: 'paid', amount_paid: 499, payment_intent: null },
    });
    expect(
      await queueDuplicateSubscriptions({ stripe, queue: h.deps }, 'cus_1', DUP_SESSION)
    ).toEqual(['missing_charge']);
    expect(h.rpcCalls).toEqual([]);
    const { html } = h.storedAlerts[0];
    expect(html).toContain('queue_duplicate_subscription_refund');
    expect(html).toContain('Cancel the duplicate once its refund is queued');
    expect(String(h.storedAlerts[0].detail?.summary)).toContain(
      'Queue that charge before cancelling'
    );
    expect(instructsManualRefund(html)).toBe(false);
  });

  it('a first invoice still being paid throws (Stripe retries) and queues nothing', async () => {
    const h = harness();
    const { stripe } = fakeStripe([KEPT, DUP], {
      in_dup: { status: 'open', amount_paid: 0, payment_intent: 'pi_dup' },
    });
    await expect(
      queueDuplicateSubscriptions({ stripe, queue: h.deps }, 'cus_1', DUP_SESSION)
    ).rejects.toThrow('first invoice is open');
    expect(h.rpcCalls).toEqual([]);
    expect(h.storedAlerts).toEqual([]);
  });

  it('another open request on the same payment: nothing inserted, one alert', async () => {
    const h = harness();
    h.requests.push({
      id: 'rr-other',
      subscriptionId: 'n/a',
      sessionId: 'cs_x',
      paymentIntentId: 'pi_dup',
      amountCents: 499,
      status: 'pending',
    });
    const { stripe } = fakeStripe([KEPT, DUP]);
    expect(
      await queueDuplicateSubscriptions({ stripe, queue: h.deps }, 'cus_1', DUP_SESSION)
    ).toEqual(['other_request']);
    expect(h.requests).toHaveLength(1);
    expect(h.storedAlerts.map(a => a.key)).toEqual([
      'duplicate-subscription-sub_dup-other_request',
    ]);
  });

  it('a queue write it cannot confirm throws (5xx, Stripe retries) after one unconfirmed alert', async () => {
    const h = harness({ failQueue: true });
    const { stripe } = fakeStripe([KEPT, DUP]);
    await expect(
      queueDuplicateSubscriptions({ stripe, queue: h.deps }, 'cus_1', DUP_SESSION)
    ).rejects.toThrow('could not be confirmed');
    expect(h.rpcCalls).toHaveLength(QUEUE_WRITE_ATTEMPTS);
    expect(h.storedAlerts).toHaveLength(1);
    expect(h.storedAlerts[0].html).toContain('Do NOT cancel it yet');
    expect(h.storedAlerts[0].html).not.toContain('Cancel the newer one');
  });

  it('a Stripe read that fails throws before anything is queued', async () => {
    const h = harness();
    const { stripe, subscriptionsList } = fakeStripe([KEPT, DUP]);
    subscriptionsList.mockRejectedValueOnce(new Error('stripe down'));
    await expect(
      queueDuplicateSubscriptions({ stripe, queue: h.deps }, 'cus_1', DUP_SESSION)
    ).rejects.toThrow('stripe down');
    expect(h.rpcCalls).toEqual([]);
  });

  it('pages through every subscription', async () => {
    const h = harness();
    const { stripe, subscriptionsList } = fakeStripe([]);
    subscriptionsList
      .mockResolvedValueOnce({ data: [KEPT], has_more: true })
      .mockResolvedValueOnce({ data: [DUP], has_more: false });
    expect(
      await queueDuplicateSubscriptions({ stripe, queue: h.deps }, 'cus_1', DUP_SESSION)
    ).toEqual(['queued']);
    expect(subscriptionsList).toHaveBeenLastCalledWith({
      customer: 'cus_1',
      status: 'all',
      limit: 100,
      starting_after: 'sub_kept',
    });
  });

  describe('what System Health shows, with real-length Stripe ids (Codex round 2 on #4959)', () => {
    const REAL = {
      customer: 'cus_QwErTyUiOpAsDf',
      kept: 'sub_1QwErTyUiOpAsDfGhJkLzXcV',
      dup: 'sub_1ZxCvBnMqWeRtYuIoPaSdFgH',
    };
    const cancelStep = `Cancel ${REAL.dup} in the Stripe dashboard with no prorated refund or credit, or it bills again at renewal. Keep ${REAL.kept}.`;

    async function shown(invoice: FirstInvoice): Promise<string> {
      const h = harness();
      const { stripe } = fakeStripe(
        [
          { ...KEPT, id: REAL.kept },
          { ...DUP, id: REAL.dup },
        ],
        { in_dup: invoice }
      );
      await queueDuplicateSubscriptions({ stripe, queue: h.deps }, REAL.customer, {
        ...DUP_SESSION,
        subscription: REAL.dup,
      });
      expect(h.storedAlerts).toHaveLength(1);
      return describeAlertDetail(h.storedAlerts[0].detail ?? null);
    }

    it.each([
      ['queued', PAID_DUP],
      ['nothing charged', { status: 'paid', amount_paid: 0, payment_intent: null }],
      ['missing charge', { status: 'paid', amount_paid: 499, payment_intent: null }],
    ] as const)('%s: the whole cancel step, uncut', async (_label, invoice) => {
      const text = await shown(invoice);
      expect(text).toContain(cancelStep);
      expect(text).not.toContain('…');
    });
  });
});
