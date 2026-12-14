/**
 * Webhook delivery for the entry rush (MYK9-3024, PR 3). Pure, so vitest can test every refusal.
 *
 * Two ways a paid Checkout Session reaches the app's `stripe-webhook`:
 *
 *  - `runner` (isolated local stack): Stripe cannot reach the runner, so the spec reads the event
 *    Stripe recorded and delivers it itself. The sandbox must have NO endpoint pointing at a
 *    shared project, or every payment would be delivered twice.
 *  - `stripe` (hosted project): Stripe delivers to the sandbox's registered endpoint, which must
 *    be exactly the hosted project's `stripe-webhook` URL. The runner delivers nothing, so one
 *    event is one fulfilment. Registering that endpoint is an operator action in the Stripe
 *    dashboard; this guard only proves it is there and is the only one.
 */

export type RushWebhookDelivery = 'runner' | 'stripe';

/** One page of `GET /v1/webhook_endpoints`, reduced to what the guard reads. */
export interface RushWebhookEndpointPage {
  data: Array<{ url: string; status: string; enabled_events?: string[] }>;
  has_more: boolean;
}

export const RUSH_WEBHOOK_PATH = '/functions/v1/stripe-webhook';

/** Which delivery a run must use: decided by the target, not chosen by the operator. */
export function expectedRushDelivery(hosted: boolean): RushWebhookDelivery {
  return hosted ? 'stripe' : 'runner';
}

/** Refuses any RUSH_WEBHOOK_DELIVERY that does not match the target (an unset value means the expected one). */
export function resolveRushDelivery(
  requested: string | undefined,
  hosted: boolean
): RushWebhookDelivery {
  const expected = expectedRushDelivery(hosted);
  if (requested !== undefined && requested !== '' && requested !== expected) {
    throw new Error(
      `RUSH_WEBHOOK_DELIVERY must be "${expected}" for a ${hosted ? 'hosted' : 'local'} run.`
    );
  }
  return expected;
}

/**
 * Hosted runs: exactly one enabled endpoint in the whole sandbox may deliver, it must be the
 * hosted project's own webhook, and it must receive `checkout.session.completed`. Anything else
 * would leave payments unfulfilled, fulfilled twice, or delivered to another project.
 */
export function assertRushWebhookEndpoint(
  page: RushWebhookEndpointPage,
  supabaseUrl: string
): void {
  if (page.has_more) {
    throw new Error(
      'The Stripe sandbox has too many webhook endpoints to prove the rush endpoint is the only one.'
    );
  }
  const expected = `${new URL(supabaseUrl).origin}${RUSH_WEBHOOK_PATH}`;
  const enabled = page.data.filter(endpoint => endpoint.status === 'enabled');
  if (enabled.length !== 1) {
    throw new Error(
      `The Stripe sandbox must have exactly one enabled webhook endpoint (${expected}); it has ${enabled.length}.`
    );
  }
  const [endpoint] = enabled;
  if (endpoint.url !== expected) {
    throw new Error(`The sandbox's enabled webhook endpoint is not ${expected}.`);
  }
  const events = endpoint.enabled_events ?? [];
  if (!events.includes('*') && !events.includes('checkout.session.completed')) {
    throw new Error('The sandbox webhook endpoint does not receive checkout.session.completed.');
  }
}
