import {
  loadPlatformRunFromEnv,
  writeLoadPlatformArtifact,
} from '../src/test/load/loadPlatformArtifact';
import { startLoadPlatformSampler } from '../src/test/load/loadPlatformSampler';
import {
  assertBaselineBeforeStart,
  platformSamplingWindow,
} from '../src/test/load/loadPlatformWindow';
import { readPostmasterStart } from '../src/test/load/loadPostmasterRestart';
import { G9_NORMAL_SCENARIO } from '../src/test/load/loadScenario';

function delay(milliseconds: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

const run = loadPlatformRunFromEnv(process.env);
// The entry-rush workflow (MYK9-3024) samples a different window than the show-day scenario.
const overrideRaw = process.env.LOAD_TEST_PLATFORM_DURATION_MS;
const scenarioDurationMs =
  overrideRaw === undefined || overrideRaw === ''
    ? G9_NORMAL_SCENARIO.durationMs
    : Number(overrideRaw);
if (
  !Number.isSafeInteger(scenarioDurationMs) ||
  scenarioDurationMs < 60_000 ||
  scenarioDurationMs > 3_600_000
) {
  throw new Error('LOAD_TEST_PLATFORM_DURATION_MS must be 60000 to 3600000 milliseconds.');
}
const samplingWindow = () =>
  platformSamplingWindow({
    startAtMs: run.startAtMs,
    durationMs: scenarioDurationMs,
    nowMs: Date.now(),
  });

// Fail fast before spending anything if this job already missed the window.
samplingWindow();

// Prove the credentials and both transports work NOW. Without this, a typo'd
// secret or an unreachable pooler is discovered only after the barrier wait,
// burning the whole operator-approved rehearsal window before failing. Retried
// once: during sampling a transient blip is merely counted in resourceSampling,
// so it must not be the one thing that aborts the rehearsal before it starts.
async function preflight(): Promise<void> {
  const sampler = await startLoadPlatformSampler(
    process.env,
    G9_NORMAL_SCENARIO.targets.databaseConnectionCap
  );
  await sampler.stop();
}
try {
  await preflight();
} catch (error) {
  console.warn(`Platform preflight failed once (${(error as Error).message}); retrying.`);
  await preflight();
}

// Recompute against the clock we are about to sleep from: the preflight is two
// network round trips against a 15s-per-operation budget, and the baseline lead
// is finite, so reusing the pre-preflight delay would shift the baseline past
// the barrier and discard the rehearsal's telemetry.
const window = samplingWindow();
await delay(window.baselineDelayMs);
// The pre-sleep check cannot see a descheduled runner or a timer that wakes
// late, so revalidate against the clock we actually woke on.
samplingWindow();
const sampler = await startLoadPlatformSampler(
  process.env,
  G9_NORMAL_SCENARIO.targets.databaseConnectionCap,
  { loadStartAtMs: run.startAtMs }
);
// Acquiring the baseline is itself two round trips; fail closed if they spilled
// past the barrier rather than emitting telemetry that undercounts the load.
assertBaselineBeforeStart({ startAtMs: run.startAtMs, baselineCompletedAtMs: Date.now() });

await delay(Math.max(0, window.stopAtMs - Date.now()));
const platform = await sampler.stop();
// After the load window and drain grace, still in this job: aggregation compares
// it with the prepare job's value before any evidence is written.
const postmasterAfter = await readPostmasterStart(process.env);

const outputPath = writeLoadPlatformArtifact({
  schemaVersion: 1,
  runId: run.runId,
  startAtMs: run.startAtMs,
  platform,
  postmaster: {
    ...(process.env.LOAD_TEST_POSTMASTER_BEFORE
      ? { before: process.env.LOAD_TEST_POSTMASTER_BEFORE }
      : {}),
    ...(postmasterAfter !== undefined ? { after: postmasterAfter } : {}),
  },
});

console.log(
  JSON.stringify(
    {
      artifact: outputPath,
      peakCpuPercent: platform.peakCpuPercent,
      peakIoPercent: platform.peakIoPercent,
      peakConnections: platform.peakConnections,
      connectionCap: platform.connectionCap,
      statementDeltas: platform.statementDeltas.length,
      scheduledWriteCapture: platform.scheduledWriteCapture,
      scheduledWriteDeltas: platform.scheduledWriteDeltas,
      resourceSampling: platform.resourceSampling,
      resourceCoveragePercent: platform.resourceCoveragePercent,
      connectionCoveragePercent: platform.connectionCoveragePercent,
    },
    null,
    2
  )
);
