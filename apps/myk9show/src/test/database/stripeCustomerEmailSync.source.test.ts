import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const functionsDir = resolve(__dirname, '../../../supabase/functions');
// MYK9-2681: the get-or-create moved to _shared so the waitlist claim link shares it.
const checkoutSource = readFileSync(resolve(functionsDir, '_shared/stripeCustomer.ts'), 'utf8');
const checkoutIndexSource = readFileSync(resolve(functionsDir, 'stripe-checkout/index.ts'), 'utf8');

describe('Stripe checkout customer email synchronization', () => {
  it('checkout gets its customer through the shared get-or-create', () => {
    expect(checkoutIndexSource).toContain(
      "import { getOrCreateStripeCustomer } from '../_shared/stripeCustomer.ts';"
    );
    expect(checkoutIndexSource).toContain('await getOrCreateStripeCustomer(');
  });

  it('refreshes reused customer emails from the authenticated user', () => {
    expect(checkoutSource).toContain('const currentEmail = user.email?.trim() || undefined;');
    expect(checkoutSource).toContain(".select('stripe_customer_id, email')");
    expect(checkoutSource).toContain(
      'await stripe.customers.update(existing.stripe_customer_id, {\n            email: currentEmail,'
    );
    expect(checkoutSource).toContain(
      ".from('stripe_customers')\n            .update({ email: currentEmail })"
    );
    expect(checkoutSource).toContain("throw new Error('Failed to sync Stripe customer email');");
  });
});
