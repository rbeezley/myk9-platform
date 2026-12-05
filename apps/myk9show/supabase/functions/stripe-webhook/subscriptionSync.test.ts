// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  entitlementFrom,
  listAllSubscriptions,
  syncSubscription,
  type StripeSubscriptionState,
  type SubscriptionSyncDeps,
} from './subscriptionSync.ts';

const CUSTOMER = 'cus_member';
const customerRow = { id: 'customer-row', person_id: 'person-1' };
const PREMIUM = 'price_premium';
const DAY = 86_400;
const T0 = 1_780_000_000;

function sub(
  id: string,
  status: string,
  options: { price?: string; periodEnd?: number; canceledAt?: number } = {}
): StripeSubscriptionState {
  const periodEnd = options.periodEnd ?? T0 + 30 * DAY;
  return {
    id,
    status,
    items: { data: [{ price: { id: options.price ?? PREMIUM } }] },
    current_period_start: periodEnd - 30 * DAY,
    current_period_end: periodEnd,
    cancel_at_period_end: false,
    canceled_at: options.canceledAt ?? null,
  };
}

/** Stripe's subscriptions for one customer, and the rows the webhook writes. */
function world(stripeSubs: StripeSubscriptionState[], options: { pageSize?: number } = {}) {
  const pageSize = options.pageSize ?? 100;
  const rows = new Map<string, Record<string, unknown>>();
  const profile: { tier?: string; expires?: string | null } = {};
  const deps = {
    keyLivemode: true,
    loadCustomer: vi.fn(async () => ({ data: customerRow, error: null })),
    retrieveSubscription: vi.fn(async (id: string) => {
      const found = stripeSubs.find(s => s.id === id);
      if (!found) throw new Error(`No such subscription: ${id}`);
      return found;
    }),
    listSubscriptionsPage: vi.fn(
      async (params: { status: string; limit: number; starting_after?: string }) => {
        const matching = stripeSubs.filter(
          s => params.status === 'all' || s.status === params.status
        );
        const from = params.starting_after
          ? matching.findIndex(s => s.id === params.starting_after) + 1
          : 0;
        const size = Math.min(params.limit, pageSize);
        return {
          data: matching.slice(from, from + size),
          has_more: from + size < matching.length,
        };
      }
    ),
    upsertSubscription: vi.fn(async (row: Record<string, unknown>) => {
      rows.set(String(row.stripe_subscription_id), row);
    }),
    updateProfile: vi.fn(
      async (
        _personId: string,
        patch: { subscription_tier: string; subscription_expires_at: string | null }
      ) => {
        profile.tier = patch.subscription_tier;
        profile.expires = patch.subscription_expires_at;
      }
    ),
    persistNoSubscription: vi.fn(async () => {
      profile.tier = 'free';
      profile.expires = null;
    }),
    tierForPrice: (priceId: string | undefined) => (priceId === PREMIUM ? 'premium' : 'free'),
  } satisfies SubscriptionSyncDeps;
  return { deps, rows, profile };
}

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

describe('syncSubscription: out-of-order deliveries (MYK9-2436)', () => {
  it('a cancelled subscription replayed after its replacement leaves the member Premium', async () => {
    const replacementEnd = T0 + 60 * DAY;
    const w = world([
      sub('sub_old', 'canceled', { canceledAt: T0 }),
      sub('sub_new', 'active', { periodEnd: replacementEnd }),
    ]);

    // customer.subscription.deleted for the old subscription arrives last.
    const outcome = await syncSubscription(w.deps, {
      stripeCustomerId: CUSTOMER,
      knownSubscriptionId: 'sub_old',
      livemode: true,
    });

    expect(outcome).toEqual({ kind: 'synced', tier: 'premium', expiresAt: iso(replacementEnd) });
    expect(w.profile).toEqual({ tier: 'premium', expires: iso(replacementEnd) });
    expect(w.rows.get('sub_old')).toMatchObject({ status: 'canceled', cancelled_at: iso(T0) });
    expect(w.rows.get('sub_new')).toMatchObject({ status: 'active', customer_id: 'customer-row' });
  });

  it('an old "active" payload replayed after the cancellation leaves the member Free', async () => {
    // Stripe now says canceled, whatever the late event carried.
    const w = world([sub('sub_only', 'canceled', { canceledAt: T0 })]);

    await syncSubscription(w.deps, {
      stripeCustomerId: CUSTOMER,
      knownSubscriptionId: 'sub_only',
      livemode: true,
    });

    expect(w.profile).toEqual({ tier: 'free', expires: null });
    expect(w.rows.get('sub_only')).toMatchObject({ status: 'canceled' });
    expect(w.deps.persistNoSubscription).not.toHaveBeenCalled();
  });
});

describe('syncSubscription: entitlement from every live subscription', () => {
  it('pages through all active and trialing subscriptions, never limit 1', async () => {
    const latest = T0 + 90 * DAY;
    const w = world(
      [
        sub('sub_a', 'active', { price: 'price_other' }),
        sub('sub_b', 'active', { price: 'price_other' }),
        sub('sub_c', 'active', { price: 'price_other' }),
        sub('sub_t', 'trialing', { periodEnd: latest }),
        sub('sub_pd', 'past_due'),
      ],
      { pageSize: 2 }
    );

    await syncSubscription(w.deps, { stripeCustomerId: CUSTOMER, livemode: true });

    const statuses = w.deps.listSubscriptionsPage.mock.calls.map(([params]) => params.status);
    expect(statuses.filter(s => s === 'active')).toHaveLength(2);
    expect(statuses).toContain('trialing');
    expect(w.profile).toEqual({ tier: 'premium', expires: iso(latest) });
    expect([...w.rows.keys()].sort()).toEqual(['sub_a', 'sub_b', 'sub_c', 'sub_t']);
  });

  it('past_due alone grants nothing (unchanged)', async () => {
    const w = world([sub('sub_pd', 'past_due')]);
    await syncSubscription(w.deps, {
      stripeCustomerId: CUSTOMER,
      knownSubscriptionId: 'sub_pd',
      livemode: true,
    });
    expect(w.profile).toEqual({ tier: 'free', expires: null });
    expect(w.rows.get('sub_pd')).toMatchObject({ status: 'past_due' });
  });

  it('a customer with no subscription at all records the no-subscription state', async () => {
    const w = world([]);
    await expect(
      syncSubscription(w.deps, { stripeCustomerId: CUSTOMER, livemode: true })
    ).resolves.toEqual({ kind: 'no-subscription' });
    expect(w.deps.persistNoSubscription).toHaveBeenCalledWith(customerRow, CUSTOMER);
    expect(w.deps.updateProfile).not.toHaveBeenCalled();
  });
});

describe('syncSubscription: failures retry', () => {
  it('a failed customer lookup throws; a confirmed missing customer writes nothing', async () => {
    const w = world([sub('sub_1', 'active')]);
    w.deps.loadCustomer.mockResolvedValueOnce({
      data: null,
      error: { message: 'connection reset', code: '08006' },
    } as never);
    await expect(
      syncSubscription(w.deps, { stripeCustomerId: CUSTOMER, livemode: true })
    ).rejects.toThrow('Could not read the Stripe customer cus_member: connection reset');

    w.deps.loadCustomer.mockResolvedValueOnce({
      data: null,
      error: { message: 'no rows', code: 'PGRST116' },
    } as never);
    await expect(
      syncSubscription(w.deps, { stripeCustomerId: CUSTOMER, livemode: true })
    ).resolves.toEqual({ kind: 'customer-not-found' });
    expect(w.deps.upsertSubscription).not.toHaveBeenCalled();
    expect(w.deps.updateProfile).not.toHaveBeenCalled();
  });

  it('a failed subscription write throws before the tier changes', async () => {
    const w = world([sub('sub_1', 'active')]);
    w.deps.upsertSubscription.mockRejectedValueOnce(new Error('Could not sync subscription'));
    await expect(
      syncSubscription(w.deps, { stripeCustomerId: CUSTOMER, livemode: true })
    ).rejects.toThrow('Could not sync subscription');
    expect(w.deps.updateProfile).not.toHaveBeenCalled();
  });

  it('a failed tier write and a failed Stripe read both throw', async () => {
    const w = world([sub('sub_1', 'active')]);
    w.deps.updateProfile.mockRejectedValueOnce(new Error('Could not update the subscription tier'));
    await expect(
      syncSubscription(w.deps, { stripeCustomerId: CUSTOMER, livemode: true })
    ).rejects.toThrow('Could not update the subscription tier');

    w.deps.listSubscriptionsPage.mockRejectedValueOnce(new Error('Stripe unavailable'));
    await expect(
      syncSubscription(w.deps, { stripeCustomerId: CUSTOMER, livemode: true })
    ).rejects.toThrow('Stripe unavailable');
  });
});

describe('syncSubscription: Stripe mode', () => {
  it('a test-mode event at a live key is acknowledged without a read or a write', async () => {
    const w = world([sub('sub_1', 'active')]);
    await expect(
      syncSubscription(w.deps, { stripeCustomerId: CUSTOMER, livemode: false })
    ).resolves.toEqual({ kind: 'test-event-ignored' });
    expect(w.deps.loadCustomer).not.toHaveBeenCalled();
    expect(w.deps.listSubscriptionsPage).not.toHaveBeenCalled();
  });

  it('a live-mode event at a test key throws, so Stripe retries it', async () => {
    const w = world([sub('sub_1', 'active')]);
    const deps = { ...w.deps, keyLivemode: false };
    await expect(
      syncSubscription(deps, { stripeCustomerId: CUSTOMER, livemode: true })
    ).rejects.toThrow('live-mode event but this function holds a test key');
    expect(w.deps.loadCustomer).not.toHaveBeenCalled();
  });

  it('looks the customer up in the event mode', async () => {
    const w = world([]);
    await syncSubscription(w.deps, { stripeCustomerId: CUSTOMER, livemode: true });
    expect(w.deps.loadCustomer).toHaveBeenCalledWith(CUSTOMER, true);
  });
});

describe('listAllSubscriptions', () => {
  it('stops when a page says has_more but is empty', async () => {
    const listSubscriptionsPage = vi.fn(async () => ({ data: [], has_more: true }));
    await expect(
      listAllSubscriptions({ listSubscriptionsPage }, CUSTOMER, 'active')
    ).resolves.toEqual([]);
    expect(listSubscriptionsPage).toHaveBeenCalledTimes(1);
  });
});

describe('entitlementFrom', () => {
  it('is free when no live subscription is on a premium price', () => {
    expect(
      entitlementFrom([sub('sub_1', 'active', { price: 'price_other' })], () => 'free')
    ).toEqual({ tier: 'free', expiresAt: null });
  });
});
