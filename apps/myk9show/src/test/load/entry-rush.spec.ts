import { expect, test } from '@playwright/test';
import {
  ALLOWED_RETURN_ORIGIN,
  assertSandboxHasNoSharedWebhookEndpoints,
} from '../e2e/secretary/waitlistStripe';
import { runRushShard } from './loadEntryRushExhibitor';
import { buildRushShardArtifact, rushRunFromEnv, writeRushShardArtifact } from './loadEntryRushRun';
import { planRushShard } from './loadEntryRushScenario';
import { loadTargetFromEnv } from './loadTarget';

/**
 * Entry-opening rush, one runner's share (MYK9-3024, PR 2 of 3).
 *
 * Isolated local stack only in this PR, like the fixture (PR 1): the load target must resolve to
 * `isolated`, and every payment is Stripe TEST mode with a sandbox key. Hosted runs, aggregation
 * and step evaluation arrive with the workflow in PR 3, and never run without the owner's go.
 *
 * Writes the runner's timings, operations and ledger; reconciliation runs afterwards with
 * `scripts/entry-rush-fixture.ts reconcile <ledger.json>`.
 */
test('entry-opening rush', async ({ browser, baseURL }, testInfo) => {
  test.skip(process.env.LOAD_TEST_MODE === 'discovery', 'Discovery lists this test without load.');
  const target = loadTargetFromEnv(process.env);
  if (target.mode !== 'isolated') {
    throw new Error(
      'The entry rush runs against an isolated local stack only until the PR 3 workflow lands.'
    );
  }
  const config = rushRunFromEnv(process.env);
  const origin = new URL(baseURL ?? target.baseUrl).origin;
  if (origin === ALLOWED_RETURN_ORIGIN) {
    throw new Error(
      `Serve the app on another origin than ${ALLOWED_RETURN_ORIGIN}: Stripe's return stub answers that origin.`
    );
  }
  // The runner delivers each webhook itself, so no shared project may receive them too.
  await assertSandboxHasNoSharedWebhookEndpoints();
  const plans = planRushShard(config.step, config.shard);
  test.setTimeout(config.startAtMs - Date.now() + 30 * 60 * 1_000);

  const results = await runRushShard(
    browser,
    plans,
    { baseURL: baseURL ?? target.baseUrl, password: config.password },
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
