/**
 * Before anything is seeded: proves the rush Stripe sandbox has exactly one enabled webhook
 * endpoint and that it is this project's `stripe-webhook` (MYK9-3024). Reads only; test key only.
 *
 *   STRIPE_TEST_SECRET_KEY=sk_test_... pnpm exec tsx scripts/entry-rush-endpoint-check.ts <project-ref>
 */
import {
  assertRushWebhookEndpoint,
  type RushWebhookEndpointPage,
} from '../src/test/load/loadEntryRushHosted';

async function main(): Promise<void> {
  const ref = process.argv[2] ?? '';
  if (!/^[a-z0-9]{20}$/.test(ref))
    throw new Error('Usage: entry-rush-endpoint-check.ts <project-ref>');
  const key = process.env.STRIPE_TEST_SECRET_KEY?.trim() ?? '';
  if (!key.startsWith('sk_test_')) throw new Error('A Stripe sandbox (sk_test_) key is required.');
  const response = await fetch('https://api.stripe.com/v1/webhook_endpoints?limit=100', {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await response.json()) as RushWebhookEndpointPage & {
    error?: { message?: string };
  };
  // Stripe masks keys in its own messages; only the status and message are reported.
  if (!response.ok) throw new Error(`Stripe: ${response.status} ${body.error?.message ?? ''}`);
  assertRushWebhookEndpoint(body, `https://${ref}.supabase.co`);
  console.log(
    "The rush sandbox has exactly one enabled webhook endpoint, this project's stripe-webhook."
  );
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
