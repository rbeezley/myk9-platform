import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readStripeWebhookSource } from '../utils/stripeWebhookSource';

const checkoutSource = readFileSync(
  resolve(__dirname, '../../../supabase/functions/stripe-checkout/index.ts'),
  'utf8'
);
const customerSource = readFileSync(
  resolve(__dirname, '../../../supabase/functions/_shared/stripeCustomer.ts'),
  'utf8'
);
const portalSource = readFileSync(
  resolve(__dirname, '../../../supabase/functions/stripe-customer-portal/index.ts'),
  'utf8'
);
const connectSource = readFileSync(
  resolve(__dirname, '../../../supabase/functions/stripe-connect-onboard/index.ts'),
  'utf8'
);
const connectBankSource = readFileSync(
  resolve(__dirname, '../../../supabase/functions/stripe-connect-bank/index.ts'),
  'utf8'
);
const webhookSource = readStripeWebhookSource();
const paymentLinkSource = readFileSync(
  resolve(__dirname, '../../../supabase/functions/stripe-payment-link/index.ts'),
  'utf8'
);
const upgradeSource = readFileSync(
  resolve(__dirname, '../../../supabase/functions/stripe-upgrade-subscription/index.ts'),
  'utf8'
);
const upgradeOwnershipSource = readFileSync(
  resolve(
    __dirname,
    '../../../supabase/functions/stripe-upgrade-subscription/subscriptionOwnership.ts'
  ),
  'utf8'
);
// MYK9-2170 moved the per-show flow from index.ts to processShow.ts.
const payoutSource = ['index.ts', 'processShow.ts']
  .map(file =>
    readFileSync(
      resolve(__dirname, '../../../supabase/functions/cron-process-payouts', file),
      'utf8'
    )
  )
  .join('\n');

function requireSlice(source: string, start: string, end: string) {
  const startIndex = source.indexOf(start);
  expect(startIndex).toBeGreaterThanOrEqual(0);
  const endIndex = source.indexOf(end, startIndex);
  expect(endIndex).toBeGreaterThanOrEqual(0);
  return source.slice(startIndex, endIndex);
}

describe('Stripe persisted-id mode scoping', () => {
  it('scopes checkout customer and club-account lookups by livemode', () => {
    expect(checkoutSource).toContain('requireStripeLivemode(stripeSecret)');
    expect(checkoutSource).toContain(".eq('livemode', stripeLivemode)");
    expect(checkoutSource).toContain('livemode: stripeLivemode');
    // MYK9-2681: the customer get-or-create lives in _shared; checkout passes it its mode.
    expect(checkoutSource).toContain('{ supabase, stripe, livemode: stripeLivemode }');
    expect(customerSource).toContain(".eq('livemode', stripeLivemode)");
    expect(customerSource).toContain('livemode: stripeLivemode,');
    expect(customerSource).toContain('isStripeResourceMissing');
  });

  it('scopes customer portal lookup by livemode', () => {
    expect(portalSource).toContain('requireStripeLivemode(stripeSecret)');
    expect(portalSource).toContain(".eq('livemode', stripeLivemode)");
  });

  it('scopes the subscription upgrade customer lookup by livemode', () => {
    const customerLookup = requireSlice(
      upgradeOwnershipSource,
      ".from('stripe_customers')",
      '.single()'
    );

    expect(upgradeSource).toContain('requireStripeLivemode(stripeSecret)');
    expect(upgradeSource).toContain('stripeLivemode,');
    expect(customerLookup).toContain(".eq('livemode', stripeLivemode)");
  });

  it('scopes connect onboarding reuse and insert by livemode', () => {
    expect(connectSource).toContain('requireStripeLivemode(stripeSecret)');
    expect(connectSource).toContain(".eq('livemode', stripeLivemode)");
    expect(connectSource).toContain('livemode: stripeLivemode');
  });

  it('reads the club bank only from the account of the key’s own mode (MYK9-1984)', () => {
    expect(connectBankSource).toContain('requireStripeLivemode(stripeSecret)');
    expect(connectBankSource).toContain(".eq('livemode', stripeLivemode)");
  });

  it('stamps connected account webhook rows with Stripe livemode', () => {
    // MYK9-2187: from the event, never the account payload (which has none).
    // MYK9-2436: each account handler passes the event's mode to syncConnectAccount,
    // which re-reads the account and writes it with that mode.
    for (const [handler, next] of [
      ['async function handleAccountUpdated', 'async function handleAccountDeauthorized'],
      ['async function handleAccountDeauthorized', 'function connectAccountSyncDeps'],
    ]) {
      const body = requireSlice(webhookSource, handler, next);
      expect(body).toContain('syncConnectAccount(');
      expect(body).toMatch(/livemode: event\.livemode\b/);
    }
    expect(webhookSource).toContain('accountToRowPatch(account, livemode)');
  });

  it('scopes secretary payment-link club-account readiness by livemode', () => {
    const clubAccountLookup = requireSlice(
      paymentLinkSource,
      ".from('club_stripe_accounts')",
      '.maybeSingle()'
    );

    expect(paymentLinkSource).toContain('requireStripeLivemode(stripeSecret)');
    expect(clubAccountLookup).toContain(".eq('club_id', show.club_id)");
    expect(clubAccountLookup).toContain(".eq('livemode', stripeLivemode)");
  });

  it('scopes cart payment history customer lookup by livemode', () => {
    const cartCustomerLookup = requireSlice(
      webhookSource,
      'const { data: stripeCustomer } = ctx.exhibitorPersonId',
      '// Immutable financial snapshot'
    );

    expect(cartCustomerLookup).toContain(".from('stripe_customers')");
    expect(cartCustomerLookup).toContain(".eq('person_id', ctx.exhibitorPersonId)");
    expect(cartCustomerLookup).toContain(".eq('livemode', stripeLivemode)");
  });

  it('payout cron skips and alerts when the connected account mode mismatches the running key', () => {
    expect(payoutSource).toContain('stripeKeyMode(stripeSecret)');
    expect(payoutSource).toContain('mode_mismatch');
    expect(payoutSource).toContain('Payout skipped for Stripe mode mismatch');
  });
});
