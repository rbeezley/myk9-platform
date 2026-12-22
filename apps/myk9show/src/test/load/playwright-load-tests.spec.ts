import { expect, test } from '@playwright/test';
import { loadStartMode } from './loadStartDistribution';
import { runBrowserLoad } from './loadBrowserRunner';
import { buildLoadEvidence, renderLoadEvidenceMarkdown, writeLoadEvidence } from './loadEvidence';
import { evaluateLoadResult } from './loadEvaluation';
import { G9_NORMAL_SCENARIO } from './loadScenario';
import { loadShardFromEnv } from './loadShard';
import { loadScenarioFromEnv } from './loadSessionSizing';
import {
  buildLoadShardArtifact,
  writeLoadShardArtifact,
  writeLoadShardFailureArtifact,
} from './loadShardAggregation';
import {
  failureArtifactMetadata,
  sanitizeFailureMessage,
  writeFailureArtifactFromTestInfo,
} from './loadShardFailure';
import { loadTargetFromEnv } from './loadTarget';
import { verdictFailsJob, verdictLabel } from './loadVerdict';

// Playwright requires an object pattern here; keeping it empty avoids resolving
// browser fixtures during teardown, including when browser startup failed.
// eslint-disable-next-line no-empty-pattern
test.afterEach(async ({}, testInfo) => {
  await writeFailureArtifactFromTestInfo(testInfo);
});

test('G9 Normal show-day load', async ({ browser }, testInfo) => {
  test.skip(process.env.LOAD_TEST_MODE === 'discovery', 'Discovery lists this test without load.');
  let target!: ReturnType<typeof loadTargetFromEnv>;
  let shard!: ReturnType<typeof loadShardFromEnv>;
  let result: Awaited<ReturnType<typeof runBrowserLoad>>;
  let scenario!: ReturnType<typeof loadScenarioFromEnv>;
  try {
    scenario = loadScenarioFromEnv(process.env);
    target = loadTargetFromEnv(process.env);
    shard = loadShardFromEnv(process.env);
    result = await runBrowserLoad(browser, scenario, target, { shard });
  } catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error));
    const fallback = failureArtifactMetadata(process.env);
    const failureArtifact = {
      schemaVersion: 1 as const,
      runId: shard?.runId ?? process.env.LOAD_TEST_RUN_ID ?? 'unknown',
      startAtMs: shard?.startAtMs ?? Number(process.env.LOAD_TEST_START_AT ?? 0),
      shard: shard ? { count: shard.count, index: shard.index } : fallback.shard,
      target,
      scenarioId: G9_NORMAL_SCENARIO.id,
      error: {
        name: failure.name,
        message: sanitizeFailureMessage(failure.message),
      },
    };
    try {
      if (process.env.LOAD_TEST_SHARD_INDEX !== undefined) {
        const artifactPath = writeLoadShardFailureArtifact(
          failureArtifact,
          undefined,
          fallback.fileName
        );
        await testInfo.attach('load-shard-failure.json', {
          body: JSON.stringify(failureArtifact, null, 2),
          contentType: 'text/plain',
        });
        testInfo.annotations.push({ type: 'shard-failure-evidence', description: artifactPath });
      }
    } catch (diagnosticError) {
      testInfo.annotations.push({
        type: 'shard-failure-diagnostics-error',
        description:
          diagnosticError instanceof Error ? diagnosticError.message : String(diagnosticError),
      });
      console.error('Load shard failure diagnostics could not be written:', diagnosticError);
    }
    throw failure;
  }
  if (shard) {
    const artifact = buildLoadShardArtifact({
      shard,
      target,
      scenario,
      result,
    });
    const artifactPath = writeLoadShardArtifact(artifact);
    await testInfo.attach('load-shard-observation.json', {
      body: JSON.stringify(artifact, null, 2),
      contentType: 'application/json',
    });
    testInfo.annotations.push({ type: 'shard-evidence', description: artifactPath });
    return;
  }

  const observation = result.observation;
  const startMode = loadStartMode(process.env);
  const evaluation = evaluateLoadResult(scenario, observation, startMode);
  const evidence = buildLoadEvidence({
    startMode,
    target,
    scenario,
    observation,
    evaluation,
  });
  const evidencePaths = writeLoadEvidence(evidence);

  await testInfo.attach('load-observation.json', {
    body: JSON.stringify(evidence, null, 2),
    contentType: 'application/json',
  });
  await testInfo.attach('load-observation.md', {
    body: renderLoadEvidenceMarkdown(evidence),
    contentType: 'text/markdown',
  });
  testInfo.annotations.push({
    type: 'evidence',
    description: `${evidencePaths.jsonPath}; ${evidencePaths.markdownPath}`,
  });

  expect(evaluation.failures, evaluation.failures.join('\n')).toEqual([]);
  // Same rule as the aggregate job: FAIL and NO VERDICT are red; a healthy
  // reduced run reads NOT COMPARABLE (no PASS, no ceiling) and is not a failure.
  expect(
    verdictFailsJob(evaluation.verdict),
    [verdictLabel(evaluation.verdict), ...evaluation.noVerdictReasons].join('\n')
  ).toBe(false);
});

test('bounded approved-target show-day load smoke', async ({ browser }, testInfo) => {
  test.skip(process.env.LOAD_TEST_MODE === 'discovery', 'Discovery lists this test without load.');
  const target = loadTargetFromEnv(process.env);
  const result = await runBrowserLoad(browser, G9_NORMAL_SCENARIO, target, { smoke: true });
  const observation = result.observation;

  await testInfo.attach('load-smoke-observation.json', {
    body: JSON.stringify({ target, observation }, null, 2),
    contentType: 'application/json',
  });

  expect(observation.concurrentSessions).toBe(5);
  expect(observation.ringsideSessions).toBe(1);
  expect(observation.expectedPersistedScores).toBe(1);
  expect(observation.persistedScores).toBe(1);
  expect(observation.finalReplicationQueueDepth).toBe(0);
  expect(observation.parkedReplicationWrites).toBe(0);
  expect(observation.queueTelemetryFailures).toBe(0);
});
