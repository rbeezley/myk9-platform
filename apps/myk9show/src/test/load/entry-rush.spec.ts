import { expect, test } from '@playwright/test';
import {
  ALLOWED_RETURN_ORIGIN,
  assertSandboxHasNoSharedWebhookEndpoints,
  listSandboxWebhookEndpoints,
} from '../e2e/secretary/waitlistStripe';
import { runRushShard } from './loadEntryRushExhibitor';
import { buildRushShardArtifact, rushRunFromEnv, writeRushShardArtifact } from './loadEntryRushRun';
import { planRushShard } from './loadEntryRushScenario';
import { assertRushWebhookEndpoint } from './loadEntryRushHosted';
import { loadTargetFromEnv } from './loadTarget';

/**
 * Entry-opening rush, one runner's share (MYK9-3024, PR 2 of 3).
 *
 * Every payment is Stripe TEST mode with a sandbox key. A local (isolated) run delivers each
 * webhook itself; a hosted (staging/e2e) run lets Stripe deliver to the one registered endpoint,
 * which is proven first. Hosted runs never start without the owner's go.
 *
 * Writes the runner's timings, operations and ledger; reconciliation runs afterwards with
 * `scripts/entry-rush-fixture.ts reconcile <ledger.json>`.
 */
test('entry-opening rush', async ({ browser, baseURL }, testInfo) => {
  test.skip(process.env.LOAD_TEST_MODE === 'discovery', 'Discovery lists this test without load.');
  const target = loadTargetFromEnv(process.env);
  const hosted = target.mode !== 'isolated';
  const config = rushRunFromEnv(process.env, Date.now(), hosted);
  const origin = new URL(baseURL ?? target.baseUrl).origin;
  if (origin === ALLOWED_RETURN_ORIGIN) {
    throw new Error(
      `Serve the app on another origin than ${ALLOWED_RETURN_ORIGIN}: Stripe's return stub answers that origin.`
    );
  }
  if (config.delivery === 'runner') {
    // The runner delivers each webhook itself, so no shared project may receive them too.
    await assertSandboxHasNoSharedWebhookEndpoints();
  } else {
    // Stripe delivers; the only enabled endpoint must be this project's own stripe-webhook.
    assertRushWebhookEndpoint(await listSandboxWebhookEndpoints(), target.supabaseUrl);
  }
  const plans = planRushShard(config.step, config.shard);
  test.setTimeout(config.startAtMs - Date.now() + 30 * 60 * 1_000);

  const results = await runRushShard(
    browser,
    plans,
    { baseURL: baseURL ?? target.baseUrl, password: config.password, delivery: config.delivery },
    config.startAtMs,
    config.contextLimit
  );

  const artifact = buildRushShardArtifact(config, plans.length, results);
  const paths = writeRushShardArtifact(artifact);
  await testInfo.attach('entry-rush-shard.json', {
    body: JSON.stringify(artifact, null, 2),
    contentType: 'application/json',
  });
  testInfo.annotations.push({
    type: 'entry-rush',
    description: `${paths.artifactPath}; ${paths.ledgerPath}`,
  });
  expect(artifact.sessionsEnded, 'every planned exhibitor flow ended').toBe(plans.length);
});
