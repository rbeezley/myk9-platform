import { loadStartMode } from '../src/test/load/loadStartDistribution';
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildLoadEvidence, writeLoadEvidence } from '../src/test/load/loadEvidence';
import { readUsablePlatformArtifact } from '../src/test/load/loadPlatformArtifact';
import { evaluateLoadResult } from '../src/test/load/loadEvaluation';
import {
  aggregateLoadShardArtifacts,
  assertShardArtifactCount,
  type LoadShardArtifact,
  shardWindowDivergence,
} from '../src/test/load/loadShardAggregation';
import { postmasterRestartFailure } from '../src/test/load/loadPostmasterRestart';
import { loadScenarioFromEnv } from '../src/test/load/loadSessionSizing';
import { renderLoadStepSummary } from '../src/test/load/loadStepSummary';
import { appendGatingFailures, verdictFailsJob, verdictLabel } from '../src/test/load/loadVerdict';
import { collectShardDiagnostics } from '../src/test/load/loadShardDiagnostics';

// The workflow's `sessions` input; shards validate their own artifacts against it.
const scenario = loadScenarioFromEnv(process.env);
const inputDirectory = resolve(
  process.argv[2] ?? process.env.LOAD_TEST_SHARD_INPUT_DIR ?? 'test-results/load-shards'
);
const inputFiles = existsSync(inputDirectory) ? readdirSync(inputDirectory) : [];
const artifactPaths = inputFiles
  .filter(fileName => /^shard-\d+\.json$/.test(fileName))
  // Numeric, not lexicographic: past nine shards a plain sort orders these
  // 0, 1, 10, 11, ... 2, which reorders the evidence a reader compares by index.
  .sort((left, right) => Number(left.replace(/\D/g, '')) - Number(right.replace(/\D/g, '')))
  .map(fileName => resolve(inputDirectory, fileName));
const parseDiagnostics: string[] = [];
const artifacts = artifactPaths.flatMap(artifactPath => {
  try {
    return [JSON.parse(readFileSync(artifactPath, 'utf8')) as LoadShardArtifact];
  } catch {
    parseDiagnostics.push(`${artifactPath}: unreadable observation artifact`);
    return [];
  }
});
const failureDiagnostics = collectShardDiagnostics(inputFiles, fileName =>
  JSON.parse(readFileSync(resolve(inputDirectory, fileName), 'utf8'))
);
const diagnostics = [...parseDiagnostics, ...failureDiagnostics];

function throwWithDiagnostics(error: unknown): never {
  if (diagnostics.length > 0 && error instanceof Error) {
    error.message += ` Failure diagnostics: ${diagnostics.join('; ')}`;
  }
  throw error;
}

try {
  assertShardArtifactCount(artifacts);
} catch (error) {
  throwWithDiagnostics(error);
}
const platformPath = resolve(
  process.env.LOAD_TEST_PLATFORM_INPUT_DIR ?? 'test-results/load-platform',
  'platform.json'
);
// Unusable telemetry must not destroy the shards' evidence, which costs an
// operator-approved window against shared staging. Absent, truncated, corrupt and
// mismatched all degrade the same way: drop it, and let the evaluator record the
// missing telemetry as a G9 failure. Pairing is checked here rather than left to
// aggregation, which throws by design so no caller can count a stale artifact.
const platformArtifact = readUsablePlatformArtifact(
  platformPath,
  { runId: artifacts[0].runId, startAtMs: artifacts[0].startAtMs },
  reason =>
    console.warn(
      `Platform telemetry at ${platformPath} is unusable (${reason}); evaluating without it.`
    )
);
let aggregate: ReturnType<typeof aggregateLoadShardArtifacts>;
try {
  aggregate = aggregateLoadShardArtifacts(artifacts, scenario, platformArtifact);
} catch (error) {
  throwWithDiagnostics(error);
}
const startMode = process.env.LOAD_TEST_START_MODE ? loadStartMode(process.env) : undefined;
const evaluation = evaluateLoadResult(scenario, aggregate.observation, startMode);
if (diagnostics.length > 0) {
  console.warn(`Load shard failure diagnostics: ${diagnostics.join('; ')}`);
  appendGatingFailures(evaluation, diagnostics);
}
// Aggregating shards that measured different windows produces one percentile
// over incommensurable samples. Appended rather than folded into
// evaluateLoadResult because only the aggregate sees the per-shard windows
// (MYK9-126).
const windowDivergence = shardWindowDivergence(artifacts.map(artifact => artifact.elapsedMs));
if (windowDivergence) appendGatingFailures(evaluation, [windowDivergence]);
// A restart is gating before any evidence is written. Without the platform
// artifact there is nothing to compare, and its absence already fails the run.
if (platformArtifact) {
  appendGatingFailures(
    evaluation,
    [postmasterRestartFailure(platformArtifact) ?? ''].filter(Boolean)
  );
}
const evidence = buildLoadEvidence({
  startMode,
  // Recorded by the shards that ran (MYK9-3244), never this process's environment; shards older
  // than the field may be any earlier workload, so their evidence says it was not recorded.
  workloadVersion: aggregate.workloadVersion ?? null,
  target: aggregate.target,
  scenario,
  observation: aggregate.observation,
  evaluation,
});
const paths = writeLoadEvidence(evidence);

console.log(
  JSON.stringify(
    {
      result: verdictLabel(evaluation.verdict),
      noVerdictReasons: evaluation.noVerdictReasons,
      notComparableReasons: evaluation.notComparableReasons,
      shardCount: artifacts.length,
      evidence: paths,
      failures: evaluation.failures,
    },
    null,
    2
  )
);
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, renderLoadStepSummary(evidence));
}
// NOT COMPARABLE (a reduced rung with no threshold miss) withholds PASS and the
// ceiling but does not turn the job red; FAIL and NO VERDICT do.
if (verdictFailsJob(evaluation.verdict)) process.exitCode = 1;
